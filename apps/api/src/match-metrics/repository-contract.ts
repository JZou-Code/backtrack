import { beforeEach, describe, expect, it } from 'vitest';
import type { MatchRepository } from '../matches/index.ts';
import { computeMatchMetrics, EMPTY_CONSTANTS } from '../metrics/index.ts';
import { fixtureMatch } from '../test-support/index.ts';
import {
  UnknownMatchError,
  type MatchMetricsRecord,
  type MatchMetricsRepository,
} from './repository.ts';

export interface MetricsRepositories {
  matches: MatchRepository;
  metrics: MatchMetricsRepository;
}

const T0 = new Date('2026-12-07T10:00:00Z');
const T1 = new Date('2026-12-07T11:00:00Z');

function record(version: number, computedAt: Date): MatchMetricsRecord {
  const metrics = computeMatchMetrics(fixtureMatch('match-parsed.json'), EMPTY_CONSTANTS);
  return {
    matchId: 9124853730,
    metricsVersion: version,
    constantsPatch: '7.42a',
    computedAt,
    metrics: { ...metrics, metricsVersion: version },
  };
}

async function saveMatch(matches: MatchRepository) {
  const match = fixtureMatch('match-parsed.json');
  await matches.save(
    {
      matchId: match.match_id,
      startTime: new Date(match.start_time * 1000),
      durationSeconds: match.duration,
      radiantWin: match.radiant_win,
      gameMode: match.game_mode,
      lobbyType: match.lobby_type,
      opendotaPatchId: null,
      patchNumber: null,
      isParsed: true,
      rawBlobKey: 'opendota/matches/9124853730.json',
      fetchedAt: T0,
    },
    [],
  );
}

// The behaviour every implementation must share. Run on the in-memory one by npm test and on
// the knex one by npm run test:db.
export function metricsRepositoryContract(
  name: string,
  open: () => Promise<MetricsRepositories>,
): void {
  describe(`${name} match metrics`, () => {
    let repos: MetricsRepositories;

    beforeEach(async () => {
      repos = await open();
    });

    it('returns null for a match without metrics', async () => {
      expect(await repos.metrics.get(9124853730)).toBeNull();
    });

    it('reads back the metrics it stored', async () => {
      await saveMatch(repos.matches);
      const saved = record(1, T0);

      await repos.metrics.save(saved);

      expect(await repos.metrics.get(9124853730)).toEqual(saved);
    });

    it('replaces the stored metrics of a match', async () => {
      await saveMatch(repos.matches);
      await repos.metrics.save(record(1, T0));

      await repos.metrics.save(record(2, T1));

      expect(await repos.metrics.get(9124853730)).toMatchObject({
        metricsVersion: 2,
        computedAt: T1,
      });
    });

    it('refuses metrics for a match it does not have', async () => {
      await expect(repos.metrics.save(record(1, T0))).rejects.toThrow(UnknownMatchError);
    });
  });
}
