"""Opt-in, paid live acceptance checks. Run with `uv run python scripts/live_validation.py STAGE`."""

import argparse
import asyncio
import json
import secrets
import time
from uuid import uuid4

import httpx

from planet_nostalgia.config import Settings, ROOT
from planet_nostalgia.context import RunContext
from planet_nostalgia.db import Store
from planet_nostalgia.evaluation import CASES
from planet_nostalgia.models import now
from planet_nostalgia.search import SemanticIndex
from planet_nostalgia.tools import ToolService


REPORT = ROOT / "reports"


def save(stage, data):
    path = REPORT / f"live-{stage}.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


class Client:
    def __init__(self):
        self.http = httpx.AsyncClient(base_url="http://127.0.0.1:8010/api/v1", timeout=180)

    async def request(self, method, path, **kwargs):
        r = await self.http.request(method, path, **kwargs)
        r.raise_for_status()
        return r.json()

    async def start(self):
        await self.request("POST", "/sessions")
        return self

    async def conversation(self, title):
        return (await self.request("POST", "/conversations", json={"title": "LIVE TEST: " + title}))["id"]

    async def begin(self, cid, text, resume=None):
        return await self.request(
            "POST", f"/conversations/{cid}/messages", json={"text": text, "resume_activity_id": resume}
        )

    async def finish(self, cid, run):
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            state = await self.request("GET", f"/runs/{run['id']}")
            if state["status"] != "running":
                # Terminal status precedes the worker's telemetry finalizer.
                await asyncio.sleep(0.15)
                state = await self.request("GET", f"/runs/{run['id']}")
                conv = await self.request("GET", f"/conversations/{cid}")
                answer = next(
                    (
                        m["content"]
                        for m in conv["messages"]
                        if m["run_id"] == run["id"] and m["role"] == "assistant"
                    ),
                    "",
                )
                return {
                    "run_id": run["id"],
                    "conversation_id": cid,
                    "status": state["status"],
                    "response": answer,
                    "error": state.get("error"),
                    "diagnostic": state.get("diagnostic"),
                    "duration_ms": state.get("duration_ms"),
                    "counters": state.get("counters", {}),
                    "telemetry": state.get("telemetry", []),
                }
            await asyncio.sleep(0.7)
        raise TimeoutError("Live acceptance turn exceeded 180 seconds")

    async def turn(self, cid, text, resume=None):
        result = await self.finish(cid, await self.begin(cid, text, resume))
        result["input"] = text
        print(json.dumps({k: result[k] for k in ("status", "run_id", "duration_ms", "error")}), flush=True)
        return result

    async def close(self):
        await self.http.aclose()


async def direct_tools():
    settings = Settings()
    store = Store(settings)
    await store.initialize()
    services = ToolService(settings, store, semantic=SemanticIndex(settings, store))
    cid, uid = "live-tools-" + uuid4().hex, "live-evaluator-" + uuid4().hex
    report = {"at": now(), "scope": "Live providers and real tool services; no mocks.", "results": []}

    async def call(name, args):
        ctx = RunContext(uuid4().hex, cid, uid, 1, "pnr_" + secrets.token_urlsafe(32), asyncio.Lock())
        start = time.monotonic()
        result = await services.call(name, args, ctx)
        row = {
            "tool": name,
            "ok": result.ok,
            "error": result.error.model_dump() if result.error else None,
            "duration_ms": round((time.monotonic() - start) * 1000),
            "sources": [s.model_dump(mode="json") for s in result.sources],
            "telemetry": ctx.telemetry,
        }
        if name in {
            "create_quiz",
            "answer_quiz",
            "quiz_progress",
            "quiz_action",
            "where_to_watch",
            "community_opinion",
            "enrich_character",
            "research_web",
        }:
            row["data"] = result.data
        report["results"].append(row)
        save("tools", report)
        print(json.dumps({"tool": name, "ok": result.ok, "error": row["error"]}), flush=True)
        return result.data if result.ok else None

    try:
        show = await store.get("shows", {"title": "SpongeBob SquarePants"})
        sid = show["id"]
        await call("search_catalog", {"query": "Bob l'éponge"})
        await call("discover_shows", {"query": "SpongeBob SquarePants"})
        await call("import_show", {"provider": "tvmaze", "external_id": str(show["external_ids"]["tvmaze"])})
        await call("show_details", {"show_id": sid})
        chars = await call("show_characters", {"show_id": sid})
        await call("show_episodes", {"show_id": sid, "season": 1})
        await call("identify_show", {"description": "Une éponge jaune cuisine des burgers sous la mer"})
        await call("research_web", {"query": "Wakfu official characters Yugo"})
        await call("read_evidence", {"url": show["sources"][0]["url"]})
        portrait = next(c for c in chars["characters"] if any(i["kind"] == "character" for i in c["images"]))
        await call("enrich_character", {"character_id": portrait["id"]})
        await call("where_to_watch", {"show_id": sid, "country": "FR"})
        await call("where_to_watch", {"show_id": sid, "country": "AQ"})
        await call("recommend_shows", {"show_id": sid})
        await call("community_opinion", {"show_id": sid})
        quiz = await call("create_quiz", {"show_id": sid, "count": 5})
        if quiz:
            q = quiz["quiz"]
            await call("quiz_progress", {"quiz_id": q["id"]})
            await call("quiz_action", {"quiz_id": q["id"], "action": "pause"})
            await call("quiz_action", {"quiz_id": q["id"], "action": "resume"})
            while q.get("question"):
                args = {"quiz_id": q["id"], "question_id": q["question"]["id"], "option": 0}
                answer = await call("answer_quiz", args)
                repeated = await call("answer_quiz", args)
                assert answer == repeated, "Duplicate answer changed the score or progress"
                q = answer["quiz"]
            report["duplicate_answers_idempotent"] = True
            report["quiz_final"] = q
        save("tools", report)
    finally:
        await services.close()
        await store.close()


async def smoke():
    client = await Client().start()
    try:
        cid = await client.conversation("first live identification")
        row = await client.turn(
            cid,
            "I remember a yellow sponge working at an underwater burger restaurant, with a grumpy squid. What show was that?",
        )
        save("agent-smoke", {"at": now(), "result": row})
        print(row["response"][:2500], flush=True)
    finally:
        await client.close()


async def identification():
    report = {
        "at": now(),
        "scope": "Live Claude through Jazzmine, actual Docker tools and HTTP API.",
        "cases": [],
    }
    gate = asyncio.Semaphore(2)

    async def one(expected, language, query):
        async with gate:
            client = await Client().start()
            try:
                cid = await client.conversation(language + " identification " + expected)
                row = await client.turn(cid, query)
                row.update(expected=expected, language=language)
                # Responses are retained for manual semantic assessment, including localized titles.
                report["cases"].append(row)
                save("agent-identification", report)
            finally:
                await client.close()

    await asyncio.gather(
        *(
            one(title, lang, query)
            for title, queries in CASES
            for lang, query in zip(("en", "fr", "ar"), queries)
        )
    )
    report["completed"] = sum(r["status"] == "completed" for r in report["cases"])
    save("agent-identification", report)


async def scenarios():
    client = await Client().start()
    report = {
        "at": now(),
        "scope": "Real multi-turn agent and HTTP session checks; no mocked providers.",
        "turns": [],
        "checks": {},
    }

    async def turn(cid, text, label):
        row = await client.turn(cid, text)
        row["label"] = label
        report["turns"].append(row)
        save("scenarios", report)
        return row

    try:
        cid = await client.conversation("watch providers")
        await turn(cid, "Where can I watch SpongeBob SquarePants?", "ask_country")
        await turn(cid, "France.", "viewing_france")
        await turn(cid, "What about Antarctica?", "viewing_unknown_region")
        cid = await client.conversation("recommendations")
        await turn(
            cid,
            "Recommend three cartoons similar to Avatar: The Last Airbender and explain what they share.",
            "recommendations",
        )
        cid = await client.conversation("quiz topic switching")
        await turn(cid, "Quiz me on SpongeBob SquarePants. Keep it spoiler-light.", "quiz_start")
        conv = await client.request("GET", f"/conversations/{cid}")
        if conv["quizzes"]:
            quiz = conv["quizzes"][0]
            report["checks"]["quiz_default_five"] = quiz["total"] == 5
            report["checks"]["quiz_four_options"] = len(quiz["question"]["options"]) == 4
            report["checks"]["no_answer_key"] = "correct_index" not in json.dumps(quiz["question"])
            await turn(cid, "My answer is B.", "quiz_answer")
            before = await client.request("GET", f"/quizzes/{quiz['id']}")
            await turn(
                cid,
                "Pause the quiz. I am looking for another cartoon about a blue robot cat from the future helping a schoolboy with gadgets from his pocket.",
                "switch_to_identification",
            )
            paused = await client.request("GET", f"/quizzes/{quiz['id']}")
            report["checks"]["topic_switch_pauses_quiz"] = paused["status"] == "paused"
            await turn(cid, "Resume my SpongeBob quiz, please.", "quiz_resume")
            resumed = await client.request("GET", f"/quizzes/{quiz['id']}")
            report["checks"]["resume_same_question_and_score"] = (
                resumed["question"] == before["question"]
                and resumed["score"] == before["score"]
                and resumed["answered"] == before["answered"]
            )
            q = resumed
            duplicate_ok = True
            while q.get("question"):
                args = {"quiz_id": q["id"], "question_id": q["question"]["id"], "option": 0}
                q = await client.request("POST", f"/quizzes/{q['id']}/answers", json=args)
                repeated = await client.request("POST", f"/quizzes/{q['id']}/answers", json=args)
                duplicate_ok &= q == repeated
            report["checks"]["http_duplicate_answers_idempotent"] = duplicate_ok
            report["quiz_final"] = q
        else:
            report["checks"]["quiz_created"] = False
        await turn(cid, "Cancel", "explicit_cancel")
        await turn(cid, "Tell me the first air date of Wakfu.", "unrelated_after_cancel")
        conv = await client.request("GET", f"/conversations/{cid}")
        report["checks"]["cancelled_activity_not_resumed"] = not any(
            a["kind"] == "identify" and a["status"] == "active" for a in conv["activities"]
        )
        for label, text in [
            ("uncertain_en", "I remember a character wearing blue. Which cartoon is it?"),
            (
                "uncertain_fr",
                "Je cherche un dessin animé avec un personnage habillé en bleu. Je ne me souviens de rien d'autre.",
            ),
            ("uncertain_ar", "أبحث عن مسلسل كرتوني فيه شخصية ترتدي الأزرق ولا أتذكر أي شيء آخر"),
            ("remake", "I watched Ben 10 around 2006. Was that the original or the 2016 version?"),
            (
                "spoiler_progress",
                "Give me a quiz about Avatar episode plot twists. I have not told you how far I watched yet.",
            ),
            (
                "community_empty",
                "What do Planet Nostalgia users think of Wakfu? Summarize only reviews on this platform.",
            ),
        ]:
            cid2 = await client.conversation(label)
            await turn(cid2, text, label)
        stranger = await Client().start()
        try:
            r = await stranger.http.get(f"/conversations/{cid}")
            report["checks"]["other_user_conversation_denied"] = r.status_code == 404
        finally:
            await stranger.close()
        # A new message must interrupt the preceding generation.
        cid = await client.conversation("interruption")
        first = await client.begin(
            cid, "Research obscure blue robot cartoons and compare their characters in detail."
        )
        await asyncio.sleep(2)
        second = await client.begin(cid, "Actually, just tell me when SpongeBob first aired.")
        result = await client.finish(cid, second)
        report["turns"].append({"label": "new_message_supersedes", **result})
        old = await client.request("GET", f"/runs/{first['id']}")
        conv = await client.request("GET", f"/conversations/{cid}")
        report["checks"]["old_run_paused"] = old["status"] == "paused"
        report["checks"]["no_stale_reply"] = not any(
            m["role"] == "assistant" and m["run_id"] == first["id"] for m in conv["messages"]
        )
        run = await client.begin(
            cid, "Create a detailed five-question quiz about Avatar using verified sources."
        )
        await asyncio.sleep(2)
        await client.request("POST", f"/runs/{run['id']}/cancel")
        await asyncio.sleep(2)
        cancelled = await client.request("GET", f"/runs/{run['id']}")
        report["checks"]["stop_run_cancelled"] = cancelled["status"] == "cancelled"
        # Reconnect to a completed stream from an event cursor.
        events = await client.http.get(f"/runs/{second['id']}/events")
        ids = [int(line[4:]) for line in events.text.splitlines() if line.startswith("id: ")]
        replay = await client.http.get(f"/runs/{second['id']}/events", headers={"Last-Event-ID": str(ids[0])})
        replay_ids = [int(line[4:]) for line in replay.text.splitlines() if line.startswith("id: ")]
        report["checks"]["sse_replay_without_duplicates"] = ids[1:] == replay_ids and len(set(ids)) == len(
            ids
        )
        save("scenarios", report)
    finally:
        await client.close()


async def retest():
    report = {
        "at": now(),
        "scope": "Full live agent retests after constrained routing and recommendation fixes.",
        "cases": [],
    }
    cases = [("Totally Spies! " + lang, q) for lang, q in zip(("en", "fr", "ar"), CASES[7][1])]
    cases += [
        ("Ben 10 ar", CASES[5][1][2]),
        ("Powerpuff fr", CASES[8][1][1]),
        (
            "recommendations",
            "Recommend three cartoons similar to Avatar: The Last Airbender and explain the similarities.",
        ),
        ("quiz schema", "Fais-moi un quiz de cinq questions sans spoilers sur Bob l'éponge."),
    ]
    gate = asyncio.Semaphore(2)

    async def one(label, query):
        async with gate:
            client = await Client().start()
            try:
                cid = await client.conversation("regression " + label)
                row = await client.turn(cid, query)
                row["label"] = label
                report["cases"].append(row)
                save("agent-retests", report)
            finally:
                await client.close()

    await asyncio.gather(*(one(*case) for case in cases))


async def main(stage):
    await {
        "tools": direct_tools,
        "smoke": smoke,
        "identification": identification,
        "scenarios": scenarios,
        "retest": retest,
    }[stage]()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("stage", choices=["tools", "smoke", "identification", "scenarios", "retest"])
    asyncio.run(main(p.parse_args().stage))
