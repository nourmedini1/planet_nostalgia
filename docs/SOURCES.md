# Data sources and attribution

No single source provides complete worldwide animated-series metadata, localized aliases, character biographies, portraits, and appearance traits. Every imported record retains provider IDs, source URLs, attribution, and retrieval timestamps. Missing values are retained rather than invented.

| Source | Used for | Access and usage notes |
|---|---|---|
| [TMDB documentation](https://developer.themoviedb.org/docs/getting-started) | Primary catalog when configured: descriptions, posters, translations, genres, dates, credits | Read Access Token required. Developer access is noncommercial; follow [TMDB attribution requirements](https://developer.themoviedb.org/docs/faq). Image rights remain separate. |
| [TVmaze API](https://www.tvmaze.com/api) | Keyless series import, episodes, aliases, character names and available character portraits | Attribute TVmaze and link to the originating record. API data is offered under CC BY-SA; preserve its ShareAlike obligations when distributing derived data. Coverage is uneven. |
| [Jikan](https://docs.api.jikan.moe/) | Optional anime and character enrichment | Unofficial MyAnimeList interface; disabled by default, rate limited, replaceable. Availability is not guaranteed and API access does not grant artwork rights. |
| [Wikidata access](https://www.wikidata.org/wiki/Wikidata:Data_access) | Multilingual aliases linked through verified external IDs | Structured data is CC0. Wikimedia image licenses must be checked separately. |
| [Serper](https://serper.dev/) | Google search snippets for obscure clues | Key required. Snippets are leads; bounded source retrieval verifies available pages. Search results and pages are untrusted evidence. |
| [TMDB watch providers](https://developer.themoviedb.org/reference/tv-series-watch-providers) | Region-specific viewing options | Include JustWatch attribution and the returned TMDB watch link. Do not describe this link as a provider's playback URL. Availability is cached for six hours and dated. |

Required TMDB notice when displaying its data: “This product uses the TMDB API but is not endorsed or certified by TMDB.” Follow its branding requirements, including the approved logo, before publishing any TMDB-backed interface. This project remains local and noncommercial.

[AniList's terms](https://docs.anilist.co/guide/terms-of-use) restrict competing services and mass collection. AniList is intentionally not part of this foundation.

The local database is a combination of separately attributed records, not a newly licensed dataset. Do not assume CC0 applies to TVmaze data or that a metadata license covers posters and character art. Public/commercial use needs a source-specific review of applicable permissions and attribution.

## Framework and AI services

- [Jazzmine documentation](https://www.jazzmine.dev/) and [official market-agent example](https://github.com/nourmedini1/jazzmine-core/tree/master/examples/market_agent): AgentBuilder, tools, flows, storage, sandbox execution, lifecycle teardown. Python package pinned to 0.1.42.
- [OpenRouter embedding API](https://openrouter.ai/docs/api_reference/embeddings): the implementation uses `/api/v1/embeddings`, ordered response indices, float vectors, and image inputs wrapped in `content` arrays. Provider keys and raw vectors are never returned to the browser.
- [Gemini Embedding 2 through OpenRouter](https://openrouter.ai/google/gemini-embedding-2): one model for text and image inputs. Configured at 768 dimensions, in a model-specific Qdrant namespace. Input text and approved catalog image URLs are sent to OpenRouter and its routed provider.
- [Anthropic API documentation](https://docs.anthropic.com/): Claude reasoning, tool-script generation, quiz generation/verification, and separately labelled portrait analysis. Model access is checked at runtime.
- [Anthropic structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs): `output_config.format` constrains JSON schemas for the domain services and the small Jazzmine compatibility adapter. Native AST validation and sandbox execution remain in place.
- [Jev through OpenRouter](https://openrouter.ai/blog/insights/what-is-jev/): typed `choice` decisions through `POST /api/alpha/decisions`, using `typesafe/jev-1.14`. [TypeSafe's API reference](https://docs.typesafe.ai/api/system-one) documents the state/question/answer contract. Confidence is a routing signal, not proof of correctness; the application validates results and falls back to Claude.

Visual similarity scores and Claude-derived appearance traits are inferences, not canonical character facts. They must not become authoritative quiz evidence.
