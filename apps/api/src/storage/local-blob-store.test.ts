import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BlobKeyError } from './blob-store.ts';
import { LocalBlobStore } from './local-blob-store.ts';

let dir = '';
let store: LocalBlobStore;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dota-postgame-blobs-'));
  store = new LocalBlobStore({ dir });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const text = (bytes: Uint8Array | null) =>
  bytes === null ? null : new TextDecoder().decode(bytes);

describe('LocalBlobStore', () => {
  it('reads back a string it stored', async () => {
    await store.put('matches/9124853730.json', '{"match_id":9124853730}');

    expect(text(await store.get('matches/9124853730.json'))).toBe('{"match_id":9124853730}');
  });

  it('reads back bytes it stored', async () => {
    await store.put('raw.bin', new Uint8Array([0, 1, 254, 255]));

    expect(await store.get('raw.bin')).toEqual(new Uint8Array([0, 1, 254, 255]));
  });

  it('replaces a blob stored under the same key', async () => {
    await store.put('a.json', 'first');
    await store.put('a.json', 'second');

    expect(text(await store.get('a.json'))).toBe('second');
  });

  it('returns null for a key it does not have', async () => {
    expect(await store.get('missing.json')).toBeNull();
  });

  it('says whether a key exists', async () => {
    await store.put('patches/7.42/notes.json', '{}');

    expect(await store.exists('patches/7.42/notes.json')).toBe(true);
    expect(await store.exists('patches/7.42/other.json')).toBe(false);
  });

  it('does not count a folder as a blob', async () => {
    await store.put('patches/7.42/notes.json', '{}');

    expect(await store.exists('patches/7.42')).toBe(false);
  });

  it('leaves no temporary files behind', async () => {
    await store.put('matches/1.json', '{}');

    expect(await readdir(join(dir, 'matches'))).toEqual(['1.json']);
  });

  it.each(['', '../outside.json', 'a/../../b', '/absolute.json', 'a//b', '.hidden', 'a\\b', 'a b'])(
    'rejects the key %j',
    async (key) => {
      await expect(store.put(key, 'x')).rejects.toThrow(BlobKeyError);
      await expect(store.get(key)).rejects.toThrow(BlobKeyError);
      await expect(store.exists(key)).rejects.toThrow(BlobKeyError);
    },
  );
});
