# Decisions

Draft. Ji will rewrite these in his own words.

Newest first. Each entry says what was chosen and why.

## 2026-12-11: the board stays in one row at 1024, and the header scales as one

At a 1024 pixel window the Captains Mode board is 984 pixels wide and fell to the two-column layout, which looked sparse on a laptop. The broadcast layout now holds while its tiles are at least 62 pixels and the board at least 880: Captains Mode stays in one row from a 982 pixel board (a window of about 1,022), with 62 pixel tiles at 1024, and Captains Draft from an 880 pixel board (a window of about 920). The floor is 62 because the names under the tiles must fit: measured on all 127 hero names in the page's font, each fits two lines without breaking inside a word at 12 pixels from a 76 pixel tile, 11 from 68 and 10 from 62; under a 60 pixel tile Broodmother and Dawnbreaker break even at 10. Ban badges now have the same contrast as pick badges.

In the header the portraits and the kill score scale together between the stacked layout (960) and a 1,220 pixel window: the portrait width is one clamp, and the score's numbers and label are sized from it. The teams' names sit in one row and the portraits and the score in the next, the score centred on the pictures, so the three share one centre line at every width above the stacked layout.

## 2026-12-11: CI on GitHub Actions

One workflow, one job: install with `npm ci`, then the format check, lint, type check, the API and web unit tests, the database tests and the web build, each its own step so a failure names itself. Splitting into jobs would install the dependencies once per job for no clearer message. The database tests run on a Postgres 17 service, the version in docker-compose.yml. CI has no secrets: the model key is read from `.env` only and CI has none, so the sample generator answers, and no test reaches the network (checked by running the tests with every connection to another machine refused). The workflow may only read the repository; a newer push cancels the run before it. The overflow check is not in CI: it needs the dev servers with the stored matches and a browser.

## 2026-12-11: no page scrolls sideways, from 320 to 1600 pixels

At 1024 the page scrolled sideways: the header's ten 88 pixel portraits and the kill score need about 1,220 pixels, and the scoreboard's 70rem table widened its section. The header's portraits now shrink with the page (about 64 pixels at 1024) beside the score, and a section is one column never wider than the page, so the scoreboard scrolls inside its own area. A sweep of every page state the screenshot script knows, at every 16 pixels from 320 to 1600, found three more causes, all at 320 to 336: the lookup form's input on the landing page, the position rows' pills, and screen-reader text held at the end of a line, which reached past the edge. `npm run check:overflow -w apps/web` runs the sweep again.

## 2026-12-11: the header stays whole

Ji missed the big score bar. The header is back as it was before part 13, with both teams' rows of portraits around the kill score, in every mode, with or without a draft. The draft no longer repeats the heroes in a way that would make the header redundant.

## 2026-12-11: outside an ordered draft, the bans are a line in the header

Ji found that a whole section with a row of ban portraits took attention from the match itself. Outside Captains Mode and Captains Draft there is no draft section now. The bans are one quiet line in the match header, under the teams and the kill score: a muted "Bans" label with its "?" (the players nominate them and they are closed to both teams), then grey, struck through thumbnails 40 pixels wide, under half the 88 pixel portraits of the picked heroes, with no names under them. Each thumbnail is named for a screen reader and shows its hero's name on hover and on keyboard focus. The line fits at 1440 and wraps beside its label on a narrow screen; past 16 bans the rest fold behind "+N more". A match with no bans, or with no draft at all, shows nothing: no line saying so. A pick nobody played is no longer named on the page in these modes: there was no place for it in the quiet line, and the model still gets it, marked not played, in the match context. The section was dropped rather than shrunk because the picks it could show are already the header's portraits.

## 2026-12-11: the ordered draft in one row, or in two columns

Ji wanted bans as large as picks, as the game and broadcasts show them, and the whole draft in one row; two centred rows looked odd. Where the board has room it is laid out like a broadcast: a row per team, Radiant's above Dire's with the team's name at the left, and the phases side by side in draft order. Inside a phase each team's tiles run left to right in the order that team acted, and the phase is as wide as the team with more tiles, so Captains Mode takes 13 columns (4, 1, 2, 3, 2, 1) rather than 24 and Captains Draft 8 (3, 5); a team with fewer tiles in a phase leaves its slots empty. The tiles no longer stagger across a centre line, so each carries its step number. Every tile is one size, as large as fits the row up to 112 pixels: 81 for Captains Mode and 112 for Captains Draft in the page's 1,240 pixel column. Names sit under every tile on up to two lines, so a long name wraps rather than being cut.

Where it has no room, the board is laid out like the game's draft screen: Radiant's column on the left and Dire's on the right, the phases one under another as bands, each team's tiles stacked in its column in order with the name beside the picture in full; tiles are 88 pixels from 600 pixels of board and 64 below. The switch is measured on the board, not the viewport: the broadcast layout is used when its tiles would be at least 64 pixels and the board is at least 960 pixels wide. Captains Mode switches below about 1,008 pixels; the 960 floor keeps a short Captains Draft in columns on a tablet too, where a strip of 77 pixel tiles would show less than the columns do. In both layouts the steps are in draft order in the page, so the keyboard goes from step 1 to the last. This replaces the rows packed by phase, the staggered sides and the "continued" phases.

## 2026-12-11: Captains Draft is an ordered draft; nothing else is special

Two Captains Draft matches list 16 entries in the mode's order: 6 bans alternating between the teams, then 10 picks in turns. That is a real draft order with team bans, so the mode gets the board. The other modes were looked up on real matches where any could be found (docs/metrics.md has the table): random draft and turbo list picks only, single draft, ability draft, private all pick and 1v1 list nothing, ranked all pick lists picks then bans. Modes with no match found fall back to the general rule rather than a guessed special case.

## 2026-12-08: all-pick bans belong to the match, not to a side

Ji asked why Radiant banned five and Dire three in 8855104859. They did not: in all pick the players nominate heroes before any pick, and a banned hero is closed to both teams. The page showed OpenDota's `team` on each ban as if it were that team's ban. Now a ban outside Captains Mode has no side in the metrics; the page shows the bans as one group, Banned before the picks, apart from the board; and the model's context gives them as one list with words saying no side banned more. Captains Mode keeps each side's bans. What `team` means on an all-pick ban is not confirmed: Valve's proto defines `CMatchHeroSelectEvent` as `is_pick`, `team`, `hero_id` with no comment, and OpenDota's API spec says only "The team that picked or banned the hero". That it is the nominating player's side is an inference from the field and from the counts (never more than five a team), so it is not shown, not even as a detail. The wording is "nominated", not "voted": no source read here says how nominations become bans.

## 2026-12-08: the draft as a board along a line

Ji found the draft small and cramped. It is now a board: steps run left to right along a centre line, Radiant's entries above it and Dire's below, each picture against the line, so who acted when reads at a glance. Picks are the header's landscape portraits at 92 pixels, the side's colour on the edge facing the line, with the hero's name; bans are half that, grey and struck through, named on hover and focus. Entries of one side never overlap, entries of the other side interlock a fixed step later, and each phase (a run of bans or of picks) starts clear of the one before, as a tinted block labelled Bans 1, Picks 1 and so on, so a 24-step Captains Mode draft is about 1,170 pixels and fits the page's column at 1440 and 1280; spare width widens the gaps between phases. Narrower screens scroll the board inside its own area and say so; the page itself never scrolls sideways. Every entry is reachable with the keyboard and named with its step, side and hero. The 92 pixel portraits are at the low end of the 90 to 110 asked for, the largest that let a full Captains Mode draft fit without scrolling at 1440.

## 2026-12-08: section notes behind a question mark

Ji asked for the grey explanations under the headings to go behind a "?" as in his akl-delays project. `components/Help.tsx` follows that project's Help: a small round button beside the heading, named "About ..." for a screen reader and described by the note, which opens under the heading row on hover, on keyboard focus and on a tap, and closes on Escape, on a tap elsewhere, on blur and when the pointer leaves. FloatingTip was not reused: it is hidden from screen readers and made for chart marks. Text that is a state or a warning stays visible: the sample and model labels, every "Left out" and "Not available", the deaths caveat, the incomplete note, the patch notes that are missing or unchanged.

## 2026-12-08: position rows as duels, with the values in columns and the difference in a pill

Ji asked for both players' own values instead of the net difference, the better side marked, and "+N" beside it; after seeing the first version, for the value and the difference not to sit side by side in one style. Each stat is now a row: a pill with the difference on the better side, Radiant's bar growing outward to the left, Radiant's value, the label, Dire's value, Dire's bar growing to the right. The values sit in fixed columns beside the label, so they line up down all fifteen rows like a table; the bars are scaled to the largest value of that stat among the ten players and shrink first when the page is narrow. The better side has full-strength text, a solid bar with a light edge and the pill in its colour; the other side is muted with a washed bar, so the mark does not rest on colour alone. K/D/A shows the K/D/A text and compares (kills + assists) per death; its pill reads "+0.3 KDA", and a difference that rounds to 0.0 is even.

## 2026-12-08: positions 4 and 5 by lane, net worth only when the lanes do not tell

Net worth for 4 and 5 was a guess Ji questioned. After 1 to 3, the player left in the off lane is 4 and the one in the safe lane 5; a roaming or jungle player is 4 beside a safe lane 5. Both in one lane, both roaming, one in the middle, off lane beside roaming, or a core lane with no one: net worth, richer first, and the row says "by net worth, as the lanes do not tell". On the stored matches this swaps 4 and 5 on both sides of 8855104859 and on Dire in 5174682823; three teams still fall back (metrics.md has the table).

## 2026-12-08: the Key moments panel goes, the comeback stays

The turning points now mark the moments that decided the game on the chart, and the panel repeated the chart's largest leads, swing and fight. The one fact it alone held, that the winner came back from a deficit and by how much of both teams' gold, is now a line under the chart, shown when the winner was behind by more than the threshold; it holds when there is no review. The chart takes the full width.

## 2026-12-08: a full screenshot run never reaches the model

With a key in `.env`, any page that asks for a review started a paid run. The screenshot script now answers every review and question request in every page from the sample fixtures (`review-<match>[-<slot>].json`, `answer-<match>-<slot>-<question>.json`), and a request without a fixture fails its shot instead of reaching the API. Only a shot marked `live` goes to the API, and a run without names leaves the live shots out and says which. Missing fixtures are made with the sample generator, offline.

## 2026-12-08: the draft, in order only where the order means something

`picks_bans` comes from Valve's match details, so the draft applies to unparsed matches too. In Captains Mode the order is the draft's: both stored matches follow the mode's 24 steps. In all pick OpenDota lists the picks and then the bans, and the bans came from the players' nominations before any pick, so only the picks are numbered. A pick that nobody played (9126974930 lists 11 picks) is kept and marked, without a claim about why. The draft needs the picks to cover the ten heroes; the 2019 match lists two bans and no picks, so it has no draft. The model gets the draft in the context, each entry a reference, rather than a tool: it is small and most reviews need it.

## 2026-12-08: pauses and disconnects as plain notes, from what the parser records

The parser keeps only two connection events, "disconnected, waiting for reconnect" and "reconnected", and pauses only from 7.32e. A disconnect runs to the next reconnect or the end; a reconnect with nothing before it is left out. Times are game time, which stops in a pause, so a disconnect during a pause counts nothing. The page notes pauses that add up to a minute or more and a player away for a minute or more, and marks pauses on the centre of the event strip; buybacks go on the buyer's side.

## 2026-12-08: runes named by OpenDota's own strings, bottled runes missing

No dotaconstants file names runes; OpenDota's site names codes 0 to 9. The codes with their own spawn times fit the stored matches (Bounty at 0:00, Water from 2:00 to 5:00, Wisdom after each seventh minute), and Shield, Water and Wisdom are absent from the 2019 match. Bottled runes are a chat event the parser drops, so the help says a bottle carrier's count is short.

## 2026-12-08: damage taken, verified against Valve's own counter, kept off the radar

`damage_taken` matches each attacker's `damage` to the hero exactly, and the combat log sums match Valve's `hero_damage` to within 8 points, so the values are after reductions and illusion damage is the owner's. Damage under the hero's own name is shown apart: it is Armlet, Double Edge or Sun Ray for most heroes, but Meepo's clones share his name, and the help says so. It goes in the player panel, not as a seventh radar axis: a seventh axis would crowd the chart's labels, and damage taken is not better or worse by itself, unlike the six axes.

## 2026-12-08: a ward map and lane heatmap only where the map image was checked

The image is OpenDota's own, from jsDelivr at a pinned commit, never copied here. It is used only for 7.40 to 7.42a, where the lane positions of three matches run on the image's lanes and gather at the fountains. The 7.23 image fits the 2019 match roughly, but that parse stores positions at half the resolution, and one match is not enough, so older patches get no map until a match of theirs is checked; 7.32 to 7.39 have images but no stored match. Wards end at their lifetime (observer 360 s, sentry 420 s, taken from the stored matches) or sooner when destroyed; the parser names an attacker on every end, so "no attacker" cannot mean timed out. The map has a phase toggle; observers are filled circles and sentries hollow diamonds. The heatmap of where a hero stood until 10:00 is in the player panel.

## 2026-12-08: actions and ability targets for the model only

`actions` is a count per unit order type, named from dotaconstants' `order_types.json` and Valve's enum; `actions_per_min` divides by the game and the time before the horn. `ability_targets` counts ability uses the game logged with a hero as the target, so area spells show only some uses. Both go to one tool, `actions_and_targets`, with those limits in its description; there is no page section.

## 2026-12-08: prompt version p4 for the new context and tools

The prompt text is p3's. The version moved because the context now holds the draft and pauses and three tools were added, and the version names what the model is shown.

## 2026-12-08: the model cites run-scoped ids, never reference objects

The first live review failed with a 400: "The compiled grammar is too large". The output schema carried the whole evidence union, about 15 kinds, in every evidence list, and structured output compiles the schema into a grammar with limits on unions, optional fields and nesting. Now the harness shows every reference in the context and in each tool result as a short id beside its label ("e7: Death 4:28"), and the model's output cites ids only, through model-facing schemas beside the contract with every field required and no unions. The harness maps the ids back, drops and records any id the run never showed (after one repair turn naming it), and then the existing citation check runs. The contract the page reads is unchanged. A side effect: the model can no longer cite a reference it was not shown, so the check's "not returned in this run" reason now catches nothing in practice.

## 2026-12-08: what the schema cannot say goes in the field descriptions

Structured output does not take length, count or range limits. Leaving them out meant the model did not know them: on a live run it wrote a 1,600 character answer and spent its last turns on repairs. The limits now go into each field's description, as the SDK helpers do, and zod still checks them. The model-facing answer is limited to 740 characters so the incomplete note fits within the contract's 800.

## 2026-12-08: a repeated call ends the research; a repair is not a lookup

On the live runs three of five questions ran to the 8-turn cap, most of them calling `compare_players` again with the same input, ignoring a note that the result was above. A trace showed no text and almost no thinking between calls, and effort `high` did not stop it. The harness now treats an exact repeated call as the end of the research: the result says the call was made, and the next turn asks for the answer with tools turned off; that answer counts as complete. A result with nothing to cite says its figures may be stated without a citation. A repair turn now follows a bad answer at once, without tools and outside the step cap; before, a repair that fell on the last turn took the cap path and a finished answer was marked incomplete. The prompts were changed only where a run broke: the question prompt says ids go in the evidence list only (a live answer wrote "(e36)" in its text, which the harness also strips) and that figures from a result with nothing to cite may be stated. Questions that keep exploring one call per turn until the cap remain; that is for the prompt Ji writes.

## 2026-12-08: the prompt version covers what the harness shows the model

The context gained the deaths caveat in words (a live review listed "17 deaths against 12" as an unknown because the context held only the code `more_in_logs`) and a lead reference for each 5 minutes (a live review cited the 35:00 to 38:00 swing for a claim about the lead at 20:00, the only lead reference it had). These change the answers as much as the prompt text does, so the version names both: review-p3 and question-p3. Answers cached under p2 came from intermediate states of this part and are no longer served; nothing was deleted to get there.

## 2026-12-08: a review is a started run the page polls

A live review takes about 13 seconds and a request that waits that long is fragile. Two requests for the same review at the same moment (a page in development mode mounts twice) started two paid runs. Now the first request starts the run and answers `running`; the page asks again every 3 seconds; one run is made per cache key however many requests ask; the settled result is handed to the next request once, so a failure can be tried again. The board is in memory, which fits one local process; a deployed version needs the runs in the database. Questions stay one waiting request: they are asked one at a time by a person, and take 2 to 18 seconds.

## 2026-12-08: a paid run is always recorded

The first live question answered 500 after its model run: more than six distinct lookups broke the contract's limit on the lookup list, the parse threw, and the run was never recorded, so its cost is missing from the log. The service now checks a paid answer with `safeParse`, records the run as failed with the reason, and the lookup list counts what is past five ("and 2 more lookups"). The run log also keeps the turns, the usage of each turn and the dropped ids, which is how the cache reads on later turns were seen.

## 2026-12-08: a refused request is logged as one cleaned line

The API's error text says which part of a request it refused, and it was what found the grammar limit. It is kept, as one line through the API's log: status, error type, request id and the message with anything in quotes and any long unbroken token removed and the key cut out, at most 300 characters. The API quotes request content when it cites it, so the quoted parts go; the line can hold neither the key nor what the player typed.

## 2026-12-08: twelve tools over the stored match, results shaped and capped

Ji approved the tool list. Each tool reads only `ToolData`: the stored blob through a loose schema that never takes player names, account ids or the chat, the metrics, the notes in force and the match's constants snapshot. Results are shaped JSON, never raw logs, and capped (rows, then 8,000 characters as a guard), and they say what was cut. Each tool returns the references an answer may cite. Players are found by slot or by a forgiving hero name (case, punctuation, a unique start, the unit name, initials such as WK); a miss lists the ten players, so the model can retry. The vision tool offers only what the blobs hold (ward logs with placing and end times and the attacker), and treats a ward whose end names its own placer as run out. The income tool names reason codes the way OpenDota's own site does (odota/web, en-US.json); dotaconstants and OpenDota's server have no list, and codes OpenDota does not name are shown as numbers.

## 2026-12-08: new evidence kinds, five of them cite-only

`player_series` (a player's curve over a range) jumps to the player panel's curve. `ward`, `income`, `damage` and `game_value`, and the objective kinds `barracks`, `aegis` and `tormentor`, have nothing on the page to point at: their chips name the fact in a dashed outline and do not move. The citation check resolves them against facts read from the same match data (`tools/facts.ts`), so cite-only does not mean unchecked. In a model run the check also refuses any reference neither the context nor a tool returned in that run, even a true one: the model may cite only what it was shown.

## 2026-12-08: the harness is a plain loop behind a one-method model client

`ModelClient.turn` takes the system prompt, the conversation, the tools, the answer's JSON schema and whether tools are allowed, and answers with tool calls, a final JSON answer or a stop. A scripted fake drives every test; the Anthropic client is the only code that knows the SDK. The loop stops on a valid answer, at 8 turns or at 150,000 tokens; at a cap it asks once more with tools turned off and marks the answer incomplete. A bad tool name or input goes back as text for the model to correct. A final answer that breaks the contract gets one repair turn with the issues; a second failure ends the run as failed. The chosen player is set by the harness in the first message, never chosen by the model. No agent framework: the loop is about 150 lines and every turn is visible to the tests.

## 2026-12-08: the Anthropic client

Written from the claude-api skill and the SDK documentation (context7), with the official TypeScript SDK (1.18.0). The final answer comes as structured output (`output_config.format`, a JSON schema made from the zod contract with the constraints structured output does not take left out and checked by zod afterwards). Forced tool choice is refused by the current models, so the loop uses `auto` and `none`. Automatic prompt caching (top-level `cache_control`) caches the system prompt, tools and context across the turns of a run. Assistant turns go back exactly as returned, thinking blocks included. Effort is set in `output_config` (`medium` by default). The server-side refusal fallback the skill recommends is not turned on: it needs a beta endpoint and bills another model, which this budget should decide on with a measured run; a refusal ends the run as failed. The SDK sends the key as a bearer token; the client passes the key, the base URL and `authToken: null` explicitly, so nothing comes from the environment.

## 2026-12-08: the key comes from this repository's .env file only

The key is `BACKTRACK_ANTHROPIC_API_KEY`, read from the repository's `.env` file by `config/env-file.ts`, not from `process.env`. Node's `--env-file` does not override a variable already in the shell, and a shell may hold `ANTHROPIC_API_KEY` for other work; a distinct name read from the file means neither can be picked up. Tests check that a key in the environment is ignored.

## 2026-12-08: default model claude-opus-5-5, with claude-sonnet-5-5 as the cheaper choice

The skill's guidance is to use the current Opus unless told otherwise and not to downgrade for cost without the owner, so the default is claude-opus-5-5 at medium effort, and the model is one variable. Estimated (not measured, no key yet): about US$0.16 a review and US$0.07 a question with Opus, half that with claude-sonnet-5-5, and under a cent with claude-haiku-5-5. docs/review.md has the arithmetic. If the eval set shows Sonnet's reviews hold up, it is the better use of the budget.

## 2026-12-08: default model changed to claude-sonnet-5-5

The live runs on Sonnet measured about US$0.045 a review and US$0.03 a question, with findings that were specific and cited correctly. Opus was never run. With a budget of NZ$50 a month the default is now claude-sonnet-5-5 at medium effort. The eval set, once written, decides whether another model is worth its price.

## 2026-12-08: model run limits against NZ$50 a month

NZ$50 is about US$29 a month at an assumed 0.58, about 97 US cents a day. Limits: 4 model runs per address per hour, 12 a day across all addresses, and 90 US cents of estimated spend a day, which is the one that binds. A run reserves its estimate (30 cents a review, 12 a question) and settles to its real cost. Cached answers cost nothing and do not count. The counter store gained an amount, so it can count cents as well as runs. Counts are in memory, like the lookup counts: a restart clears them, which matters only once more than one process serves the page.

## 2026-12-08: every run recorded, answers cached

`model_runs` records each run without the model's text beyond the final structured answer: tool calls with inputs and result sizes, tokens, cost, outcome, dropped references, duration. `model_answers` caches reviews by match, player, metrics version and generator id, and questions by the same plus the normalised question. The generator id holds the prompt version, so a rewritten prompt is a new cache key. Incomplete and failed answers are not cached. A question whose answer cites a reference that does not resolve is not shown, as with the sample.

## 2026-12-08: prompt injection

Everything the model reads besides the system prompt is data: names, patch note text, OpenDota values and the reader's question. What was done:

- The system prompts say so in a section of their own, and the first message labels the context and the question as data.
- The question is passed as a JSON string, not as free text in the instructions.
- Text from outside (hero, item and ability names, patch notes, unit names) goes through `plain()`: control characters out, one line, capped length. Player names, account ids and the chat are never read by the tools, so they cannot reach the model.
- Tool results are JSON inside a `result` field; the model cannot add tools or change the loop.
- Whatever the model writes is bounded by the schema and by the citation check: a finding whose evidence the run did not return is dropped, and an answer is shown only when all its references resolve. A steered model can still write wrong prose with real citations; that is what the eval set and the page's links are for.

## 2026-12-08: the page with a model

With a key the label says the text is written by the model and names it, the "where the data stops" block stays, free questions go to the model, and "Looked up" lists the tool calls the run made, for the review and for each answer. New states: running (a quiet spinner; a model run can take up to a minute, and the request waits for it), failed (the reason and Try again), and limited (the reason and when it can run again). The request waiting for the run is simple and fine for one reader; a queued run the page polls would be the next step if runs grow long.

## 2026-12-08: the eval set is a file and a runner

`apps/api/evals/questions.json` holds entries of a stored match, the player, the question and what a good answer holds (facts, evidence kinds, tools). `npm run eval -w apps/api` scores them with a stand-in that calls the expected tools, and `-- --real` with the configured model. Four examples only; the real set is Ji's.

## 2026-12-08: the review is a contract first, and sample text until a model writes it

Ji approved the review as findings tied to the page, build comments that know the patch, turning points told on the timeline, and a question box as an extra; not a chat box. This round builds the look and the contract with text from fixed templates, so the look can be judged before any model is wired in.

The contract is in `packages/shared/src/review.ts` as zod schemas, which is why the shared package now depends on zod. A review names its subject: match, player slot or none, metrics version, and the generator (`sample-v1` now, later a prompt version and a model). It holds 2 to 4 turning points; for a chosen player 3 to 5 findings, at least one of topic `build`, 1 to 3 unknowns and up to 4 suggested questions; without a player none of those. An answer to a question has the lookups it used. Evidence is a union of references to things the page or the stored data already has, each with the short label of its chip, never free text: lead range, teamfight, objective, death, item purchase, lane result, position row, benchmark, radar axis, patch note.

The generator sits behind one interface, `ReviewGenerator` in `apps/api/src/review/sample.ts`, with `review(input)` and `answer(input, questionId, text)`. Its input is the stored metrics, the notes in force and the player. Swapping templates for a model changes that one module; the routes, the schema check, the citation check and the page stay.

## 2026-12-08: the citation check drops what does not resolve

`apps/api/src/review/check.ts` is pure. It resolves each reference against the match: a lead range inside the series, a fight at that index with that start, a tower, Roshan kill or first blood at that time for that side, a death the player has at that time, a major item the player bought at that time, a lane pair the player has, a position that exists, a benchmark stat the player has, a radar axis in this match, and a note id among the notes in force. Times must also lie inside the match. It also checks the whole review: the same match and metrics version, turning point times, and that a build finding cites a patch note whenever the player's hero or major items have notes in force.

The API runs the schema first; a generator answer that breaks the contract is an error, not a page. Then it drops every turning point and finding holding a reference that does not resolve, rather than showing the claim with a chip that goes nowhere, and lists what it dropped in `check`. The page says how many parts were left out. An answer to a question with an unresolved reference is not shown either. This is the guard the model will run behind.

## 2026-12-08: what the sample generator says

Each sentence states numbers from the metrics and nothing the templates cannot know. Turning points: the largest five-minute swing of the net worth lead, the two fights with the largest gold difference outside it, and the loser's largest lead when the winner came back; at least two, in time order. Findings for a player: the lane at 10:00 against the paired opponent (ahead or behind by 300 gold earned); the first major item against the first major item of the opponent of the same position (60 seconds earlier counts as went well, 120 seconds later as cost you); a build comment quoting one note in force on a bought item or the hero, always marked mixed because a note says what changed, not whether it mattered; three or more deaths within five minutes when there are; the GPM benchmark; the highest and lowest radar axes. The lines (300 gold, 60 and 120 seconds) are stand-ins and say so in the text where it matters. Unknowns: whether a death was a misplay, which kills a hero came back from when the counts differ, why the items came in that order. The four suggested questions get canned answers built from the same data; any other question says free questions come with the real model.

## 2026-12-08: the review on the page

The section sits right after the lead chart, before the scoreboard, because its turning points annotate that chart. It carries a dashed label that the text is sample text written by fixed templates, not by AI; the label goes when a generator that is not a sample answers.

"Which hero were you?" shows the ten portraits in two team rows. The choice is the existing `player` address parameter, so a link reopens it and the player panel follows; choosing a hero in the scoreboard chooses it for the review too. Without the parameter the review shows turning points and asks the reader to pick, while the player panel keeps showing its default player.

Turning points are numbered markers in a band above the lead chart, coloured by the side they favoured. Pointer or focus on a marker lights its card and the card lights the marker; a pointer leaving does not clear a keyboard focus. Pressing a marker scrolls to its card, and each card has Show on the chart, so the link works by touch at 390, where the two are a screen apart.

An evidence chip scrolls to its target, focuses it and marks it with an outline and a short pulse for 2.6 seconds; with reduced motion the outline stays still and the scroll is instant. Each target carries a `data-evidence` token; a chip tries its tokens in order, so an item of a player the panel does not show lands on that player's scoreboard row. A lead range draws a band on the chart, switching to the experience lead when needed; a radar axis shows the cited player on the radar; a patch note opens its collapsed hero or item row in Patch changes. After a jump a Back to the review button stays at the bottom of the screen, and Escape does the same; it returns to the chip that was pressed. It does not hide itself when the reader scrolls back by hand.

Findings show their verdict as a word and a mark (plus, minus, half circle) as well as a colour, so the verdict does not rest on colour. The question box sits last and lighter: suggested questions as buttons, an input, and under each answer the lookups it used, the way the model's tool calls will show. A match the review does not cover says why in the section instead of showing an empty frame.

Design: the existing palette, type and lines; the one bold element is the turning point numerals, condensed and heavy, on a thread, because the turning points are a sequence in time. Verdict colours are a green and a coral that do not clash with the side colours.

## 2026-12-08: the lanes section stays as it is

Ji looked at "Lanes at 10:00" and wants it kept as it is: three lane cards, players paired by net worth rank, bars toward the side ahead by gold, experience and last hits. Nothing in it changed in this round. The new position section borrows its look.

## 2026-12-08: death times when the counts differ

Ji asked to check whether Wraith King's extra deaths, and Aegis deaths, come from respawns. The stored blobs answer part of it; docs/metrics.md lists what was observed and what is inferred. The data shows that Wraith King's 5 extra kill entries are kills nobody was credited with, and pins down one of them (2053 s) as a death he came back from, but it does not say which other four. So the page cannot drop them and match the scoreboard. It keeps all 17 times on the timeline and says, under the timeline, that the kill logs hold 5 more kills than the scoreboard has deaths, that these are kills the hero came back from, such as Reincarnation, and that the data does not say which. When the logs hold fewer, the note says the others were by creeps, towers, neutrals or the fountain, which every such case in the stored matches shows in `killed_by`. The metrics carry the kind (`more_in_logs` or `fewer_in_logs`), and the text is the web's. In the three Aegis windows found, no extra entry appears; whether the Aegis was used in those deaths is not in the data, so nothing is built on it.

## 2026-12-08: no pure components among the major items

Ji: drop expensive single components such as Sacred Relic, keep the 2,000 threshold. A pure component is an item with no components of its own, that another item is built from, and with no ability of its own. The ability test keeps Blink Dagger, which upgrades into the three Blinks but is bought for itself. The rule removes the same seven items in every stored snapshot: Demon Edge, Eaglesong, Hyperstone, Mystic Staff, Reaver, Sacred Relic and Ultimate Orb. Files built before May 2024 have no `abilities` field on items; they say `active` and `passive`, so those count too.

## 2026-12-08: the winner came back when behind by more than 10% of both teams' total, from 10:00

Ji: the threshold should depend on the time; the split is mine to choose. A share of the game's total rather than time bands: one rule, no band edges to argue about, and it grows with the game by itself. The total is the sum of all ten players' gold earned (`gold_t`) for the net worth lead and of their experience (`xp_t`) for the xp lead: both are in every parsed match at every minute, and the sum of net worth is not. 10% from 10:00 because, on the stored matches, it flags the one game that was a comeback by any reading (8855104859, 14% behind at 19:00) and none of the even ones, and because before 10:00 the totals are so small that a lead of a few hundred gold is 17% or 18%. Named `WINNER_DEFICIT_RULE` in `src/metrics/team.ts`; docs/metrics.md has the table against the old flat 5,000. The key moment now says the share: "That was 14% of both teams' gold, and Radiant still won."

## 2026-12-08: the benchmark percentiles are labelled with their source

OpenDota's API documentation does not say which games the percentiles compare with. Its source code does: the games on that hero it took in during the previous hour, at every rank, that pass its significance check. One GitHub API call (the file list of odota/core) and nine raw files read it. The player panel now says that the percentiles come from OpenDota, compare with games of the hour before the match was read here, not of the same patch, and that only the source code says so. `MatchView` gained `fetchedAt` for the date in that line.

## 2026-12-08: past constants from the dotaconstants repository

Ji asked whether costs and attributes can be those of the replay's own patch. OpenDota's API serves only the current constants, but they are built in the public odota/dotaconstants repository, whose history holds earlier builds. The first plan, the last commit before the next patch's release, gives wrong values: the repository is rebuilt now and then, not at every patch, so for 7.41c that commit still holds 7.41 values (Heart of Tarrasque recipe 600 where the 7.41c notes say 700) and for 7.41d the same (Dagon 3,050 where the 7.41d notes say 3,000). So a patch gets a snapshot only when a commit changed `build/items.json` between its release and the next release; the last such commit is used. 71 of the 120 patches have one. The three cost changes checked against the stored notes agree with the snapshots that have them: Bloodthorn's 7.41 change (recipe 450 to 600, total 6,625 to 6,400) between the 7.40 and 7.41 snapshots; Dagon's 7.41d change (recipe 1,150 to 1,100, total 3,050 to 3,000) between the 7.41 and 7.41f snapshots; Heart of Tarrasque's 7.41f change (recipe 700 to 800, total 5,200 to 5,300) in the 7.41f snapshot. Heart's 7.41c change (600 to 700) has no snapshot to show it.

A match uses its own patch's snapshot, else the nearest later one, else the newest. Later rather than earlier: for 8855104859 (7.41d) the 7.41f snapshot has Dagon and Heart of Tarrasque right and Bloodthorn right, where the 7.41 snapshot has two of the three wrong and the 7.42a one Bloodthorn wrong. `constantsPatch` says which was used. Stored metrics are computed again when a closer snapshot appears.

Snapshots go into `constants_snapshots` like OpenDota's, with the commit sha and commit time (migration `20261208_09_constants_history`); OpenDota's have neither. Every GitHub answer is a blob under `github/dotaconstants/`, read from there the next time, because the anonymous API allows 60 requests an hour. `npm run constants:backfill` fills patches most recent first; the run on 2026-12-08 filled 7.42, 7.41f, 7.41, 7.40, 7.39d, 7.39, 7.38 and 7.23e with 0 API requests (the commit list was already stored) and 40 raw files. The tables of hero and item values by patch stay Ji's design; these are still raw files.

## 2026-12-08: ability names in patch notes from ability_ids

Valve's patch notes give each ability note an id. dotaconstants' `ability_ids` maps those ids to internal names and `abilities` maps the names to display names. Checked by hand on twelve notes (Medusa's Gorgon's Grasp, Lina's Dragon Slave, Juggernaut's Bladeform and others): the names match the notes. All 400 distinct ability ids in the 7.41, 7.42 and 7.23e notes have a name in the 7.42 build. So notes are now named, from the snapshot of the patch page's own patch, or of the match's patch for a match. `ability_ids` became a fifth constants resource: the current patch takes it from OpenDota (one call, 2026-12-08, for 7.42a), and a resource added later is fetched on the next sync for the current patch. In 8855104859's notes all 102 ability notes are named; in 5174682823's, 25 of 26.

## 2026-12-08: hero id 1961 stays unnamed

The 62 notes under hero id 1961 in 7.42 and 7.42a are about Lone Druid's Spirit Bear, going by their text. No heroes file, OpenDota's or any stored dotaconstants build, has id 1961, so the constants do not allow naming it and the page keeps showing it without a name.

## 2026-12-08: positions 1 to 5

Ji asked for net worth, experience and K/D/A by position. Positions are not in the data; OpenDota gives a lane role per player. The rule: per team, the richest safe lane player is 1, the richest middle player 2, the richest off lane player 3; roaming and jungle players are never 1 to 3; the rest fill the open positions by net worth. Net worth at the end, so a support who out-farmed a weak carry is still 4 or 5 only if a richer safe lane player exists. It does not apply without five players a side, without a parse, or when a lane role is missing. The section sets Radiant N beside Dire N in rows, with the lane cards' bars, and says how each position was decided.

## 2026-12-08: the radar compares within the match

Ji asked for a five- or six-point chart, one hero from each side, overlaid and semi-transparent, defaulting to each side's position 1 or middle player. Six axes: Farm (net worth), Damage (hero damage), Push (tower damage), Fight (kills plus assists over team kills), Survival (from deaths, fewer is higher) and Support (healing, wards, stacks and stun time, parsed only). Each is scored against the best of the ten players in the match, because there is no fair outside scale for these numbers, and the chart says so in one line. Survival is (fewest deaths + 1) / (own deaths + 1), so one death is not half of zero deaths. Support averages its four parts over the parts anyone did, so a game without stacking does not pull every support down. The scores are in the metrics, version 4. The chart needs at least five axes: an unparsed match with damage data shows five, one without damage does not apply. Hand-written SVG in a fixed box that the page scales, so the label positions are tested once (`radarLayout.test.ts`) and checked in the browser at four widths. The raw values sit in a table beside the chart; each row takes keyboard focus and lights its axis.

## 2026-12-08: the patch notes in force for a match

A match is shown the notes of its own patch and of every earlier patch of the same version, back to and including the base patch: for 7.41d that is 7.41, 7.41a, 7.41b, 7.41c and 7.41d, newest first. A version is the patch number without its letter. All 120 stored patch numbers have the form `7.NN` with an optional letter, and every letter patch was released after its base, in letter order; some series skip a letter (7.13 is followed by 7.13b), so the order comes from the release time, not the letter. The base patch carries the big changes and the letter patches adjust them, so a player of 7.41d plays with all of them. Earlier versions are left out, so the list stays about the version the match was played on.

`patch-changes` does this as a lookup that the review step can reuse: given the patch number, the hero ids and the item ids, it returns each patch in force with its status and the notes about those heroes and items. Each note keeps its row id, patch, entity, kind, ability id, section, facet, indent level, note and info, so it can be cited. The items that matter are every player's six final items and neutral item, and the major items the metrics found in the purchase logs.

Hero notes use the hero id and item notes use the item id, the same ids as OpenDota's constants: checked on 7.41d rows, such as Dagon (104) with its recipe cost and Smoke of Deceit (188), and every one of the 395 item ids in the notes is in the 7.42a constants. Ability notes carry Valve's ability id, and none of the stored constants map those ids to names: `abilities` is keyed by internal name and `hero_abilities` lists names per hero, with no ids. So ability notes were shown without a name, each ability under its own rule, rather than with a guessed one. Since 2026-12-08 they are named from `ability_ids`; see that entry.

## 2026-12-08: patch notes from their own endpoint

`GET /api/matches/:matchId/patch-notes` answers the patch changes of a stored match, apart from `GET /api/matches/:matchId`. For 8855104859 it is 72 KB. The page asks for the match state every 3 seconds while a parse is pending; the notes would ride along each time. Asked for once when the job has ended, they cost one request. They are also the retrieval step of the review, so they are a resource of their own.

`GET /api/patches` lists the 120 patches with their version and note count, and `GET /api/patches/:patchNumber` answers one patch with all its notes and the images of the heroes and items they name. The 7.41 page is 552 KB; it is not compressed or paged yet.

## 2026-12-08: retrying a match

A job that ended badly can be run again by the visitor with the Try again button, which calls `POST /api/matches/:matchId/retry`. The rule is in `matches/retry.ts`:

- failed because OpenDota has no match with that id: a day after the last try (`RETRY_AFTER_NOT_FOUND_SECONDS`, 86400). A match that ended a moment ago can be missing for a while; a wrong id never appears, so one try a day is enough and a missing match is not asked again and again.
- failed for any other reason: 10 minutes after the last try (`RETRY_AFTER_FAILURE_SECONDS`, 600).
- unparsed because the parse was not requested (the limits below): from the next UTC day, when the daily allowance starts again.
- open, done, or unparsed because OpenDota could not parse it: never.

A retry counts as a new job for the client's limit. It reopens the job as queued, with nothing left of the last run, through `reopen`, the only way out of a final status; the repositories still refuse every other move out of one. The API answers 409 with the reason and the time when it is too early, and the page shows when it can be tried.

## 2026-12-08: Ctrl-C under npm run dev

The API was killed before it had stopped. A copy of the same process chain, with a stand-in that takes 300 ms to stop, showed why: Ctrl-C sends SIGINT to the whole process group, and npm and concurrently pass it on again. `tsx watch` kills its child outright when it gets a second signal while the child is still stopping; on its own it stopped cleanly. And `process.once` left no listener for the second SIGINT, so Node ended the process at once. The dev script now runs `node --watch --import tsx` (Node's own watch mode waits for the child; it also restarts on a change in an imported `.ts` file, which was checked), and the API keeps its SIGINT and SIGTERM listeners and ignores repeats. Under the same chain the stand-in then stopped cleanly after six SIGINTs. It has not been tried on the running API, which was started before the change.

## 2026-12-08: limits for an open page

The page will be public, so every lookup that costs OpenDota calls is limited. The limits are read from config and counted through `CounterStore`, an interface with an in-memory store now; on AWS each Lambda has its own memory, so a table or DynamoDB will take its place. A count lives in a fixed window: an hour, or a UTC day.

- `NEW_JOBS_PER_CLIENT` 10 per `NEW_JOBS_WINDOW_SECONDS` 3600: new jobs, retries included, one client may start. A match that is already stored is free to read. Someone reviewing their recent games looks up a few at a time; 10 an hour lets that through, and one address can use at most a fifth of the day's parses in an hour. Over the limit the API answers 429 with `Retry-After` and `retryAfterSeconds`, and the page says when a new lookup can start. The client is the request's address, taken in one function, `clientIdOf`; behind a proxy Express must be told to trust it.
- `PARSES_PER_DAY` 50 across all clients. OpenDota allows 3000 calls a day without a key, and a parse costs about 18 of them: 10 for the request, around 6 checks and 1 or 2 fetches. 50 parses use about 900, under a third.
- `OPENDOTA_DAILY_FLOOR` 1000: no parse is requested while OpenDota's last answer said fewer than 1000 calls are left today. That keeps room to fetch matches that are already parsed (1 call each) and to finish the parses in flight (about 8 calls each, 400 for 50).

When the cap or the floor stops a parse, the match keeps its basic data, ends `done_unparsed` with the reason ("parsing was not requested because today's parse allowance is used up"), and can be retried from the next UTC day. The job view marks it with `parseNotRequested`.

## 2026-12-08: a link reads, the button looks up

Opening `/?match=<id>` only reads the match. A match nobody has looked up shows the form with the id filled in and waits for the Look up button, which is the only thing that creates a job. A shared link then cannot make the site spend OpenDota calls.

## 2026-12-08: the five rough spots of the first redesign

- Scoreboard: the items column takes the spare width, so K/D/A sits next to the hero.
- Player panel: the patch notes of the player's hero and items sit under the curve, and the side column stays beside them while the page scrolls.
- Lanes: the Middle card has a note line like the others, so its pairs line up.
- Event strip at 390: smaller markers and up to four shorter lanes below 640 pixels.
- Item purchase times use the chart tooltip, fixed to the viewport so the table's scroll box cannot cut it off; an item with a purchase time can be reached with Tab.

## 2026-12-07: the report reads top to bottom

The match page is a report in the order a player asks: what happened (the header: result, duration, mode, patch, date, the two teams facing each other, the kill score), when it turned (one chart of the lead with the events on the same time axis, and three to five key moments), who did what (the scoreboard), how each lane went (three lane cards at 10:00), and then one player in depth (item and death times, farm against the lane opponent, gold and xp at 10, 20 and 30, benchmarks). The default player is the winning side's richest; the scoreboard, a list in the panel and `&player=<slot>` in the address choose another.

A field that answers no question is left off the page and stays in the API: rank tier, whether the account is public, level, backpack items, teamfight xp, the lane marks at 5:00, lane roles as numbers, `firstBloodTimeField`, the objectives left out, the items not in the constants, the constants patch. Deaths per minute is left off the benchmarks because a higher share there means more deaths, so a longer bar would read the wrong way; denies per minute is in the scoreboard already.

A match without parsed data, or not a standard 5v5, shows the header and scoreboard and says in one line why the rest is absent.

## 2026-12-07: team colours gold and violet

Radiant is gold (`#c9922f`) and Dire is violet (`#8b7cf6`), on a dark slate page. Red against green, the usual pair, is the one most colour-blind readers confuse. Gold and violet sit on the blue-yellow axis, which protanopia and deuteranopia keep: the pair is 29.8 apart in OKLab under simulated protanopia, 17.2 under tritanopia, and both pass 3:1 against the panel. Colour is never the only sign of a side: Radiant is always left or above, Dire right or below, and every coloured mark has a name or label beside it. Text never wears a team colour. The one accent, ice teal (`#64c9d6`), marks focus, selection and the main button. Every text colour passes 4.5:1 on every surface it is used on (the placeholder is the lowest, 4.8:1), checked on 2026-12-07.

Type is Archivo, self-hosted from the `@fontsource-variable/archivo` npm package, with its width axis: narrow for the result, the score and headings, normal for body text, tabular figures in columns.

## 2026-12-07: charts are hand-written SVG

No chart library. Each chart measures its width with a `ResizeObserver` and draws at that size, with a `viewBox` of the same size, so text stays 12 px at every width. The layout maths is in plain functions with unit tests (`charts/leadLayout.ts`, `charts/timelineLayout.ts`, `charts/scale.ts`, `charts/markers.ts`): time ticks every 10 minutes, lead ticks around zero in clean steps, and event markers that would touch are moved to the next of up to three lanes.

The lead chart is a diverging area around zero: Radiant's lead above, Dire's below. Under it, on the same time axis, a strip holds the events, Radiant's above its centre line and Dire's below: teamfights as circles sized by deaths on the side that gained more gold (an even fight sits on the line), towers as squares on the side that destroyed them, Roshan as diamonds, first blood as a ring. Every marker can be reached with Tab, in time order, and shows its facts on focus or hover; the pointer over the area shows the lead at that minute. A hidden table gives the lead at every minute to screen readers.

## 2026-12-07: key moments by fixed rules

At most five facts about the net worth lead, in time order: each side's largest lead, the largest change within 5 minutes, and the teamfight with the largest gold difference. The winner's worst deficit is always the loser's largest lead, so when it passes 5,000 that moment says so instead of being a second moment. Facts only; wording that judges is left to the review step.

## 2026-12-07: Valve's images from the Steam CDN

Hero portraits and icons and item icons are Valve's images, hot-linked from `https://cdn.cloudflare.steamstatic.com` at the paths OpenDota's constants give (`img` and `icon` on heroes, `img` on items). The API builds the URLs from the stored constants snapshot and sends them with the match, so the page never reads the constants. Every image has alt text, a fixed width and height so nothing moves as it loads, and lazy loading; when one fails, or the constants do not know the hero or item, a box of the same size shows its initials. This site is not affiliated with Valve. This replaces the earlier rule of no images.

## 2026-12-07: the kill score

The header shows the score OpenDota reports (`radiant_score`, `dire_score`). When it reports 0 to 0 although players have kills, as in old match 1129793132, the score is the sum of each side's player kills, and the page says so. The two can differ by one or two: 8855104859 reports 38 to 38 while its players' kills sum to 38 to 37. Why has not been checked.

## 2026-12-07: metrics version 3 keeps the series

The charts need the lead at every minute and each player's gold and xp at every minute. They are kept in the metrics, which are stored whole in `match_metrics`, rather than read from the blob on each request, so the API answer has one source. First blood now names its killer and victim, and each lost tower has its tier and lane, for the event tooltips. The seven stored rows were computed again from their blobs.

## 2026-12-07: the browser check

`npm run screenshots -w apps/web` drives one headless Chromium through `playwright` 1.63.0, pinned because it uses Chromium build 1243, which was already cached on Ji's machine, so nothing was downloaded. It closes the browser in a `finally` block. It takes full-page screenshots into `docs/screenshots` and prints, for each page, any sideways scroll, broken images, console warnings and errors, the first 40 Tab stops, and whether every marker tooltip stays inside the viewport. The not found, API unreachable, opening, waiting, not looked up, too many lookups, retryable and parse not requested states are shown by answering the page's API requests inside the browser, so no server is stopped and OpenDota is not called. `LIVE_MATCH=<id>` adds a shot of a real match while it waits for its parse. The item tooltips are checked by focusing the first and last focusable item.

## 2026-12-07: ports 3010 and 5180

The API listens on 3010 (`PORT` in `.env`) and the Vite dev server on 5180 with `strictPort`, so it fails rather than move to another port. 3000 and 5173 belong to another project on Ji's machine. The dev server sends `/api` to the API's port.

## 2026-12-07: the web page

One page. The match id is in the address as `/?match=<id>`. Opening such a link submits the match, the same as the form, because a submit is safe to repeat: for a known match it reads the state and sends nothing. A link to a match nobody submitted therefore starts it, at the cost of one OpenDota call or more. While the job is open the page asks again every 3 seconds and stops when the job ends or the page closes.

The states come from the job: queued, waiting for the parse with the number of checks, done, done without parsed data with the reason, failed with the error. "Match not found" is a failed job whose error is OpenDota's 404; the answer marks it with `matchNotFound`. The API is unreachable when the request fails or the answer has no API error body, as when the dev server's proxy answers for an API that is down. If that happens during polling, the page keeps the data it has, says so, and keeps asking.

Plain HTML tables and lists, no images, no web fonts, no outside requests. The status line is a live region. Replaced on 2026-12-07 by the redesign: see the entries above.

## 2026-12-07: the HTTP API

Express 5. `createApp` takes the match functions and a health function, so tests use supertest without a port. Every error answer is `{ "error": "..." }`.

- `POST /api/matches` with `{ "matchId": n }` answers 201 when it created the job and queued one `process_match`, and 200 when the match already had a job, which it leaves as it is. Both answer the state. A match id is a whole number from 1 to 100,000,000,000; match ids in December 2026 are about 9,100,000,000. The body is at most 1 kB.
- `GET /api/matches/:matchId` answers `{ job, match, metrics }`, or 404 when the match has no job. `match` is built from the stored OpenDota blob, since item slots are not in the tables, with hero, item and mode names from the constants. `metrics` is null until the job ends `done` or `done_unparsed`. Stored metrics of an older version are computed again from the blob before the answer.
- `GET /api/health` answers whether the worker runs and how many messages wait.

The job is created with one insert that does nothing when the match has a job, so two submits at once queue one message.

## 2026-12-07: the API process runs the worker

Locally the API process owns the in-memory queue and runs the worker loop in the same process. The loop waits for the next message when the queue is empty, checking at least every second, instead of returning. On start the process queues one `process_match` for every job that is `queued` or `parse_requested`, held until its `next_check_at`, because the in-memory queue is lost when the process stops. The handlers already skip a job that is not due or already changed. It does not sync patches on start. On SIGINT or SIGTERM it stops the loop, closes the server and closes the database pool.

## 2026-12-07: shared types in packages/shared

The API's request and answer types and the metric types live in `@backtrack/shared`, which the API and the web page both import. It holds types and three small values (the job statuses, the final check and the largest match id), and it is imported as TypeScript source with no build step: tsx and Vite read it directly.

## 2026-12-07: lane players are paired by net worth rank

Metrics version 2. Version 1 compared every lane player with the lane's richest enemy, so in a 2 against 2 lane both players were measured against the enemy core. Now each side's lane players are ranked by final net worth and paired by rank: the richest with the richest, the next with the next. Ties go to the lower slot. In a lane one player short, such as 2 against 1, the ranks are still paired from the top, and the player whose rank has no enemy gets a reason instead of a pair but keeps the lane totals. A lane two or more players short still gets no comparison. The six stored matches were computed again from their blobs.

## 2026-12-07: match metrics are pure functions over the stored match

`src/metrics` takes the typed OpenDota match and a small lookup of names and costs, and gives one `MatchMetrics` object. It reads no clock and does no I/O, so the same input always gives the same output. Each metric is its own small function and each block holds its values or the reason it does not apply. The list is a first draft for Ji to change; `docs/metrics.md` holds the exact definitions.

`METRICS_VERSION` names the shape. Stored metrics with a lower version are computed again from the stored match blob, never from OpenDota.

## 2026-12-07: when metrics are computed

When a match job ends `done` or `done_unparsed`, `processMatch` sends a `compute_metrics` message, and its handler computes and stores the metrics. A message, not a call inside `processMatch`, so a failure there cannot leave the job half done, and so each step stays one short run. A failed job gets no metrics.

`npm run match` also brings the stored metrics of a finished job up to date, from the blob, when they are missing or of an older version. `npm run metrics -- <matchId>` always computes them again from the blob and prints them; it is built with a fetch that refuses every request.

The metrics are stored whole as jsonb in `match_metrics`, one row per match, with the version, the constants patch and the time. The row goes when the match goes.

## 2026-12-07: names and costs from the newest constants snapshot

Replaced on 2026-12-08 by past constants from the dotaconstants repository; see that entry. The only constants snapshot was for 7.42a, the patch that was current when the sync first ran. A match used the snapshot of its own patch when there was one, otherwise the newest.

## 2026-12-07: standard 5v5 means OpenDota's balanced game modes

Lanes, timings and gold mean what they mean in a normal game only in some modes. The list is the game modes OpenDota's `game_mode` constants mark `balanced: true`, without unknown: all pick, captains mode, random draft, single draft, all random, least played, captains draft, balanced draft and ranked all pick. One OpenDota call on 2026-12-07 read it. A match in another mode, or with other than 10 players, gets the basic block only.

## 2026-12-07: choices inside the first metrics

- Lane opponent: the lane enemy with the highest final net worth, which finds the lane's core. Replaced by pairing by net worth rank; see that entry. A comparison does not apply when one side of the lane had two or more players more than the other, such as 1 against 3.
- Major item: cost 2,000 or more in the constants, not a recipe, consumable or ward, and not built into an item the player bought later. Since 2026-12-08 also not a pure component.
- Winner behind: more than 5,000 gold (or xp) behind at any minute. Replaced on 2026-12-08 by a share of both teams' total from 10:00.
- Death times: the player's own `deaths_log` when there is one, otherwise the other players' `kills_log`. The count is checked against the deaths total and a difference is always reported.
- A block OpenDota sends in an unexpected shape (teamfights, objectives, benchmarks, the lead series) is read as missing, so one odd block cannot stop a match from being stored.

## 2026-12-07: patch sync is three messages

`sync_patches` lists the patches, inserts the new ones, queues one `fetch_patch_notes` message for each patch whose notes are not fetched, queues one `capture_constants` message for the current patch when it has no snapshot, and sets `patch_number` on matches that have none. Each handler is one short run, so each can be one Lambda invocation later.

The notes requests go newest patch first, 1 second apart by message delay (`PATCH_NOTES_SPACING_SECONDS`), so Valve sees about one request a second and the patches a review needs most come first. A delay cannot pass 900 seconds, so one run queues at most 900 requests at 1 second apart. If more are waiting, it queues one more `sync_patches` at 900 seconds to send the rest. Nothing is dropped: a patch without notes stays without notes in the table until a run sends for it.

A second run with nothing new sends no notes requests and no snapshot request.

## 2026-12-07: patch notes are kept as a blob before they are parsed

`fetch_patch_notes` stores Valve's answer at `valve/patchnotes/{patch}.json` before it checks it against the schema. When the check fails, nothing is recorded, the run reports it, and the next sync tries again from the stored blob without asking Valve. A fix to the schema or the flattener then needs no new requests. `npm run patches:sync -- --reload-notes` marks every patch's notes as not fetched, so the run records them all again from the stored blobs. It was used once on 2026-12-07, after the first full load, to add the facet notes: 1 request to Valve, for the list.

The rows of a patch are replaced in one transaction with `notes_blob_key`, `notes_fetched_at` and `notes_status`. A patch is fetched once: a later message for it does nothing.

## 2026-12-07: a patch Valve has no notes for

When Valve answers 404 or `success: false`, or answers with a document that holds no notes, the patch is recorded as fetched with no rows and `notes_status = 'not_found'`, so it is not asked again. For a document with no notes the blob is kept and `notes_blob_key` points to it. 7.23 and 7.28 are such documents: they only point to a separate page on the Dota 2 site. Those pages are not read. `notes_status` is a new column. It is null until the notes are asked for, `loaded` when the rows are in `patch_notes`, and `not_found` when Valve had none. A CHECK keeps it null exactly when `notes_fetched_at` is null, so a reader can tell "not asked yet" from "asked, Valve had none" from "loaded".

## 2026-12-07: hero facets and innate abilities in patch_notes

From 7.36 Valve puts a hero's innate ability and facets in `subsections`, each with its own notes. The first load missed them: 1,509 notes in 20 patches. They are now rows of the hero, numbered in the same run as the hero's other notes: hero notes, then each subsection in order, then abilities, then talents. Two new columns say where a note sits: `section` holds the subsection title, such as "Mana Thirst" or "Innate Ability", and `facet` holds Valve's facet key, such as `antimage_mana_thirst`, or null for the innate ability. `kind` stays hero, ability or talent. The new columns came in their own migration, `20261207_07_patch_notes_sections`.

## 2026-12-07: constants snapshots only for the current patch

OpenDota's `/constants` describe the game as it is now. A snapshot taken today and filed under an old patch would be wrong, so `capture_constants` only takes one for the patch in force when it runs, and does nothing if a newer patch has come out since the message was sent. Older patches get notes but no snapshot from OpenDota; since 2026-12-08 they can get one from the dotaconstants repository instead. The snapshot is taken on the first sync after a patch appears. If OpenDota updates its constants some time after Valve releases a patch, a snapshot taken in between holds the old values; that delay has not been measured.

The resources (four, and `ability_ids` since 2026-12-08) are stored at `opendota/constants/{patch}/{resource}.json`. A resource stored on an earlier visit is not fetched again, and `constants_captured_at` is set only when all are stored.

## 2026-12-07: patches, notes and snapshots behind two repositories

`PatchRepository` covers `patches` and `patch_notes`, because replacing a patch's notes and marking the patch fetched is one transaction. It also serves the release times that `processMatch` reads, so there is one lookup, not two. `ConstantsSnapshotRepository` covers `constants_snapshots`. Both have knex and in-memory versions and one shared set of tests, as the match repositories do.

## 2026-12-07: one composition of handlers for every command

`src/app` holds the list of message types and one function that gives a handler for each. Both commands use it with the same in-memory queue type, so a match run could also handle patch messages and the other way round. A Lambda entry would use the same list.

## 2026-12-07: the match job state machine

A job is one row in `match_jobs` per match. It starts as `queued`. A parsed match moves it to `done`. An unparsed match moves it to `parse_requested`, and it stays there while OpenDota parses. It ends as `done`, `done_unparsed` or `failed`. Those three are final: a message for a final job does nothing, and the repositories refuse to move a job out of one. A queued job must change status when it is updated.

An update names the status and attempts it expects to find. If another visit changed the job first, the update applies nothing and the visit stops without sending a message. This matters once more than one worker runs.

## 2026-12-07: a delayed message, not a sleep, between parse checks

The handler never waits. When it wants to look again it sends the same message back with a delay. SQS allows at most 900 seconds, so no delay is longer.

It sends the message before it updates the job. If the update then fails, the message is redelivered and the step runs again, and no job is left waiting for a message that was never sent. The cost is a spare message now and then. `next_check_at` turns that spare away: a visit that arrives before the job's next check is due does nothing.

`npm run match` starts a new in-memory queue each run. When the job is already waiting, the command holds its first message until `next_check_at`, so that guard does not turn it away.

## 2026-12-07: parse check delays

After the parse request the first check is 10 seconds later. Each check that finds the parse still pending doubles the delay, up to 900 seconds: 10, 20, 40, 80, 160, 320, 640, 900. After 8 pending checks the job ends as `done_unparsed`, about 36 minutes after the request. The first check is short because the one parse Ji timed finished in under 16 seconds. All four numbers are in config. On 2026-12-07 one parse that worked was found done on the fifth visit, 152 seconds after the request, and two that failed ended after 21 seconds. See the data sources.

When OpenDota says the parse job is finished, the handler looks at the match once more, 10 seconds later. `parse_finished_at` records that the last look is under way. The live runs showed why this look is needed: the parse job answers `null` both when the parse worked and when OpenDota gave up, and a parse of a 2014 match was taken and dropped within 10 seconds.

Once a parse is requested, a visit asks about the parse job first and fetches the match only when the job is gone. A pending check costs 1 call instead of 2. The first visit and the last look still fetch the match. When the job is gone and the match is already parsed, the job ends `done` at once, without the last look. A job that runs out of checks ends `done_unparsed` without fetching the match again; its rows are the ones from the first visit. Part 2 first fetched the match on every visit, and this order replaced it after that review.

## 2026-12-07: one blob per match, overwritten

The raw answer for a match is stored at `opendota/matches/{matchId}.json`. Each fetch overwrites it, so the blob always matches the rows. The unparsed answer is not kept once a parsed one arrives.

## 2026-12-07: the patch number comes from the patches table

`processMatch` sets `patch_number` with `patchAt` over the release times in the `patches` table. A match saved before its patch is in the table gets a null patch number, and the next `sync_patches` fills it in. A match older than the first patch Valve lists keeps a null patch number.

## 2026-12-07: local worker and command

`runWorker` takes one message at a time and stops when the queue holds none, delayed or in flight. A message that throws is not acked and comes back after the visibility timeout, 30 seconds. After 5 failures it is dropped, as an SQS redrive policy would move it aside. A message whose type has no handler is dropped at once.

`npm run match` exits with 1 when the job ends `failed` or does not reach a final status. `done_unparsed` exits with 0: the basic match data is stored.

## 2026-12-07: integration tests on their own database

`npm run test:db` creates `dota_test` if it is missing, migrates it, and empties the tables before each test. It refuses a database whose name does not end in `_test`, so it cannot empty `dota`. The repository tests are written once and run on the in-memory repositories in `npm test` and on the knex ones in `npm run test:db`, so the in-memory versions that the handler tests use behave like the real ones.

## 2026-12-07: choices made while building the foundations

These were not in the plan for part 1. They are here so they can be reviewed.

`patch_notes` has an `entity_name` column. A general section, a general item note and a neutral creep have no id, so without a name their rows could not be told apart and the ordinal would repeat. It holds the section title or the creep's localized name, and is null for heroes and items.

A note that is empty once its tags are stripped is dropped. In 7.42 that is 57 `<br>` notes. A `<span class="Subtitle">` note keeps its words, such as "Hero Stats", because it says which group the notes under it belong to.

A hero's notes are numbered in one run: hero notes, then ability notes, then talent notes. Each item, creep and general section starts again at 1.

The in-memory queue keeps the limits SQS has: a delay of at most 900 seconds, at most 10 messages per receive, and a message that is not acked comes back after a visibility timeout. Code written against it should then work on SQS.

`constants_snapshots.patch_number` references `patches`, as `patch_notes.patch_number` does.

## 2026-12-07: open: hero and item values by patch

The constants are stored only as raw snapshots, one blob per patch and resource. Turning them into tables of hero and item values by patch is not done. That schema is Ji's design decision and is still open.

## 2026-12-07: look up by hero and patch before any vector search

The review needs the patch notes for the heroes and items in one match. Those notes have ids, so a plain lookup by hero or item id and patch finds them. Vector search is left until a question comes up that a lookup cannot answer.

## 2026-12-07: hosted Postgres outside the VPC, not RDS

The reason is cost. A Lambda that is not in a VPC can reach a database on the internet without a NAT gateway. Nothing is set up yet.

## 2026-12-07: local first, shaped for Lambda from the start

The first version runs on one machine. The code has no module-level state, reads no config at import time, and keeps I/O behind interfaces, so the same code can run in Lambda with S3 and SQS. Migrations are imported by name so a bundler can include them.

## 2026-12-07: keep the daily patch job

A review has to cite the patch the game was played on. OpenDota's constants only show the current patch, so the notes and a snapshot of the constants must be saved when each patch comes out. A daily check of Valve's patch list is enough for that.

## 2026-12-07: no login and no account tracking in v1

A visitor asks about one match by its id. Nothing is stored about who asked. Limits on cost come later.

## 2026-12-07: store the raw answers as blobs and derived rows in Postgres

The raw JSON from OpenDota and Valve is kept as it arrived. The rows in Postgres are worked out from it. When the rows or the metrics change, they can be worked out again without calling the APIs again.

## 2026-12-07: STRATZ is not used

An anonymous request to the STRATZ GraphQL API returned 403. OpenDota answers without a key.

## 2026-12-07: OpenDota parses replays, not this project

OpenDota downloads and parses the replay when asked. Parsing replays here would mean running a replay parser and storing replay files. The parser is a separate layer, so it can be replaced later.

## 2026-12-07: Dota 2, not Diablo 4

Dota 2 has open data sources. OpenDota serves parsed matches and Valve publishes patch notes in a feed. That is the reason Dota 2 was picked over Diablo 4.
