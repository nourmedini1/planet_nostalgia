"""Measure live cross-modal retrieval against indexed, sourced character portraits."""

import asyncio
import json
import math
import time

from qdrant_client import models as qm

from planet_nostalgia.config import ROOT, Settings
from planet_nostalgia.db import Store
from planet_nostalgia.models import now
from planet_nostalgia.search import SemanticIndex


async def main():
    settings = Settings()
    store = Store(settings)
    index = SemanticIndex(settings, store)
    try:
        image_filter = qm.Filter(
            must=[qm.FieldCondition(key="kind", match=qm.MatchValue(value="character_image"))]
        )
        info = await index.client.get_collection(index.COLLECTION)
        image_count = (
            await index.client.count(index.COLLECTION, count_filter=image_filter, exact=True)
        ).count
        report = {
            "at": now(),
            "model": settings.openrouter_embedding_model,
            "dimensions": index.dimensions,
            "collection": index.COLLECTION,
            "total_points": info.points_count,
            "character_image_points": image_count,
            "cases": [],
        }
        queries = [
            (
                "SpongeBob",
                "en",
                "A yellow rectangular sponge wearing a white shirt, red tie and brown square trousers.",
            ),
            (
                "SpongeBob",
                "fr",
                "Une éponge jaune rectangulaire avec une chemise blanche, une cravate rouge et un pantalon marron.",
            ),
            ("SpongeBob", "ar", "إسفنجة صفراء مستطيلة ترتدي قميصا أبيض وربطة عنق حمراء وسروالا بنيا"),
            ("Patrick", "en", "A pink starfish cartoon character wearing green shorts with purple flowers."),
            (
                "Squidward",
                "en",
                "A pale turquoise cartoon octopus with a large drooping nose, a big bald head and a brown short-sleeve shirt.",
            ),
        ]
        for expected, language, query in queries:
            start = time.monotonic()
            vector = (await index.encode([query]))[0]
            hits = await index.client.query_points(
                index.COLLECTION, query=vector, query_filter=image_filter, limit=5
            )
            rows = []
            for hit in hits.points:
                char = await store.get("characters", {"id": hit.payload["character_id"]})
                show = await store.get("shows", {"id": hit.payload["show_id"]})
                rows.append(
                    {
                        "character": char["name"],
                        "show": show["title"],
                        "score": round(hit.score, 5),
                        "image_url": hit.payload["url"],
                    }
                )
            report["cases"].append(
                {
                    "language": language,
                    "query": query,
                    "expected": expected,
                    "top_five": rows,
                    "expected_in_top_three": any(
                        expected.lower() in r["character"].lower() for r in rows[:3]
                    ),
                    "duration_ms": round((time.monotonic() - start) * 1000),
                    "normalized_vector": math.isclose(sum(v * v for v in vector), 1.0, abs_tol=1e-5),
                }
            )
            print(
                json.dumps(
                    {
                        "language": language,
                        "expected": expected,
                        "top_three": [r["character"] for r in rows[:3]],
                    }
                ),
                flush=True,
            )
        (ROOT / "reports/live-cross-modal.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        await index.close()
        await store.close()


asyncio.run(main())
