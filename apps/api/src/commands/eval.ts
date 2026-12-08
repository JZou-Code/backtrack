import { readFileSync } from 'node:fs';
import { buildLocalWork } from '../app/index.ts';
import { getMatchPatchChanges, getMatchState } from '../match-api/index.ts';
import { checkAnswer, loadToolData, notesInForce } from '../review/index.ts';
import { echoModel, evalSetSchema, scoreAnswer } from '../review/eval/eval.ts';
import { answerQuestionWithModel, costUsd, DEFAULT_CAPS } from '../review/harness/index.ts';
import { matchFacts } from '../review/tools/index.ts';
import { runCommand } from './cli.ts';

const USAGE = 'usage: npm run eval -w apps/api [-- --real] [--set evals/questions.json]';

// Runs an eval set against the echo stand-in, or with --real against the configured model, which
// costs money. Reads stored matches only; writes nothing.
runCommand(async (argv, { config, db, now, log }) => {
  const real = argv.includes('--real');
  const setIndex = argv.indexOf('--set');
  const setPath = setIndex >= 0 ? argv[setIndex + 1] : 'evals/questions.json';
  if (
    setPath === undefined ||
    argv.some((a, i) => a !== '--real' && a !== '--set' && i !== setIndex + 1)
  ) {
    throw new Error(USAGE);
  }
  const set = evalSetSchema.parse(JSON.parse(readFileSync(setPath, 'utf8')));
  const work = buildLocalWork({ config, db, fetch: globalThis.fetch, now });
  if (real && work.review === null) {
    throw new Error('--real needs BACKTRACK_ANTHROPIC_API_KEY in the repository .env file');
  }
  let passed = 0;
  let spent = 0;
  for (const entry of set.entries) {
    const state = await getMatchState(entry.matchId, work.deps);
    const changes = await getMatchPatchChanges(entry.matchId, work.deps);
    if (state?.metrics === null || state === null || changes === null) {
      log(`${entry.id}: match ${entry.matchId} is not stored with metrics; skipped`);
      continue;
    }
    const data = await loadToolData(entry.matchId, state.metrics, changes, work.deps);
    if (data === null) {
      log(`${entry.id}: the match blob is missing; skipped`);
      continue;
    }
    const client = real && work.review !== null ? work.review.setup.client : echoModel(entry);
    const written = await answerQuestionWithModel(
      { client, caps: DEFAULT_CAPS },
      data,
      entry.playerSlot,
      entry.question,
      null,
    );
    const unresolved =
      written.answer === null
        ? []
        : checkAnswer(written.answer, {
            metrics: state.metrics,
            notes: notesInForce(changes),
            facts: matchFacts(data),
            allowed: written.harness.allowed,
          });
    const failure =
      written.harness.outcome === 'failed'
        ? written.harness.reason
        : unresolved.length > 0
          ? `${unresolved.length} references did not resolve`
          : null;
    const score = scoreAnswer(entry, written.answer, written.harness.toolCalls, failure);
    const cost = costUsd(client.model, written.harness.usage) ?? 0;
    spent += cost;
    if (score.pass) passed += 1;
    log(
      `${entry.id}: ${score.pass ? 'pass' : 'fail'}; tools ${written.harness.toolCalls.map((c) => c.name).join(', ') || 'none'}` +
        `${score.factsMissing.length > 0 ? `; facts missing: ${score.factsMissing.join(', ')}` : ''}` +
        `${score.evidenceKindsMissing.length > 0 ? `; evidence missing: ${score.evidenceKindsMissing.join(', ')}` : ''}` +
        `${score.toolsMissing.length > 0 ? `; tools missing: ${score.toolsMissing.join(', ')}` : ''}` +
        `${failure === null ? '' : `; ${failure}`}`,
    );
  }
  console.log(
    `\n${passed} of ${set.entries.length} passed with ${real ? `the model ${work.review?.setup.client.model ?? ''}` : 'the echo stand-in (no model)'}; cost US$${spent.toFixed(4)}`,
  );
  return 0;
});
