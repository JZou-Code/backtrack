import type { MatchMetrics } from '@dota-postgame/shared';
import { clock, minute, number, percent } from '../format.ts';
import { sideName } from './teams.ts';

export interface Moment {
  id: string;
  // Game time in seconds the moment starts.
  time: number;
  text: string;
}

// Up to five facts about the net worth lead, by fixed rules, in time order: each side's largest
// lead, the largest change within five minutes, and the teamfight with the largest gold
// difference. When the winner came back from a deficit larger than the share the metrics count
// (WinnerDeficit), the loser's largest lead says when and by how much.
export function keyMoments(metrics: MatchMetrics): Moment[] {
  if (!metrics.netWorthLead.applies) return [];
  const lead = metrics.netWorthLead.value;
  const { winner } = lead;
  const moments: Moment[] = [];

  for (const [side, best] of [
    ['radiant', lead.largestRadiantLead],
    ['dire', lead.largestDireLead],
  ] as const) {
    if (best === null) continue;
    let text = `${sideName(side)}'s largest lead: ${number(best.value)} net worth at ${minute(best.minute)}.`;
    if (side !== winner.side && winner.behindByMoreThanThreshold && winner.worstShare !== null) {
      const worst = winner.worstShare;
      text +=
        worst.minute === best.minute
          ? ` That was ${percent(worst.share)} of both teams' gold, and ${sideName(winner.side)} still won.`
          : ` ${sideName(winner.side)} won after being ${number(worst.value)} behind at ${minute(worst.minute)}, ${percent(worst.share)} of both teams' gold.`;
    }
    moments.push({ id: `lead-${side}`, time: best.minute * 60, text });
  }

  const swing = lead.largestSwing;
  if (swing !== null && swing.change !== 0) {
    const toward = swing.change > 0 ? 'Radiant' : 'Dire';
    moments.push({
      id: 'swing',
      time: swing.fromMinute * 60,
      text: `Largest change within 5 minutes: ${number(Math.abs(swing.change))} toward ${toward}, from ${minute(swing.fromMinute)} to ${minute(swing.toMinute)}.`,
    });
  }

  if (metrics.teamfights.applies) {
    let best: { start: number; difference: number; radiant: number; dire: number } | null = null;
    for (const fight of metrics.teamfights.value.fights) {
      if (fight.gold === null) continue;
      const difference = fight.gold.radiant - fight.gold.dire;
      if (best === null || Math.abs(difference) > Math.abs(best.difference)) {
        best = { start: fight.start, difference, ...fight.deaths };
      }
    }
    if (best !== null && best.difference !== 0) {
      const gainer = best.difference > 0 ? 'Radiant' : 'Dire';
      moments.push({
        id: 'fight',
        time: best.start,
        text: `Teamfight at ${clock(best.start)} with the largest gold difference: ${gainer} gained ${number(Math.abs(best.difference))} more. Deaths: Radiant ${best.radiant}, Dire ${best.dire}.`,
      });
    }
  }

  return moments.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
}
