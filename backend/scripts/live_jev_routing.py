"""Live Jev/Claude cascade evaluation; all inputs below are synthetic test cases."""

import asyncio
import json
import time
from uuid import uuid4

from jazzmine.core.flows import BaseFlow, FlowSelector
from planet_nostalgia.agent import make_flows
from planet_nostalgia.config import Settings, ROOT
from planet_nostalgia.context import RunContext, current_run
from planet_nostalgia.db import Store
from planet_nostalgia.decisions import JevDecisions, JevFlowSelector
from planet_nostalgia.evaluation import CASES
from planet_nostalgia.jazzmine_adapters import PlanetClaude
from planet_nostalgia.memory import ProceduralMemory
from planet_nostalgia.models import now
from planet_nostalgia.search import SemanticIndex


async def main():
    settings = Settings()
    store = Store(settings)
    semantic = SemanticIndex(settings, store)
    llm = PlanetClaude(
        api_key=settings.anthropic_api_key.get_secret_value(), model=settings.anthropic_model, max_tokens=1500
    )
    flows = make_flows()
    jev = JevDecisions(settings)
    selector = JevFlowSelector(
        jev,
        FlowSelector(
            llm, BaseFlow.registry, ProceduralMemory(store, semantic), "planet-nostalgia-v1", top_k=6
        ),
        flows,
    )
    report = {
        "at": now(),
        "scope": "Live Jev via OpenRouter, with actual native Claude selector fallback; synthetic EN/FR/AR inputs",
        "flow_cases": [],
        "activity_cases": [],
    }
    cases = [("identify", lang, q) for _, qs in CASES for lang, q in zip(("en", "fr", "ar"), qs)] + [
        ("identify", "en", "i am looking for a show about a robot teenager girl"),
        ("recommendations", "en", "Recommend three shows similar to Avatar."),
        ("availability", "fr", "Où regarder Bob l'éponge en France ?"),
        ("quiz", "ar", "اختبرني في مسلسل ناروتو"),
        ("community", "en", "Summarize Planet Nostalgia user reviews for Wakfu."),
        ("information", "en", "What year did SpongeBob first air?"),
        ("quiz", "fr", "Reprends mon quiz sur Bob l'éponge."),
    ]
    gate = asyncio.Semaphore(3)

    async def flow(expected, language, query):
        async with gate:
            ctx = RunContext(
                uuid4().hex, "synthetic-flow-test", "synthetic-evaluator", 1, "current_run", asyncio.Lock()
            )
            token = current_run.set(ctx)
            start = time.monotonic()
            try:
                selected = await selector.select(query)
                names = [f.name for f in selected.chosen_flows]
                row = {
                    "expected": expected,
                    "selected": names,
                    "query": query,
                    "language": language,
                    "passed": names == [expected],
                    "duration_ms": round((time.monotonic() - start) * 1000),
                    "telemetry": ctx.telemetry,
                }
                report["flow_cases"].append(row)
                print(
                    json.dumps({k: row[k] for k in ["expected", "selected", "passed", "duration_ms"]}),
                    flush=True,
                )
            finally:
                current_run.reset(token)

    quiz = {
        "id": "quiz-one",
        "kind": "quiz",
        "status": "paused",
        "just_paused": True,
        "quiz": {
            "question": {"question": "Which is the correct character?", "options": ["A", "B", "C", "D"]}
        },
    }
    saved = {
        "id": "saved-search",
        "kind": "identify",
        "status": "paused",
        "just_paused": False,
        "clues": {"description": "blue robot cat"},
    }
    try:
        await asyncio.gather(*(flow(*case) for case in cases))
        for text, action, aid in [
            ("My answer is B", "continue", "quiz-one"),
            ("Ma réponse est B", "continue", "quiz-one"),
            ("إجابتي ب", "continue", "quiz-one"),
            ("Pause the quiz. Find a show about a robot teenager girl.", "switch", None),
            ("Resume the saved search about the blue robot cat", "resume", "saved-search"),
            ("Cancel my quiz", "cancel", "quiz-one"),
            ("What year did SpongeBob start?", "switch", None),
            ("Yes, Jenny! What is the show about in one sentence?", "switch", None),
        ]:
            start = time.monotonic()
            result = await jev.activity(text, [quiz, saved])
            report["activity_cases"].append(
                {
                    "query": text,
                    "expected": {"action": action, "activity_id": aid},
                    "result": result,
                    "passed": result == {"action": action, "activity_id": aid},
                    "duration_ms": round((time.monotonic() - start) * 1000),
                }
            )
        report["flow_passed"] = sum(r["passed"] for r in report["flow_cases"])
        report["activity_passed"] = sum(r["passed"] for r in report["activity_cases"])
        (ROOT / "reports/live-jev-routing.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print(
            json.dumps({"flow_passed": report["flow_passed"], "activity_passed": report["activity_passed"]}),
            flush=True,
        )
    finally:
        await jev.close()
        await llm.aclient.aclose()
        llm.client.close()
        await semantic.close()
        await store.close()


asyncio.run(main())
