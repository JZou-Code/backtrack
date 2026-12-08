import type { Evidence, PatchNoteView, Position, RadarAxis } from '@backtrack/shared';
import type { DeathMismatch, PlayerMetrics } from '@backtrack/shared';
import { z } from 'zod';
import {
  capRows,
  clock,
  heroOfUnit,
  plain,
  resolvePlayer,
  sideName,
  sideOfSlot,
  slotOfUnit,
  ToolInputError,
  type ResolvedPlayer,
  type ToolData,
  type ToolPlayer,
} from './data.ts';
import { ORDER_NAMES } from './orders.ts';
import { reasonName } from './reasons.ts';

// What a tool hands back: shaped data for the model, and the references the answer may cite.
export interface ToolOutput {
  result: Record<string, unknown>;
  evidence: Evidence[];
}

export interface ToolDefinition<I = unknown> {
  name: string;
  // Written for the model: what the tool answers and when to use it.
  description: string;
  input: z.ZodType<I>;
  run(input: I, data: ToolData): ToolOutput;
  // The line shown under an answer, such as "item purchases of Wraith King".
  label(input: I, data: ToolData): string;
}

const player = z
  .union([z.int().min(0).max(255), z.string().min(1).max(40)])
  .describe(
    'A player slot (0 to 4 Radiant, 128 to 132 Dire) or a hero name such as "Wraith King".',
  );
const minute = z.int().min(0).max(240);

function heroLabel(data: ToolData, reference: string | number): string {
  try {
    return resolvePlayer(data, reference).heroName;
  } catch {
    return String(reference);
  }
}

function lastMinute(data: ToolData): number {
  return Math.floor(data.match.duration / 60);
}

function range(from: number | undefined, to: number | undefined, data: ToolData): [number, number] {
  const last = lastMinute(data);
  const start = Math.max(0, Math.min(from ?? 0, last));
  const end = Math.max(start, Math.min(to ?? last, last));
  return [start, end];
}

function rangeLabel(from: number | undefined, to: number | undefined, data: ToolData): string {
  const [start, end] = range(from, to, data);
  return `${start}:00 to ${end}:00`;
}

// The opponent to compare with: the lane pair when the metrics have one, else the same position.
function opponentOf(data: ToolData, who: ResolvedPlayer): ResolvedPlayer | null {
  const laning = who.metrics.laning;
  if (
    laning.applies &&
    laning.value.comparison.applies &&
    laning.value.comparison.value.pair.applies
  ) {
    return resolvePlayer(data, laning.value.comparison.value.pair.value.opponent.playerSlot);
  }
  const positions = data.metrics.positions;
  if (!positions.applies) return null;
  for (const pair of positions.value.pairs) {
    if (pair.radiant.playerSlot === who.slot) return resolvePlayer(data, pair.dire.playerSlot);
    if (pair.dire.playerSlot === who.slot) return resolvePlayer(data, pair.radiant.playerSlot);
  }
  return null;
}

function positionOf(data: ToolData, slot: number): Position | null {
  if (!data.metrics.positions.applies) return null;
  const pair = data.metrics.positions.value.pairs.find(
    (p) => p.radiant.playerSlot === slot || p.dire.playerSlot === slot,
  );
  return pair?.position ?? null;
}

function seriesAt(raw: ToolPlayer, minute: number) {
  return {
    gold: raw.gold_t?.[minute] ?? null,
    xp: raw.xp_t?.[minute] ?? null,
    lastHits: raw.lh_t?.[minute] ?? null,
    denies: raw.dn_t?.[minute] ?? null,
  };
}

const playerTimeline: ToolDefinition<{
  player: string | number;
  from_minute?: number;
  to_minute?: number;
  step?: number;
}> = {
  name: 'player_timeline',
  description:
    "One player's gold earned, experience, last hits and denies minute by minute over a range, beside the lane opponent (or the enemy of the same position when there is no lane pair). Use it to see when a player fell behind or pulled ahead. Gold is gold earned since the start, not net worth.",
  input: z.object({
    player,
    from_minute: minute.optional(),
    to_minute: minute.optional(),
    step: z.int().min(1).max(10).optional().describe('Minutes between rows. Default 1.'),
  }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const other = opponentOf(data, who);
    const [from, to] = range(input.from_minute, input.to_minute, data);
    let step = input.step ?? 1;
    // At most 31 rows: a longer range is read at a wider step, and the result says so.
    const widened = Math.ceil((to - from) / 30);
    const note = widened > step ? `step widened to ${widened} minutes to keep 31 rows` : null;
    step = Math.max(step, widened);
    const rows = [];
    for (let m = from; m <= to; m += step) {
      rows.push({
        minute: m,
        own: seriesAt(who.raw, m),
        opponent: other === null ? null : seriesAt(other.raw, m),
      });
    }
    return {
      result: {
        player: { slot: who.slot, hero: who.heroName, side: sideName(sideOfSlot(who.slot)) },
        opponent:
          other === null
            ? null
            : { slot: other.slot, hero: other.heroName, side: sideName(sideOfSlot(other.slot)) },
        rows,
        note,
      },
      evidence: who.metrics.series.applies
        ? [
            {
              kind: 'player_series',
              playerSlot: who.slot,
              fromMinute: from,
              toMinute: Math.max(from, Math.min(to, who.metrics.series.value.gold.length - 1)),
              label: `${who.heroName} ${from}:00 to ${to}:00`.slice(0, 60),
            },
          ]
        : [],
    };
  },
  label: (input, data) =>
    `gold and experience of ${heroLabel(data, input.player)}, ${rangeLabel(input.from_minute, input.to_minute, data)}`,
};

const itemPurchases: ToolDefinition<{
  player: string | number;
  from_minute?: number;
  to_minute?: number;
  major_only?: boolean;
}> = {
  name: 'item_purchases',
  description:
    "A player's purchases with game time and cost from the constants of this match's patch (or the nearest later snapshot, named in the result). Major items are those of 2,000 gold or more that are not components and were not built into a later item; only major items can be cited.",
  input: z.object({
    player,
    from_minute: minute.optional(),
    to_minute: minute.optional(),
    major_only: z.boolean().optional(),
  }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const [from, to] = range(input.from_minute, input.to_minute, data);
    const major = new Map(
      (who.metrics.itemTimings.applies ? who.metrics.itemTimings.value.items : []).map((i) => [
        i.key,
        i.time,
      ]),
    );
    const purchases = (who.raw.purchase_log ?? [])
      .filter((p) => p.time >= from * 60 - (from === 0 ? 120 : 0) && p.time <= to * 60 + 59)
      .map((p) => {
        const item = data.constants.itemsByKey.get(p.key);
        const isMajor = major.get(p.key) === p.time;
        return {
          time: clock(p.time),
          seconds: p.time,
          key: p.key,
          name: item?.name ?? p.key,
          cost: item?.cost ?? null,
          major: isMajor,
        };
      })
      .filter((p) => input.major_only !== true || p.major);
    const { rows, cut } = capRows(purchases, 50, 'purchases');
    return {
      result: {
        player: who.heroName,
        constantsPatch: data.constantsPatch,
        matchPatch: data.matchPatch,
        purchases: rows,
        cut,
      },
      evidence: rows
        .filter((p) => p.major)
        .map((p) => ({
          kind: 'item_purchase' as const,
          playerSlot: who.slot,
          itemKey: p.key,
          time: p.seconds,
          label: `${p.name} ${p.time}`.slice(0, 60),
        })),
    };
  },
  label: (input, data) => `item purchases of ${heroLabel(data, input.player)}`,
};

function fightAt(data: ToolData, time: number): number | null {
  const fights = data.metrics.teamfights.applies ? data.metrics.teamfights.value.fights : [];
  const index = fights.findIndex((f) => time >= f.start && time <= f.end + 5);
  return index < 0 ? null : index;
}

const deaths: ToolDefinition<{ player: string | number }> = {
  name: 'deaths',
  description:
    "A player's death times, who killed them when the killer was a hero, and whether each death fell inside a teamfight. The times come from the other players' kill logs, which list kills by heroes; the result says when that count differs from the scoreboard and why.",
  input: z.object({ player }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const block = who.metrics.deaths;
    if (!block.applies) {
      return { result: { player: who.heroName, notAvailable: block.reason }, evidence: [] };
    }
    const killers = new Map<number, string>();
    if (who.unitName !== null) {
      for (const other of data.match.players) {
        for (const entry of other.kills_log ?? []) {
          if (entry.key === who.unitName) {
            killers.set(
              entry.time,
              data.metrics.players.find((p) => p.playerSlot === other.player_slot)?.heroName ??
                `slot ${other.player_slot}`,
            );
          }
        }
      }
    }
    const nonHero = Object.entries(who.raw.killed_by ?? {})
      .filter(([unit]) => heroOfUnit(data, unit) === null)
      .map(([unit, n]) => ({ unit: plain(unit, 60), count: n }));
    const rows = block.value.times.map((time) => {
      const fight = fightAt(data, time);
      return {
        time: clock(time),
        seconds: time,
        killer: killers.get(time) ?? null,
        teamfight: fight,
      };
    });
    const { rows: shown, cut } = capRows(rows, 30, 'deaths');
    const mismatch = block.value.mismatch;
    return {
      result: {
        player: who.heroName,
        scoreboardDeaths: block.value.total,
        timesFound: block.value.found,
        deaths: shown,
        killedByUnitsThatAreNotHeroes: nonHero,
        caveat: deathsCaveat(mismatch),
        cut,
      },
      evidence: shown.map((d) => ({
        kind: 'death' as const,
        playerSlot: who.slot,
        time: d.seconds,
        label: `${who.heroName} death ${d.time}`.slice(0, 60),
      })),
    };
  },
  label: (input, data) => `deaths of ${heroLabel(data, input.player)}`,
};

// Why the death times and the scoreboard disagree, in words the model can pass on.
export function deathsCaveat(mismatch: DeathMismatch | null): string | null {
  if (mismatch === null) return null;
  return mismatch.kind === 'more_in_logs'
    ? `The kill logs hold ${mismatch.found} kills of this hero against ${mismatch.total} scoreboard deaths: ${mismatch.difference} are kills it came back from (such as Reincarnation or Aegis), which the scoreboard does not count. The data does not say which.`
    : `Only ${mismatch.found} of ${mismatch.total} deaths were kills by heroes; the others were by creeps, towers, neutrals or the fountain and have no time here.`;
}

function topEntries(record: Record<string, number> | null | undefined, n: number) {
  return Object.entries(record ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}

function abilityName(data: ToolData, key: string): string {
  if (key === 'null') return 'attacks';
  const ability = data.values?.abilities[key];
  if (typeof ability === 'object' && ability !== null && 'dname' in ability) {
    const name = (ability as { dname?: unknown }).dname;
    if (typeof name === 'string' && name !== '') return plain(name, 60);
  }
  const item = data.constants.itemsByKey.get(key);
  return item?.name ?? plain(key, 60);
}

const teamfights: ToolDefinition<{ from_minute?: number; to_minute?: number; index?: number }> = {
  name: 'teamfights',
  description:
    'The teamfights OpenDota found, within a range of minutes: start, end, deaths and gold gained by each side. With index, one fight in detail: each player who took part, with damage, healing, deaths, gold and experience change, buybacks, and the abilities and items they used.',
  input: z.object({
    from_minute: minute.optional(),
    to_minute: minute.optional(),
    index: z.int().min(0).max(200).optional().describe('One fight by its index in the list.'),
  }),
  run(input, data) {
    const fights = data.metrics.teamfights.applies ? data.metrics.teamfights.value.fights : [];
    if (input.index !== undefined) {
      const fight = fights[input.index];
      const raw = data.match.teamfights?.[input.index];
      if (fight === undefined || raw === undefined) {
        throw new ToolInputError(
          `there is no teamfight ${input.index}; there are ${fights.length}, indexed from 0.`,
        );
      }
      const players = (raw.players ?? [])
        .map((p, i) => {
          const m = data.metrics.players[i];
          if (m === undefined) return null;
          const took =
            (p.deaths ?? 0) > 0 ||
            (p.damage ?? 0) > 0 ||
            Object.keys(p.ability_uses ?? {}).length > 0;
          if (!took) return null;
          return {
            slot: m.playerSlot,
            hero: m.heroName,
            side: sideName(m.side),
            damage: p.damage ?? null,
            healing: p.healing ?? null,
            deaths: p.deaths ?? 0,
            goldChange: p.gold_delta ?? null,
            xpChange: p.xp_delta ?? null,
            buybacks: p.buybacks ?? 0,
            abilitiesUsed: topEntries(p.ability_uses, 5).map(([k, n]) => ({
              name: abilityName(data, k),
              count: n,
            })),
            itemsUsed: topEntries(p.item_uses, 5).map(([k, n]) => ({
              name: abilityName(data, k),
              count: n,
            })),
          };
        })
        .filter((p) => p !== null);
      return {
        result: {
          index: input.index,
          start: clock(fight.start),
          end: clock(fight.end),
          deaths: fight.deaths,
          goldGained: fight.gold,
          players,
        },
        evidence: [
          {
            kind: 'teamfight',
            index: input.index,
            start: fight.start,
            label: `Fight at ${clock(fight.start)}`,
          },
        ],
      };
    }
    const [from, to] = range(input.from_minute, input.to_minute, data);
    const listed = fights
      .map((f, index) => ({ f, index }))
      .filter(({ f }) => f.start >= from * 60 && f.start <= to * 60 + 59)
      .map(({ f, index }) => ({
        index,
        start: clock(f.start),
        startSeconds: f.start,
        end: clock(f.end),
        deaths: f.deaths,
        goldGained: f.gold,
      }));
    const { rows, cut } = capRows(listed, 30, 'teamfights');
    return {
      result: { range: `${from}:00 to ${to}:00`, teamfights: rows, cut },
      evidence: rows.map((r) => ({
        kind: 'teamfight' as const,
        index: r.index,
        start: r.startSeconds,
        label: `Fight at ${r.start}`,
      })),
    };
  },
  label: (input, data) =>
    input.index !== undefined
      ? `teamfight ${input.index} in detail`
      : `teamfights ${rangeLabel(input.from_minute, input.to_minute, data)}`,
};

function objectiveKey(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const objectives: ToolDefinition<{ from_minute?: number; to_minute?: number }> = {
  name: 'objectives',
  description:
    'Towers, barracks, Roshan kills, Aegis pickups and Tormentor kills with time and side, within a range of minutes, and first blood. Barracks, Aegis and Tormentor can be cited but have no marker on the page.',
  input: z.object({ from_minute: minute.optional(), to_minute: minute.optional() }),
  run(input, data) {
    const [from, to] = range(input.from_minute, input.to_minute, data);
    // From 0, events before the horn count too.
    const inRange = (t: number) => t >= (from === 0 ? -600 : from * 60) && t <= to * 60 + 59;
    const events: { time: string; seconds: number; what: string; evidence: Evidence }[] = [];
    if (data.metrics.objectives.applies) {
      const { firstBlood, towersLost, roshanKills } = data.metrics.objectives.value;
      if (firstBlood !== null && firstBlood.side !== null && inRange(firstBlood.time)) {
        events.push({
          time: clock(firstBlood.time),
          seconds: firstBlood.time,
          what: `first blood for ${sideName(firstBlood.side)}${firstBlood.killer === null || firstBlood.victim === null ? '' : `: ${firstBlood.killer.heroName} killed ${firstBlood.victim.heroName}`}`,
          evidence: {
            kind: 'objective',
            objective: 'first_blood',
            side: firstBlood.side,
            time: firstBlood.time,
            label: `First blood ${clock(firstBlood.time)}`,
          },
        });
      }
      for (const side of ['radiant', 'dire'] as const) {
        for (const tower of towersLost[side]) {
          if (!inRange(tower.time)) continue;
          events.push({
            time: clock(tower.time),
            seconds: tower.time,
            what: `${sideName(side)} lost a ${[tower.tier === null ? null : `tier ${tower.tier}`, tower.lane].filter(Boolean).join(' ')} tower`,
            evidence: {
              kind: 'objective',
              objective: 'tower',
              side,
              time: tower.time,
              label: `${sideName(side)} tower lost ${clock(tower.time)}`,
            },
          });
        }
        for (const time of roshanKills[side]) {
          if (!inRange(time)) continue;
          events.push({
            time: clock(time),
            seconds: time,
            what: `${sideName(side)} killed Roshan`,
            evidence: {
              kind: 'objective',
              objective: 'roshan',
              side,
              time,
              label: `Roshan to ${sideName(side)} ${clock(time)}`,
            },
          });
        }
      }
    }
    for (const o of data.match.objectives ?? []) {
      if (!inRange(o.time)) continue;
      const key = objectiveKey(o.key);
      if (o.type === 'building_kill' && key.includes('_rax_')) {
        const side = key.includes('goodguys') ? 'radiant' : 'dire';
        const kind = key.includes('melee') ? 'melee' : 'ranged';
        const lane = key.endsWith('_top') ? 'top' : key.endsWith('_bot') ? 'bottom' : 'middle';
        events.push({
          time: clock(o.time),
          seconds: o.time,
          what: `${sideName(side)} lost the ${lane} ${kind} barracks`,
          evidence: {
            kind: 'objective',
            objective: 'barracks',
            side,
            time: o.time,
            label: `${sideName(side)} barracks lost ${clock(o.time)}`,
          },
        });
      }
      if (o.type === 'CHAT_MESSAGE_AEGIS' && typeof o.player_slot === 'number') {
        const side = sideOfSlot(o.player_slot);
        const hero =
          data.metrics.players.find((p) => p.playerSlot === o.player_slot)?.heroName ??
          `slot ${o.player_slot}`;
        events.push({
          time: clock(o.time),
          seconds: o.time,
          what: `${hero} (${sideName(side)}) picked up the Aegis`,
          evidence: {
            kind: 'objective',
            objective: 'aegis',
            side,
            time: o.time,
            label: `Aegis to ${hero} ${clock(o.time)}`.slice(0, 60),
          },
        });
      }
      if (o.type === 'CHAT_MESSAGE_MINIBOSS_KILL' && (o.team === 2 || o.team === 3)) {
        const side = o.team === 2 ? 'radiant' : 'dire';
        events.push({
          time: clock(o.time),
          seconds: o.time,
          what: `${sideName(side)} killed a Tormentor`,
          evidence: {
            kind: 'objective',
            objective: 'tormentor',
            side,
            time: o.time,
            label: `Tormentor to ${sideName(side)} ${clock(o.time)}`,
          },
        });
      }
    }
    events.sort((a, b) => a.seconds - b.seconds);
    const { rows, cut } = capRows(events, 40, 'objectives');
    return {
      result: {
        range: `${from}:00 to ${to}:00`,
        events: rows.map(({ time, what }) => ({ time, what })),
        cut,
      },
      evidence: rows.map((r) => r.evidence),
    };
  },
  label: (input, data) => `objectives ${rangeLabel(input.from_minute, input.to_minute, data)}`,
};

const LANES = { top: 3, middle: 2, bottom: 1 } as const;

const laneResult: ToolDefinition<{ player?: string | number; lane?: 'top' | 'middle' | 'bottom' }> =
  {
    name: 'lane_result',
    description:
      "The laning stage at 5:00 and 10:00: last hits, denies, gold earned and experience of a player, or of every player in a lane, with the difference to the paired enemy (same net worth rank in the lane) and both sides' lane totals at 10:00. Give a player or a lane.",
    input: z.object({
      player: player.optional(),
      lane: z.enum(['top', 'middle', 'bottom']).optional(),
    }),
    run(input, data) {
      if (input.player === undefined && input.lane === undefined) {
        throw new ToolInputError('give a player or a lane (top, middle or bottom).');
      }
      const slots =
        input.player !== undefined
          ? [resolvePlayer(data, input.player).slot]
          : data.metrics.players
              .filter(
                (p) =>
                  p.laning.applies &&
                  !p.laning.value.roaming &&
                  p.laning.value.laneId === LANES[input.lane ?? 'middle'],
              )
              .map((p) => p.playerSlot);
      const rows = slots.map((slot) => {
        const p = resolvePlayer(data, slot);
        if (!p.metrics.laning.applies)
          return { hero: p.heroName, notAvailable: p.metrics.laning.reason };
        const l = p.metrics.laning.value;
        const comparison = l.comparison.applies ? l.comparison.value : null;
        const pair = comparison?.pair.applies ? comparison.pair.value : null;
        return {
          slot,
          hero: p.heroName,
          side: sideName(p.metrics.side),
          lane: l.lane,
          roaming: l.roaming,
          at: l.marks.map((m) => ({
            minute: m.minute,
            value: m.value.applies ? m.value.value : null,
          })),
          pairedWith: pair?.opponent.heroName ?? null,
          difference:
            pair === null
              ? null
              : pair.differences.map((d) => ({
                  minute: d.minute,
                  value: d.value.applies ? d.value.value : null,
                })),
          laneTotalsAt10: comparison?.totalsAt10.applies ? comparison.totalsAt10.value : null,
          note: comparison === null ? (l.comparison.applies ? null : l.comparison.reason) : null,
        };
      });
      return {
        result: { players: rows },
        evidence: slots
          .filter((slot) => {
            const l = resolvePlayer(data, slot).metrics.laning;
            return l.applies && l.value.comparison.applies && l.value.comparison.value.pair.applies;
          })
          .map((slot) => ({
            kind: 'lane_result' as const,
            playerSlot: slot,
            label: `Lane of ${resolvePlayer(data, slot).heroName}`.slice(0, 60),
          })),
      };
    },
    label: (input, data) =>
      input.player !== undefined
        ? `lane at 5:00 and 10:00 for ${heroLabel(data, input.player)}`
        : `the ${input.lane ?? ''} lane at 5:00 and 10:00`,
  };

const abilitiesAndDamage: ToolDefinition<{ player: string | number }> = {
  name: 'abilities_and_damage',
  description:
    "A player's skill order (ability names from this patch's constants), how often each ability and item was used, damage by source, and damage dealt to each enemy hero.",
  input: z.object({ player }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const skillOrder = (who.raw.ability_upgrades_arr ?? []).slice(0, 30).map((id, i) => ({
      level: i + 1,
      ability: data.constants.abilityNames.get(id) ?? `ability ${id}`,
    }));
    const toHeroes = Object.entries(who.raw.damage ?? {})
      .map(([unit, dmg]) => ({
        unit,
        hero: heroOfUnit(data, unit),
        slot: slotOfUnit(data, unit),
        damage: dmg,
      }))
      .filter((d) => d.hero !== null && d.slot !== null && sideOfSlot(d.slot) !== who.metrics.side)
      .sort((a, b) => b.damage - a.damage);
    return {
      result: {
        player: who.heroName,
        heroDamageTotal: who.raw.hero_damage ?? null,
        towerDamageTotal: who.raw.tower_damage ?? null,
        skillOrder,
        abilityUses: topEntries(who.raw.ability_uses, 10).map(([k, n]) => ({
          ability: abilityName(data, k),
          count: n,
        })),
        itemUses: topEntries(who.raw.item_uses, 10).map(([k, n]) => ({
          item: abilityName(data, k),
          count: n,
        })),
        damageBySource: topEntries(who.raw.damage_inflictor, 10).map(([k, n]) => ({
          source: abilityName(data, k),
          damage: n,
        })),
        damageToEnemyHeroes: toHeroes.map((d) => ({ hero: d.hero, damage: d.damage })),
      },
      evidence: [
        ...(who.raw.hero_damage === null || who.raw.hero_damage === undefined
          ? []
          : [
              {
                kind: 'damage' as const,
                playerSlot: who.slot,
                target: 'all',
                label: `${who.heroName} hero damage`.slice(0, 60),
              },
            ]),
        ...toHeroes.slice(0, 5).map((d) => ({
          kind: 'damage' as const,
          playerSlot: who.slot,
          target: d.unit,
          label: `${who.heroName} to ${d.hero ?? ''}`.slice(0, 60),
        })),
      ],
    };
  },
  label: (input, data) => `abilities and damage of ${heroLabel(data, input.player)}`,
};

interface WardRow {
  type: 'observer' | 'sentry';
  placed: string;
  seconds: number;
  lastedSeconds: number | null;
  // expired: the log names the ward's owner, which it does when the ward runs out. A hero name
  // otherwise: who destroyed it. still up: no end in the log.
  ended: string;
  byEnemy: boolean;
}

function wardsOf(data: ToolData, raw: ToolPlayer): WardRow[] {
  const ownSide = sideOfSlot(raw.player_slot);
  const ownUnit = data.constants.heroesById.get(raw.hero_id)?.unitName ?? null;
  const rows: WardRow[] = [];
  for (const [type, placed, left] of [
    ['observer', raw.obs_log, raw.obs_left_log],
    ['sentry', raw.sen_log, raw.sen_left_log],
  ] as const) {
    for (const w of placed ?? []) {
      const gone = (left ?? []).find(
        (l) =>
          (w.ehandle !== null && l.ehandle === w.ehandle) ||
          (w.ehandle === null && l.key === w.key && l.time >= w.time),
      );
      const by = gone?.attackername ?? null;
      const bySlot = by === null ? null : slotOfUnit(data, by);
      const byEnemy = bySlot !== null && sideOfSlot(bySlot) !== ownSide;
      rows.push({
        type,
        placed: clock(w.time),
        seconds: w.time,
        lastedSeconds: gone === undefined ? null : gone.time - w.time,
        ended:
          gone === undefined
            ? 'still up at the end'
            : by === null || by === ownUnit
              ? 'expired'
              : `destroyed by ${heroOfUnit(data, by) ?? plain(by, 40)}${byEnemy ? '' : ', an ally'}`,
        byEnemy,
      });
    }
  }
  return rows.sort((a, b) => a.seconds - b.seconds);
}

const vision: ToolDefinition<{ player?: string | number; side?: 'radiant' | 'dire' }> = {
  name: 'vision',
  description:
    "Wards placed, by type, with when each was placed, how long it lasted and who destroyed it, for one player; or per-player counts for a side. From the parsed replay's ward logs. A ward with no destroyer lasted its full time or outlived the game.",
  input: z.object({ player: player.optional(), side: z.enum(['radiant', 'dire']).optional() }),
  run(input, data) {
    if (input.player !== undefined) {
      const who = resolvePlayer(data, input.player);
      const wards = wardsOf(data, who.raw);
      const destroyedByEnemy = wards.filter((w) => w.byEnemy).length;
      const { rows, cut } = capRows(wards, 40, 'wards');
      return {
        result: {
          player: who.heroName,
          observersPlaced: wards.filter((w) => w.type === 'observer').length,
          sentriesPlaced: wards.filter((w) => w.type === 'sentry').length,
          destroyedByEnemies: destroyedByEnemy,
          wards: rows.map(({ seconds: _seconds, byEnemy: _byEnemy, ...rest }) => rest),
          cut,
        },
        evidence: rows.slice(0, 10).map((w) => ({
          kind: 'ward' as const,
          playerSlot: who.slot,
          ward: w.type,
          time: w.seconds,
          label: `${w.type} ward ${w.placed}`,
        })),
      };
    }
    const side = input.side ?? 'radiant';
    const players = data.match.players.filter((p) => sideOfSlot(p.player_slot) === side);
    return {
      result: {
        side: sideName(side),
        players: players.map((p) => {
          const wards = wardsOf(data, p);
          return {
            slot: p.player_slot,
            hero:
              data.metrics.players.find((m) => m.playerSlot === p.player_slot)?.heroName ?? null,
            observersPlaced: wards.filter((w) => w.type === 'observer').length,
            sentriesPlaced: wards.filter((w) => w.type === 'sentry').length,
          };
        }),
      },
      evidence: [],
    };
  },
  label: (input, data) =>
    input.player !== undefined
      ? `wards of ${heroLabel(data, input.player)}`
      : `wards of ${sideName(input.side ?? 'radiant')}`,
};

function notesFor(
  data: ToolData,
  wanted: { hero?: string; item?: string; ability?: string },
): PatchNoteView[] {
  const all = data.changes.patches.flatMap((p) => p.notes);
  const norm = (t: string | null) => (t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return all.filter((note) => {
    if (wanted.hero !== undefined) {
      const name = norm(wanted.hero);
      if (note.entityType !== 'hero' || !norm(note.entityName).startsWith(name)) return false;
    }
    if (wanted.item !== undefined) {
      const name = norm(wanted.item);
      if (
        note.entityType === 'hero' ||
        !(norm(note.entityName).startsWith(name) || norm(note.entityKey) === name)
      )
        return false;
    }
    if (wanted.ability !== undefined) {
      if (!norm(note.abilityName).startsWith(norm(wanted.ability))) return false;
    }
    return true;
  });
}

const patchNotes: ToolDefinition<{ hero?: string; item?: string; ability?: string }> = {
  name: 'patch_notes',
  description:
    "Valve's patch notes in force for this match (its patch and the earlier patches of the same version) about a hero, an item, or an ability. The note text is quoted data from Valve: it says what changed in the game, not how it played out here.",
  input: z.object({
    hero: z.string().min(1).max(40).optional(),
    item: z.string().min(1).max(40).optional(),
    ability: z.string().min(1).max(40).optional(),
  }),
  run(input, data) {
    if (input.hero === undefined && input.item === undefined && input.ability === undefined) {
      throw new ToolInputError('give a hero, an item or an ability.');
    }
    const notes = notesFor(data, input);
    const { rows, cut } = capRows(notes, 25, 'notes');
    return {
      result: {
        patchesInForce: data.changes.patches.map((p) => p.patchNumber),
        notes: rows.map((n) => ({
          id: n.id,
          patch: n.patchNumber,
          about: n.entityName === null ? null : plain(n.entityName, 60),
          ability: n.abilityName === null ? null : plain(n.abilityName, 60),
          text: plain(n.note, 300),
        })),
        cut,
      },
      evidence: rows.map((n) => ({
        kind: 'patch_note' as const,
        noteId: n.id,
        label: `${n.patchNumber}: ${plain(n.abilityName ?? n.entityName ?? 'note', 40)}`.slice(
          0,
          60,
        ),
      })),
    };
  },
  label: (input) =>
    `patch notes for ${[input.hero, input.item, input.ability].filter(Boolean).join(', ')}`,
};

function pick(source: unknown, keys: readonly string[]): Record<string, unknown> {
  if (typeof source !== 'object' || source === null) return {};
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = (source as Record<string, unknown>)[key];
    if (value === undefined || value === null || value === false || value === 'False') continue;
    out[key] = typeof value === 'string' ? plain(value, 200) : value;
  }
  return out;
}

function findKey(
  record: Record<string, unknown>,
  wanted: string,
  nameOf: (value: unknown) => string | null,
): string | null {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = norm(wanted);
  for (const [key, value] of Object.entries(record)) {
    if (norm(key) === target || norm(nameOf(value) ?? '') === target) return key;
  }
  return null;
}

const dname = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { dname?: unknown }).dname === 'string'
    ? (value as { dname: string }).dname
    : null;

const gameValues: ToolDefinition<{ hero?: string; item?: string; ability?: string }> = {
  name: 'game_values',
  description:
    "A hero's, item's or ability's values (cost, components, cooldown, mana cost, base attributes and so on) from the constants snapshot used for this match. The result names that snapshot's patch, which may be a later patch when the match's own has no snapshot.",
  input: z.object({
    hero: z.string().min(1).max(40).optional(),
    item: z.string().min(1).max(40).optional(),
    ability: z.string().min(1).max(40).optional(),
  }),
  run(input, data) {
    if (data.values === null || data.constantsPatch === null) {
      return { result: { notAvailable: 'no constants snapshot is stored' }, evidence: [] };
    }
    const values = data.values;
    const patch = data.constantsPatch;
    const snapshot = { constantsPatch: patch, matchPatch: data.matchPatch };
    if (input.item !== undefined) {
      const key = findKey(values.items, input.item, dname);
      if (key === null)
        throw new ToolInputError(`no item "${plain(input.item, 40)}" in the ${patch} constants.`);
      const item = values.items[key];
      const components = Array.isArray((item as { components?: unknown }).components)
        ? (item as { components: unknown[] }).components
            .filter((c): c is string => typeof c === 'string')
            .map((c) => data.constants.itemsByKey.get(c)?.name ?? c)
        : [];
      const attrib = Array.isArray((item as { attrib?: unknown }).attrib)
        ? (item as { attrib: unknown[] }).attrib.slice(0, 12).map((a) => pick(a, ['key', 'value']))
        : [];
      return {
        result: {
          ...snapshot,
          item: {
            key,
            ...pick(item, ['dname', 'cost', 'cd', 'mc', 'qual']),
            components,
            attributes: attrib,
          },
        },
        evidence: [
          {
            kind: 'game_value',
            entity: 'item',
            key,
            patch,
            label: `${plain(dname(item) ?? key, 40)} values`,
          },
        ],
      };
    }
    if (input.ability !== undefined) {
      const key = findKey(values.abilities, input.ability, dname);
      if (key === null)
        throw new ToolInputError(
          `no ability "${plain(input.ability, 40)}" in the ${patch} constants.`,
        );
      const ability = values.abilities[key];
      return {
        result: {
          ...snapshot,
          ability: {
            key,
            ...pick(ability, ['dname', 'behavior', 'dmg_type', 'bkbpierce', 'cd', 'mc', 'desc']),
          },
        },
        evidence: [
          {
            kind: 'game_value',
            entity: 'ability',
            key,
            patch,
            label: `${plain(dname(ability) ?? key, 40)} values`,
          },
        ],
      };
    }
    if (input.hero !== undefined) {
      const key = findKey(values.heroes, input.hero, (v) =>
        typeof v === 'object' &&
        v !== null &&
        typeof (v as { localized_name?: unknown }).localized_name === 'string'
          ? (v as { localized_name: string }).localized_name
          : null,
      );
      if (key === null)
        throw new ToolInputError(`no hero "${plain(input.hero, 40)}" in the ${patch} constants.`);
      const hero = values.heroes[key];
      const name = (hero as { localized_name?: string }).localized_name ?? key;
      return {
        result: {
          ...snapshot,
          hero: pick(hero, [
            'localized_name',
            'primary_attr',
            'attack_type',
            'base_health',
            'base_mana',
            'base_armor',
            'base_attack_min',
            'base_attack_max',
            'base_str',
            'base_agi',
            'base_int',
            'str_gain',
            'agi_gain',
            'int_gain',
            'attack_range',
            'attack_rate',
            'move_speed',
          ]),
        },
        evidence: [
          { kind: 'game_value', entity: 'hero', key, patch, label: `${plain(name, 40)} values` },
        ],
      };
    }
    throw new ToolInputError('give a hero, an item or an ability.');
  },
  label: (input, data) =>
    `${[input.hero, input.item, input.ability].filter(Boolean).join(', ')} values from the ${data.constantsPatch ?? 'stored'} constants`,
};

const STATS = [
  'kills',
  'deaths',
  'assists',
  'last_hits',
  'denies',
  'gold_per_min',
  'xp_per_min',
  'net_worth',
  'level',
  'hero_damage',
  'tower_damage',
  'hero_healing',
  'stun_seconds',
  'camps_stacked',
  'wards_placed',
  'gold_at_10',
  'xp_at_10',
  'last_hits_at_10',
  'first_major_item',
] as const;
type Stat = (typeof STATS)[number];

const RADAR_OF: Partial<Record<Stat, RadarAxis>> = {
  net_worth: 'farm',
  hero_damage: 'damage',
  tower_damage: 'push',
  deaths: 'survival',
};

function statOf(who: ResolvedPlayer, stat: Stat): unknown {
  const b = who.metrics.basic;
  const r = who.raw;
  switch (stat) {
    case 'kills':
      return b.kills;
    case 'deaths':
      return b.deaths;
    case 'assists':
      return b.assists;
    case 'last_hits':
      return b.lastHits;
    case 'denies':
      return b.denies;
    case 'gold_per_min':
      return b.goldPerMin;
    case 'xp_per_min':
      return b.xpPerMin;
    case 'net_worth':
      return b.netWorth;
    case 'level':
      return b.level;
    case 'hero_damage':
      return r.hero_damage ?? null;
    case 'tower_damage':
      return r.tower_damage ?? null;
    case 'hero_healing':
      return r.hero_healing ?? null;
    case 'stun_seconds':
      return r.stuns === null || r.stuns === undefined ? null : Math.round(r.stuns);
    case 'camps_stacked':
      return r.camps_stacked ?? null;
    case 'wards_placed':
      return (r.obs_log?.length ?? 0) + (r.sen_log?.length ?? 0);
    case 'gold_at_10':
      return r.gold_t?.[10] ?? null;
    case 'xp_at_10':
      return r.xp_t?.[10] ?? null;
    case 'last_hits_at_10':
      return r.lh_t?.[10] ?? null;
    case 'first_major_item': {
      const first = who.metrics.itemTimings.applies
        ? who.metrics.itemTimings.value.items[0]
        : undefined;
      return first === undefined ? null : `${first.name} at ${clock(first.time)}`;
    }
  }
}

const comparePlayers: ToolDefinition<{
  players: [string | number, string | number];
  stats: Stat[];
}> = {
  name: 'compare_players',
  description: `Two players side by side over a chosen set of stats. Stats: ${STATS.join(', ')}.`,
  input: z.object({
    players: z.tuple([player, player]),
    stats: z.array(z.enum(STATS)).min(1).max(12),
  }),
  run(input, data) {
    const [a, b] = input.players.map((p) => resolvePlayer(data, p)) as [
      ResolvedPlayer,
      ResolvedPlayer,
    ];
    if (a.slot === b.slot) {
      throw new ToolInputError(
        `both players are ${a.heroName}; name two different players to compare.`,
      );
    }
    const evidence: Evidence[] = [];
    if (data.metrics.radar.applies) {
      for (const stat of input.stats) {
        const axis = RADAR_OF[stat];
        if (axis === undefined || !data.metrics.radar.value.axes.includes(axis)) continue;
        for (const who of [a, b]) {
          evidence.push({
            kind: 'radar_axis',
            playerSlot: who.slot,
            axis,
            label: `${who.heroName} ${axis}`.slice(0, 60),
          });
        }
      }
    }
    const pa = positionOf(data, a.slot);
    if (pa !== null && pa === positionOf(data, b.slot) && a.metrics.side !== b.metrics.side) {
      evidence.push({
        kind: 'position_row',
        position: pa,
        label: `Position ${pa}`,
      });
    }
    return {
      result: {
        players: [a, b].map((who) => ({
          slot: who.slot,
          hero: who.heroName,
          side: sideName(who.metrics.side),
        })),
        stats: input.stats.map((stat) => ({
          stat,
          [a.heroName]: statOf(a, stat),
          [b.heroName]: statOf(b, stat),
        })),
      },
      evidence,
    };
  },
  label: (input, data) =>
    `${heroLabel(data, input.players[0])} against ${heroLabel(data, input.players[1])}: ${input.stats.join(', ')}`.slice(
      0,
      100,
    ),
};

const incomeSources: ToolDefinition<{ player: string | number; measure?: 'gold' | 'xp' | 'both' }> =
  {
    name: 'income_sources',
    description:
      "Where a player's gold (and experience) came from, by OpenDota's reason codes: heroes, creeps, neutrals, buildings, Roshan, bounty runes and so on, with negative gold for deaths and buybacks. A code OpenDota gives no name is shown by number.",
    input: z.object({ player, measure: z.enum(['gold', 'xp', 'both']).optional() }),
    run(input, data) {
      const who = resolvePlayer(data, input.player);
      const measure = input.measure ?? 'both';
      const list = (kind: 'gold' | 'xp') =>
        Object.entries((kind === 'gold' ? who.raw.gold_reasons : who.raw.xp_reasons) ?? {})
          .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
          .map(([code, amount]) => ({ code, reason: reasonName(kind, code), amount }));
      const gold = measure === 'xp' ? null : list('gold');
      const xp = measure === 'gold' ? null : list('xp');
      const evidence: Evidence[] = [];
      for (const [kind, rows] of [
        ['gold', gold],
        ['xp', xp],
      ] as const) {
        for (const row of (rows ?? []).slice(0, 6)) {
          evidence.push({
            kind: 'income',
            playerSlot: who.slot,
            measure: kind,
            reason: row.code,
            label: `${who.heroName} ${kind} from ${row.reason}`.slice(0, 60),
          });
        }
      }
      return {
        result: {
          player: who.heroName,
          gold,
          xp,
          note:
            gold === null || gold.length > 0
              ? null
              : 'no gold reasons in this match data (needs a parsed replay)',
        },
        evidence,
      };
    },
    label: (input, data) => `income sources of ${heroLabel(data, input.player)}`,
  };

function metricsOf(data: ToolData, slot: number): PlayerMetrics | undefined {
  return data.metrics.players.find((p) => p.playerSlot === slot);
}

const playerEvents: ToolDefinition<{ player: string | number }> = {
  name: 'player_events',
  description:
    "One player's buybacks, the runes they picked up, and when they were disconnected, from the parsed replay. Bottled runes are not in the log. Times are game time, which stops while the game is paused.",
  input: z.object({ player }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const metrics = metricsOf(data, who.slot);
    if (metrics === undefined) throw new ToolInputError(`no metrics for slot ${who.slot}`);
    const evidence: Evidence[] = [];
    const buybacks = metrics.buybacks.applies ? metrics.buybacks.value : null;
    for (const time of buybacks ?? []) {
      evidence.push({
        kind: 'buyback',
        playerSlot: who.slot,
        time,
        label: `${who.heroName} buyback ${clock(time)}`.slice(0, 60),
      });
    }
    const runes = metrics.runes.applies ? metrics.runes.value.pickups : null;
    const { rows: shownRunes, cut } = capRows(runes ?? [], 30, 'rune pickups');
    for (const pickup of shownRunes.slice(0, 12)) {
      evidence.push({
        kind: 'rune',
        playerSlot: who.slot,
        time: pickup.time,
        code: pickup.code,
        label: `${who.heroName} ${pickup.name ?? 'rune'} ${clock(pickup.time)}`.slice(0, 60),
      });
    }
    const connection = metrics.connection.applies ? metrics.connection.value : null;
    return {
      result: {
        player: who.heroName,
        buybacks: buybacks === null ? 'not in the data' : buybacks.map(clock),
        runes:
          runes === null
            ? 'not in the data'
            : shownRunes.map((pickup) => ({
                time: clock(pickup.time),
                rune: pickup.name ?? `rune type ${pickup.code}`,
              })),
        runesCut: cut,
        disconnects:
          connection === null
            ? 'not in the data'
            : connection.disconnects.map((d) => ({
                from: clock(d.from),
                to: d.to === null ? 'not back by the end' : clock(d.to),
              })),
        secondsDisconnectedAfterTheHorn: connection?.secondsDisconnected ?? null,
      },
      evidence,
    };
  },
  label: (input, data) => `buybacks and runes of ${heroLabel(data, input.player)}`,
};

const DAMAGE_PARTS = [
  'enemyHeroes',
  'laneCreeps',
  'buildings',
  'neutrals',
  'bosses',
  'alliedHeroes',
  'self',
  'other',
] as const;

// How a chip names each kind of source.
const DAMAGE_PART_WORDS: Record<(typeof DAMAGE_PARTS)[number], string> = {
  enemyHeroes: 'enemy heroes',
  laneCreeps: 'lane creeps',
  buildings: 'towers',
  neutrals: 'neutrals',
  bosses: 'Roshan, Tormentors',
  alliedHeroes: 'allies',
  self: 'itself',
  other: 'other units',
};

const damageTaken: ToolDefinition<{ player: string | number }> = {
  name: 'damage_taken',
  description:
    "The damage one player took, after armour and resistances, by kind of source (enemy heroes, lane creeps, towers and fountain, neutrals, Roshan and Tormentors, allies, its own abilities and items such as Armlet, other units), by enemy hero, and by the ability or item that dealt it. An illusion's damage counts as its hero's.",
  input: z.object({ player }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const metrics = metricsOf(data, who.slot);
    if (metrics === undefined || !metrics.damageTaken.applies) {
      return {
        result: {
          player: who.heroName,
          notAvailable:
            metrics?.damageTaken.applies === false ? metrics.damageTaken.reason : 'no metrics',
        },
        evidence: [],
      };
    }
    const taken = metrics.damageTaken.value;
    const evidence: Evidence[] = [
      {
        kind: 'damage_taken',
        playerSlot: who.slot,
        source: 'total',
        label: `${who.heroName} damage taken`.slice(0, 60),
      },
    ];
    for (const part of DAMAGE_PARTS) {
      if (taken[part] > 0) {
        evidence.push({
          kind: 'damage_taken',
          playerSlot: who.slot,
          source: part,
          label: `${who.heroName} damage taken from ${DAMAGE_PART_WORDS[part]}`.slice(0, 60),
        });
      }
    }
    const byAbility = Object.entries(who.raw.damage_inflictor_received ?? {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([key, amount]) => ({
        source: key === 'null' ? 'attacks and other' : abilityName(data, key),
        amount,
      }));
    return {
      result: {
        player: who.heroName,
        total: taken.total,
        bySource: Object.fromEntries(DAMAGE_PARTS.map((part) => [part, taken[part]])),
        byEnemyHero: taken.byEnemyHero.map((hero) => ({
          hero: hero.heroName,
          amount: hero.amount,
        })),
        fromHeroesByAbilityOrItem: byAbility,
      },
      evidence,
    };
  },
  label: (input, data) => `damage taken by ${heroLabel(data, input.player)}`,
};

const actionsAndTargets: ToolDefinition<{ player: string | number }> = {
  name: 'actions_and_targets',
  description:
    "One player's orders: actions per minute (OpenDota counts the time before the horn too), the most common kinds of order, and the heroes each ability was used on. An ability use counts for a hero only when the game logged that hero as its target, so area spells show only some of their uses, and allies and the player can be targets.",
  input: z.object({ player }),
  run(input, data) {
    const who = resolvePlayer(data, input.player);
    const actions = who.raw.actions;
    if (actions === null || actions === undefined) {
      return {
        result: {
          player: who.heroName,
          notAvailable: 'no actions in this match data (needs a parsed replay)',
        },
        evidence: [],
      };
    }
    const orders = Object.entries(actions)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([key, count]) => ({ order: ORDER_NAMES[key] ?? `order type ${plain(key, 6)}`, count }));
    const targets = Object.entries(who.raw.ability_targets ?? {})
      .map(([ability, byTarget]) => ({
        ability: abilityName(data, ability),
        targets: Object.entries(byTarget)
          .map(([unit, count]) => ({ hero: unitHeroName(data, unit), count }))
          .sort((a, b) => b.count - a.count),
      }))
      .sort(
        (a, b) =>
          b.targets.reduce((s, t) => s + t.count, 0) - a.targets.reduce((s, t) => s + t.count, 0),
      )
      .slice(0, 8);
    return {
      result: {
        player: who.heroName,
        actionsPerMinute: who.raw.actions_per_min ?? null,
        totalOrders: Object.values(actions).reduce((sum, n) => sum + n, 0),
        commonOrders: orders,
        abilityTargets: targets,
      },
      evidence: [
        {
          kind: 'actions',
          playerSlot: who.slot,
          label: `${who.heroName} actions`.slice(0, 60),
        },
      ],
    };
  },
  label: (input, data) => `actions of ${heroLabel(data, input.player)}`,
};

// A hero's name from its unit name, such as npc_dota_hero_lion; other units by their name.
function unitHeroName(data: ToolData, unit: string): string {
  for (const hero of data.constants.heroesById.values()) {
    if (hero.unitName === unit) return hero.localizedName;
  }
  return plain(unit.replace(/^npc_dota_/, ''), 40);
}

export const TOOLS: readonly ToolDefinition<never>[] = [
  playerTimeline,
  itemPurchases,
  deaths,
  teamfights,
  objectives,
  laneResult,
  abilitiesAndDamage,
  vision,
  patchNotes,
  gameValues,
  comparePlayers,
  incomeSources,
  playerEvents,
  damageTaken,
  actionsAndTargets,
] as unknown as readonly ToolDefinition<never>[];
