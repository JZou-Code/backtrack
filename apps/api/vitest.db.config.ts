import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// npm scripts run in apps/api. The repo's .env may set TEST_DATABASE_URL.
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

export default defineConfig({
  test: {
    include: ['src/**/*.db-test.ts'],
    globalSetup: ['src/test-db/global-setup.ts'],
    fileParallelism: false,
  },
});
