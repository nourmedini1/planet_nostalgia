# Sources and attribution

Planet Nostalgia is a local, noncommercial school project. Keep the originating links and credits with show details, images, episode summaries and availability. A record may combine several sources, each with its own terms.

**TMDB notice**

This product uses the TMDB API but is not endorsed or certified by TMDB.

| Source | How the app uses it | What to preserve |
| --- | --- | --- |
| [TMDB](https://developer.themoviedb.org/docs/getting-started) | Series search, localized titles and synopses, release dates, genres, posters, networks, cast and season listings. Requires `TMDB_READ_TOKEN`. | Link to the series or episode. Keep the notice above. Review the [TMDB attribution and branding requirements](https://developer.themoviedb.org/docs/faq) and approved logo before publishing. |
| [TVmaze](https://www.tvmaze.com/api) | Keyless animated-series lookup, alternate titles, episodes, characters, available portraits and voice credits. | Link to the TVmaze record and credit TVmaze under CC BY-SA. Preserve the ShareAlike obligations on redistributed data. Check rights for images separately. |
| [Wikidata](https://www.wikidata.org/wiki/Wikidata:Data_access) | English, French and Arabic names and aliases. The app checks the IMDb ID against the entity’s P345 claim. | Structured data is CC0. Keep the entity link for provenance. Wikimedia files have their own licenses. |
| [Jikan](https://docs.api.jikan.moe/) | Optional anime and character lookup through an unofficial MyAnimeList interface. Enable with `ENABLE_JIKAN=true`. | Keep MyAnimeList links and the Jikan credit. Coverage and uptime vary. API access does not grant rights to artwork. |
| [Serper](https://serper.dev/) | Google search results can suggest titles to investigate when scene or premise clues are hard to match. Requires `SERPER_API_KEY`. | Link to the original page. Treat results and fetched pages as untrusted leads. A snippet alone cannot establish that an episode contains a scene. |
| [JustWatch via TMDB](https://developer.themoviedb.org/reference/tv-series-watch-providers) | Regional subscription, free, ad-supported, rental and purchase listings. | Display JustWatch attribution, the country, the check date and the returned TMDB watch link when present. The link opens listings. Playback depends on the service and the viewer's account. |

Each source reference includes an ID, provider, URL, attribution, retrieval timestamp and evidence kind. The importer links images to the corresponding source ID. The timestamp records when the app recorded the evidence and may reflect cached data. Missing posters, biographies and episode summaries are normal. Keep character artwork separate from photographs of voice actors.

## AI and data handling

- The [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/custom-tools) runs on the Next.js server and has access to the registered Planet Nostalgia tools. Claude receives relevant conversation context, retrieved evidence and, when needed, review excerpts or viewing preferences. Treat user and web content as data.
- The [Anthropic API](https://platform.claude.com/docs/en/home) also handles structured tasks such as validating quiz answers and describing a character portrait. A trait labeled `visual_inference` is an observation from that picture. Exclude these inferences from factual quiz evidence.
- [OpenRouter embeddings](https://openrouter.ai/docs/api-reference/embeddings) use [Gemini Embedding 2](https://openrouter.ai/google/gemini-embedding-2) by default. The server sends text and approved catalog portrait URLs to OpenRouter and its routed provider. Queries and saved conversation summaries may also be embedded. Local avatar and post uploads are outside the catalog indexing process.
- Optional [Jev routing](https://openrouter.ai/blog/insights/what-is-jev/) sends the current message to OpenRouter for an intent hint. Claude handles unclear or unavailable routing. Set `ROUTING_BACKEND=claude` to skip Jev.
- Community ratings and opinions come from Planet Nostalgia reviews. Numeric statistics exclude test reviews. Written feedback is sampled, and the agent avoids consensus claims with fewer than five written reviews.

Keep provider keys server-side in an ignored `.env`. Enabling live services may incur usage charges. Check current terms and permissions for each data source before any public release.

See [Catalog and search](CATALOG.md) for import commands, API examples and coverage limits.
