"""One active turn per conversation, fenced commits, durable SSE replay."""

import asyncio
import re
import secrets
import time
from collections import defaultdict

from pymongo import ReturnDocument

from .config import Settings
from .context import RunContext, StaleRun, current_run
from .db import Store
from .models import RunEvent, new_id, now
from .providers import ProviderError
from .catalog import normalize
from .presentation import result_cards


def redact(text: str) -> str:
    return re.sub(r"pnr_[A-Za-z0-9_-]+", "[run credential]", text)


class RunSupervisor:
    def __init__(self, settings: Settings, store: Store, engine=None):
        self.settings, self.store, self.engine = settings, store, engine
        self.contexts: dict[str, RunContext] = {}
        self.tasks: dict[str, asyncio.Task] = {}
        self.locks = defaultdict(asyncio.Lock)
        self.commit_locks = defaultdict(asyncio.Lock)
        self.changed = defaultdict(asyncio.Event)

    async def owned_conversation(self, cid: str, uid: str):
        doc = await self.store.get("conversations", {"id": cid, "user_id": uid})
        if not doc:
            raise ProviderError("not_found", "Conversation not found.")
        return doc

    async def owned_run(self, rid: str, uid: str):
        doc = await self.store.get("runs", {"id": rid, "user_id": uid})
        if not doc:
            raise ProviderError("not_found", "Run not found.")
        return doc

    async def start(self, cid: str, uid: str, text: str, *, resume: str | None = None) -> dict:
        async with self.locks[cid]:
            await self.owned_conversation(cid, uid)
            cancel_requested = normalize(text) in {
                "stop",
                "cancel",
                "cancel task",
                "annule",
                "annuler",
                "arrete",
                "توقف",
                "الغاء",
                "الغ",
            }
            rid = new_id()
            previous = self.contexts.get(cid)
            if previous and not previous.closed:
                await self._stop(previous, "cancelled" if cancel_requested else "paused", paused_by=rid)
            # Conversation state is a checkpoint; starting another topic never discards it.
            async with self.commit_locks[cid]:
                for collection in ("quiz_sessions", "activities"):
                    await self.store.db[collection].update_many(
                        {"conversation_id": cid, "user_id": uid, "status": "active"},
                        {
                            "$set": {
                                "status": "cancelled" if cancel_requested else "paused",
                                "paused_by_run": rid,
                            }
                        },
                    )
                if resume:
                    await self._resume_activity(cid, uid, resume)
                conversation = await self.store.db.conversations.find_one_and_update(
                    {"id": cid, "user_id": uid},
                    {"$inc": {"generation": 1}},
                    return_document=ReturnDocument.AFTER,
                )
                ctx = RunContext(
                    rid,
                    cid,
                    uid,
                    conversation["generation"],
                    "pnr_" + secrets.token_urlsafe(32),
                    self.commit_locks[cid],
                )
                run = {
                    "id": rid,
                    "conversation_id": cid,
                    "user_id": uid,
                    "generation": ctx.generation,
                    "status": "running",
                    "event_seq": 0,
                    "created_at": now(),
                }
                await self.store.insert("runs", run)
                await self.store.insert(
                    "messages",
                    {
                        "id": new_id(),
                        "conversation_id": cid,
                        "role": "user",
                        "content": text,
                        "run_id": rid,
                        "created_at": now(),
                    },
                )
                self.contexts[cid] = ctx
                await self._emit_locked(ctx, "started", {"generation": ctx.generation})
            self.tasks[rid] = asyncio.create_task(
                self._execute(ctx, text, resume, cancel_requested), name=f"planet-run-{rid}"
            )
            self.tasks[rid].add_done_callback(lambda task: None if task.cancelled() else task.exception())
            return run

    async def _resume_activity(self, cid: str, uid: str, activity_id: str):
        for collection in ("quiz_sessions", "activities"):
            found = await self.store.get(
                collection, {"id": activity_id, "conversation_id": cid, "user_id": uid, "status": "paused"}
            )
            if found:
                await self.store.db[collection].update_one(
                    {"id": activity_id, "status": "paused"}, {"$set": {"status": "active"}}
                )
                return
        raise ProviderError("not_found", "No resumable activity was found in this conversation.")

    async def emit(self, ctx: RunContext, kind: str, data: dict):
        async with ctx.mutation():
            await self._emit_locked(ctx, kind, data)

    async def _emit_locked(self, ctx: RunContext, kind: str, data: dict):
        run = await self.store.db.runs.find_one_and_update(
            {"id": ctx.run_id}, {"$inc": {"event_seq": 1}}, return_document=ReturnDocument.AFTER
        )
        event = RunEvent(run_id=ctx.run_id, seq=run["event_seq"], kind=kind, data=data)
        await self.store.insert("run_events", event.model_dump(mode="json"))
        self.changed[ctx.run_id].set()

    async def _execute(self, ctx: RunContext, text: str, resume: str | None, cancel_requested=False):
        marker = current_run.set(ctx)
        start = time.monotonic()
        try:
            if self.engine is None and not cancel_requested:
                raise ProviderError(
                    "agent_not_configured",
                    "Catalog tools are ready. Configure ANTHROPIC_API_KEY and set AGENT_MODE=live to chat with the Jazzmine agent.",
                )
            async with asyncio.timeout(self.settings.run_timeout_seconds):
                answer = (
                    (
                        "تم إلغاء المهمة."
                        if re.search(r"[\u0600-\u06ff]", text)
                        else "La tâche est annulée."
                        if normalize(text) in {"annule", "annuler", "arrete"}
                        else "The current task is cancelled."
                    )
                    if cancel_requested
                    else await self.engine.chat(
                        ctx, text, lambda kind, data: self.emit(ctx, kind, data), resume=resume
                    )
                )
            async with ctx.mutation():
                answer = redact(answer)
                events = await self.store.many(
                    "run_events", {"run_id": ctx.run_id, "kind": "tool_result"}, sort=[("seq", 1)]
                )
                await self.store.insert(
                    "messages",
                    {
                        "id": new_id(),
                        "conversation_id": ctx.conversation_id,
                        "role": "assistant",
                        "content": answer,
                        "cards": result_cards(events),
                        "run_id": ctx.run_id,
                        "created_at": now(),
                    },
                )
                await self._emit_locked(ctx, "message", {"text": answer})
                await self.store.db.runs.update_one(
                    {"id": ctx.run_id, "status": "running"},
                    {"$set": {"status": "completed", "ended_at": now()}},
                )
                await self._emit_locked(ctx, "completed", {})
                ctx.closed = True
        except (asyncio.CancelledError, StaleRun):
            # The supervisor, not the cancelled worker, owns terminal state changes.
            raise
        except Exception as exc:
            if not ctx.closed:
                async with ctx.mutation():
                    error = (
                        {"code": exc.code, "message": exc.message}
                        if isinstance(exc, ProviderError)
                        else {
                            "code": "timeout" if isinstance(exc, TimeoutError) else "agent_error",
                            "message": "This turn timed out. You can retry or resume the activity."
                            if isinstance(exc, TimeoutError)
                            else "The agent could not finish this turn. Check the local diagnostic report.",
                        }
                    )
                    await self.store.db.runs.update_one(
                        {"id": ctx.run_id},
                        {
                            "$set": {
                                "status": "failed",
                                "ended_at": now(),
                                "error": error,
                                "diagnostic": {"exception_type": type(exc).__name__},
                            }
                        },
                    )
                    await self._emit_locked(ctx, "failed", error)
                    for collection in ("quiz_sessions", "activities"):
                        await self.store.db[collection].update_many(
                            {"conversation_id": ctx.conversation_id, "status": "active"},
                            {"$set": {"status": "paused"}},
                        )
                    ctx.closed = True
        finally:
            for child in list(ctx.children):
                if child is not asyncio.current_task() and not child.done():
                    child.cancel()
            # Safe telemetry: operation names, counters, durations and token usage only.
            await self.store.db.runs.update_one(
                {"id": ctx.run_id},
                {
                    "$set": {
                        "duration_ms": round((time.monotonic() - start) * 1000),
                        "telemetry": ctx.telemetry,
                        "counters": ctx.counters,
                    }
                },
            )
            current_run.reset(marker)

    async def _stop(self, ctx: RunContext, status: str, paused_by: str | None = None):
        async with ctx.commit_lock:
            if ctx.closed:
                return
            ctx.closed = True  # revoke gateway capabilities before cancelling requests
            await self.store.client[self.settings.mongo_db + "_jazzmine"].messages.update_many(
                {"_planet_run_id": ctx.run_id, "role": "assistant"}, {"$set": {"is_flagged": True}}
            )
            await self.store.db.runs.update_one(
                {"id": ctx.run_id, "status": "running"}, {"$set": {"status": status, "ended_at": now()}}
            )
            for collection in ("quiz_sessions", "activities"):
                await self.store.db[collection].update_many(
                    {"conversation_id": ctx.conversation_id, "user_id": ctx.user_id, "status": "active"},
                    {"$set": {"status": status, "paused_by_run": paused_by}},
                )
            await self._emit_locked(ctx, status, {})
        task = self.tasks.get(ctx.run_id)
        workers = {t for t in [task, *ctx.children] if t and not t.done()}
        for worker in workers:
            worker.cancel()
        if workers:
            await asyncio.wait(workers, timeout=5)

    async def cancel(self, rid: str, uid: str):
        run = await self.owned_run(rid, uid)
        cid = run["conversation_id"]
        async with self.locks[cid]:
            ctx = self.contexts.get(cid)
            if ctx and ctx.run_id == rid and not ctx.closed:
                await self._stop(ctx, "cancelled")
            # A completed turn can still have an active multi-turn activity.
            elif ctx is None or ctx.run_id == rid:
                async with self.commit_locks[cid]:
                    for collection in ("quiz_sessions", "activities"):
                        await self.store.db[collection].update_many(
                            {"conversation_id": cid, "user_id": uid, "status": "active"},
                            {"$set": {"status": "cancelled"}},
                        )
        return await self.owned_run(rid, uid)

    def authorize(self, capability: str) -> RunContext:
        for ctx in self.contexts.values():
            if secrets.compare_digest(ctx.capability, capability):
                ctx.check()
                return ctx
        raise StaleRun("Invalid or expired run capability.")

    async def shutdown(self):
        for ctx in list(self.contexts.values()):
            if not ctx.closed:
                await self._stop(ctx, "paused")
        tasks = [t for t in self.tasks.values() if not t.done()]
        if tasks:
            await asyncio.wait(tasks, timeout=5)
