import asyncio
import re
import unicodedata
from uuid import NAMESPACE_URL, uuid5

from .db import Store
from .context import RunContext, mutation_guard
from .models import Character, Evidence, Image, Show, now
from .providers import ProviderError, Providers, plain


def stable_id(value: str) -> str:
    return str(uuid5(NAMESPACE_URL, "planet-nostalgia:" + value))


def normalize(value: str) -> str:
    value = unicodedata.normalize("NFKD", value.casefold())
    value = "".join(c for c in value if not unicodedata.combining(c))
    value = value.translate(str.maketrans("أإآىؤئ", "ااايوي"))
    return re.sub(r"[^\w\s]", " ", value).strip()


def source(provider: str, sid: str, url: str, text: str = "") -> Evidence:
    attribution = {
        "tvmaze": "TVmaze — CC BY-SA",
        "tmdb": "TMDB",
        "jikan": "MyAnimeList via Jikan (unofficial)",
        "wikidata": "Wikidata — CC0",
    }.get(provider, provider)
    return Evidence(
        id=f"{provider}:{sid}", provider=provider, url=url, attribution=attribution, excerpt=plain(text)
    )


def image(url: str | None, kind: str, evidence: Evidence) -> list[Image]:
    return [Image(url=url, kind=kind, source_id=evidence.id)] if url else []


def normalize_bundle(provider: str, bundle: dict) -> tuple[Show, list[Character], list[dict]]:
    raw = bundle["show"]
    sid = str(raw.get("id", raw.get("mal_id")))
    show_id = stable_id(f"{provider}:{sid}")
    characters, episodes = [], []
    if provider == "tvmaze":
        ref = source(provider, sid, raw["url"], raw.get("summary", ""))
        network = raw.get("network") or raw.get("webChannel") or {}
        language = {
            "English": "en",
            "French": "fr",
            "Arabic": "ar",
            "Japanese": "ja",
            "Chinese": "zh",
            "Korean": "ko",
            "Hindi": "hi",
            "Spanish": "es",
        }.get(raw.get("language"), raw.get("language"))
        external = {"tvmaze": sid}
        for key, value in raw.get("externals", {}).items():
            if value is not None and key in {"imdb", "thetvdb"}:
                external["tvdb" if key == "thetvdb" else key] = str(value)
        show = Show(
            id=show_id,
            title=raw["name"],
            original_title=raw["name"],
            external_ids=external,
            descriptions={"en": plain(raw.get("summary"))},
            aliases={"und": list(dict.fromkeys(a["name"] for a in bundle.get("aliases", [])))},
            genres=raw.get("genres", []),
            languages=[language] if language else [],
            broadcast_countries=[network["country"]["code"]] if network.get("country") else [],
            networks=[network["name"]] if network.get("name") else [],
            first_air_date=raw.get("premiered"),
            end_date=raw.get("ended"),
            status=raw.get("status"),
            images=image((raw.get("image") or {}).get("original"), "poster", ref),
            sources=[ref],
        )
        for credit in bundle.get("cast", []):
            c, person = credit["character"], credit["person"]
            cref = source(provider, f"character:{c['id']}", c.get("url", raw["url"]))
            characters.append(
                Character(
                    id=stable_id(f"tvmaze:character:{c['id']}:{sid}"),
                    show_id=show_id,
                    name=c["name"],
                    external_ids={"tvmaze": str(c["id"])},
                    images=image((c.get("image") or {}).get("original"), "character", cref),
                    sources=[cref],
                    voice_actors=[
                        {
                            "name": person["name"],
                            "image": (person.get("image") or {}).get("original"),
                            "provider_id": str(person["id"]),
                        }
                    ],
                )
            )
        for ep in bundle.get("episodes", []):
            eref = source(provider, f"episode:{ep['id']}", ep["url"], ep.get("summary", ""))
            episodes.append(
                {
                    "id": stable_id(f"tvmaze:episode:{ep['id']}"),
                    "show_id": show_id,
                    "title": ep.get("name"),
                    "season": ep.get("season"),
                    "number": ep.get("number"),
                    "description": plain(ep.get("summary")),
                    "airdate": ep.get("airdate"),
                    "sources": [eref.model_dump(mode="json")],
                }
            )
    elif provider == "tmdb":
        ref = source(provider, sid, f"https://www.themoviedb.org/tv/{sid}", raw.get("overview", ""))
        descriptions = {"en": raw.get("overview") or ""}
        aliases: dict[str, list[str]] = {}
        for tr in raw.get("translations", {}).get("translations", []):
            lang, data = tr["iso_639_1"], tr["data"]
            if data.get("name"):
                aliases.setdefault(lang, []).append(data["name"])
            if data.get("overview"):
                descriptions[lang] = data["overview"]
        aliases.setdefault("und", []).extend(
            t["title"] for t in raw.get("alternative_titles", {}).get("results", [])
        )
        external = {"tmdb": sid}
        for key in ("imdb_id", "tvdb_id"):
            if raw.get("external_ids", {}).get(key):
                external[key.removesuffix("_id")] = str(raw["external_ids"][key])
        poster = "https://image.tmdb.org/t/p/w500" + raw["poster_path"] if raw.get("poster_path") else None
        backdrop = (
            "https://image.tmdb.org/t/p/w1280" + raw["backdrop_path"] if raw.get("backdrop_path") else None
        )
        show = Show(
            id=show_id,
            title=raw["name"],
            original_title=raw.get("original_name"),
            aliases=aliases,
            descriptions=descriptions,
            external_ids=external,
            genres=[g["name"] for g in raw.get("genres", [])],
            countries=raw.get("origin_country", []),
            languages=raw.get("languages", []),
            networks=[n["name"] for n in raw.get("networks", [])],
            first_air_date=raw.get("first_air_date"),
            end_date=raw.get("last_air_date") if raw.get("status") == "Ended" else None,
            status=raw.get("status"),
            adult=raw.get("adult"),
            images=image(poster, "poster", ref) + image(backdrop, "backdrop", ref),
            sources=[ref],
        )
        for actor in raw.get("aggregate_credits", {}).get("cast", []):
            for role in actor.get("roles", []):
                name = role.get("character", "").removesuffix(" (voice)")
                if name:
                    characters.append(
                        Character(
                            id=stable_id(f"tmdb:character:{sid}:{name}"),
                            show_id=show_id,
                            name=name,
                            sources=[ref],
                            voice_actors=[
                                {
                                    "name": actor["name"],
                                    "provider_id": str(actor["id"]),
                                    "image": "https://image.tmdb.org/t/p/w185" + actor["profile_path"]
                                    if actor.get("profile_path")
                                    else None,
                                }
                            ],
                        )
                    )
    elif provider == "jikan":
        ref = source(provider, sid, raw["url"], raw.get("synopsis", ""))
        show = Show(
            id=show_id,
            title=raw["title"],
            original_title=raw.get("title_japanese"),
            aliases={
                "en": [raw["title_english"]] if raw.get("title_english") else [],
                "ja": [raw["title_japanese"]] if raw.get("title_japanese") else [],
                "und": raw.get("title_synonyms", []),
            },
            descriptions={"en": plain(raw.get("synopsis"))},
            external_ids={"mal": sid},
            genres=[g["name"] for g in raw.get("genres", [])],
            languages=["ja"],
            first_air_date=(raw.get("aired", {}).get("from") or "")[:10] or None,
            status=raw.get("status"),
            images=image(raw.get("images", {}).get("jpg", {}).get("large_image_url"), "poster", ref),
            sources=[ref],
        )
        for credit in bundle.get("cast", []):
            c = credit["character"]
            cref = source(provider, f"character:{c['mal_id']}", c["url"])
            characters.append(
                Character(
                    id=stable_id(f"mal:character:{c['mal_id']}:{sid}"),
                    show_id=show_id,
                    name=c["name"],
                    external_ids={"mal": str(c["mal_id"])},
                    sources=[cref],
                    images=image(c.get("images", {}).get("jpg", {}).get("image_url"), "character", cref),
                    voice_actors=[
                        {"name": v["person"]["name"], "language": v["language"]}
                        for v in credit.get("voice_actors", [])
                    ],
                )
            )
    else:
        raise ProviderError("invalid_provider", "Unsupported catalog provider.")
    return show, characters, episodes


class Catalog:
    def __init__(self, store: Store, providers: Providers):
        self.store, self.providers = store, providers
        self.import_lock = asyncio.Lock()

    async def get(self, show_id: str) -> dict:
        show = await self.store.get("shows", {"id": show_id})
        if not show:
            raise ProviderError("not_found", "This show is not in the local catalog.")
        return show

    async def import_show(self, provider: str, external_id: str, ctx: RunContext | None = None) -> dict:
        bundle = await self.providers.bundle(provider, str(external_id))
        show, characters, episodes = normalize_bundle(provider, bundle)
        if "imdb" in show.external_ids:
            try:
                wiki = await self.providers.wikidata_aliases(show.external_ids["imdb"])
            except ProviderError:
                wiki = {}
            if wiki:
                show.external_ids["wikidata"] = wiki["id"]
                for lang, aliases in wiki["aliases"].items():
                    show.aliases.setdefault(lang, []).extend(aliases)
                show.sources.append(source("wikidata", wiki["id"], wiki["url"]))
        async with mutation_guard(ctx):
            return await self.save_bundle(show, characters, episodes)

    async def save_bundle(self, show: Show, characters: list[Character], episodes: list[dict]) -> dict:
        async with self.import_lock:
            linked = set()
            for provider, eid in show.external_ids.items():
                link = await self.store.get("source_links", {"key": f"{provider}:{eid}"})
                if link:
                    linked.add(link["show_id"])
            if len(linked) > 1:
                raise ProviderError(
                    "identity_conflict", "Provider identifiers disagree; manual review is required."
                )
            old = await self.store.get("shows", {"id": next(iter(linked)) if linked else show.id})
            data = show.model_dump(mode="json")
            if old:
                data["id"] = old["id"]
                data["daily_featured"] = old.get("daily_featured", data.get("daily_featured", False))
                # TMDB supplies the preferred display record; all translations and origins remain available.
                if provider_preferred(old, data):
                    data["title"] = old["title"]
                    data["original_title"] = old.get("original_title")
                for name in ("external_ids", "descriptions"):
                    data[name] = {**old.get(name, {}), **{k: v for k, v in data[name].items() if v}}
                for lang in set(old.get("aliases", {})) | set(data["aliases"]):
                    data["aliases"][lang] = list(
                        dict.fromkeys(old.get("aliases", {}).get(lang, []) + data["aliases"].get(lang, []))
                    )
                for name in ("genres", "countries", "broadcast_countries", "languages", "networks"):
                    data[name] = list(dict.fromkeys(old.get(name, []) + data[name]))
                data["sources"] = list(
                    {s["id"]: s for s in old.get("sources", []) + data["sources"]}.values()
                )
                data["images"] = list({s["url"]: s for s in old.get("images", []) + data["images"]}.values())
                for name in ("first_air_date", "end_date", "status", "adult"):
                    if data[name] is None:
                        data[name] = old.get(name)
                data["revision"] = old.get("revision", 0) + 1
                data["community_revision"] = old.get("community_revision", 0)
            data["updated_at"] = now()
            await self.store.put("shows", {"id": data["id"]}, data)
            for provider, eid in data["external_ids"].items():
                key = f"{provider}:{eid}"
                await self.store.put("source_links", {"key": key}, {"key": key, "show_id": data["id"]})
            for character in characters:
                c = character.model_dump(mode="json")
                c["show_id"] = data["id"]
                previous = await self.store.get("characters", {"id": c["id"]})
                if previous:
                    c["traits"] = previous.get("traits", [])
                    c["description"] = c["description"] or previous.get("description")
                    c["sources"] = list(
                        {s["id"]: s for s in previous.get("sources", []) + c["sources"]}.values()
                    )
                await self.store.put("characters", {"id": c["id"]}, c)
            for ep in episodes:
                ep["show_id"] = data["id"]
                await self.store.put("episodes", {"id": ep["id"]}, ep)
            return data

    async def discover(self, query: str, limit: int = 5, language: str = "en") -> dict:
        found, failures = [], []
        names = ["tvmaze"]
        if self.providers.settings.configured()["tmdb"]:
            names.insert(0, "tmdb")
        if self.providers.settings.enable_jikan:
            names.append("jikan")
        for provider in names:
            try:
                rows = await self.providers.search(query, provider, language=language)
                for r in rows[:limit]:
                    eid = str(r.get("id", r.get("mal_id")))
                    description = plain(r.get("overview", r.get("summary", r.get("synopsis", ""))))[:3000]
                    url = f"https://www.themoviedb.org/tv/{eid}" if provider == "tmdb" else r.get("url", "")
                    found.append(
                        {
                            "provider": provider,
                            "external_id": eid,
                            "title": r.get("name", r.get("title")),
                            "date": r.get(
                                "first_air_date", r.get("premiered", (r.get("aired") or {}).get("from"))
                            ),
                            "description": description,
                            "sources": [source(provider, eid, url, description).model_dump(mode="json")],
                        }
                    )
            except ProviderError as exc:
                failures.append({"provider": provider, "code": exc.code, "message": exc.message})
        return {
            "candidates": found,
            "provider_errors": failures,
            "search_scope": "provider_catalogs",
            "search_matches": "titles_and_aliases_not_plot_text",
        }

    async def episodes(self, show_id: str, season: int | None = None) -> list[dict]:
        show = await self.get(show_id)
        query = {"show_id": show_id}
        if season is not None:
            query["season"] = season
        rows = await self.store.many("episodes", query, sort=[("season", 1), ("number", 1)])
        if not rows and season is not None and "tmdb" in show["external_ids"]:
            sid = show["external_ids"]["tmdb"]
            raw = await self.providers.request("tmdb", f"/tv/{sid}/season/{season}")
            for ep in raw.get("episodes", []):
                ref = source(
                    "tmdb",
                    f"episode:{ep['id']}",
                    f"https://www.themoviedb.org/tv/{sid}/season/{season}/episode/{ep['episode_number']}",
                    ep.get("overview"),
                )
                item = {
                    "id": stable_id(f"tmdb:episode:{ep['id']}"),
                    "show_id": show_id,
                    "season": season,
                    "number": ep["episode_number"],
                    "title": ep["name"],
                    "description": ep.get("overview", ""),
                    "airdate": ep.get("air_date"),
                    "sources": [ref.model_dump(mode="json")],
                }
                from .context import current_run

                async with mutation_guard(current_run.get()):
                    await self.store.put("episodes", {"id": item["id"]}, item)
                rows.append(item)
        return rows


def provider_preferred(old: dict, new: dict) -> bool:
    return "tmdb" in old.get("external_ids", {}) and "tmdb" not in new.get("external_ids", {})
