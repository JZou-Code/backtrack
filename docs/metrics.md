# Metrics

The facts `src/metrics` takes from one stored match. Each metric is one small pure function. To change or drop a metric, change its function and this entry, and raise `METRICS_VERSION` in `src/metrics/types.ts` so stored metrics are computed again.

Metrics version: 7. Version 7 treats Captains Draft as an ordered draft and shows another mode's draft for its bans even when its picks do not cover the ten heroes. Version 6 gives a ban outside Captains Mode no side: it was the whole match's. Version 5 adds the draft, pauses, each player's buybacks, runes, disconnects, damage taken and lane positions, the wards and the map image they are drawn on, and decides positions 4 and 5 by lane. Version 4 adds the positions and the radar scores, drops pure components from the major items, measures the winner's deficit as a share of both teams' total, and says why a death count and the death times differ. Version 3 kept the whole per-minute series for the charts, named the players of first blood, and gave each lost tower its tier and lane. Version 2 paired lane players by net worth rank (below); version 1 compared every player with the lane's richest enemy.

## Rules for every metric

- Facts only: numbers, times and differences. No scores and no words such as good or late.
- Every block holds its values or the reason it does not apply.
- Time is game time in seconds. 0 is the horn. Negative times come before the horn, such as a purchase at -89 or first blood at -22. The printed summary writes m:ss.
- A per-minute series (`gold_t`, `xp_t`, `lh_t`, `dn_t`, `radiant_gold_adv`, `radiant_xp_adv`) has one value per minute from 0. Index n is n:00. Checked on 2026-12-07: in all four parsed matches stored, each player's `times` series is exactly n times 60 at index n, and a series has floor(duration / 60) + 1 values.
- `gold_t` is gold earned since the start, not net worth. Its last value is close to GPM times minutes: in match 8855104859 one player has 16,478 at 44:00 against 375 GPM over 44:26.
- Names and costs come from the constants snapshot of the match's own patch; when that patch has none, from the nearest later patch that has one; when no later one has one, from the newest. Never from an earlier patch. `constantsPatch` in the output names the patch used. On 2026-12-08 snapshots exist for 7.23e, 7.38, 7.39, 7.39d, 7.40, 7.41, 7.41f, 7.42 and 7.42a; how they were made and checked is in [data-sources.md](data-sources.md#past-constants-from-dotaconstants). The stored matches use: 5174682823 its own 7.23e; 8855104859 (7.41d) the 7.41f snapshot, because the repository was not rebuilt for 7.41a to 7.41e; the 7.42a matches their own; 1129793132, which has no patch, the newest. Stored metrics are computed again when a snapshot closer to the match's patch is stored later.

## Which blocks apply

| Match | Blocks |
|-------|--------|
| Not parsed (`version` missing) | Basic only. Reason "match not parsed" |
| Not 10 players | Basic only. Reason "not a standard 5v5: N players" |
| A game mode outside the standard list | Basic only. Reason "not a standard 5v5: game mode N (name)" |
| Parsed, 10 players, standard mode | Every block. A block that cannot be worked out for one player says why, and the rest still apply |

The draft is the exception: Valve's match details carry it, so it applies to an unparsed match too (such as the turbo match 9125266122) whenever it covers the ten heroes.

Standard modes are the ones OpenDota's `game_mode` constants mark `balanced: true`, without 0 (unknown), read on 2026-12-07: 1 all pick, 2 captains mode, 3 random draft, 4 single draft, 5 all random, 12 least played, 16 captains draft, 17 balanced draft, 22 ranked all pick. Turbo (23), event (19), ability draft (18), mid only (11), 1v1 (21) and the rest are not.

## Per player

### Basic

- Definition: hero, side, kills, deaths, assists, last hits, denies, GPM, XPM, net worth, level, the six item slots, the three backpack slots, the neutral item, rank tier, and whether the account is public.
- Source: `hero_id`, `player_slot` (0 to 127 Radiant, 128 and up Dire, or `isRadiant`), `kills`, `deaths`, `assists`, `last_hits`, `denies`, `gold_per_min`, `xp_per_min`, `net_worth`, `level`, `item_0` to `item_5`, `backpack_0` to `backpack_2`, `item_neutral`, `rank_tier`, `account_id`.
- Units: counts, gold, xp.
- Limits: the account is public when `account_id` is set and not 4294967295. Item names come from the item ids in the constants; an id the constants do not know prints as "item N". Works on unparsed matches.

### Laning

- Definition: last hits, denies, gold earned and xp at 5:00 and 10:00. The lane and lane role. The enemy players in the same lane. Then a comparison. Each side's lane players are ranked by final net worth, highest first. The player is paired with the enemy of the same rank: the richest against the richest, the next against the next. The pair is this player minus that enemy at 5:00 and 10:00. With it come both sides' lane totals of gold and xp at 10:00.
- Source: `lh_t`, `dn_t`, `gold_t`, `xp_t` at index 5 and 10; `lane` (1 bottom, 2 middle, 3 top, 4 Radiant jungle, 5 Dire jungle), `lane_role` (1 safe, 2 middle, 3 off, 4 jungle), `is_roaming`, `net_worth`.
- Units: counts, gold, xp. Differences are this player minus the opponent; totals are own lane minus enemy lane.
- Limits: lanes are OpenDota's guess from positions. A roaming player is left out of lane groups and gets no comparison. The comparison does not apply when the lane is missing, the player was in the jungle or roaming, no enemy shared the lane, or one side had two or more players more than the other (a 1 against 3 lane). Ranks use final net worth, which finds each lane's core, not net worth at 10:00. Ties go to the lower slot. In a lane one player short (1 against 2, 2 against 3) the ranks are still paired from the top. The player whose rank has no enemy gets no pair, with the reason "no enemy at net worth rank N in the lane", and keeps the lane totals. Output: `rank`, `ownPlayers`, `enemyPlayers`, `pair`, `totalsAt10`.

### Gold and xp at 10, 20 and 30 minutes

- Definition: gold earned and xp at 10:00, 20:00 and 30:00.
- Source: `gold_t`, `xp_t` at index 10, 20, 30.
- Units: gold, xp.
- Limits: a mark after the end of the match says the match ended first.

### Gold and xp series

- Definition: the player's gold earned and xp at every minute, for the curve on the web page.
- Source: `gold_t`, `xp_t`, whole. Index n is n:00.
- Units: gold, xp.
- Limits: gold earned, not net worth. The block does not apply when either series is missing.

### Benchmarks

- Definition: OpenDota's benchmarks, passed through as they are.
- Source: `benchmarks`: for each stat a `raw` value and a `pct` from 0 to 1.
- Units: as OpenDota gives them. `pct` is a fraction from 0 to 1.
- What `pct` is measured against: OpenDota's API documentation says only "Benchmarks of average stat values for a hero". Its source code says more (odota/core, read on 2026-12-08 at tree `ee679da9616425c18caf80cb50cbad9dc18603c0`: `svc/util/buildMatch.ts` `getPlayerBenchmarks`, `svc/counts.ts` `updateBenchmarks`, `svc/util/compute.ts` `isSignificant`, `config.ts`). When OpenDota serves a match, it ranks each player's value among the values of that hero in the matches it took in during the previous 60-minute block (the current block when the previous one is empty), at every rank. Those matches are the share of incoming matches set by `BENCHMARKS_SAMPLE_PERCENT` (100 by default; the value OpenDota runs with is not published) that pass `isSignificant`: a balanced game mode and lobby type, a result, longer than 6 minutes, every player with a hero and at most 9,999 GPM. Turbo matches have sets of their own. So the percentile compares with games of the hour before the match was read here, not with games of the same patch or date: the 2019 match 5174682823 was compared with games of December 2026.
- Limits: OpenDota computes them; this project does not. The web page says this beside the block.

### Major item timings

- Definition: the first purchase time of each major item. An item is major when all of these hold:
  - its cost in the constants is 2,000 or more (`MAJOR_ITEM_MIN_COST`);
  - its key does not start with `recipe_`;
  - its `qual` does not contain `consumable`;
  - it is not `ward_observer`, `ward_sentry` or `ward_dispenser`;
  - it is not a pure component (`isPureComponent`): an item with no components of its own, that some other item is built from, and with no ability of its own (no `abilities` in files built since May 2024, no `active` or `passive` in older ones);
  - the player did not buy, at the same time or later, an item that contains it as a component at any depth (Yasha is left out when Sange and Yasha follows; Blink Dagger when Overwhelming Blink follows).
- Pure components the rule removes, the same seven in every stored snapshot from 7.23e to 7.42a (costs from 7.42a; 7.23e in brackets where it differs): Demon Edge 2,200; Eaglesong 2,800 (3,200); Hyperstone 2,000; Mystic Staff 2,800 (2,700); Reaver 2,800 (3,000); Sacred Relic 3,400 (3,800); Ultimate Orb 2,800 (2,150).
- Kept: Blink Dagger (2,250), which other items are built from but which has an ability of its own; and items with no components that nothing is built from, such as Dagon levels 2 to 5 in the 7.42a file.
- Effect on the stored matches: none with the patch's own constants, because every pure component bought in them was later built into an item (Sacred Relic into Radiance or Nullifier, Reaver into Heart of Tarrasque, and so on). Under the 7.42a constants used before, 5174682823 (7.23e) showed Mystic Staff, Eaglesong and Ultimate Orb as major items, because their 2019 recipes (Shiva's Guard, Ethereal Blade, Manta Style) differ from the 7.42a ones.
- Source: `purchase_log` (`time`, `key`), and `cost`, `qual`, `components`, `abilities`, `active`, `passive` from the items constants.
- Units: seconds of game time; cost in gold.
- Limits: costs come from the match's snapshot as above. The purchase log has assembled items as entries of their own. Purchase keys the constants do not know are listed and not judged. Items that came from the neutral item system are not purchases and do not show.

### Deaths

- Definition: the time of every death, the count before 10:00, counts per 10-minute band to the end of the match, the deaths total, how many times were found, and the difference when they disagree.
- Source: the player's own `deaths_log` when the match has one. Otherwise every other player's `kills_log` entries whose `key` is this hero's unit name, such as `npc_dota_hero_lion`, from the heroes constants. Total from `deaths`.
- Units: seconds of game time; counts.
- Limits: a mismatch is always reported, never hidden, with its kind: `more_in_logs` when the kill logs hold more kills of the hero than the scoreboard has deaths, `fewer_in_logs` when they hold fewer. The page shows every time found and says why the counts differ. A death before the horn counts in the first band. A death logged after the last second of the match counts in the last band.

#### Why the counts differ: observed and inferred

Checked on 2026-12-08 against the stored blobs; no OpenDota call was needed.

Observed:

- Wraith King in 8855104859 has 12 deaths on the scoreboard and 17 kill entries in the other players' `kills_log` (268, 309, 402, 449, 676, 711, 816, 1335, 1397, 1502, 1569, 2053, 2065, 2222, 2311, 2509, 2583 s). His `killed_by` also sums to 17.
- The 5 extra entries are kills nobody was credited with. Dire's `kills_log` holds 42 entries against 37 scoreboard kills; Radiant's holds 38 against 38. Per killer: Shadow Fiend 20 entries for 18 kills (8 of them Wraith King), Invoker 3 for 2 (2 of them Wraith King), Rubick 14 for 12 (6 of them Wraith King). Phoenix and Centaur have as many entries as kills.
- The teamfight death counts count the same events as `kills_log`: the fight from 2028 to 2089 s gives Wraith King 2 deaths, at 2053 and 2065.
- At 2053 s Wraith King was killed again 12 seconds later, at 2065, with no buyback between them (his buybacks are at 2088 and 2611). No respawn at minute 34 is that short, so the 2053 entry is a death he came back from. The entries at 2065 and 2583 are real deaths: each is followed by a buyback.
- His skill build (`ability_upgrades_arr`) takes the ultimate, ability 5089 (`skeleton_king_reincarnation` in ability_ids), as the sixth point, at level 6. Level 6 takes 2,440 xp (`xp_level.json` of the same dotaconstants commit as the 7.41f snapshot) and his `xp_t` passes it between 10:00 (2,330) and 11:00 (2,745), so the four entries before 600 s come before he had it.
- `ability_uses` holds no Reincarnation; `life_state` is a total of seconds per state (alive 2,274, dying 51, dead 343), not a timeline; there is no `deaths_log`.
- Aegis: three windows where the Aegis holder (`CHAT_MESSAGE_AEGIS`) has a kill entry within 5 minutes of the pickup: Shadow Fiend in 8855104859 (pickup 1185 s, entry 1414 s) and Troll Warlord in 5174682823 (pickups 1250 and 1839 s, entries 1347 and 2022 s). In all three the holder's entries equal the scoreboard deaths (8 and 8), and each killing side's entries equal its kills.
- Fewer entries than deaths: every case in the five parsed standard matches, 7 players, has as many killers in `killed_by` that are not heroes as it has missing entries: Treant Protector in 5174682823 (a Dire melee creep), Outworld Devourer in 8855104859 (the fountain), Timbersaw in 9124792639 (an ice shaman neutral), Dazzle in 9124853730 (a Radiant ranged creep), and Chaos Knight, Riki and Ancient Apparition in 9126974930 (a flagbearer creep; a tier 2 tower and the fountain; a neutral). 9125267501 (the event game) has no `kills_log` at all.

Inferred, not shown by the data:

- That the extra entries are Reincarnation. The total of 5 matches the uncounted kills exactly, and one entry (2053) can only be a death he came back from, but the data does not name the other four. Several sets of four fit the killers' extra entries, so the page cannot mark which times were not deaths. It shows all 17 and says that 5 of them are kills Wraith King came back from.
- That an Aegis death does not add an entry. In the three windows no extra entry appears, but the data does not say whether the Aegis was used in those deaths at all (OpenDota logs the pickup, not the use or expiry).

## Per match

### Net worth lead and xp lead

- Definition: the lead at every minute (`series`). For Radiant and for Dire, the largest lead and its minute. The lead at 10:00, 20:00 and 30:00. The largest change of the lead between two minutes at most 5 minutes apart. For the winner: the worst deficit and its minute; the worst deficit as a share of both teams' total at that minute (`worstShare`), from 10:00 on; and whether that share is more than 10% (`WINNER_DEFICIT_RULE`: `WINNER_DEFICIT_SHARE` 0.1 from `WINNER_DEFICIT_FROM_MINUTE` 10, in `src/metrics/team.ts`).
- Both teams' total at a minute: the sum of all ten players' `gold_t` for the net worth lead (gold earned, the closest per-minute total in the data to both teams' net worth) and of their `xp_t` for the xp lead (`teamTotals` in `src/metrics/compute.ts`).
- Why a share and why from 10:00: 3,000 behind matters more at 12:00 than at 40:00, and a share scales with the game by itself. Before 10:00 the totals are small, so any small lead is a large share: on the stored matches the winner's worst share before 10:00 reaches 17% (9124792639 at 1:00, 2,152 gold being 4.5% later) and 18% (9126974930 at 1:00, 428 gold), which would flag games that were even.
- Source: `radiant_gold_adv` and `radiant_xp_adv`, one value per minute, positive when Radiant is ahead; `gold_t` and `xp_t` of every player.
- Units: gold or xp; minutes as n:00; the share as a fraction.
- Limits: ties keep the earliest minute. A share equal to 10% is not more than it. When a player has no `gold_t` or `xp_t`, the totals are not in the data and nothing is flagged.

What the rule flags on the stored parsed matches, against the flat 5,000 it replaces:

| Match | Lead | Winner's worst deficit | Worst share from 10:00 | Flat 5,000 | 10% from 10:00 |
|-------|------|-----------------------|------------------------|------------|----------------|
| 5174682823 | net worth | 2,945 at 21:00 | 3.9% at 21:00 | no | no |
| 5174682823 | xp | 7,104 at 21:00 | 8.1% at 21:00 | yes | no |
| 8855104859 | net worth | 9,437 at 19:00 | 14.3% at 19:00 | yes | yes |
| 8855104859 | xp | 11,886 at 19:00 | 18.5% at 15:00 | yes | yes |
| 9124792639 | net worth | 2,152 at 14:00 | 4.5% at 14:00 | no | no |
| 9124792639 | xp | 233 at 6:00 | never behind | no | no |
| 9124853730 | net worth | 770 at 13:00 | 1.7% at 13:00 | no | no |
| 9124853730 | xp | 2,026 at 14:00 | 3.6% at 13:00 | no | no |
| 9126974930 | net worth | 428 at 1:00 | never behind | no | no |
| 9126974930 | xp | 229 at 1:00 | never behind | no | no |

It flags one game of five, the same as before for net worth; for xp it no longer flags 5174682823, where 7,104 behind was 8% of the experience in the game at 21:00.

### Positions

- Definition: positions 1 to 5 for each team (`teamPositions` in `src/metrics/positions.ts`), then Radiant position N beside Dire position N with net worth, final experience and K/D/A, and the differences Radiant minus Dire. The rule, per team:
  1. Position 1 is the richest player (final net worth) whose lane role is safe lane (`lane_role` 1); position 2 the richest middle player (2); position 3 the richest off lane player (3).
  2. A roaming player (`is_roaming`) and a jungle player (`lane_role` 4) are never 1, 2 or 3.
  3. Of the two players left, the one in the off lane is 4 and the one in the safe lane is 5, as is the usual convention. A roaming or jungle player is 4 when the other is in the safe lane.
  4. When the lanes do not tell the two apart (both in the same lane, both roaming or in the jungle, one in the middle, or off lane beside roaming), or a core lane had no one so more than two positions are open, the players left fill the open positions by net worth, highest first.
  5. Ties in net worth go to the lower player slot.
- Each player carries how the position was decided (`basis`): safe lane, middle, off lane (the richest of that lane, 1 to 3); support off lane, support roaming, support safe lane (4 and 5 by lane); net worth (the fallback). The page says "by net worth, as the lanes do not tell" for the fallback.
- K/D/A ratio for the bar: (kills + assists) / deaths, with 1 for 0 deaths.
- Source: `lane_role`, `is_roaming`, `net_worth`, `kills`, `deaths`, `assists`, the last value of `xp_t`.
- Units: gold, xp, counts.
- Limits: does not apply, with the reason, when a side does not have five players (such as the 4-player event game 9125267501), when the match is not parsed, or when any player has no lane role. Lane roles are OpenDota's guess from positions in the first minutes, so a carry who jungled is not position 1; the richest safe lane player is, even when that is a support. Positions 4 and 5 on the stored matches, version 4 (net worth) against version 5 (lanes):

| Match | Side | Version 4 | Version 5 |
|-------|------|-----------|-----------|
| 8855104859 | Radiant | 4 Ring Master, 5 Lion | 4 Lion (off lane), 5 Ring Master (safe lane) |
| 8855104859 | Dire | 4 Phoenix, 5 Invoker | 4 Invoker (off lane), 5 Phoenix (safe lane) |
| 5174682823 | Radiant | 4 Treant Protector, 5 Disruptor | the same, now by lane |
| 5174682823 | Dire | 4 Winter Wyvern, 5 Snapfire | 4 Snapfire (off lane), 5 Winter Wyvern (safe lane) |
| 9124792639 | Radiant | 4 Windranger, 5 Witch Doctor | the same, now by lane |
| 9124792639 | Dire | 4 Winter Wyvern, 5 Ring Master | the same, by net worth: off lane beside roaming |
| 9124853730 | Radiant | 4 Mirana, 5 Muerta | the same, by net worth: a second middle player beside a roamer |
| 9124853730 | Dire | 4 Dazzle, 5 Bounty Hunter | the same, by net worth: both roaming |
| 9126974930 | both | 4 Grimstroke and Tusk, 5 Dazzle and Ancient Apparition | the same, now by lane |

### Draft

- Definition: every pick and ban OpenDota lists (`draftMetrics`, `src/metrics/draft.ts`), with the hero, and for a pick whether a player of that side played the hero. A pick has the side that picked it (team 0 is Radiant). In an ordered draft a ban has the side that banned it; in any other mode a ban has no side (`side: null`): it was the match's ban, closed to both teams, and OpenDota's `team` on it is not documented (data-sources.md), so it is not used.
- Ordered drafts (`order: sequence`): Captains Mode (2) and Captains Draft (16). The page draws these as a board in draft order. Every other mode is `order: listed`: OpenDota lists the picks and then the bans, the order is not shown, and the page has no draft section: the bans are one line in the match header, under each team's heroes.
- Applies: an ordered draft when its picks cover the ten heroes played; any other mode whenever OpenDota lists picks or bans. Does not apply, with the reason, when OpenDota lists nothing or a team is not 0 or 1.

What `picks_bans` holds by mode, from real matches looked up on 2026-12-11 (OpenDota's explorer for recent public matches of each mode, then the match itself) and the stored matches:

| Mode | Matches checked | `picks_bans` | Picks | Bans | Order and team | Shown as |
|------|-----------------|--------------|-------|------|----------------|----------|
| Captains Mode (2) | 9124853730, 9124792639 | yes, 24 entries | 10 | 14 | observed: 7 bans, 2 picks, 3 bans, 6 picks, 4 bans, 2 picks, each with its team | board |
| Captains Draft (16) | 9133317888, 9133122890 (practice lobbies) | yes, 16 entries | 10 | 6 | observed: 6 bans alternating between the teams, then 10 picks in turns (1, 2, 2, 2, 2, 1), the same in both | board |
| Ranked All Pick (22) | 8855104859, 9126974930, 9133430442, 9133414216; 5174682823 (2019) | yes | 10 (11 in 9126974930); 0 in 2019 | 8, 8, 7, 2; 2 in 2019 | picks first, bans after; the bans' `team` splits unevenly (5 and 3, 5 and 2, 2 and 0) and is not documented | ban line in the header |
| Turbo (23) | 9125266122, 9133437213, 9133437066 | yes | 10, 9, 9 | 0 | picks only; a turbo match can list nine picks for ten heroes | nothing |
| Random Draft (3) | 9133375795, 9133368866 | yes | 10, 12 | 0 | picks only; the pool the players chose from is not in the data, and nothing has `is_pick` false | nothing |
| Single Draft (4) | 9133428990, 9133414788 | absent | | | | nothing |
| Ability Draft (18) | 9133381902, 9133372819 | absent | | | | nothing |
| All Pick (1), private lobby | 9132679887, 9132426197 | absent | | | | nothing |
| All Pick (1), with bots | 9133448831, 9133445388 | absent | | | | nothing |
| 1v1 Mid (21) | 9133250681 | absent | | | | nothing |
| Event (19) | 9125267501 | empty | | | | nothing |

Not checked: All Pick in a public lobby, All Random (5), All Random Death Match (20), Least Played (12) and Mutation. No recent public match of these was found (the explorer timed out or had none). They get the general rule: a listed draft shows its bans in the header, and no draft or no bans shows nothing. A Captains Mode or Captains Draft match whose draft does not apply says why under the Draft heading. No mode has a special case beyond the two ordered drafts.

- Not played: 9126974930 lists 11 picks; Witch Doctor was picked by Radiant and not played. Such a pick is kept and marked: on the board in an ordered draft, and in the model's context in any mode. Outside an ordered draft the page does not show it.
- Source: `picks_bans` (`order`, `team`, `is_pick`, `hero_id`), the players' `hero_id`.

### Pauses

- Definition: when each pause began and how long it lasted, and the total (`pauseMetrics`, `src/metrics/events.ts`).
- Source: `pauses` (`time`, `duration`). The parser records a pause only for replays from patch 7.32e on; game time stops while paused, so the times before and after a pause are the game clock.
- Limits: does not apply when the parse has no `pauses` field (5174682823). On the stored matches: 8855104859 three pauses, 1:04 in all, the longest 54 s at 27:56; 9124853730 one of 1:22 at 15:00; 9124792639 two, 58 s in all; 9126974930 none.
- The page notes a game whose pauses add up to a minute or more.

### Per player: buybacks, runes, disconnects

- Buybacks: the game time of each, from `buyback_log`. On every stored parsed match the log has exactly `buyback_count` entries for every player.
- Runes: each rune picked up, from `runes_log` (`key` is a string in current parses and a number in older ones), named as OpenDota names the codes: 0 Double Damage, 1 Haste, 2 Illusion, 3 Invisibility, 4 Regeneration, 5 Bounty, 6 Arcane, 7 Water, 8 Wisdom, 9 Shield. A bottled rune is a different chat event the parser does not record, so it is missing. How the names were checked: data-sources.md.
- Disconnects: from `connection_log`, which holds only "disconnect" (the game's "disconnected, waiting for reconnect") and "reconnect". Each disconnect runs to the next reconnect, or to the end of the game; a reconnect with nothing before it is left out (9124853730 logs a reconnect for all five Radiant players at the 15:00 pause). `secondsDisconnected` counts game time after the horn only, so time in a pause does not count. The page notes a player away for a minute or more; no stored match has one.

### Per player: damage taken

- Definition: every damage the hero took (`damageTakenMetrics`, `src/metrics/damage-taken.ts`) and its split by source: enemy heroes (and each enemy hero), allied heroes, the hero's own name (abilities and items that cost health, such as Armlet of Mordiggian, Double Edge or Sun Ray; for Meepo the clones share the name), towers and fountain, lane and siege creeps, neutrals, Roshan and Tormentors, and other units (summons, event units, `dota_unknown`). The parts add up to the total.
- Source: `damage_taken`, keyed by the source's unit name; hero unit names from the constants.
- Checked on the stored matches: each hero's `damage_taken` from an enemy equals that enemy's `damage` to it, in every pair; and a hero's damage to enemy heroes summed from the combat log equals Valve's own `hero_damage` counter to within 8 points for every player. So the values are after armour and resistances, and an illusion's damage is credited to its hero.
- Limits: does not apply without `damage_taken` or when a hero's unit name is not in the constants.

### Wards and the map

- Map image: OpenDota's own map images (odota/web `DotaMap.tsx`), served by jsDelivr from a pinned commit of that repository, never copied here. `map` applies only for patches whose image was checked: 7.40 to 7.42a use `detailed_740.jpg`. Every other patch gets "no map image has been checked for patch N", 7.23e included (below).
- Coordinates: map cells of 128 world units, x from the left and y from the bottom, about 64 to 192. Drawn with OpenDota's transform: across x - 64, down 127 - (y - 64), over 127 cells that the square image fills.
- How the 7.40 image was checked: every player's lane positions of 8855104859, 9124853730 and 9124792639 drawn over it with that transform run along the image's three lanes, mid on the diagonal, and gather at both bases; the most sampled cell of Lion (8855104859, Radiant) is (76, 76), the Radiant fountain, where heroes stand before the horn. The wards fall on high ground, cliff edges and river crossings. The 2019 match's positions (parse version 21) come only on even cells and fill whole areas, so the 7.23 image was not counted as checked.
- Wards (`wardMetrics`, `src/metrics/map.ts`): every observer and sentry placed, from `obs_log` and `sen_log`, paired with its end in `obs_left_log` and `sen_left_log` by `ehandle`. The parser names an attacker on every end, a ward that timed out included, so a ward that lasted its full lifetime ran out and one that ended sooner was destroyed. Lifetimes from the stored matches of the range: observers 360 s, sentries 420 s (the timed-out ends sit at 360 or 361 and 420 or 421). A ward with no end in the log is drawn for its lifetime ("not logged"), or to the end of the game when that comes first ("game end").
- Lane positions (`lanePositions`): `lane_pos`, one sample a second per player up to 10:00, counted from before the horn (690 samples each on the stored matches). Applies where the map applies.

### Radar scores

- Definition: six scores from 0 to 100 for each of the ten players (`radarMetrics` in `src/metrics/radar.ts`), each against the best of the ten in this match:
  - Farm: net worth, over the highest net worth.
  - Damage: `hero_damage`, over the highest.
  - Push: `tower_damage`, over the highest.
  - Fight: (kills + assists) / the team's kills, over the highest. 0 when the team has no kills.
  - Survival: (fewest deaths + 1) / (own deaths + 1). 100 for the fewest deaths; 4 deaths against a best of 0 gives 20.
  - Support: four parts, `hero_healing`, wards placed (`obs_placed` + `sen_placed`), `camps_stacked` and `stuns` (seconds), each over the highest of the ten; the average over the parts someone in the match did at all; then over the highest average. Parsed matches only.
- Scores are rounded to whole numbers. The raw values are kept beside them for the table on the page.
- Defaults for the page: each side's position 1; when positions do not apply, its richest middle player; else its richest player.
- Source: `net_worth`, `hero_damage`, `tower_damage`, `kills`, `assists`, `deaths`, `hero_healing`, `obs_placed`, `sen_placed`, `camps_stacked`, `stuns`.
- Limits: within this match only, so 100 is the best of these ten players, not a good value in general. An axis a player has no value for is left out for everyone, with the reason (`missing`). The chart needs ten players, a standard mode and at least five axes (`RADAR_MIN_AXES`): an unparsed standard match with damage data shows five axes without Support; 1129793132, whose data has no damage, does not apply. Turbo and event games do not apply, as for the other blocks.

### Teamfights

- Definition: how many teamfights OpenDota found, and for each its start, its end, the deaths of each side and the gold and xp each side gained during it.
- Source: `teamfights`: `start`, `end`, and for each player in match order `deaths`, `gold_delta`, `xp_delta`.
- Units: seconds of game time; counts; gold; xp.
- Limits: OpenDota decides what a teamfight is. Gold and xp are what each side earned in that window, not what was lost. When a player lacks a delta, that side's gold or xp is not in the data. A match with no teamfights gives a count of 0.

### Objectives

- Definition: the first blood time, the killer and the victim, and the killer's side. The times each side lost a tower, each with its tier (1 to 4) and lane (top, middle, bottom, or none for the tier 4 towers at the base). The times each side killed Roshan.
- Source: `objectives`: `CHAT_MESSAGE_FIRSTBLOOD` with `player_slot` (the killer) and `victim_player_slot`; `building_kill` with a `key` of `npc_dota_goodguys_tower...` (a Radiant tower) or `npc_dota_badguys_tower...` (a Dire tower), whose rest gives the tier and lane, such as `tower1_bot`; `CHAT_MESSAGE_ROSHAN_KILL` with `team` 2 (Radiant) or 3 (Dire). The match's `first_blood_time` is shown beside the first blood time.
- Units: seconds of game time.
- Limits: `first_blood_time` is 0 when first blood came before the horn, while the objectives hold the real time (-22 in 8855104859, -47 in 9124853730). Left out: barracks, the Ancient and other buildings; who destroyed each tower (a denied tower counts as lost); Aegis pickups; Tormentor kills; courier kills.
