import type { JobView, MatchState } from '@backtrack/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { FetchProvider, type Fetch } from '../../api/index.ts';
import { answer, callsOf, fakeApi } from '../../fake-api.ts';
import { fakeClock, type FakeClock } from '../../fake-schedule.ts';
import { CHANGES, FULL, REVIEW, UNPARSED } from './fixtures/index.ts';
import { INVALID_ID } from './lookup.ts';
import { MatchPage } from './MatchPage.tsx';
import { ScheduleProvider } from './schedule.tsx';

const ID = FULL.match.matchId;

function job(status: JobView['status'], fields: Partial<JobView> = {}): JobView {
  return {
    ...FULL.job,
    status,
    attempts: 0,
    lastError: null,
    matchNotFound: false,
    parseNotRequested: false,
    retry: null,
    ...fields,
  };
}

function stateOf(status: JobView['status'], fields: Partial<MatchState> = {}): MatchState {
  return { job: job(status), match: null, metrics: null, ...fields };
}

function Location(): ReactElement {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

// The page asks again only when the test runs the clock.
function renderPage(fetch: Fetch, url = '/', clock: FakeClock = fakeClock()) {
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

const status = () => screen.getByRole('status');
const location = () => screen.getByTestId('location');

function submit(value: string) {
  fireEvent.change(screen.getAllByLabelText('Match id')[0] as HTMLElement, { target: { value } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Look up' })[0] as HTMLElement);
}

describe('MatchPage: landing', () => {
  it('says what the site does and offers the form and example matches', () => {
    const fetch = fakeApi({});
    renderPage(fetch);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Read a Dota 2 match in a minute' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Match id')).toHaveValue('');
    for (const id of ['8855104859', '9124853730', '9124792639']) {
      expect(screen.getByRole('link', { name: id })).toHaveAttribute('href', `/?match=${id}`);
    }
    expect(screen.getByRole('link', { name: 'Patches' })).toHaveAttribute('href', '/patches');
    expect(status()).toHaveTextContent('Enter a match id to see its review.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['abc', '0', '1.5', '100000000001'])('refuses the id %j before asking', (value) => {
    const fetch = fakeApi({});
    renderPage(fetch);

    submit(value);

    expect(screen.getByText(INVALID_ID, { selector: '.lookup-error' })).toBeInTheDocument();
    expect(screen.getByLabelText('Match id')).toHaveAttribute('aria-invalid', 'true');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses an invalid id in the link', () => {
    const fetch = fakeApi({});
    renderPage(fetch, '/?match=-4');

    expect(screen.getByText(INVALID_ID, { selector: '.lookup-error' })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens an example match from its link', async () => {
    renderPage(fakeApi({ match: [FULL], patchNotes: CHANGES }));

    fireEvent.click(screen.getByRole('link', { name: '8855104859' }));

    expect(await screen.findByRole('heading', { name: 'Radiant won' })).toBeInTheDocument();
    expect(location()).toHaveTextContent('/?match=8855104859');
  });
});

describe('MatchPage: links open, the button looks up', () => {
  it('only reads a match in the link: it does not submit it', async () => {
    const fetch = fakeApi({ match: [FULL], patchNotes: CHANGES, review: { match: REVIEW } });
    renderPage(fetch, `/?match=${ID}`);

    expect(await screen.findByRole('heading', { name: 'Radiant won' })).toBeInTheDocument();
    expect(screen.getByRole('search')).toHaveClass('lookup-compact');
    expect(screen.getByLabelText('Match id')).toHaveValue(String(ID));
    for (const name of [
      'How the game went',
      'Review',
      'Scoreboard',
      'Lanes at 10:00',
      'Patch changes',
      'Phantom Lancer',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    await screen.findByText(
      /Valve's notes on the heroes and items of this match from 7\.41 to 7\.41d/,
    );
    await screen.findByText('Turning points');
    expect(callsOf(fetch).sort()).toEqual(
      [
        `GET /api/matches/${ID}`,
        `GET /api/matches/${ID}/patch-notes`,
        `GET /api/matches/${ID}/review`,
      ].sort(),
    );
  });

  it('shows the form with the id filled in for a match nobody has looked up, and waits', async () => {
    const fetch = fakeApi({
      match: [answer(404, { error: `match ${ID} has not been submitted` })],
      submit: [stateOf('queued')],
    });
    const clock = fakeClock();
    renderPage(fetch, `/?match=${ID}`, clock);

    expect(
      await screen.findByRole('heading', { name: `Match ${ID} is not here yet` }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Match id')).toHaveValue(String(ID));
    expect(clock.pending()).toBe(0);
    expect(callsOf(fetch)).toEqual([`GET /api/matches/${ID}`]);

    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));

    expect(
      await screen.findByRole('heading', { name: `Match ${ID} is queued` }),
    ).toBeInTheDocument();
    expect(callsOf(fetch)).toContain('POST /api/matches');
  });

  it('shows that it is looking the match up after the button, and puts the id in the address', () => {
    const fetch = vi.fn<Fetch>(() => new Promise(() => undefined));
    renderPage(fetch);

    submit(` ${ID} `);

    expect(screen.getByRole('heading', { name: `Looking up match ${ID}` })).toBeInTheDocument();
    expect(location()).toHaveTextContent(`/?match=${ID}`);
    const [path, init] = fetch.mock.calls[0] ?? [];
    expect(path).toBe('/api/matches');
    expect(init?.body).toBe(JSON.stringify({ matchId: ID }));
  });

  it('submits again when the same id is sent again', async () => {
    const fetch = fakeApi({ submit: [stateOf('queued')], match: [stateOf('queued')] });
    renderPage(fetch);
    submit(String(ID));
    await screen.findByRole('heading', { name: `Match ${ID} is queued` });

    submit(String(ID));

    await waitFor(() =>
      expect(callsOf(fetch).filter((call) => call === 'POST /api/matches')).toHaveLength(2),
    );
  });

  it('says when this address has looked up too many new matches', async () => {
    renderPage(
      fakeApi({
        submit: [
          answer(429, {
            error:
              'this address has started 10 new match lookups in the last 60 minutes, the most allowed. Matches already looked up can still be read.',
            retryAfterSeconds: 720,
          }),
        ],
      }),
    );

    submit(String(ID));

    expect(
      await screen.findByRole('heading', { name: 'Too many new lookups from this address' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^This address has started 10 new match lookups/)).toBeInTheDocument();
    expect(
      screen.getByText('You can look up a new match again in about 12 minutes.'),
    ).toBeInTheDocument();
  });
});

describe('MatchPage: the report', () => {
  it('selects a player from the scoreboard and keeps it in the address', async () => {
    renderPage(fakeApi({ match: [FULL], patchNotes: CHANGES }), `/?match=${ID}`);
    await screen.findByRole('heading', { name: 'Radiant won' });

    fireEvent.click(screen.getByRole('button', { name: 'Shadow Fiend' }));

    expect(screen.getByRole('heading', { level: 2, name: 'Shadow Fiend' })).toBeInTheDocument();
    expect(location()).toHaveTextContent(`/?match=${ID}&player=128`);
  });

  it('opens the player named in the address', async () => {
    renderPage(fakeApi({ match: [FULL], patchNotes: CHANGES }), `/?match=${ID}&player=129`);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Centaur Warrunner' }),
    ).toBeInTheDocument();
  });

  it('shows the basic data and the check count while OpenDota parses', async () => {
    renderPage(
      fakeApi({
        match: [
          stateOf('parse_requested', {
            job: job('parse_requested', { attempts: 2 }),
            match: UNPARSED.match,
          }),
        ],
      }),
      `/?match=${ID}`,
    );

    expect(
      await screen.findByRole('heading', { name: 'Waiting for OpenDota to parse the replay' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Scoreboard' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Patch changes' })).not.toBeInTheDocument();
  });

  it('asks again after each answer until the job is final, then stops', async () => {
    const fetch = fakeApi({
      match: [stateOf('queued'), stateOf('parse_requested', { match: UNPARSED.match }), FULL],
      patchNotes: CHANGES,
    });
    const clock = fakeClock();
    const asked = () => callsOf(fetch).filter((call) => call === `GET /api/matches/${ID}`).length;
    renderPage(fetch, `/?match=${ID}`, clock);

    await screen.findByRole('heading', { name: `Match ${ID} is queued` });
    expect([asked(), clock.pending()]).toEqual([1, 1]);
    act(() => {
      clock.runPending();
    });
    await screen.findByRole('heading', { name: 'Waiting for OpenDota to parse the replay' });
    expect([asked(), clock.pending()]).toEqual([2, 1]);
    act(() => {
      clock.runPending();
    });
    await screen.findByRole('heading', { name: 'How the game went' });

    // A final job schedules nothing, so the page cannot ask for the match again.
    expect([asked(), clock.pending()]).toEqual([3, 0]);
  });

  it('stops asking when the page goes away', async () => {
    const fetch = fakeApi({ match: [stateOf('parse_requested', { match: UNPARSED.match })] });
    const clock = fakeClock();
    const view = renderPage(fetch, `/?match=${ID}`, clock);
    await screen.findByRole('heading', { name: 'Waiting for OpenDota to parse the replay' });
    expect(clock.pending()).toBe(1);

    view.unmount();

    expect(clock.pending()).toBe(0);
    expect(callsOf(fetch)).toEqual([`GET /api/matches/${ID}`]);
  });
});

describe('MatchPage: retry', () => {
  it('offers to try a failed match again when the rule allows it, and runs it again', async () => {
    const fetch = fakeApi({
      match: [
        stateOf('failed', {
          job: job('failed', {
            lastError: 'HTTP 500',
            retry: { allowed: true, retryAt: null, reason: null },
          }),
        }),
        stateOf('queued'),
      ],
      retry: [stateOf('queued')],
    });
    renderPage(fetch, `/?match=${ID}`);
    await screen.findByRole('heading', { name: `Match ${ID} could not be processed` });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByRole('heading', { name: `Match ${ID} is queued` }),
    ).toBeInTheDocument();
    expect(callsOf(fetch)).toContain(`POST /api/matches/${ID}/retry`);
  });

  it('says when a failed match can be tried again instead of offering the button', async () => {
    renderPage(
      fakeApi({
        match: [
          stateOf('failed', {
            job: job('failed', {
              matchNotFound: true,
              lastError: 'x',
              retry: {
                allowed: false,
                retryAt: '2026-12-09T10:00:00.000Z',
                reason: 'OpenDota had no match with this id the last time it was asked',
              },
            }),
          }),
        ],
      }),
      `/?match=${ID}`,
    );

    expect(
      await screen.findByRole('heading', { name: `OpenDota has no match with id ${ID}` }),
    ).toBeInTheDocument();
    expect(screen.getByText('It can be tried again from 9 Dec, 10:00 UTC.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows what the API said when it refused a retry', async () => {
    const failed = stateOf('failed', {
      job: job('failed', { lastError: 'x', retry: { allowed: true, retryAt: null, reason: null } }),
    });
    renderPage(
      fakeApi({
        match: [failed],
        retry: [
          answer(409, {
            error: 'the last try failed a short while ago',
            retryAt: '2026-12-08T10:10:00Z',
          }),
        ],
      }),
      `/?match=${ID}`,
    );
    await screen.findByRole('heading', { name: `Match ${ID} could not be processed` });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByText(
        'It cannot be tried again yet: the last try failed a short while ago.',
        {
          selector: '.status-notice',
        },
      ),
    ).toBeInTheDocument();
  });

  it('explains a parse the daily limits stopped, with the basic data and a way to ask again', async () => {
    const fetch = fakeApi({
      match: [
        {
          ...UNPARSED,
          job: job('done_unparsed', {
            lastError: "parsing was not requested because today's parse allowance is used up",
            parseNotRequested: true,
            retry: { allowed: true, retryAt: null, reason: null },
          }),
        },
      ],
      retry: [stateOf('queued')],
      patchNotes: CHANGES,
    });
    renderPage(fetch, `/?match=${ID}`);

    expect(
      await screen.findByRole('heading', { name: 'Parsing was not requested' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Parsing was not requested because today's parse allowance is used up\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Scoreboard' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ask for the parse again' }));

    await waitFor(() => expect(callsOf(fetch)).toContain(`POST /api/matches/${ID}/retry`));
  });
});

describe('MatchPage: what went wrong', () => {
  it('shows the basic data of a match that was not parsed, and the reason', async () => {
    renderPage(fakeApi({ match: [UNPARSED], patchNotes: CHANGES }), `/?match=${ID}`);

    expect(await screen.findByRole('heading', { name: 'Only the basic data' })).toBeInTheDocument();
    expect(
      screen.getByText(
        /Reason: OpenDota finished the parse job but the match still has no parsed data\./,
      ),
    ).toBeInTheDocument();
  });

  it('shows the reason when the API refuses the id', async () => {
    renderPage(
      fakeApi({
        submit: [answer(400, { error: 'matchId must be a whole number from 1 to 100000000000' })],
      }),
    );
    submit(String(ID));

    expect(
      await screen.findByText('matchId must be a whole number from 1 to 100000000000', {
        selector: '.lookup-error',
      }),
    ).toBeInTheDocument();
  });

  it('says when the API cannot be reached, and tries again on request', async () => {
    const fetch = fakeApi({ match: [new TypeError('Failed to fetch'), FULL], patchNotes: CHANGES });
    renderPage(fetch, `/?match=${ID}`);

    expect(
      await screen.findByRole('heading', { name: 'The API is not answering' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'Radiant won' })).toBeInTheDocument();
  });

  it('treats an error page from the dev server as an API that is down', async () => {
    renderPage(fakeApi({ match: [answer(502, '')] }), `/?match=${ID}`);

    expect(
      await screen.findByRole('heading', { name: 'The API is not answering' }),
    ).toBeInTheDocument();
  });

  it('keeps the data and keeps trying while the API is away during polling', async () => {
    const clock = fakeClock();
    renderPage(
      fakeApi({
        match: [
          stateOf('parse_requested', { match: UNPARSED.match }),
          new TypeError('Failed to fetch'),
          FULL,
        ],
        patchNotes: CHANGES,
      }),
      `/?match=${ID}`,
      clock,
    );
    await screen.findByRole('heading', { name: 'Waiting for OpenDota to parse the replay' });
    act(() => {
      clock.runPending();
    });

    expect(await screen.findByText(/The API is not answering right now\./)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Scoreboard' })).toBeInTheDocument();
    expect(clock.pending()).toBe(1);
    act(() => {
      clock.runPending();
    });
    expect(await screen.findByRole('heading', { name: 'How the game went' })).toBeInTheDocument();
  });

  it('shows what the API says when it fails', async () => {
    renderPage(fakeApi({ match: [answer(500, { error: 'the API failed' })] }), `/?match=${ID}`);

    expect(await screen.findByRole('heading', { name: 'The API failed' })).toBeInTheDocument();
    expect(screen.getByText('It answered: the API failed')).toBeInTheDocument();
  });
});
