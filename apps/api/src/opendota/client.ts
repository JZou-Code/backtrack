import { z } from 'zod';
import {
  fetchJson,
  parseBody,
  RemoteError,
  UnexpectedResponseError,
  type Fetch,
  type JsonResponse,
} from '../http-client/index.ts';
import { matchSchema, type OpenDotaMatch } from './match-schema.ts';
import { readRateLimit, type RateLimit } from './rate-limit.ts';

export const CONSTANTS_RESOURCES = [
  'heroes',
  'items',
  'abilities',
  'hero_abilities',
  'ability_ids',
] as const;
export type ConstantsResource = (typeof CONSTANTS_RESOURCES)[number];

export interface OpenDotaClientOptions {
  baseUrl: string;
  apiKey: string | null;
  fetch: Fetch;
  timeoutMs?: number;
}

export interface MatchResult {
  match: OpenDotaMatch;
  // The response body exactly as received.
  raw: string;
  rateLimit: RateLimit;
}

export interface ParseRequestResult {
  job: { jobId: number };
  rateLimit: RateLimit;
}

export type ParseJobState =
  { status: 'finished' } | { status: 'pending'; job: Record<string, unknown> };

export interface ParseJobResult {
  state: ParseJobState;
  rateLimit: RateLimit;
}

export interface ConstantsResult {
  constants: Record<string, unknown> | unknown[];
  raw: string;
  rateLimit: RateLimit;
}

const parseRequestSchema = z.looseObject({
  job: z.looseObject({ jobId: z.number().int().positive() }),
});

// The API answers null once the job is finished and an object while it waits or runs.
const parseJobSchema = z.union([z.null(), z.looseObject({})]);

const constantsSchema = z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]);

function checkId(name: string, id: number): void {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new RangeError(`${name} must be a positive whole number`);
  }
}

export class OpenDotaClient {
  readonly #baseUrl: string;
  readonly #apiKey: string | null;
  readonly #fetch: Fetch;
  readonly #timeoutMs: number;

  constructor(options: OpenDotaClientOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.#apiKey = options.apiKey;
    this.#fetch = options.fetch;
    this.#timeoutMs = options.timeoutMs ?? 30_000;
  }

  async getMatch(matchId: number): Promise<MatchResult> {
    checkId('matchId', matchId);
    const response = await this.#call('GET', `/matches/${matchId}`);
    const match = parseBody(matchSchema, response, `OpenDota match ${matchId}`);
    if (match.match_id !== matchId) {
      throw new UnexpectedResponseError(
        `OpenDota answered match ${match.match_id} when asked for ${matchId}`,
        { status: response.status, headers: response.headers },
      );
    }
    return { match, raw: response.text, rateLimit: readRateLimit(response.headers) };
  }

  async requestParse(matchId: number): Promise<ParseRequestResult> {
    checkId('matchId', matchId);
    const response = await this.#call('POST', `/request/${matchId}`);
    const body = parseBody(parseRequestSchema, response, `OpenDota parse request ${matchId}`);
    return { job: { jobId: body.job.jobId }, rateLimit: readRateLimit(response.headers) };
  }

  async getParseJob(jobId: number): Promise<ParseJobResult> {
    checkId('jobId', jobId);
    const response = await this.#call('GET', `/request/${jobId}`);
    const body = parseBody(parseJobSchema, response, `OpenDota parse job ${jobId}`);
    const state: ParseJobState =
      body === null ? { status: 'finished' } : { status: 'pending', job: body };
    return { state, rateLimit: readRateLimit(response.headers) };
  }

  async getConstants(resource: ConstantsResource): Promise<ConstantsResult> {
    if (!CONSTANTS_RESOURCES.includes(resource)) {
      throw new RangeError(`resource must be one of ${CONSTANTS_RESOURCES.join(', ')}`);
    }
    const response = await this.#call('GET', `/constants/${resource}`);
    const constants = parseBody(constantsSchema, response, `OpenDota constants ${resource}`);
    return { constants, raw: response.text, rateLimit: readRateLimit(response.headers) };
  }

  #call(method: 'GET' | 'POST', path: string): Promise<JsonResponse> {
    const url = new URL(`${this.#baseUrl}${path}`);
    if (this.#apiKey !== null) url.searchParams.set('api_key', this.#apiKey);
    return fetchJson({
      fetch: this.#fetch,
      service: 'OpenDota',
      url,
      method,
      timeoutMs: this.#timeoutMs,
    });
  }
}

export function rateLimitOf(error: unknown): RateLimit | null {
  return error instanceof RemoteError && error.headers !== null
    ? readRateLimit(error.headers)
    : null;
}
