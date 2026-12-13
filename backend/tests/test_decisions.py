import asyncio

import httpx
import pytest
from pydantic import SecretStr

from planet_nostalgia.context import current_run, StaleRun
from planet_nostalgia.decisions import JevDecisions, JevFlowSelector


def response(choice="identify", confidence=0.98):
    return {
        "model": "typesafe/jev-test",
        "answers": {
            "route": {
                "type": "choice",
                "choice": choice,
                "confidence": confidence,
                "probabilities": {"identify": 0.99, "information": 0.01},
            }
        },
        "usage": {"input_tokens": 30, "output_tokens": 5},
    }


async def test_jev_validates_choices_and_low_confidence_falls_back(settings, ctx):
    settings.openrouter_api_key = SecretStr("fixture")
    state = {"data": response()}
    client = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda request: httpx.Response(200, json=state["data"]))
    )
    jev = JevDecisions(settings, client)
    token = current_run.set(ctx)
    try:
        assert (
            await jev.choice("robot girl", {"identify": "clues", "information": "facts"}, "route", "test")
        )["choice"] == "identify"
        for data in [
            response(confidence=0.6),
            response(choice="unregistered"),
            response(confidence=float("nan")),
        ]:
            state["data"] = data
            if data["answers"]["route"]["confidence"] != data["answers"]["route"]["confidence"]:
                # JSON APIs cannot encode NaN; exercise the string conversion validation.
                data["answers"]["route"]["confidence"] = "NaN"
            assert (
                await jev.choice("query", {"identify": "clues", "information": "facts"}, "route", "test")
                is None
            )
        assert ctx.telemetry[0]["accepted"]
        assert not ctx.telemetry[-1]["accepted"]
    finally:
        current_run.reset(token)
        await jev.close()


async def test_jev_cancellation_rejects_late_decision(settings, ctx):
    settings.openrouter_api_key = SecretStr("fixture")
    entered, release = asyncio.Event(), asyncio.Event()

    async def delayed(request):
        entered.set()
        await release.wait()
        return httpx.Response(200, json=response())

    jev = JevDecisions(settings, httpx.AsyncClient(transport=httpx.MockTransport(delayed)))
    token = current_run.set(ctx)
    try:
        task = asyncio.create_task(
            jev.choice("query", {"identify": "clues", "information": "facts"}, "route", "test")
        )
        await entered.wait()
        ctx.closed = True
        release.set()
        with pytest.raises(StaleRun):
            await task
    finally:
        current_run.reset(token)
        await jev.close()


async def test_jev_selector_preserves_native_fallback_and_activity_ids(settings, monkeypatch):
    jev = JevDecisions(settings)
    calls = []

    class Fallback:
        async def select(self, query, **kwargs):
            calls.append(query)
            return "native-result"

    try:
        selector = JevFlowSelector(jev, Fallback(), [])
        assert await selector.select("unrelated query") == "native-result"
        assert calls == ["unrelated query"]

        async def choose(state, criteria, instructions, purpose):
            assert "continue_0" not in criteria  # Old paused task cannot silently continue.
            return {"choice": "resume_0", "confidence": 1}

        monkeypatch.setattr(jev, "choice", choose)
        decision = await jev.activity(
            "resume my quiz", [{"id": "server-owned-id", "kind": "quiz", "just_paused": False}]
        )
        assert decision == {"action": "resume", "activity_id": "server-owned-id"}
    finally:
        await jev.close()
