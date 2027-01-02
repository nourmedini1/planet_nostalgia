# Planet Nostalgia

A school project for rediscovering animated series, sharing fan art and talking about shows. One Next.js app serves the website, account and community APIs, and the English, French and Arabic cartoon guide.

## Deploy the student demo

Use the [Azure and GitHub Actions guide](docs/AZURE.md) for private demo access, the one-time VM setup, release controls, encrypted backups and the presentation checklist. A merge to protected `master` publishes a tested image. GitHub updates a running VM and leaves a deallocated VM off. Nour controls start, stop and rollback. Use the manual instructions below for a separate installation.

## Start the entire platform with Docker

Use Git and Docker Engine with the Compose plugin. On a fresh clone, create the private settings file once.

```bash
git clone --branch feature/nextjs-backend --single-branch https://github.com/nourmedini1/planet_nostalgia.git
cd planet_nostalgia
install -m 600 .env.example .env
```

Edit `.env` and add the provider keys. For a VM, set `SITE_HOST` to its public IPv4 or DNS name, and allow inbound TCP 80 and 443. This enables automatic HTTPS and acceptance of the Let’s Encrypt subscriber agreement. Leave it blank for a private [localhost](http://localhost) demo. Compose generates database credentials automatically.

```bash
docker compose up -d
docker compose ps -a
```

Nginx balances the Next.js website and ordinary APIs across two instances. MongoDB, Qdrant and uploaded media stay on private volumes. The catalog loads in the background. Chat opens at `/agent`. Once services are healthy, run `sh scripts/compose-check.sh`. See [the deployment guide](docs/DEPLOY.md) for keys, costs, HTTPS, backup, security limits and updates.

## Develop locally with npm

Use Node.js 22.18 or later, npm and Docker Compose. On a fresh clone, create your private configuration once.

```bash
cp -n .env.example .env
```

Set `MONGO_USER` and `MONGO_PASSWORD` in `.env`. The app builds the local connection string from those fields. Leave `MONGO_URI` empty unless you want an explicit connection string. If you have an existing Mongo volume, keep its original credentials, Compose project name and database name. Back up the volume before switching versions and stop any older backend that uses it.

For the full demo, set `AGENT_MODE=live` and fill in the four keys in the same file. Only the server and import scripts read them.

| Setting | Used for |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude Agent SDK, evidence checks, quiz generation, character imagery and personal picks |
| `OPENROUTER_API_KEY` | Text and image embeddings, semantic memory and optional Jev routing |
| `TMDB_READ_TOKEN` | Catalog metadata, translations and regional JustWatch listings |
| `SERPER_API_KEY` | Search for obscure scenes and possible titles |

The template uses `auto` mode. Compose enables Claude when you supply the Anthropic key. You can browse, sign in, post and use TVmaze without AI keys. Choose an accessible model with `ANTHROPIC_MODEL`. Set `ROUTING_BACKEND=claude` to skip Jev. Live requests may incur charges. Keep provider credentials out of public environment variables.

```bash
docker compose -f compose.dev.yaml up -d
npm install
npm run dev
```

Visit [Planet Nostalgia](http://localhost:3000), [the library](http://localhost:3000/library) or [Ask Nostalgia](http://localhost:3000/agent). Check [service health](http://localhost:3000/api/v1/health) if the data takes a moment to appear. MongoDB and Qdrant use persistent local volumes. Leave those volumes in place when stopping Docker Compose.

If the library is empty, run the following in another terminal. The first command checks 100 curated titles and skips uncertain matches. The second needs OpenRouter and can make many paid requests. Add `--limit 5` for a small trial.

```bash
npm run catalog -- seed
npm run catalog -- reindex --images
```

## Try the app

1. Search the library, filter by release year or genre and open a show. Explore the cast, choose a viewing country or save the show to a watchlist.
2. [Create a fan account](http://localhost:3000/signup), write a review or share a [post](http://localhost:3000/posts). Try a picture, an H.264 MP4 or a show tag. Review [Liked Posts](http://localhost:3000/liked), [Reposts](http://localhost:3000/reposts) and [Saved posts](http://localhost:3000/saved) independently.
3. [Take the character quiz](http://localhost:3000/quiz) and save your match to your profile. [For you](http://localhost:3000/recommendations) uses rated and saved shows to make personal recommendations. [Surprise me](http://localhost:3000/random) offers a random pick.
4. Choose the [demo Artist Pass](http://localhost:3000/payment). No payment is collected. Save a private draft in [My work](http://localhost:3000/works), publish it and check reactions on the [dashboard](http://localhost:3000/dashboard).
5. Ask Nostalgia “I remember a robot teenager trying to fit in at school. What show was that?” Open the poster or expand the sources. Try an unclear memory to get a follow-up.
6. Start a quiz, switch to another question, then resume. Stop cancels an active reply. Refreshing the page restores saved messages and reconnects to a running reply.

## Code and API guide

- `app/` and `components/` contain the team’s pages and browser controls. `app/api/v1/[...path]/route.ts` dispatches same-origin requests in the Node.js runtime.
- [Account screens](docs/ACCOUNTS.md) explains signup, profile settings and the demo Artist Pass.
- [The community API](docs/SOCIAL.md) covers authentication, profiles, discussions, uploads, artists, watchlists and personalization. Uploaded images are re-encoded. Images and videos live in the `uploads` volume with Compose or the ignored `.uploads/` directory in npm development. Back up that folder alongside MongoDB.
- [Catalog and search](docs/CATALOG.md) explains filters, direct provider searches, repeatable imports and rebuilding both Qdrant indexes.
- [Chat and quizzes](docs/CHAT.md) includes browser examples for messages, event replay, cancellation and scoring. The [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript) runs locally with 17 [custom tools](https://code.claude.com/docs/en/agent-sdk/custom-tools) and no built-in shell or filesystem tools. The server launches the SDK's local executable and needs a writable temporary directory.
- [Validation](docs/VALIDATION.md) separates automated checks and live results. [Source credits](docs/SOURCES.md) cover provider terms, data sharing and availability links.

This is a noncommercial school demo. Keep one chat owner per database. Nginx routes all conversations, quiz state changes and cancellations to that process. After a restart, the first chat request marks unfinished runs interrupted and pauses active activities. MongoDB retains history, quizzes and checkpoints. The app does not require an additional API server or AI container.

This product uses the TMDB API but is not endorsed or certified by TMDB. Availability data from JustWatch via TMDB. TVmaze data is provided under CC BY-SA.
