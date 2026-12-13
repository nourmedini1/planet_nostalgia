"""Live native routing regression with synthetic identification and intent inputs."""

import asyncio
import json

from jazzmine.core.flows import BaseFlow, FlowSelector
from planet_nostalgia.agent import make_flows
from planet_nostalgia.config import Settings, ROOT
from planet_nostalgia.db import Store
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
        api_key=settings.anthropic_api_key.get_secret_value(), model=settings.anthropic_model, max_tokens=300
    )
    flows = make_flows()
    selector = FlowSelector(
        llm, BaseFlow.registry, ProceduralMemory(store, semantic), "planet-nostalgia-v1", top_k=6
    )
    report = {
        "at": now(),
        "scope": "Real native Jazzmine selector, live Claude and OpenRouter flow memory.",
        "cases": [],
    }
    queries = [("identify", lang, q) for _, qs in CASES for lang, q in zip(("en", "fr", "ar"), qs)] + [
        ("recommendations", "en", "Recommend three shows similar to Avatar."),
        ("availability", "fr", "Où regarder Bob l'éponge en France ?"),
        ("quiz", "ar", "اختبرني في مسلسل ناروتو"),
        ("community", "en", "Summarize Planet Nostalgia user reviews for Wakfu."),
        ("information", "en", "What year did SpongeBob first air?"),
        ("quiz", "fr", "Reprends mon quiz sur Bob l'éponge."),
    ]
    gate = asyncio.Semaphore(3)

    async def check(expected, language, query):
        async with gate:
            selected = await selector.select(query)
            names = [f.name for f in selected.chosen_flows]
            report["cases"].append(
                {
                    "expected": expected,
                    "language": language,
                    "query": query,
                    "selected": names,
                    "passed": names == [expected],
                }
            )
            print(
                json.dumps({"expected": expected, "selected": names, "passed": names == [expected]}),
                flush=True,
            )

    try:
        assert len(flows) == 6
        await asyncio.gather(*(check(*q) for q in queries))
        report["passed"] = sum(c["passed"] for c in report["cases"])
        (ROOT / "reports/live-routing.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        await llm.aclient.aclose()
        llm.client.close()
        await semantic.close()
        await store.close()


asyncio.run(main())
