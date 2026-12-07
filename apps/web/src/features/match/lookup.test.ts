import type { JobView, MatchState } from '@dota-postgame/shared';
import { describe, expect, it } from 'vitest';
import { INVALID_ID, parseMatchIdInput, statusText } from './lookup.ts';

const job = (fields: Partial<JobView>): JobView => ({
  matchId: 1,
  status: 'queued',
  attempts: 0,
  lastError: null,
  matchNotFound: false,
  parseNotRequested: false,
  retry: null,
  nextCheckAt: null,
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-07T10:00:00.000Z',
  ...fields,
});

const loaded = (fields: Partial<JobView>, unreachable = false) => ({
  kind: 'loaded' as const,
  matchId: 1,
  state: { job: job(fields), match: null, metrics: null } satisfies MatchState,
  unreachable,
  notice: null,
});

describe('parseMatchIdInput', () => {
  it('reads a whole number in range', () => {
    expect(parseMatchIdInput(' 8855104859 ')).toEqual({ ok: true, matchId: 8855104859 });
  });

  it.each(['', 'abc', '0', '-5', '1.5', '1e3', '100000000001', '9999999999999'])(
    'refuses %j',
    (text) => {
      expect(parseMatchIdInput(text)).toEqual({ ok: false, message: INVALID_ID });
    },
  );
});

describe('statusText', () => {
  it('says what each job status means', () => {
    expect(statusText(loaded({ status: 'queued' }))).toBe(
      'Match 1 is queued. It will be fetched from OpenDota shortly.',
    );
    expect(statusText(loaded({ status: 'parse_requested', attempts: 3 }))).toBe(
      'OpenDota is parsing the replay. This can take a few minutes. Checks so far: 3.',
    );
    expect(statusText(loaded({ status: 'done' }))).toBe('Match 1 is done.');
    expect(statusText(loaded({ status: 'done_unparsed', lastError: 'no data' }))).toBe(
      'OpenDota did not parse match 1, so only the basic data is shown. Reason: no data',
    );
    expect(statusText(loaded({ status: 'failed', lastError: 'boom' }))).toBe(
      'Match 1 could not be processed: boom',
    );
    expect(statusText(loaded({ status: 'failed', matchNotFound: true }))).toBe(
      'OpenDota has no match with id 1.',
    );
  });

  it('adds a note when a refresh could not reach the API', () => {
    expect(statusText(loaded({ status: 'queued' }, true))).toContain(
      'The API cannot be reached right now; trying again.',
    );
  });

  it('says what the new states mean', () => {
    expect(statusText({ kind: 'not_submitted', matchId: 1 })).toBe(
      'Match 1 has not been looked up yet. Press Look up to fetch it from OpenDota.',
    );
    expect(statusText({ kind: 'submitting', matchId: 1, mode: 'open' })).toBe('Opening match 1.');
    expect(statusText({ kind: 'submitting', matchId: 1, mode: 'submit' })).toBe('Sending match 1.');
    expect(
      statusText({ kind: 'limited', matchId: 1, message: 'too many', retryAfterSeconds: 60 }),
    ).toBe('too many');
    expect(
      statusText({ ...loaded({ status: 'failed', lastError: 'x' }), notice: 'Not yet.' }),
    ).toBe('Match 1 could not be processed: x Not yet.');
    expect(
      statusText(
        loaded({
          status: 'done_unparsed',
          parseNotRequested: true,
          lastError: 'parsing was not requested',
        }),
      ),
    ).toBe('Match 1 has only its basic data: parsing was not requested.');
  });
});
