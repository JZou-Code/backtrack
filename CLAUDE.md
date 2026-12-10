# backtrack

A Dota 2 post-match review site. A visitor enters a match id. The system fetches the parsed match from the OpenDota API, works out metrics, and writes a review that cites the patch notes of the patch the game was played on. A daily job finds new patches and stores their notes and a snapshot of the hero, item and ability constants. It runs locally first and moves to AWS Lambda, SQS, S3 and a hosted Postgres later. There is no login and no account tracking.

This is Ji Zou's personal project. It belongs to no employer. Do not copy code, config, docs or conventions from a work repository into it, and do not use work accounts, tokens or package registries here.

## Commands

Node version is in `.nvmrc`. Run everything from the repo root.

| Task | Command |
|------|---------|
| Install | `npm install` |
| Start the API (3010) and the web page (5180) | `npm run dev` |
| Start the API alone, no watch | `npm run start -w apps/api` |
| Screenshots of the page in headless Chromium (dev servers running); reviews come from fixtures, live model shots only by name | `npm run screenshots -w apps/web` |
| Check that no page state scrolls sideways from 320 to 1600 pixels (dev servers running, one headless Chromium, about 5 minutes) | `npm run check:overflow -w apps/web` |
| Build the web page | `npm run build -w apps/web` |
| All tests | `npm test` |
| Tests for one workspace | `npm test -w apps/api` or `npm test -w apps/web` |
| Type check | `npm run typecheck` |
| Lint and format check | `npm run lint` |
| Format | `npm run format` |
| Start Postgres | `docker compose up -d` |
| Run migrations | `npm run migrate -w apps/api` |
| Roll back the last batch | `npm run migrate:rollback -w apps/api` |
| Process one match (calls OpenDota) | `npm run match -- <matchId>` |
| Load patches, notes and constants (calls Valve and OpenDota) | `npm run patches:sync` |
| Constants of earlier patches from dotaconstants (calls GitHub; answers kept as blobs) | `npm run constants:backfill -w apps/api -- --limit N [--patch 7.41d]` |
| Record the notes again from the stored blobs | `npm run patches:sync -- --reload-notes` |
| Compute and print a stored match's metrics (no network) | `npm run metrics -- <matchId>` |
| Tests that need Postgres | `npm run test:db` |
| Eval question set (stand-in model; `-- --real` uses the configured model and costs money) | `npm run eval -w apps/api` |

The review model key is `BACKTRACK_ANTHROPIC_API_KEY` in this repo's `.env`, read from the file only (`apps/api/src/config/env-file.ts`); never read or use a key from the shell. Without it the sample generator serves the review.

Postgres from `docker-compose.yml` listens on host port 5440. The API listens on 3010 and the web dev server on 5180 with `strictPort`. Never bind 3000 or 5173 and never stop the processes on them: they belong to another project. The migrate, match, patches:sync, metrics, dev and start scripts read `.env` in the repo root. See `.env.example`. `npm run test:db` uses its own database, `dota_test`, created and migrated at the start; it refuses a database whose name does not end in `_test`.

## Layout

```
packages/shared   types the API and the web page share: requests, answers, metrics; the review contract as zod schemas
apps/api
  src/main.ts      the local API process: server, worker loop, shutdown
  src/config       environment variables, read and checked once
  src/db           knex factory, migrations, migrate and rollback script
  src/storage      BlobStore interface and a local folder store
  src/queue        Queue interface and an in-memory queue
  src/http-client  JSON over fetch with a timeout, typed errors
  src/opendota     OpenDota client, match schema, rate limit headers, call log
  src/valve        Valve datafeed client, patch notes to rows, patch at a time, call log
  src/matches      match rows, job state machine, repositories, the processMatch handler
  src/patches      repositories for patches with their notes, and for constants snapshots
  src/patch-sync   the sync_patches, fetch_patch_notes and capture_constants handlers
  src/metrics      pure: one stored match and the constants in, MatchMetrics out
  src/match-metrics stores metrics, computes them from the match blob, the compute_metrics handler
  src/patch-changes  the patches in force for a match and their notes; the patch list and pages
  src/constants-history  past constants from the odota/dotaconstants git history; the snapshot a match uses
  src/review       the review: citation check (pure), the sample generator, the service behind the routes
  src/review/tools    the fifteen model tools over the stored match, and the facts the check reads
  src/review/harness  the model client (scripted and Anthropic), the loop, context, draft prompts
  src/review/runs     model_runs and model_answers repositories
  src/review/eval     eval set format, scoring and the echo stand-in
  evals            eval question sets (examples only)
  src/cost-controls  CounterStore, the per-client new-job limit and the parse gate
  src/app          the message types and one handler for each, shared by the commands and the server
  src/match-api    submit a match, read its state; the views the API answers
  src/http         the Express app: routes, validation, error answers; clientIdOf
  src/server       the local runtime: worker loop in the API process, resume of open jobs
  src/worker       runWorker: local loop that hands queue messages to handlers
  src/commands     npm run match, patches:sync, metrics, constants:backfill and eval
  src/test-db      creates and empties the dota_test database for npm run test:db
  src/test-support fixture helpers shared by tests
  fixtures         small samples cut from real API answers
apps/web
  dev-server.ts    the /api proxy target
  scripts          screenshots.ts: the browser check, into docs/screenshots
  src/api          fetch client for the API, fetch context for tests
  src/components   Help: the question mark beside a heading and its note
  src/features/match            the page: form, polling, states, the report
  src/features/match/sections   header, draft, lead chart, scoreboard, lanes, positions, wards, player panel, states
  src/features/match/charts     pure layout maths (scales, ticks, marker lanes, the draft board) and SVG parts
  src/features/match/model      pure: events, the comeback line, lane pairs, default player
  src/features/match/review     the review section, evidence targets and the chip jump
  src/features/match/fixtures   real API answers for component tests
  src/features/patches  the patch list and patch pages, note grouping, NoteList
  src/Layout.tsx   the top bar, navigation and footer of every page
docs               decisions, metrics, data sources, roadmap, screenshots
```

## Rules

- TypeScript everywhere, `strict` on. No `any`.
- A module exposes its public surface through its `index.ts`. Other modules import from there and nowhere deeper.
- No module-level state. Nothing reads config at import time. Build things from a config object passed in. The code moves to Lambda later and must not need a rewrite.
- I/O sits behind interfaces: `BlobStore`, `Queue`, and clients that take an injected `fetch`. Pure logic takes `now` as an argument.
- Outside data (API answers, env vars) is parsed with zod where it enters. Code past that point trusts the types.
- Every module has unit tests next to the source, named `*.test.ts`. A feature is not done without them. Unit tests never touch the network or a real database.
- Tests that need Postgres are named `*.db-test.ts` and run only with `npm run test:db`. A repository has one shared set of tests (`repository-contract.ts`) that runs on the in-memory version in `npm test` and on the knex version in `npm run test:db`.
- A queue handler never sleeps. It sends a delayed message instead. It must be safe to run twice on the same message.
- Migrations are listed by name in `src/db/migration-source.ts` and imported statically, never read from a folder. Each has a working `down`. A migration inlines its values and imports no app code. Never rename one that has run.
- A new message type goes in `src/app/messages.ts` and gets its handler in `src/app/handlers.ts`.
- Anything that can cost OpenDota calls goes through the limits: a new job through `newJobs`, a parse request through `parseGate`. A link or a GET never creates a job. The client is taken from the request only in `clientIdOf`.
- `npm run dev` runs the API under `node --watch --import tsx`, not `tsx watch`: `tsx watch` kills the API on the second Ctrl-C signal before it has stopped. The API keeps its SIGINT and SIGTERM listeners (`process.on`, not `once`).
- An API route handler only checks input and calls a plain function in `src/match-api`. Answer shapes live in `packages/shared`; an error answer is `{ error }`.
- The web page takes `fetch` from `FetchProvider`, so component tests pass a fake API. It asks again for a job or a review through the `Schedule` from `ScheduleProvider`; tests pass `fakeClock()` and run it themselves, so no test waits on real time. Component tests use Testing Library in jsdom.
- A headless browser runs only through `npm run screenshots -w apps/web` or `npm run check:overflow -w apps/web`, and only when the task asks for a browser check. Check `uptime` first and wait if the 1-minute load is above 8. One browser at a time, closed in `finally`. Afterwards confirm no `chrome-headless-shell` process is left; end a stray one by its exact PID. Never `pkill` or `killall` by name: Ji's own Chrome is open.
- Text never wears a team colour, and a side is never shown by colour alone: Radiant is left or above, Dire right or below, with a label. Layout maths for charts goes in `charts/` as plain functions with tests.
- `src/metrics` is pure: no I/O, no clock. A metric is facts only, never a score or a judgement, and every block holds its values or the reason it does not apply. A change to any metric changes `docs/metrics.md` and raises `METRICS_VERSION`.
- Valve gets about one request a second: notes requests are spaced by message delay, never sent in a burst. A change to how notes become rows is applied with `--reload-notes`, which reads the stored blobs, not Valve.
- OpenDota allows 60 calls a minute and 3000 a day without a key. A parse request costs 10. `npm run match` sends one for any match that is not parsed. Do not run it on many matches, or from a test, without asking Ji.
- No comments on code that reads plainly. Write a comment only for a constraint the code cannot show, such as a quirk of an API. One line.
- One commit holds one small feature or one fix, with its tests. Subject in the imperative, lower case, under 70 characters. Add a body only when the reason is not obvious from the diff.
- Tick the item in `docs/roadmap.md` in the commit that finishes it.
- Never commit `.env` or an OpenDota key.

## Writing

This applies to the README, docs, commit messages and UI text.

- Short plain sentences. Each one states a fact.
- No sales words: robust, seamless, powerful, leverage, comprehensive, cutting-edge.
- No emoji. No bold for emphasis in running text.
- Say what is not built or not checked. Do not describe plans as if they exist.

## Docs

- [Decisions](docs/decisions.md): choices made and why
- [Metrics](docs/metrics.md): the exact definition, source fields, units and limits of each metric
- [Data sources](docs/data-sources.md): OpenDota and Valve, what was observed and what is still unverified
- [Roadmap](docs/roadmap.md): what is done and what comes next
