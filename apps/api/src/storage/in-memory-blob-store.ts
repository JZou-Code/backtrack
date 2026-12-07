import { assertBlobKey, type BlobStore } from './blob-store.ts';

export class InMemoryBlobStore implements BlobStore {
  readonly #blobs = new Map<string, Uint8Array>();

  put(key: string, body: string | Uint8Array): Promise<void> {
    return new Promise((resolve) => {
      assertBlobKey(key);
      this.#blobs.set(
        key,
        typeof body === 'string' ? new TextEncoder().encode(body) : body.slice(),
      );
      resolve();
    });
  }

  get(key: string): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      assertBlobKey(key);
      resolve(this.#blobs.get(key)?.slice() ?? null);
    });
  }

  exists(key: string): Promise<boolean> {
    return new Promise((resolve) => {
      assertBlobKey(key);
      resolve(this.#blobs.has(key));
    });
  }

  keys(): string[] {
    return [...this.#blobs.keys()].sort();
  }
}
