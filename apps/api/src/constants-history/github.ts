import { z } from 'zod';
import { fetchJson, parseJson, type Fetch } from '../http-client/index.ts';
import type { BlobStore } from '../storage/index.ts';
import type { BuildCommit } from './select.ts';

export const DOTACONSTANTS_REPO = 'odota/dotaconstants';
export const GITHUB_API = 'https://api.github.com';
export const GITHUB_RAW = 'https://raw.githubusercontent.com';
// GitHub lists at most 100 commits a page.
export const COMMITS_PER_PAGE = 100;

// The files a snapshot is made of, under build/ in the repository.
export const HISTORY_FILES = [
  'heroes',
  'items',
  'abilities',
  'ability_ids',
  'hero_abilities',
] as const;
export type HistoryFile = (typeof HISTORY_FILES)[number];

const commitsSchema = z.array(
  z.looseObject({
    sha: z.string().regex(/^[0-9a-f]{40}$/),
    commit: z.looseObject({
      message: z.string(),
      committer: z.looseObject({ date: z.iso.datetime() }),
    }),
  }),
);

export type GitHubCall =
  { kind: 'api'; path: string; page: number } | { kind: 'raw'; sha: string; file: HistoryFile };

export interface DotaconstantsHistoryOptions {
  fetch: Fetch;
  blobs: BlobStore;
  timeoutMs?: number;
  // Called before each request that goes out; never for an answer read from a blob.
  onCall?: (call: GitHubCall) => void;
}

function slug(file: HistoryFile): string {
  return `build-${file.replaceAll('_', '-')}-json`;
}

export function commitsBlobKey(file: HistoryFile, page: number): string {
  return `github/dotaconstants/commits/${slug(file)}/page-${page}.json`;
}

export function fileBlobKey(sha: string, file: HistoryFile): string {
  return `github/dotaconstants/${sha}/build/${file}.json`;
}

// Reads the history of odota/dotaconstants from GitHub without a token. Every answer is kept as a
// blob and read from there the next time, because the anonymous API allows 60 requests an hour.
export class DotaconstantsHistory {
  readonly #options: DotaconstantsHistoryOptions;

  constructor(options: DotaconstantsHistoryOptions) {
    this.#options = options;
  }

  async #cached(key: string, call: GitHubCall, url: URL, refresh: boolean): Promise<string> {
    const { blobs, fetch, onCall, timeoutMs } = this.#options;
    if (!refresh) {
      const stored = await blobs.get(key);
      if (stored !== null) return new TextDecoder().decode(stored);
    }
    onCall?.(call);
    const response = await fetchJson({
      fetch,
      service: 'GitHub',
      url,
      timeoutMs: timeoutMs ?? 60_000,
    });
    await blobs.put(key, response.text);
    return response.text;
  }

  // One page of the commits that changed build/<file>.json, newest first.
  async commitsPage(file: HistoryFile, page: number, refresh = false): Promise<BuildCommit[]> {
    const url = new URL(`${GITHUB_API}/repos/${DOTACONSTANTS_REPO}/commits`);
    url.searchParams.set('path', `build/${file}.json`);
    url.searchParams.set('per_page', String(COMMITS_PER_PAGE));
    url.searchParams.set('page', String(page));
    const text = await this.#cached(
      commitsBlobKey(file, page),
      { kind: 'api', path: `build/${file}.json`, page },
      url,
      refresh,
    );
    return parseJson(commitsSchema, JSON.parse(text), 'GitHub commits').map((entry) => ({
      sha: entry.sha,
      committedAt: new Date(entry.commit.committer.date),
      message: entry.commit.message.split('\n')[0] ?? '',
    }));
  }

  // Every commit that changed build/<file>.json, newest first. Pages stop at the first short one.
  async allCommits(file: HistoryFile, refresh = false): Promise<BuildCommit[]> {
    const commits: BuildCommit[] = [];
    for (let page = 1; ; page += 1) {
      const batch = await this.commitsPage(file, page, refresh);
      commits.push(...batch);
      if (batch.length < COMMITS_PER_PAGE) return commits;
    }
  }

  // build/<file>.json as it was at the commit. Returns the blob key it is stored under.
  async fileAt(sha: string, file: HistoryFile): Promise<string> {
    const key = fileBlobKey(sha, file);
    const url = new URL(`${GITHUB_RAW}/${DOTACONSTANTS_REPO}/${sha}/build/${file}.json`);
    const text = await this.#cached(key, { kind: 'raw', sha, file }, url, false);
    JSON.parse(text);
    return key;
  }
}
