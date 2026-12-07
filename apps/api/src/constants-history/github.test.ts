import { describe, expect, it, vi } from 'vitest';
import type { Fetch } from '../http-client/index.ts';
import { InMemoryBlobStore } from '../storage/index.ts';
import { commitsBlobKey, DotaconstantsHistory, fileBlobKey, type GitHubCall } from './github.ts';

const SHA = 'a'.repeat(40);

function entry(sha: string, date: string) {
  return { sha, commit: { message: `build\n\ndetails`, committer: { date } } };
}

function urlOf(input: Parameters<Fetch>[0] | undefined): string {
  if (input instanceof URL) return input.href;
  if (typeof input === 'string') return input;
  return input?.url ?? '';
}

function setup(bodies: (url: string) => unknown) {
  const blobs = new InMemoryBlobStore();
  const calls: GitHubCall[] = [];
  const fetch = vi.fn<Fetch>((input) =>
    Promise.resolve(new Response(JSON.stringify(bodies(urlOf(input))), { status: 200 })),
  );
  const history = new DotaconstantsHistory({ fetch, blobs, onCall: (call) => calls.push(call) });
  return { blobs, calls, fetch, history };
}

describe('DotaconstantsHistory', () => {
  it('reads a page of commits once and keeps it as a blob', async () => {
    const { blobs, calls, fetch, history } = setup(() => [entry(SHA, '2026-03-25T13:10:09Z')]);

    const first = await history.commitsPage('items', 1);
    const second = await history.commitsPage('items', 1);

    expect(first).toEqual([
      { sha: SHA, committedAt: new Date('2026-03-25T13:10:09Z'), message: 'build' },
    ]);
    expect(second).toEqual(first);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(urlOf(fetch.mock.calls[0]?.[0])).toBe(
      'https://api.github.com/repos/odota/dotaconstants/commits?path=build%2Fitems.json&per_page=100&page=1',
    );
    expect(calls).toEqual([{ kind: 'api', path: 'build/items.json', page: 1 }]);
    expect(await blobs.exists(commitsBlobKey('items', 1))).toBe(true);
  });

  it('asks again when told to refresh', async () => {
    const { fetch, history } = setup(() => []);
    await history.commitsPage('items', 1);

    await history.commitsPage('items', 1, true);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('pages until a page holds fewer than 100 commits', async () => {
    const full = Array.from({ length: 100 }, (_, i) =>
      entry(i.toString(16).padStart(40, '0'), '2026-01-01T00:00:00Z'),
    );
    const { fetch, history } = setup((url) =>
      url.endsWith('page=1') ? full : [entry(SHA, '2017-01-26T04:05:48Z')],
    );

    expect(await history.allCommits('items')).toHaveLength(101);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads a file at a commit from the raw host and keeps it', async () => {
    const { calls, fetch, history } = setup(() => ({ blink: { cost: 2250 } }));

    expect(await history.fileAt(SHA, 'items')).toBe(fileBlobKey(SHA, 'items'));
    await history.fileAt(SHA, 'items');

    expect(urlOf(fetch.mock.calls[0]?.[0])).toBe(
      `https://raw.githubusercontent.com/odota/dotaconstants/${SHA}/build/items.json`,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([{ kind: 'raw', sha: SHA, file: 'items' }]);
  });

  it('refuses a commit list of the wrong shape', async () => {
    const { history } = setup(() => [{ sha: 'short' }]);

    await expect(history.commitsPage('items', 1)).rejects.toThrow(/does not match the schema/);
  });
});
