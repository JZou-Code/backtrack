import type { OpenDotaMatch, OpenDotaPlayer } from '../opendota/index.ts';
import {
  applies,
  notApplicable,
  type Block,
  type ConnectionMetrics,
  type Disconnect,
  type PauseMetrics,
} from './types.ts';

// What the parser records (odota/parser, read 2026-12-08): pauses only for replays from patch
// 7.32e on, with game time stopped while paused; connection_log entries from the chat events
// "disconnected, waiting for reconnect" and "reconnected"; buyback_log one entry per buyback.
// Every time is game seconds from the horn.

// The match's pauses. A parse without the pauses field predates 7.32e or the parser's support.
export function pauseMetrics(match: OpenDotaMatch): Block<PauseMetrics> {
  const pauses = match.pauses;
  if (pauses === null || pauses === undefined) {
    return notApplicable(
      'the parse holds no pause data; OpenDota records pauses from patch 7.32e on',
    );
  }
  const list = pauses
    .filter((pause) => pause.duration > 0)
    .map((pause) => ({ time: pause.time, seconds: pause.duration }))
    .sort((a, b) => a.time - b.time);
  return applies({
    pauses: list,
    totalSeconds: list.reduce((sum, pause) => sum + pause.seconds, 0),
  });
}

// One player's disconnects: each disconnect runs to the next reconnect, or to the end of the game
// when none follows. A reconnect with no disconnect before it (a player joining late, or a
// disconnect the game did not announce) has no start, so it is left out.
export function connectionMetrics(
  player: OpenDotaPlayer,
  duration: number,
): Block<ConnectionMetrics> {
  const log = player.connection_log;
  if (log === null || log === undefined) return notApplicable('the parse holds no connection log');
  const disconnects: Disconnect[] = [];
  let open: number | null = null;
  for (const entry of [...log].sort((a, b) => a.time - b.time)) {
    if (entry.event === 'disconnect' && open === null) open = entry.time;
    if (entry.event === 'reconnect' && open !== null) {
      disconnects.push({ from: open, to: entry.time });
      open = null;
    }
  }
  if (open !== null) disconnects.push({ from: open, to: null });
  const afterHorn = (d: Disconnect) =>
    Math.max(0, Math.min(d.to ?? duration, duration) - Math.max(d.from, 0));
  return applies({
    disconnects,
    secondsDisconnected: disconnects.reduce((sum, d) => sum + afterHorn(d), 0),
  });
}

// Game seconds of each buyback.
export function buybackTimes(player: OpenDotaPlayer): Block<number[]> {
  const log = player.buyback_log;
  if (log === null || log === undefined) return notApplicable('the parse holds no buyback log');
  return applies(log.map((entry) => entry.time).sort((a, b) => a - b));
}
