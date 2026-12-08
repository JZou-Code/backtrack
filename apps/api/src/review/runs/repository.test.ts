import { describe, expect, it } from 'vitest';
import { InMemoryMatchRepository } from '../../matches/index.ts';
import { runRepositoryContract } from './repository-contract.ts';
import {
  InMemoryModelAnswerRepository,
  InMemoryModelRunRepository,
  normaliseQuestion,
} from './repository.ts';

runRepositoryContract('in-memory', () => {
  const matches = new InMemoryMatchRepository();
  return Promise.resolve({
    matches,
    runs: new InMemoryModelRunRepository(matches),
    answers: new InMemoryModelAnswerRepository(),
  });
});

describe('normaliseQuestion', () => {
  it('ignores case, extra spaces and end punctuation', () => {
    expect(normaliseQuestion('  How did   my lane GO?! ')).toBe('how did my lane go');
    expect(normaliseQuestion('how did my lane go')).toBe('how did my lane go');
  });
});
