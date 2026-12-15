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

Production accounts, public deployment, comprehensive worldwide episode coverage, and commercial distribution are deferred.


# Planet Nostalgia — Spring Boot & Bootstrap Setup

Starter stack for **Planet Nostalgia** featuring a Java 25 Spring Boot REST API, PostgreSQL 16 database, Docker Compose orchestration, and a Bootstrap 5.3 front-end.
<br>

Quick Start (Backend + Database) => Checkout the feature branch:
git checkout feature/springboot-bootstrap-docker
<br>

Build and start PostgreSQL and the Spring Boot API:
docker compose -f compose.spring.yml up --build
<br>

Verify the API is running:
Open http://localhost:8080/api/cartoons (returns [] initially).
<br>
Running the Bootstrap UI
Serve bootstrap-ui/ with any local static HTTP server while the API is running:
cd bootstrap-ui
python3 -m http.server 3000
<br>
Then open http://localhost:3000 in your browser to view and add cartoons.

<br>
## Project Structure

```text
├── compose.spring.yml       # Docker Compose setup (PostgreSQL + Spring Boot API)
├── spring-api/
│   ├── Dockerfile           # Multi-stage Java 25 build & runtime image
│   └── api/                 # Maven project (pom.xml, mvnw, src/)
│       └── src/main/java/com/planetnostalgia/api/
│           ├── entity/      # JPA entities (e.g., Cartoon.java)
│           ├── repository/  # Spring Data JPA repositories
│           ├── service/     # Business logic
│           └── controller/  # REST controllers (/api/cartoons)
└── bootstrap-ui/
    ├── index.html           # Bootstrap 5.3 interface
    └── app.js               # Fetch API integration with /api/cartoons
