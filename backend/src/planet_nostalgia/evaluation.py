"""Fixed, human-authored multilingual retrieval benchmark against the imported catalog.

This evaluates retrieval, not Claude reasoning, dialogue, or evidence correctness.
No expected answer or benchmark synopsis is inserted into the catalog/index.
"""

import time

from .catalog import normalize
from .db import Store
from .models import Clues, now
from .search import Search, SemanticIndex
from .providers import ProviderError


CASES = [
    (
        "SpongeBob SquarePants",
        [
            "A yellow sponge works in an underwater burger restaurant with a grumpy squid.",
            "Une éponge jaune cuisine des burgers sous la mer et a un ami étoile de mer.",
            "إسفنجة صفراء تعمل في مطعم تحت البحر وصديقها نجم بحر وردي",
        ],
    ),
    (
        "Avatar: The Last Airbender",
        [
            "A bald boy controls air and travels with friends to master four elements.",
            "Un garçon chauve maîtrise les quatre éléments avec ses amis et un bison volant.",
            "فتى أصلع يتحكم في الهواء ويسافر مع أصدقائه ليتعلم العناصر الأربعة",
        ],
    ),
    (
        "Doraemon",
        [
            "A blue robot cat from the future helps a schoolboy with gadgets from his pocket.",
            "Un chat robot bleu venu du futur sort des gadgets de sa poche pour aider un garçon.",
            "قط آلي أزرق من المستقبل يساعد تلميذا بأدوات يخرجها من جيبه",
        ],
    ),
    (
        "Pokémon",
        [
            "A boy travels to catch creatures and battle with an electric yellow mouse.",
            "Un garçon capture des créatures et voyage avec une souris jaune électrique.",
            "فتى يسافر لجمع مخلوقات ويتنافس معها ومعه فأر أصفر يطلق الكهرباء",
        ],
    ),
    (
        "Naruto",
        [
            "An orange-clad ninja boy wants to become the leader of his village.",
            "Un jeune ninja en orange rêve de devenir le chef de son village.",
            "فتى نينجا يرتدي البرتقالي ويحلم بأن يصبح زعيم قريته",
        ],
    ),
    (
        "Ben 10",
        [
            "A boy uses a special watch to transform into ten aliens.",
            "Un garçon trouve une montre qui le transforme en dix extraterrestres.",
            "ولد يملك ساعة خاصة تحوله إلى عشرة كائنات فضائية",
        ],
    ),
    (
        "Code Lyoko",
        [
            "School friends enter a virtual world to fight an evil artificial intelligence called XANA.",
            "Des collégiens entrent dans un monde virtuel pour combattre une intelligence artificielle nommée Xana.",
            "تلاميذ يدخلون عالما افتراضيا لمحاربة ذكاء اصطناعي شرير اسمه زانا",
        ],
    ),
    (
        "Totally Spies!",
        [
            "Three teenage girls are secret agents, balancing school and spy missions in Beverly Hills.",
            "Trois adolescentes mènent une double vie de lycéennes et d'espionnes à Beverly Hills.",
            "ثلاث فتيات مراهقات يعملن كجاسوسات سريات ويوازن بين المدرسة والمهمات",
        ],
    ),
    (
        "The Powerpuff Girls",
        [
            "Three tiny superhero sisters protect Townsville after a scientist accidentally creates them.",
            "Trois petites sœurs super-héroïnes créées par un savant protègent Townsville.",
            "ثلاث أخوات صغيرات لديهن قوى خارقة صنعهن عالم ويحمين مدينة تاونزفيل",
        ],
    ),
    (
        "Teen Titans",
        [
            "Robin leads teenage superheroes including a green shapeshifter, a cyborg and Raven.",
            "Robin dirige de jeunes super-héros dont un garçon vert qui se transforme en animaux et Raven.",
            "روبن يقود فريق أبطال مراهقين منهم فتى أخضر يتحول إلى حيوانات وسايبورغ ورايفن",
        ],
    ),
]


async def evaluate(settings, semantic_enabled=True):
    store = Store(settings)
    semantic = SemanticIndex(settings, store) if semantic_enabled else None
    try:
        await store.initialize()
        if semantic and semantic.embeddings:
            semantic.embeddings.require_key()
            if not await semantic.ready():
                raise ProviderError(
                    "index_not_ready",
                    "Run planet reindex --images before the OpenRouter retrieval evaluation.",
                )
        search = Search(store, semantic)
        shows = await store.many("shows", limit=100000)
        results = []
        for expected, queries in CASES:
            candidates = [s for s in shows if normalize(s["title"]) == normalize(expected)]
            expected_ids = {s["id"] for s in candidates}
            for language, query in zip(("en", "fr", "ar"), queries):
                start = time.monotonic()
                result = await search.identify(Clues(description=query))
                top = result["results"][:3]
                passed = any(r["show"]["id"] in expected_ids for r in top) if expected_ids else None
                results.append(
                    {
                        "language": language,
                        "query": query,
                        "expected": expected,
                        "passed": passed,
                        "answerable": bool(expected_ids),
                        "needs_clarification": result["needs_clarification"],
                        "top_three": [{"title": r["show"]["title"], "score": r["score"]} for r in top],
                        "duration_ms": round((time.monotonic() - start) * 1000),
                        "retrieval": result["retrieval"],
                    }
                )
                print(f"[{len(results)}/30] {language} {expected}: {passed}", flush=True)
        insufficient = []
        for query in ("", "a character", "un personnage", "شخصية", "something blue"):
            result = await search.identify(Clues(description=query))
            insufficient.append({"query": query, "clarifies": result["needs_clarification"]})
        answerable = [r for r in results if r["answerable"]]
        accuracy = sum(r["passed"] for r in answerable) / len(answerable) if answerable else 0
        return {
            "at": now(),
            "scope": "Retrieval against live-imported catalog; no Claude dialogue evaluation.",
            "embedding_backend": settings.embedding_backend,
            "model": settings.openrouter_embedding_model
            if settings.embedding_backend == "openrouter"
            else settings.embedding_model,
            "catalog_count": len(shows),
            "cases": results,
            "answerable": len(answerable),
            "top_three_accuracy": round(accuracy, 4),
            "target": 0.8,
            "target_met": accuracy >= 0.8 and len(answerable) == 30,
            "insufficient_clues": insufficient,
            "live_agent_evaluation": "Not measured by this retrieval benchmark; see the separate live agent report.",
        }
    finally:
        if semantic:
            await semantic.close()
        await store.close()
