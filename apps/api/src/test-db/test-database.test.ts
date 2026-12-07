import { describe, expect, it } from 'vitest';
import {
  databaseName,
  DEFAULT_TEST_DATABASE_URL,
  maintenanceUrl,
  testDatabaseUrl,
} from './test-database.ts';

describe('testDatabaseUrl', () => {
  it('uses dota_test on the Docker Postgres by default', () => {
    expect(testDatabaseUrl({})).toBe(DEFAULT_TEST_DATABASE_URL);
    expect(testDatabaseUrl({ TEST_DATABASE_URL: '' })).toBe(DEFAULT_TEST_DATABASE_URL);
  });

  it('takes another URL whose database ends in _test', () => {
    expect(testDatabaseUrl({ TEST_DATABASE_URL: 'postgres://u:p@host:5432/other_test' })).toBe(
      'postgres://u:p@host:5432/other_test',
    );
  });

  it.each(['postgres://dota:dota@localhost:5440/dota', 'postgres://localhost:5440/test_dota'])(
    'refuses %s, so the tests never empty a real database',
    (url) => {
      expect(() => testDatabaseUrl({ TEST_DATABASE_URL: url })).toThrow(
        'TEST_DATABASE_URL must name a database that ends in _test',
      );
    },
  );
});

describe('databaseName and maintenanceUrl', () => {
  it('reads the database name and points the same server at postgres', () => {
    expect(databaseName(DEFAULT_TEST_DATABASE_URL)).toBe('dota_test');
    expect(maintenanceUrl(DEFAULT_TEST_DATABASE_URL)).toBe(
      'postgres://dota:dota@localhost:5440/postgres',
    );
  });
});
