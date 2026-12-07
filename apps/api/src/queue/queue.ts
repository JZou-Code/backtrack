export interface SendOptions {
  delaySeconds?: number;
}

export interface ReceiveOptions {
  maxMessages?: number;
}

export interface ReceivedMessage<T> {
  // Pass to ack. A message received again gets a new receipt and the old one stops working.
  receipt: string;
  message: T;
  receiveCount: number;
}

// A message that is received and not acked comes back after the visibility timeout.
export interface Queue<T> {
  send(message: T, options?: SendOptions): Promise<void>;
  receive(options?: ReceiveOptions): Promise<ReceivedMessage<T>[]>;
  ack(receipt: string): Promise<void>;
}

// A queue that can say when its next message is due. Only the local worker needs this.
export interface DrainableQueue<T> extends Queue<T> {
  // null when the queue holds no messages, delayed or in flight.
  nextVisibleAt(): Date | null;
}

export type Clock = () => Date;

// The limits SQS sets, so code written against the in-memory queue also works on SQS.
export const MAX_DELAY_SECONDS = 900;
export const MAX_RECEIVE_MESSAGES = 10;

export class QueueError extends Error {
  override name = 'QueueError';
}

function isWholeNumberIn(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function checkDelaySeconds(delaySeconds: number): number {
  if (!isWholeNumberIn(delaySeconds, 0, MAX_DELAY_SECONDS)) {
    throw new QueueError(`delaySeconds must be a whole number from 0 to ${MAX_DELAY_SECONDS}`);
  }
  return delaySeconds;
}

export function checkMaxMessages(maxMessages: number): number {
  if (!isWholeNumberIn(maxMessages, 1, MAX_RECEIVE_MESSAGES)) {
    throw new QueueError(`maxMessages must be a whole number from 1 to ${MAX_RECEIVE_MESSAGES}`);
  }
  return maxMessages;
}
