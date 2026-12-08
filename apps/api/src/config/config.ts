import { z } from 'zod';

export const DEFAULT_OPENDOTA_BASE_URL = 'https://api.opendota.com/api';
export const DEFAULT_VALVE_DATAFEED_BASE_URL = 'https://www.dota2.com/datafeed';

// How long to wait between checks on an OpenDota parse, in seconds.
export interface ParsePolicy {
  baseDelaySeconds: number;
  maxDelaySeconds: number;
  maxAttempts: number;
  graceDelaySeconds: number;
}

export const DEFAULT_PARSE_POLICY: ParsePolicy = {
  baseDelaySeconds: 10,
  maxDelaySeconds: 900,
  maxAttempts: 8,
  graceDelaySeconds: 10,
};

export interface PatchSyncPolicy {
  // Seconds between two patch notes requests to Valve.
  notesSpacingSeconds: number;
}

export const DEFAULT_PATCH_SYNC_POLICY: PatchSyncPolicy = { notesSpacingSeconds: 1 };

// Limits for an open page. docs/decisions.md says how these numbers were chosen.
export interface CostLimits {
  // New jobs, retries included, one client may start in one window.
  newJobsPerClient: number;
  newJobsWindowSeconds: number;
  // Parse requests to OpenDota across all clients in one UTC day.
  parsesPerDay: number;
  // No parse is requested while OpenDota's remaining daily calls are below this.
  openDotaDailyFloor: number;
}

export const DEFAULT_COST_LIMITS: CostLimits = {
  newJobsPerClient: 10,
  newJobsWindowSeconds: 3600,
  parsesPerDay: 50,
  openDotaDailyFloor: 1000,
};

// When a job that ended badly may be tried again.
export interface RetryPolicy {
  // After a failure other than a missing match.
  afterFailureSeconds: number;
  // After OpenDota answered that it has no such match.
  afterNotFoundSeconds: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  afterFailureSeconds: 600,
  afterNotFoundSeconds: 86400,
};

export const DEFAULT_PORT = 3010;

// Model runs. The default model and the limits are reasoned in docs/review.md: about NZ$50 a month,
// some US$29 at the time, is 90 US cents a day.
export const MODEL_EFFORTS = ['low', 'medium', 'high'] as const;

export interface ModelConfig {
  // From this repository's .env file only, never from the shell environment. null: no model,
  // the sample generator serves the review.
  apiKey: string | null;
  model: string;
  effort: (typeof MODEL_EFFORTS)[number];
  maxSteps: number;
  maxRunTokens: number;
  runsPerClient: number;
  runsWindowSeconds: number;
  runsPerDay: number;
  dailyBudgetCents: number;
}

export const DEFAULT_MODEL_CONFIG: Omit<ModelConfig, 'apiKey'> = {
  model: 'claude-sonnet-5-5',
  effort: 'medium',
  maxSteps: 8,
  maxRunTokens: 150_000,
  runsPerClient: 4,
  runsWindowSeconds: 3600,
  runsPerDay: 12,
  dailyBudgetCents: 90,
};

// The name of the key in this repository's .env file. Not ANTHROPIC_API_KEY, so a key set in the
// shell for other work is never picked up.
export const MODEL_KEY_NAME = 'BACKTRACK_ANTHROPIC_API_KEY';

// Values that are read from the repository's .env file directly, not from process.env.
export interface FileSecrets {
  modelApiKey: string | null;
}

export const NO_FILE_SECRETS: FileSecrets = { modelApiKey: null };

export interface Config {
  // The port the API listens on.
  port: number;
  databaseUrl: string;
  blobDir: string;
  openDota: { baseUrl: string; apiKey: string | null };
  valve: { datafeedBaseUrl: string };
  parsePolicy: ParsePolicy;
  patchSync: PatchSyncPolicy;
  costLimits: CostLimits;
  retryPolicy: RetryPolicy;
  model: ModelConfig;
}

export type Env = Readonly<Record<string, string | undefined>>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function baseUrl(name: string) {
  return z
    .url({ protocol: /^https?$/, error: `${name} must be an http or https URL` })
    .transform((url) => url.replace(/\/+$/, ''));
}

function wholeNumber(name: string, min: number, max: number) {
  const message = `${name} must be a whole number from ${min} to ${max}`;
  return z
    .string()
    .regex(/^\d+$/, message)
    .transform(Number)
    .refine((value) => value >= min && value <= max, message);
}

// 900 seconds is the longest delay SQS allows on a message.
const envSchema = z.object({
  PORT: wholeNumber('PORT', 1, 65535).default(DEFAULT_PORT),
  DATABASE_URL: z
    .string({ error: 'DATABASE_URL is required' })
    .regex(/^postgres(ql)?:\/\/\S+$/, 'DATABASE_URL must be a postgres:// URL'),
  BLOB_DIR: z.string({ error: 'BLOB_DIR is required' }),
  OPENDOTA_BASE_URL: baseUrl('OPENDOTA_BASE_URL').default(DEFAULT_OPENDOTA_BASE_URL),
  VALVE_DATAFEED_BASE_URL: baseUrl('VALVE_DATAFEED_BASE_URL').default(
    DEFAULT_VALVE_DATAFEED_BASE_URL,
  ),
  OPENDOTA_API_KEY: z.string().optional(),
  PARSE_BASE_DELAY_SECONDS: wholeNumber('PARSE_BASE_DELAY_SECONDS', 1, 900).default(
    DEFAULT_PARSE_POLICY.baseDelaySeconds,
  ),
  PARSE_MAX_DELAY_SECONDS: wholeNumber('PARSE_MAX_DELAY_SECONDS', 1, 900).default(
    DEFAULT_PARSE_POLICY.maxDelaySeconds,
  ),
  PARSE_MAX_ATTEMPTS: wholeNumber('PARSE_MAX_ATTEMPTS', 1, 100).default(
    DEFAULT_PARSE_POLICY.maxAttempts,
  ),
  PARSE_GRACE_DELAY_SECONDS: wholeNumber('PARSE_GRACE_DELAY_SECONDS', 0, 900).default(
    DEFAULT_PARSE_POLICY.graceDelaySeconds,
  ),
  PATCH_NOTES_SPACING_SECONDS: wholeNumber('PATCH_NOTES_SPACING_SECONDS', 1, 60).default(
    DEFAULT_PATCH_SYNC_POLICY.notesSpacingSeconds,
  ),
  NEW_JOBS_PER_CLIENT: wholeNumber('NEW_JOBS_PER_CLIENT', 1, 10000).default(
    DEFAULT_COST_LIMITS.newJobsPerClient,
  ),
  NEW_JOBS_WINDOW_SECONDS: wholeNumber('NEW_JOBS_WINDOW_SECONDS', 60, 86400).default(
    DEFAULT_COST_LIMITS.newJobsWindowSeconds,
  ),
  PARSES_PER_DAY: wholeNumber('PARSES_PER_DAY', 0, 10000).default(DEFAULT_COST_LIMITS.parsesPerDay),
  OPENDOTA_DAILY_FLOOR: wholeNumber('OPENDOTA_DAILY_FLOOR', 0, 1000000).default(
    DEFAULT_COST_LIMITS.openDotaDailyFloor,
  ),
  RETRY_AFTER_FAILURE_SECONDS: wholeNumber('RETRY_AFTER_FAILURE_SECONDS', 0, 604800).default(
    DEFAULT_RETRY_POLICY.afterFailureSeconds,
  ),
  RETRY_AFTER_NOT_FOUND_SECONDS: wholeNumber('RETRY_AFTER_NOT_FOUND_SECONDS', 0, 604800).default(
    DEFAULT_RETRY_POLICY.afterNotFoundSeconds,
  ),
  REVIEW_MODEL: z
    .string()
    .regex(/^[a-z0-9.-]{3,60}$/, 'REVIEW_MODEL must be a model id such as claude-opus-5-5')
    .default(DEFAULT_MODEL_CONFIG.model),
  REVIEW_MODEL_EFFORT: z
    .enum(MODEL_EFFORTS, { error: 'REVIEW_MODEL_EFFORT must be low, medium or high' })
    .default(DEFAULT_MODEL_CONFIG.effort),
  MODEL_MAX_STEPS: wholeNumber('MODEL_MAX_STEPS', 2, 30).default(DEFAULT_MODEL_CONFIG.maxSteps),
  MODEL_MAX_RUN_TOKENS: wholeNumber('MODEL_MAX_RUN_TOKENS', 10000, 2000000).default(
    DEFAULT_MODEL_CONFIG.maxRunTokens,
  ),
  MODEL_RUNS_PER_CLIENT: wholeNumber('MODEL_RUNS_PER_CLIENT', 0, 10000).default(
    DEFAULT_MODEL_CONFIG.runsPerClient,
  ),
  MODEL_RUNS_WINDOW_SECONDS: wholeNumber('MODEL_RUNS_WINDOW_SECONDS', 60, 86400).default(
    DEFAULT_MODEL_CONFIG.runsWindowSeconds,
  ),
  MODEL_RUNS_PER_DAY: wholeNumber('MODEL_RUNS_PER_DAY', 0, 100000).default(
    DEFAULT_MODEL_CONFIG.runsPerDay,
  ),
  MODEL_DAILY_BUDGET_CENTS: wholeNumber('MODEL_DAILY_BUDGET_CENTS', 0, 100000).default(
    DEFAULT_MODEL_CONFIG.dailyBudgetCents,
  ),
});

export function loadConfig(env: Env, files: FileSecrets = NO_FILE_SECRETS): Config {
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(set);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((issue) => issue.message).join('; '));
  }
  const { DATABASE_URL, BLOB_DIR, OPENDOTA_BASE_URL, VALVE_DATAFEED_BASE_URL, OPENDOTA_API_KEY } =
    result.data;
  return {
    port: result.data.PORT,
    databaseUrl: DATABASE_URL,
    blobDir: BLOB_DIR,
    openDota: { baseUrl: OPENDOTA_BASE_URL, apiKey: OPENDOTA_API_KEY ?? null },
    valve: { datafeedBaseUrl: VALVE_DATAFEED_BASE_URL },
    parsePolicy: {
      baseDelaySeconds: result.data.PARSE_BASE_DELAY_SECONDS,
      maxDelaySeconds: result.data.PARSE_MAX_DELAY_SECONDS,
      maxAttempts: result.data.PARSE_MAX_ATTEMPTS,
      graceDelaySeconds: result.data.PARSE_GRACE_DELAY_SECONDS,
    },
    patchSync: { notesSpacingSeconds: result.data.PATCH_NOTES_SPACING_SECONDS },
    costLimits: {
      newJobsPerClient: result.data.NEW_JOBS_PER_CLIENT,
      newJobsWindowSeconds: result.data.NEW_JOBS_WINDOW_SECONDS,
      parsesPerDay: result.data.PARSES_PER_DAY,
      openDotaDailyFloor: result.data.OPENDOTA_DAILY_FLOOR,
    },
    retryPolicy: {
      afterFailureSeconds: result.data.RETRY_AFTER_FAILURE_SECONDS,
      afterNotFoundSeconds: result.data.RETRY_AFTER_NOT_FOUND_SECONDS,
    },
    model: {
      apiKey: files.modelApiKey,
      model: result.data.REVIEW_MODEL,
      effort: result.data.REVIEW_MODEL_EFFORT,
      maxSteps: result.data.MODEL_MAX_STEPS,
      maxRunTokens: result.data.MODEL_MAX_RUN_TOKENS,
      runsPerClient: result.data.MODEL_RUNS_PER_CLIENT,
      runsWindowSeconds: result.data.MODEL_RUNS_WINDOW_SECONDS,
      runsPerDay: result.data.MODEL_RUNS_PER_DAY,
      dailyBudgetCents: result.data.MODEL_DAILY_BUDGET_CENTS,
    },
  };
}
