export interface RemoteErrorDetails {
  status?: number;
  headers?: Headers;
  cause?: unknown;
}

export abstract class RemoteError extends Error {
  abstract readonly retryable: boolean;
  readonly status: number | null;
  readonly headers: Headers | null;

  constructor(message: string, details: RemoteErrorDetails = {}) {
    super(message, { cause: details.cause });
    this.status = details.status ?? null;
    this.headers = details.headers ?? null;
  }
}

// HTTP 429, any 5xx, a network failure or a timeout. Trying again later can work.
export class RetryableError extends RemoteError {
  override name = 'RetryableError';
  readonly retryable = true;
}

export class NotFoundError extends RemoteError {
  override name = 'NotFoundError';
  readonly retryable = false;
}

// Any other 4xx. The same request will fail again.
export class RequestFailedError extends RemoteError {
  override name = 'RequestFailedError';
  readonly retryable = false;
}

// A 2xx whose body is not JSON or does not match the schema.
export class UnexpectedResponseError extends RemoteError {
  override name = 'UnexpectedResponseError';
  readonly retryable = false;
}
