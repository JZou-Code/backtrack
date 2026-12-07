import { z } from 'zod';

const patchNumber = z.string().regex(/^\d+\.\d+[a-z]?$/, 'not a patch number such as 7.42a');

export const syncPatchesMessageSchema = z.object({ type: z.literal('sync_patches') });

export const fetchPatchNotesMessageSchema = z.object({
  type: z.literal('fetch_patch_notes'),
  patchNumber,
});

export const captureConstantsMessageSchema = z.object({
  type: z.literal('capture_constants'),
  patchNumber,
});

export type SyncPatchesMessage = z.output<typeof syncPatchesMessageSchema>;
export type FetchPatchNotesMessage = z.output<typeof fetchPatchNotesMessageSchema>;
export type CaptureConstantsMessage = z.output<typeof captureConstantsMessageSchema>;
export type PatchSyncMessage =
  SyncPatchesMessage | FetchPatchNotesMessage | CaptureConstantsMessage;

export function syncPatchesMessage(): SyncPatchesMessage {
  return { type: 'sync_patches' };
}

export function fetchPatchNotesMessage(patch: string): FetchPatchNotesMessage {
  return fetchPatchNotesMessageSchema.parse({ type: 'fetch_patch_notes', patchNumber: patch });
}

export function captureConstantsMessage(patch: string): CaptureConstantsMessage {
  return captureConstantsMessageSchema.parse({ type: 'capture_constants', patchNumber: patch });
}

export function patchNotesBlobKey(patch: string): string {
  return `valve/patchnotes/${patch}.json`;
}

export function constantsBlobKey(patch: string, resource: string): string {
  return `opendota/constants/${patch}/${resource}.json`;
}
