"""Bounded episode retrieval for hypothesized titles, before accepting a match."""

import asyncio

from .catalog import normalize, source
from .providers import ProviderError, plain


def relevance(text: str, terms: list[str]) -> float:
    words = set(normalize(text).split())
    return sum(len(words & set(normalize(term).split())) for term in terms)


def has_scene_anchors(text: str, terms: list[str]) -> bool:
    """Distinguish a scene-specific partial match from a shared background premise."""
    groups = {normalize(term) for term in terms if normalize(term)}
    words = set(normalize(text).split())
    covered = sum(bool(words & set(term.split())) for term in groups)
    return covered >= 2 and covered >= len(groups) / 3


async def episode_evidence(providers, row: dict, terms: list[str], seasons: list[int]) -> list[dict]:
    provider, sid = row["provider"], row["external_id"]
    episodes = []
    if provider == "tvmaze":
        raw = await providers.request(provider, f"/shows/{sid}/episodes")
        for ep in raw:
            description = plain(ep.get("summary"))
            if description:
                ref = source(provider, f"episode:{ep['id']}", ep["url"], description)
                episodes.append(
                    {
                        "id": ref.id,
                        "kind": "episode",
                        "text": description,
                        "title": ep.get("name"),
                        "season": ep.get("season"),
                        "number": ep.get("number"),
                        "sources": [ref.model_dump(mode="json")],
                    }
                )
    elif provider == "tmdb":
        # Explicit seasons first, then early seasons. No exhaustive series download.
        selected = list(dict.fromkeys([s for s in seasons if 0 < s <= 100] + [1, 2]))[:3]
        batches = await asyncio.gather(
            *[providers.request(provider, f"/tv/{sid}/season/{season}") for season in selected],
            return_exceptions=True,
        )
        for season, batch in zip(selected, batches):
            if isinstance(batch, ProviderError):
                if batch.code == "not_found":
                    continue
                raise batch
            if isinstance(batch, BaseException):
                raise batch
            for ep in batch.get("episodes", []):
                description = plain(ep.get("overview"))
                if description:
                    url = (
                        f"https://www.themoviedb.org/tv/{sid}/season/{season}/episode/{ep['episode_number']}"
                    )
                    ref = source(provider, f"episode:{ep['id']}", url, description)
                    episodes.append(
                        {
                            "id": ref.id,
                            "kind": "episode",
                            "text": description,
                            "title": ep.get("name"),
                            "season": season,
                            "number": ep["episode_number"],
                            "sources": [ref.model_dump(mode="json")],
                        }
                    )
    episodes.sort(key=lambda ep: relevance(ep["text"] + " " + (ep["title"] or ""), terms), reverse=True)
    # Each request/model context remains bounded, including series with thousands of episodes.
    return [{**ep, "text": ep["text"][:1800]} for ep in episodes[:8]]
