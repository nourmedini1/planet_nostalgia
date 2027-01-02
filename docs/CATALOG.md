# Catalog and search

**The library searches imported shows. The live agent can also find a series the library has never seen.** For a title or filter, use the library. For a remembered plot, character or scene, open [the agent](http://localhost:3000/agent).

## Populate the library

The [complete Docker stack](DEPLOY.md) runs its importer automatically. Run `docker compose run --rm --no-deps catalog catalog.cjs import tvmaze 7323` for one additional verified provider ID. In the commands below, Docker users can replace `npm run catalog --` with `docker compose run --rm --no-deps catalog catalog.cjs`.

### Local npm development

Run these commands from the project root after installing dependencies, configuring MongoDB in `.env` and starting the databases with `docker compose -f compose.dev.yaml up -d`. The command-line tools read the same root `.env` as the app.

```bash
npm run catalog -- seed --limit 5
npm run catalog -- seed
```

The first command is a small trial. The second checks all 100 curated titles. The importer uses TMDB when `TMDB_READ_TOKEN` is present and TVmaze otherwise. It accepts one exact normalized title match, checking the year when specified. A seed list of 100 titles can yield fewer than 100 shows. MongoDB stores the outcome for each query in `checkpoints`.

| Status | Meaning |
| --- | --- |
| `imported` | The series has a stable internal ID and is searchable by title. |
| `needs_review` | No unique match. Check the original title, version and year, then import the verified ID. |
| `failed` | Check connectivity, credentials and provider availability. Rerun the command to try again. |

To import a single show, pass its numeric **provider ID**. For example, the first command uses the ID in [TMDB’s Megas XLR listing](https://www.themoviedb.org/tv/472).

```bash
npm run catalog -- import tmdb 472
npm run catalog -- import tvmaze 7323
```

The command also accepts `jikan` when enabled. Repeating an import updates the existing provider record. Cross-provider merges require shared external identifiers. A similar title alone cannot merge two records. Conflicting IDs require review. A TMDB import can supplement credits and episode listings from TVmaze when both records share a verified IMDb ID. This step is best effort.

## Build semantic search

MongoDB holds the source records. Qdrant stores separate indexes for catalog items and user-scoped conversation memory. Set `OPENROUTER_API_KEY` for the commands below. Indexing can make paid calls, especially with portraits.

```bash
npm run catalog -- reindex --limit 5
npm run catalog -- reindex --images
npm run catalog -- memory
```

- `seed` skips indexing. A single import attempts text indexing when a key is available. Run `reindex` to build or repair the library index. Its limit applies in internal ID order.
- Text indexing covers available English, French and Arabic descriptions, a fallback description, and character descriptions or traits. A title can stand in for a missing description. Text-only runs leave existing portrait vectors intact.
- `--images` also indexes one available portrait per eligible character, up to `MAX_IMAGES_PER_SHOW` (default 20). It enables a text clue to retrieve a visually similar character. The score measures similarity and does not prove identity.
- `memory` rebuilds the episodic memory vectors from MongoDB. Retrieval filters by the session owner's ID. Changing the embedding model or dimensions selects a different pair of collections. Rebuild both indexes after such a change.
- The default model is `google/gemini-embedding-2` with 768 dimensions. Indexing reuses cached catalog vectors and stable point IDs. If semantic retrieval is unavailable, title, alias and character matching still work. Checking Qdrant health alone does not prove it has been populated.

## Discovery endpoints

All paths below use `GET` and the prefix `/api/v1`. They can be read without signing in. Use the show's **internal ID** from `results[].show.id` in place of `{id}`.

| Path | Response |
| --- | --- |
| `/shows` | Ranked `results` with `show`, score and supporting or conflicting clues, plus `total`, `retrieval`, `needs_clarification` and `follow_up`. |
| `/shows/random` | A random imported `show` and selection reason. |
| `/shows/of-the-day` | A deterministic UTC daily pick. Premiere anniversaries take priority, followed by editorial picks, then the full catalog. |
| `/shows/{id}` | Show metadata, localized descriptions and aliases, images, external IDs and source references. |
| `/shows/{id}/characters` | Up to 200 characters with available portraits and separate voice credits. |
| `/shows/{id}/episodes?season=1` | Episodes with optional season 0–50. Missing season records can be retrieved from TMDB. Without a season, returns up to 1,000 stored episodes, trying season 1 if none are stored. |
| `/shows/{id}/recommendations` | Up to five related imported shows and reasons. |
| `/shows/{id}/availability?country=TN` | Country-specific offers, check time, attribution and watch link. Requires a verified TMDB mapping and token. Cached for six hours. Empty offers mean availability is unknown. |
| `/shows/{id}/reviews` | Rating count, distribution, average and sampled comments. Spoilers are excluded unless `spoilers=true`. |

Search accepts `q`, `genre`, `network`, `country` (origin), `broadcast_country`, `language`, `year_from`, `year_to`, `adult=true|false` and `min_rating` (1–10). Use two-letter country codes and an original show language such as `ja`. Years are inclusive premiere years from 1900 to 2100. The default page is `limit=20&offset=0`, with at most 50 results per page. A supplied filter may exclude shows with unknown metadata.

Try the following from a terminal with the app running.

```bash
base=http://localhost:3000/api/v1
curl -sS "$base/shows?genre=Comedy&year_from=1990&limit=5"
curl -sS -G "$base/shows" --data-urlencode "q=سبونج بوب"
curl -sS "$base/shows/of-the-day"
```

To open the first search result and check availability from the browser console, run this on the local site.

```js
const search = await fetch("/api/v1/shows?q=SpongeBob").then(r => r.json())
const first = search.results[0]?.show
if (first) {
  const url = "/api/v1/shows/" + encodeURIComponent(first.id)
  const response = await fetch(url + "/availability?country=FR")
  console.log(response.status, await response.json())
}
```

Invalid query values generally return HTTP 422. Missing records return 404. Unconfigured or inaccessible providers can return 502 or 503. Check `detail` on error responses. See [Accounts and community](SOCIAL.md) for review submission, watchlists and personalized recommendations.

## What a scene search can verify

With live chat enabled, Claude converts remembered details into a small set of possible titles and searches configured providers directly. Those provider endpoints search titles. The agent checks the returned descriptions, cast or episode evidence before presenting a match. Optional Serper results help discover additional titles. Evidence pages are restricted to approved HTTPS hosts, with redirects disabled and response sizes bounded.

For scenes, the agent ranks episode summaries by relevant terms. It checks a limited number of candidates and seasons, including explicitly remembered seasons where possible. Missing summaries, differences between dubs and limited season coverage can leave a scene unresolved. A general premise cannot confirm a specific scene. When the evidence is insufficient, the agent asks for a distinguishing detail.

See [Sources and attribution](SOURCES.md) for provider links, image rights, credit requirements and data sent to external services.
