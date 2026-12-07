export interface BlobStore {
  put(key: string, body: string | Uint8Array): Promise<void>;
  // null when no blob has the key.
  get(key: string): Promise<Uint8Array | null>;
  exists(key: string): Promise<boolean>;
}

export class BlobKeyError extends Error {
  override name = 'BlobKeyError';
}

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export function assertBlobKey(key: string): void {
  const segments = key.split('/');
  if (key.length > 512 || !segments.every((segment) => SEGMENT.test(segment))) {
    throw new BlobKeyError(
      'a blob key is one or more parts joined by /, each made of letters, digits, dot, dash or underscore and not starting with a dot or dash',
    );
  }
}
