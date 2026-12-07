import { describe, expect, it } from 'vitest';
import {
  captureConstantsMessage,
  constantsBlobKey,
  fetchPatchNotesMessage,
  patchNotesBlobKey,
  syncPatchesMessage,
} from './messages.ts';

describe('patch sync messages', () => {
  it('build each message', () => {
    expect(syncPatchesMessage()).toEqual({ type: 'sync_patches' });
    expect(fetchPatchNotesMessage('7.42a')).toEqual({
      type: 'fetch_patch_notes',
      patchNumber: '7.42a',
    });
    expect(captureConstantsMessage('7.08')).toEqual({
      type: 'capture_constants',
      patchNumber: '7.08',
    });
  });

  it.each(['', '7', '7.42ab', '../7.42'])('refuse the patch number %j', (patchNumber) => {
    expect(() => fetchPatchNotesMessage(patchNumber)).toThrow();
    expect(() => captureConstantsMessage(patchNumber)).toThrow();
  });
});

describe('blob keys', () => {
  it('put patch notes under valve and constants under opendota', () => {
    expect(patchNotesBlobKey('7.42a')).toBe('valve/patchnotes/7.42a.json');
    expect(constantsBlobKey('7.42a', 'hero_abilities')).toBe(
      'opendota/constants/7.42a/hero_abilities.json',
    );
  });
});
