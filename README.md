# Planet Nostalgia

A local cartoon discovery agent built with Jazzmine, Claude, Jev, FastAPI, MongoDB, Qdrant, and React. It supports English, French, and Arabic conversations.

The agent identifies half-remembered animated series, checks scene evidence, finds regional viewing options, recommends similar shows, summarizes community reviews, and runs scored quizzes. This is a noncommercial prototype with local test sessions, not production authentication.

## Repository layout

```text
backend/                 Python agent, domain tools, API, tests, and live evaluation scripts
  src/planet_nostalgia/   Agent flows, providers, retrieval, quizzes, reviews, and run supervisor
  tests/                 Automated regression tests
  scripts/               Opt-in live checks
  reports/               Generated local reports; ignored by Git
frontend/                React chat, show cards, search, reviews, and quiz controls
docs/                    Architecture, evaluation protocol, results, and source attribution
compose.yaml             MongoDB and Qdrant with persistent local volumes
.env.example             Configuration template with empty credential fields
```

## Run locally

Requirements: Linux, Docker Engine with Compose, Python 3.13, [uv](https://docs.astral.sh/uv/), and Node.js 20.19+ or 22.12+. The agent mounts a private Unix socket into its Docker sandboxes; use a local Docker daemon.

From the repository root:

```bash
cp .env.example .env
```

Edit `.env` before continuing:

- Choose `MONGO_USER` and `MONGO_PASSWORD`, and set the matching `MONGO_URI` using the format shown in the template. URL-encode credentials if necessary.
- Set `ANTHROPIC_API_KEY`, `TMDB_READ_TOKEN`, `SERPER_API_KEY`, and `OPENROUTER_API_KEY` for live conversations.
- Set `AGENT_MODE=live` to enable the real agent. The default `catalog` mode exposes catalog tools without starting Claude chat.

The backend reads this root `.env` regardless of whether it is launched from the root or `backend/`. API keys are used only by the backend. The example contains no working database password or API token.

Start the databases and backend:

```bash
docker compose up -d --wait
cd backend
uv sync --frozen
uv run planet doctor
uv run planet serve
```

In a second terminal, from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open the [chat](http://127.0.0.1:5173) or [API documentation](http://127.0.0.1:8010/docs). Use `127.0.0.1` consistently for the local session cookie. Run only one backend worker, and stop any earlier process using ports 8010 or 5173 before starting another copy.

MongoDB binds to localhost port 27027; Qdrant uses 6333 and 6334. `docker compose stop` preserves their volumes. Existing MongoDB volumes retain their original credentials; changing `.env` does not rotate them.

### Seed local API demo data

To populate the local MongoDB with fictional catalog entries and linked demo accounts,
reviews, a published artwork, likes, comments/replies, a repost, a persona, and artist
analytics, run this from `backend/` in Ubuntu/WSL:

```bash
export PLANET_DEMO_PASSWORD='ChooseAUniquePassword123'
uv run planet seed-demo
unset PLANET_DEMO_PASSWORD
```

The command only accepts a local MongoDB URI. It adds missing records without deleting
or replacing existing records and can be run again with the same password. It prints
the two demo account emails and password for Postman; the saved command report does not
contain the password. Keep the password you chose for later logins. These accounts and
fictional records are for local testing only, not production. Persona retrieval works
from the seeded record; generating new AI personas or recommendations still requires
`ANTHROPIC_API_KEY`.

## Catalog and retrieval

Run these commands from `backend/` after configuration. Live ingestion, indexing, and model checks may make paid provider requests.

```bash
uv run planet doctor --live
uv run planet seed --limit 100
uv run planet reindex --images
uv run planet evaluate
```

The curated seed spans regions and decades. Imports are repeatable and merge records only through explicit provider identifiers. The Explore page searches imported records. Conversational identification also queries provider title catalogs and web evidence on demand.

TMDB and TVmaze supply titles, aliases, descriptions, posters, and available character/episode data. Specific scenes are checked against bounded episode summaries, not inferred from a general premise. Source gaps remain explicit. Weak or conflicting matches prompt clarification. See [source attribution and limitations](docs/SOURCES.md).

OpenRouter's configured Gemini Embedding 2 model supports text and catalog-image retrieval in one vector space. This retrieves images; it does not generate them. Claude separately supplies labelled visual inferences. Actor portraits are never substituted for character images.

## Agent and application behavior

- Jazzmine registers separate flows for identification, show information, recommendations, viewing options, community opinion, and quizzes.
- Jev routes flows and activities through OpenRouter. Uncertain decisions fall back to Claude. Models are configurable in `.env`.
- One run owns a conversation at a time. Topic changes pause activities; explicit cancellation revokes the run and its tool access. Saved activities resume only on request.
- Generated sandbox scripts call a private, capability-scoped gateway. They do not receive provider credentials or the Docker socket.
- Quizzes use retrieved evidence, hide answer keys, score on the server, and reject duplicate score mutations. Episode-specific quizzes respect viewing progress.
- Review summaries use this platform's reviews, state their sample size, and avoid consensus claims for sparse feedback.
- The React chat includes sources, persistent poster cards, Stop/Resume, quizzes, show details, filters, ratings, and comments. Stream recovery retrieves an existing run without reposting the user's message.

## Product API and accounts

The versioned FastAPI surface also provides the MVP account and artist features. The
catalogue and published artist content are public; write operations require an account
session. Passwords are stored as salted scrypt hashes, and sessions use an HttpOnly
cookie. The older `/api/v1/sessions` route remains available only for local agent/chat
testing and does not grant write access to product features.

### API reference

Base URL: `http://127.0.0.1:8010`; all routes below are prefixed with `/api/v1`.
Interactive OpenAPI docs: `http://127.0.0.1:8010/docs`. Send JSON requests with
`Content-Type: application/json`. Browser clients must use `credentials: "include"`
so the session cookie is sent.

**There are two ways to get a session cookie:**

- `/auth/register` and `/auth/login` create a product account session. Use it for
  watchlists, reviews, social features, personalization, and artist features. It can
  also be used for conversations and quizzes.
- `/sessions` creates a temporary local-test session for conversations and quizzes.
  It does not create an account and cannot authorize product writes. Both use the
  HttpOnly `pn_session` cookie; Postman should retain its cookie automatically between
  requests.

#### Health, catalog, and discovery

| Method | Route | Access | Query/body |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | — |
| `GET` | `/shows` | Public | Optional `q`, `genre`, `country`, `broadcast_country`, `language`, `year_from`, `year_to`, `adult`, `min_rating`, `limit`, `offset` |
| `GET` | `/shows/random` | Public | — |
| `GET` | `/shows/of-the-day` | Public | — |
| `GET` | `/shows/{show_id}` | Public | — |
| `GET` | `/shows/{show_id}/characters` | Public | — |
| `GET` | `/shows/{show_id}/episodes` | Public | Optional `season` |
| `GET` | `/shows/{show_id}/recommendations` | Public | — |
| `GET` | `/shows/{show_id}/availability` | Public | Required `country`, e.g. `US` |
| `GET` | `/shows/{show_id}/reviews` | Public | — |
| `PUT` | `/shows/{show_id}/review` | Account | Review JSON below |

Search pagination defaults to `limit=20`, `offset=0`. A review body looks like:

```json
{
  "rating": 8,
  "comment": "Une série que j'aimais beaucoup.",
  "language": "fr",
  "contains_spoilers": false
}
```

#### Accounts and artist profile

| Method | Route | Access | Request |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | `email`, `password`, `display_name`; optional `role` (`fan` or `artist`) |
| `POST` | `/auth/login` | Public | `email`, `password` |
| `POST` | `/auth/logout` | Account | No body |
| `GET` | `/auth/me` | Account | — |
| `PATCH` | `/auth/profile` | Account | Any of `display_name`, `avatar_url`, `bio` |
| `PUT` | `/auth/password` | Account | `current_password`, `new_password` |
| `POST` | `/auth/artist/activate` | Account | No body |
| `GET` | `/artists` | Public | Optional `limit`, `offset` |
| `GET` | `/artists/{artist_id}` | Public | — |

Example registration:

```json
{
  "email": "fan@example.com",
  "password": "StrongPassword123",
  "display_name": "Fan",
  "role": "fan"
}
```

Passwords must be at least 10 characters and include uppercase, lowercase, and numeric
characters. Registration/login set the cookie; do not put passwords or cookies in URLs.

#### Watchlist, artwork, and artist dashboard

| Method | Route | Access | Request |
| --- | --- | --- | --- |
| `GET` | `/me/watchlist` | Account | Optional `limit`, `offset` |
| `POST` | `/me/watchlist/{show_id}` | Account | No body |
| `DELETE` | `/me/watchlist/{show_id}` | Account | No body |
| `GET` | `/artworks` | Public | Optional `show_id`, `limit`, `offset`; published works only |
| `GET` | `/artworks/{artwork_id}` | Public / owner | Drafts are private to their artist |
| `POST` | `/me/artworks` | Artist | Artwork JSON below |
| `GET` | `/me/artworks` | Artist | Optional `status=draft` or `published` |
| `PATCH` | `/me/artworks/{artwork_id}` | Owner artist | Fields to update |
| `DELETE` | `/me/artworks/{artwork_id}` | Owner artist | No body |
| `GET` | `/me/artist/dashboard` | Artist | Last 30 days of engagement |

Artwork example:

```json
{
  "title": "Mon illustration",
  "description": "Un fan art",
  "image_url": "https://example.com/illustration.png",
  "show_ids": ["SHOW_ID"],
  "status": "draft"
}
```

`image_url` must be an HTTP(S) URL. `show_ids` may be empty; when provided, each ID
must exist in the catalog. Set `status` to `published` to show the work publicly.

#### Likes, comments, replies, reposts, and feed

| Method | Route | Access | Request |
| --- | --- | --- | --- |
| `GET` | `/content/{target_type}/{target_id}/likes` | Public | `target_type`: `review`, `artwork`, or `comment` |
| `POST`, `DELETE` | `/content/{target_type}/{target_id}/likes` | Account | No body |
| `GET`, `POST` | `/content/{target_type}/{target_id}/comments` | Public read / account write | `target_type`: `review` or `artwork`; POST body: `{"text":"..."}` |
| `GET`, `POST` | `/comments/{comment_id}/replies` | Public read / account write | POST body: `{"text":"..."}` |
| `POST`, `DELETE` | `/content/{target_type}/{target_id}/reposts` | Account | `target_type`: `review` or `artwork`; no body |
| `GET` | `/me/feed` | Account | Optional `limit`, `offset` |

Comments support one reply level. A reposted item appears in the account's feed with
its original author.

#### Persona and recommendations

| Method | Route | Access | Request |
| --- | --- | --- | --- |
| `POST` | `/me/persona/generate?language=fr` | Account | Optional language: `en`, `fr`, or `ar`; requires `ANTHROPIC_API_KEY` |
| `GET` | `/me/persona` | Account | — |
| `POST` | `/me/recommendations` | Account | Optional `request` and `language` (`en`, `fr`, `ar`); requires `ANTHROPIC_API_KEY` |

The user needs at least one rating or saved series before generating a persona or
requesting recommendations.

#### Agent conversations, runs, and quizzes

These routes use the local-test session cookie from `POST /sessions`, not the product
account session. The frontend's chat client already includes cookies in its requests.

| Method | Route | Access | Request |
| --- | --- | --- | --- |
| `POST` | `/sessions` | Public | No body; creates a local-test session |
| `GET`, `POST` | `/conversations` | Test session | POST body: optional `title` |
| `GET` | `/conversations/{conversation_id}` | Owner test session | — |
| `POST` | `/conversations/{conversation_id}/messages` | Owner test session | `text`; optional `resume_activity_id`; returns `202` |
| `POST` | `/sdk/chat/stream` | Test session | `message`, `conversation_id`; returns server-sent events |
| `GET` | `/runs/{run_id}` | Owner test session | — |
| `POST` | `/runs/{run_id}/cancel` | Owner test session | No body |
| `GET` | `/runs/{run_id}/events` | Owner test session | Optional `after` or `Last-Event-ID` header; server-sent events |
| `GET` | `/quizzes/{quiz_id}` | Owner test session | — |
| `POST` | `/quizzes/{quiz_id}/answers` | Owner test session | `quiz_id`, `question_id`, `option` (0–3) |
| `POST` | `/quizzes/{quiz_id}/actions` | Owner test session | `quiz_id`, `action`: `pause`, `resume`, `cancel`, or `finish` |

Create a conversation with `{}` or `{"title":"Mes souvenirs"}`. Send a message with
`{"text":"Je cherche un dessin animé avec un personnage jaune."}`. Quiz sessions are
created by the agent during a conversation; there is no separate public quiz-creation
route.

Artist artworks reference an externally hosted HTTPS/HTTP image URL; this MVP does not
include binary upload or payment processing. Product records stay in MongoDB alongside
the existing agent store, while the agent keeps its separate Qdrant retrieval index.
The daily-show route selects a title with a matching premiere anniversary, then a
catalog entry marked `daily_featured: true`, then a deterministic catalog fallback for
that UTC date. Artist search analytics store matched show IDs and timestamps, not the
submitted search text or searching user's identity. Likes are unique per user and
content item; comments support one reply level; reposts appear in the user's feed with
the original author.
Interactive endpoint documentation is available at `/docs`.

See [architecture](docs/ARCHITECTURE.md) for boundaries and data flow.

## Tests and evaluation

With local MongoDB and Qdrant available, run:

```bash
cd backend
uv run pytest -q -rs
```

Backend fixture tests use isolated temporary databases and do not require live AI keys. For an authenticated MongoDB, export `MONGO_URI` in the test shell; the fixture settings deliberately ignore `.env` to avoid loading live provider credentials.

From `frontend/`:

```bash
npm test
npm run build
```

Optional live checks, from `backend/`:

```bash
uv run planet tools-smoke
uv run planet sandbox-smoke
uv run planet framework-smoke
uv run python scripts/live_scene_acceptance.py megas oban --report my-scenes
uv run python scripts/live_scene_acceptance.py vague_en vague_fr vague_ar mixed --report my-ambiguity-checks
```

The smoke commands distinguish fixture responses from actual provider behavior. Live scripts require configured keys and can make paid calls. Generated reports remain local and ignored by Git.

The earlier hard-scene development evaluation identified six of eight cases in the latest recorded observations; two remained unresolved and asked follow-up questions. That result is below the original 80% target for this harder set. See the [validation summary](docs/VALIDATION.md) and [evaluation protocol](docs/EVALUATION.md). Historical live results are not a claim that provider access was retested during repository publication.

Public deployment, payment processing, artwork uploads, comprehensive worldwide episode coverage, and commercial distribution are deferred.
