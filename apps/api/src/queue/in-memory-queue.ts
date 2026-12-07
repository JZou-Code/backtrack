import { randomUUID } from 'node:crypto';
import {
  checkDelaySeconds,
  checkMaxMessages,
  QueueError,
  type Clock,
  type DrainableQueue,
  type ReceiveOptions,
  type ReceivedMessage,
  type SendOptions,
} from './queue.ts';

export interface InMemoryQueueOptions {
  now: Clock;
  visibilityTimeoutSeconds?: number;
}

interface Entry<T> {
  sequence: number;
  message: T;
  visibleAt: number;
  receiveCount: number;
  receipt: string | null;
}

export class InMemoryQueue<T> implements DrainableQueue<T> {
  readonly #now: Clock;
  readonly #visibilityTimeoutMs: number;
  #entries: Entry<T>[] = [];
  #nextSequence = 0;

  constructor(options: InMemoryQueueOptions) {
    const { now, visibilityTimeoutSeconds = 30 } = options;
    if (!Number.isInteger(visibilityTimeoutSeconds) || visibilityTimeoutSeconds < 0) {
      throw new QueueError('visibilityTimeoutSeconds must be a whole number of 0 or more');
    }
    this.#now = now;
    this.#visibilityTimeoutMs = visibilityTimeoutSeconds * 1000;
  }

  send(message: T, options: SendOptions = {}): Promise<void> {
    return new Promise((resolve) => {
      const delaySeconds = checkDelaySeconds(options.delaySeconds ?? 0);
      this.#entries.push({
        sequence: this.#nextSequence++,
        // A copy, as SQS would serialise it, so later changes by the sender do not leak in.
        message: structuredClone(message),
        visibleAt: this.#now().getTime() + delaySeconds * 1000,
        receiveCount: 0,
        receipt: null,
      });
      resolve();
    });
  }

  receive(options: ReceiveOptions = {}): Promise<ReceivedMessage<T>[]> {
    return new Promise((resolve) => {
      const maxMessages = checkMaxMessages(options.maxMessages ?? 1);
      const now = this.#now().getTime();
      const due = this.#entries
        .filter((entry) => entry.visibleAt <= now)
        .sort((a, b) => a.visibleAt - b.visibleAt || a.sequence - b.sequence)
        .slice(0, maxMessages);
      resolve(
        due.map((entry) => {
          entry.receiveCount += 1;
          entry.receipt = randomUUID();
          entry.visibleAt = now + this.#visibilityTimeoutMs;
          return {
            receipt: entry.receipt,
            message: structuredClone(entry.message),
            receiveCount: entry.receiveCount,
          };
        }),
      );
    });
  }

  ack(receipt: string): Promise<void> {
    this.#entries = this.#entries.filter((entry) => entry.receipt !== receipt);
    return Promise.resolve();
  }

  get size(): number {
    return this.#entries.length;
  }

  nextVisibleAt(): Date | null {
    if (this.#entries.length === 0) return null;
    return new Date(Math.min(...this.#entries.map((entry) => entry.visibleAt)));
  }
}
