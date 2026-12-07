import type { RadarAxis, RadarMetrics, RadarPlayer, RadarValue } from '@dota-postgame/shared';
import { number, percent } from '../format.ts';

export const AXIS_LABELS: Record<RadarAxis, string> = {
  farm: 'Farm',
  damage: 'Damage',
  push: 'Push',
  fight: 'Fight',
  survival: 'Survival',
  support: 'Support',
};

export const AXIS_SOURCES: Record<RadarAxis, string> = {
  farm: 'net worth',
  damage: 'damage to heroes',
  push: 'damage to buildings',
  fight: 'kills and assists over team kills',
  survival: 'deaths, fewer is higher',
  support: 'healing, wards, stacks and stun time',
};

function count(value: number, noun: string): string {
  return `${number(value)} ${value === 1 ? noun : `${noun}s`}`;
}

// The raw value an axis score comes from, in words.
export function rawText(axis: RadarAxis, player: RadarPlayer): string {
  const value: RadarValue | undefined = player.values[axis];
  if (value === undefined) return 'none';
  switch (axis) {
    case 'fight':
      return `${percent(value.raw)} of team kills`;
    case 'survival':
      return value.raw === 1 ? '1 death' : `${number(value.raw)} deaths`;
    case 'support': {
      const parts = player.support;
      if (parts === null) return 'none';
      const stun = Math.round(parts.stunSeconds);
      return `${number(parts.healing)} healing, ${count(parts.wardsPlaced, 'ward')}, ${count(parts.campsStacked, 'stack')}, ${number(stun)} s of stuns`;
    }
    default:
      return number(value.raw);
  }
}

// The player shown for a side: the chosen slot when it is on that side, else the default.
export function pickPlayer(
  radar: RadarMetrics,
  side: RadarPlayer['side'],
  chosen: number | null,
): RadarPlayer | null {
  const team = radar.players.filter((player) => player.side === side);
  return (
    team.find((player) => player.playerSlot === chosen) ??
    team.find((player) => player.playerSlot === radar.defaults[side]) ??
    team[0] ??
    null
  );
}
