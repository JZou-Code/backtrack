import { describe, expect, it } from 'vitest';
import { processMatchMessage, processMatchMessageSchema } from './messages.ts';

describe('processMatchMessage', () => {
  it('builds the message for a match', () => {
    expect(processMatchMessage(9124853730)).toEqual({
      type: 'process_match',
      matchId: 9124853730,
    });
  });

  it.each([0, -1, 1.5])('refuses match id %d', (matchId) => {
    expect(() => processMatchMessage(matchId)).toThrow();
  });

  it('refuses a message of another type', () => {
    expect(processMatchMessageSchema.safeParse({ type: 'sync_patch', matchId: 1 }).success).toBe(
      false,
    );
  });
});
