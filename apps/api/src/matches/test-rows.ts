import { fixtureMatch, type MatchFixture } from '../test-support/index.ts';
import { matchBlobKey, toMatchRows, type MatchRows } from './rows.ts';

// Rows for test writes, from the fixtures.
export function fixtureRows(
  name: MatchFixture,
  fetchedAt = new Date('2026-12-07T10:00:00Z'),
): MatchRows {
  const match = fixtureMatch(name);
  return toMatchRows(match, {
    rawBlobKey: matchBlobKey(match.match_id),
    fetchedAt,
    patchNumber: '7.42a',
  });
}
