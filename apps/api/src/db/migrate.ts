import { loadConfig } from '../config/index.ts';
import { createDatabase } from './database.ts';
import { migrateLatest, rollbackLatestBatch, type MigrationRun } from './migrator.ts';

const COMMANDS = {
  latest: migrateLatest,
  rollback: rollbackLatestBatch,
} as const;

function isCommand(value: string | undefined): value is keyof typeof COMMANDS {
  return value === 'latest' || value === 'rollback';
}

function report(command: keyof typeof COMMANDS, run: MigrationRun): string {
  if (run.migrations.length === 0) {
    return command === 'latest' ? 'Already up to date.' : 'Nothing to roll back.';
  }
  const verb = command === 'latest' ? 'Ran' : 'Rolled back';
  return [`${verb} batch ${run.batch}:`, ...run.migrations.map((name) => `  ${name}`)].join('\n');
}

async function main(argv: readonly string[]): Promise<void> {
  const command = argv[0];
  if (!isCommand(command)) {
    throw new Error('usage: migrate.ts latest | rollback');
  }
  const config = loadConfig(process.env);
  const db = createDatabase({ databaseUrl: config.databaseUrl, maxConnections: 1 });
  try {
    console.log(report(command, await COMMANDS[command](db)));
  } finally {
    await db.destroy();
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  process.exitCode = 1;
});
