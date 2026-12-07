import type { Clock } from '../queue/index.ts';
import type { PatchNotesResult, RawPatchNotes, ValveClient } from './client.ts';
import type { Patch } from './schema.ts';

export type ValveApi = Pick<ValveClient, 'listPatches' | 'getPatchNotes' | 'getPatchNotesRaw'>;

export interface ValveCall {
  method: keyof ValveApi;
  at: Date;
  // What came back, in a few words, or the error message.
  outcome: string;
}

export interface TrackedValveClientOptions {
  now: Clock;
  onCall?: (call: ValveCall) => void;
}

// Wraps a client and keeps a log of each call. Valve sends no rate limit headers.
export class TrackedValveClient implements ValveApi {
  readonly #client: ValveApi;
  readonly #options: TrackedValveClientOptions;
  readonly #calls: ValveCall[] = [];

  constructor(client: ValveApi, options: TrackedValveClientOptions) {
    this.#client = client;
    this.#options = options;
  }

  get calls(): readonly ValveCall[] {
    return this.#calls;
  }

  listPatches(): Promise<Patch[]> {
    return this.#track(
      'listPatches',
      () => this.#client.listPatches(),
      (patches) => `${patches.length} patches`,
    );
  }

  getPatchNotes(version: string): Promise<PatchNotesResult> {
    return this.#track(
      'getPatchNotes',
      () => this.#client.getPatchNotes(version),
      (result) => `${version}, ${result.raw.length} characters`,
    );
  }

  getPatchNotesRaw(version: string): Promise<RawPatchNotes> {
    return this.#track(
      'getPatchNotesRaw',
      () => this.#client.getPatchNotesRaw(version),
      (result) => `${version}, ${result.raw.length} characters`,
    );
  }

  async #track<T>(
    method: keyof ValveApi,
    request: () => Promise<T>,
    describe: (result: T) => string,
  ): Promise<T> {
    try {
      const result = await request();
      this.#record({ method, at: this.#options.now(), outcome: describe(result) });
      return result;
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      this.#record({ method, at: this.#options.now(), outcome: message });
      throw error;
    }
  }

  #record(call: ValveCall): void {
    this.#calls.push(call);
    this.#options.onCall?.(call);
  }
}
