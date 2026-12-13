import asyncio
from collections import defaultdict

from qdrant_client import AsyncQdrantClient, models as qm
from rapidfuzz.fuzz import WRatio, ratio

from .catalog import normalize, stable_id
from .config import Settings
from .db import Store
from .models import Clues, Filters, ShowCard
from .embeddings import OpenRouterEmbeddings
from .context import current_run, mutation_guard


class SemanticIndex:
    COLLECTION = "pn_catalog_v1"

    def __init__(self, settings: Settings, store: Store):
        self.settings, self.store = settings, store
        self.client = AsyncQdrantClient(url=settings.qdrant_url, timeout=5)
        self.model = None
        self.lock = asyncio.Lock()
        self.embeddings = (
            OpenRouterEmbeddings(settings, store) if settings.embedding_backend == "openrouter" else None
        )
        self.dimensions = self.embeddings.dimensions if self.embeddings else 384
        self.COLLECTION = "pn_catalog_" + self.embeddings.namespace if self.embeddings else "pn_catalog_v1"

    async def close(self):
        await self.client.close()
        if self.embeddings:
            await self.embeddings.close()

    async def encode(self, texts: list[str]) -> list[list[float]]:
        if self.embeddings:
            return await self.embeddings.text(texts)
        async with self.lock:
            if self.model is None:
                from sentence_transformers import SentenceTransformer

                self.model = await asyncio.to_thread(
                    SentenceTransformer,
                    self.settings.embedding_model,
                    cache_folder=str(self.settings.model_dir / "huggingface"),
                    device="cpu",
                )
                self.model.max_seq_length = 128
            vectors = await asyncio.to_thread(
                self.model.encode, texts, normalize_embeddings=True, show_progress_bar=False, batch_size=16
            )
            return vectors.tolist()

    async def ready(self) -> bool:
        try:
            return await self.client.collection_exists(self.COLLECTION)
        except Exception:
            return False

    async def reindex(self, show_ids: list[str] | None = None, *, include_images=False) -> int:
        if self.embeddings:
            self.embeddings.require_key()
        if not await self.ready():
            await self.client.create_collection(
                self.COLLECTION,
                vectors_config=qm.VectorParams(size=self.dimensions, distance=qm.Distance.COSINE),
            )
        shows = await self.store.many("shows", {"id": {"$in": show_ids}} if show_ids else {}, limit=100000)
        count = 0
        for show in shows:
            chars = await self.store.many("characters", {"show_id": show["id"]})
            # Long alias lists used to crowd the actual clue evidence out of the
            # model's 128-token window. Aliases belong in lexical title matching.
            title = show["title"]
            texts = [title + ". " + desc for desc in show.get("descriptions", {}).values() if desc]
            texts += [
                title
                + ". "
                + c["name"]
                + ". "
                + (c.get("description") or "")
                + ". "
                + " ".join(t.get("text", "") for t in c.get("traits", []))
                for c in chars
                if c.get("description") or c.get("traits")
            ]
            if not texts:
                texts = [title]
            # Keep individual chunks within this model's short context window.
            chunks = [
                " ".join(words[i : i + 70])
                for text in texts
                for words in [text.split()]
                for i in range(0, min(len(words), 700), 60)
            ]
            vectors = await self.encode(chunks)
            points = [
                qm.PointStruct(
                    id=stable_id(f"chunk:{show['id']}:{i}"),
                    vector=v,
                    payload={
                        "show_id": show["id"],
                        "kind": "text",
                        "text": chunks[i],
                        "revision": show.get("revision", 1),
                    },
                )
                for i, v in enumerate(vectors)
            ]
            async with mutation_guard(current_run.get()):
                await self.client.delete(
                    self.COLLECTION,
                    qm.FilterSelector(
                        filter=qm.Filter(
                            must=[
                                qm.FieldCondition(key="show_id", match=qm.MatchValue(value=show["id"])),
                                qm.FieldCondition(key="kind", match=qm.MatchValue(value="text")),
                            ]
                        )
                    ),
                )
                await self.client.upsert(self.COLLECTION, points)
            count += len(points)
            if include_images and self.embeddings:
                gate = asyncio.Semaphore(4)

                async def index_portrait(char):
                    async with gate:
                        return await self.index_character_image(char)

                # Portrait requests are independent; keep concurrency bounded
                # while the embedding client enforces the shared rate limit.
                count += sum(
                    await asyncio.gather(
                        *(index_portrait(char) for char in chars[: self.settings.max_images_per_show])
                    )
                )
        return count

    async def index_character_image(self, char):
        if not self.embeddings:
            return 0
        portraits = [i for i in char.get("images", []) if i["kind"] == "character"]
        if not portraits:
            return 0
        url = portraits[0]["url"]
        vector = (await self.embeddings.images([url]))[0]
        if not await self.ready():
            await self.client.create_collection(
                self.COLLECTION,
                vectors_config=qm.VectorParams(size=self.dimensions, distance=qm.Distance.COSINE),
            )
        async with mutation_guard(current_run.get()):
            await self.client.upsert(
                self.COLLECTION,
                [
                    qm.PointStruct(
                        id=stable_id("portrait:" + char["id"]),
                        vector=vector,
                        payload={
                            "show_id": char["show_id"],
                            "character_id": char["id"],
                            "kind": "character_image",
                            "url": url,
                            "source_id": portraits[0]["source_id"],
                        },
                    )
                ],
            )
        return 1

    async def search(self, text: str) -> dict[str, float]:
        return {sid: hit["score"] for sid, hit in (await self.search_evidence(text)).items()}

    async def search_evidence(self, text: str) -> dict[str, dict]:
        if not text.strip() or not await self.ready():
            return {}
        vector = (await self.encode([text]))[0]
        hits = await self.client.query_points(self.COLLECTION, query=vector, limit=50, with_payload=True)
        scores = {}
        for hit in hits.points:
            sid = hit.payload["show_id"]
            if sid not in scores or scores[sid]["score"] < hit.score:
                scores[sid] = {"score": hit.score, **hit.payload}
        return scores


def filter_match(show: dict, filters: Filters) -> bool:
    def contains(field, value):
        return any(normalize(value) == normalize(v) for v in show.get(field, []))

    for key, field in (
        ("genre", "genres"),
        ("country", "countries"),
        ("broadcast_country", "broadcast_countries"),
        ("language", "languages"),
    ):
        value = getattr(filters, key)
        if value and not contains(field, value):
            return False
    if filters.adult is not None and show.get("adult") is not filters.adult:
        return False
    year = (show.get("first_air_date") or "")[:4]
    if filters.year_from and (not year.isdigit() or int(year) < filters.year_from):
        return False
    if filters.year_to and (not year.isdigit() or int(year) > filters.year_to):
        return False
    return True


def card(show: dict) -> dict:
    return ShowCard.model_validate({k: show[k] for k in ShowCard.model_fields if k in show}).model_dump(
        mode="json"
    )


class Search:
    def __init__(self, store: Store, semantic: SemanticIndex | None = None):
        self.store, self.semantic = store, semantic

    async def find(
        self,
        query: str,
        filters: Filters | None = None,
        limit: int = 20,
        clues: Clues | None = None,
        offset: int = 0,
        focus_title: bool = True,
    ) -> dict:
        filters = filters or Filters()
        shows = await self.store.many("shows", limit=100000)
        chars = await self.store.many("characters", limit=100000)
        by_show = defaultdict(list)
        for char in chars:
            by_show[char["show_id"]].append(char)
        ratings = {}
        if filters.min_rating:
            values = await self.store.db.reviews.aggregate(
                [
                    {"$match": {"is_test": False}},
                    {"$group": {"_id": "$show_id", "average": {"$avg": "$rating"}}},
                ]
            )
            ratings = {r["_id"]: r["average"] async for r in values}
        dense, dense_evidence, warnings = {}, {}, []
        if self.semantic and query.strip():
            try:
                dense_evidence = await self.semantic.search_evidence(query)
                dense = {sid: hit["score"] for sid, hit in dense_evidence.items()}
                if not dense:
                    warnings.append("Semantic index is empty; run planet reindex.")
            except Exception:
                warnings.append("Semantic retrieval is unavailable; using lexical matches.")
        q = normalize(query)
        rows = []
        for show in shows:
            if not filter_match(show, filters) or (
                filters.min_rating and ratings.get(show["id"], 0) < filters.min_rating
            ):
                continue
            names = [show["title"], show.get("original_title") or ""] + [
                n for a in show.get("aliases", {}).values() for n in a
            ]
            character_names = [n for c in by_show[show["id"]] for n in [c["name"], *c.get("aliases", [])]]

            def name_similarity(name):
                normalized = normalize(name)
                if not normalized or (len(normalized) < 3 and normalized != q):
                    return 0
                # Partial-ratio matching makes an incidental word in a long
                # description look like a title match. Use full similarity there.
                scorer = WRatio if len(q) <= 1.5 * len(normalized) else ratio
                return scorer(q, normalized) / 100

            title_score = max((name_similarity(n) for n in names if n), default=0) if q else 0
            description = " ".join(show.get("descriptions", {}).values())
            traits = " ".join(
                (c.get("description") or "") + " " + " ".join(t.get("text", "") for t in c.get("traits", []))
                for c in by_show[show["id"]]
            )
            body = normalize(description + " " + traits + " " + " ".join(character_names))
            overlap = len(set(q.split()) & set(body.split())) / max(1, len(set(q.split())))
            lexical = max(title_score * 0.85, overlap * 0.75)
            semantic = dense.get(show["id"], 0)
            score = max(lexical, semantic * 0.9)
            supporting, conflicting = [], []
            if title_score >= 0.75:
                supporting.append("Title or localized alias resembles the query.")
            if overlap >= 0.35:
                supporting.append("Synopsis or character evidence matches part of the description.")
            if semantic >= 0.5:
                supporting.append(
                    "Visual similarity to a sourced character portrait (inference, not a confirmed identity)."
                    if dense_evidence.get(show["id"], {}).get("kind") == "character_image"
                    else "Semantically related plot or character description."
                )
            if clues:
                if clues.character_name:
                    name_score = max(
                        (
                            WRatio(normalize(clues.character_name), normalize(n)) / 100
                            for n in character_names
                        ),
                        default=0,
                    )
                    score = max(score, name_score * 0.95)
                    if name_score >= 0.7:
                        supporting.append("Character name resembles the remembered name.")
                    elif character_names:
                        conflicting.append("Known character names do not closely match the supplied name.")
                if clues.title:
                    score = max(score, max(WRatio(normalize(clues.title), normalize(n)) / 100 for n in names))
                if clues.network:
                    matched = any(
                        WRatio(normalize(clues.network), normalize(n)) > 75 for n in show.get("networks", [])
                    )
                    if matched:
                        score += 0.04
                        supporting.append("Broadcast network matches.")
                if clues.watched_year and (show.get("first_air_date") or "")[:4].isdigit():
                    if int(show["first_air_date"][:4]) > clues.watched_year + 1:
                        score *= 0.6
                        conflicting.append("This version first aired after the remembered viewing year.")
                if clues.appearance and not traits:
                    conflicting.append("No character-appearance evidence is available yet.")
            if not q or score >= 0.25:
                rows.append(
                    {
                        "show": card(show),
                        "score": round(min(score, 1), 4),
                        "supporting_clues": supporting,
                        "conflicting_clues": conflicting,
                        "semantic_evidence": dense_evidence.get(show["id"]),
                    }
                )
        rows.sort(key=lambda r: (-r["score"], r["show"]["title"]))
        # A strong title match should not fill the catalog page with dozens of
        # weak spelling similarities. Identification keeps its wider candidate set.
        if focus_title and q and not clues and rows and rows[0]["score"] >= 0.65:
            cutoff = max(0.45, rows[0]["score"] - 0.18)
            rows = [r for r in rows if r["score"] >= cutoff]
        top = rows[:3]
        content_words = set(q.split()) - {
            "a",
            "an",
            "the",
            "un",
            "une",
            "le",
            "la",
            "de",
            "des",
            "something",
            "some",
            "شخصية",
        }
        exact_title = (
            any(
                normalize(n) == q
                for s in shows
                for n in [s["title"], *[n for names in s.get("aliases", {}).values() for n in names]]
            )
            if q
            else False
        )
        ambiguous = bool(q) and (
            (len(content_words) < 2 and not exact_title)
            or not top
            or top[0]["score"] < 0.6
            or (len(top) > 1 and top[0]["score"] - top[1]["score"] < 0.06)
        )
        return {
            "results": rows[offset : offset + limit],
            "total": len(rows),
            "needs_clarification": ambiguous,
            "follow_up": "Around which year and on which channel did you watch it?" if ambiguous else None,
            "warnings": warnings,
            "retrieval": "hybrid" if dense else "lexical",
        }

    async def identify(self, clues: Clues) -> dict:
        text = " ".join(
            v for v in [clues.title, clues.character_name, clues.appearance, clues.description] if v
        )
        if not text:
            return {
                "results": [],
                "total": 0,
                "needs_clarification": True,
                "follow_up": "What do you remember about the character or story?",
                "warnings": [],
            }
        return await self.find(text, clues.filters, limit=3, clues=clues)

    async def recommend(self, show: dict, limit: int = 5) -> dict:
        query = " ".join(show.get("descriptions", {}).values())[:2000]
        result = await self.find(query, limit=100, focus_title=False)
        for item in result["results"]:
            common = sorted(set(show.get("genres", [])) & set(item["show"].get("genres", [])))
            item["score"] += min(len(common) * 0.06, 0.18)
            item["reasons"] = (["Shared genres: " + ", ".join(common)] if common else []) + item[
                "supporting_clues"
            ]
        candidates = [r for r in result["results"] if r["show"]["id"] != show["id"] and r["reasons"]]
        candidates.sort(key=lambda r: -r["score"])
        return {"results": candidates[:limit], "warnings": result["warnings"]}
