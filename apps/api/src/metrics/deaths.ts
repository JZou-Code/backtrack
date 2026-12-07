import type { OpenDotaMatch, OpenDotaPlayer } from '../opendota/index.ts';
import type { GameConstants } from './game-constants.ts';
import { applies, notApplicable, type Block, type DeathBand, type DeathMetrics } from './types.ts';

const BAND_SECONDS = 600;

// Bands of 10 minutes from the horn to the end. A death before the horn counts in the first band.
export function deathBands(times: readonly number[], durationSeconds: number): DeathBand[] {
  const count = Math.max(1, Math.ceil(durationSeconds / BAND_SECONDS));
  const bands = Array.from({ length: count }, (_, index) => ({
    from: index * BAND_SECONDS,
    to: (index + 1) * BAND_SECONDS,
    count: 0,
  }));
  for (const time of times) {
    const index = Math.min(count - 1, Math.max(0, Math.floor(time / BAND_SECONDS)));
    const band = bands[index];
    if (band !== undefined) band.count += 1;
  }
  return bands;
}

function deathTimes(
  player: OpenDotaPlayer,
  match: OpenDotaMatch,
  constants: GameConstants,
): { source: DeathMetrics['source']; times: number[] } | { reason: string } {
  if (player.deaths_log !== null && player.deaths_log !== undefined) {
    return { source: 'deaths_log', times: player.deaths_log.map((death) => death.time) };
  }
  const others = match.players.filter((other) => other !== player);
  if (others.every((other) => other.kills_log === null || other.kills_log === undefined)) {
    return { reason: 'series missing: deaths_log and every kills_log' };
  }
  const hero = constants.heroesById.get(player.hero_id);
  if (hero === undefined) {
    return { reason: 'no deaths_log, and no hero constants to find the hero in kills_log' };
  }
  const times = others.flatMap((other) =>
    (other.kills_log ?? []).filter((kill) => kill.key === hero.unitName).map((kill) => kill.time),
  );
  return { source: 'kills_log', times };
}

// Death times from the player's own deaths_log, or else from every other player's kills_log.
export function deathMetrics(
  player: OpenDotaPlayer,
  match: OpenDotaMatch,
  constants: GameConstants,
): Block<DeathMetrics> {
  const found = deathTimes(player, match, constants);
  if ('reason' in found) return notApplicable(found.reason);
  const times = [...found.times].sort((a, b) => a - b);
  return applies({
    source: found.source,
    times,
    inFirstTenMinutes: times.filter((time) => time < BAND_SECONDS).length,
    perTenMinutes: deathBands(times, match.duration),
    total: player.deaths,
    found: times.length,
    mismatch:
      times.length === player.deaths
        ? null
        : {
            total: player.deaths,
            found: times.length,
            difference: times.length - player.deaths,
            // Checked on the stored matches: Wraith King's extra entries are kills the scoreboard
            // counts neither as deaths nor as kills; each missing entry matched a killer in
            // killed_by that is not a hero. Which entries are the extra ones is not in the data.
            kind: times.length > player.deaths ? 'more_in_logs' : 'fewer_in_logs',
          },
  });
}
