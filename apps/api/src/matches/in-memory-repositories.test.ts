import { describe, expect, it } from 'vitest';
import { InMemoryMatchJobRepository, InMemoryMatchRepository } from './in-memory-repositories.ts';
import { repositoryContract } from './repository-contract.ts';
import { fixtureRows } from './test-rows.ts';

repositoryContract('in-memory', () =>
  Promise.resolve({
    matches: new InMemoryMatchRepository(),
    jobs: new InMemoryMatchJobRepository(),
  }),
);

describe('InMemoryMatchRepository', () => {
  it('keeps copies, so changing a saved or returned row changes nothing', async () => {
    const repo = new InMemoryMatchRepository();
    const { match, players } = fixtureRows('match-parsed.json');
    await repo.save(match, players);

    match.durationSeconds = 1;
    const read = await repo.listPlayers(match.matchId);
    read[0]?.goldT?.push(999);

    expect((await repo.get(match.matchId))?.durationSeconds).toBe(2139);
    expect((await repo.listPlayers(match.matchId))[0]?.goldT).toEqual([63, 441, 669, 910]);
  });
});
