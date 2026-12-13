# Validation record

## Repository split — 13 December 2026

- Installed the backend from its unchanged `uv.lock` in `backend/` and ran the complete fixture regression suite against the local MongoDB/Qdrant services: **57 passed** in 43.46 seconds.
- Installed the frontend with `npm ci`; stream-recovery tests and the TypeScript/Vite production build passed. The existing bundle-size advisory remains. The dependency audit reported five low-severity advisories; dependency versions were not changed during publication.
- Critical Python lint checks, compilation, and Compose configuration validation passed.
- Checked all publishable files against the configured local API keys/database credential and common credential patterns. No matches were found. `.env`, model caches, virtual environments, generated assets, runtime state, and raw reports are ignored.
- Changed the backend to load the repository-root `.env` and removed the embedded development database password. Compose requires user-supplied database credentials. Adjusted the frontend integration probe to write into ignored `backend/reports/`.

No paid live-agent benchmark was rerun solely for the repository split. The historical results below remain dated and are not represented as current live-provider validation.

## Historical live checks — 8 November 2026

These observations come from development before the repository was published. They are kept separate from fixture tests and from the checks run for the repository split. Raw provider responses, conversation records, run identifiers, images, and local logs are not included in this public repository.

- Claude, TMDB, Serper, and OpenRouter were exercised through the real application.
- The multilingual seed-catalog development benchmark returned the expected series in the top three for 30/30 queries covering ten series. This is not a worldwide accuracy estimate.
- Five text-to-character-image probes placed the expected portrait first using OpenRouter's shared embedding space.
- Actual Jazzmine sandbox execution, quizzes, interruption, stream recovery, and restart behavior were exercised. Credential-dependent checks were not represented as fixture success.

## Hard scene evaluation

Eight specific-scene cases and four ambiguity cases were evaluated in English, French, and Arabic. All eight target shows were absent before their initial trial. Cases were then used to diagnose and improve the implementation, so this is a development set, not a held-out benchmark or a single final-revision sweep.

The first trial found 5/8 shows. The latest recorded observations found **6/8 (75%)**, including warm retests. This is below the original 80% target on this harder set.

| Show | Latest recorded outcome |
|---|---|
| Megas XLR | Game-cartridge/prison scene matched with an episode source and poster |
| Ōban Star-Racers | Sabotaged-racer scene matched in French |
| Time Squad | Reversed Robin Hood scene matched |
| Cybersix | Blue-bird attack scene matched in French |
| Tutenstein | Delayed-sunrise scene matched in an Arabic warm retest |
| The Hollow | Ghost-train/jazz-club scene matched in Arabic while still absent |
| Mighty Max | Initially matched, but later searches missed it; unresolved repeatability issue |
| Detentionaire | Remained unresolved, including extra prank and human-student clues |

The two remaining misses asked focused questions without presenting a title in the latest acceptance pair. The three generic ambiguity cases produced no proposed titles. The deliberately mixed robot-girl/dragon memory distinguished the supported premise from the unverified scene and asked for clarification. This is observed behavior, not a guarantee about all future outputs.

Poster cards survived follow-up messages, browser reloads, and a backend restart. Seven tested poster URLs served image content successfully. The selected scene runs took about 42–66 seconds, with a median around 50 seconds; generic clarification took about 13–14 seconds.

## Reproducibility

The source includes automated regression tests and opt-in live scripts. Use [EVALUATION.md](EVALUATION.md) for the protocol and the root README for setup. Live checks incur provider requests and generate ignored reports under `backend/reports/`.

The repository publication preserves existing implementation in focused feature commits. It does not backdate commits or imply that each feature was implemented on a different day.
