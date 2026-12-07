import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import {
  NotFoundError,
  RetryableError,
  UnexpectedResponseError,
  type Fetch,
} from '../http-client/index.ts';
import { parsePatchNotes, ValveClient } from './client.ts';

const BASE_URL = 'https://valve.example.test/datafeed';

async function fixtureText(name: string): Promise<string> {
  return readFile(new URL(`../../fixtures/valve/${name}`, import.meta.url), 'utf8');
}

function answering(body: string, status = 200) {
  return vi.fn<Fetch>(() => Promise.resolve(new Response(body, { status })));
}

function calledUrl(fetch: ReturnType<typeof answering>): URL {
  const input = fetch.mock.calls[0]?.[0];
  if (!(input instanceof URL)) throw new Error('expected fetch to be called with a URL');
  return input;
}

const clientWith = (fetch: Fetch) => new ValveClient({ baseUrl: BASE_URL, fetch });

describe('ValveClient.listPatches', () => {
  it('calls GET /patchnoteslist in English', async () => {
    const fetch = answering(await fixtureText('patch-list.json'));

    await clientWith(fetch).listPatches();

    expect(calledUrl(fetch).href).toBe(`${BASE_URL}/patchnoteslist?language=english`);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('returns each patch with its release time as a date', async () => {
    const patches = await clientWith(answering(await fixtureText('patch-list.json'))).listPatches();

    expect(patches).toHaveLength(6);
    expect(patches[0]).toEqual({
      patchNumber: '7.41',
      patchName: '7.41',
      releasedAt: new Date(1774335600 * 1000),
    });
    expect(patches.at(-1)?.patchNumber).toBe('7.42a');
  });

  it('uses the patch number when the name is missing', async () => {
    const body = '{"patches":[{"patch_number":"7.42","patch_timestamp":1794988800}]}';

    const [patch] = await clientWith(answering(body)).listPatches();

    expect(patch?.patchName).toBe('7.42');
  });

  it('fails when the list is missing', async () => {
    const result = clientWith(answering('{"success":true}')).listPatches();

    await expect(result).rejects.toThrow(UnexpectedResponseError);
    await expect(result).rejects.toThrow('Valve patch list does not match the schema at patches');
  });

  it('makes HTTP 503 retryable', async () => {
    await expect(clientWith(answering('', 503)).listPatches()).rejects.toThrow(RetryableError);
  });
});

describe('ValveClient.getPatchNotes', () => {
  it('calls GET /patchnotes with the version, in English', async () => {
    const fetch = answering(await fixtureText('patch-notes-7.42.json'));

    await clientWith(fetch).getPatchNotes('7.42');

    const url = calledUrl(fetch);
    expect(url.pathname).toBe('/datafeed/patchnotes');
    expect(url.searchParams.get('version')).toBe('7.42');
    expect(url.searchParams.get('language')).toBe('english');
  });

  it('returns the parsed notes and the body as received', async () => {
    const text = await fixtureText('patch-notes-7.42.json');

    const result = await clientWith(answering(text)).getPatchNotes('7.42');

    expect(result.raw).toBe(text);
    expect(result.notes.patch_number).toBe('7.42');
    expect(result.notes.heroes).toHaveLength(2);
    expect(result.notes.items).toHaveLength(3);
    expect(result.notes.general_notes).toHaveLength(1);
    expect(result.notes.neutral_creeps).toHaveLength(1);
  });

  it.each(['', '7', '7.42ab', '../7.42', '7.42&language=x'])(
    'refuses version %j without calling',
    async (version) => {
      const fetch = answering('{}');

      await expect(clientWith(fetch).getPatchNotes(version)).rejects.toThrow(RangeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('makes success false a not-found error', async () => {
    const result = clientWith(answering('{"success":false}')).getPatchNotes('7.99');

    await expect(result).rejects.toThrow(NotFoundError);
    await expect(result).rejects.toThrow('Valve has no patch notes for 7.99');
  });

  it('makes HTTP 404 a not-found error', async () => {
    await expect(clientWith(answering('', 404)).getPatchNotes('7.99')).rejects.toThrow(
      NotFoundError,
    );
  });

  it('fails when a note has no text', async () => {
    const body = JSON.stringify({
      patch_number: '7.42',
      patch_timestamp: 1794988800,
      heroes: [{ hero_id: 1, hero_notes: [{ indent_level: 1 }] }],
    });

    await expect(clientWith(answering(body)).getPatchNotes('7.42')).rejects.toThrow(
      'Valve patch notes 7.42 does not match the schema at heroes.0.hero_notes.0.note',
    );
  });
});

describe('ValveClient.getPatchNotesRaw', () => {
  it('returns the body as received without checking it against the schema', async () => {
    const fetch = answering('{"patch_number":"7.42","something":"new"}');

    const result = await clientWith(fetch).getPatchNotesRaw('7.42');

    expect(result).toEqual({
      raw: '{"patch_number":"7.42","something":"new"}',
      body: { patch_number: '7.42', something: 'new' },
    });
    expect(calledUrl(fetch).searchParams.get('version')).toBe('7.42');
  });

  it('makes success false a not-found error', async () => {
    await expect(
      clientWith(answering('{"success":false}')).getPatchNotesRaw('7.99'),
    ).rejects.toThrow(NotFoundError);
  });

  it('refuses a bad version without calling', async () => {
    const fetch = answering('{}');

    await expect(clientWith(fetch).getPatchNotesRaw('7.42ab')).rejects.toThrow(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('parsePatchNotes', () => {
  it('reads a document for the patch asked for', async () => {
    const body: unknown = JSON.parse(await fixtureText('patch-notes-7.42.json'));

    expect(parsePatchNotes(body, '7.42').heroes).toHaveLength(2);
  });

  it('refuses a document for another patch', async () => {
    const body: unknown = JSON.parse(await fixtureText('patch-notes-7.42.json'));

    expect(() => parsePatchNotes(body, '7.42a')).toThrow(
      new UnexpectedResponseError('Valve patch notes 7.42a hold patch 7.42'),
    );
  });

  it('names the paths that do not match', () => {
    expect(() => parsePatchNotes({ patch_number: '7.42' }, '7.42')).toThrow(
      'Valve patch notes 7.42 does not match the schema at patch_timestamp',
    );
  });
});
