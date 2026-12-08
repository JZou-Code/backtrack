import { setTimeout as delay } from 'node:timers/promises';
import { buildLocalWork } from './app/index.ts';
import { loadConfig, readFileSecrets } from './config/index.ts';
import { createDatabase } from './db/index.ts';
import { createLocalRuntime } from './server/index.ts';

function log(line: string): void {
  console.log(`${new Date().toISOString()} ${line}`);
}

// A sleep that ends early, without an error, when the signal aborts.
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return delay(ms, undefined, { signal }).catch(() => undefined);
}

function main(): void {
  const config = loadConfig(process.env, readFileSecrets());
  const db = createDatabase({ databaseUrl: config.databaseUrl, maxConnections: 5 });
  const work = buildLocalWork({
    config,
    db,
    fetch: globalThis.fetch,
    now: () => new Date(),
    log,
    onOpenDotaCall: (call) =>
      log(
        `OpenDota ${call.method}: ${call.outcome} (left: ${call.rateLimit?.remainingMinute ?? '?'} this minute, ${call.rateLimit?.remainingDay ?? '?'} today)`,
      ),
  });
  const runtime = createLocalRuntime({
    deps: work.deps,
    queue: work.queue,
    sleep,
    log,
    review: work.review,
  });
  log(
    work.review === null
      ? 'review: sample text from templates (no model key in .env)'
      : `review: model ${work.review.setup.client.model}`,
  );

  const server = runtime.app.listen(config.port, (error) => {
    if (error) {
      console.error(`cannot listen on port ${config.port}: ${error.message}`);
      process.exitCode = 1;
      void db.destroy();
      return;
    }
    log(`listening on port ${config.port}`);
    runtime.start().catch((startError: unknown) => {
      log(
        `the worker did not start: ${startError instanceof Error ? startError.message : String(startError)}`,
      );
    });
  });

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    log('stopping');
    void (async () => {
      await runtime.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.destroy();
      log('stopped');
    })();
  };
  // on, not once: Ctrl-C reaches this process more than once (from the terminal and from each
  // parent that forwards it), and a signal with no listener would end it before it has stopped.
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
