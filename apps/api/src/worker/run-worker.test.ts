import { describe, expect, it, vi } from 'vitest';
import { InMemoryQueue } from '../queue/index.ts';
import { runWorker, type Sleep } from './run-worker.ts';

type Message = { type: 'add'; value: number } | { type: 'log'; text: string };

function setup() {
  let time = Date.parse('2026-12-07T10:00:00Z');
  const now = () => new Date(time);
  const sleep = vi.fn<Sleep>((ms) => {
    time += ms;
    return Promise.resolve();
  });
  const queue = new InMemoryQueue<Message>({ now, visibilityTimeoutSeconds: 30 });
  return { queue, now, sleep, elapsedMs: () => time - Date.parse('2026-12-07T10:00:00Z') };
}

describe('runWorker', () => {
  it('returns at once on an empty queue', async () => {
    const { queue, now, sleep } = setup();

    const stats = await runWorker({
      queue,
      now,
      sleep,
      handlers: { add: vi.fn(), log: vi.fn() },
    });

    expect(stats).toEqual({ handled: 0, errors: 0, dropped: 0 });
    expect(sleep).not.toHaveBeenCalled();
  });

  it('sends each message to the handler for its type and acks it', async () => {
    const { queue, now, sleep } = setup();
    const add = vi.fn(() => Promise.resolve());
    const log = vi.fn(() => Promise.resolve());
    await queue.send({ type: 'add', value: 1 });
    await queue.send({ type: 'log', text: 'hello' });

    const stats = await runWorker({ queue, now, sleep, handlers: { add, log } });

    expect(add).toHaveBeenCalledWith({ type: 'add', value: 1 });
    expect(log).toHaveBeenCalledWith({ type: 'log', text: 'hello' });
    expect(stats).toEqual({ handled: 2, errors: 0, dropped: 0 });
    expect(queue.size).toBe(0);
  });

  it('sleeps until a delayed message is due', async () => {
    const { queue, now, sleep, elapsedMs } = setup();
    await queue.send({ type: 'add', value: 1 }, { delaySeconds: 45 });
    const add = vi.fn(() => Promise.resolve());

    await runWorker({ queue, now, sleep, handlers: { add, log: vi.fn() } });

    expect(sleep).toHaveBeenCalledWith(45_000);
    expect(elapsedMs()).toBe(45_000);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('keeps going while handlers send follow-up messages', async () => {
    const { queue, now, sleep } = setup();
    const seen: number[] = [];
    const add = async (message: { type: 'add'; value: number }) => {
      seen.push(message.value);
      if (message.value < 3) {
        await queue.send({ type: 'add', value: message.value + 1 }, { delaySeconds: 10 });
      }
    };
    await queue.send({ type: 'add', value: 1 });

    const stats = await runWorker({ queue, now, sleep, handlers: { add, log: vi.fn() } });

    expect(seen).toEqual([1, 2, 3]);
    expect(stats.handled).toBe(3);
    expect(sleep.mock.calls).toEqual([[10_000], [10_000]]);
  });

  it('leaves a message that threw unacked, so it comes back after the visibility timeout', async () => {
    const { queue, now, sleep, elapsedMs } = setup();
    const add = vi
      .fn<(message: { type: 'add'; value: number }) => Promise<void>>()
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValueOnce();
    const onError = vi.fn();
    await queue.send({ type: 'add', value: 1 });

    const stats = await runWorker({ queue, now, sleep, handlers: { add, log: vi.fn() }, onError });

    expect(stats).toEqual({ handled: 1, errors: 1, dropped: 0 });
    expect(onError).toHaveBeenCalledWith({ type: 'add', value: 1 }, new Error('busy'), 1);
    expect(elapsedMs()).toBe(30_000);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('drops a message that keeps failing, as a redrive policy would', async () => {
    const { queue, now, sleep } = setup();
    const add = vi.fn(() => Promise.reject(new Error('always')));
    const onDropped = vi.fn();
    await queue.send({ type: 'add', value: 1 });

    const stats = await runWorker({
      queue,
      now,
      sleep,
      handlers: { add, log: vi.fn() },
      maxReceiveCount: 3,
      onDropped,
    });

    expect(stats).toEqual({ handled: 0, errors: 3, dropped: 1 });
    expect(onDropped).toHaveBeenCalledWith({ type: 'add', value: 1 }, 'failed 3 times');
    expect(queue.size).toBe(0);
  });

  it('drops a message no handler knows at once', async () => {
    const { queue, now, sleep } = setup();
    const onDropped = vi.fn();
    const other = queue as unknown as InMemoryQueue<{ type: string }>;
    await other.send({ type: 'unknown' });

    const stats = await runWorker({
      queue,
      now,
      sleep,
      handlers: { add: vi.fn(), log: vi.fn() },
      onDropped,
    });

    expect(stats).toEqual({ handled: 0, errors: 0, dropped: 1 });
    expect(onDropped).toHaveBeenCalledWith(
      { type: 'unknown' },
      'no handler for message type unknown',
    );
  });

  it('reports what each handler returned', async () => {
    const { queue, now, sleep } = setup();
    const onHandled = vi.fn();
    await queue.send({ type: 'add', value: 2 });

    await runWorker({
      queue,
      now,
      sleep,
      handlers: { add: (message) => Promise.resolve(message.value * 10), log: vi.fn() },
      onHandled,
    });

    expect(onHandled).toHaveBeenCalledWith({ type: 'add', value: 2 }, 20);
  });

  it('keeps waiting for new messages until stopped when untilEmpty is false', async () => {
    const { queue, now, sleep } = setup();
    const controller = new AbortController();
    const seen: number[] = [];
    let sleeps = 0;
    const idleSleep = vi.fn<Sleep>(async (ms) => {
      sleeps += 1;
      await sleep(ms);
      if (sleeps === 2) await queue.send({ type: 'add', value: 7 });
      if (sleeps === 4) controller.abort();
    });

    const stats = await runWorker({
      queue,
      now,
      sleep: idleSleep,
      untilEmpty: false,
      signal: controller.signal,
      idleMs: 250,
      handlers: {
        add: (message) => {
          seen.push(message.value);
          return Promise.resolve();
        },
        log: vi.fn(),
      },
    });

    expect(seen).toEqual([7]);
    expect(stats.handled).toBe(1);
    expect(idleSleep.mock.calls.every(([ms]) => ms <= 250)).toBe(true);
  });

  it('never sleeps longer than idleMs while waiting for a delayed message', async () => {
    const { queue, now, sleep } = setup();
    const controller = new AbortController();
    await queue.send({ type: 'add', value: 1 }, { delaySeconds: 900 });
    const handled = vi.fn(() => {
      controller.abort();
      return Promise.resolve();
    });

    await runWorker({
      queue,
      now,
      sleep,
      untilEmpty: false,
      signal: controller.signal,
      idleMs: 60_000,
      handlers: { add: handled, log: vi.fn() },
    });

    expect(handled).toHaveBeenCalledTimes(1);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual(Array<number>(15).fill(60_000));
  });

  it('returns at once when the signal is already aborted', async () => {
    const { queue, now, sleep } = setup();
    await queue.send({ type: 'add', value: 1 });
    const controller = new AbortController();
    controller.abort();
    const add = vi.fn(() => Promise.resolve());

    await runWorker({
      queue,
      now,
      sleep,
      signal: controller.signal,
      handlers: { add, log: vi.fn() },
    });

    expect(add).not.toHaveBeenCalled();
  });
});
