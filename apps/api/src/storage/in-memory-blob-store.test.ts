import { describe, expect, it } from 'vitest';
import { BlobKeyError } from './blob-store.ts';
import { InMemoryBlobStore } from './in-memory-blob-store.ts';

const text = (bytes: Uint8Array | null) =>
  bytes === null ? null : new TextDecoder().decode(bytes);

describe('InMemoryBlobStore', () => {
  it('reads back a string it stored', async () => {
    const store = new InMemoryBlobStore();
    await store.put('opendota/matches/1.json', '{"match_id":1}');

    expect(text(await store.get('opendota/matches/1.json'))).toBe('{"match_id":1}');
    expect(await store.exists('opendota/matches/1.json')).toBe(true);
  });

  it('keeps a copy of bytes, so later changes to them change nothing', async () => {
    const store = new InMemoryBlobStore();
    const bytes = new Uint8Array([1, 2]);
    await store.put('a.bin', bytes);
    bytes[0] = 9;

    expect(await store.get('a.bin')).toEqual(new Uint8Array([1, 2]));
  });

  it('replaces a blob under the same key and lists its keys', async () => {
    const store = new InMemoryBlobStore();
    await store.put('b.json', 'first');
    await store.put('b.json', 'second');
    await store.put('a.json', 'x');

    expect(text(await store.get('b.json'))).toBe('second');
    expect(store.keys()).toEqual(['a.json', 'b.json']);
  });

  it('returns null and false for a key it does not have', async () => {
    const store = new InMemoryBlobStore();

    expect(await store.get('missing.json')).toBeNull();
    expect(await store.exists('missing.json')).toBe(false);
  });

  it('rejects a bad key as the local store does', async () => {
    const store = new InMemoryBlobStore();

    await expect(store.put('../x', 'x')).rejects.toThrow(BlobKeyError);
    await expect(store.get('../x')).rejects.toThrow(BlobKeyError);
    await expect(store.exists('../x')).rejects.toThrow(BlobKeyError);
  });
});
