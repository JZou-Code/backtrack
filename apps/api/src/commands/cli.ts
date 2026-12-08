import type { Knex } from 'knex';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { loadConfig, readFileSecrets, type Config } from '../config/index.ts';
import { createDatabase } from '../db/index.ts';
import type { Clock } from '../queue/index.ts';
import type { Sleep } from '../worker/index.ts';

export interface CommandContext {
  config: Config;
  db: Knex;
  now: Clock;
  sleep: Sleep;
  // Prints a line with the seconds since the command started.
  log: (line: string) => void;
}

export type Command = (argv: readonly string[], context: CommandContext) => Promise<number>;

function errorMessage(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues.map((issue) => issue.message).join('; ');
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

// Reads the config, opens the database, runs the command and closes the pool so the process exits.
export function runCommand(command: Command): void {
  const run = async (): Promise<number> => {
    const config = loadConfig(process.env, readFileSecrets());
    const now = () => new Date();
    const started = now();
    const log = (line: string) => {
      const seconds = Math.round((now().getTime() - started.getTime()) / 1000);
      console.log(`+${seconds}s ${line}`);
    };
    const db = createDatabase({ databaseUrl: config.databaseUrl, maxConnections: 2 });
    try {
      return await command(process.argv.slice(2), {
        config,
        db,
        now,
        sleep: (ms) => delay(ms),
        log,
      });
    } finally {
      await db.destroy();
    }
  };
  run().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(errorMessage(error));
      process.exitCode = 1;
    },
  );
}
