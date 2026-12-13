"""Full live Jev-backed conversation and quiz/context-switch regression."""

import asyncio
import json
import sys
from pathlib import Path

from live_validation import Client


async def main():
    client = await Client().start()
    report = {
        "scope": "Live Jazzmine agent, Jev routing, Claude generation and actual provider tools",
        "turns": [],
        "checks": {},
    }
    try:
        cid = await client.conversation("Jev robot girl and quiz context")
        prompts = [
            "i am looking for a show about a robot teenager girl",
            "Yes, Jenny! What is the show about in one sentence?",
            "Give me a five-question spoiler-light quiz about SpongeBob in English.",
        ]
        if "--quiz-only" in sys.argv:
            prompts = prompts[-1:]
        for text in prompts:
            report["turns"].append(await client.turn(cid, text))
        state = await client.request("GET", f"/conversations/{cid}")
        quiz = next(q for q in state["quizzes"] if q["status"] == "active")
        before = (quiz["id"], quiz["question"]["id"], quiz["score"])
        report["turns"].append(await client.turn(cid, "Pause that quiz. What year did Doraemon first air?"))
        state = await client.request("GET", f"/conversations/{cid}")
        report["checks"]["topic_switch_pauses_quiz"] = (
            next(q for q in state["quizzes"] if q["id"] == before[0])["status"] == "paused"
        )
        report["turns"].append(await client.turn(cid, "Resume my SpongeBob quiz."))
        state = await client.request("GET", f"/conversations/{cid}")
        after = next(q for q in state["quizzes"] if q["id"] == before[0])
        report["checks"]["resume_preserves_question_and_score"] = (
            after["id"],
            after["question"]["id"],
            after["score"],
        ) == before and after["status"] == "active"
        report["checks"]["all_turns_completed"] = all(r["status"] == "completed" for r in report["turns"])
        report["checks"]["jev_exercised"] = any(
            t["kind"] == "jev" and t["accepted"] for r in report["turns"] for t in r["telemetry"]
        )
        name = "live-jev-quiz-retest" if "--quiz-only" in sys.argv else "live-jev-agent"
        Path(f"reports/{name}.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print(json.dumps(report["checks"]), flush=True)
    finally:
        await client.close()


asyncio.run(main())
