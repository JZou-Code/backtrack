import type { Clock } from '../queue/index.ts';
import {
  rateLimitOf,
  type ConstantsResource,
  type ConstantsResult,
  type MatchResult,
  type OpenDotaClient,
  type ParseJobResult,
  type ParseRequestResult,
} from './client.ts';
import type { RateLimit } from './rate-limit.ts';

export type OpenDotaApi = Pick<
  OpenDotaClient,
  'getMatch' | 'requestParse' | 'getParseJob' | 'getConstants'
>;

export interface OpenDotaCall {
  method: keyof OpenDotaApi;
  at: Date;
  // What came back, in a few words, or the error message.
  outcome: string;
  rateLimit: RateLimit | null;
}

export interface TrackedOpenDotaClientOptions {
  now: Clock;
  onCall?: (call: OpenDotaCall) => void;
}

const MAX_JOB_TEXT = 300;

function describeParseJob(result: ParseJobResult): string {
  if (result.state.status === 'finished') return 'finished (null)';
  const text = JSON.stringify(result.state.job);
  return `pending ${text.length > MAX_JOB_TEXT ? `${text.slice(0, MAX_JOB_TEXT)}...` : text}`;
}

// Wraps a client and keeps a log of each call and the rate limit it reported.
export class TrackedOpenDotaClient implements OpenDotaApi {
  readonly #client: OpenDotaApi;
  readonly #options: TrackedOpenDotaClientOptions;
  readonly #calls: OpenDotaCall[] = [];

  constructor(client: OpenDotaApi, options: TrackedOpenDotaClientOptions) {
    this.#client = client;
    this.#options = options;
  }

  get calls(): readonly OpenDotaCall[] {
    return this.#calls;
  }

  get lastRateLimit(): RateLimit | null {
    for (let index = this.#calls.length - 1; index >= 0; index -= 1) {
      const rateLimit = this.#calls[index]?.rateLimit;
      if (rateLimit !== null && rateLimit !== undefined) return rateLimit;
    }
    return null;
  }

  getMatch(matchId: number): Promise<MatchResult> {
    return this.#track(
      'getMatch',
      () => this.#client.getMatch(matchId),
      (result) => `match ${result.match.match_id}, version ${result.match.version ?? 'null'}`,
    );
  }

  requestParse(matchId: number): Promise<ParseRequestResult> {
    return this.#track(
      'requestParse',
      () => this.#client.requestParse(matchId),
      (result) => `job ${result.job.jobId}`,
    );
  }

  getParseJob(jobId: number): Promise<ParseJobResult> {
    return this.#track('getParseJob', () => this.#client.getParseJob(jobId), describeParseJob);
  }

  getConstants(resource: ConstantsResource): Promise<ConstantsResult> {
    return this.#track(
      'getConstants',
      () => this.#client.getConstants(resource),
      (result) => `${result.raw.length} characters`,
    );
  }

  async #track<T extends { rateLimit: RateLimit }>(
    method: keyof OpenDotaApi,
    request: () => Promise<T>,
    describe: (result: T) => string,
  ): Promise<T> {
    try {
      const result = await request();
      this.#record({
        method,
        at: this.#options.now(),
        outcome: describe(result),
        rateLimit: result.rateLimit,
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      this.#record({
        method,
        at: this.#options.now(),
        outcome: message,
        rateLimit: rateLimitOf(error),
      });
      throw error;
    }
  }

  #record(call: OpenDotaCall): void {
    this.#calls.push(call);
    this.#options.onCall?.(call);
  }
}
