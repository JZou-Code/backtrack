import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotFoundError,
  RequestFailedError,
  RetryableError,
  UnexpectedResponseError,
} from '../http-client/index.ts';
import { InMemoryPatchRepository, type PatchRepository } from '../patches/index.ts';
import { InMemoryBlobStore } from '../storage/index.ts';
import { TEST_START, valveFixtureText } from '../test-support/index.ts';
import type { ValveApi } from '../valve/index.ts';
import { fetchPatchNotes, type FetchPatchNotesDeps } from './fetch-patch-notes.ts';

const RAW = valveFixtureText('patch-notes-7.42.json');
const KEY = 'valve/patchnotes/7.42.json';

let patches: InMemoryPatchRepository;
let blobs: InMemoryBlobStore;
let getPatchNotesRaw: ReturnType<typeof vi.fn<ValveApi['getPatchNotesRaw']>>;
let deps: FetchPatchNotesDeps;
let time = TEST_START;

const visit = (patchNumber = '7.42') =>
  fetchPatchNotes({ type: 'fetch_patch_notes', patchNumber }, deps);

const answer = (raw: string) => Promise.resolve({ raw, body: JSON.parse(raw) as unknown });

beforeEach(() => {
  time = TEST_START;
  patches = new InMemoryPatchRepository([
    { patchNumber: '7.42', releasedAt: new Date(1794988800 * 1000) },
    { patchNumber: '7.08', releasedAt: new Date(1517472000 * 1000) },
  ]);
  blobs = new InMemoryBlobStore();
  getPatchNotesRaw = vi.fn<ValveApi['getPatchNotesRaw']>(() => answer(RAW));
  deps = { valve: { getPatchNotesRaw }, patches, blobs, now: () => new Date(time) };
});

describe('fetchPatchNotes', () => {
  it('stores the raw body, writes the rows and marks the notes fetched', async () => {
    const outcome = await visit();

    expect(outcome).toEqual({ action: 'loaded', patchNumber: '7.42', rows: 25, fromBlob: false });
    expect(getPatchNotesRaw).toHaveBeenCalledWith('7.42');
    expect(new TextDecoder().decode((await blobs.get(KEY)) ?? new Uint8Array())).toBe(RAW);
    expect(await patches.listNotes('7.42')).toHaveLength(25);
    expect(await patches.get('7.42')).toMatchObject({
      notesBlobKey: KEY,
      notesFetchedAt: new Date(TEST_START),
      notesStatus: 'loaded',
    });
  });

  it('does nothing for notes already fetched', async () => {
    await visit();

    expect(await visit()).toEqual({
      action: 'skipped',
      patchNumber: '7.42',
      reason: 'already_fetched',
    });
    expect(getPatchNotesRaw).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a patch it does not know', async () => {
    expect(await visit('7.99')).toEqual({
      action: 'skipped',
      patchNumber: '7.99',
      reason: 'unknown_patch',
    });
    expect(getPatchNotesRaw).not.toHaveBeenCalled();
  });

  it('records a patch Valve has no notes for, with no rows, so it is not asked again', async () => {
    getPatchNotesRaw.mockRejectedValue(new NotFoundError('Valve has no patch notes for 7.08'));

    expect(await visit('7.08')).toEqual({ action: 'not_found', patchNumber: '7.08' });
    expect(await patches.get('7.08')).toMatchObject({
      notesStatus: 'not_found',
      notesBlobKey: null,
      notesFetchedAt: new Date(TEST_START),
    });
    expect(await patches.listNotes('7.08')).toEqual([]);
    expect(blobs.keys()).toEqual([]);
    expect(await visit('7.08')).toMatchObject({ action: 'skipped', reason: 'already_fetched' });
  });

  it('records a document that holds no notes as not found, keeping its blob', async () => {
    // The shape Valve sent for 7.23 on 2026-12-07: a pointer to a separate web page, no notes.
    const pointer =
      '{"patch_number":"7.08","patch_name":"7.08","patch_timestamp":1517472000,"patch_website":"outlanders","patch_website_anchor":"PatchNotesAnchor","success":true}';
    getPatchNotesRaw.mockImplementation(() => answer(pointer));

    expect(await visit('7.08')).toEqual({ action: 'not_found', patchNumber: '7.08' });
    expect(await patches.get('7.08')).toMatchObject({
      notesStatus: 'not_found',
      notesBlobKey: 'valve/patchnotes/7.08.json',
    });
    expect(blobs.keys()).toEqual(['valve/patchnotes/7.08.json']);
  });

  it('replaces the rows on a refetch, never doubling them', async () => {
    await visit();
    // As if someone cleared the fetched mark: the handler runs again on the same patch.
    const refetching: PatchRepository = {
      list: () => patches.list(),
      listAll: () => patches.listAll(),
      listStoredNotes: (numbers, filter) => patches.listStoredNotes(numbers, filter),
      countNotes: () => patches.countNotes(),
      get: async (n) => {
        const patch = await patches.get(n);
        return patch === null ? null : { ...patch, notesFetchedAt: null, notesStatus: null };
      },
      insertMissing: (releases) => patches.insertMissing(releases),
      recordNotes: (n, outcome, now) => patches.recordNotes(n, outcome, now),
      listNotes: (n, entity) => patches.listNotes(n, entity),
      markConstantsCaptured: (n, at) => patches.markConstantsCaptured(n, at),
      forgetNotes: () => patches.forgetNotes(),
    };
    deps = { ...deps, patches: refetching };

    expect(await visit()).toMatchObject({ action: 'loaded', rows: 25, fromBlob: true });
    expect(await patches.listNotes('7.42')).toHaveLength(25);
  });

  it('rethrows a retryable error and records nothing', async () => {
    getPatchNotesRaw.mockRejectedValue(new RetryableError('Valve answered HTTP 503'));

    await expect(visit()).rejects.toThrow(RetryableError);
    expect((await patches.get('7.42'))?.notesFetchedAt).toBeNull();
    expect(blobs.keys()).toEqual([]);
  });

  it.each([
    new RequestFailedError('Valve GET /datafeed/patchnotes answered HTTP 403'),
    new UnexpectedResponseError(
      'Valve GET /datafeed/patchnotes answered with a body that is not JSON',
    ),
  ])('reports a request that failed for good and records nothing: %s', async (error) => {
    getPatchNotesRaw.mockRejectedValue(error);

    expect(await visit()).toEqual({ action: 'failed', patchNumber: '7.42', reason: error.message });
    expect((await patches.get('7.42'))?.notesFetchedAt).toBeNull();
  });

  it('keeps the blob of a document that does not match the schema, and records nothing', async () => {
    const broken = JSON.stringify({ patch_number: '7.42', patch_timestamp: 'soon' });
    getPatchNotesRaw.mockImplementation(() => answer(broken));

    const outcome = await visit();

    expect(outcome).toMatchObject({ action: 'failed', patchNumber: '7.42' });
    expect(outcome.action === 'failed' && outcome.reason).toMatch(/does not match the schema/);
    expect(blobs.keys()).toEqual([KEY]);
    expect((await patches.get('7.42'))?.notesFetchedAt).toBeNull();
  });

  it('reads a stored blob instead of asking Valve again', async () => {
    await blobs.put(KEY, RAW);

    expect(await visit()).toEqual({
      action: 'loaded',
      patchNumber: '7.42',
      rows: 25,
      fromBlob: true,
    });
    expect(getPatchNotesRaw).not.toHaveBeenCalled();
  });

  it('reports a stored blob that is not JSON', async () => {
    await blobs.put(KEY, '<html>');

    expect(await visit()).toEqual({
      action: 'failed',
      patchNumber: '7.42',
      reason: `the blob ${KEY} is not JSON`,
    });
  });

  it('refuses a document for another patch', async () => {
    const other = RAW.replace('"patch_number": "7.42"', '"patch_number": "7.41"');

    getPatchNotesRaw.mockImplementation(() => answer(other));

    expect(await visit()).toEqual({
      action: 'failed',
      patchNumber: '7.42',
      reason: 'Valve patch notes 7.42 hold patch 7.41',
    });
  });
});
