import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.ts';
import { envFileValue, readFileSecrets } from './env-file.ts';

const BASE = { DATABASE_URL: 'postgres://dota:dota@localhost:5440/dota', BLOB_DIR: 'data/blobs' };

describe('the model key', () => {
  it('reads one value from .env text, with or without quotes', () => {
    const text =
      'A=1\n# BACKTRACK_ANTHROPIC_API_KEY=old\nexport BACKTRACK_ANTHROPIC_API_KEY="sk-test"\n';

    expect(envFileValue(text, 'BACKTRACK_ANTHROPIC_API_KEY')).toBe('sk-test');
    expect(
      envFileValue('BACKTRACK_ANTHROPIC_API_KEY=\n', 'BACKTRACK_ANTHROPIC_API_KEY'),
    ).toBeNull();
    expect(envFileValue('', 'BACKTRACK_ANTHROPIC_API_KEY')).toBeNull();
  });

  it('comes from the file only: a key in the environment is never used', () => {
    const dir = mkdtempSync(join(tmpdir(), 'env-file-'));
    const file = join(dir, '.env');
    writeFileSync(file, 'BACKTRACK_ANTHROPIC_API_KEY=from-file\n');
    const env = {
      ...BASE,
      ANTHROPIC_API_KEY: 'from-shell',
      BACKTRACK_ANTHROPIC_API_KEY: 'from-shell',
    };

    expect(loadConfig(env, readFileSecrets(pathToFileURL(file))).model.apiKey).toBe('from-file');
    expect(loadConfig(env).model.apiKey).toBeNull();
    expect(readFileSecrets(pathToFileURL(join(dir, 'missing')))).toEqual({ modelApiKey: null });
  });

  it('defaults the model settings and checks them', () => {
    expect(loadConfig(BASE).model).toEqual({
      apiKey: null,
      model: 'claude-sonnet-5-5',
      effort: 'medium',
      maxSteps: 8,
      maxRunTokens: 150000,
      runsPerClient: 4,
      runsWindowSeconds: 3600,
      runsPerDay: 12,
      dailyBudgetCents: 90,
    });
    expect(() => loadConfig({ ...BASE, REVIEW_MODEL_EFFORT: 'max' })).toThrow(
      'REVIEW_MODEL_EFFORT must be low, medium or high',
    );
  });
});
