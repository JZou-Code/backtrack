# Roadmap

One line is one commit. Tick the line in the commit that finishes it. Work top to bottom: later items depend on earlier ones.

## 1. Foundations

- [x] Root `package.json` with npm workspaces, shared `tsconfig.base.json`, ESLint, Prettier, scripts for `test`, `typecheck`, `lint`
- [x] `apps/api` workspace with Vitest
- [x] `docker-compose.yml`: Postgres 17 on host port 5440
- [x] `config`: read and check `DATABASE_URL`, `BLOB_DIR`, `OPENDOTA_BASE_URL`, `VALVE_DATAFEED_BASE_URL`, `OPENDOTA_API_KEY`; `.env.example`
- [x] `db`: knex factory, a migration source that imports each migration by name, `migrate` and `migrate:rollback` scripts
- [x] `db`: migrations for `matches`, `match_players`, `match_jobs`, `patches`, `patch_notes`, `constants_snapshots`
- [x] `storage`: `BlobStore` interface and a store on a local folder
- [x] `queue`: `Queue` interface and an in-memory queue with delays, a visibility timeout and an injected clock
- [x] `http-client`: JSON over an injected `fetch`, with a timeout and errors typed as retryable, not found or failed
- [x] `opendota`: `getMatch`, `requestParse`, `getParseJob`, `getConstants`, with the rate limit headers
- [x] `valve`: `listPatches`, `getPatchNotes`
- [x] `valve`: `flattenPatchNotes` and `patchAt`
- [x] Fixtures cut from real answers: a parsed match, an unparsed match, 7.42 patch notes, the patch list

## 2. Match processing

- [x] `db`: `match_jobs.next_check_at` and `parse_finished_at`
- [x] `matches`: repository interfaces for `matches`, `match_players`, `match_jobs`, with knex and in-memory versions and one shared set of tests
- [x] `matches`: the job state machine, and updates that apply only if the job is still as it was read
- [x] `patches`: read the release times from the `patches` table
- [x] `matches`: `processMatch` fetches a match, stores the raw answer as a blob, writes the rows
- [x] `matches`: ask OpenDota to parse an unparsed match and check again later with delayed queue messages
- [x] `matches`: set `patch_number` from the known patches when a match is saved
- [x] `storage`: in-memory blob store for tests
- [x] `opendota`: a client wrapper that logs each call and the rate limit it reported
- [x] `worker`: `runWorker` handles queue messages by type until the queue is empty, with an injected clock and sleep
- [x] Command: `npm run match -- <matchId>`
- [x] Integration tests for the knex repositories: `npm run test:db` on its own `dota_test` database

## 3. Patch sync

- [x] `matches`: while a parse is pending, check the parse job without fetching the match
- [x] `db`: `patches.notes_status`, with a CHECK that ties it to `notes_fetched_at`
- [x] `db`: `patch_notes.section` and `patch_notes.facet` for hero subsections
- [x] `patches`: repositories for `patches` with their `patch_notes`, and for `constants_snapshots`, with knex and in-memory versions and one shared set of tests; the release lookup is part of the patch repository
- [x] `valve`: `getPatchNotesRaw` and `parsePatchNotes`, so a document is stored before it is checked
- [x] `valve`: read hero subsections (facets and innate abilities, from 7.36)
- [x] `valve`: a client wrapper that logs each call
- [x] `patch-sync`: `sync_patches` inserts new patches and queues notes requests one second apart, newest first, with a follow-up run when more wait than fit under 900 seconds
- [x] `patch-sync`: `fetch_patch_notes` stores the blob and replaces the rows; a patch with no notes is recorded as `not_found`
- [x] `patch-sync`: `capture_constants` stores the four constants for the current patch only
- [x] `patch-sync`: set `patch_number` on matches saved before their patch was known
- [x] `app`: one handler for each message type, shared by the commands
- [x] Command: `npm run patches:sync`, with `--reload-notes` to record the notes again from the stored blobs
- [ ] Run `npm run patches:sync` once a day

## 4. Metrics

- [x] `opendota`: read the extra match fields metrics need, with odd blocks read as missing
- [x] `metrics`: names and costs from the stored constants snapshot
- [x] `metrics`: basic block, laning at 5:00 and 10:00 with lane comparisons, gold and xp at 10/20/30, benchmarks, major item timings, deaths
- [x] `metrics`: net worth and xp lead, teamfights, objectives
- [x] `metrics`: which blocks apply: unparsed, not 10 players, not a standard mode
- [x] `db`: `match_metrics`
- [x] `match-metrics`: repository with knex and in-memory versions and one shared set of tests
- [x] `match-metrics`: compute from the stored blob and store; compute again when the stored version is older
- [x] `processMatch` sends `compute_metrics` when a job ends `done` or `done_unparsed`
- [x] Command: `npm run metrics -- <matchId>`
- [x] `metrics`: pair lane players by final net worth rank (metrics version 2)
- [x] Ji's verdicts on the first metrics (2026-12-08): lanes kept; death count differences explained; pure components out of the major items; the winner's deficit as a share of both teams' total from 10:00; the benchmark source labelled
- [x] `metrics`: positions 1 to 5 per team, and the radar scores against the best of the ten (metrics version 4)
- [x] `constants-history`: past constants from the dotaconstants repository, one snapshot per patch that has a build of its own, with the commit; metrics use the match's own snapshot or the nearest later one
- [x] `npm run constants:backfill`, with every GitHub answer kept as a blob
- [x] `ability_ids` as a fifth constants resource; ability notes named
- [ ] Backfill the other patches that have a build of their own (63 left; raw files only, no API requests)
- [x] Metrics version 5: the draft, pauses, buybacks, runes, disconnects, damage taken, wards and lane positions on OpenDota's map, and positions 4 and 5 by lane (docs/metrics.md)
- [ ] Check a map image against a stored match of 7.32 to 7.39 and of 7.23, then open those patch ranges for the ward map and heatmap
- [ ] Ji revises the list of metrics

## 5. Review

- [x] Look up the patch notes for the heroes and items in a match: `patch-changes`, the patches in force back to the base patch of the version
- [x] The review contract in `packages/shared/src/review.ts`: turning points, findings, unknowns, suggested questions, answers with lookups, and evidence as references, checked by zod
- [x] The citation check (`apps/api/src/review/check.ts`): every evidence reference resolves against the match's metrics and the notes in force, or the claim holding it is left out and listed
- [x] The sample generator (`sample-v1`): the review from templates, with real numbers and real evidence; `GET /api/matches/:id/review` and `POST /api/matches/:id/review/questions`
- [x] The review on the match page: hero picker, turning points linked to chart markers, findings with evidence chips that jump to their targets, unknowns, a question box with the lookups shown
- [x] Tools over the stored match (fifteen since part 12), the model harness, the Anthropic client, run records, caching and model run limits; free questions with a model (docs/review.md)
- [x] An eval file format and runner, with four example entries
- [x] Add a key and run the model live; measure cost and turns against the estimate (docs/review.md: Sonnet reviews about US$0.045, questions US$0.02 to 0.06)
- [ ] Run a real eval set against the model once Ji has written it
- [ ] Choose the model from the eval results (claude-sonnet-5-5 is the default; claude-opus-5-5 and claude-haiku-5-5 are the candidates to compare)
- [x] A review is a started run the page polls, one run per cache key (in memory; questions still wait)
- [ ] Review runs in the database instead of memory, for more than one process
- [ ] Model run counts in a store shared by every process
- [ ] Ji writes the review prompt and the evaluation set

## 6. Interfaces

- [x] `packages/shared`: the request, answer and metric types the API and the web page share
- [x] `matches`: create a job only when the match has none, and list the open jobs
- [x] `worker`: keep waiting for messages until stopped
- [x] `match-api`: submit a match, and read its job, its match with names from the constants, and its metrics
- [x] HTTP API: `POST /api/matches`, `GET /api/matches/:matchId`, `GET /api/health`
- [x] `server`: the API process runs the worker loop and queues the open jobs again on start
- [x] Web page: a match id form, the job state in plain words, the scoreboard and the metrics, checked every 3 seconds until the job ends
- [x] `npm run dev` starts the API on port 3010 and the web page on port 5180
- [x] Ji checks the web page in a browser
- [x] `metrics`: the whole lead series and each player's gold and xp series, first blood's players, each lost tower's tier and lane (metrics version 3)
- [x] Match view: the kill score, and hero and item image URLs on Valve's CDN from the constants
- [x] Web page redesign: match header with both teams, lead chart with events and key moments, scoreboard with item icons, lanes at 10:00, one player in depth, a landing page and a state for every outcome
- [x] Browser check: `npm run screenshots -w apps/web` takes full-page screenshots in one headless Chromium and measures overflow, broken images, console messages, tab order and tooltip bounds
- [x] Ji checks the redesigned page in a browser
- [x] Patch changes on the match page: every hero and item of the match with its notes per patch, and the selected player's hero and items in the player panel
- [x] API: `GET /api/matches/:matchId/patch-notes`, `GET /api/patches`, `GET /api/patches/:patchNumber`
- [x] Patch browser: `/patches` by version and `/patches/<patch_number>` with general, hero, item, neutral item and neutral creep notes; the match header links its patch
- [x] Retry a failed match: the rule in `matches/retry.ts`, `POST /api/matches/:matchId/retry`, and the button on the page
- [x] Ctrl-C on `npm run dev` stops the API cleanly: `node --watch` instead of `tsx watch`, and signal listeners that stay
- [ ] Ji confirms the Ctrl-C fix on the next `npm run dev`; it was checked on a copy of the same process chain, not on the running API
- [x] A link to a match only reads it; only the Look up button fetches a match nobody has looked up
- [x] Section notes behind a question mark, opened on hover, focus or tap and closed with Escape
- [x] Position rows as duels: both values in columns beside the label, bars growing outward, the difference in a pill on the better side
- [x] The Key moments panel removed; the comeback stays as a line under the chart
- [x] The draft strip, the pause and disconnect notes, buyback and pause markers, the ward map, and the player panel's buybacks, runes, damage taken and lane heatmap
- [x] A full screenshot run answers reviews and questions from fixtures; live model shots run only when named
- [x] Item purchase times in the chart tooltip, reachable with Tab
- [x] The five rough spots of the first redesign: scoreboard gap, player panel space, Middle lane line, event strip at 390, item hover text
- [x] One live parse through the API and page, after the call order changed (2026-12-08)
- [x] Position comparison section: Radiant position N beside Dire position N, net worth, experience and K/D/A
- [x] Hero against hero: a radar of two picked heroes on six axes with the raw values in a table
- [ ] The page in browsers other than Chromium; only headless Chromium was checked
- [ ] Command line tool beyond `npm run match`

## 7. AWS

- [ ] S3 blob store and SQS queue behind the same interfaces
- [ ] Lambda handlers
- [ ] Hosted Postgres
- [x] Cost controls: a per-client limit on new jobs, a daily parse cap and an OpenDota allowance floor, read from config, counted in an in-memory counter store
- [ ] A counter store shared by every process (a table or DynamoDB), so the limits hold across Lambdas

## Open

- [ ] Parse waits: the live parse on 2026-12-08 took between 21 and 36 minutes and finished at the last of the 8 checks; look at `PARSE_MAX_ATTEMPTS` and the 900-second cap before the page is public
- [ ] Hero id 1961 in Valve's patch notes since 7.40 is Lone Druid's Spirit Bear, going by the notes; no constants file names it
- [ ] 7.41a to 7.41e have no build of their own in dotaconstants, so their matches use the 7.41f values; costs changed in those patches (Heart of Tarrasque in 7.41c) are off by one patch's change
- [ ] Which of Wraith King's kill entries were Reincarnations: not in OpenDota's data; a replay's combat log would say
- [ ] The 7.41 patch page answers 552 KB; compress API answers or page the notes

- [ ] Schema for hero and item values by patch. Ji designs this.
