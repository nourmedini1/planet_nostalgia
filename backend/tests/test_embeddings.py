import asyncio
import json
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from planet_nostalgia.context import current_run, StaleRun
from planet_nostalgia.embeddings import OpenRouterEmbeddings
from planet_nostalgia.memory import EpisodicMemory
from planet_nostalgia.providers import ProviderError
from planet_nostalgia.search import SemanticIndex


def response_for(request, dimensions=128):
    payload = json.loads(request.content)
    return httpx.Response(
        200,
        json={
            "data": list(
                reversed(
                    [
                        {"index": i, "embedding": [1.0, float(i)] + [0.0] * (dimensions - 2)}
                        for i in range(len(payload["input"]))
                    ]
                )
            ),
            "usage": {"total_tokens": 12},
        },
    )


async def test_openrouter_text_images_shared_space_cache_and_order(settings, store):
    settings.openrouter_api_key = SecretStr("test-only")
    settings.embedding_dimensions = 128
    calls = []

    def transport(request):
        calls.append(json.loads(request.content))
        return response_for(request)

    embedder = OpenRouterEmbeddings(
        settings, store, httpx.AsyncClient(transport=httpx.MockTransport(transport))
    )
    text = await embedder.text(["a blue robot", "un robot bleu"])
    assert len(text) == 2 and text[0][0] == 1 and text[1][0] < 1
    assert await embedder.text(["a blue robot", "un robot bleu"]) == text
    assert len(calls) == 1
    portraits = await embedder.images(["https://static.tvmaze.com/portrait.jpg"])
    assert len(portraits[0]) == len(text[0]) == 128
    assert calls[-1]["input"][0]["content"][0]["type"] == "image_url"
    assert calls[-1]["model"] == calls[0]["model"] == "google/gemini-embedding-2"
    with pytest.raises(ProviderError, match="approved"):
        await embedder.images(["http://127.0.0.1/private"])
    await embedder.close()


@pytest.mark.parametrize("invalid", [[], [0.0] * 128, [1.0] * 127, [float("inf")] * 128])
async def test_malformed_embedding_rejected(settings, store, invalid):
    settings.openrouter_api_key = SecretStr("test-only")
    settings.embedding_dimensions = 128

    def transport(_):
        # Use content so the fixture can represent Infinity without HTTPX's encoder refusing it first.
        return httpx.Response(200, content=json.dumps({"data": [{"index": 0, "embedding": invalid}]}))

    embedder = OpenRouterEmbeddings(
        settings, store, httpx.AsyncClient(transport=httpx.MockTransport(transport))
    )
    with pytest.raises(ProviderError, match="malformed"):
        await embedder.text(["hello"])
    assert await store.db.cache.count_documents({}) == 0
    await embedder.close()


async def test_batch_fallback_preserves_account_privacy(settings, store):
    settings.openrouter_api_key = SecretStr("test-only")
    settings.embedding_dimensions = 128
    calls = []

    def transport(request):
        payload = json.loads(request.content)
        calls.append(payload)
        assert "provider" not in payload  # Never weaken the account's policy.
        if len(payload["input"]) > 1:
            return httpx.Response(
                404,
                json={
                    "error": {
                        "metadata": {
                            "routing_funnel": [
                                {"step": "Filter Vertex Prompt-Prefix by Batch Support", "endpoint_count": 1}
                            ],
                            "ineligibility_reasons": [{"reason": "zdr-violation-by-account"}],
                        }
                    }
                },
            )
        return response_for(request)

    embedder = OpenRouterEmbeddings(
        settings, store, httpx.AsyncClient(transport=httpx.MockTransport(transport))
    )
    assert len(await embedder.text(["first", "second"])) == 2
    assert [len(c["input"]) for c in calls] == [2, 1, 1]
    assert len(await embedder.text(["third", "fourth"])) == 2
    assert [len(c["input"]) for c in calls] == [2, 1, 1, 1, 1]
    await embedder.close()


async def test_embedding_cancellation_and_stale_response_cannot_cache(settings, store, ctx):
    settings.openrouter_api_key = SecretStr("test-only")
    settings.embedding_dimensions = 128
    entered, finish = asyncio.Event(), asyncio.Event()

    async def transport(request):
        entered.set()
        await finish.wait()
        return response_for(request)

    embedder = OpenRouterEmbeddings(
        settings, store, httpx.AsyncClient(transport=httpx.MockTransport(transport))
    )
    marker = current_run.set(ctx)
    task = asyncio.create_task(embedder.text(["hello"]))
    await entered.wait()
    ctx.closed = True
    finish.set()
    with pytest.raises(StaleRun):
        await task
    assert await store.db.cache.count_documents({}) == 0
    current_run.reset(marker)
    await embedder.close()


async def test_late_provider_response_cannot_cache_after_run_replaced(settings, store, ctx):
    from planet_nostalgia.providers import Providers

    entered, finish = asyncio.Event(), asyncio.Event()

    async def transport(_request):
        entered.set()
        await finish.wait()
        return httpx.Response(200, json=[])

    provider = Providers(settings, store, httpx.AsyncClient(transport=httpx.MockTransport(transport)))
    marker = current_run.set(ctx)
    task = asyncio.create_task(provider.search("late response", "tvmaze"))
    try:
        await entered.wait()
        ctx.closed = True
        finish.set()
        with pytest.raises(StaleRun):
            await task
        assert await store.db.cache.count_documents({}) == 0
    finally:
        current_run.reset(marker)
        await provider.close()


async def test_real_qdrant_memory_isolation_and_rebuild(settings, store):
    settings.openrouter_api_key = SecretStr("test-only")
    settings.embedding_dimensions = 128
    semantic = SemanticIndex(settings, store)
    await semantic.embeddings.client.aclose()
    semantic.embeddings.client = httpx.AsyncClient(transport=httpx.MockTransport(response_for))
    semantic.embeddings.namespace = "test_" + uuid4().hex
    memory = EpisodicMemory(store, semantic)
    try:
        await memory.initialize()
        for uid, cid in (("user-one", "a"), ("user-one", "b"), ("user-two", "c")):
            await memory.memorize(
                user_id=uid,
                conversation_id=cid,
                agent_id="nostalgia",
                start_index=0,
                end_index=1,
                short_summary="Cartoon memory " + cid,
                long_summary="Private preference " + uid,
            )
        result = await memory.recall("cartoons", "user-one", "nostalgia", "a")
        assert [m["conversation_id"] for m in result["same_conversation"]] == ["a"]
        assert [m["conversation_id"] for m in result["previous_conversations"]] == ["b"]
        await semantic.client.delete_collection(memory.collection)
        assert await memory.rebuild() == 3
        assert (await memory.recall("cartoons", "user-two", "nostalgia", "c"))["previous_conversations"] == []
    finally:
        await semantic.client.delete_collection(memory.collection)
        await semantic.close()


async def test_character_image_index_never_uses_voice_actor(settings, store):
    settings.openrouter_api_key = SecretStr("test-only")
    settings.embedding_dimensions = 128
    semantic = SemanticIndex(settings, store)
    calls = []

    async def images(urls):
        calls.extend(urls)
        return [[1.0] + [0.0] * 127 for _ in urls]

    semantic.embeddings.images = images
    assert (
        await semantic.index_character_image(
            {"id": "actor-only", "images": [{"kind": "actor", "url": "https://image.tmdb.org/actor.jpg"}]}
        )
        == 0
    )
    assert not calls
    await semantic.close()


async def test_recommendation_does_not_apply_exact_title_cutoff(store, show):
    from planet_nostalgia.search import Search

    base = await store.get("shows", {"id": "spongebob"})
    related = {
        **base,
        "id": "related-series",
        "title": "Underwater Friends",
        "aliases": {},
        "original_title": None,
    }
    await store.insert("shows", related)

    class Semantic:
        async def search_evidence(self, _query):
            return {"spongebob": {"score": 1.0}, "related-series": {"score": 0.65}}

    result = await Search(store, Semantic()).recommend(base)
    assert result["results"] and result["results"][0]["show"]["id"] == "related-series"
