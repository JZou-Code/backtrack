import { describe, expect, it } from 'vitest';
import { createDatabase, databaseConfig } from './database.ts';

describe('databaseConfig', () => {
  it('uses pg with the URL and a pool that opens no connection until needed', () => {
    expect(databaseConfig({ databaseUrl: 'postgres://user:pass@localhost:1/none' })).toEqual({
      client: 'pg',
      connection: { connectionString: 'postgres://user:pass@localhost:1/none' },
      pool: { min: 0, max: 5 },
    });
  });

  it('takes a connection limit', () => {
    const config = databaseConfig({
      databaseUrl: 'postgres://localhost:1/none',
      maxConnections: 1,
    });

    expect(config.pool).toEqual({ min: 0, max: 1 });
  });
});

describe('createDatabase', () => {
  it('builds a knex instance without connecting', async () => {
    const db = createDatabase({ databaseUrl: 'postgres://user:pass@localhost:1/none' });

    expect(db.migrate).toBeDefined();
    await db.destroy();
  });
});
