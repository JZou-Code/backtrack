import { prepareTestDatabase, testDatabaseUrl } from './test-database.ts';

export async function setup(): Promise<void> {
  await prepareTestDatabase(testDatabaseUrl(process.env));
}
