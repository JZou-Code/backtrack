import type { MatchMetrics, Side, Teamfight } from '@backtrack/shared';
import { clock, number, signed } from '../format.ts';
import { sideName } from './teams.ts';

export type EventKind = 'teamfight' | 'tower' | 'roshan' | 'first_blood' | 'buyback' | 'pause';

export interface ChartEvent {
  id: string;
  kind: EventKind;
  // The side that gained: more gold in a fight, the tower destroyed, Roshan killed, the first
  // kill; the side that bought back. null when a fight was even, and for a pause.
  side: Side | null;
  time: number;
  // Total deaths in a teamfight. 0 for other events.
  deaths: number;
  title: string;
  facts: string[];
  // The data-evidence token of the marker, which review evidence jumps to.
  token: string;
}

function fightSide(fight: Teamfight): Side | null {
  if (fight.gold !== null && fight.gold.radiant !== fight.gold.dire) {
    return fight.gold.radiant > fight.gold.dire ? 'radiant' : 'dire';
  }
  if (fight.deaths.radiant !== fight.deaths.dire) {
    return fight.deaths.radiant < fight.deaths.dire ? 'radiant' : 'dire';
  }
  return null;
}

function fightEvent(fight: Teamfight, index: number): ChartEvent {
  const side = fightSide(fight);
  const facts = [`Deaths: Radiant ${fight.deaths.radiant}, Dire ${fight.deaths.dire}`];
  if (fight.gold !== null) {
    facts.push(
      `Gold gained: Radiant ${signed(fight.gold.radiant)}, Dire ${signed(fight.gold.dire)}`,
    );
    if (side !== null) {
      const lead = Math.abs(fight.gold.radiant - fight.gold.dire);
      facts.push(`${sideName(side)} gained ${number(lead)} more gold`);
    }
  } else {
    facts.push('Gold gained: not in the data');
  }
  return {
    id: `fight-${index}`,
    kind: 'teamfight',
    side,
    time: fight.start,
    deaths: fight.deaths.radiant + fight.deaths.dire,
    title: `Teamfight ${clock(fight.start)} to ${clock(fight.end)}`,
    facts,
    token: `fight-${index}`,
  };
}

function towerName(tier: number | null, lane: string | null): string {
  return [tier === null ? null : `tier ${tier}`, lane, 'tower'].filter((p) => p !== null).join(' ');
}

// Every event the lead chart marks, in time order.
export function chartEvents(metrics: MatchMetrics): ChartEvent[] {
  const events: ChartEvent[] = [];
  if (metrics.teamfights.applies) {
    metrics.teamfights.value.fights.forEach((fight, index) =>
      events.push(fightEvent(fight, index)),
    );
  }
  if (metrics.objectives.applies) {
    const { firstBlood, towersLost, roshanKills } = metrics.objectives.value;
    if (firstBlood !== null) {
      const { killer, victim, side } = firstBlood;
      events.push({
        id: 'first-blood',
        kind: 'first_blood',
        side,
        time: firstBlood.time,
        deaths: 0,
        title: `First blood at ${clock(firstBlood.time)}`,
        token: `objective-first_blood-${side ?? 'none'}-${firstBlood.time}`,
        facts:
          killer === null || victim === null
            ? ['The players are not in the data']
            : [`${killer.heroName} killed ${victim.heroName}`],
      });
    }
    for (const lost of ['radiant', 'dire'] as const) {
      const gainer: Side = lost === 'radiant' ? 'dire' : 'radiant';
      towersLost[lost].forEach((tower, index) => {
        const name = towerName(tower.tier, tower.lane);
        events.push({
          id: `tower-${lost}-${index}`,
          kind: 'tower',
          side: gainer,
          time: tower.time,
          deaths: 0,
          title: `${sideName(lost)} lost a tower at ${clock(tower.time)}`,
          token: `objective-tower-${lost}-${tower.time}`,
          facts: [`${name.charAt(0).toUpperCase()}${name.slice(1)}`],
        });
      });
    }
    for (const killer of ['radiant', 'dire'] as const) {
      roshanKills[killer].forEach((time, index) => {
        events.push({
          id: `roshan-${killer}-${index}`,
          kind: 'roshan',
          side: killer,
          time,
          deaths: 0,
          title: `${sideName(killer)} killed Roshan at ${clock(time)}`,
          token: `objective-roshan-${killer}-${time}`,
          facts: [],
        });
      });
    }
  }
  for (const player of metrics.players) {
    if (!player.buybacks.applies) continue;
    player.buybacks.value.forEach((time, index) => {
      events.push({
        id: `buyback-${player.playerSlot}-${index}`,
        kind: 'buyback',
        side: player.side,
        time,
        deaths: 0,
        title: `${player.heroName} bought back at ${clock(time)}`,
        token: `buyback-${player.playerSlot}-${time}`,
        facts: [],
      });
    });
  }
  if (metrics.pauses.applies) {
    for (const pause of metrics.pauses.value.pauses) {
      events.push({
        id: `pause-${pause.time}`,
        kind: 'pause',
        side: null,
        time: pause.time,
        deaths: 0,
        title: `Paused at ${clock(pause.time)}`,
        token: `pause-${pause.time}`,
        facts: [`For ${duration(pause.seconds)}; the game clock stops while paused`],
      });
    }
  }
  return events.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
}

// Seconds as "54 s" or "1:22".
export function duration(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : clock(seconds);
}
