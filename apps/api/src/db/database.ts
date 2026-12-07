import knex, { type Knex } from 'knex';

export interface DatabaseOptions {
  databaseUrl: string;
  maxConnections?: number;
}

export function databaseConfig(options: DatabaseOptions): Knex.Config {
  return {
    client: 'pg',
    connection: { connectionString: options.databaseUrl },
    pool: { min: 0, max: options.maxConnections ?? 5 },
  };
}

export function createDatabase(options: DatabaseOptions): Knex {
  return knex(databaseConfig(options));
}
