# backtrack

[![CI](https://github.com/JZou-Code/backtrack/actions/workflows/ci.yml/badge.svg)](https://github.com/JZou-Code/backtrack/actions/workflows/ci.yml)

A review of a Dota 2 match after it ends.

A visitor will enter a match id. The system will fetch the parsed match from the [OpenDota API](https://docs.opendota.com/), work out metrics, and write a review that cites the notes of the patch the game was played on. A daily job will find new patches and keep their notes.

## Status

In progress, local only. What exists:

- the config, read from environment variables
- a Postgres schema with migrations and a rollback
- a blob store on a local folder and an in-memory queue, both behind interfaces
- clients for the OpenDota API and the Valve patch notes feed
- two pure functions: patch notes to table rows, and the patch in force at a given time
- match processing: a command fetches a match from OpenDota, keeps the raw answer, writes the match and its players to Postgres, and when the match is not parsed yet asks OpenDota to parse it and checks back until it is
- patch sync: a command lists Valve's patches, stores the notes of each as a blob and as rows, takes a snapshot of OpenDota's hero, item and ability constants for the current patch, and sets the patch number on stored matches
- match metrics: plain facts from one stored match, such as last hits and gold at 10:00 against the lane opponent of the same net worth rank, major item times, death times, the net worth lead, teamfights, objectives, positions 1 to 5, and six scores per player against the best of the ten. They are computed from the stored match, stored in Postgres, and printed by a command. [docs/metrics.md](docs/metrics.md) defines each one
- past constants: hero, item and ability files of earlier patches, read from the history of the public dotaconstants repository, so a match uses the costs and names of its own patch where that patch has a build
- an HTTP API that takes a match id, processes the match in the background, and answers its state, the match and its metrics
- a web page for one match, read top to bottom: the result and both teams, the net worth lead over time with every fight, tower and Roshan kill, the scoreboard, each lane at 10:00, and one player in depth
- the patch notes in force for a match: the notes of its patch and every earlier patch of the same version, for its heroes and items, on the match page and in the player panel
- a patch browser: every patch since 7.08 by version, and each patch's notes for heroes, items, neutral items and creeps
- limits for an open page: a limit on new lookups per address, a daily cap on parse requests, and a floor on OpenDota's daily allowance; a failed lookup can be tried again under a fixed rule

Not built yet: a schedule that runs the patch sync each day; a counter store shared between processes; anything on AWS. The model path has run live on claude-sonnet-5-5 for three reviews and a handful of questions on two matches; the eval set is still four examples. The page has been checked in headless Chromium only. See [the roadmap](docs/roadmap.md).

CI (`.github/workflows/ci.yml`) runs the format check, lint, type check, the API and web unit tests, the database tests on Postgres 17 and the web build, on each push to main and each pull request. It has no secrets and calls neither the model nor OpenDota.

## Run what exists

You need the Node version in `.nvmrc` and Docker.

```
npm install
npm test
cp .env.example .env
docker compose up -d
npm run migrate -w apps/api
npm run patches:sync
npm run match -- 9124853730
npm run metrics -- 9124853730
```

Postgres listens on port 5440 with database, user and password all `dota`. `npm run migrate:rollback -w apps/api` undoes the last batch of migrations.

`npm run match -- <matchId>` processes one match and prints a summary. For a match OpenDota has not parsed, it asks for a parse and waits, checking after 10, 20, 40 and more seconds, for about 36 minutes at most. It exits with 1 when the job fails. Each run uses OpenDota calls: 1 for a parsed match, none for a match already done, and 14 to 18 in the runs so far for a match that needed a parse, of which the parse request is 10. Without a key OpenDota allows 3000 a day.

`npm run patches:sync` loads Valve's patch notes. The first run sends about 120 requests to Valve, one a second, and 5 calls to OpenDota for the constants; it takes about two minutes. Later runs send one request to Valve unless there is a new patch. `npm run patches:sync -- --reload-notes` records every patch's notes again from the stored blobs, without asking Valve for them, after a change to how notes are turned into rows. OpenDota's constants are only stored for the patch that is current when the sync runs.

`npm run constants:backfill -w apps/api -- --limit 7 --patch 7.23e` reads constants of earlier patches from the history of the odota/dotaconstants repository on GitHub: the most recent patches first, up to the limit, plus each patch named. A patch gets a snapshot only when the repository was rebuilt between its release and the next one; [docs/data-sources.md](docs/data-sources.md#past-constants-from-dotaconstants) says why. Every answer is kept as a blob, so a second run asks GitHub for nothing it has. GitHub allows 60 API requests an hour without a token; the first run lists the commits in two requests, and the files come from the raw host, which that limit does not cover.

`npm run metrics -- <matchId>` computes the metrics of a stored match again from its stored blob, stores them and prints them per team and per player. It makes no network calls. A match must be stored first with `npm run match`, which also computes its metrics when the job ends. Names and item costs come from the snapshot of the match's own patch, else the nearest later patch with one, else the newest.

## Start the API and the web page

After the steps above:

```
npm run dev
```

This starts the API on http://localhost:3010 and the web page on http://localhost:5180. The page sends `/api` requests on to the API. Open http://localhost:5180/?match=9124853730 to load a match directly. Set `PORT` in `.env` to move the API; the web page follows it. The web port is fixed and the dev server stops if 5180 is taken.

Explanations of each section sit behind a "?" beside its heading: point at it, tab to it or tap it to read, Escape to close. The first page explains what the review shows and offers three example matches. Once a match is entered, the input moves to the top bar and the page reads top to bottom:

- the result, duration, mode, patch and date, with both teams' heroes facing each other around the kill score
- the draft: in Captains Mode and Captains Draft a board of every ban and pick, one tile size for both, each numbered with its step: one row per team with the phases side by side where there is room, and a column per team with the phases one under another where there is not; in other modes the bans as one line of small thumbnails in the match header, folded past 16
- a note when the game was paused for a minute or more, or a player was away that long
- how the game went: the net worth lead (or experience) minute by minute as an area above and below zero, with teamfights, towers, Roshan kills, first blood, buybacks and pauses marked on the same time line, the review's turning points as numbered markers above the chart, and how far behind the winner was when it came back
- the review, marked as sample text from templates or as written by the model, which it names: "Which hero were you?" with the ten heroes; two to four turning points, each linked to its marker on the chart; for the chosen hero, three to five findings marked went well, cost you or mixed, one of them on the build against the patch notes; what the data cannot show; and a box of suggested questions with the lookups each answer used. Every claim carries evidence chips that jump to the chart, the scoreboard, the lane, the position row, the radar, the player panel or the patch note they cite, and a Back to the review button (or Escape) returns. The chosen hero is `&player=<slot>` in the address, the same as the player panel's
- the scoreboard: K/D/A, net worth as a bar against the richest player, last hits and denies, GPM and XPM, and the final items; the purchase time of a major item shows on hover
- the lanes at 10:00: in each lane the players paired by net worth rank, with who was ahead in gold, experience and last hits, the lane totals, and the players who roamed or were in the jungle
- by position at the end: Radiant position 1 to 5 beside Dire's, each stat as both players' values in columns with bars growing outward and the difference in a pill on the better side; positions 4 and 5 by lane, or by net worth when the lanes do not tell
- wards: every observer and sentry standing in a ten-minute phase, on OpenDota's map of the match's patch (7.40 to 7.42a so far)
- hero against hero: a radar of one Radiant and one Dire hero, picked from the lists, on six axes scored against the best of the ten players, with the values behind each score in a table
- one player in depth, chosen from the scoreboard or with `&player=<slot>` in the address: major items and deaths on the time line, gold or experience against the lane opponent, gold and experience at 10, 20 and 30 minutes, how the game compares with other games on the hero, buybacks and runes picked up, damage taken by source, and where the hero stood until 10:00 on the map

- the patch changes: the patches in force, from the base patch of the match's version to its own patch, and for each hero and item of the match how many notes each patch has, with the notes one click away
- a review of the match: written by a model through fifteen tools over the stored match when a key is in `.env`, otherwise sample text from fixed templates; both follow one contract and one citation check. [docs/review.md](docs/review.md) describes the tools, the harness, the limits and how to add a key

A link such as `/?match=<id>` only reads a match. A match nobody has looked up shows the form with its id filled in, and is fetched only when Look up is pressed. A failed lookup shows when it can be tried again, and a Try again button once it can.

`/patches` lists every patch by version, and `/patches/<patch_number>` shows one patch's notes. 7.23 and 7.28 have no notes here: Valve published them as separate pages, not in the data feed.

While OpenDota parses a replay, the page shows the header and scoreboard and checks again every 3 seconds. A match that was never parsed, or is not a standard 5v5, shows the header and scoreboard and says why the rest is absent.

![The report for match 8855104859 at 1440 pixels wide](docs/screenshots/report-8855104859-1440.png)

![The patch changes of 8855104859, with Wraith King and Bloodthorn open](docs/screenshots/report-8855104859-patches-open-1440.png)

![The sample review of 8855104859 for Wraith King, with a question answered](docs/screenshots/review-8855104859-question-1440.png)

![The review of 8855104859 for Wraith King written by claude-sonnet-5-5](docs/screenshots/review-8855104859-model-1440.png)

Hero and item images are Valve's, hot-linked from the Steam CDN at the paths OpenDota's constants give. This site is not affiliated with Valve.

`npm run screenshots -w apps/web`, with the dev servers running, opens the page in one headless Chromium and saves full-page screenshots of each state to `docs/screenshots`. Every review and question request is answered from the sample fixtures, never by the API, so a full run spends no model run; the shots marked live (the model's label, a chip jump, a free question, the running state) go to the API and run only when named. It needs the Chromium build Playwright 1.63.0 uses (1243) in `~/Library/Caches/ms-playwright`.

The API process also runs the worker that processes matches. A new match costs OpenDota calls as `npm run match` does; a match already done costs none. When the API starts it picks up the jobs that were still open when it stopped. It does not sync patches; run `npm run patches:sync` for that.

API routes:

- `POST /api/matches` with `{"matchId": 9124853730}`: submits a match. 201 when it is new, 200 when it was already submitted, 429 with `Retry-After` when this address has started too many new lookups. Answers the state, as below.
- `POST /api/matches/<matchId>/retry`: runs a failed match again when the rule allows it; 409 with the time when it is too early.
- `GET /api/matches/<matchId>/patch-notes`: the patch notes in force for a stored match, about its heroes and items.
- `GET /api/matches/<matchId>/review?player=<slot>`: the review of the match, or of one player in it; without `player`, turning points only. With a model, a review that is not cached answers `{"status": "running", "startedAt": ...}` while the run writes it; ask again (the page does every 3 seconds). It is checked against the contract in `packages/shared/src/review.ts` and every piece of evidence against the match's metrics and notes; what does not resolve is left out and listed in `check`. A match that is not a parsed standard 5v5 answers `{"status": "unavailable", "reason": ...}`.
- `POST /api/matches/<matchId>/review/questions` with `{"playerSlot": 2, "questionId": "lane", "text": "How did my lane go?"}`: an answer with the lookups it used. Without a key only the suggested questions have answers; with one, any question does. Model runs answer `{"status": "limited", ...}` past the limits and `{"status": "failed", ...}` when a run fails.

`npm run eval -w apps/api` runs the example question set in `apps/api/evals/questions.json` with a stand-in model; `-- --real` uses the configured model and costs money.
- `GET /api/patches` and `GET /api/patches/<patch_number>`: the patch list, and one patch with its notes.
- `GET /api/matches/<matchId>`: the job, the match and its metrics. 404 when the match was never submitted.
- `GET /api/health`: whether the worker runs and how many messages wait.

Errors answer `{"error": "..."}`. The limits are in `.env.example`: `NEW_JOBS_PER_CLIENT` new lookups per address per `NEW_JOBS_WINDOW_SECONDS`, `PARSES_PER_DAY` parse requests a day, and `OPENDOTA_DAILY_FLOOR`, below which no parse is requested. [docs/decisions.md](docs/decisions.md) says why these numbers. `npm run start -w apps/api` runs the API alone without watching for changes. Ctrl-C on `npm run dev` stops both; the API closes its server and database pool first.

## Tests that need Postgres

`npm run test:db` runs the tests that need Postgres. They use their own database, `dota_test`, and create it if it is missing.

## Docs

- [Decisions](docs/decisions.md)
- [Metrics](docs/metrics.md)
- [Data sources](docs/data-sources.md)
- [Roadmap](docs/roadmap.md)

## Data

Match data comes from OpenDota. Patch notes come from Valve's Dota 2 datafeed. The files in `apps/api/fixtures` are cut from their answers, with account ids replaced and player names removed. Their terms of use have not been checked yet.
