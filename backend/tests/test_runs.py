import asyncio

import httpx
import pytest

from planet_nostalgia.api import create_app
from planet_nostalgia.context import StaleRun
from planet_nostalgia.models import now
from planet_nostalgia.runs import RunSupervisor


class BlockingEngine:
    def __init__(self, store):
        self.store = store
        self.entered = asyncio.Event()
        self.cancelled = asyncio.Event()

    async def chat(self, ctx, text, emit, resume=None):
        if text == "wait":
            async with ctx.mutation():
                await self.store.put(
                    "activities",
                    {"id": "saved"},
                    {
                        "id": "saved",
                        "kind": "identify",
                        "user_id": ctx.user_id,
                        "conversation_id": ctx.conversation_id,
                        "status": "active",
                        "clues": {},
                    },
                )
            self.entered.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                self.cancelled.set()
                # Even a worker that mishandles cancellation cannot commit a late result.
                with pytest.raises(StaleRun):
                    async with ctx.mutation():
                        await self.store.insert("messages", {"content": "STALE"})
                return "STALE"
        await emit("progress", {"status": "fixture"})
        return "Fixture response: " + text


async def conversation(store, cid="c1", uid="u1"):
    await store.insert("conversations", {"id": cid, "user_id": uid, "generation": 0, "created_at": now()})


async def test_new_message_revokes_old_run_and_preserves_checkpoint(settings, store):
    await conversation(store)
    engine = BlockingEngine(store)
    supervisor = RunSupervisor(settings, store, engine)
    old = await supervisor.start("c1", "u1", "wait")
    await asyncio.wait_for(engine.entered.wait(), 2)
    capability = supervisor.contexts["c1"].capability
    new = await supervisor.start("c1", "u1", "new topic")
    await supervisor.tasks[new["id"]]
    assert engine.cancelled.is_set()
    assert (await store.get("runs", {"id": old["id"]}))["status"] == "paused"
    task = await store.get("activities", {"id": "saved"})
    assert task["status"] == "paused" and task["paused_by_run"] == new["id"]
    assert not await store.get("messages", {"content": "STALE"})
    with pytest.raises(StaleRun):
        supervisor.authorize(capability)
    resumed = await supervisor.start("c1", "u1", "resume", resume="saved")
    await supervisor.tasks[resumed["id"]]
    assert (await store.get("activities", {"id": "saved"}))["status"] == "active"
    await supervisor.shutdown()


async def test_explicit_cancel_ends_activity_and_users_are_isolated(settings, store):
    await conversation(store)
    await conversation(store, "c2", "u2")
    engine = BlockingEngine(store)
    supervisor = RunSupervisor(settings, store, engine)
    run = await supervisor.start("c1", "u1", "wait")
    await engine.entered.wait()
    other = await supervisor.start("c2", "u2", "hello")
    await supervisor.tasks[other["id"]]
    with pytest.raises(Exception, match="Run not found"):
        await supervisor.cancel(run["id"], "u2")
    await supervisor.cancel(run["id"], "u1")
    assert (await store.get("activities", {"id": "saved"}))["status"] == "cancelled"
    with pytest.raises(Exception, match="No resumable"):
        await supervisor.start("c1", "u1", "resume", resume="saved")
    assert (await store.get("runs", {"id": other["id"]}))["status"] == "completed"
    await supervisor.shutdown()


async def test_restart_recovers_runs_and_pauses_activities(store):
    await store.insert("runs", {"id": "unfinished", "status": "running"})
    await store.insert("quiz_sessions", {"id": "q", "status": "active"})
    await store.insert("activities", {"id": "a", "status": "active"})
    await store.recover()
    assert (await store.get("runs", {"id": "unfinished"}))["status"] == "interrupted"
    for collection in ("quiz_sessions", "activities"):
        assert (await store.many(collection))[0]["status"] == "paused"


async def test_api_sessions_sse_replay_sdk_and_ownership(settings, store, show):
    engine = BlockingEngine(store)
    app = create_app(settings, engine_override=engine)
    async with app.router.lifespan_context(app):
        async with (
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as a,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as b,
        ):
            assert (await a.get("/api/v1/conversations")).status_code == 401
            for client in (a, b):
                assert (await client.post("/api/v1/sessions")).status_code == 200
            account = await a.post(
                "/api/v1/auth/register",
                json={
                    "email": "fan@example.test",
                    "password": "StrongPassword123",
                    "display_name": "Fan",
                },
            )
            assert account.status_code == 201
            c = (await a.post("/api/v1/conversations", json={})).json()
            assert (await b.get("/api/v1/conversations/" + c["id"])).status_code == 404
            assert (await a.get("/api/v1/shows?min_rating=11")).status_code == 422
            for value in (4.5, True, 11):
                assert (
                    await a.put("/api/v1/shows/spongebob/review", json={"rating": value})
                ).status_code == 422
            for value in (7, 8):
                assert (
                    await a.put(
                        "/api/v1/shows/spongebob/review", json={"rating": value, "comment": "Fixture review"}
                    )
                ).status_code == 200
            assert (await b.put(
                "/api/v1/shows/spongebob/review", json={"rating": 7, "comment": "Guest review"}
            )).status_code == 401
            assert await store.db.reviews.count_documents({"show_id": "spongebob"}) == 1
            r = (await a.post(f"/api/v1/conversations/{c['id']}/messages", json={"text": "hello"})).json()
            await app.state.supervisor.tasks[r["id"]]
            events = await a.get(f"/api/v1/runs/{r['id']}/events")
            assert "event: completed" in events.text and "Fixture response" in events.text
            replay = await a.get(f"/api/v1/runs/{r['id']}/events", headers={"Last-Event-ID": "2"})
            assert "event: started" not in replay.text and "event: completed" in replay.text
            assert (await b.get(f"/api/v1/runs/{r['id']}/events")).status_code == 404
            sdk = await a.post(
                "/api/v1/sdk/chat/stream",
                json={"conversation_id": c["id"], "message": "bonjour", "user_id": "forged"},
            )
            assert "event: done" in sdk.text and "bonjour" in sdk.text and "forged" not in sdk.text


async def test_cancellation_propagates_to_provider_http(settings, store):
    from planet_nostalgia.providers import Providers

    entered, cancelled = asyncio.Event(), asyncio.Event()

    async def transport(_):
        entered.set()
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    providers = Providers(settings, store, httpx.AsyncClient(transport=httpx.MockTransport(transport)))
    task = asyncio.create_task(providers.search("test", "tvmaze"))
    await entered.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert cancelled.is_set()
    assert await store.db.cache.count_documents({}) == 0
    await providers.close()


async def test_cancel_during_quiz_generation_prevents_session(settings, store, show, ctx):
    from planet_nostalgia.tools import ToolService

    entered = asyncio.Event()

    class BlockingClaude:
        async def json(self, *_args, **_kwargs):
            entered.set()
            await asyncio.Event().wait()

        async def close(self):
            pass

    service = ToolService(settings, store, claude=BlockingClaude())
    task = asyncio.create_task(service.call("create_quiz", {"show_id": show["id"]}, ctx))
    await entered.wait()
    ctx.closed = True
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await store.db.quiz_sessions.count_documents({}) == 0
    await service.close()
