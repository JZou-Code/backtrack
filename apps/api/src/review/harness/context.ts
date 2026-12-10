import type { Evidence, RadarAxis } from '@backtrack/shared';
import { gameModeName } from '../../metrics/index.ts';
import { clock, deathsCaveat, sideOfSlot, type ToolData } from '../tools/index.ts';
import { CitationRegistry } from './citations.ts';

// The compact summary every run starts from, and the references it holds. It stays a few
// thousand tokens: the tools are there for the detail (see the size test in context.test.ts).
export interface MatchContext {
  text: string;
  // The references the context shows, each under its id in the registry.
  evidence: Evidence[];
  citations: CitationRegistry;
}

const MAX_FIGHTS = 10;

function sideName(slot: number): string {
  return sideOfSlot(slot) === 'radiant' ? 'Radiant' : 'Dire';
}

// The draft by side, each pick and ban a reference. In Captains Mode the step numbers are the order
// of the draft; otherwise only the picks have an order, and the bans came from the players'
// nominations before them.
function draftSummary(
  metrics: ToolData['metrics'],
  cite: (item: Evidence) => string,
): Record<string, unknown> | null {
  if (!metrics.draft.applies) return null;
  const { order, entries } = metrics.draft.value;
  const sequence = order === 'sequence';
  let pickNumber = 0;
  const label = new Map<number, string>();
  for (const entry of entries) {
    if (entry.kind === 'pick') pickNumber += 1;
    const step = sequence ? `Step ${entry.order + 1} ` : '';
    const name =
      entry.kind === 'ban'
        ? sequence
          ? `${step}ban: ${entry.heroName}`
          : `Banned before the picks: ${entry.heroName}`
        : `${sequence ? `Step ${entry.order + 1} pick` : `Pick ${pickNumber}`}: ${entry.heroName}${entry.played ? '' : ' (not played)'}`;
    label.set(entry.order, name.charAt(0).toUpperCase() + name.slice(1));
  }
  const ref = (entry: (typeof entries)[number]) =>
    cite({ kind: 'draft', order: entry.order, label: (label.get(entry.order) ?? '').slice(0, 60) });
  const side = (s: 'radiant' | 'dire', kind: 'pick' | 'ban') =>
    entries.filter((entry) => entry.side === s && entry.kind === kind).map(ref);
  if (sequence) {
    return {
      orderMeans:
        'the order of the draft (Captains Mode or Captains Draft), bans and picks together',
      radiant: { picks: side('radiant', 'pick'), bans: side('radiant', 'ban') },
      dire: { picks: side('dire', 'pick'), bans: side('dire', 'ban') },
    };
  }
  return {
    orderMeans: 'picks in the order OpenDota lists them',
    radiantPicks: side('radiant', 'pick'),
    direPicks: side('dire', 'pick'),
    bannedBeforeThePicks: entries.filter((entry) => entry.kind === 'ban').map(ref),
    bansMean:
      "banned for the whole match from the players' nominations before any pick, so neither team could pick them; they are not one side's bans, and neither side banned more than the other",
  };
}

export function matchContext(
  data: ToolData,
  playerSlot: number | null,
  citations: CitationRegistry = new CitationRegistry(),
): MatchContext {
  const { metrics } = data;
  const evidence: Evidence[] = [];
  // A reference as the model sees it: "e3: Lead 35:00 to 38:00".
  const cite = (item: Evidence): string => {
    evidence.push(item);
    return citations.cite(item);
  };
  const positions = metrics.positions.applies ? metrics.positions.value.pairs : [];
  const positionOf = (slot: number) =>
    positions.find((p) => p.radiant.playerSlot === slot || p.dire.playerSlot === slot)?.position ??
    null;

  const lead = metrics.netWorthLead.applies ? metrics.netWorthLead.value : null;
  const swing = lead?.largestSwing ?? null;
  const fights = metrics.teamfights.applies ? metrics.teamfights.value.fights : [];
  const bigFights = fights
    .map((fight, index) => ({ fight, index }))
    .filter(({ fight }) => fight.gold !== null)
    .sort(
      (a, b) =>
        Math.abs((b.fight.gold?.radiant ?? 0) - (b.fight.gold?.dire ?? 0)) -
        Math.abs((a.fight.gold?.radiant ?? 0) - (a.fight.gold?.dire ?? 0)),
    )
    .slice(0, MAX_FIGHTS)
    .sort((a, b) => a.index - b.index);

  const summary: Record<string, unknown> = {
    match: {
      id: metrics.matchId,
      patch: data.matchPatch,
      constantsPatch: data.constantsPatch,
      mode: gameModeName(metrics.gameMode.id),
      duration: clock(metrics.durationSeconds),
      winner: metrics.radiantWin ? 'Radiant' : 'Dire',
    },
    players: metrics.players.map((p) => ({
      slot: p.playerSlot,
      hero: p.heroName,
      side: sideName(p.playerSlot),
      position: positionOf(p.playerSlot),
      kda: `${p.basic.kills}/${p.basic.deaths}/${p.basic.assists}`,
      netWorth: p.basic.netWorth,
      gpm: p.basic.goldPerMin,
      xpm: p.basic.xpPerMin,
    })),
    draft: draftSummary(metrics, cite),
    pauses:
      metrics.pauses.applies && metrics.pauses.value.pauses.length > 0
        ? metrics.pauses.value.pauses.map((pause) => ({
            at: clock(pause.time),
            seconds: pause.seconds,
            cite: [
              cite({ kind: 'pause', time: pause.time, label: `Pause at ${clock(pause.time)}` }),
            ],
          }))
        : null,
    netWorthLeadEvery5Minutes:
      lead === null
        ? null
        : lead.series.flatMap((value, minute) =>
            minute % 5 !== 0
              ? []
              : [
                  {
                    minute,
                    radiantLead: value,
                    // The five minutes up to this point, so a claim about the lead can cite it.
                    cite:
                      minute === 0
                        ? []
                        : [
                            cite({
                              kind: 'lead_range',
                              series: 'net_worth',
                              fromMinute: minute - 5,
                              toMinute: minute,
                              label: `Lead ${minute - 5}:00 to ${minute}:00`,
                            }),
                          ],
                  },
                ],
          ),
    largestSwing:
      swing === null || lead === null
        ? null
        : {
            from: `${swing.fromMinute}:00`,
            to: `${swing.toMinute}:00`,
            change: swing.change,
            cite: [
              cite({
                kind: 'lead_range',
                series: 'net_worth',
                fromMinute: swing.fromMinute,
                toMinute: swing.toMinute,
                label: `Lead ${swing.fromMinute}:00 to ${swing.toMinute}:00`,
              }),
            ],
          },
    winnerWasBehind:
      lead?.winner.worstShare === null || lead === null
        ? null
        : {
            atMinute: lead.winner.worstShare.minute,
            by: lead.winner.worstShare.value,
            shareOfBothTeamsGold: Math.round(lead.winner.worstShare.share * 100) / 100,
          },
    biggestTeamfights: bigFights.map(({ fight, index }) => ({
      index,
      start: clock(fight.start),
      end: clock(fight.end),
      deaths: fight.deaths,
      goldGained: fight.gold,
      cite: [
        cite({
          kind: 'teamfight',
          index,
          start: fight.start,
          label: `Fight at ${clock(fight.start)}`,
        }),
      ],
    })),
    teamfightCount: fights.length,
  };

  if (playerSlot !== null) {
    const p = metrics.players.find((player) => player.playerSlot === playerSlot);
    if (p !== undefined) {
      const lane = p.laning.applies ? p.laning.value : null;
      const pair =
        lane?.comparison.applies && lane.comparison.value.pair.applies
          ? lane.comparison.value.pair.value
          : null;
      const at10 = pair?.differences.find((d) => d.minute === 10)?.value;
      const items = p.itemTimings.applies ? p.itemTimings.value.items : [];
      const deaths = p.deaths.applies ? p.deaths.value : null;
      const radar = metrics.radar.applies ? metrics.radar.value : null;
      const radarPlayer = radar?.players.find((r) => r.playerSlot === playerSlot);
      const position = positionOf(playerSlot);
      summary.player = {
        note: 'The player this review is for. Write the findings about this player only.',
        slot: playerSlot,
        hero: p.heroName,
        side: sideName(playerSlot),
        position,
        positionCite:
          position === null
            ? []
            : [cite({ kind: 'position_row', position, label: `Position ${position}` })],
        lane:
          lane === null
            ? null
            : {
                lane: lane.lane,
                roaming: lane.roaming,
                pairedWith: pair?.opponent.heroName ?? null,
                differenceAt10: at10?.applies ? at10.value : null,
                cite:
                  pair === null
                    ? []
                    : [
                        cite({
                          kind: 'lane_result',
                          playerSlot,
                          label: `Lane of ${p.heroName}`.slice(0, 60),
                        }),
                      ],
              },
        majorItems: items.map((item) => ({
          name: item.name,
          time: clock(item.time),
          cite: [
            cite({
              kind: 'item_purchase',
              playerSlot,
              itemKey: item.key,
              time: item.time,
              label: `${item.name} ${clock(item.time)}`.slice(0, 60),
            }),
          ],
        })),
        deaths:
          deaths === null
            ? null
            : {
                scoreboard: deaths.total,
                timesFound: deaths.found,
                times: deaths.times.map(clock),
                caveat: deathsCaveat(deaths.mismatch),
                cite: deaths.times
                  .slice(0, 12)
                  .map((time) =>
                    cite({ kind: 'death', playerSlot, time, label: `Death ${clock(time)}` }),
                  ),
              },
        radarScoresAgainstTheBestOfTheTen:
          radar === null || radarPlayer === undefined
            ? null
            : radar.axes.map((axis: RadarAxis) => ({
                axis,
                score: radarPlayer.values[axis]?.score ?? null,
                cite: [cite({ kind: 'radar_axis', playerSlot, axis, label: `${axis} score` })],
              })),
        benchmarks: p.benchmarks.applies
          ? ['gold_per_min', 'xp_per_min'].flatMap((stat) => {
              const b = p.benchmarks.applies ? p.benchmarks.value[stat] : undefined;
              return b === undefined || b.pct === null
                ? []
                : [
                    {
                      stat,
                      value: b.raw,
                      shareOfRecentGamesOnThisHeroBeaten: Math.round(b.pct * 100) / 100,
                      cite: [
                        cite({ kind: 'benchmark', playerSlot, stat, label: `${stat} benchmark` }),
                      ],
                    },
                  ];
            })
          : null,
      };
    }
  }

  return { text: JSON.stringify(summary), evidence, citations };
}
