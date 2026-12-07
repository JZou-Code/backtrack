import { describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../http-client/index.ts';
import { TrackedValveClient, type ValveApi } from './tracked-client.ts';

const T0 = new Date('2026-12-07T10:00:00Z');

function fake() {
  return {
    listPatches: vi.fn<ValveApi['listPatches']>(),
    getPatchNotes: vi.fn<ValveApi['getPatchNotes']>(),
    getPatchNotesRaw: vi.fn<ValveApi['getPatchNotesRaw']>(),
  };
}

describe('TrackedValveClient', () => {
  it('passes calls through and logs each one', async () => {
    const api = fake();
    api.listPatches.mockResolvedValue([
      { patchNumber: '7.42', patchName: '7.42', releasedAt: new Date(0) },
    ]);
    api.getPatchNotesRaw.mockResolvedValue({ raw: '{"a":1}', body: { a: 1 } });
    const onCall = vi.fn();
    const client = new TrackedValveClient(api, { now: () => T0, onCall });

    expect(await client.listPatches()).toHaveLength(1);
    expect(await client.getPatchNotesRaw('7.42')).toEqual({ raw: '{"a":1}', body: { a: 1 } });

    expect(client.calls).toEqual([
      { method: 'listPatches', at: T0, outcome: '1 patches' },
      { method: 'getPatchNotesRaw', at: T0, outcome: '7.42, 7 characters' },
    ]);
    expect(onCall).toHaveBeenCalledTimes(2);
  });

  it('logs an error and throws it again', async () => {
    const api = fake();
    api.getPatchNotesRaw.mockRejectedValue(new NotFoundError('Valve has no patch notes for 7.08'));
    const client = new TrackedValveClient(api, { now: () => T0 });

    await expect(client.getPatchNotesRaw('7.08')).rejects.toThrow(NotFoundError);

    expect(client.calls).toEqual([
      {
        method: 'getPatchNotesRaw',
        at: T0,
        outcome: 'NotFoundError: Valve has no patch notes for 7.08',
      },
    ]);
  });
});
