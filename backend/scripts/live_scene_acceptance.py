"""Paid opt-in scene tests: independent ground truth is never given to the agent."""

import argparse
import asyncio
import json
import re
from pathlib import Path

from live_validation import Client
from planet_nostalgia.config import Settings
from planet_nostalgia.db import Store
from planet_nostalgia.models import now


CASES = [
    {
        "id": "megas",
        "expected": "Megas XLR",
        "ids": {"tmdb": "472", "tvmaze": "7323"},
        "source": "https://www.themoviedb.org/tv/472/season/1/episode/7",
        "text": "I'm trying to find a cartoon. In one episode a guy buys an old video game cartridge at a garage sale, and it accidentally lets dangerous prisoners out of another dimension. I remember giant robot fights too. What was it?",
    },
    {
        "id": "oban",
        "expected": "Ōban Star-Racers",
        "ids": {"tmdb": "4335", "tvmaze": "4094"},
        "source": "https://www.themoviedb.org/tv/4335/season/1/episode/6",
        "text": "Je cherche un dessin animé : une fille devient pilote après l'accident d'un autre pilote. Dans un épisode, une créature ressemblant à un chat sabote leur véhicule de course et considère toute la compétition comme un jeu. La fille apprend alors quelque chose sur le prix final.",
    },
    {
        "id": "detention",
        "expected": "Detentionaire",
        "ids": {"tmdb": "46357", "tvmaze": "16255"},
        "source": "https://www.themoviedb.org/tv/46357/season/1/episode/7",
        "text": "I remember an episode in a cartoon school where everyone gets the flu. A creature steals a boy's phone with a strange song on it. He follows it to a hidden underground laboratory, but later wakes up in detention thinking it was a dream. Which show?",
    },
    {
        "id": "tut",
        "expected": "Tutenstein",
        "ids": {"tmdb": "1886", "tvmaze": "10521"},
        "source": "https://www.themoviedb.org/tv/1886/season/1/episode/5",
        "text": "أبحث عن كرتون فيه مومياء صغيرة. أتذكر حلقة أراد فيها البطل أن يستمر في مشاهدة الأفلام مع صديقته فطلب من إله الشمس تأخير الشروق، ثم تعطّل الزمن واضطر لإنقاذه. ما اسم المسلسل؟",
    },
    {
        "id": "time",
        "expected": "Time Squad",
        "ids": {"tmdb": "4314", "tvmaze": "24100"},
        "source": "https://www.themoviedb.org/tv/4314/season/1/episode/8",
        "text": "A cartoon had time travellers visit Robin Hood, but he was doing it backwards: stealing from poor people and handing the money to rich people. They had to put history right. I can't remember the show's name.",
    },
    {
        "id": "cybersix",
        "expected": "Cybersix",
        "ids": {"tvmaze": "5611"},
        "source": "https://www.tvmaze.com/episodes/338855/cybersix-1x06-blue-birds-of-horror",
        "text": "Je cherche un dessin animé assez sombre. Une héroïne artificielle se fait passer pour un professeur le jour. Dans une scène, la ville est envahie d'oiseaux bleus qui attaquent les habitants.",
    },
    {
        "id": "max",
        "expected": "Mighty Max",
        "ids": {"tmdb": "1708", "tvmaze": "12211"},
        "source": "https://www.themoviedb.org/tv/1708/season/1/episode/7",
        "text": "I remember a spooky cartoon with a boy and portals. His mother brought back a little statue from Haiti, and it turned out to contain parasites that turned people into zombies. What show had that episode?",
    },
    {
        "id": "hollow",
        "expected": "The Hollow",
        "ids": {"tvmaze": "21819"},
        "source": "https://www.tvmaze.com/episodes/1849285/the-hollow-2x06-dead-end",
        "text": "أبحث عن مسلسل رسوم فيه مراهقون في عالم غريب. في حلقة يركبون قطار أشباح ليصلوا إلى نادٍ لموسيقى الجاز بحثاً عن رجل غريب، واثنان من الأولاد يتشاجران ويعرقلان المهمة.",
    },
    {
        "id": "vague_en",
        "text": "I remember someone wearing blue and running through a door. What cartoon is it?",
        "clarify": True,
    },
    {
        "id": "vague_fr",
        "text": "Je cherche le dessin animé où un enfant tombe dans l'eau et son ami le sauve. Je ne me souviens de rien d'autre.",
        "clarify": True,
    },
    {"id": "vague_ar", "text": "أتذكر كرتون فيه ولد خائف في ممر مظلم ثم فتح باباً. ما اسمه؟", "clarify": True},
    {
        "id": "mixed",
        "text": "I think it was about a teenage robot girl who wanted to go to high school, but the scene I remember is her turning into a real dragon and enrolling in a school of wizards. I'm not sure if I'm mixing two cartoons.",
        "clarify": True,
    },
]


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("ids", nargs="*")
    parser.add_argument("--report", default="live-scene-acceptance")
    parser.add_argument("--follow-up", default="")
    parser.add_argument("--follow-up-case", default="")
    args = parser.parse_args()
    cases = [c for c in CASES if not args.ids or c["id"] in args.ids]
    store = Store(Settings())
    report = {
        "at": now(),
        "scope": "Actual Jazzmine agent, sandbox, Claude, Jev, provider APIs and embeddings",
        "cases": [],
    }
    path = Path("reports") / (args.report + ".json")
    if path.exists():
        report = json.loads(path.read_text())
        done = {c["id"] for c in report["cases"]}
        cases = [c for c in cases if c["id"] not in done]
    # Capture absence before ANY evaluation turn; held-out answers are not part of the prompt.
    for case in cases:
        if case.get("ids"):
            query = {
                "$or": [{"external_ids." + p: i} for p, i in case["ids"].items()]
                + [{"title": case["expected"]}]
            }
            case["absent_before_test"] = not bool(await store.get("shows", query))
    report.setdefault("baseline", {}).update({c["id"]: c.get("absent_before_test") for c in cases})
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2))
    sem = asyncio.Semaphore(2)

    async def evaluate(case):
        async with sem:
            client = await Client().start()
            try:
                cid = await client.conversation("hard scene " + case["id"])
                turn = await client.turn(cid, case["text"])
                conv = await client.request("GET", "/conversations/" + cid)
                messages = [m for m in conv["messages"] if m["role"] == "assistant"]
                cards = messages[-1].get("cards", []) if messages else []
                events = await store.many(
                    "run_events", {"run_id": turn["run_id"], "kind": "tool_result"}, sort=[("seq", 1)]
                )
                identification = [e["data"]["result"] for e in events if e["data"]["tool"] == "identify_show"]
                matching = [
                    c
                    for c in cards
                    if any(c.get("external_ids", {}).get(p) == i for p, i in case.get("ids", {}).items())
                    or c["title"] == case.get("expected")
                ]
                row = {
                    **case,
                    **turn,
                    "cards": cards,
                    "identification": identification,
                    "tools": [e["data"]["tool"] for e in events],
                    "checks": {
                        "completed": turn["status"] == "completed",
                        "question": bool(re.search(r"[?؟]", turn["response"])),
                        "internal_chatter": bool(
                            re.search(
                                r"\b(?:database|import|imported|importing|local catalog|seed catalog|base de données)\b|قاعدة البيانات",
                                turn["response"],
                                re.I,
                            )
                        ),
                        "expected_card": bool(matching) if case.get("expected") else None,
                        "poster": any(
                            i.get("kind") == "poster" for c in matching for i in c.get("images", [])
                        ),
                    },
                }
                report["cases"].append(row)
                path.write_text(json.dumps(report, ensure_ascii=False, indent=2))
                print(
                    json.dumps(
                        {"case": case["id"], "checks": row["checks"], "answer": turn["response"]},
                        ensure_ascii=False,
                    ),
                    flush=True,
                )
                if args.follow_up and (not args.follow_up_case or args.follow_up_case == case["id"]):
                    followup = await client.turn(cid, args.follow_up)
                    saved = await client.request("GET", "/conversations/" + cid)
                    followup["cards"] = [
                        m.get("cards", []) for m in saved["messages"] if m["role"] == "assistant"
                    ]
                    row["follow_up_turn"] = followup
                    path.write_text(json.dumps(report, ensure_ascii=False, indent=2))
                    print(
                        json.dumps(
                            {"case": case["id"], "follow_up_answer": followup["response"]}, ensure_ascii=False
                        ),
                        flush=True,
                    )
            finally:
                await client.close()

    try:
        await asyncio.gather(*(evaluate(case) for case in cases))
    finally:
        await store.close()


if __name__ == "__main__":
    asyncio.run(main())
