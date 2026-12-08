import type { MatchMetrics, PatchChanges } from '@backtrack/shared';
import { loadGameConstants, type MetricsDeps } from '../match-metrics/index.ts';
import { toolMatchSchema, type RawValues, type ToolData } from './tools/index.ts';

async function readJson(deps: Pick<MetricsDeps, 'blobs'>, key: string): Promise<unknown> {
  const bytes = await deps.blobs.get(key);
  return bytes === null ? null : (JSON.parse(new TextDecoder().decode(bytes)) as unknown);
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// What the tools read for one match: the stored blob, its metrics, the notes in force, and the
// constants snapshot the match uses, with its raw hero, item and ability files. null when the
// match or its blob is not stored.
export async function loadToolData(
  matchId: number,
  metrics: MatchMetrics,
  changes: PatchChanges,
  deps: Pick<MetricsDeps, 'matches' | 'blobs' | 'patches' | 'constants'>,
): Promise<ToolData | null> {
  const row = await deps.matches.get(matchId);
  if (row === null) return null;
  const blob = await readJson(deps, row.rawBlobKey);
  if (blob === null) return null;
  const match = toolMatchSchema.parse(blob);
  const constants = await loadGameConstants(deps, row.patchNumber, { abilityNames: true });
  let values: RawValues | null = null;
  if (constants.patchNumber !== null) {
    const snapshots = await deps.constants.list(constants.patchNumber);
    const read = async (resource: string) => {
      const snapshot = snapshots.find((s) => s.resource === resource);
      return snapshot === undefined ? {} : record(await readJson(deps, snapshot.blobKey));
    };
    values = {
      heroes: await read('heroes'),
      items: await read('items'),
      abilities: await read('abilities'),
    };
  }
  return {
    match,
    metrics,
    changes,
    constants,
    values,
    matchPatch: row.patchNumber,
    constantsPatch: constants.patchNumber,
  };
}
