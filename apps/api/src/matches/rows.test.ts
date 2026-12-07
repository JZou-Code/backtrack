import { describe, expect, it } from 'vitest';
import { matchBlobKey, toMatchRows } from './rows.ts';
import { fixtureMatch } from '../test-support/index.ts';

const fetchedAt = new Date('2026-12-07T10:00:00Z');
const context = { rawBlobKey: 'opendota/matches/9124853730.json', fetchedAt, patchNumber: '7.42a' };

describe('matchBlobKey', () => {
  it('is one fixed key per match', () => {
    expect(matchBlobKey(9124853730)).toBe('opendota/matches/9124853730.json');
  });
});

describe('toMatchRows', () => {
  it('maps a parsed match to its row', () => {
    const { match } = toMatchRows(fixtureMatch('match-parsed.json'), context);

    expect(match).toEqual({
      matchId: 9124853730,
      startTime: new Date(1796587320 * 1000),
      durationSeconds: 2139,
      radiantWin: true,
      gameMode: 2,
      lobbyType: 1,
      opendotaPatchId: 61,
      patchNumber: '7.42a',
      isParsed: true,
      rawBlobKey: 'opendota/matches/9124853730.json',
      fetchedAt,
    });
  });

  it('maps each player, with the time series and logs', () => {
    const { players } = toMatchRows(fixtureMatch('match-parsed.json'), context);

    expect(players).toHaveLength(2);
    expect(players[0]).toMatchObject({
      matchId: 9124853730,
      playerSlot: 0,
      accountId: 111111111,
      heroId: 7,
      isRadiant: true,
      kills: 8,
      deaths: 6,
      assists: 14,
      lastHits: 286,
      denies: 4,
      goldPerMin: 603,
      xpPerMin: 781,
      netWorth: 20530,
      level: 21,
      laneRole: 2,
      rankTier: 80,
      goldT: [63, 441, 669, 910],
      purchaseLog: [
        { time: -89, key: 'branches' },
        { time: -89, key: 'ward_observer' },
        { time: -89, key: 'branches' },
      ],
    });
    expect(players[1]).toMatchObject({ playerSlot: 128, isRadiant: false });
    expect(players[0]?.deathsLog?.[0]).toMatchObject({ time: 234, gold_lost: 34 });
  });

  it('gives an unparsed match null time series and a null lane role', () => {
    const { match, players } = toMatchRows(fixtureMatch('match-unparsed.json'), context);

    expect(match.isParsed).toBe(false);
    expect(players[0]).toMatchObject({
      laneRole: null,
      goldT: null,
      xpT: null,
      lhT: null,
      dnT: null,
      purchaseLog: null,
      killsLog: null,
      deathsLog: null,
    });
    expect(players[1]?.accountId).toBeNull();
  });

  it('keeps a null patch number and a missing OpenDota patch as null', () => {
    const source = { ...fixtureMatch('match-unparsed.json'), patch: undefined };

    const { match } = toMatchRows(source, { ...context, patchNumber: null });

    expect(match.patchNumber).toBeNull();
    expect(match.opendotaPatchId).toBeNull();
  });
});
