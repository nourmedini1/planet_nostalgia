"""Cancel actual in-flight provider calls; never substitute fixture transports."""

import asyncio
import json
import secrets
import time
from uuid import uuid4

from planet_nostalgia.config import ROOT, Settings
from planet_nostalgia.context import RunContext, current_run
from planet_nostalgia.db import Store
from planet_nostalgia.models import now
from planet_nostalgia.search import SemanticIndex
from planet_nostalgia.tools import ToolService


async def main():
    settings = Settings()
    store = Store(settings)
    service = ToolService(settings, store, semantic=SemanticIndex(settings, store))
    report = {
        "at": now(),
        "scope": "Actual HTTP requests observed at dispatch, then cancelled while pending.",
        "checks": [],
    }
    show = await store.get("shows", {"title": "SpongeBob SquarePants"})
    portrait = await store.get("characters", {"images.kind": "character", "traits": []})
    try:
        for phase in (
            "claude",
            "serper",
            "embedding_text",
            "embedding_image",
            "image_analysis",
            "quiz_generation",
        ):
            ctx = RunContext(
                uuid4().hex,
                "cancel-" + uuid4().hex,
                "live-cancellation-evaluator",
                1,
                "pnr_" + secrets.token_urlsafe(32),
                asyncio.Lock(),
            )
            marker = current_run.set(ctx)
            entered = asyncio.Event()
            client = (
                service.providers.client
                if phase == "serper"
                else service.semantic.embeddings.client
                if phase.startswith("embedding")
                else service.claude.client._client
            )

            async def dispatch(_request):
                entered.set()

            original_hooks = list(client.event_hooks.get("request", []))
            client.event_hooks["request"] = original_hooks + [dispatch]
            unique = uuid4().hex
            url = next(i["url"] for i in portrait["images"] if i["kind"] == "character")
            operations = {
                "claude": lambda: service.claude.json(
                    "Return a JSON object with a short cartoon description.", {"request": unique}
                ),
                "serper": lambda: service.providers.web_search("Wakfu Yugo official " + unique),
                "embedding_text": lambda: service.semantic.embeddings.text(
                    ["Blue robot cat live cancellation " + unique]
                ),
                "embedding_image": lambda: service.semantic.embeddings.images([url + "?live_test=" + unique]),
                "image_analysis": lambda: service.call(
                    "enrich_character", {"character_id": portrait["id"]}, ctx
                ),
                "quiz_generation": lambda: service.call(
                    "create_quiz", {"show_id": show["id"], "count": 5}, ctx
                ),
            }
            task = asyncio.create_task(operations[phase]())
            try:
                await asyncio.wait_for(entered.wait(), timeout=30)
                await asyncio.sleep(0.08)
                was_pending = not task.done()
                started = time.monotonic()
                ctx.closed = True
                task.cancel()
                cancelled = False
                try:
                    await task
                except asyncio.CancelledError:
                    cancelled = True
                await asyncio.sleep(0.2)
                quizzes = await store.db.quiz_sessions.count_documents(
                    {"conversation_id": ctx.conversation_id}
                )
                char = await store.get("characters", {"id": portrait["id"]})
                row = {
                    "phase": phase,
                    "request_dispatched": True,
                    "was_pending": was_pending,
                    "cancelled": cancelled,
                    "cancellation_and_observation_ms": round((time.monotonic() - started) * 1000),
                    "no_quiz_written": quizzes == 0,
                    "character_unchanged": char == portrait,
                }
            except TimeoutError:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                row = {
                    "phase": phase,
                    "passed": False,
                    "error": "No outgoing request observed within 30 seconds",
                }
            finally:
                client.event_hooks["request"] = original_hooks
                current_run.reset(marker)
            row["passed"] = all(
                row.get(k, False)
                for k in (
                    "request_dispatched",
                    "was_pending",
                    "cancelled",
                    "no_quiz_written",
                    "character_unchanged",
                )
            )
            report["checks"].append(row)
            (ROOT / "reports/live-cancellation.json").write_text(json.dumps(report, indent=2))
            print(json.dumps(row), flush=True)
    finally:
        await service.close()
        await store.close()


asyncio.run(main())
