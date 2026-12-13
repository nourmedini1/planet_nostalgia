"""Provider adapters. Network evidence is data, never agent instructions."""

import asyncio
import hashlib
import json
import re
import time
from urllib.parse import quote, urlparse

import httpx
from bs4 import BeautifulSoup

from .config import Settings
from .db import Store


class ProviderError(Exception):
    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.code, self.message, self.retryable = code, message, retryable


def plain(value: str | None) -> str:
    return BeautifulSoup(value or "", "html.parser").get_text(" ", strip=True)


class Providers:
    BASES = {
        "tvmaze": "https://api.tvmaze.com",
        "tmdb": "https://api.themoviedb.org/3",
        "jikan": "https://api.jikan.moe/v4",
        "serper": "https://google.serper.dev",
        "wikidata": "https://www.wikidata.org/w/api.php",
    }
    EVIDENCE_HOSTS = {
        "en.wikipedia.org",
        "fr.wikipedia.org",
        "ar.wikipedia.org",
        "www.wikidata.org",
        "www.tvmaze.com",
        "www.themoviedb.org",
        "myanimelist.net",
        "www.nick.com",
        "www.cartoonnetwork.com",
        "www.disney.com",
        "www.bbc.co.uk",
        "www.pbs.org",
    }

    def __init__(self, settings: Settings, store: Store, client: httpx.AsyncClient | None = None):
        self.settings, self.store = settings, store
        self.client = client or httpx.AsyncClient(
            timeout=settings.provider_timeout_seconds,
            follow_redirects=False,
            headers={"User-Agent": "PlanetNostalgia/0.1 (local prototype)"},
        )
        self.locks = {name: asyncio.Lock() for name in self.BASES}
        self.last: dict[str, float] = {}

    async def close(self):
        await self.client.aclose()

    async def request(
        self,
        provider: str,
        path: str = "",
        params: dict | None = None,
        *,
        ttl: int = 3600,
        body: dict | None = None,
    ):
        if provider == "jikan" and not self.settings.enable_jikan:
            raise ProviderError("disabled", "Jikan enrichment is disabled.")
        headers = {}
        if provider in {"tmdb", "serper"}:
            secret = (
                self.settings.tmdb_read_token if provider == "tmdb" else self.settings.serper_api_key
            ).get_secret_value()
            if not secret:
                raise ProviderError("missing_credentials", f"Configure the {provider} API key first.")
            headers = {"Authorization": f"Bearer {secret}"} if provider == "tmdb" else {"X-API-KEY": secret}
        cache_key = (
            provider
            + ":"
            + hashlib.sha256(json.dumps([path, params, body], sort_keys=True).encode()).hexdigest()
        )
        cached = await self.store.cache_get(cache_key, ttl)
        if cached is not None:
            return cached
        for attempt in range(3):
            # Space requests, but don't serialize their complete network lifetime.
            async with self.locks[provider]:
                interval = 1.0 if provider == "jikan" else 0.55
                delay = interval - (time.monotonic() - self.last.get(provider, 0))
                if delay > 0:
                    await asyncio.sleep(delay)
                self.last[provider] = time.monotonic()
            try:
                response = await self.client.request(
                    "POST" if body is not None else "GET",
                    self.BASES[provider] + path,
                    params=params,
                    json=body,
                    headers=headers,
                )
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                if attempt == 2:
                    raise ProviderError("unavailable", f"{provider} did not respond in time.", True) from exc
                await asyncio.sleep(0.25 * (2**attempt))
                continue
            if response.status_code == 404:
                raise ProviderError("not_found", f"No {provider} record was found.")
            if response.status_code in {401, 403}:
                raise ProviderError("provider_auth", f"{provider} rejected the request credentials.")
            if response.status_code == 429 or response.status_code >= 500:
                if attempt == 2:
                    raise ProviderError(
                        "rate_limited" if response.status_code == 429 else "unavailable",
                        f"{provider} is temporarily unavailable.",
                        True,
                    )
                retry = response.headers.get("Retry-After", "1")
                await asyncio.sleep(min(float(retry) if retry.isdigit() else 1, 4))
                continue
            if response.status_code >= 400:
                raise ProviderError("bad_request", f"{provider} rejected this request.")
            try:
                data = response.json()
            except ValueError as exc:
                raise ProviderError(
                    "invalid_response", f"{provider} returned an invalid response.", True
                ) from exc
            await self.store.cache_put(cache_key, data)
            return data
        raise ProviderError("unavailable", f"{provider} is unavailable.", True)

    async def search(self, query: str, provider: str, language: str = "en") -> list[dict]:
        if provider == "tvmaze":
            data = await self.request(provider, "/search/shows", {"q": query})
            return [r["show"] for r in data if r["show"].get("type") == "Animation"]
        if provider == "tmdb":
            data = await self.request(
                provider, "/search/tv", {"query": query, "include_adult": "true", "language": language}
            )
            return [r for r in data["results"] if 16 in r.get("genre_ids", [])]
        if provider == "jikan":
            data = await self.request(provider, "/anime", {"q": query, "limit": 10, "sfw": "true"})
            return [r for r in data["data"] if r.get("type") in {"TV", "ONA", "OVA", "TV Special"}]
        raise ProviderError("invalid_provider", "Unsupported catalog provider.")

    async def bundle(self, provider: str, external_id: str) -> dict:
        if not external_id.isdigit():
            raise ProviderError("invalid_id", "Provider IDs must be numeric.")
        if provider == "tvmaze":
            show = await self.request(provider, f"/shows/{external_id}")
            if show.get("type") != "Animation":
                raise ProviderError("not_animation", "This title is not an animated series.")
            cast, aliases, episodes = await asyncio.gather(
                *[
                    self.request(provider, f"/shows/{external_id}/{part}")
                    for part in ("cast", "akas", "episodes")
                ]
            )
            return {"show": show, "cast": cast, "aliases": aliases, "episodes": episodes}
        if provider == "tmdb":
            show = await self.request(
                provider,
                f"/tv/{external_id}",
                {
                    "append_to_response": "translations,alternative_titles,external_ids,aggregate_credits,keywords"
                },
            )
            if not any(g["id"] == 16 for g in show.get("genres", [])):
                raise ProviderError("not_animation", "This title is not an animated series.")
            return {"show": show}
        if provider == "jikan":
            show = (await self.request(provider, f"/anime/{external_id}/full"))["data"]
            if show.get("type") not in {"TV", "ONA", "OVA", "TV Special"}:
                raise ProviderError("not_series", "This title is not an animated series.")
            cast = (await self.request(provider, f"/anime/{external_id}/characters"))["data"]
            return {"show": show, "cast": cast}
        raise ProviderError("invalid_provider", "Unsupported catalog provider.")

    async def web_search(self, query: str, language: str = "en", country: str | None = None):
        payload = {"q": query[:1000], "num": 5, "hl": language}
        if country:
            payload["gl"] = country.lower()
        data = await self.request("serper", "/search", body=payload, ttl=3600)
        return [
            {"title": r.get("title", ""), "url": r["link"], "snippet": r.get("snippet", "")[:700]}
            for r in data.get("organic", [])
            if urlparse(r.get("link", "")).scheme == "https"
        ]

    async def fetch_evidence(self, url: str) -> dict:
        parsed = urlparse(url)
        if (
            parsed.scheme != "https"
            or parsed.hostname not in self.EVIDENCE_HOSTS
            or parsed.username
            or parsed.password
            or parsed.port not in (None, 443)
        ):
            raise ProviderError(
                "unsupported_source",
                "This source is not on the evidence-fetch allowlist; use its search snippet.",
            )
        key = "evidence:" + hashlib.sha256(url.encode()).hexdigest()
        cached = await self.store.cache_get(key, 86400)
        if cached:
            return cached
        try:
            async with self.client.stream("GET", url) as response:
                if response.status_code != 200 or "text/html" not in response.headers.get("Content-Type", ""):
                    raise ProviderError("unavailable", "This page could not be read.")
                content = bytearray()
                async for chunk in response.aiter_bytes():
                    content.extend(chunk)
                    if len(content) > 1_000_000:
                        raise ProviderError("too_large", "The source page exceeds the reading limit.")
        except httpx.HTTPError as exc:
            raise ProviderError("unavailable", "The source page did not respond.", True) from exc
        soup = BeautifulSoup(bytes(content), "html.parser")
        for node in soup(["script", "style", "nav", "footer", "header", "form"]):
            node.decompose()
        paragraphs = [
            p.get_text(" ", strip=True) for p in soup.select("main p, article p, .mw-parser-output > p")
        ]
        text = re.sub(r"\s+", " ", " ".join(paragraphs) or soup.get_text(" ", strip=True))[:8000]
        result = {"url": url, "title": soup.title.get_text() if soup.title else parsed.hostname, "text": text}
        await self.store.cache_put(key, result)
        return result

    async def wikidata_aliases(self, imdb_id: str) -> dict:
        # Search is a candidate lookup only; verify P345 before accepting an entity.
        if not re.fullmatch(r"tt\d+", imdb_id):
            return {}
        data = await self.request(
            "wikidata",
            params={
                "action": "query",
                "list": "search",
                "srsearch": f"haswbstatement:P345={imdb_id}",
                "srnamespace": 0,
                "format": "json",
            },
            ttl=86400,
        )
        ids = [
            r["title"]
            for r in data.get("query", {}).get("search", [])[:3]
            if re.fullmatch(r"Q\d+", r["title"])
        ]
        if not ids:
            return {}
        entities = await self.request(
            "wikidata",
            params={
                "action": "wbgetentities",
                "ids": "|".join(ids),
                "props": "labels|aliases|claims",
                "languages": "en|fr|ar",
                "format": "json",
            },
            ttl=86400,
        )
        for eid, entity in entities.get("entities", {}).items():
            matches = [
                c.get("mainsnak", {}).get("datavalue", {}).get("value")
                for c in entity.get("claims", {}).get("P345", [])
            ]
            if imdb_id in matches:
                aliases = {
                    lang: [v["value"] for v in entity.get("aliases", {}).get(lang, [])]
                    for lang in ("en", "fr", "ar")
                }
                for lang, label in entity.get("labels", {}).items():
                    aliases.setdefault(lang, []).append(label["value"])
                return {"id": eid, "aliases": aliases, "url": f"https://www.wikidata.org/wiki/{quote(eid)}"}
        return {}
