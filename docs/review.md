# The review: tools, harness and limits

How the review and the answers to questions are written: by fixed templates without a key, by a model with one. Both go through the same contract (`packages/shared/src/review.ts`) and the same citation check (`apps/api/src/review/check.ts`).

## How to add a key and run it

1. Put a key in this repository's `.env` file: `BACKTRACK_ANTHROPIC_API_KEY=...`. The API reads it from that file directly (`apps/api/src/config/env-file.ts`), never from the shell environment, so a key exported for other work, under `ANTHROPIC_API_KEY` or any other name, is never used.
2. Optionally set `REVIEW_MODEL` and `REVIEW_MODEL_EFFORT`, and the limits below. `.env.example` lists them with their defaults.
3. Restart the API. It logs `review: model <model id>` instead of `review: sample text from templates`.
4. The page then says the text is written by the model and names it; free questions work; "Looked up" lists the tool calls the run made.

Without a key nothing changes: the sample generator writes the review and answers the four suggested questions, labelled as sample text.

`npm run eval -w apps/api` runs the example question set with a stand-in that calls the expected tools and quotes what they return. `npm run eval -w apps/api -- --real` runs it against the configured model; that costs money, US$0.02 to US$0.06 a question on claude-sonnet-5-5 as measured (below).

## The tools

Fifteen tools in `apps/api/src/review/tools/catalog.ts`. Each is a pure function over what the tools may read (`ToolData`): the stored OpenDota blob, read through a loose schema that never takes player names, account ids or the chat; the metrics; the patch notes in force; and the constants snapshot the match uses, with its raw hero, item and ability files. Each has a zod input schema, a description written for the model, and a compact result. Rows are capped and the result says what was cut; a result past 8,000 characters is cut as a guard.

Players are named by slot or by hero name: case, spaces and punctuation do not matter, and a unique start ("outworld"), the unit name ("skeleton_king") or the initials ("WK") match. Otherwise the error lists the players with their slots.

| Tool | What it answers | Evidence it returns |
|------|-----------------|---------------------|
| `player_timeline` | Gold earned, xp, last hits and denies by minute over a range, beside the lane opponent (or the same position); at most 31 rows, the step widens and says so | `player_series` |
| `item_purchases` | Purchases with time and cost from the match's snapshot, major items marked | `item_purchase` for major items |
| `deaths` | Death times, the hero killer, the teamfight each falls in, killers that are not heroes, and the kill log caveat | `death` |
| `teamfights` | Fights in a range; with `index`, one fight with each player's damage, healing, deaths, gold and xp change, buybacks, abilities and items used | `teamfight` |
| `objectives` | First blood, towers, barracks, Roshan, Aegis pickups and Tormentor kills in a range | `objective` |
| `lane_result` | A player, or every player of a lane, at 5:00 and 10:00 against the paired enemy, with lane totals | `lane_result` |
| `abilities_and_damage` | Skill order named from the snapshot's ability_ids, ability and item use counts, damage by source, damage to each enemy hero | `damage` |
| `vision` | A player's wards with placing time, how long each lasted and how it ended, or per player counts for a side | `ward` |
| `patch_notes` | Notes in force about a hero, an item or an ability | `patch_note` |
| `game_values` | A hero's, item's or ability's values from the snapshot, naming the snapshot's patch | `game_value` |
| `compare_players` | Two players over chosen stats (19 to choose from) | `radar_axis`, `position_row` where they apply |
| `income_sources` | Gold and xp by OpenDota's reason codes, named as OpenDota names them | `income` |
| `player_events` | A player's buybacks, the runes they picked up (named; bottled runes are not in the log) and their disconnects | `buyback`, `rune` |
| `damage_taken` | The damage a player took, after reductions, by kind of source, by enemy hero, and by the ability or item that dealt it | `damage_taken` |
| `actions_and_targets` | Actions per minute (OpenDota counts the time before the horn too), the common order types named, and the heroes each ability was used on (only uses the game logged with a hero target) | `actions` |

What the blobs hold for vision, checked on 2026-12-08 in the stored parsed matches: `obs_log` and `sen_log` (placing time, key, handle, position), `obs_left_log` and `sen_left_log` (the time it ended and `attackername`), and the counts `obs_placed`, `sen_placed`, `observer_kills`, `sentry_kills`. A ward whose end names its own placer ran out; OpenDota logs a ward running out that way. The tool offers only these.

The reason codes come from OpenDota's own web code (see data-sources.md). Codes OpenDota does not name, such as gold reason 6, 16 and 21 and xp reason 4 in 8855104859, are shown as their number.

## Evidence the page cannot show

Seven kinds are cite-only: `ward`, `income`, `damage`, `game_value`, `rune`, `damage_taken` and `actions`, and the `objective` kinds `barracks`, `aegis` and `tormentor`. `draft` jumps to the pick or ban in the draft, `buyback` and `pause` to their markers on the event strip; the check resolves those three, `rune` and `damage_taken` against the metrics, and `actions` against the replay. The page has nothing that shows them, so their chip names the fact with a dashed outline and does not jump. `player_series` jumps to the player's gold and experience curve in the player panel when it shows that player, else to the scoreboard row. The citation check resolves the cite-only kinds against facts read from the same match data (`tools/facts.ts`).

## The harness

`apps/api/src/review/harness/`. No agent framework.

- `ModelClient` has one method, `turn(request)`: the system prompt, the conversation, the tools, the JSON schema of the final answer, and whether tools may be called. It answers with tool calls, a final answer as JSON text, or a stop (a refusal, the output limit), each with token usage. `ScriptedModel` plays fixed turns for the tests; `AnthropicModelClient` calls the Messages API through the official SDK.
- The Anthropic client sends the final answer's schema as structured output (`output_config.format`), sets the effort in the same place, and asks for automatic prompt caching (top-level `cache_control`), so each later turn reads the system prompt, tools, match context and earlier turns from the cache. It sends assistant turns back as the API returned them, thinking blocks included. It passes the key, the base URL and no other credential explicitly, so it reads nothing from the environment.
- A refused request is logged as one line through the API's log: status, error type, request id and the API's message, with anything in quotes and any long unbroken token removed and the key cut out, at most 300 characters (`apiErrorLine`). The API quotes request content when it cites it, so the quoted parts go; the line can hold neither the key nor the player's text.

### Citation ids

The model never sees or writes a reference object. The match context and every tool result show each reference as a run-scoped id beside its chip label, such as `"e7: Death 4:28"`, in a `cite` list (`citations.ts`). The same reference keeps its id when a later tool returns it again. The model cites ids only: its output schemas (`modelReviewOutputSchema` and `modelAnswerOutputSchema`, beside the contract in `packages/shared/src/review.ts`) have `evidence: string[]`, every field required and no unions. The harness maps the ids back to the full references and builds the contract's `Review` or `QuestionAnswer`; the contract served to the page is unchanged.

An id the run never showed earns one repair turn naming it; if the repaired answer still cites it, the id is dropped and recorded (`dropped_ids`), and a turning point or finding left with no evidence is left out. Then the existing citation check runs on the mapped review. Ids written into the text, such as "(e36)", are removed; they belong only in the evidence lists.

Why: the first live run failed with a 400, "The compiled grammar is too large", because the output schema held the whole evidence union (about 15 kinds) in every evidence list. The structured output limits (platform docs, read 2026-12-08) are 24 optional parameters and 16 union parameters across all strict schemas and the output schema, plus internal limits on the compiled grammar driven by optional fields, unions, nesting and tools. The id schemas have no unions and no optional fields; the review schema is 1,647 characters.

Structured output does not take length, count or range limits, so `outputSchemaOf` moves them into each field's description ("At most 740 characters.", "2 to 4 items."), as the SDK helpers do; zod checks them afterwards. The model-facing answer is limited to 740 characters so the note an incomplete answer gets still fits the contract's 800.

### The loop

`loop.ts`. The first message is the match context, then the chosen player (fixed by the harness, not by the model) or the question as JSON. Each tool call is checked by name and input; an unknown tool or a bad input goes back as an error the model can act on.

- A result with nothing to cite says so: its figures may be stated without a citation, and calling again gives the same result.
- A call the run already made with the same input is not run again: the result says it was made and is above, and the next turn asks for the answer with tools turned off. The answer counts as complete: no cap stopped it. On the live runs a model that repeats a call was not going to find anything new; before this, three of five questions ran to the step cap repeating `compare_players`.
- A final answer that breaks the format, or cites an id the run never showed, gets one repair turn straight away, without tools and outside the step cap; a repaired answer is complete. A second failure ends the run as failed.
- The step cap (8 model turns by default, the forced last one included; a repair after it can add one) and the token cap (150,000 tokens of every kind across the run) end the research: one more turn without tools asks for an answer from what is known, which is marked incomplete: a note in the unknowns of a review, a line after an answer.

The match context (`context.ts`) is a JSON summary: the match, the ten players, the draft (each pick and ban a reference, with what the order means for the mode; outside Captains Mode the bans are one list for the match, with words saying they came from nominations before the picks and are neither side's, so a review cannot say one side banned more), the pauses, the net worth lead every 5 minutes (each point citing the five minutes before it), the largest swing, the winner's worst deficit, the ten fights with the largest gold difference, and for the chosen player the lane at 10:00, major items, death times with the kill log caveat in words, radar scores and two benchmarks, each with its `cite` list. Measured on the live runs, the first turn of a run (system prompt, tools and context) is about 7,000 tokens for a question and 7,500 to 8,300 for a review on claude-sonnet-5-5.

Prompts are in `harness/prompts/` (`review-p6.ts`, `question-p6.ts`), marked as drafts for Ji to rewrite. p6 has the text of p3; the version moved at p4 because the context gained the draft and pauses and there were three more tools, at p5 because an all-pick draft's bans became the match's, and at p6 because Captains Draft is an ordered draft too. The version names the prompt text and what the harness shows the model with it (the context and the tool results); a change to either is a new version. The generator id is the version and the model, such as `review-p6+claude-sonnet-5-5`, so cached answers of an older version are not served.

## Runs, cache and limits

Every model run is a row of `model_runs`: match, player, kind, generator, the question, each tool call with its input and result size, token counts, the number of model turns and the usage of each, the cost estimate, outcome (answered, incomplete, failed), the reason, the ids dropped by the id map, the references the check dropped, the final structured answer, and the duration. No other model text is kept. A run is recorded even when its answer then breaks the contract: the service never throws after a paid run.

A review is a started run the page polls. The first request for a review that is not cached starts the run and answers `{"status":"running","startedAt":...}`; the page asks again every 3 seconds and shows the running notice meanwhile. However many requests ask while it runs, one run is made per cache key (`run-board.ts`). The settled result is handed to the next request once: an answered review is then in the cache; after a failure or an incomplete review, asking again starts a new run. The board lives in memory, so a restart loses a run in flight and the next request starts it again. Questions stay one request that waits for the answer, 2 to 18 seconds as measured.

`model_answers` keeps the answer of each review by match, player, metrics version and generator, and of each question by the same and the normalised question text (lower case, spaces collapsed, end punctuation dropped). A cached answer is served without a run and costs nothing. An incomplete answer is not cached, so a later run can finish it.

Limits, through the same `CounterStore` as the lookup limits and counted apart from them:

| Limit | Default | Variable |
|-------|---------|----------|
| Model runs per address per window | 4 per 3,600 s | `MODEL_RUNS_PER_CLIENT`, `MODEL_RUNS_WINDOW_SECONDS` |
| Model runs per UTC day, all addresses | 12 | `MODEL_RUNS_PER_DAY` |
| Estimated spend per UTC day | 90 US cents | `MODEL_DAILY_BUDGET_CENTS` |

A run reserves its estimate (30 cents for a review, 12 for a question) against the day's spend before it starts and settles to the real cost after. The counts live in memory, as the lookup counts do, so a restart clears them.

## Model and cost

The code default is `claude-sonnet-5-5` at effort `medium`, the model the live runs used; `REVIEW_MODEL` changes it. For Sonnet 5.5 the API default effort is `high` and the levels are recalibrated; `medium` is the documented starting point for multistep tool use. One trace at `high` started with three calls in parallel but repeated a call all the same, so the effort stays `medium`. Prices from Anthropic's model table (cached in the claude-api skill on 2026-11-03), in US dollars per million tokens:

| Model | Input | Output | Cache read | Cache write |
|-------|-------|--------|------------|-------------|
| claude-opus-5-5 | 4 | 20 | 0.20 | 5 |
| claude-sonnet-5-5 | 2 | 10 | 0.10 | 2.50 |
| claude-haiku-5-5 | 0.10 | 0.50 | 0.01 | 0.125 |

Cache write is 1.25 times input for the 5-minute cache; the Haiku cache read is a tenth of its input, by the same rule as the others, not a published figure here. The cost estimate on each run is these prices times the usage the API reported; recomputed by hand for two runs, it matches to the cent.

Measured on claude-sonnet-5-5, 2026-12-08, on 8855104859 and 9124853730:

| Run | Runs | Cost each | Turns | Duration |
|-----|------|-----------|-------|----------|
| Review | 5 | US$0.032 to 0.064, mean 0.045 | 1 to 2 | about 13 s |
| Question answered within the cap | 6 | US$0.020 to 0.040, mean 0.029 | 1 to 8 | 2 to 9 s |
| Question that reached the step cap | 7 | US$0.036 to 0.064, mean 0.045 | 8 to 9 | about 15 s |
| Cached review or answer | | nothing | 0 | under 0.1 s |

A first turn writes the system prompt, tools and context to the cache (about 7,000 to 8,300 tokens) and every later turn reads them back; cache writes are most of a run's cost. The earlier estimate, made before a key, was US$0.08 a review and US$0.035 a question on Sonnet: reviews cost about half that because the model makes its tool calls in one or two turns, not six; questions that run to the cap cost about a third more.

Ji's budget is NZ$50 a month, about US$29 at an assumed 0.58 US dollars to the New Zealand dollar, or about 97 US cents a day; the daily cap is 90. At the measured Sonnet costs that is about 20 reviews or 20 to 30 questions a day before the cap, more with cached answers; the run limits (4 an hour per address, 12 a day) bind first.

## The eval set

`apps/api/evals/questions.json`: entries of a stored match, the player asking (a slot, or null), the question, and what a good answer holds: facts as text that must appear, the evidence kinds it should cite, the tools a run should call. Four examples only; Ji writes the real set. `npm run eval -w apps/api` scores each entry; the stand-in model calls the expected tools and quotes the first result, so it checks the plumbing, not the quality.
