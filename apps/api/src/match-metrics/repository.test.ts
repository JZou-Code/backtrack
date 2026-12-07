import { InMemoryMatchRepository } from '../matches/index.ts';
import { InMemoryMatchMetricsRepository } from './repository.ts';
import { metricsRepositoryContract } from './repository-contract.ts';

metricsRepositoryContract('in-memory', () => {
  const matches = new InMemoryMatchRepository();
  return Promise.resolve({ matches, metrics: new InMemoryMatchMetricsRepository(matches) });
});
