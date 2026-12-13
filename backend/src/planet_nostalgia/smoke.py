"""Real Docker/framework probes. All paid-provider responses here are labelled fixtures."""

import asyncio
import json
import secrets
import time
from uuid import uuid4

import httpx
from pydantic import SecretStr

from .agent import JazzmineEngine, make_pool
from .context import RunContext, current_run
from .db import Store
from .gateway import Gateway
from .models import now
from .providers import Providers
from .runs import RunSupervisor
from .tools import SCHEMAS, ToolService


class FixtureClaude:
    def __init__(self, settings):
        self.settings = settings

    def require_key(self):
        pass

    async def json(self, system, data, **kwargs):
        if system.startswith("Plan an animated-series"):
            return {
                "title_queries": ["Sandbox Fixture Cartoon"],
                "web_query": "blue robot cartoon",
                "needs_more_clues": False,
                "follow_up": "",
            }
        if system.startswith("Compare remembered clues"):
            row = next(c for c in data["candidates"] if c.get("provider") == "tvmaze")
            return {
                "matches": [
                    {
                        "candidate_id": row["candidate_id"],
                        "fit": "strong",
                        "supporting_clues": ["Blue robot premise (fixture)"],
                        "conflicting_clues": [],
                        "evidence_quote": "A blue robot explores a magical world.",
                    }
                ],
                "follow_up": "",
            }
        if kwargs.get("images"):
            return {"usable": True, "traits": ["Wears a blue hat (test fixture)"]}
        if system.startswith("Create a factual"):
            fact = data["facts"][0]
            return {
                "questions": [
                    {
                        "question": "In which year did the fixture series first air?",
                        "options": ["2001", "2002", "2003", "2004"],
                        "correct_index": 0,
                        "explanation": "The supplied metadata lists 2001.",
                        "evidence_id": fact["id"],
                        "evidence_quote": "First aired: 2001-01-01",
                    }
                ]
            }
        if system.startswith("Independently verify"):
            return {"valid": [True] * len(data["questions"])}
        return {"action": "switch", "activity_id": None}

    async def close(self):
        pass


def fixture_transport(request):
    path, host = request.url.path, request.url.host
    raw = {
        "id": 999001,
        "name": "Sandbox Fixture Cartoon",
        "type": "Animation",
        "language": "English",
        "url": "https://www.tvmaze.com/shows/999001/fixture",
        "summary": "A blue robot explores a magical world.",
        "genres": ["Adventure"],
        "premiered": "2001-01-01",
        "externals": {"imdb": "tt999001"},
    }
    if host == "api.tvmaze.com":
        if path == "/search/shows":
            data = [{"show": raw}]
        elif path.endswith("/cast"):
            data = [
                {
                    "character": {
                        "id": 9991,
                        "name": "Blue Robot",
                        "image": {
                            "original": "https://static.tvmaze.com/uploads/images/original_untouched/fixture.png"
                        },
                    },
                    "person": {"id": 9992, "name": "Fixture Actor", "image": None},
                }
            ]
        elif path.endswith("/akas"):
            data = [{"name": "Le robot bleu"}]
        elif path.endswith("/episodes"):
            data = [
                {
                    "id": 9993,
                    "name": "A beginning",
                    "season": 1,
                    "number": 1,
                    "url": "https://www.tvmaze.com/episodes/9993",
                    "summary": "The robot enters a forest.",
                }
            ]
        else:
            data = raw
    elif host == "www.wikidata.org":
        data = {"query": {"search": []}}
    elif host == "api.themoviedb.org":
        if "/find/" in path:
            data = {"tv_results": [{"id": 999001}]}
        elif path.endswith("/watch/providers"):
            data = {
                "results": {
                    "FR": {
                        "link": "https://www.themoviedb.org/tv/999001/watch?locale=FR",
                        "flatrate": [{"provider_id": 1, "provider_name": "Fixture TV"}],
                    }
                }
            }
        else:
            data = {"results": []}
    elif host == "google.serper.dev":
        data = {"organic": [{"title": "Fixture evidence", "link": raw["url"], "snippet": raw["summary"]}]}
    elif host == "static.tvmaze.com":
        return httpx.Response(
            200, content=b"fixture-image-not-sent-to-real-Claude", headers={"Content-Type": "image/png"}
        )
    elif host == "www.tvmaze.com":
        return httpx.Response(
            200,
            text="<html><p>Fixture evidence: a blue robot.</p></html>",
            headers={"Content-Type": "text/html"},
        )
    else:
        raise AssertionError("Unexpected fixture request host")
    return httpx.Response(200, json=data)


async def sandbox_smoke(settings, _services, *, use_sandbox=True):
    from jazzmine.core.tools.executor import ScriptExecutor
    from docker.errors import NotFound

    test_settings = settings.model_copy(
        update={
            "mongo_db": "planet_smoke_" + uuid4().hex,
            "runtime_dir": settings.runtime_dir / ("smoke_" + uuid4().hex[:8]),
            "max_tool_calls": 50,
            "routing_backend": "claude",
            "tmdb_read_token": SecretStr("fixture"),
            "serper_api_key": SecretStr("fixture"),
        }
    )
    store = Store(test_settings)
    await store.initialize()
    providers = Providers(
        test_settings, store, httpx.AsyncClient(transport=httpx.MockTransport(fixture_transport))
    )
    services = ToolService(test_settings, store, providers=providers, claude=FixtureClaude(test_settings))
    supervisor = RunSupervisor(test_settings, store)
    ctx = RunContext(
        uuid4().hex,
        "fixture-conversation",
        "fixture-user",
        1,
        "pnr_" + secrets.token_urlsafe(32),
        asyncio.Lock(),
    )
    supervisor.contexts[ctx.conversation_id] = ctx
    await store.insert("runs", {"id": ctx.run_id, "event_seq": 0, "status": "running"})
    gateway = Gateway(services, supervisor)
    pool = None
    results = []
    marker = current_run.set(ctx)
    try:
        if use_sandbox:
            await gateway.start()
            registry, pool = await make_pool(test_settings)

        async def invoke(name, args):
            start = time.monotonic()
            if use_sandbox:
                async with pool.checkout("planet") as container:
                    code = (
                        f"r = {name}(arguments={args!r}, capability='current_run')\nemit_result(r.to_dict())"
                    )
                    result = await ScriptExecutor().run(container, code)
                if (
                    not result.success
                    or not isinstance(result.final_data, dict)
                    or not result.final_data.get("success")
                ):
                    raise RuntimeError(f"Sandbox tool {name} failed: {result.error or result.final_data}")
                data = result.final_data["data"]["data"]
            else:
                result = await services.call(name, args, ctx)
                if not result.ok:
                    raise RuntimeError(f"Direct tool {name} failed: {result.error.code}")
                data = result.data
            results.append(
                {"tool": name, "passed": True, "duration_ms": round((time.monotonic() - start) * 1000)}
            )
            print(f"sandbox: {name} passed", flush=True)
            return data

        imported = await invoke("import_show", {"provider": "tvmaze", "external_id": "999001"})
        sid = imported["show"]["id"]
        await invoke("search_catalog", {"query": "robot"})
        await invoke("discover_shows", {"query": "robot"})
        await invoke("show_details", {"show_id": sid})
        chars = await invoke("show_characters", {"show_id": sid})
        await invoke("show_episodes", {"show_id": sid})
        await invoke("identify_show", {"description": "blue robot"})
        await invoke("research_web", {"query": "robot cartoon"})
        await invoke("read_evidence", {"url": "https://www.tvmaze.com/shows/999001/fixture"})
        await invoke("enrich_character", {"character_id": chars["characters"][0]["id"]})
        await invoke("where_to_watch", {"show_id": sid, "country": "FR"})
        await invoke("recommend_shows", {"show_id": sid})
        await invoke("community_opinion", {"show_id": sid})
        quiz = (await invoke("create_quiz", {"show_id": sid, "count": 1}))["quiz"]
        await invoke("quiz_progress", {"quiz_id": quiz["id"]})
        await invoke("quiz_action", {"quiz_id": quiz["id"], "action": "pause"})
        await invoke("quiz_action", {"quiz_id": quiz["id"], "action": "resume"})
        await invoke(
            "answer_quiz", {"quiz_id": quiz["id"], "question_id": quiz["question"]["id"], "option": 0}
        )
        assert {r["tool"] for r in results} == set(SCHEMAS)
        if not use_sandbox:
            return {
                "at": now(),
                "scope": "Direct tool services against MongoDB; fixture provider/Claude responses.",
                "tools": results,
                "unique_tools_passed": len(SCHEMAS),
                "live_paid_providers": False,
            }
        entered, sandbox_id = asyncio.Event(), []

        async def blocked():
            async with pool.checkout("planet") as container:
                sandbox_id.append(container.container_id)
                entered.set()
                await ScriptExecutor().run(container, "import time\ntime.sleep(60)\nemit_result('late')")

        worker = asyncio.create_task(blocked())
        await entered.wait()
        await asyncio.sleep(0.1)
        worker.cancel()
        try:
            await worker
        except asyncio.CancelledError:
            pass
        try:
            await asyncio.to_thread(pool._docker.containers.get, sandbox_id[0])
            raise AssertionError("Interrupted sandbox survived cancellation")
        except NotFound:
            pass
        await invoke("search_catalog", {"query": "robot"})
        return {
            "at": now(),
            "scope": "Real Jazzmine Docker sandboxes and private gateway; fixture provider/Claude responses.",
            "tools": results,
            "unique_tools_passed": len(set(r["tool"] for r in results)),
            "cancelled_container_removed": True,
            "fresh_sandbox_after_cancel": True,
            "live_paid_providers": False,
        }
    finally:
        current_run.reset(marker)
        ctx.closed = True
        if pool:
            await pool.shutdown()
        await gateway.stop()
        await services.close()
        await store.client.drop_database(test_settings.mongo_db)
        await store.close()


async def framework_smoke(settings, services, memory_enabled=True):
    from .search import SemanticIndex
    from jazzmine.core.llm.base import BaseLLM
    from jazzmine.core.llm.types import LLMResponse, LLMUsage

    class ProbeLLM(BaseLLM):
        def generate(self, messages, **kwargs):
            return LLMResponse("<response>Framework fixture response.</response>", LLMUsage(), "fixture")

        async def agenerate(self, messages, **kwargs):
            return self.generate(messages)

        def stream(self, messages, **kwargs):
            yield self.generate(messages).text

        async def astream(self, messages, **kwargs):
            yield self.generate(messages).text

    test_settings = settings.model_copy(
        update={
            "mongo_db": "planet_fw_" + uuid4().hex,
            "runtime_dir": settings.runtime_dir / ("framework_" + uuid4().hex[:8]),
            "openrouter_api_key": SecretStr("fixture"),
            "embedding_backend": "openrouter",
        }
    )
    store = Store(test_settings)
    await store.initialize()
    semantic = SemanticIndex(test_settings, store)
    await semantic.embeddings.client.aclose()

    def fake_embeddings(request):
        payload = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": i, "embedding": [1.0] + [0.0] * (test_settings.embedding_dimensions - 1)}
                    for i in range(len(payload["input"]))
                ],
                "usage": {"total_tokens": 0},
            },
        )

    semantic.embeddings.client = httpx.AsyncClient(transport=httpx.MockTransport(fake_embeddings))
    semantic.embeddings.namespace = "fixture_" + uuid4().hex[:12]
    services = ToolService(test_settings, store, semantic=semantic, claude=FixtureClaude(test_settings))
    engine = JazzmineEngine(test_settings, services)
    cid = "framework-smoke-" + uuid4().hex
    ctx = RunContext(uuid4().hex, cid, cid, 1, "pnr_" + secrets.token_urlsafe(32), asyncio.Lock())
    marker = current_run.set(ctx)
    try:
        await engine.build(llm_override=ProbeLLM("fixture"), memory_enabled=memory_enabled)
        result = await engine.agent.chat(user_id=cid, conversation_id=cid, content="Hello")
        assert "Framework fixture response" in result.response
        wm = await services.store.get("working_memory", {"conversation_id": cid})
        assert wm and wm["user_id"] == cid
        if memory_enabled:
            await engine.episodic.memorize(
                user_id=cid,
                agent_id="planet-nostalgia-v1",
                conversation_id=cid,
                start_index=0,
                end_index=1,
                short_summary="Fixture memory",
                long_summary="A fixture likes cartoon adventures.",
            )
            recalled = await engine.episodic.recall("cartoons", cid, "planet-nostalgia-v1", cid)
            assert recalled["same_conversation"][0]["short_summary"] == "Fixture memory"
        return {
            "at": now(),
            "jazzmine_version": "0.1.42",
            "startup": "passed",
            "chat": "passed",
            "mongodb_working_memory": "passed",
            "qdrant_memory": "passed" if memory_enabled else "not exercised",
            "shutdown": "passed",
            "llm": "fixture, not Claude",
            "embeddings": "fixture OpenRouter HTTP responses, not live",
            "flow_count": len(engine.flows),
        }
    finally:
        await engine.close()
        current_run.reset(marker)
        for memory in (engine.episodic, engine.procedural):
            if memory and await semantic.client.collection_exists(memory.collection):
                await semantic.client.delete_collection(memory.collection)
        await services.close()
        await store.client.drop_database(test_settings.mongo_db)
        await store.client.drop_database(test_settings.mongo_db + "_jazzmine")
        await store.close()
