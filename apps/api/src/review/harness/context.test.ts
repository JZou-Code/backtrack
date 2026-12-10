import { describe, expect, it } from 'vitest';
import { toolDataFixture } from '../../test-support/index.ts';
import { notesInForce, resolveEvidence } from '../check.ts';
import { matchFacts } from '../tools/index.ts';
import { matchContext } from './context.ts';

const data = toolDataFixture();

describe('matchContext', () => {
  it('stays a few thousand tokens: measured in characters, about four to a token', () => {
    const plain = matchContext(data, null);
    const player = matchContext(data, 2);

    // Measured 2026-12-08: 3,431 characters without a player and 6,607 with Wraith King, about
    // 860 and 1,650 tokens.
    expect(plain.text.length).toBeLessThan(6000);
    expect(player.text.length).toBeLessThan(10000);
  });

  it('holds only references that resolve, and the chosen player only', () => {
    const context = matchContext(data, 2);
    const check = {
      metrics: data.metrics,
      notes: notesInForce(data.changes),
      facts: matchFacts(data),
    };

    expect(
      context.evidence.map((e) => resolveEvidence(e, check)).filter((r) => r !== null),
    ).toEqual([]);
    expect(JSON.parse(context.text)).toMatchObject({
      player: { slot: 2, hero: 'Wraith King', position: 3 },
    });
    expect(
      (JSON.parse(matchContext(data, null).text) as { player?: unknown }).player,
    ).toBeUndefined();
  });

  it('shows each reference as its id and label, and gives each five minutes of the lead one', () => {
    const context = matchContext(data, 2);
    const lead = (
      JSON.parse(context.text) as {
        netWorthLeadEvery5Minutes: { minute: number; cite: string[] }[];
      }
    ).netWorthLeadEvery5Minutes;

    expect(lead[0]?.cite).toEqual([]);
    expect(lead.find((point) => point.minute === 20)?.cite).toEqual([
      expect.stringMatching(/^e\d+: Lead 15:00 to 20:00$/) as string,
    ]);
    expect(context.citations.size).toBe(context.evidence.length);
  });

  it("gives an all-pick draft's bans as the match's, not one side's", () => {
    const draft = (JSON.parse(matchContext(data, 2).text) as { draft: Record<string, unknown> })
      .draft;

    expect(draft).not.toHaveProperty('radiant');
    expect(draft.bannedBeforeThePicks).toHaveLength(8);
    expect((draft.bannedBeforeThePicks as string[])[0]).toMatch(/^e\d+: Banned before the picks: /);
    expect(draft.bansMean).toContain('neither side banned more than the other');
    expect(draft.radiantPicks).toHaveLength(5);
  });
});
