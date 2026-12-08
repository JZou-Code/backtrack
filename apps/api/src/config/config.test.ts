import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_MODEL_CONFIG, loadConfig } from './config.ts';

const required = {
  DATABASE_URL: 'postgres://dota:dota@localhost:5440/dota',
  BLOB_DIR: 'data/blobs',
};

describe('loadConfig', () => {
  it('uses the defaults when only the required variables are set', () => {
    expect(loadConfig(required)).toEqual({
      port: 3010,
      databaseUrl: 'postgres://dota:dota@localhost:5440/dota',
      blobDir: 'data/blobs',
      openDota: { baseUrl: 'https://api.opendota.com/api', apiKey: null },
      valve: { datafeedBaseUrl: 'https://www.dota2.com/datafeed' },
      parsePolicy: {
        baseDelaySeconds: 10,
        maxDelaySeconds: 900,
        maxAttempts: 8,
        graceDelaySeconds: 10,
      },
      patchSync: { notesSpacingSeconds: 1 },
      costLimits: {
        newJobsPerClient: 10,
        newJobsWindowSeconds: 3600,
        parsesPerDay: 50,
        openDotaDailyFloor: 1000,
      },
      retryPolicy: { afterFailureSeconds: 600, afterNotFoundSeconds: 86400 },
      model: { apiKey: null, ...DEFAULT_MODEL_CONFIG },
    });
  });

  it('reads every variable', () => {
    const config = loadConfig({
      PORT: '4000',
      DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/dota',
      BLOB_DIR: '/var/blobs',
      OPENDOTA_BASE_URL: 'http://localhost:4000/api',
      VALVE_DATAFEED_BASE_URL: 'https://example.test/datafeed',
      OPENDOTA_API_KEY: 'test-key',
      PARSE_BASE_DELAY_SECONDS: '5',
      PARSE_MAX_DELAY_SECONDS: '600',
      PARSE_MAX_ATTEMPTS: '3',
      PARSE_GRACE_DELAY_SECONDS: '0',
      PATCH_NOTES_SPACING_SECONDS: '2',
      NEW_JOBS_PER_CLIENT: '3',
      NEW_JOBS_WINDOW_SECONDS: '600',
      PARSES_PER_DAY: '0',
      OPENDOTA_DAILY_FLOOR: '500',
      RETRY_AFTER_FAILURE_SECONDS: '60',
      RETRY_AFTER_NOT_FOUND_SECONDS: '3600',
    });

    expect(config).toEqual({
      port: 4000,
      databaseUrl: 'postgresql://user:pass@db.example.test:5432/dota',
      blobDir: '/var/blobs',
      openDota: { baseUrl: 'http://localhost:4000/api', apiKey: 'test-key' },
      valve: { datafeedBaseUrl: 'https://example.test/datafeed' },
      parsePolicy: {
        baseDelaySeconds: 5,
        maxDelaySeconds: 600,
        maxAttempts: 3,
        graceDelaySeconds: 0,
      },
      patchSync: { notesSpacingSeconds: 2 },
      costLimits: {
        newJobsPerClient: 3,
        newJobsWindowSeconds: 600,
        parsesPerDay: 0,
        openDotaDailyFloor: 500,
      },
      retryPolicy: { afterFailureSeconds: 60, afterNotFoundSeconds: 3600 },
      model: { apiKey: null, ...DEFAULT_MODEL_CONFIG },
    });
  });

  it('drops a trailing slash from the base URLs', () => {
    const config = loadConfig({
      ...required,
      OPENDOTA_BASE_URL: 'https://example.test/api/',
      VALVE_DATAFEED_BASE_URL: 'https://example.test/datafeed//',
    });

    expect(config.openDota.baseUrl).toBe('https://example.test/api');
    expect(config.valve.datafeedBaseUrl).toBe('https://example.test/datafeed');
  });

  it('treats an empty value as unset', () => {
    const config = loadConfig({ ...required, OPENDOTA_BASE_URL: '', OPENDOTA_API_KEY: '' });

    expect(config.openDota).toEqual({ baseUrl: 'https://api.opendota.com/api', apiKey: null });
  });

  it('requires DATABASE_URL and BLOB_DIR', () => {
    expect(() => loadConfig({})).toThrow(
      new ConfigError('DATABASE_URL is required; BLOB_DIR is required'),
    );
  });

  it.each(['mysql://localhost/dota', 'localhost:5440', 'postgres://'])(
    'rejects DATABASE_URL=%s',
    (value) => {
      expect(() => loadConfig({ ...required, DATABASE_URL: value })).toThrow(
        new ConfigError('DATABASE_URL must be a postgres:// URL'),
      );
    },
  );

  it.each(['ftp://example.test', 'not a url'])('rejects OPENDOTA_BASE_URL=%s', (value) => {
    expect(() => loadConfig({ ...required, OPENDOTA_BASE_URL: value })).toThrow(
      new ConfigError('OPENDOTA_BASE_URL must be an http or https URL'),
    );
  });

  it('rejects a bad VALVE_DATAFEED_BASE_URL', () => {
    expect(() => loadConfig({ ...required, VALVE_DATAFEED_BASE_URL: 'datafeed' })).toThrow(
      new ConfigError('VALVE_DATAFEED_BASE_URL must be an http or https URL'),
    );
  });

  it('ignores variables it does not know', () => {
    expect(() => loadConfig({ ...required, HOME: '/home/someone' })).not.toThrow();
  });

  it('keeps the database password out of the error message', () => {
    let message = '';
    try {
      loadConfig({ DATABASE_URL: 'mysql://dota:secret-value@localhost/dota', BLOB_DIR: 'x' });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }

    expect(message).toBe('DATABASE_URL must be a postgres:// URL');
  });

  it.each([
    [
      'PARSE_BASE_DELAY_SECONDS',
      '0',
      'PARSE_BASE_DELAY_SECONDS must be a whole number from 1 to 900',
    ],
    [
      'PARSE_MAX_DELAY_SECONDS',
      '901',
      'PARSE_MAX_DELAY_SECONDS must be a whole number from 1 to 900',
    ],
    ['PARSE_MAX_ATTEMPTS', '0', 'PARSE_MAX_ATTEMPTS must be a whole number from 1 to 100'],
    [
      'PARSE_GRACE_DELAY_SECONDS',
      'soon',
      'PARSE_GRACE_DELAY_SECONDS must be a whole number from 0 to 900',
    ],
    ['PORT', '65536', 'PORT must be a whole number from 1 to 65535'],
    [
      'PATCH_NOTES_SPACING_SECONDS',
      '0',
      'PATCH_NOTES_SPACING_SECONDS must be a whole number from 1 to 60',
    ],
  ])('rejects %s=%s', (name, value, message) => {
    expect(() => loadConfig({ ...required, [name]: value })).toThrow(new ConfigError(message));
  });
});
