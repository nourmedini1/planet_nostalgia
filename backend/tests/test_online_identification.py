import asyncio

import pytest
from pydantic import SecretStr

from planet_nostalgia.catalog import source
from planet_nostalgia.context import StaleRun
from planet_nostalgia.providers import ProviderError
from planet_nostalgia.tools import ToolService


class IdentificationClaude:
    def __init__(self, *, insufficient=False, invalid=False):
        self.insufficient, self.invalid = insufficient, invalid

    async def json(self, system, payload, **kwargs):
        if system.startswith("Plan an animated-series"):
            return {
                "title_queries": ["Unseeded Robot Series"],
                "web_query": "teenage robot heroine cartoon",
                "precision_query": 'animated series "teenage" "robot"',
                "needs_more_clues": self.insufficient,
                "follow_up": "What did she do?",
                "scene_clues": [],
                "retrieval_terms": [],
                "season_numbers": [],
            }
        return {
            "matches": [
                {
                    "candidate_id": "invented:999" if self.invalid else "tvmaze:99123",
                    "fit": "strong",
                    "supporting_clues": ["Teenage robot girl"],
                    "conflicting_clues": [],
                    "evidence_quote": "A teenage robot girl saves Earth.",
                    "evidence_id": "tvmaze:99123:synopsis",
                    "scene_support": "not_applicable",
                    "central_clue_support": "distinctive",
                }
            ],
            "follow_up": "",
        }

    async def close(self):
        pass


async def setup_online(settings, store, monkeypatch, *, insufficient=False, invalid=False):
    settings.anthropic_api_key = SecretStr("fixture")
    services = ToolService(
        settings, store, claude=IdentificationClaude(insufficient=insufficient, invalid=invalid)
    )
    calls = []

    async def discover(query, **kwargs):
        calls.append(query)
        return {
            "candidates": [
                {
                    "provider": "tvmaze",
                    "external_id": "99123",
                    "title": "Unseeded Robot Series",
                    "description": "A teenage robot girl saves Earth.",
                    "date": "2003-01-01",
                    "sources": [
                        source("tvmaze", "99123", "https://www.tvmaze.com/shows/99123/robot").model_dump()
                    ],
                }
            ],
            "provider_errors": [],
        }

    async def bundle(provider, external_id):
        assert (provider, external_id) == ("tvmaze", "99123")
        return {
            "show": {
                "id": 99123,
                "name": "Unseeded Robot Series",
                "url": "https://www.tvmaze.com/shows/99123/robot",
                "summary": "A teenage robot girl saves Earth.",
                "externals": {},
            },
            "cast": [],
            "aliases": [],
            "episodes": [],
        }

    async def no_web(*args):
        raise ProviderError("missing_credentials", "Fixture research unavailable")

    monkeypatch.setattr(services.catalog, "discover", discover)
    monkeypatch.setattr(services.providers, "bundle", bundle)
    monkeypatch.setattr(services.providers, "web_search", no_web)
    return services, calls


async def test_identification_fixture_matches_actual_generation_contract():
    from planet_nostalgia.response_schemas import IDENTIFICATION_PLAN, IDENTIFICATION_MATCHES

    model = IdentificationClaude()
    plan = await model.json("Plan an animated-series", {})
    matches = await model.json("Compare clues", {})
    assert set(plan) == set(IDENTIFICATION_PLAN["properties"])
    assert set(matches) == set(IDENTIFICATION_MATCHES["properties"])
    contract = IDENTIFICATION_MATCHES["properties"]["matches"]["items"]
    assert set(matches["matches"][0]) == set(contract["properties"]) == set(contract["required"])


async def test_online_identification_imports_non_seed_show_with_sources(
    settings, store, show, ctx, monkeypatch
):
    services, calls = await setup_online(settings, store, monkeypatch)
    try:
        assert await store.db.shows.count_documents({"title": "Unseeded Robot Series"}) == 0
        for _ in range(2):
            result = await services.call("identify_show", {"description": "robot teenager girl"}, ctx)
            assert result.ok
            assert [r["show"]["title"] for r in result.data["results"]] == ["Unseeded Robot Series"]
            assert result.data["search_scope"] == "online_apis_and_imported_catalog"
            assert result.sources[0].provider == "tvmaze"
        assert calls == ["Unseeded Robot Series"] * 2
        assert await store.db.shows.count_documents({"title": "Unseeded Robot Series"}) == 1
    finally:
        await services.close()


async def test_insufficient_clues_do_not_search_or_show_unrelated_cards(
    settings, store, show, ctx, monkeypatch
):
    services, calls = await setup_online(settings, store, monkeypatch, insufficient=True)
    try:
        result = await services.call("identify_show", {"appearance": "blue"}, ctx)
        assert result.ok and result.data["needs_clarification"]
        assert result.data["results"] == [] and calls == []
    finally:
        await services.close()


async def test_unverified_model_candidate_is_not_imported(settings, store, ctx, monkeypatch):
    services, _ = await setup_online(settings, store, monkeypatch, invalid=True)
    try:
        result = await services.call("identify_show", {"description": "robot teenager girl"}, ctx)
        assert result.ok and result.data["needs_clarification"]
        assert result.data["results"] == []
        assert result.data["provider_errors"][0]["code"] == "missing_credentials"
        assert await store.db.shows.count_documents({}) == 0
    finally:
        await services.close()


async def test_online_import_is_fenced_after_cancellation(settings, store, ctx, monkeypatch):
    services, _ = await setup_online(settings, store, monkeypatch)
    original = services.providers.bundle
    entered, release = asyncio.Event(), asyncio.Event()

    async def delayed(*args):
        entered.set()
        await release.wait()
        return await original(*args)

    monkeypatch.setattr(services.providers, "bundle", delayed)
    try:
        task = asyncio.create_task(
            services.call("identify_show", {"description": "robot teenager girl"}, ctx)
        )
        await asyncio.wait_for(entered.wait(), 5)
        ctx.closed = True
        release.set()
        with pytest.raises(StaleRun):
            await task
        assert await store.db.shows.count_documents({}) == 0
    finally:
        await services.close()


@pytest.mark.parametrize(
    "mode", ["verified", "premise_only", "conflict", "invented_quote", "generic", "weak_fragment"]
)
async def test_scene_needs_episode_evidence(settings, store, ctx, monkeypatch, mode):
    services, _ = await setup_online(settings, store, monkeypatch)
    original = services.claude.json

    async def model(system, payload, **kwargs):
        data = await original(system, payload, **kwargs)
        if "title_queries" in data:
            data.update(
                scene_clues=["A robot girl rescues a kitten in a flooded library"],
                retrieval_terms=["kitten", "flood", "library"],
                season_numbers=[],
            )
            if mode == "weak_fragment":
                data["retrieval_terms"] = ["phone", "theft", "laboratory", "creature"]
        else:
            match = data["matches"][0]
            match["scene_support"] = "supported"
            if mode != "premise_only":
                match["evidence_id"] = "tvmaze:episode:17"
                match["evidence_quote"] = "A robot girl rescues a kitten in a flooded library."
            if mode == "conflict":
                match["conflicting_clues"] = ["The user remembers a dog, not a kitten"]
            if mode == "invented_quote":
                match["evidence_quote"] = "A robot girl saves a dog in a burning school."
            if mode == "generic":
                match["central_clue_support"] = "generic"
            if mode == "weak_fragment":
                match["scene_support"] = "partial"
                match["conflicting_clues"] = [
                    "The remembered theft is not described",
                    "The laboratory is not described",
                ]
        return data

    async def request(provider, path, **kwargs):
        assert path == "/shows/99123/episodes"
        return [
            {
                "id": 17,
                "name": "A wet rescue",
                "season": 1,
                "number": 6,
                "summary": "A robot girl rescues a kitten in a flooded library.",
                "url": "https://www.tvmaze.com/episodes/17",
            }
        ]

    monkeypatch.setattr(services.claude, "json", model)
    monkeypatch.setattr(services.providers, "request", request)
    try:
        result = await services.call("identify_show", {"description": "kitten library flooding scene"}, ctx)
        assert result.ok
        if mode == "verified":
            assert not result.data["needs_clarification"]
            assert any(ref.id == "tvmaze:episode:17" for ref in result.sources)
        else:
            assert result.data["needs_clarification"] and result.data["follow_up"]
            assert all(row["fit"] == "possible" for row in result.data["results"])
        if mode in {"invented_quote", "generic", "weak_fragment"}:
            assert result.data["results"] == []
    finally:
        await services.close()


async def test_cancelling_scene_search_cancels_episode_request(settings, store, ctx, monkeypatch):
    services, _ = await setup_online(settings, store, monkeypatch)
    original = services.claude.json
    entered, cancelled = asyncio.Event(), asyncio.Event()

    async def model(system, payload, **kwargs):
        result = await original(system, payload, **kwargs)
        if "title_queries" in result:
            result["scene_clues"] = ["library flooding"]
        return result

    async def request(*args, **kwargs):
        entered.set()
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.set()

    monkeypatch.setattr(services.claude, "json", model)
    monkeypatch.setattr(services.providers, "request", request)
    task = asyncio.create_task(services.call("identify_show", {"description": "library flood"}, ctx))
    try:
        await asyncio.wait_for(entered.wait(), 3)
        ctx.closed = True
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert cancelled.is_set()
        assert not await store.many("shows")
        assert not await store.many("activities")
    finally:
        task.cancel()
        await services.close()


async def test_saved_candidates_still_get_episode_evidence(settings, store, ctx, monkeypatch):
    services, _ = await setup_online(settings, store, monkeypatch)
    await services.catalog.import_show("tvmaze", "99123", ctx)
    original = services.claude.json

    async def model(system, payload, **kwargs):
        data = await original(system, payload, **kwargs)
        if "title_queries" in data:
            data.update(scene_clues=["flooded library"], retrieval_terms=["flood", "library"])
        else:
            data["matches"][0].update(
                evidence_id="tvmaze:episode:17",
                scene_support="supported",
                evidence_quote="A teenage robot girl saves Earth in a flooded library.",
            )
        return data

    async def discover(*args, **kwargs):
        return {"candidates": [], "provider_errors": []}

    async def request(*args, **kwargs):
        return [
            {
                "id": 17,
                "name": "Flood",
                "season": 1,
                "number": 1,
                "summary": "A teenage robot girl saves Earth in a flooded library.",
                "url": "https://www.tvmaze.com/episodes/17",
            }
        ]

    monkeypatch.setattr(services.claude, "json", model)
    monkeypatch.setattr(services.catalog, "discover", discover)
    monkeypatch.setattr(services.providers, "request", request)
    try:
        result = await services.call("identify_show", {"description": "robot girl flooded library"}, ctx)
        assert result.ok and not result.data["needs_clarification"]
        assert result.data["results"][0]["show"]["title"] == "Unseeded Robot Series"
        assert result.data["results"][0]["evidence"]["kind"] == "episode"
    finally:
        await services.close()
