# Validation notes

Local run on 29 December 2026 with MongoDB 8, Qdrant 1.20 and one Next.js server. The local environment used Node.js 20.19.2. For a fresh installation use Node 22.18+ to satisfy newer transitive package engine requirements.

## Automated checks

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

All 23 automated tests passed with zero skips. Lint, TypeScript and the production build passed. The runner creates a disposable MongoDB database and upload directory, removes provider keys from the test environment and runs the API handlers on loopback. Tests use controlled responses for external services. They do not demonstrate live provider access.

- Account and community tests cover legacy password verification, cookie isolation, password and email changes, ownership, repeated likes, replies, saves, reposts, feed pagination, image decoding, draft access, watchlists, editable ratings, spoilers and deletion.
- Retrieval tests cover aliases, fuzzy names, remake conflicts, repeatable imports, missing portraits, character and actor boundaries, explicit identifiers, citations, retries, missing regional offers, cached embeddings and repeatable vector IDs.
- Agent tests check the 17 registered tools, question evidence, hidden answers, duplicate final submissions, interrupted and resumed activities, stale writes, restart recovery, sparse reviews and stream reconnection. Restart recovery is simulated by discarding process state while retaining MongoDB records.

## Live results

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
```

The API records run status, timestamps and available SDK token and tool metrics privately. Token counts cover the main SDK run and exclude separate enrichment requests. Keep raw reports and private settings local. This validation covers one server and a small catalog. It does not establish production capacity or worldwide episode coverage.
