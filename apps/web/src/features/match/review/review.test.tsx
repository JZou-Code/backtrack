import type { Evidence, QuestionReply } from '@backtrack/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FetchProvider, type Fetch } from '../../../api/index.ts';
import { answer, callsOf, fakeApi } from '../../../fake-api.ts';
import { fakeClock, type FakeClock } from '../../../fake-schedule.ts';
import { placeTurnMarks, TURN_MARK_GAP } from '../charts/index.ts';
import {
  ANSWER_ITEMS,
  CHANGES,
  FULL,
  REVIEW,
  REVIEW_UNPARSED,
  REVIEW_WK,
  UNPARSED,
} from '../fixtures/index.ts';
import { MatchPage } from '../MatchPage.tsx';
import { ScheduleProvider } from '../schedule.tsx';
import { GameChart } from '../sections/GameChart.tsx';
import { chosenSlot, evidenceTokens, jumpView, pointSpan } from './evidence.ts';
import { findTarget, HIGHLIGHT_MS, jumpTo, openAncestors } from './jump.ts';

const ID = FULL.match.matchId;
const label = 'chip';

function Location(): ReactElement {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

// The page asks again only when the test runs the clock.
function renderPage(fetch: Fetch, url: string, clock: FakeClock = fakeClock()) {
  return render(
    <FetchProvider fetch={fetch}>
      <ScheduleProvider schedule={clock.schedule}>
        <MemoryRouter initialEntries={[url]}>
          <MatchPage />
          <Location />
        </MemoryRouter>
      </ScheduleProvider>
    </FetchProvider>,
  );
}

function api(extra: { question?: unknown[]; review?: Record<string, unknown> } = {}) {
  return fakeApi({
    match: [FULL],
    patchNotes: CHANGES,
    ...extra,
    review: { match: REVIEW, '2': REVIEW_WK, '0': REVIEW_WK, ...extra.review },
  });
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('evidenceTokens', () => {
  it.each<[Evidence, string[]]>([
    [
      { kind: 'lead_range', series: 'net_worth', fromMinute: 1, toMinute: 3, label },
      ['lead-range'],
    ],
    [{ kind: 'teamfight', index: 4, start: 100, label }, ['fight-4']],
    [
      { kind: 'objective', objective: 'tower', side: 'dire', time: 1435, label },
      ['objective-tower-dire-1435'],
    ],
    [{ kind: 'death', playerSlot: 2, time: 268, label }, ['death-2-268', 'row-2']],
    [
      { kind: 'item_purchase', playerSlot: 129, itemKey: 'radiance', time: 1010, label },
      ['item-129-radiance', 'row-129'],
    ],
    [{ kind: 'lane_result', playerSlot: 2, label }, ['lane-2', 'row-2']],
    [{ kind: 'position_row', position: 3, label }, ['position-3']],
    [
      { kind: 'benchmark', playerSlot: 2, stat: 'gold_per_min', label },
      ['benchmark-2-gold_per_min', 'row-2'],
    ],
    [{ kind: 'radar_axis', playerSlot: 2, axis: 'push', label }, ['radar-push']],
    [{ kind: 'patch_note', noteId: 77, label }, ['note-77']],
  ])('maps %j to the targets the page marks', (evidence, tokens) => {
    expect(evidenceTokens(evidence)).toEqual(tokens);
  });

  it('asks the chart for a band and the radar for a player only for those kinds', () => {
    expect(
      jumpView({ kind: 'lead_range', series: 'xp', fromMinute: 1, toMinute: 3, label }),
    ).toEqual({ range: { fromMinute: 1, toMinute: 3, series: 'xp' }, radarSlot: null });
    expect(jumpView({ kind: 'radar_axis', playerSlot: 130, axis: 'farm', label })).toEqual({
      range: null,
      radarSlot: 130,
    });
  });
});

describe('chosenSlot and pointSpan', () => {
  it('takes only a slot the match has from the address', () => {
    expect(chosenSlot('2', [0, 2, 128])).toBe(2);
    expect(chosenSlot('7', [0, 2, 128])).toBeNull();
    expect(chosenSlot(null, [0, 2])).toBeNull();
    expect(chosenSlot('two', [0, 2])).toBeNull();
  });

  it('widens a moment to a minute so it shows on the chart', () => {
    const base = { title: 't', text: 't', favoured: null, evidence: [] };
    expect(pointSpan({ ...base, time: { from: 1140, to: null } })).toEqual({
      from: 1110,
      to: 1170,
    });
    expect(pointSpan({ ...base, time: { from: 2100, to: 2280 } })).toEqual({
      from: 2100,
      to: 2280,
    });
  });
});

describe('placeTurnMarks', () => {
  it('keeps markers apart and inside the plot, in order', () => {
    expect(placeTurnMarks([100, 105, 300], 50, 400)).toEqual([100, 100 + TURN_MARK_GAP, 300]);
    expect(placeTurnMarks([395, 399], 50, 400)).toEqual([400 - TURN_MARK_GAP, 400]);
    expect(placeTurnMarks([10], 50, 400)).toEqual([50]);
  });
});

describe('jumpTo', () => {
  it('opens closed details around the target, focuses it and marks it for a while', () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <details><summary>Black King Bar</summary>
        <ul><li data-evidence="note-77">Avatar now has a fixed duration</li></ul>
      </details>
      <table><tr data-evidence="row-2"><td>Wraith King</td></tr></table>`;

    expect(jumpTo(['note-77'])).toBe(true);
    const note = document.querySelector('[data-evidence="note-77"]') as HTMLElement;
    expect(note.closest('details')?.open).toBe(true);
    expect(document.activeElement).toBe(note);
    expect(note).toHaveClass('evidence-hit');
    vi.advanceTimersByTime(HIGHLIGHT_MS);
    expect(note).not.toHaveClass('evidence-hit');
  });

  it('falls back to the next token, and says when nothing is on the page', () => {
    document.body.innerHTML = '<table><tr data-evidence="row-2 row-3"><td>x</td></tr></table>';

    expect(findTarget(document, ['item-2-armlet', 'row-3'])?.tagName).toBe('TR');
    expect(jumpTo(['radar-farm'])).toBe(false);
  });

  it('opens nested details', () => {
    document.body.innerHTML =
      '<details><details><p data-evidence="note-1">x</p></details></details>';
    const target = document.querySelector('p') as Element;
    openAncestors(target);

    expect([...document.querySelectorAll('details')].every((d) => d.open)).toBe(true);
  });
});

describe('the review on the match page', () => {
  it('invites the reader to pick a hero when none is in the address', async () => {
    renderPage(api(), `/?match=${ID}`);

    expect(await screen.findByText('Turning points')).toBeInTheDocument();
    expect(screen.getByText(/Sample text: written by fixed templates/)).toBeInTheDocument();
    expect(screen.getByText(/Pick the hero you played above/)).toBeInTheDocument();
    expect(screen.queryByText('Where the data stops')).toBeNull();
  });

  it('picks a hero: the address, the findings and the player panel follow', async () => {
    const fetch = api();
    renderPage(fetch, `/?match=${ID}`);
    const picker = await screen.findByRole('group', { name: 'Which hero were you?' });

    fireEvent.click(within(picker).getByRole('button', { name: 'Wraith King' }));

    expect(screen.getByTestId('location')).toHaveTextContent(`/?match=${ID}&player=2`);
    expect(
      await screen.findByRole('heading', { name: 'Your game as Wraith King' }),
    ).toBeInTheDocument();
    const again = screen.getByRole('group', { name: 'Which hero were you?' });
    expect(within(again).getByRole('button', { name: 'Wraith King' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Wraith King' })).toBeInTheDocument();
    expect(callsOf(fetch)).toContain(`GET /api/matches/${ID}/review?player=2`);
  });

  it('shows findings with their verdict in words, evidence chips and the unknowns', async () => {
    renderPage(api(), `/?match=${ID}&player=2`);
    await screen.findByRole('heading', { name: 'Your game as Wraith King' });

    const findings = screen
      .getAllByRole('listitem')
      .filter((li) => li.classList.contains('finding'));
    const verdictText = (li: HTMLElement) =>
      [...(li.querySelector('.finding-verdict')?.querySelectorAll('span') ?? [])]
        .map((span) => span.textContent)
        .join(' ');
    expect(findings.map(verdictText)).toEqual([
      'Cost you on lane',
      'Cost you on items',
      'Mixed on build and patch',
      'Cost you on deaths',
      'Went well on farm',
    ]);
    expect(
      screen.getByRole('button', { name: '7.41b: Black King Bar: show the patch note' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Where the data stops')).toBeInTheDocument();
  });

  it('links each turning point card with its marker on the chart, both ways', async () => {
    renderPage(api(), `/?match=${ID}`);
    const card = await screen.findByText('Teamfight at 23:02');
    const item = card.closest('li') as HTMLElement;
    const marker = () => document.querySelector('[data-turn="2"]') as SVGGElement;
    expect(marker()).toHaveAccessibleName(
      'Turning point 2, 23:02: Teamfight at 23:02. Press Enter to read it.',
    );

    fireEvent.pointerEnter(item);
    expect(marker()).toHaveClass('turn-mark-active');
    fireEvent.pointerLeave(item);
    expect(marker()).not.toHaveClass('turn-mark-active');

    act(() => marker().focus());
    expect(item).toHaveClass('turn-active');
    fireEvent.keyDown(marker(), { key: 'Enter' });
    expect(document.activeElement).toBe(item);
  });

  it('jumps from a chip to its target, marks it, and goes back with Escape', async () => {
    renderPage(api(), `/?match=${ID}&player=2`);
    const chip = await screen.findByRole('button', {
      name: 'Lane against Shadow Fiend: show the lane comparison',
    });

    fireEvent.click(chip);

    const pair = await waitFor(() => {
      const found = document.querySelector('[data-evidence~="lane-2"]');
      expect(found).toHaveClass('evidence-hit');
      return found;
    });
    expect(document.activeElement).toBe(pair);
    const back = screen.getByRole('button', { name: /Back to the review/ });
    expect(back).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByRole('button', { name: /Back to the review/ })).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it('opens the patch note a chip cites in Patch changes', async () => {
    renderPage(api(), `/?match=${ID}&player=2`);
    await screen.findByText(/Valve's notes on the heroes and items of this match/);
    const chip = await screen.findByRole('button', { name: /Black King Bar: show the patch note/ });

    fireEvent.click(chip);

    await waitFor(() => {
      const note = document.querySelector('.patch-changes [data-evidence^="note-"].evidence-hit');
      expect(note?.closest('details')?.open).toBe(true);
    });
  });

  it('draws a band on the lead chart for a range', async () => {
    renderPage(api(), `/?match=${ID}`);
    const chip = await screen.findByRole('button', {
      name: 'Lead 35:00 to 38:00: show the lead chart',
    });

    fireEvent.click(chip);

    await waitFor(() => expect(document.querySelector('.lead-band')).toHaveClass('evidence-hit'));
  });

  it('answers a suggested question with the lookups it used, and not a free one', async () => {
    const unsupported: QuestionReply = {
      status: 'unsupported',
      message:
        'Free questions come with the real model. For now, pick one of the suggested questions.',
    };
    const fetch = api({ question: [ANSWER_ITEMS, unsupported] });
    renderPage(fetch, `/?match=${ID}&player=2`);

    fireEvent.click(await screen.findByRole('button', { name: 'When did I buy my items?' }));

    expect(await screen.findByText(/Wraith King bought 4 major items/)).toBeInTheDocument();
    expect(screen.getByText('item purchases of Wraith King')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Your question'), {
      target: { value: 'Why did we lose mid?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText(/Free questions come with the real model/)).toBeInTheDocument();
    expect(callsOf(fetch).filter((call) => call.startsWith('POST'))).toHaveLength(2);
  });

  it('says what is missing for a match the review does not cover', async () => {
    renderPage(
      fakeApi({
        match: [UNPARSED],
        patchNotes: answer(404, { error: 'x' }),
        review: { match: REVIEW_UNPARSED },
      }),
      `/?match=${UNPARSED.match.matchId}`,
    );

    expect(
      await screen.findByText(
        /No review for this match: the review needs a parsed standard 5v5 match/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Which hero were you?' })).toBeNull();
  });
});

describe('the lead chart under the review', () => {
  it('switches to the experience lead for a jump to an experience range, and draws the band', () => {
    const review = {
      marks: [],
      active: null,
      onActive: vi.fn(),
      onOpen: vi.fn(),
      range: { fromMinute: 10, toMinute: 15, series: 'xp' as const },
      rangeKey: 1,
    };
    const { rerender } = render(
      <GameChart metrics={FULL.metrics} durationSeconds={2666} review={null} />,
    );
    expect(screen.getByRole('radio', { name: 'Net worth' })).toBeChecked();

    rerender(<GameChart metrics={FULL.metrics} durationSeconds={2666} review={review} />);

    expect(screen.getByRole('radio', { name: 'Experience' })).toBeChecked();
    expect(document.querySelector('[data-evidence="lead-range"]')).not.toBeNull();
  });
});

describe('the review written by a model', () => {
  const ready = REVIEW_WK.status === 'ready' ? REVIEW_WK : null;
  if (ready === null) throw new Error('the fixture is not ready');
  const ward: Evidence = {
    kind: 'ward',
    playerSlot: 2,
    ward: 'observer',
    time: 900,
    label: 'Observer 15:00',
  };
  const model = {
    ...ready,
    author: {
      kind: 'model' as const,
      model: 'claude-opus-5-5',
      generator: 'review-p1+claude-opus-5-5',
    },
    lookups: [{ tool: 'deaths', label: 'deaths of Wraith King' }],
    review: {
      ...ready.review,
      findings: ready.review.findings.map((f, i) =>
        i === 0 ? { ...f, evidence: [...f.evidence, ward] } : f,
      ),
    },
  };

  it('names the model, lists the lookups the run made, and keeps the unknowns', async () => {
    renderPage(api({ review: { '2': model } }), `/?match=${ID}&player=2`);

    expect(await screen.findByText(/Written by the model claude-opus-5-5/)).toBeInTheDocument();
    expect(screen.queryByText(/Sample text/)).toBeNull();
    expect(screen.getByText('deaths of Wraith King')).toBeInTheDocument();
    expect(screen.getByText('Where the data stops')).toBeInTheDocument();
  });

  it('shows a cite-only chip as a label, not a button', async () => {
    renderPage(api({ review: { '2': model } }), `/?match=${ID}&player=2`);

    const chip = await screen.findByText('Observer 15:00');
    expect(chip.closest('button')).toBeNull();
    expect(chip.closest('.chip-cite')).not.toBeNull();
  });

  it('answers a free question with the lookups the model made', async () => {
    const reply: QuestionReply = {
      status: 'answered',
      author: model.author,
      cached: false,
      answer: {
        questionId: null,
        question: 'Why was my Armlet late?',
        answer: 'Armlet of Mordiggian came at 19:07.',
        lookups: [{ tool: 'item_purchases', label: 'item purchases of Wraith King' }],
        evidence: [],
      },
    };
    renderPage(api({ review: { '2': model }, question: [reply] }), `/?match=${ID}&player=2`);

    fireEvent.change(await screen.findByLabelText('Your question'), {
      target: { value: 'Why was my Armlet late?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText('Armlet of Mordiggian came at 19:07.')).toBeInTheDocument();
    expect(screen.getByText('item purchases of Wraith King')).toBeInTheDocument();
  });

  it('shows the running notice while a model run writes the review, and asks again until it is ready', async () => {
    const running = { status: 'running', startedAt: '2026-12-08T02:00:00.000Z' };
    const fetch = fakeApi({
      match: [FULL],
      patchNotes: CHANGES,
      reviewSeq: { '2': [running, running, REVIEW_WK] },
    });
    const clock = fakeClock();
    const asked = () => callsOf(fetch).filter((c) => c.includes('/review')).length;
    renderPage(fetch, `/?match=${ID}&player=2`, clock);

    expect(await screen.findByText(/Writing the review/)).toBeInTheDocument();
    // The next ask is scheduled once the answer that the model is still writing has come.
    await waitFor(() => expect(clock.pending()).toBe(1));
    expect(asked()).toBe(1);
    act(() => {
      clock.runPending();
    });
    await waitFor(() => expect([asked(), clock.pending()]).toEqual([2, 1]));
    expect(screen.getByText(/Writing the review/)).toBeInTheDocument();
    act(() => {
      clock.runPending();
    });

    expect(await screen.findByText('Turning points')).toBeInTheDocument();
    // A written review schedules nothing, so the page cannot ask for it again.
    expect([asked(), clock.pending()]).toEqual([3, 0]);
  });

  it('says when the review is limited and when it failed, with a way to try again', async () => {
    const limited = {
      status: 'limited',
      message: "today's model budget is used up",
      retryAt: '2026-12-09T00:00:00.000Z',
    };
    const failed = { status: 'failed', reason: 'the model API answered 529' };
    const fetch = fakeApi({ match: [FULL], patchNotes: CHANGES, review: { '2': failed } });
    renderPage(fetch, `/?match=${ID}&player=2`);

    expect(
      await screen.findByText(/The model could not write this review: the model API answered 529/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(callsOf(fetch).filter((c) => c.includes('/review')).length).toBe(2));

    document.body.innerHTML = '';
    renderPage(
      fakeApi({ match: [FULL], patchNotes: CHANGES, review: { '2': limited } }),
      `/?match=${ID}&player=2`,
    );
    expect(
      await screen.findByText(/The review is not written now: today's model budget is used up/),
    ).toBeInTheDocument();
  });

  it('says the review is being written while it waits', async () => {
    const waiting = vi.fn<Fetch>((input) => {
      const path =
        typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      if (path.includes('/review')) return new Promise<Response>(() => undefined);
      return api()(input);
    });
    renderPage(waiting, `/?match=${ID}&player=2`);

    expect(await screen.findByText(/Writing the review/)).toBeInTheDocument();
  });
});
