import { evidenceKey, type MatchFacts } from './tools/index.ts';
import type {
  Evidence,
  MatchMetrics,
  PatchChanges,
  PatchNoteView,
  PlayerMetrics,
  QuestionAnswer,
  Review,
  ReviewCheck,
  UnresolvedEvidence,
} from '@backtrack/shared';

// What a review is checked against: the stored metrics of the match and the patch notes in
// force for it. Nothing else counts as a source.
export interface ReviewContext {
  metrics: MatchMetrics;
  // Every note in force for the match, as GET /api/matches/:id/patch-notes answers them.
  notes: readonly PatchNoteView[];
  // Facts from the match data that cite-only evidence resolves against. Without them, those
  // kinds do not resolve.
  facts?: MatchFacts;
  // In a model run: the keys of the references the tools returned and the context held. A
  // reference outside them does not resolve, even when it is true.
  allowed?: ReadonlySet<string>;
}

// Purchases can come up to 90 seconds before the horn, and a kill can be logged a second after
// the last second of the match.
export const EARLIEST_TIME = -150;
export const LATE_MARGIN = 60;

export function notesInForce(changes: PatchChanges): PatchNoteView[] {
  return changes.patches.flatMap((patch) => patch.notes);
}

function playerOf(context: ReviewContext, slot: number): PlayerMetrics | undefined {
  return context.metrics.players.find((player) => player.playerSlot === slot);
}

function outsideMatch(context: ReviewContext, time: number): string | null {
  const end = context.metrics.durationSeconds + LATE_MARGIN;
  return time < EARLIEST_TIME || time > end
    ? `the time ${time} s is outside the match (0 to ${context.metrics.durationSeconds} s)`
    : null;
}

// null when the reference points at something real in this match, otherwise why not.
export function resolveEvidence(evidence: Evidence, context: ReviewContext): string | null {
  if (context.allowed !== undefined && !context.allowed.has(evidenceKey(evidence))) {
    return 'no tool returned this reference in this run, and the context did not hold it';
  }
  return resolveAgainstData(evidence, context);
}

function needFacts(context: ReviewContext): MatchFacts | string {
  return (
    context.facts ?? 'this kind is checked against the match data, which this check was not given'
  );
}

function resolveAgainstData(evidence: Evidence, context: ReviewContext): string | null {
  const { metrics } = context;
  switch (evidence.kind) {
    case 'lead_range': {
      const block = evidence.series === 'net_worth' ? metrics.netWorthLead : metrics.xpLead;
      if (!block.applies) return `the ${evidence.series} lead is not in the metrics`;
      const last = block.value.series.length - 1;
      if (evidence.fromMinute >= evidence.toMinute) return 'the range ends before it starts';
      if (evidence.toMinute > last) return `the lead series ends at minute ${last}`;
      return null;
    }
    case 'teamfight': {
      if (!metrics.teamfights.applies) return 'the teamfights are not in the metrics';
      const fight = metrics.teamfights.value.fights[evidence.index];
      if (fight === undefined) return `there is no teamfight ${evidence.index}`;
      if (fight.start !== evidence.start) {
        return `teamfight ${evidence.index} starts at ${fight.start} s, not ${evidence.start} s`;
      }
      return null;
    }
    case 'objective': {
      const late = outsideMatch(context, evidence.time);
      if (late !== null) return late;
      if (['barracks', 'aegis', 'tormentor'].includes(evidence.objective)) {
        const facts = needFacts(context);
        if (typeof facts === 'string') return facts;
        return facts.objectives.has(`${evidence.objective}|${evidence.side}|${evidence.time}`)
          ? null
          : `no ${evidence.objective} for ${evidence.side} at ${evidence.time} s`;
      }
      if (!metrics.objectives.applies) return 'the objectives are not in the metrics';
      const { firstBlood, towersLost, roshanKills } = metrics.objectives.value;
      const found =
        evidence.objective === 'first_blood'
          ? firstBlood !== null &&
            firstBlood.time === evidence.time &&
            firstBlood.side === evidence.side
          : evidence.objective === 'tower'
            ? towersLost[evidence.side].some((tower) => tower.time === evidence.time)
            : roshanKills[evidence.side].includes(evidence.time);
      return found ? null : `no ${evidence.objective} for ${evidence.side} at ${evidence.time} s`;
    }
    case 'death': {
      const late = outsideMatch(context, evidence.time);
      if (late !== null) return late;
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.deaths.applies)
        return `the deaths of slot ${evidence.playerSlot} are not in the metrics`;
      return player.deaths.value.times.includes(evidence.time)
        ? null
        : `slot ${evidence.playerSlot} has no death at ${evidence.time} s`;
    }
    case 'item_purchase': {
      const late = outsideMatch(context, evidence.time);
      if (late !== null) return late;
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.itemTimings.applies) {
        return `the item timings of slot ${evidence.playerSlot} are not in the metrics`;
      }
      return player.itemTimings.value.items.some(
        (item) => item.key === evidence.itemKey && item.time === evidence.time,
      )
        ? null
        : `slot ${evidence.playerSlot} did not buy ${evidence.itemKey} at ${evidence.time} s`;
    }
    case 'lane_result': {
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.laning.applies) return `slot ${evidence.playerSlot} has no lane data`;
      const { comparison } = player.laning.value;
      return comparison.applies && comparison.value.pair.applies
        ? null
        : `slot ${evidence.playerSlot} has no lane opponent to compare with`;
    }
    case 'position_row': {
      if (!metrics.positions.applies) return 'the positions do not apply to this match';
      return metrics.positions.value.pairs.some((pair) => pair.position === evidence.position)
        ? null
        : `there is no position ${evidence.position}`;
    }
    case 'benchmark': {
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.benchmarks.applies) return `slot ${evidence.playerSlot} has no benchmarks`;
      return evidence.stat in player.benchmarks.value
        ? null
        : `slot ${evidence.playerSlot} has no benchmark ${evidence.stat}`;
    }
    case 'radar_axis': {
      if (!metrics.radar.applies) return 'the radar does not apply to this match';
      if (!metrics.radar.value.axes.includes(evidence.axis)) {
        return `the radar has no ${evidence.axis} axis in this match`;
      }
      return metrics.radar.value.players.some((p) => p.playerSlot === evidence.playerSlot)
        ? null
        : `no player in slot ${evidence.playerSlot}`;
    }
    case 'patch_note':
      return context.notes.some((note) => note.id === evidence.noteId)
        ? null
        : `note ${evidence.noteId} is not among the notes in force for this match`;
    case 'player_series': {
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.series.applies) return `slot ${evidence.playerSlot} has no gold and xp series`;
      const last = player.series.value.gold.length - 1;
      if (evidence.fromMinute > evidence.toMinute) return 'the range ends before it starts';
      return evidence.toMinute > last
        ? `the series of slot ${evidence.playerSlot} ends at minute ${last}`
        : null;
    }
    case 'draft': {
      if (!metrics.draft.applies) return 'the draft is not in the metrics';
      return metrics.draft.value.entries.some((entry) => entry.order === evidence.order)
        ? null
        : `the draft has no entry ${evidence.order}`;
    }
    case 'buyback': {
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.buybacks.applies) return `slot ${evidence.playerSlot} has no buyback log`;
      return player.buybacks.value.includes(evidence.time)
        ? null
        : `slot ${evidence.playerSlot} did not buy back at ${evidence.time} s`;
    }
    case 'pause': {
      if (!metrics.pauses.applies) return 'the pauses are not in the metrics';
      return metrics.pauses.value.pauses.some((pause) => pause.time === evidence.time)
        ? null
        : `no pause began at ${evidence.time} s`;
    }
    case 'rune': {
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      if (!player.runes.applies) return `slot ${evidence.playerSlot} has no rune log`;
      return player.runes.value.pickups.some(
        (pickup) => pickup.time === evidence.time && pickup.code === evidence.code,
      )
        ? null
        : `slot ${evidence.playerSlot} picked up no rune ${evidence.code} at ${evidence.time} s`;
    }
    case 'damage_taken': {
      const player = playerOf(context, evidence.playerSlot);
      if (player === undefined) return `no player in slot ${evidence.playerSlot}`;
      return player.damageTaken.applies
        ? null
        : `slot ${evidence.playerSlot} has no damage taken in the metrics`;
    }
    case 'actions': {
      const facts = needFacts(context);
      if (typeof facts === 'string') return facts;
      return facts.actions.has(evidence.playerSlot)
        ? null
        : `slot ${evidence.playerSlot} has no actions in the replay`;
    }
    case 'ward': {
      const facts = needFacts(context);
      if (typeof facts === 'string') return facts;
      return facts.wards.has(`${evidence.playerSlot}|${evidence.ward}|${evidence.time}`)
        ? null
        : `slot ${evidence.playerSlot} placed no ${evidence.ward} ward at ${evidence.time} s`;
    }
    case 'income': {
      const facts = needFacts(context);
      if (typeof facts === 'string') return facts;
      return facts.income.has(`${evidence.playerSlot}|${evidence.measure}|${evidence.reason}`)
        ? null
        : `slot ${evidence.playerSlot} has no ${evidence.measure} from reason ${evidence.reason}`;
    }
    case 'damage': {
      const facts = needFacts(context);
      if (typeof facts === 'string') return facts;
      return facts.damage.has(`${evidence.playerSlot}|${evidence.target}`)
        ? null
        : `slot ${evidence.playerSlot} has no damage to ${evidence.target}`;
    }
    case 'game_value': {
      const facts = needFacts(context);
      if (typeof facts === 'string') return facts;
      return facts.gameValues.has(`${evidence.patch}|${evidence.entity}|${evidence.key}`)
        ? null
        : `the ${evidence.patch} constants used here have no ${evidence.entity} ${evidence.key}`;
    }
  }
}

// The notes in force about the player's hero or the major items the player bought.
export function playerNotes(context: ReviewContext, slot: number): PatchNoteView[] {
  const player = playerOf(context, slot);
  if (player === undefined) return [];
  const items = new Set(
    player.itemTimings.applies ? player.itemTimings.value.items.map((item) => item.key) : [],
  );
  return context.notes.filter((note) =>
    note.entityType === 'hero'
      ? note.entityId === player.heroId
      : note.entityKey !== null && items.has(note.entityKey),
  );
}

function unresolvedIn(
  where: UnresolvedEvidence['where'],
  index: number,
  evidence: readonly Evidence[],
  context: ReviewContext,
): UnresolvedEvidence[] {
  return evidence.flatMap((item) => {
    const reason = resolveEvidence(item, context);
    return reason === null ? [] : [{ where, index, evidence: item, reason }];
  });
}

// Every reference that does not resolve, and the rules on the whole review that fail. Pure.
export function checkReview(review: Review, context: ReviewContext): Omit<ReviewCheck, 'dropped'> {
  const { metrics } = context;
  const problems: string[] = [];
  const { subject } = review;
  if (subject.matchId !== metrics.matchId) {
    problems.push(`the review is of match ${subject.matchId}, not ${metrics.matchId}`);
  }
  if (subject.metricsVersion !== metrics.metricsVersion) {
    problems.push(
      `the review read metrics version ${subject.metricsVersion}, the match has ${metrics.metricsVersion}`,
    );
  }
  review.turningPoints.forEach((point, index) => {
    const { from, to } = point.time;
    const late = outsideMatch(context, from) ?? (to === null ? null : outsideMatch(context, to));
    if (late !== null) problems.push(`turning point ${index + 1}: ${late}`);
    if (to !== null && to < from) problems.push(`turning point ${index + 1} ends before it starts`);
  });
  if (subject.playerSlot !== null) {
    if (playerOf(context, subject.playerSlot) === undefined) {
      problems.push(`there is no player in slot ${subject.playerSlot}`);
    } else if (playerNotes(context, subject.playerSlot).length > 0) {
      const cites = review.findings.some(
        (finding) =>
          finding.topic === 'build' &&
          finding.evidence.some((evidence) => evidence.kind === 'patch_note'),
      );
      if (!cites) {
        problems.push(
          "the player's hero or items have notes in force, but no build finding cites one",
        );
      }
    }
  }
  return {
    unresolved: [
      ...review.turningPoints.flatMap((point, index) =>
        unresolvedIn('turning_point', index, point.evidence, context),
      ),
      ...review.findings.flatMap((finding, index) =>
        unresolvedIn('finding', index, finding.evidence, context),
      ),
    ],
    problems,
  };
}

// The review without the turning points and findings whose evidence does not resolve, and the
// check that says what was left out. A claim with a citation that points at nothing is not shown.
export function applyCheck(
  review: Review,
  context: ReviewContext,
): { review: Review; check: ReviewCheck } {
  const { unresolved, problems } = checkReview(review, context);
  const bad = (where: UnresolvedEvidence['where'], index: number) =>
    unresolved.some((item) => item.where === where && item.index === index);
  const turningPoints = review.turningPoints.filter((_, index) => !bad('turning_point', index));
  const findings = review.findings.filter((_, index) => !bad('finding', index));
  return {
    review: { ...review, turningPoints, findings },
    check: {
      unresolved,
      problems,
      dropped: {
        turningPoints: review.turningPoints.length - turningPoints.length,
        findings: review.findings.length - findings.length,
      },
    },
  };
}

// The evidence of an answer that does not resolve. An answer with any is not shown.
export function checkAnswer(answer: QuestionAnswer, context: ReviewContext): UnresolvedEvidence[] {
  return unresolvedIn('answer', 0, answer.evidence, context);
}
