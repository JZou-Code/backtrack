import { describe, expect, it, vi } from 'vitest';
import { inMemoryWork } from '../test-support/index.ts';
import { workHandlers, type WorkResult } from './handlers.ts';
import { workMessageSchema } from './messages.ts';

describe('workHandlers', () => {
  it('has a handler for every message type', () => {
    expect(Object.keys(workHandlers(inMemoryWork().deps)).sort()).toEqual([
      'capture_constants',
      'compute_metrics',
      'fetch_patch_notes',
      'process_match',
      'sync_patches',
    ]);
  });

  it('reports each result with its message', async () => {
    const work = inMemoryWork();
    const onResult = vi.fn<(result: WorkResult) => void>();
    const handlers = workHandlers(work.deps, onResult);

    const outcome = await handlers.fetch_patch_notes({
      type: 'fetch_patch_notes',
      patchNumber: '7.42',
    });

    expect(outcome).toEqual({ action: 'skipped', patchNumber: '7.42', reason: 'unknown_patch' });
    expect(onResult).toHaveBeenCalledWith({
      type: 'fetch_patch_notes',
      message: { type: 'fetch_patch_notes', patchNumber: '7.42' },
      outcome,
    });
  });
});

describe('workMessageSchema', () => {
  it.each([
    { type: 'process_match', matchId: 1 },
    { type: 'compute_metrics', matchId: 1 },
    { type: 'sync_patches' },
    { type: 'fetch_patch_notes', patchNumber: '7.42' },
    { type: 'capture_constants', patchNumber: '7.42a' },
  ])('reads %o', (message) => {
    expect(workMessageSchema.parse(message)).toEqual(message);
  });

  it.each([{ type: 'unknown' }, { type: 'process_match' }, {}])('refuses %o', (message) => {
    expect(workMessageSchema.safeParse(message).success).toBe(false);
  });
});
