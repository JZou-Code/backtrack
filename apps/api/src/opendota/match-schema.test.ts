import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { isParsed, isRadiantPlayer, matchSchema, type OpenDotaPlayer } from './match-schema.ts';

async function fixture(name: string): Promise<unknown> {
  const url = new URL(`../../fixtures/opendota/${name}`, import.meta.url);
  return JSON.parse(await readFile(url, 'utf8')) as unknown;
}

describe('matchSchema', () => {
  it('reads a parsed match, with the time series and logs', async () => {
    const match = matchSchema.parse(await fixture('match-parsed.json'));

    expect(match).toMatchObject({
      match_id: 9124853730,
      start_time: 1796587320,
      duration: 2139,
      radiant_win: true,
      game_mode: 2,
      lobby_type: 1,
      patch: 61,
      version: 22,
    });
    expect(match.players).toHaveLength(2);
    const [radiant] = match.players;
    expect(radiant).toMatchObject({ player_slot: 0, hero_id: 7, lane_role: 2, rank_tier: 80 });
    expect(radiant?.gold_t).toEqual([63, 441, 669, 910]);
    expect(radiant?.purchase_log?.[0]).toEqual({ time: -89, key: 'branches' });
    expect(radiant?.deaths_log?.[0]).toMatchObject({ time: 234, gold_lost: 34 });
  });

  it('reads an unparsed match, where the parsed-only fields are missing', async () => {
    const match = matchSchema.parse(await fixture('match-unparsed.json'));

    expect(match.version).toBeNull();
    expect(match.players[0]?.gold_t).toBeUndefined();
    expect(match.players[0]?.purchase_log).toBeUndefined();
    expect(match.players[1]?.account_id).toBeNull();
  });

  it('keeps the fields it does not name', async () => {
    const match = matchSchema.parse(await fixture('match-parsed.json'));

    expect(match).toHaveProperty('radiant_score', 39);
    expect(match.players[0]).toHaveProperty('hero_damage', 22209);
  });

  it('rejects a match without players', async () => {
    const body = (await fixture('match-parsed.json')) as Record<string, unknown>;
    delete body.players;

    expect(matchSchema.safeParse(body).success).toBe(false);
  });

  it('rejects a player without a hero', async () => {
    const body = (await fixture('match-parsed.json')) as { players: Record<string, unknown>[] };
    delete body.players[0]?.hero_id;

    expect(matchSchema.safeParse(body).success).toBe(false);
  });
});

describe('isParsed', () => {
  it('is true when version is set', async () => {
    expect(isParsed(matchSchema.parse(await fixture('match-parsed.json')))).toBe(true);
  });

  it('is false when version is null', async () => {
    expect(isParsed(matchSchema.parse(await fixture('match-unparsed.json')))).toBe(false);
  });

  it('is false when version is missing', async () => {
    const body = (await fixture('match-unparsed.json')) as Record<string, unknown>;
    delete body.version;

    expect(isParsed(matchSchema.parse(body))).toBe(false);
  });
});

describe('isRadiantPlayer', () => {
  const player = (fields: Partial<OpenDotaPlayer>) => fields as OpenDotaPlayer;

  it('uses isRadiant when OpenDota sends it', () => {
    expect(isRadiantPlayer(player({ player_slot: 0, isRadiant: false }))).toBe(false);
  });

  it.each([
    [0, true],
    [4, true],
    [127, true],
    [128, false],
    [132, false],
  ])('reads slot %i as Radiant: %s', (slot, radiant) => {
    expect(isRadiantPlayer(player({ player_slot: slot }))).toBe(radiant);
  });
});
