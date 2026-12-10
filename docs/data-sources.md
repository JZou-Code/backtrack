# Data sources

Each fact says how it is known. Observed means someone saw it in a real answer, on the date given. Unverified means it comes from somewhere else or was not tested.

## OpenDota

Base URL `https://api.opendota.com/api`. The client calls `GET /matches/{id}`, `POST /request/{match_id}`, `GET /request/{jobId}` and `GET /constants/{resource}`.

### Limits

- Without a key the limits are 60 calls a minute and 3000 a day, from the headers `x-rate-limit-remaining-minute` and `x-rate-limit-remaining-day`. Observed 2026-12-07.
- A `POST /request` (parse request) takes 10 off both counters. Every GET takes 1. Observed 2026-12-07 on three parse requests. OpenDota's OpenAPI description says the same. Read 2026-12-07.
- One parse cycle through `npm run match` cost 14 calls when the parse failed (3 visits) and 18 when it succeeded after 4 checks (5 visits), read from the day counter. Observed 2026-12-07.
- At about 01:30 UTC on 2026-12-07 the day counter read 2999 again, though calls had been made a few hours before, on 2026-12-06 UTC. It may reset at a fixed time each day. Unverified, one sample.
- Whether the rate limit headers come with a 429: unverified.
- Terms of use and paid pricing: not checked yet.

### Matches

- An unparsed match has `version: null` or no `version` key at all, and its players have no `gold_t` or `purchase_log`. The two unparsed matches fetched for part 2 had no key. A parsed match has a number in `version`. Observed 2026-12-07.
- `od_data.has_parsed` does not say whether a match is parsed. Match 5174682823 (2019) has `version: 21` and full player data, with `has_parsed: false` and `has_archive: true`. Observed 2026-12-07.
- The `version` in `GET /players/{id}/matches?project=version` is not reliable. It was null for match 5174682823, which `GET /matches/5174682823` returned parsed. Observed 2026-12-07, one sample.
- An event game (lobby type 12, game mode 19) can have 4 players, and its parsed players have no `lane_role`. Match 9125267501. Observed 2026-12-07.
- `GET /publicMatches` returned 100 matches, 87 of them event games. Many had `duration: 0`. Observed 2026-12-07, one call.
- In parsed match 9124853730 each player has `gold_t`, `xp_t`, `lh_t` and `dn_t` as one number per minute (36 for a 35:39 game), `purchase_log` and `kills_log` as `{ time, key }`, and `deaths_log` as `{ time, key, gold_fed, gold_lost, time_dead }`. Some `kills_log` entries also carry `smoke`. Observed 2026-12-07.
- `patch` on a match is OpenDota's own patch counter, not a patch number. Match 9124853730, played on 7.42a, has `patch: 61`. Observed 2026-12-07.
- Players carry `isRadiant`. Slots 0 to 4 are Radiant and 128 to 132 are Dire. Observed 2026-12-07.
- `GET /request/{jobId}` answers JSON `null` once the job is gone and an object while it is pending. Observed 2026-12-07.
- Parsed data for public matches from 2015, 2016, 2017, 2021, 2022, 2024, 2025 and 2026 was still returned. Observed 2026-12-07, 8 samples from one account. The older ones are flagged `has_archive`.
- OpenDota publishes no retention policy for parsed data that we found. Unverified.

### Parse requests

All observed 2026-12-07 through `npm run match`, with a check 10 seconds after the request and the delay doubling after that.

- A parse request for a just-finished public match completed in under 16 seconds. One sample, from Ji's earlier test (match 9125004713, cluster 182).
- Match 9125267501, an event game on cluster 117 that had ended about 7 minutes before: the request returned job 710620518. The job was pending at 10, 31 and 72 seconds. The pending answer was `{"id":710620518,"type":"parse","timestamp":"...","attempts":1,"data":{"match_id":9125267501},"next_attempt_time":"...","priority":-2,"job_key":"parse:9125267501","jobId":710620518}` and did not change. At 152 seconds the match had `version: 22`. The job ended `done` after 5 visits and 152 seconds from the request.
- Match 9125266122, a turbo game on cluster 415 whose replay URL is on `replay415.dota2.com.cn`, ended about 5 minutes before: the request returned job 710614072. 10 seconds later the job answered `null` and the match had no parsed data. It still had none 10 seconds later, nor when fetched again about 45 seconds and about 2 minutes after the request. The job ended `done_unparsed` after 3 visits and 21 seconds. Why the parse failed is unverified. The replay server in China is one guess.
- Match 1129793132, a ranked game from 2014-12-31 never parsed: the request was accepted and returned job 710617882, and took 10 calls. 10 seconds later the job answered `null`, and 10 seconds after that the match still had no parsed data. The job ended `done_unparsed` after 3 visits and 21 seconds. OpenDota does not refuse a parse request for a match whose replay is long gone. It takes the request and drops it quickly.
- So `null` from `GET /request/{jobId}` means the job is gone, whether or not the parse worked. Only `version` on the match says which.
- Whether parsed data can arrive some time after the job is gone: unverified. For match 9125266122 nothing had arrived about 2 minutes after the request.

### One live parse, 2026-12-08

Run on 2026-12-08 NZ time (2026-12-07, 20:41 to 21:18 UTC) through the running API and page, after the call order changed in part 3.

- `GET /publicMatches` had almost no standard games: on 4 pages of 100 (the newest, then `less_than_match_id` three times), 94 to 97 matches per page were event games (game mode 19, lobby type 12) at most 628 seconds long, and there was one ranked all pick, 605 seconds long. An in-game event was on.
- `GET /explorer?sql=...` over `public_matches` (game mode 22, lobby type 7, 1500 to 3000 seconds, the last 6 hours) answered 25 ranked all picks that had ended 4 to 8 minutes before, in 0.4 seconds.
- Match 9126974930: ranked all pick, cluster 181, 25:11, ended 4 minutes before it was submitted. Not parsed when fetched. The parse was requested 3 seconds after the submit. OpenDota's parse job was pending at 7 checks, 10, 20, 40, 80, 160, 320 and 640 seconds apart, and finished at the eighth, 900 seconds after the seventh. The job was done with parsed data and version 3 metrics 2174 seconds after the submit. The parse itself finished between 21 and 36 minutes after the request; the spacing of the checks hides when.
- 9 `process_match` visits. 11 OpenDota calls for the match: 2 fetches of the match, 1 parse request and 8 parse checks. Finding the match took 5 more: 4 `publicMatches` and 1 `explorer`. The daily allowance read 2936 at the first call.
- The eighth check is the last one `PARSE_MAX_ATTEMPTS` 8 allows. Had the parse finished a minute later, the job would have ended `done_unparsed`.

### Match fields that metrics read

All observed 2026-12-07 in the six stored matches.

- A per-minute series (`gold_t`, `xp_t`, `lh_t`, `dn_t`, `radiant_gold_adv`, `radiant_xp_adv`) has floor(duration / 60) + 1 values, and each player's `times` series is exactly 60 times n at index n. So index n is n:00 of game time, 0 being the horn. Four parsed matches.
- `gold_t` is gold earned since the start, not net worth: its last value is close to GPM times minutes.
- `deaths_log` is on the players of 9124853730 (captains mode, 2026) and 9125267501 (event), and on none of 8855104859 (ranked all pick, 2026) or 5174682823 (ranked all pick, 2019). Where it is there it matched the deaths total, except for one player in 9125267501 with an empty log and 2 deaths.
- `kills_log` holds kills by heroes only. `killed_by` also counts other killers, such as `dota_fountain`. In 8855104859 Wraith King appears 17 times in the other players' `kills_log` with 12 deaths, and Outworld Devourer 4 times with 5 deaths, one of them to the fountain. In 5174682823 one player appears 6 times with 7 deaths. The 2026-12-08 check of every case is in [metrics.md](metrics.md#why-the-counts-differ-observed-and-inferred): extra entries are kills nobody was credited with (Dire's `kills_log` holds 42 entries for 37 kills in 8855104859), and each missing one has a killer in `killed_by` that is not a hero.
- `ability_uses` counts uses by ability name and holds no Reincarnation for Wraith King in 8855104859; `life_state` is seconds per state over the match (0 alive, 1 dying, 2 dead), not a timeline; `buyback_log` has each buyback's time. `CHAT_MESSAGE_AEGIS` marks a pickup with the `player_slot`; no objective marks the Aegis being used or expiring. Observed 2026-12-08.
- `hero_damage`, `tower_damage` and `hero_healing` are on every player of the stored matches, unparsed ones included except the 2015 match 1129793132; `obs_placed`, `sen_placed`, `camps_stacked` and `stuns` only in parsed ones. Observed 2026-12-08.
- A kill can be logged a second after `duration`: 44:27 in a match of 44:26 (8855104859).
- `first_blood_time` is 0 when first blood came before the horn. The `CHAT_MESSAGE_FIRSTBLOOD` objective has the real time: -22 in 8855104859, -47 in 9124853730. In 5174682823 both are 102.
- `objectives` types seen: `CHAT_MESSAGE_FIRSTBLOOD`, `building_kill` (with the building in `key` and the killing unit in `unit`), `CHAT_MESSAGE_ROSHAN_KILL` (with `team` 2 or 3), `CHAT_MESSAGE_AEGIS`, `CHAT_MESSAGE_MINIBOSS_KILL` (Tormentor), `CHAT_MESSAGE_COURIER_LOST`. The event game has none.
- Each teamfight has `start`, `end`, `last_death`, `deaths` and one entry per player in match order, with `deaths`, `gold_delta`, `xp_delta`, `xp_start`, `xp_end`, `damage`, `healing`, `buybacks`, `killed`, `ability_uses`, `item_uses`.
- `benchmarks` on every player of every stored match, unparsed ones included: `gold_per_min`, `xp_per_min`, `kills_per_min`, `deaths_per_min`, `assists_per_min`, `last_hits_per_min`, `denies_per_min`, `hero_damage_per_min`, `hero_healing_per_min`, `tower_damage`, each with `raw` and `pct`.
- What `pct` compares with is not in OpenDota's API documentation, whose `/benchmarks` entry says only "Benchmarks of average stat values for a hero". It is in OpenDota's source code, read on 2026-12-08 (odota/core at tree `ee679da9616425c18caf80cb50cbad9dc18603c0`; one GitHub API call for the file list, nine raw files): when a match is served, each value is ranked among the values of that hero in the matches OpenDota took in during the previous 60-minute block, at every rank, from matches that pass `isSignificant` (balanced mode and lobby, a result, over 6 minutes, every player with a hero and at most 9,999 GPM); turbo has its own sets. The share of matches sampled is `BENCHMARKS_SAMPLE_PERCENT`, 100 in the default config; the value OpenDota runs with is not published. Details in [metrics.md](metrics.md#benchmarks).
- `lane`, `lane_role` and `is_roaming` are set in the three parsed 10-player matches; 9124853730 has three roaming players. The event game and the unparsed matches have no lane.
- `purchase_log` has each component and then the assembled item as its own entry: Ogre Axe, Mithril Hammer, then Black King Bar.

### The draft by mode, 2026-12-11

To see what `picks_bans` holds in each mode, recent public matches of each mode were found through OpenDota's explorer (`SELECT match_id, game_mode, lobby_type FROM public_matches WHERE game_mode = N ... ORDER BY match_id DESC LIMIT 3`) and 17 of them read with `GET /matches/{id}`: 20 explorer queries and 17 match requests, anonymous, a few seconds apart. Four explorer queries were refused with 429 and two timed out; All Random, All Random Death Match and a public-lobby All Pick were not found. Nothing from those matches is stored; what they showed is the table in metrics.md.

### What the parsed fields mean

Read in OpenDota's code on 2026-12-08 (odota/parser at 3ed840663c4d, odota/core at ee679da9616a, odota/web at a076d88a9aa6, dotaconstants at 3c962c20ddec). The match JSON comes from the parser's `CreateParsedDataBlob.java`. Every `time` is game seconds from the horn; from patch 7.32e replays on, paused ticks are left out, so the game clock stops in a pause.

| Field | What it is | How it was checked here |
|-------|------------|-------------------------|
| `picks_bans` | Valve's draft: `order`, `team` (0 Radiant), `is_pick`, `hero_id`. Present in unparsed matches. Valve's `CMatchHeroSelectEvent` (dota_gcmessages_common.proto) has the three fields and no comment; OpenDota's spec says `team` is "The team that picked or banned the hero". On an all-pick ban its meaning is not documented anywhere read here (taken to be the nominating player's side, not confirmed), so Backtrack does not use it | Picks against the heroes played on all stored matches; the two Captains Mode matches follow the mode's 24-step structure. All pick lists the picks first and the bans after |
| `pauses` | Each pause's start in game time and its length in whole seconds; only for replays from 7.32e on | Read in the parser |
| `connection_log` | Only `disconnect` (the chat event "disconnected, waiting for reconnect") and `reconnect`; abandons and other connection messages are dropped by the parser | Read in the parser; 9124853730 has reconnects with no disconnect at the 15:00 pause |
| `buyback_log` | One entry per buyback | Matches `buyback_count` for every player of every stored parsed match |
| `runes_log`, `runes` | The rune pickup chat event's rune type; bottled runes are a different event and are not recorded | Names from odota/web `en-US.json` (`rune_0` to `rune_9`). On the stored matches the codes with their own spawn times fit: Bounty (5) picked up at 0:00, Water (7) only between 2:07 and 5:04, Wisdom (8) just after each 7-minute mark; power runes first after 6:00; no Water, Wisdom or Shield in the 2019 match |
| `damage_taken` | Combat log damage to this hero (not its illusions), by the source's unit name, any source | Each entry from an enemy equals that enemy's `damage` to this hero; a hero's damage to enemy heroes equals Valve's `hero_damage` to within 8 points, so the amounts are after reductions and illusion damage is the owner's |
| `damage_inflictor_received` | The same from hero sources, by ability or item; `null` is attacks and other | Read in the parser |
| `obs_log`, `sen_log`, `*_left_log` | Ward placed and gone, in map cells (128 world units); `ehandle` pairs them; every end names an attacker, a timed-out ward too | Timed-out ends sit at 360 s (observer) and 420 s (sentry) on the 7.40 to 7.42a matches |
| `lane_pos` | Hero position each second up to 10:00, from before the horn, by cell | Drawn on the map: runs on the lanes, gathers at the fountains |
| `actions`, `actions_per_min` | Orders by unit order type; OpenDota divides by the game plus the time before the horn | Names: dotaconstants `order_types.json` (1 to 40) and Valve's `dotaunitorder_t` (41, 42) |
| `ability_targets` | Ability uses logged with a hero as the target, allies and self included; area spells only when a target was logged | Read in the parser |

The map image: OpenDota draws wards on its own map images, one per era (`DotaMap.tsx`), with the transform x - 64 across and 127 - (y - 64) down over 127 cells. Backtrack loads the same image from jsDelivr at that pinned commit, `https://cdn.jsdelivr.net/gh/odota/web@a076d88a9aa6ea2485c3758df24735c8be29aacc/public/assets/images/dota2/map/detailed_740.jpg` (900 by 900), and only for the patches it was checked against (metrics.md).

### Constants

- `/constants/{resource}` holds the current patch only. Observed 2026-12-07. That is why a snapshot is captured for each patch, and only for the patch in force when it is taken. Older patches can get one from the dotaconstants repository (below).
- `/constants/ability_ids` maps Valve's numeric ability ids to ability names. One call on 2026-12-08 stored it for 7.42a.
- On 2026-12-07 the four resources for 7.42a were 95,857 bytes (`heroes`), 356,131 (`items`), 1,365,848 (`abilities`) and 169,467 (`hero_abilities`), one call each. Observed.
- The 7.42a `items` constants have 522 entries keyed by the purchase log key, each with `id`, `dname`, `cost`, `qual` (component, common, rare, epic, artifact, secret_shop, consumable, or none) and `components` as keys without an `item_` prefix. Recipes are keys that start with `recipe_`. The `heroes` constants have 127 heroes keyed by id, with the unit name in `name`. Observed 2026-12-07.
- `/constants/game_mode` marks each mode `balanced: true` or `false`. True: 0 unknown, 1 all pick, 2 captains mode, 3 random draft, 4 single draft, 5 all random, 12 least played, 16 captains draft, 17 balanced draft, 22 all draft (ranked all pick). Turbo (23) and event (19) are false. Observed 2026-12-07, one call.
- How soon after a Valve patch OpenDota's constants change: unverified. A snapshot taken in between would hold the previous patch's values under the new patch number.

## Past constants from dotaconstants

OpenDota's constants are built in the public repository `odota/dotaconstants`; its git history holds earlier builds of `build/heroes.json`, `items.json`, `abilities.json`, `ability_ids.json` and `hero_abilities.json`, the files OpenDota serves. Read on 2026-12-08, without a token.

- The GitHub API allows 60 requests an hour without a token. Raw files from `raw.githubusercontent.com` do not count against it. Every answer is kept as a blob under `github/dotaconstants/` and read from there the next time.
- 141 commits changed `build/items.json`, from 2017-01-26 to 2026-11-18: two pages of the commits API. The repository is rebuilt now and then, not at every patch: between 2026-03-25 and 2026-09-19 nothing changed it, so 7.41a to 7.41e have no build of their own.
- The last commit before the next patch's release is therefore not a snapshot of a patch. Checked against the stored notes: for 7.41c that commit (2026-05-02) still has Heart of Tarrasque's recipe at 600, where the 7.41c notes raise it to 700; for 7.41d (commit of 2026-07-28) Dagon is still 3,050 with a 1,150 recipe, where the 7.41d notes lower them to 3,000 and 1,100.
- A commit that changed `build/items.json` between a patch's release and the next release does hold that patch's values, as far as checked: Bloodthorn is 6,625 with a 450 recipe in the 7.40 snapshot and 6,400 with 600 in the 7.41 one, as the 7.41 notes say; Dagon is 3,000 with 1,100 and Heart of Tarrasque 5,300 with 800 in the 7.41f one, as the 7.41d and 7.41f notes say; Bloodthorn is 6,250 with 1,350 in the 7.42 one and in OpenDota's 7.42a, as the 7.42 notes say. 71 of the 120 patches have such a commit.
- In the window of each of the eight patches filled, the other four files were changed too (from their own commit lists, one API call each), so the snapshot is one build.
- Files built before May 2024 describe item abilities as `active` and `passive`, not `abilities`. The 2019 items file has 305 items, 135 of them with an active or passive.
- `ability_ids` lines up with the ids in Valve's patch notes: all 400 distinct ability ids in the 7.41, 7.42 and 7.23e notes have a name in the 7.42 build, and twelve checked by hand match their notes.
- No heroes file, OpenDota's or dotaconstants', has id 1961; their highest id is 155.
- Requests on 2026-12-08: 15 to the GitHub API (14 to dotaconstants: commit lists while working out the rule, the full `items.json` history and the four other files' histories; 1 for the odota/core file list) and 56 raw files (40 for the eight snapshots, 6 `items.json` while checking costs, 1 `xp_level.json`, 9 odota/core source files).

## Valve datafeed

Base URL `https://www.dota2.com/datafeed`. The client calls `GET /patchnoteslist?language=english` and `GET /patchnotes?version={v}&language=english`.

- The patch list had 120 patches, from 7.08 to 7.42a, in release order. Observed 2026-12-07.
- `patch_timestamp` is in unix seconds. Observed 2026-12-07.
- The 7.42 notes had 128 heroes, 84 items, 83 neutral items, 24 neutral creeps and 4 general sections. Observed 2026-12-07.
- The 7.42 notes hold 1682 notes. 57 of them are only `<br>`. The tags seen are `<br>`, `<span class="Subtitle">` and `<font color>`. Item titles such as "New Item" use `<span class="New">`. Observed 2026-12-07.
- An item with `ability_id` -1 and `is_general_note: true` is a heading for a group of items. Some have notes of their own. Observed 2026-12-07.
- The neutral creeps list starts with a general entry named `#DOTA_Patch_7_42_General_changes_Title`. The other creeps are named like `npc_dota_neutral_kobold` and have no numeric id. Observed 2026-12-07.
- What the feed answers for a version it does not have: unverified. No listed patch got a 404 or `success: false`. The client treats either as not found.
- Rate limits and terms of use: not checked yet.

### All 120 patch notes documents

All observed 2026-12-07 in the first full `npm run patches:sync`: 121 requests (the list and 120 documents), about one a second, no error, 120 seconds. The 120 documents take 3.4 MB.

- Every document passed the schema. Old and new documents share one shape; later patches add fields (`neutral_items` from 7.23b, `neutral_creeps` from 7.31, `aghanims` on notes from 7.22d, `is_general_note` and `title` on items).
- 7.23 and 7.28 hold no notes. Their documents carry only `patch_website` ("outlanders", "mistwoods") and `patch_website_anchor`: the notes were on a separate page of the Dota 2 site. 7.20, 7.29, 7.31 and 7.33 also carry `patch_website` and do have notes.
- From 7.36 to 7.40c (20 patches) a hero can have `subsections`: one for the innate ability and one per facet. Each has `title`, `style` (`innate`, `hero_facet`, `hero_facet NewFacet` or `hero_facet ReworkedFacet`), `facet` (a key such as `antimage_mana_thirst`, null for the innate ability), `facet_icon`, `facet_color`, and its own `general_notes`, `abilities` and `talent_notes`. There are 942 subsections with 1509 notes. 7.41 and later have none.
- 15 notes in 7.36 sit under a subsection whose title is the text "NO FACET TITLE".
- A hero can have a `title` that is only a label: "Hero Reworked" (7.33), "New Hero?" (7.40). Three creeps in 7.31 have the label "New Neutral Creep". Labels are not stored.
- 54 notes in 7.11, 7.13, 7.13b, 7.16, 7.19b and 7.21 start with the text `General:Default:`. It is kept as it is.
- With subsections read, the 120 documents give 26,282 note rows: 19,973 for heroes, 2,795 for items, 1,380 for neutral items, 1,531 general and 603 for neutral creeps. 1,509 rows sit under a subsection and 1,192 under a facet. The smallest patches with notes are 7.27a (3 rows), 7.26 and 7.13b (4 each).

### Ids in the notes

Observed 2026-12-08 on the stored rows against the 7.42a constants snapshot.

- A hero's notes carry its `hero_id`, the same id as OpenDota's hero constants, except 1961: 62 notes in 8 patches (7.40 to 7.42a) name hero 1961, which no constants file has; their highest id is 155. The notes' text is about Lone Druid's Spirit Bear (2026-12-08).
- An item's or neutral item's notes carry its `ability_id`, which is the item id in OpenDota's item constants. All 395 item ids in the notes are in the 7.42a constants. Checked by hand on 7.41d: 104 is Dagon (a recipe cost note), 188 Smoke of Deceit, 598 Mage Slayer, 1718 Riftshadow Prism (Refract), 1720 Idol of Scree'auk (False Flight).
- An ability note carries Valve's ability id, such as 5004 under Anti-Mage. OpenDota's `abilities` constants are keyed by name (`antimage_blink`) and `hero_abilities` lists names per hero; neither holds the numeric id. `ability_ids` maps the id to the name (5004 to `antimage_blink`); stored since 2026-12-08, see above.

## Not used

- STRATZ: an anonymous GraphQL request returned 403. Observed 2026-12-07.

## Gold and xp reason codes

A parsed player has `gold_reasons` and `xp_reasons`: amounts by a numeric code. The names are not in dotaconstants (no file at the 7.42 build, none in its history; one GitHub API call each, 2026-12-08) nor in OpenDota's server code (odota/core). OpenDota's own site names them, in odota/web `src/lang/en-US.json` (master, read 2026-12-08): gold 0 Other, 1 Death, 2 Buyback, 11 Building, 12 Hero, 13 Creep, 14 Neutrals, 15 Roshan, 17 Bounty Rune, 20 Ward; xp 0 Other, 1 Hero, 2 Creep, 3 Roshan. Valve's published protobufs (SteamDatabase GameTracking-Dota2) carry the field but not the enum. The stored matches also hold gold codes 6, 16 and 21 and xp code 4, which OpenDota does not name; the income tool shows them as numbers.

Requests for this on 2026-12-08: 2 to the GitHub API and 12 raw files (4 that answered 404 while looking in dotaconstants, 4 protobuf files, 2 odota/core files, the en-US file, and one directory listing that answered 404).

## Anthropic API

The review model is called through the official TypeScript SDK (`@anthropic-ai/sdk` 1.18.0) with the Messages API. Prices and model ids are from the claude-api skill's model table, cached 2026-11-03; docs/review.md has the table and the measured costs.

Observed on claude-sonnet-5-5 on 2026-12-08:

- Structured output refuses a schema whose compiled grammar is too large, with a 400 `invalid_request_error`: "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools." An output schema carrying a 15-kind union in each evidence list was refused; one with string ids, no unions and no optional fields was accepted. The structured outputs page names this class of failure "Schema is too complex for compilation" and lists 24 optional parameters and 16 union parameters as the explicit limits.
- Automatic caching works across the turns of a run: the first turn writes the prompt prefix (about 7,000 to 8,300 tokens here) and each later turn reads it back, with a few tokens of uncached input per turn.
- Thinking is on by default; with the default display its blocks come back empty. Between tool calls the model wrote no text. With an output format set, any text it writes would have to be the answer, which may be why; that is a reading, not something the API said.
- A review took 9 to 21 seconds, a question 2 to 18.

## Other facts

- Valve removed Immortal Draft matches (8500 MMR and up) from the public API in March 2025. From news reports, not tested.
- Valve keeps replays for a limited time. No official figure was found. Reports say about 7 to 14 days. Unverified.
