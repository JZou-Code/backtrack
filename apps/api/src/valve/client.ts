import { z } from 'zod';
import {
  fetchJson,
  NotFoundError,
  parseBody,
  parseJson,
  UnexpectedResponseError,
  type Fetch,
} from '../http-client/index.ts';
import {
  patchListSchema,
  patchNotesSchema,
  toPatches,
  type Patch,
  type PatchNotes,
} from './schema.ts';

export interface ValveClientOptions {
  baseUrl: string;
  fetch: Fetch;
  timeoutMs?: number;
}

export interface PatchNotesResult {
  notes: PatchNotes;
  // The response body exactly as received.
  raw: string;
}

export interface RawPatchNotes {
  // The response body exactly as received.
  raw: string;
  body: unknown;
}

const failureSchema = z.looseObject({ success: z.literal(false) });

export function checkPatchVersion(version: string): void {
  if (!/^\d+\.\d+[a-z]?$/.test(version)) {
    throw new RangeError('version must be a patch number such as 7.42 or 7.42a');
  }
}

export function parsePatchNotes(body: unknown, version: string): PatchNotes {
  const notes = parseJson(patchNotesSchema, body, `Valve patch notes ${version}`);
  if (notes.patch_number !== version) {
    throw new UnexpectedResponseError(
      `Valve patch notes ${version} hold patch ${notes.patch_number}`,
    );
  }
  return notes;
}

export class ValveClient {
  readonly #baseUrl: string;
  readonly #fetch: Fetch;
  readonly #timeoutMs: number;

  constructor(options: ValveClientOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.#fetch = options.fetch;
    this.#timeoutMs = options.timeoutMs ?? 15_000;
  }

  async listPatches(): Promise<Patch[]> {
    const response = await this.#get('/patchnoteslist', {});
    return toPatches(parseBody(patchListSchema, response, 'Valve patch list'));
  }

  async getPatchNotes(version: string): Promise<PatchNotesResult> {
    const { raw, body } = await this.getPatchNotesRaw(version);
    return { notes: parsePatchNotes(body, version), raw };
  }

  // The notes document without the schema check, so it can be stored even if the check fails.
  async getPatchNotesRaw(version: string): Promise<RawPatchNotes> {
    checkPatchVersion(version);
    const response = await this.#get('/patchnotes', { version });
    if (failureSchema.safeParse(response.body).success) {
      throw new NotFoundError(`Valve has no patch notes for ${version}`, {
        status: response.status,
        headers: response.headers,
      });
    }
    return { raw: response.text, body: response.body };
  }

  #get(path: string, query: Record<string, string>) {
    const url = new URL(`${this.#baseUrl}${path}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    url.searchParams.set('language', 'english');
    return fetchJson({ fetch: this.#fetch, service: 'Valve', url, timeoutMs: this.#timeoutMs });
  }
}
