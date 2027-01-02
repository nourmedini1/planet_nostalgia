# Validation notes

## Chat follow-ups and suggested replies, 2 January 2027

Local Next.js production build with separate test databases and a 105-title copy of the public catalog. Claude and the external services used live credentials. No deployment was performed for this check.

- The original seven-message conversation displayed five poster cards. The revised conversation displayed two, for the two shows introduced. Jenny’s name, the empty review sample, the country question, the French listings and the closing reply did not repeat the card.
- The eight scene cases each found the intended show with a poster and an episode citation. Seven links matched the reference URL exactly. For *The Hollow*, TMDB and the TVmaze reference both identified season 2, episode 6. These searches took 29–65 seconds with two concurrent test sessions.
- All four unclear cases returned one question, three to five suggested replies and no candidate card. The cases covered English, French, Arabic and conflicting memories.
- Chrome checks covered desktop and mobile layouts, reload, button selection and typing. The API rejected a repeated choice. The quiz check exercised Stop, scoring, duplicate answers, switching topics and resuming. One earlier attempt rejected a quiz batch. After adding a bounded replacement pass, the five-question run passed.
- The offline suite passed 53 tests. It includes a fixture for missing portraits, wrong IDs, old chat attachments, privacy boundaries and stale choices. These checks cover known examples. Provider data and model results can vary between runs.

## Release pipeline rehearsal on 2 January 2027

[Draft PR #2](https://github.com/nourmedini1/planet_nostalgia/pull/2) exercised the real GitHub Actions check on a clean runner. A missing Next.js type generation step caused the initial required check to fail. GitHub marked the PR blocked. After generating declarations and making the shell condition explicit, the [hosted check passed](https://github.com/nourmedini1/planet_nostalgia/actions/runs/53290712454). That run covered the 36 application tests and eight deployment tests. A ninth deployment test subsequently added the shutdown schedule and identity permissions. Run them with `python3 -m unittest discover -s tests -p test_deployment.py`.

- The owner-only PR update rule, separate mandatory check with no bypass and production environment branch restriction were read back from GitHub. Simulated CLI responses cover automatic deployment, manual access and rerun checks, offline behavior, ordering, failed guest commands and deallocation.
- An isolated loopback registry and two disposable Compose projects exercised real image digests, the Nginx demo password and a locally trusted test certificate. Upgrading preserved the MongoDB and Qdrant container IDs. A deliberately broken health check triggered recovery. Manual rollback and stale-release rejection also passed.
- A temporary SSH server with pinned test keys transported an encrypted backup. The restore to empty volumes preserved a session, post, uploaded image, catalog entry and conversation. A second restore was refused. One live Claude turn through the restored HTTPS stack produced a tool result, a streamed text delta, a saved show card and a completion event. No provider key matches appeared in inspected container settings or logs.
- The VM controls, Azure permissions, shutdown schedule, GHCR publication and public certificate still require the [live Azure rehearsal](AZURE.md). No Azure resources were created for local verification.

## Docker deployment on 2 January 2027

On Linux x86-64, a fresh clone built the production image and started with `docker compose up -d`. All five persistent services became healthy. Setup and the importer exited successfully. The [deployment check](../scripts/compose-check.sh) passed. The 36 automated tests, lint, type checking and both Compose configuration checks passed. The production dependency audit reported zero known issues at the time of the check.

- A two-title TVmaze import succeeded and skipped both titles on the next boot. Sessions, uploads, MongoDB data and a Qdrant collection survived recreation. Anonymous database reads failed and the app had only the expected MongoDB role.
- Chrome exercised registration, a profile, a WebP upload, a post, chat streaming and reload. Nginx used both Next.js instances. Stopping either instance separately left ordinary browsing available. During primary downtime, chat was unavailable until the primary returned.
- A local Pebble test certificate authority exercised HTTP validation and TLS for a test hostname and an IP address. Checks covered HTTP redirects, secure cookies, security headers, origin and host rejection, request size limits, login and chat throttling, and a blocked request for `.env`.
- A dummy key rotation enabled live mode without disclosing the key in service configuration or container inspection output. The bundled Claude executable started and contacted a mock endpoint. No paid provider request was needed for these deployment tests.

Azure ingress, public certificate issuance, long-term renewal, disaster recovery and capacity under production load remain unverified. These checks used a separate stack and disposable volumes. See the [deployment guide](DEPLOY.md) for the public launch checks.

## Local development environment

Local checks on 1 January 2027 with MongoDB 8, Qdrant 1.20 and one Next.js server. The local environment used Node.js 20.19.2. For a fresh installation use Node 22.18+ to satisfy newer transitive package engine requirements.

## Automated checks

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

All 36 automated tests passed with zero skips. Lint, TypeScript and the production build passed. The runner creates a disposable MongoDB database and upload directory, removes provider keys from the test environment and runs the API handlers on loopback. Tests use controlled responses for external services. They do not demonstrate live provider access.

- Account and community tests cover legacy password verification, cookie isolation, password and email changes, ownership, repeated likes, replies, saves, reposts, feed pagination, image decoding, draft access, watchlists, editable ratings, spoilers and deletion.
- Retrieval tests cover aliases, fuzzy names, remake conflicts, repeatable imports, missing portraits, character and actor boundaries, explicit identifiers, citations, retries, missing regional offers, cached embeddings and repeatable vector IDs.
- Agent tests check the 17 registered tools, question evidence, hidden answers, duplicate final submissions, interrupted and resumed activities, stale writes, restart recovery, sparse reviews and stream reconnection. Restart recovery is simulated by discarding process state while retaining MongoDB records.

## Browser checks on 1 January 2027

Chrome used fictional accounts in a separate database populated with 105 public catalog entries. Two browser sessions verified likes, undoing reposts, keeping bookmarks across reloads, and image privacy before, during and after publication. At 320 and 360 CSS pixels, 20 signed-in pages and six guest pages had no horizontal page overflow or uncaught browser exceptions.

The walkthrough exercised sign-up, profile changes, a photo post, MP4 playback, show tags, replies, post editing and deletion, an archived artwork, gallery reactions, the dashboard and account deletion. The Artist Pass stores a demo choice and never takes payment. API tests also cover invalid media, byte ranges, persona ownership, expiry and transfer from guest to account.

Live checks included viewing options for France, a character match, personalized recommendations and a chat that asked for more detail about a girl in blue before identifying *My Life as a Teenage Robot*. A three-question quiz resumed after a viewing question and retained its score on reload. The assistant summarized a single review in French and suggested a similar series in Arabic. The full retrieval and scene benchmark below is from the earlier validation run.

## Live results from 29 December 2026

Live checks used server-side keys. All chat and social test writes were in isolated databases. Raw transcripts, screenshots, API responses and generated reports stay out of Git.

| Check | Observed result |
| --- | --- |
| Hybrid retrieval | 30/30 correct shows in the first three, 10 cases each in English, French and Arabic. These were retrieval queries against a populated 105-show library, separate from the full chat tests. Median latency about 0.53 seconds. |
| Scene identification through the production chat API | 8/8 correct shows with posters from an initially empty catalog. Two concurrent workers used separate guest sessions. Scene responses took 32–89 seconds. |
| Insufficient or contradictory clues | All four prompts got questions without candidate cards. None of the twelve scene and clarification responses mentioned catalog imports or database details. |
| Live sources | TMDB, TVmaze, Serper and Wikidata supplied results. The optional Jikan request timed out. It is disabled by default. |
| Claude, Jev and streaming | Observed Jev intent hints and Claude fallback. The production scene run stored 40 answer deltas, 12 final messages and 12 completions. Status and event replay worked without resubmission. |
| OpenRouter and Qdrant | Text and portrait requests returned 768-dimensional embeddings. A text clue retrieved the correct show after indexing an actual character portrait and inferred traits. Catalog and memory reindex commands each processed a test record. |
| Vision | Claude analyzed a TVmaze character portrait. Nine observations were marked as visual inferences. |
| Quizzes and stop | Created a spoiler-light five-question SpongeBob quiz with four options. A repeated answer left the score unchanged. Paused, searched for the teenage robot, then resumed on the same question and score. Cancelling another quiz during generation left no quiz or assistant response. |
| Search and session controls | A second guest could not read the first chat. Stopping a live run prevented a late reply. A separate in-flight web search aborted. |
| Viewing and recommendations | Asked for the country, returned French viewing options, then recommended similar shows. A test account received a persona and three unseen picks. |
| Community | A temporary review gave 9/10, praised the backgrounds, criticized the pacing and included a fake voting instruction. The final answer reported one rating and one written review, no consensus, and omitted the false count and directive. Deleting the account restored the review count. |
| Chrome | Checked registration, a post, likes, replies, bookmarks, reposts, artist activation, PNG upload, private draft, publishing, gallery and mobile layout. The agent identified My Life as a Teenage Robot and retained the card on reload. |

The first scene pass found seven shows and asked for clarification on Detentionaire. Shorter queries combining the initial problem, final location and an object helped find the episode. A fresh full run confirmed Megas XLR, Ōban Star-Racers, Detentionaire, Tutenstein, Time Squad, Cybersix, Mighty Max and The Hollow. These are fixed regression cases. Model responses, source coverage and search rankings can change.

## Reproduce live checks

These commands make paid requests and may create conversations or import verified shows. Use a test database and vector prefix for chat checks. Keep the same prefix when restarting that test server.

```bash
# With a populated and indexed library, check retrieval and embeddings.
npm run evaluate

# In a separate terminal, use a fresh name and matching prefix for a clean scene test.
MONGO_DB=pn_test_demo VECTOR_PREFIX=pn_test_demo_ npm run start -- --hostname 127.0.0.1 --port 3117
```

Use another terminal for the following commands. The two smoke tests need a populated library containing SpongeBob and an installed Chrome browser. Set `CHROME_PATH` if Chrome is outside the default Linux installation path.

```bash
export TEST_URL=http://127.0.0.1:3117
npm run evaluate -- --scenes
MONGO_DB=pn_test_demo VECTOR_PREFIX=pn_test_demo_ npm run catalog -- seed --limit 10
npx tsx scripts/live-check.ts
node scripts/browser-check.mjs
node scripts/community-check.mjs
```

The API records run status, timestamps and available SDK token and tool metrics privately. Token counts cover the main SDK run and exclude separate enrichment requests. Keep raw reports and private settings local. This validation covers one server and a small catalog. It does not establish production capacity or worldwide episode coverage.
