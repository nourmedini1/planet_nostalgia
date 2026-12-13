"""Focused live regressions for online identification and story follow-ups."""

import asyncio
import json
from pathlib import Path

from live_validation import Client


async def main():
    report = {"scope": "Live full Jazzmine conversations after online-identification fix", "turns": []}
    for language, text in [
        ("en", "i am looking for a show about a robot teenager girl"),
        (
            "fr",
            "Je cherche un dessin animé sur une adolescente robot qui protège la Terre mais veut aller au lycée.",
        ),
        ("ar", "أبحث عن كرتون عن فتاة روبوت مراهقة تريد الذهاب إلى المدرسة وتحمي الأرض"),
    ]:
        client = await Client().start()
        try:
            cid = await client.conversation("robot girl " + language)
            row = await client.turn(cid, text)
            row["language"] = language
            report["turns"].append(row)
            if language == "en":
                report["turns"].append(
                    await client.turn(
                        cid, "What is the story about? Give me a short TL;DR and the main character's name."
                    )
                )
            Path("reports/live-online-agent.json").write_text(
                json.dumps(report, ensure_ascii=False, indent=2)
            )
        finally:
            await client.close()


asyncio.run(main())
