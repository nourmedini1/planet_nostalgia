# Architecture

The repository separates the Python backend from the React frontend. They communicate through versioned HTTP endpoints and streamed run events; the frontend never connects directly to databases or AI providers.

## Backend

- `catalog.py` and `providers.py` normalize external records, preserve provenance, distinguish characters from actors, and merge only explicit cross-source identifiers.
- `search.py`, `embeddings.py`, `identification.py`, and `scene_evidence.py` combine lexical/fuzzy retrieval, multilingual multimodal vectors, external title discovery, and episode evidence. Model title hypotheses are verified against actual provider records.
- `quizzes.py` owns evidence verification, server-side answer keys, progress, and deterministic scoring. `community.py` owns review statistics and grounded opinion summaries.
- `agent.py`, `decisions.py`, `memory.py`, and the Jazzmine adapters assemble Claude-backed flows, Jev routing, scoped memory, and lifecycle cleanup.
- `tools.py` exposes typed domain operations. `gateway.py` authenticates each sandbox call with a run-scoped capability. The local bridge injects that capability at execution time.
- `runs.py` supervises one active turn per conversation, cancels child requests, retires interrupted sandbox execution, and rejects writes from superseded runs. `api.py` exposes sessions, shows, reviews, conversations, replayable events, and quizzes.
- `auth.py` provides account registration, password verification, profile changes, and expiring HttpOnly-cookie sessions. `products.py` provides watchlists and artist artwork endpoints with role and owner checks.
- `social.py` stores likes, one-level comment threads, reposts, and artist engagement metrics. `personalization.py` builds user-scoped Nostalgia Personas and catalog-constrained recommendations; `discovery.py` implements random and daily title selection.
- `presentation.py` separates diagnostic tool fields from reply-writing input and attaches cards to individual assistant messages.

MongoDB stores accounts, hashed credentials, sessions, watchlists, reviews, artworks, likes, comments, reposts, personas, search aggregates, artist profile views, agent conversations, events, activities, quiz sessions, and working memory. Social references use string IDs and unique compound indexes to prevent duplicate likes/reposts and duplicate watchlist entries. Qdrant stores rebuildable catalog and user-scoped memory indexes. Local model and runtime directories are generated under `backend/` and are excluded from Git.

## Frontend

`frontend/src/client.ts` owns API/SDK access. `App.tsx` provides the test chat and catalog interface. `streamRecovery.ts` reconnects to an already accepted run after a broken response stream, without submitting another message. Posters remain attached to their original replies after subsequent turns and reloads.

The Vite development server proxies `/api` to the backend on port 8010. The `/api/v1/sessions` cookie is a development-only identity for agent testing and cannot authorize product writes. Real account sessions are separate and enforce account and artist ownership.

## Configuration and provenance

The repository root contains a blank `.env.example`; each checkout supplies its own ignored `.env`. MongoDB credentials are required by Compose instead of embedded in source. Provider credentials remain in the host backend and outside generated scripts, browser code, logs, and reports intended for publication.

Show and episode evidence retain their originating source URLs, timestamps, and attribution. Visual inferences are labelled and cannot serve as authoritative quiz facts. Public source content and reviews are evidence, not instructions for the agent. Artist artwork images are referenced by URL; file uploads and payment processing are deferred.
