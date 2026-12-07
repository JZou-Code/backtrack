import { RemoteError } from '../http-client/index.ts';
import {
  CONSTANTS_RESOURCES,
  type ConstantsResource,
  type OpenDotaApi,
} from '../opendota/index.ts';
import type { ConstantsSnapshotRepository, PatchRepository } from '../patches/index.ts';
import type { Clock } from '../queue/index.ts';
import type { BlobStore } from '../storage/index.ts';
import { patchAt } from '../valve/index.ts';
import { constantsBlobKey, type CaptureConstantsMessage } from './messages.ts';

export interface CaptureConstantsDeps {
  openDota: Pick<OpenDotaApi, 'getConstants'>;
  patches: PatchRepository;
  constants: ConstantsSnapshotRepository;
  blobs: BlobStore;
  now: Clock;
}

export type CaptureConstantsOutcome =
  | { action: 'skipped'; patchNumber: string; reason: 'not_latest' | 'already_captured' }
  // Lists the resources fetched on this visit. Ones stored by an earlier visit are not fetched again.
  | { action: 'captured'; patchNumber: string; resources: ConstantsResource[] }
  | { action: 'failed'; patchNumber: string; resources: ConstantsResource[]; reason: string };

// OpenDota's constants describe the current game only, so a snapshot is taken only for the
// patch in force when the handler runs.
export async function captureConstants(
  message: CaptureConstantsMessage,
  deps: CaptureConstantsDeps,
): Promise<CaptureConstantsOutcome> {
  const { patchNumber } = message;
  const now = deps.now();
  const current = patchAt(now, await deps.patches.list());
  if (current?.patchNumber !== patchNumber) {
    return { action: 'skipped', patchNumber, reason: 'not_latest' };
  }
  const patch = await deps.patches.get(patchNumber);
  if (patch === null) return { action: 'skipped', patchNumber, reason: 'not_latest' };
  const stored = new Set((await deps.constants.list(patchNumber)).map((s) => s.resource));
  // A resource added to the list later is fetched for the current patch on the next visit.
  if (patch.constantsCapturedAt !== null && CONSTANTS_RESOURCES.every((r) => stored.has(r))) {
    return { action: 'skipped', patchNumber, reason: 'already_captured' };
  }

  const fetched: ConstantsResource[] = [];
  for (const resource of CONSTANTS_RESOURCES) {
    if (stored.has(resource)) continue;
    let raw: string;
    try {
      raw = (await deps.openDota.getConstants(resource)).raw;
    } catch (error) {
      if (error instanceof RemoteError && error.retryable) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      return { action: 'failed', patchNumber, resources: fetched, reason };
    }
    const blobKey = constantsBlobKey(patchNumber, resource);
    await deps.blobs.put(blobKey, raw);
    await deps.constants.save({ patchNumber, resource, blobKey, capturedAt: now });
    fetched.push(resource);
  }

  await deps.patches.markConstantsCaptured(patchNumber, now);
  return { action: 'captured', patchNumber, resources: fetched };
}
