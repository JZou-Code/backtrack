import type {
  Evidence,
  Finding,
  LaneMark,
  MatchMetrics,
  PatchChanges,
  PatchNoteView,
  PlayerMetrics,
  QuestionReply,
  RadarAxis,
  Review,
  Side,
  SuggestedQuestion,
  Teamfight,
  TurningPoint,
} from '@backtrack/shared';
import { clock, number } from '../metrics/index.ts';
import { notesInForce, playerNotes, type ReviewContext } from './check.ts';

// The input every generator gets: the stored metrics, the patch notes in force, and the chosen
// player. A model will get the same, through tools.
export interface ReviewInput {
  metrics: MatchMetrics;
  changes: PatchChanges;
  playerSlot: number | null;
}

// The swap point: the sample generator now, a model call behind the same shapes later.
export interface ReviewGenerator {
  id: string;
  review(input: ReviewInput): Promise<Review>;
  answer(input: ReviewInput, questionId: string | null, text: string): Promise<QuestionReply>;
}

export const SAMPLE_GENERATOR_ID = 'sample-v1';
const SAMPLE_AUTHOR = { kind: 'sample' } as const;

// How far a lane difference at 10:00, in gold earned, counts as ahead or behind.
const LANE_GOLD_MARGIN = 300;
// A first major item this much earlier, or later, than the opponent's counts as ahead or behind.
const ITEM_EARLIER_SECONDS = 60;
const ITEM_LATER_SECONDS = 120;
// Three deaths within this window are a cluster.
const DEATH_WINDOW_SECONDS = 300;
const DEATH_CLUSTER = 3;

const AXIS_NAMES: Record<RadarAxis, string> = {
  farm: 'Farm',
  damage: 'Damage',
  push: 'Push',
  fight: 'Fight',
  survival: 'Survival',
  support: 'Support',
};

const AXIS_SOURCES: Record<RadarAxis, string> = {
  farm: 'net worth',
  damage: 'damage to heroes',
  push: 'damage to buildings',
  fight: 'kills and assists over team kills',
  survival: 'deaths, fewer scoring higher',
  support: 'healing, wards, stacks and stun time',
};

function sideName(side: Side): string {
  return side === 'radiant' ? 'Radiant' : 'Dire';
}

function otherSide(side: Side): Side {
  return side === 'radiant' ? 'dire' : 'radiant';
}

function signed(value: number): string {
  return value > 0 ? `+${number(value)}` : number(value);
}

function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

function minute(n: number): string {
  return `${n}:00`;
}

function leadAt(series: readonly number[], n: number): string {
  const value = series[n] ?? 0;
  if (value === 0) return 'even';
  return `${sideName(value > 0 ? 'radiant' : 'dire')} ${number(Math.abs(value))} ahead`;
}

function plural(count: number, word: string, many = `${word}s`): string {
  return `${number(count)} ${count === 1 ? word : many}`;
}

function gap(seconds: number): string {
  const total = Math.round(Math.abs(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes === 0) return plural(rest, 'second');
  return rest === 0 ? plural(minutes, 'minute') : `${minutes}:${String(rest).padStart(2, '0')}`;
}

function leadRange(
  series: readonly number[],
  from: number,
  to: number,
): Extract<Evidence, { kind: 'lead_range' }> | null {
  const last = series.length - 1;
  const start = Math.max(0, Math.min(from, last - 1));
  const end = Math.min(last, Math.max(to, start + 1));
  if (start >= end) return null;
  return {
    kind: 'lead_range',
    series: 'net_worth',
    fromMinute: start,
    toMinute: end,
    label: `Lead ${minute(start)} to ${minute(end)}`,
  };
}

function fightGain(fight: Teamfight): number {
  if (fight.gold !== null) return fight.gold.radiant - fight.gold.dire;
  return fight.deaths.dire - fight.deaths.radiant;
}

function fightEvidence(fight: Teamfight, index: number): Evidence {
  return { kind: 'teamfight', index, start: fight.start, label: `Fight at ${clock(fight.start)}` };
}

// Towers and Roshan kills between two times, as evidence, in time order.
function objectivesBetween(metrics: MatchMetrics, from: number, to: number): Evidence[] {
  if (!metrics.objectives.applies) return [];
  const { towersLost, roshanKills } = metrics.objectives.value;
  const found: Evidence[] = [];
  for (const side of ['radiant', 'dire'] as const) {
    for (const tower of towersLost[side]) {
      if (tower.time < from || tower.time > to) continue;
      found.push({
        kind: 'objective',
        objective: 'tower',
        side,
        time: tower.time,
        label: `${sideName(side)} tower lost ${clock(tower.time)}`,
      });
    }
    for (const time of roshanKills[side]) {
      if (time < from || time > to) continue;
      found.push({
        kind: 'objective',
        objective: 'roshan',
        side,
        time,
        label: `Roshan to ${sideName(side)} ${clock(time)}`,
      });
    }
  }
  return found.sort((a, b) => ('time' in a && 'time' in b ? a.time - b.time : 0));
}

function fightsOf(metrics: MatchMetrics): { fight: Teamfight; index: number }[] {
  return metrics.teamfights.applies
    ? metrics.teamfights.value.fights.map((fight, index) => ({ fight, index }))
    : [];
}

// Two to four moments from fixed rules: the largest five-minute swing of the net worth lead,
// the fights with the largest gold difference outside it, and the loser's largest lead when the
// winner came back. In time order.
export function sampleTurningPoints(metrics: MatchMetrics): TurningPoint[] {
  if (!metrics.netWorthLead.applies) return [];
  const lead = metrics.netWorthLead.value;
  const { series } = lead;
  const points: TurningPoint[] = [];
  let swingWindow: [number, number] | null = null;

  const swing = lead.largestSwing;
  if (swing !== null && swing.change !== 0) {
    const toward: Side = swing.change > 0 ? 'radiant' : 'dire';
    const from = swing.fromMinute * 60;
    const to = swing.toMinute * 60;
    swingWindow = [from, to];
    const inside = fightsOf(metrics).filter(
      ({ fight }) => fight.start >= from && fight.start <= to,
    );
    const range = leadRange(series, swing.fromMinute, swing.toMinute);
    points.push({
      time: { from, to },
      title: `${sideName(toward)} gained ${number(Math.abs(swing.change))} in ${plural(swing.toMinute - swing.fromMinute, 'minute')}`,
      text: `From ${minute(swing.fromMinute)} to ${minute(swing.toMinute)} the net worth lead went from ${leadAt(series, swing.fromMinute)} to ${leadAt(series, swing.toMinute)}, the largest change within five minutes in this game. ${inside.length === 0 ? 'No teamfight started in that window.' : `${plural(inside.length, 'teamfight')} started in that window.`}`,
      favoured: toward,
      evidence: [
        ...(range === null ? [] : [range]),
        ...inside.slice(0, 2).map(({ fight, index }) => fightEvidence(fight, index)),
        ...objectivesBetween(metrics, from, to).slice(0, 2),
      ],
    });
  }

  const fights = fightsOf(metrics)
    .filter(
      ({ fight }) =>
        fightGain(fight) !== 0 &&
        (swingWindow === null || fight.start < swingWindow[0] || fight.start > swingWindow[1]),
    )
    .sort(
      (a, b) => Math.abs(fightGain(b.fight)) - Math.abs(fightGain(a.fight)) || a.index - b.index,
    )
    .slice(0, 2);
  for (const { fight, index } of fights) {
    const gain = fightGain(fight);
    const gainer: Side = gain > 0 ? 'radiant' : 'dire';
    const before = Math.max(0, Math.floor(fight.start / 60));
    const after = Math.min(series.length - 1, Math.ceil(fight.end / 60) + 1);
    const range = leadRange(series, before, after);
    const goldText =
      fight.gold === null
        ? 'The gold of this fight is not in the data.'
        : `${sideName(gainer)} gained ${number(Math.abs(gain))} more gold in it.`;
    points.push({
      time: { from: fight.start, to: fight.end },
      title: `Teamfight at ${clock(fight.start)}`,
      text: `Radiant lost ${plural(fight.deaths.radiant, 'hero', 'heroes')} and Dire ${plural(fight.deaths.dire, 'hero', 'heroes')}. ${goldText} The net worth lead was ${leadAt(series, before)} at ${minute(before)} and ${leadAt(series, after)} at ${minute(after)}.`,
      favoured: gainer,
      evidence: [
        fightEvidence(fight, index),
        ...(range === null ? [] : [range]),
        ...objectivesBetween(metrics, fight.start, fight.end + 60).slice(0, 2),
      ],
    });
  }

  const { winner } = lead;
  const loser = otherSide(winner.side);
  const best = loser === 'radiant' ? lead.largestRadiantLead : lead.largestDireLead;
  if (winner.behindByMoreThanThreshold && winner.worstShare !== null && best !== null) {
    const range = leadRange(series, best.minute - 2, best.minute);
    points.push({
      time: { from: best.minute * 60, to: null },
      title: `${sideName(loser)}'s largest lead`,
      text:
        winner.worstShare.minute === best.minute
          ? `At ${minute(best.minute)} ${sideName(loser)} led by ${number(best.value)} net worth, ${percent(winner.worstShare.share)} of both teams' gold, and ${sideName(winner.side)} still won.`
          : `At ${minute(best.minute)} ${sideName(loser)} led by ${number(best.value)} net worth. At its worst, at ${minute(winner.worstShare.minute)}, ${sideName(winner.side)} was behind by ${percent(winner.worstShare.share)} of both teams' gold, and still won.`,
      favoured: loser,
      evidence: range === null ? [] : [range],
    });
  }

  for (const side of ['radiant', 'dire'] as const) {
    if (points.length >= 2) break;
    const top = side === 'radiant' ? lead.largestRadiantLead : lead.largestDireLead;
    const range = top === null ? null : leadRange(series, top.minute - 2, top.minute);
    if (top === null || range === null) continue;
    points.push({
      time: { from: top.minute * 60, to: null },
      title: `${sideName(side)}'s largest lead`,
      text: `At ${minute(top.minute)} ${sideName(side)} led by ${number(top.value)} net worth, its largest lead of the game.`,
      favoured: side,
      evidence: [range],
    });
  }

  return points
    .filter((point) => point.evidence.length > 0)
    .sort((a, b) => a.time.from - b.time.from)
    .slice(0, 4);
}

function playerBySlot(metrics: MatchMetrics, slot: number): PlayerMetrics | undefined {
  return metrics.players.find((player) => player.playerSlot === slot);
}

function positionOf(metrics: MatchMetrics, slot: number) {
  if (!metrics.positions.applies) return null;
  for (const pair of metrics.positions.value.pairs) {
    if (pair.radiant.playerSlot === slot) return { pair, own: pair.radiant, other: pair.dire };
    if (pair.dire.playerSlot === slot) return { pair, own: pair.dire, other: pair.radiant };
  }
  return null;
}

function laneFinding(metrics: MatchMetrics, player: PlayerMetrics): Finding {
  const position = positionOf(metrics, player.playerSlot);
  const positionEvidence: Evidence[] =
    position === null
      ? []
      : [
          {
            kind: 'position_row',
            position: position.pair.position,
            label: `Position ${position.pair.position}`,
          },
        ];
  if (player.laning.applies && player.laning.value.comparison.applies) {
    const pair = player.laning.value.comparison.value.pair;
    const at10 = pair.applies
      ? pair.value.differences.find((mark) => mark.minute === 10)?.value
      : undefined;
    if (pair.applies && at10 !== undefined && at10.applies) {
      const diff: LaneMark = at10.value;
      const opponent = pair.value.opponent.heroName;
      const lane = player.laning.value.lane;
      const verdict =
        diff.gold >= LANE_GOLD_MARGIN
          ? 'went_well'
          : diff.gold <= -LANE_GOLD_MARGIN
            ? 'cost_you'
            : 'mixed';
      const claim =
        verdict === 'went_well'
          ? `Ahead of ${opponent} in the ${lane} lane at 10:00`
          : verdict === 'cost_you'
            ? `Behind ${opponent} in the ${lane} lane at 10:00`
            : `Close to even with ${opponent} in the ${lane} lane at 10:00`;
      return {
        verdict,
        topic: 'lane',
        claim,
        explanation: `At 10:00 you had ${signed(diff.gold)} gold earned, ${signed(diff.xp)} experience and ${signed(diff.lastHits)} last hits against ${opponent}, the ${sideName(otherSide(player.side))} player of the same net worth rank in your lane. A gap of ${number(LANE_GOLD_MARGIN)} gold either way is the line this sample draws.`,
        evidence: [
          { kind: 'lane_result', playerSlot: player.playerSlot, label: `Lane against ${opponent}` },
          ...positionEvidence,
        ],
      };
    }
  }
  const why = player.laning.applies
    ? player.laning.value.roaming
      ? 'you roamed'
      : player.laning.value.comparison.applies
        ? 'no enemy of the same net worth rank shared your lane'
        : player.laning.value.comparison.reason
    : player.laning.reason;
  return {
    verdict: 'mixed',
    topic: 'lane',
    claim: 'No lane comparison for you',
    explanation: `The lane comparison does not apply because ${why}. The position row compares you with the player of the same position instead.`,
    evidence:
      positionEvidence.length > 0
        ? positionEvidence
        : [
            {
              kind: 'radar_axis',
              playerSlot: player.playerSlot,
              axis: 'farm',
              label: 'Farm score',
            },
          ],
  };
}

function itemFinding(metrics: MatchMetrics, player: PlayerMetrics): Finding {
  const items = player.itemTimings.applies ? player.itemTimings.value.items : [];
  const position = positionOf(metrics, player.playerSlot);
  const positionEvidence: Evidence[] =
    position === null
      ? []
      : [
          {
            kind: 'position_row',
            position: position.pair.position,
            label: `Position ${position.pair.position}`,
          },
        ];
  const first = items[0];
  if (first === undefined) {
    return {
      verdict: 'mixed',
      topic: 'items',
      claim: 'No item of 2,000 gold or more',
      explanation:
        'The purchase log has no item at or over the 2,000 gold line, so there is no first major item to time.',
      evidence:
        positionEvidence.length > 0
          ? positionEvidence
          : [
              {
                kind: 'radar_axis',
                playerSlot: player.playerSlot,
                axis: 'farm',
                label: 'Farm score',
              },
            ],
    };
  }
  const own: Evidence = {
    kind: 'item_purchase',
    playerSlot: player.playerSlot,
    itemKey: first.key,
    time: first.time,
    label: `${first.name} ${clock(first.time)}`,
  };
  const opponent = position === null ? undefined : playerBySlot(metrics, position.other.playerSlot);
  const theirs =
    opponent !== undefined && opponent.itemTimings.applies
      ? opponent.itemTimings.value.items[0]
      : undefined;
  if (opponent === undefined || position === null || theirs === undefined) {
    return {
      verdict: 'mixed',
      topic: 'items',
      claim: `First major item at ${clock(first.time)}: ${first.name}`,
      explanation:
        opponent === undefined
          ? 'There is no player of the same position to compare with.'
          : `${opponent.heroName}, ${sideName(opponent.side)} position ${position?.pair.position ?? ''}, bought no item of 2,000 gold or more.`,
      evidence: [own, ...positionEvidence],
    };
  }
  const difference = first.time - theirs.time;
  const verdict =
    difference <= -ITEM_EARLIER_SECONDS
      ? 'went_well'
      : difference >= ITEM_LATER_SECONDS
        ? 'cost_you'
        : 'mixed';
  const compared =
    difference === 0
      ? 'at the same second'
      : `${gap(difference)} ${difference < 0 ? 'earlier' : 'later'}`;
  return {
    verdict,
    topic: 'items',
    claim: `First major item at ${clock(first.time)}: ${first.name}`,
    explanation: `${opponent.heroName}, ${sideName(opponent.side)} position ${position.pair.position}, finished ${theirs.name} at ${clock(theirs.time)}; yours came ${compared}. Major items are those of 2,000 gold or more that are not components.`,
    evidence: [
      own,
      {
        kind: 'item_purchase',
        playerSlot: opponent.playerSlot,
        itemKey: theirs.key,
        time: theirs.time,
        label: `${opponent.heroName}: ${theirs.name}`,
      },
      ...positionEvidence,
    ],
  };
}

// The densest stretch of deaths: the most deaths within DEATH_WINDOW_SECONDS, earliest first.
export function deathCluster(times: readonly number[]): number[] {
  let best: number[] = [];
  times.forEach((start, index) => {
    const inWindow = times.slice(index).filter((time) => time - start <= DEATH_WINDOW_SECONDS);
    if (inWindow.length > best.length) best = inWindow;
  });
  return best.length >= DEATH_CLUSTER ? best : [];
}

function deathFinding(metrics: MatchMetrics, player: PlayerMetrics): Finding | null {
  if (!player.deaths.applies || !metrics.netWorthLead.applies) return null;
  const cluster = deathCluster(player.deaths.value.times);
  const first = cluster[0];
  const last = cluster.at(-1);
  if (first === undefined || last === undefined) return null;
  const series = metrics.netWorthLead.value.series;
  const from = Math.max(0, Math.floor(first / 60));
  const to = Math.min(series.length - 1, Math.ceil(last / 60));
  const change = (series[to] ?? 0) - (series[from] ?? 0);
  const ownChange = player.side === 'radiant' ? change : -change;
  const range = leadRange(series, from, to);
  return {
    verdict: 'cost_you',
    topic: 'deaths',
    claim: `${plural(cluster.length, 'death')} between ${clock(first)} and ${clock(last)}`,
    explanation: `That is ${cluster.length} of the ${plural(player.deaths.value.found, 'death time')} found, within ${gap(last - first)}. From ${minute(from)} to ${minute(to)} your side's net worth lead changed by ${signed(ownChange)}.`,
    evidence: [
      ...cluster.slice(0, 4).map((time): Evidence => ({
        kind: 'death',
        playerSlot: player.playerSlot,
        time,
        label: `Death ${clock(time)}`,
      })),
      ...(range === null ? [] : [range]),
    ],
  };
}

function radarFinding(metrics: MatchMetrics, player: PlayerMetrics): Finding | null {
  if (!metrics.radar.applies) return null;
  const radar = metrics.radar.value;
  const own = radar.players.find((p) => p.playerSlot === player.playerSlot);
  if (own === undefined) return null;
  const scored = radar.axes
    .map((axis) => ({ axis, score: own.values[axis]?.score }))
    .filter((entry): entry is { axis: RadarAxis; score: number } => entry.score !== undefined);
  const sorted = [...scored].sort((a, b) => b.score - a.score);
  const high = sorted[0];
  const low = sorted.at(-1);
  if (high === undefined || low === undefined || high.axis === low.axis) return null;
  return {
    verdict: 'mixed',
    topic: 'role',
    claim: `Highest score ${AXIS_NAMES[high.axis]} ${high.score}, lowest ${AXIS_NAMES[low.axis]} ${low.score}`,
    explanation: `Scores compare you with the other nine players of this match only, so 100 is the best of these ten. ${AXIS_NAMES[high.axis]} comes from ${AXIS_SOURCES[high.axis]}, ${AXIS_NAMES[low.axis]} from ${AXIS_SOURCES[low.axis]}.`,
    evidence: [
      {
        kind: 'radar_axis',
        playerSlot: player.playerSlot,
        axis: high.axis,
        label: `${AXIS_NAMES[high.axis]} ${high.score}`,
      },
      {
        kind: 'radar_axis',
        playerSlot: player.playerSlot,
        axis: low.axis,
        label: `${AXIS_NAMES[low.axis]} ${low.score}`,
      },
    ],
  };
}

function shortNote(note: PatchNoteView): string {
  const text = note.note.replace(/\s+/g, ' ').trim();
  return text.length <= 140 ? text : `${text.slice(0, 137).trimEnd()}...`;
}

function buildFinding(context: ReviewContext, player: PlayerMetrics): Finding {
  const notes = playerNotes(context, player.playerSlot);
  const items = player.itemTimings.applies ? player.itemTimings.value.items : [];
  // Notes on a bought item first, newest patch first, then notes on the hero.
  const itemNote = notes.find((note) => note.entityType !== 'hero');
  const note = itemNote ?? notes[0];
  const bought =
    itemNote === undefined ? undefined : items.find((i) => i.key === itemNote.entityKey);
  const firstItem = items[0];
  if (note === undefined) {
    return {
      verdict: 'mixed',
      topic: 'build',
      claim: `No patch notes in force on ${player.heroName} or your major items`,
      explanation:
        'None of the patches in force for this match changed your hero or the items of 2,000 gold or more you bought.',
      evidence:
        firstItem === undefined
          ? [
              {
                kind: 'radar_axis',
                playerSlot: player.playerSlot,
                axis: 'farm',
                label: 'Farm score',
              },
            ]
          : [
              {
                kind: 'item_purchase',
                playerSlot: player.playerSlot,
                itemKey: firstItem.key,
                time: firstItem.time,
                label: `${firstItem.name} ${clock(firstItem.time)}`,
              },
            ],
    };
  }
  const subject =
    bought === undefined ? player.heroName : `${bought.name}, bought at ${clock(bought.time)},`;
  const others = notes.length - 1;
  return {
    verdict: 'mixed',
    topic: 'build',
    claim: `${subject} changed in ${note.patchNumber}`,
    explanation: `${note.patchNumber}: "${shortNote(note)}" The notes say what changed in the game, not whether it mattered here.${others > 0 ? ` ${plural(others, 'other note')} in force touch your hero or these items.` : ''}`,
    evidence: [
      {
        kind: 'patch_note',
        noteId: note.id,
        label: `${note.patchNumber}: ${note.entityName ?? player.heroName}`,
      },
      ...(bought === undefined
        ? []
        : [
            {
              kind: 'item_purchase' as const,
              playerSlot: player.playerSlot,
              itemKey: bought.key,
              time: bought.time,
              label: `${bought.name} ${clock(bought.time)}`,
            },
          ]),
    ],
  };
}

function farmFinding(player: PlayerMetrics): Finding | null {
  if (!player.benchmarks.applies) return null;
  const gpm = player.benchmarks.value.gold_per_min;
  if (gpm?.pct === null || gpm?.pct === undefined || gpm.raw === null) return null;
  const verdict = gpm.pct >= 0.6 ? 'went_well' : gpm.pct <= 0.4 ? 'cost_you' : 'mixed';
  return {
    verdict,
    topic: 'farm',
    claim: `${number(gpm.raw)} GPM, more than ${percent(gpm.pct)} of games on ${player.heroName}`,
    explanation: `OpenDota ranks this against games on ${player.heroName} it took in during the hour before this match was read, at every rank, not games of the same patch.`,
    evidence: [
      {
        kind: 'benchmark',
        playerSlot: player.playerSlot,
        stat: 'gold_per_min',
        label: 'GPM benchmark',
      },
    ],
  };
}

function unknowns(player: PlayerMetrics): string[] {
  const list = [
    'Whether a death was a mistake, a trade or a sacrifice: the data has the time and the killer, not what happened around it.',
  ];
  const mismatch = player.deaths.applies ? player.deaths.value.mismatch : null;
  if (mismatch !== null && mismatch.kind === 'more_in_logs') {
    list.push(
      `Which ${mismatch.difference} of the ${mismatch.found} kills of ${player.heroName} were ones it came back from: the scoreboard does not count them and the data does not say which.`,
    );
  }
  list.push(
    'Why the items came in this order: the purchase log has times, not what you saw when you bought them.',
  );
  return list.slice(0, 3);
}

export const SAMPLE_QUESTIONS: readonly SuggestedQuestion[] = [
  { id: 'item_timings', text: 'When did I buy my items?' },
  { id: 'biggest_fight', text: 'What happened in the biggest fight?' },
  { id: 'lane', text: 'How did my lane go?' },
  { id: 'patch', text: 'What changed for my hero in this patch?' },
];

export function sampleFindings(context: ReviewContext, slot: number): Finding[] {
  const { metrics } = context;
  const player = playerBySlot(metrics, slot);
  if (player === undefined) return [];
  const build = buildFinding(context, player);
  const optional = [
    deathFinding(metrics, player),
    farmFinding(player),
    radarFinding(metrics, player),
  ].filter((finding): finding is Finding => finding !== null);
  return [laneFinding(metrics, player), itemFinding(metrics, player), build, ...optional].slice(
    0,
    5,
  );
}

// The whole sample review. Pure: the same input gives the same review.
export function sampleReview(input: ReviewInput): Review {
  const { metrics, changes, playerSlot } = input;
  const context: ReviewContext = { metrics, notes: notesInForce(changes) };
  const player = playerSlot === null ? undefined : playerBySlot(metrics, playerSlot);
  return {
    subject: {
      matchId: metrics.matchId,
      playerSlot,
      metricsVersion: metrics.metricsVersion,
      generator: SAMPLE_GENERATOR_ID,
    },
    turningPoints: sampleTurningPoints(metrics),
    findings: playerSlot === null ? [] : sampleFindings(context, playerSlot),
    unknowns: player === undefined ? [] : unknowns(player),
    suggestedQuestions: player === undefined ? [] : [...SAMPLE_QUESTIONS],
  };
}

const FREE_QUESTION =
  'Free questions come with the real model. For now, pick one of the suggested questions.';

function heroLabel(metrics: MatchMetrics, slot: number | null): PlayerMetrics | null {
  return slot === null ? null : (playerBySlot(metrics, slot) ?? null);
}

// A canned answer to a suggested question, built from the same data as the review.
export function sampleAnswer(
  input: ReviewInput,
  questionId: string | null,
  text: string,
): QuestionReply {
  const { metrics, changes } = input;
  const player = heroLabel(metrics, input.playerSlot);
  const question = SAMPLE_QUESTIONS.find((q) => q.id === questionId);
  if (question === undefined || player === null) {
    return { status: 'unsupported', message: FREE_QUESTION };
  }
  const hero = player.heroName;
  const base = { questionId: question.id, question: question.text || text };
  switch (question.id) {
    case 'item_timings': {
      const items = player.itemTimings.applies ? player.itemTimings.value.items : [];
      const listed = items.map((item) => `${item.name} at ${clock(item.time)}`).join(', ');
      return {
        status: 'answered',
        author: SAMPLE_AUTHOR,
        cached: false,
        answer: {
          ...base,
          answer:
            items.length === 0
              ? `${hero} bought no item of 2,000 gold or more that was not later built into another.`
              : `${hero} bought ${plural(items.length, 'major item')}: ${listed}.`,
          lookups: [{ tool: 'item_purchases', label: `item purchases of ${hero}` }],
          evidence: items.slice(0, 6).map((item) => ({
            kind: 'item_purchase',
            playerSlot: player.playerSlot,
            itemKey: item.key,
            time: item.time,
            label: `${item.name} ${clock(item.time)}`,
          })),
        },
      };
    }
    case 'biggest_fight': {
      const fights = fightsOf(metrics);
      const biggest = [...fights].sort(
        (a, b) =>
          b.fight.deaths.radiant +
            b.fight.deaths.dire -
            (a.fight.deaths.radiant + a.fight.deaths.dire) || a.index - b.index,
      )[0];
      const series = metrics.netWorthLead.applies ? metrics.netWorthLead.value.series : [];
      if (biggest === undefined) {
        return {
          status: 'answered',
          author: SAMPLE_AUTHOR,
          cached: false,
          answer: {
            ...base,
            answer: 'OpenDota found no teamfights in this match.',
            lookups: [
              { tool: 'teamfights', label: `teamfights 0:00 to ${clock(metrics.durationSeconds)}` },
            ],
            evidence: [],
          },
        };
      }
      const { fight, index } = biggest;
      const before = Math.floor(fight.start / 60);
      const after = Math.min(series.length - 1, Math.ceil(fight.end / 60) + 1);
      const range = leadRange(series, before, after);
      return {
        status: 'answered',
        author: SAMPLE_AUTHOR,
        cached: false,
        answer: {
          ...base,
          answer: `The fight from ${clock(fight.start)} to ${clock(fight.end)} had the most deaths, ${fight.deaths.radiant + fight.deaths.dire}: Radiant lost ${fight.deaths.radiant} and Dire ${fight.deaths.dire}. ${fight.gold === null ? 'Its gold is not in the data.' : `Radiant gained ${number(fight.gold.radiant)} gold in it and Dire ${number(fight.gold.dire)}.`} Whether ${hero} was in it is not in the stored metrics.`,
          lookups: [
            { tool: 'teamfights', label: `teamfights 0:00 to ${clock(metrics.durationSeconds)}` },
            ...(range === null
              ? []
              : [
                  {
                    tool: 'lead_series',
                    label: `net worth lead ${minute(range.fromMinute)} to ${minute(range.toMinute)}`,
                  },
                ]),
          ],
          evidence: [fightEvidence(fight, index), ...(range === null ? [] : [range])],
        },
      };
    }
    case 'lane': {
      const lane = laneFinding(metrics, player);
      return {
        status: 'answered',
        author: SAMPLE_AUTHOR,
        cached: false,
        answer: {
          ...base,
          answer: `${lane.claim}. ${lane.explanation}`,
          lookups: [{ tool: 'lane_result', label: `lane at 5:00 and 10:00 for ${hero}` }],
          evidence: lane.evidence,
        },
      };
    }
    case 'patch':
    default: {
      const context: ReviewContext = { metrics, notes: notesInForce(changes) };
      const heroNotes = playerNotes(context, player.playerSlot).filter(
        (note) => note.entityType === 'hero',
      );
      const range =
        changes.patches.length === 0
          ? 'the patches in force'
          : `${changes.patches.at(-1)?.patchNumber ?? ''} to ${changes.patchNumber ?? ''}`;
      return {
        status: 'answered',
        author: SAMPLE_AUTHOR,
        cached: false,
        answer: {
          ...base,
          answer:
            heroNotes.length === 0
              ? `No note in ${range} changed ${hero}.`
              : `${plural(heroNotes.length, 'note')} in ${range} changed ${hero}. The first: "${shortNote(heroNotes[0] as PatchNoteView)}"`,
          lookups: [{ tool: 'patch_notes', label: `patch notes ${range} for ${hero}` }],
          evidence: heroNotes.slice(0, 3).map((note) => ({
            kind: 'patch_note',
            noteId: note.id,
            label: `${note.patchNumber}: ${hero}`,
          })),
        },
      };
    }
  }
}

export const sampleGenerator: ReviewGenerator = {
  id: SAMPLE_GENERATOR_ID,
  review: (input) => Promise.resolve(sampleReview(input)),
  answer: (input, questionId, text) => Promise.resolve(sampleAnswer(input, questionId, text)),
};
