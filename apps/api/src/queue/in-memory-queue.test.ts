import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryQueue } from './in-memory-queue.ts';
import { QueueError } from './queue.ts';

interface Job {
  matchId: number;
}

let time = 0;
const now = () => new Date(time);
const advance = (seconds: number) => {
  time += seconds * 1000;
};

beforeEach(() => {
  time = Date.parse('2026-12-07T00:00:00Z');
});

const queueWith = (visibilityTimeoutSeconds?: number) =>
  new InMemoryQueue<Job>({ now, visibilityTimeoutSeconds });

const ids = (received: { message: Job }[]) => received.map((r) => r.message.matchId);

describe('InMemoryQueue', () => {
  it('returns nothing when empty', async () => {
    expect(await queueWith().receive()).toEqual([]);
  });

  it('hands out a message with a receipt and a receive count of 1', async () => {
    const queue = queueWith();
    await queue.send({ matchId: 1 });

    const [received] = await queue.receive();

    expect(received?.message).toEqual({ matchId: 1 });
    expect(received?.receiveCount).toBe(1);
    expect(received?.receipt).toEqual(expect.any(String));
  });

  it('receives one message unless asked for more, oldest first', async () => {
    const queue = queueWith();
    await queue.send({ matchId: 1 });
    await queue.send({ matchId: 2 });
    await queue.send({ matchId: 3 });

    expect(ids(await queue.receive())).toEqual([1]);
    expect(ids(await queue.receive({ maxMessages: 10 }))).toEqual([2, 3]);
  });

  it('holds a delayed message until its delay has passed', async () => {
    const queue = queueWith();
    await queue.send({ matchId: 1 }, { delaySeconds: 20 });

    advance(19);
    expect(await queue.receive()).toEqual([]);

    advance(1);
    expect(ids(await queue.receive())).toEqual([1]);
  });

  it('orders by the time a message becomes due, not the time it was sent', async () => {
    const queue = queueWith();
    await queue.send({ matchId: 1 }, { delaySeconds: 60 });
    await queue.send({ matchId: 2 }, { delaySeconds: 10 });
    await queue.send({ matchId: 3 });

    advance(60);

    expect(ids(await queue.receive({ maxMessages: 10 }))).toEqual([3, 2, 1]);
  });

  it('removes a message once it is acked', async () => {
    const queue = queueWith(30);
    await queue.send({ matchId: 1 });
    const [received] = await queue.receive();

    await queue.ack(received?.receipt ?? '');
    advance(31);

    expect(await queue.receive()).toEqual([]);
    expect(queue.size).toBe(0);
  });

  it('hides a received message until the visibility timeout ends, then hands it out again', async () => {
    const queue = queueWith(30);
    await queue.send({ matchId: 1 });
    await queue.receive();

    advance(29);
    expect(await queue.receive()).toEqual([]);

    advance(1);
    const [again] = await queue.receive();
    expect(again?.message).toEqual({ matchId: 1 });
    expect(again?.receiveCount).toBe(2);
  });

  it('ignores an old receipt once the message was received again', async () => {
    const queue = queueWith(30);
    await queue.send({ matchId: 1 });
    const [first] = await queue.receive();
    advance(30);
    const [second] = await queue.receive();

    await queue.ack(first?.receipt ?? '');
    expect(queue.size).toBe(1);

    await queue.ack(second?.receipt ?? '');
    expect(queue.size).toBe(0);
  });

  it('ignores a receipt it never gave out', async () => {
    const queue = queueWith();
    await queue.send({ matchId: 1 });

    await queue.ack('not-a-receipt');

    expect(queue.size).toBe(1);
  });

  it('keeps a copy, so changing the sent object later changes nothing', async () => {
    const queue = queueWith();
    const job = { matchId: 1 };
    await queue.send(job);
    job.matchId = 2;

    expect(ids(await queue.receive())).toEqual([1]);
  });

  it.each([-1, 1.5, 901])('rejects delaySeconds %d', async (delaySeconds) => {
    await expect(queueWith().send({ matchId: 1 }, { delaySeconds })).rejects.toThrow(
      new QueueError('delaySeconds must be a whole number from 0 to 900'),
    );
  });

  it('accepts the largest delay SQS allows', async () => {
    const queue = queueWith();
    await queue.send({ matchId: 1 }, { delaySeconds: 900 });

    advance(900);

    expect(ids(await queue.receive())).toEqual([1]);
  });

  it.each([0, 11, 2.5])('rejects maxMessages %d', async (maxMessages) => {
    await expect(queueWith().receive({ maxMessages })).rejects.toThrow(
      new QueueError('maxMessages must be a whole number from 1 to 10'),
    );
  });

  it('rejects a negative visibility timeout', () => {
    expect(() => queueWith(-1)).toThrow(QueueError);
  });

  describe('nextVisibleAt', () => {
    it('is null for an empty queue', () => {
      expect(queueWith().nextVisibleAt()).toBeNull();
    });

    it('is the time the earliest delayed message becomes due', async () => {
      const queue = queueWith();
      await queue.send({ matchId: 1 }, { delaySeconds: 60 });
      await queue.send({ matchId: 2 }, { delaySeconds: 10 });

      expect(queue.nextVisibleAt()).toEqual(new Date(time + 10_000));
    });

    it('counts a message in flight at the end of its visibility timeout', async () => {
      const queue = queueWith(30);
      await queue.send({ matchId: 1 });
      await queue.receive();

      expect(queue.nextVisibleAt()).toEqual(new Date(time + 30_000));
    });

    it('is null again once every message is acked', async () => {
      const queue = queueWith();
      await queue.send({ matchId: 1 });
      const [received] = await queue.receive();
      await queue.ack(received?.receipt ?? '');

      expect(queue.nextVisibleAt()).toBeNull();
    });
  });
});
