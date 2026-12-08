import { readFileSync } from 'node:fs';
import { MODEL_KEY_NAME, type FileSecrets } from './config.ts';

// The repository's .env file: apps/api/src/config is four folders below the repository root.
export const REPO_ENV_FILE = new URL('../../../../.env', import.meta.url);

// One value from a .env file's text, as KEY=value lines; quotes around the value are removed.
export function envFileValue(text: string, name: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match === null || match[1] !== name) continue;
    const value = (match[2] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2');
    return value === '' ? null : value;
  }
  return null;
}

// The model key from this repository's .env file, read from the file itself. A key in the shell
// environment, under any name, is never used.
export function readFileSecrets(file: URL = REPO_ENV_FILE): FileSecrets {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return { modelApiKey: null };
  }
  return { modelApiKey: envFileValue(text, MODEL_KEY_NAME) };
}
