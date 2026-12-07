import type { Clock, DrainableQueue } from '../queue/index.ts';

export interface WorkMessage {
  type: string;
}

export type Handlers<T extends WorkMessage> = {
  [K in T['type']]: (message: Extract<T, { type: K }>) => Promise<unknown>;
};

export type Sleep = (ms: number) => Promise<void>;

export interface RunWorkerOptions<T extends WorkMessage> {
  queue: DrainableQueue<T>;
  handlers: Handlers<T>;
  now: Clock;
  sleep: Sleep;
  // A message that fails this many times is dropped, as an SQS redrive policy would.
  maxReceiveCount?: number;
  // false keeps waiting for new messages until the signal aborts. Default true.
  untilEmpty?: boolean;
  signal?: AbortSignal;
  // The longest single sleep while waiting, so a stop or a new message is seen soon. Default 1000.
  idleMs?: number;
  onHandled?: (message: T, result: unknown) => void;
  onError?: (message: T, error: unknown, receiveCount: number) => void;
  onDropped?: (message: T, reason: string) => void;
}

export interface WorkerStats {
  handled: number;
  errors: number;
  dropped: number;
}

function handlerFor<T extends WorkMessage>(
  handlers: Handlers<T>,
  message: T,
): ((message: T) => Promise<unknown>) | undefined {
  // Each handler takes only its own type. The lookup by message.type keeps that true.
  const table = handlers as unknown as Partial<Record<string, (message: T) => Promise<unknown>>>;
  return Object.hasOwn(table, message.type) ? table[message.type] : undefined;
}

// Handles messages one at a time until the queue holds none, sleeping until a delayed one is due.
export async function runWorker<T extends WorkMessage>(
  options: RunWorkerOptions<T>,
): Promise<WorkerStats> {
  const { queue, handlers, now, sleep, maxReceiveCount = 5 } = options;
  const { untilEmpty = true, signal, idleMs = 1000 } = options;
  const stats: WorkerStats = { handled: 0, errors: 0, dropped: 0 };

  while (signal?.aborted !== true) {
    const [received] = await queue.receive({ maxMessages: 1 });
    if (received === undefined) {
      const next = queue.nextVisibleAt();
      if (next === null && untilEmpty) return stats;
      const due = next === null ? idleMs : Math.max(0, next.getTime() - now().getTime());
      await sleep(untilEmpty ? due : Math.min(due, idleMs));
      continue;
    }

    const { message, receipt, receiveCount } = received;
    const handler = handlerFor(handlers, message);
    if (handler === undefined) {
      await queue.ack(receipt);
      stats.dropped += 1;
      options.onDropped?.(message, `no handler for message type ${message.type}`);
      continue;
    }

    try {
      const result = await handler(message);
      await queue.ack(receipt);
      stats.handled += 1;
      options.onHandled?.(message, result);
    } catch (error) {
      stats.errors += 1;
      options.onError?.(message, error, receiveCount);
      if (receiveCount >= maxReceiveCount) {
        await queue.ack(receipt);
        stats.dropped += 1;
        options.onDropped?.(message, `failed ${receiveCount} times`);
      }
    }
  }
  return stats;
}
