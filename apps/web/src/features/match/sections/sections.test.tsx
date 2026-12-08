import type { MatchState } from '@backtrack/shared';
import { fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { FetchProvider } from '../../../api/index.ts';
import { fakeApi } from '../../../fake-api.ts';
import { describe, expect, it, vi } from 'vitest';
import { BASIC, CHANGES, CHANGES_723, FULL, ROAMING, UNPARSED } from '../fixtures/index.ts';
import { PatchChangesSection, PlayerPatchNotes } from './PatchChanges.tsx';
import { GameImage, initials } from '../GameImage.tsx';
import { GameSection } from './GameChart.tsx';
import { Lanes } from './Lanes.tsx';
import { MatchHeader } from './MatchHeader.tsx';
import { mismatchText, PlayerPanel } from './PlayerPanel.tsx';
import { Positions, positionScales } from './Positions.tsx';
import { Radar } from './Radar.tsx';
import { Report } from './Report.tsx';
import { Scoreboard } from './Scoreboard.tsx';

// Every section may hold links, and the report loads the patch notes.
function render(ui: ReactElement) {
  return rtlRender(
    <FetchProvider fetch={fakeApi({ patchNotes: CHANGES })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </FetchProvider>,
  );
}

describe('MatchHeader', () => {
  it('shows the result, the facts, the score and both teams', () => {
    render(<MatchHeader match={FULL.match} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Radiant won' })).toBeInTheDocument();
    expect(screen.getByText('44:26')).toBeInTheDocument();
    expect(screen.getByText('Ranked all pick')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '7.41d' })).toHaveAttribute('href', '/patches/7.41d');
    expect(screen.getByText('17 June 2026')).toBeInTheDocument();
    expect(screen.getByLabelText('Kills: Radiant 38, Dire 38')).toBeInTheDocument();
    const radiant = screen.getByRole('list', { name: 'Radiant heroes' });
    expect(within(radiant).getAllByRole('listitem')).toHaveLength(5);
    expect(within(radiant).getByText('Phantom Lancer')).toBeInTheDocument();
  });

  it('says when the score is summed from the players, and when a side has no players', () => {
    render(
      <MatchHeader
        match={{ ...BASIC.match, score: { radiant: 3, dire: 0, source: 'player_kills' } }}
      />,
    );

    expect(screen.getByText('from players')).toBeInTheDocument();
    expect(screen.getByText('No players on this side.')).toBeInTheDocument();
  });
});

describe('GameSection', () => {
  function renderGame() {
    return render(
      <GameSection metrics={FULL.metrics} durationSeconds={FULL.match.durationSeconds} />,
    );
  }

  it('draws the net worth lead with every event as a focusable marker', () => {
    renderGame();

    expect(screen.getByRole('heading', { name: 'How the game went' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /^Net worth lead by minute/ })).toBeInTheDocument();
    const markers = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    // 29 fights and objectives, 7 buybacks and 3 pauses.
    expect(markers).toHaveLength(39);
    expect(markers[0]).toHaveAttribute('tabindex', '0');
    expect(markers[0]).toHaveAccessibleName(
      'First blood at -0:22. Outworld Devourer killed Centaur Warrunner',
    );
  });

  it("shows a marker's facts on focus and hides them on blur", () => {
    renderGame();
    const markers = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    const fight = markers.find((m) => m.getAttribute('aria-label')?.startsWith('Teamfight 4:54'));
    if (fight === undefined) throw new Error('no fight marker');

    fireEvent.focus(fight);
    expect(screen.getByText('Dire gained 147 more gold')).toBeInTheDocument();

    fireEvent.blur(fight);
    expect(screen.queryByText('Dire gained 147 more gold')).not.toBeInTheDocument();
  });

  it('reads the lead at the pointer', () => {
    const { container } = renderGame();
    const hit = container.querySelector('.game-chart .hit-area');
    if (hit === null) throw new Error('no hit area');

    fireEvent.pointerMove(hit, { clientX: 52 });

    expect(screen.getByText('Radiant ahead by 403 net worth')).toBeInTheDocument();
    expect(screen.getByText('at 0:00')).toBeInTheDocument();
  });

  it('switches to the experience lead', () => {
    renderGame();

    fireEvent.click(screen.getByLabelText('Experience'));

    expect(screen.getByRole('group', { name: /^Experience lead by minute/ })).toBeInTheDocument();
  });

  it('has the lead in a table for screen readers, and the comeback as text', () => {
    renderGame();

    const table = screen.getByRole('table', { name: /Lead by minute/ });
    expect(within(table).getAllByRole('row')).toHaveLength(46);
    expect(
      screen.getByText(
        "Radiant won after being 9,437 net worth behind at 19:00, 14% of both teams' gold.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Key moments' })).toBeNull();
  });
});

describe('Scoreboard', () => {
  it('shows each team with net worth, farm and item names with purchase times', () => {
    render(
      <Scoreboard match={FULL.match} metrics={FULL.metrics} selectedSlot={1} onSelect={vi.fn()} />,
    );

    const radiant = screen.getByRole('table', { name: /Radiant/ });
    expect(within(radiant).getByRole('columnheader', { name: 'K/D/A' })).toBeInTheDocument();
    expect(within(radiant).getByText('9/16/14')).toBeInTheDocument();
    expect(within(radiant).getByText('37,146')).toBeInTheDocument();
    expect(
      within(radiant).getByRole('img', { name: 'Blink Dagger. Bought at 12:05' }),
    ).toHaveAttribute('tabindex', '0');
    expect(within(radiant).getByAltText('Psychic Headband. Neutral item')).toBeInTheDocument();
    expect(within(radiant).getByAltText('Tranquil Boots')).toBeInTheDocument();
    expect(within(radiant).getByRole('button', { name: 'Phantom Lancer' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('selects a player from the row or the hero name', () => {
    const onSelect = vi.fn();
    render(
      <Scoreboard match={FULL.match} metrics={FULL.metrics} selectedSlot={1} onSelect={onSelect} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Shadow Fiend' }));
    fireEvent.click(screen.getByText('18/8/5'));

    expect(onSelect.mock.calls).toEqual([[128], [128]]);
  });

  it('has nothing to select without player detail, and says when a side is empty', () => {
    render(
      <Scoreboard
        match={BASIC.match}
        metrics={BASIC.metrics}
        selectedSlot={null}
        onSelect={null}
      />,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('No players on this side.')).toBeInTheDocument();
  });
});

describe('Scoreboard item tooltips', () => {
  it("shows an item's name and purchase time on focus and on hover, and hides it after", () => {
    render(
      <Scoreboard match={FULL.match} metrics={FULL.metrics} selectedSlot={1} onSelect={vi.fn()} />,
    );
    const blink = screen.getAllByRole('img', { name: 'Blink Dagger. Bought at 12:05' })[0];
    if (blink === undefined) throw new Error('no Blink Dagger');

    fireEvent.focus(blink);
    expect(
      screen.getByText('Bought at 12:05', { selector: '.tooltip-fixed span' }),
    ).toBeInTheDocument();

    fireEvent.blur(blink);
    expect(
      screen.queryByText('Bought at 12:05', { selector: '.tooltip-fixed span' }),
    ).not.toBeInTheDocument();

    const boots = screen.getAllByAltText('Tranquil Boots')[0]?.parentElement;
    if (boots === undefined || boots === null) throw new Error('no boots');
    fireEvent.pointerEnter(boots);
    expect(
      screen.getByText('Tranquil Boots', { selector: '.tooltip-fixed strong' }),
    ).toBeInTheDocument();
  });
});

describe('PatchChangesSection', () => {
  function renderChanges(changes = CHANGES) {
    return render(
      <PatchChangesSection match={FULL.match} loaded={{ status: 'ok', data: changes }} />,
    );
  }

  it('says which patches are in force and that the notes are not a judgement of the game', () => {
    renderChanges();

    expect(screen.getByRole('heading', { level: 2, name: 'Patch changes' })).toBeInTheDocument();
    expect(
      screen.getByText(
        /from 7\.41 to 7\.41d: every patch of version 7\.41 up to 7\.41d.*not how it played out in this match/,
      ),
    ).toBeInTheDocument();
    const chips = within(screen.getByRole('list', { name: 'Patches in force' })).getAllByRole(
      'link',
    );
    expect(chips.map((link) => link.textContent)).toEqual([
      '7.41d',
      '7.41c',
      '7.41b',
      '7.41a',
      '7.41',
    ]);
  });

  it('lists every hero with a count per patch, and opens the notes', () => {
    renderChanges();

    const summary = screen.getByText('Wraith King').closest('summary');
    if (summary === null) throw new Error('no Wraith King row');
    expect(summary).toHaveTextContent('Wraith King13 in 7.41, 6 in 7.41a, 5 in 7.41d24 notes');

    fireEvent.click(summary);

    const details = summary.parentElement;
    if (details === null) throw new Error('no details');
    expect(
      within(details)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['7.41d', '7.41a', '7.41']);
  });

  it('says when a hero has no changes, and counts the items that did not change', () => {
    const without = {
      ...CHANGES,
      patches: CHANGES.patches.map((patch) => ({
        ...patch,
        notes: patch.notes.filter((note) => !(note.entityType === 'hero' && note.entityId === 12)),
      })),
    };
    renderChanges(without);

    expect(screen.getByText('Phantom Lancer').parentElement).toHaveTextContent(
      'Phantom LancerNo changes in 7.41 to 7.41d',
    );
    expect(
      screen.getByText(/other items? in this match did not change in 7\.41 to 7\.41d\./),
    ).toBeInTheDocument();
  });

  it('says why a patch in force has no notes', () => {
    render(<PatchChangesSection match={FULL.match} loaded={{ status: 'ok', data: CHANGES_723 }} />);

    expect(screen.getByText(/Valve published 7\.23 as a separate page/)).toBeInTheDocument();
  });

  it('says why a match has no patch changes at all', () => {
    renderChanges({
      ...CHANGES,
      patchNumber: null,
      version: null,
      reason: 'the match was played before 7.08, the oldest patch with notes',
      patches: [],
    });

    expect(
      screen.getByText('The match was played before 7.08, the oldest patch with notes.'),
    ).toBeInTheDocument();
  });

  it("lists the selected player's hero and items in the player panel", () => {
    const player = FULL.metrics.players.find((p) => p.playerSlot === 1);
    if (player === undefined) throw new Error('no Phantom Lancer');
    render(
      <PlayerPatchNotes
        match={FULL.match}
        player={player}
        loaded={{ status: 'ok', data: CHANGES }}
      />,
    );

    expect(
      screen.getByRole('heading', {
        name: "Changes to Phantom Lancer and Phantom Lancer's items in 7.41 to 7.41d",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Bloodthorn')).toBeInTheDocument();
  });
});

describe('Lanes', () => {
  it('shows each lane with its pairs, the side ahead and the totals', () => {
    render(<Lanes metrics={FULL.metrics} match={FULL.match} />);

    const top = screen.getByRole('article', { name: 'Top' });
    expect(within(top).getByText('Radiant off lane, Dire safe lane')).toBeInTheDocument();
    expect(
      within(screen.getByRole('article', { name: 'Middle' })).getByText(
        'The middle lane for both sides',
      ),
    ).toBeInTheDocument();
    expect(within(top).getByText('Wraith King')).toBeInTheDocument();
    expect(within(top).getByText('+1,628')).toHaveClass('diff-dire');
    expect(within(top).getByText('+939')).toHaveClass('diff-radiant');
    expect(within(top).getByText('Dire ahead by 1,628')).toBeInTheDocument();
    expect(within(top).getByText('5,632')).toBeInTheDocument();
    expect(screen.queryByText('Not in a lane')).not.toBeInTheDocument();
  });

  it('gives an unpaired player its reason and lists roaming players apart', () => {
    render(<Lanes metrics={ROAMING.metrics} match={ROAMING.match} />);

    const middle = screen.getByRole('article', { name: 'Middle' });
    expect(
      within(middle).getByText('No comparison: no enemy at net worth rank 2 in the lane.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Not in a lane' })).toBeInTheDocument();
    expect(screen.getAllByText(/, roaming$/)).toHaveLength(3);
  });
});

describe('PlayerPanel', () => {
  it('shows the player, the item timeline, the opponent and the benchmarks', () => {
    render(<PlayerPanel match={FULL.match} metrics={FULL.metrics} slot={2} onSelect={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Wraith King' })).toBeInTheDocument();
    expect(
      screen.getByText(/Radiant, won\. Top lane, net worth rank 1 of 2\./),
    ).toBeInTheDocument();
    expect(screen.getByAltText(/^Black King Bar, bought at 32:59$/)).toBeInTheDocument();
    expect(screen.getByText('Shadow Fiend, lane opponent')).toBeInTheDocument();
    const benchmarks = screen
      .getByRole('heading', { name: 'Against other games on Wraith King' })
      .closest<HTMLElement>('.benchmarks');
    if (benchmarks === null) throw new Error('no benchmarks');
    expect(within(benchmarks).getAllByRole('row')).toHaveLength(9);
    const marks = screen.getByRole('heading', { name: 'Gold and experience' }).parentElement;
    if (marks === null) throw new Error('no marks');
    expect(
      within(marks)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual(['10:00', '20:00', '30:00']);
  });

  it('explains why the kill logs hold more kills of Wraith King than the scoreboard deaths', () => {
    render(<PlayerPanel match={FULL.match} metrics={FULL.metrics} slot={2} onSelect={vi.fn()} />);

    expect(
      screen.getByText(/The scoreboard counts 12 deaths, but the kill logs hold 17 kills/),
    ).toHaveTextContent("such as Wraith King's Reincarnation");
  });

  it('says where the benchmark percentiles come from, behind a help button', () => {
    render(<PlayerPanel match={FULL.match} metrics={FULL.metrics} slot={2} onSelect={vi.fn()} />);

    const help = screen.getByRole('button', { name: 'About these comparisons' });
    expect(help).toHaveAccessibleDescription(/during the hour before this match was read here/);
  });

  it('picks another player from the list', () => {
    const onSelect = vi.fn();
    render(<PlayerPanel match={FULL.match} metrics={FULL.metrics} slot={2} onSelect={onSelect} />);

    fireEvent.change(screen.getByLabelText('Player'), { target: { value: '128' } });

    expect(onSelect).toHaveBeenCalledWith(128);
  });

  it('says why a roaming player has no lane opponent', () => {
    const mirana = ROAMING.metrics.players.find((p) => p.heroName === 'Mirana');
    if (mirana === undefined) throw new Error('no Mirana');
    render(
      <PlayerPanel
        match={ROAMING.match}
        metrics={ROAMING.metrics}
        slot={mirana.playerSlot}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText(/Roaming, so no lane comparison/)).toBeInTheDocument();
    expect(screen.getByText(/^No lane opponent:/)).toBeInTheDocument();
  });
});

describe('Report', () => {
  function renderReport(state: MatchState & { match: NonNullable<MatchState['match']> }) {
    return render(
      <Report state={state} selectedSlot={null} onSelect={vi.fn()} onRetry={vi.fn()} />,
    );
  }

  it('shows every section for a parsed standard match', () => {
    render(<Report state={FULL} selectedSlot={1} onSelect={vi.fn()} onRetry={vi.fn()} />);

    for (const name of [
      'How the game went',
      'Scoreboard',
      'Lanes at 10:00',
      'Patch changes',
      'Phantom Lancer',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
  });

  it('shows the header and scoreboard of an unparsed match and says why the rest is absent', () => {
    renderReport(UNPARSED);

    expect(screen.getByRole('heading', { name: 'Only the basic data' })).toBeInTheDocument();
    expect(screen.getByText(/OpenDota did not parse this match/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Scoreboard' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'How the game went' })).not.toBeInTheDocument();
  });

  it('says why a match that is not a standard 5v5 shows only the basic data', () => {
    renderReport(BASIC);

    expect(
      screen.getByText(/This match is left out: not a standard 5v5: 4 players\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Lanes at 10:00' })).not.toBeInTheDocument();
  });

  it('says it is waiting while OpenDota parses the replay', () => {
    renderReport({
      ...UNPARSED,
      job: { ...UNPARSED.job, status: 'parse_requested', attempts: 2, lastError: null },
      metrics: null,
    });

    expect(
      screen.getByRole('heading', { name: 'Waiting for OpenDota to parse the replay' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Checks so far: 2\./)).toBeInTheDocument();
  });
});

describe('GameImage', () => {
  it('shows the image with a fixed size and lazy loading', () => {
    render(<GameImage src="/lion.png" alt="Lion" width={48} height={27} fallback="Li" />);

    const img = screen.getByRole('img', { name: 'Lion' });
    expect(img).toHaveAttribute('width', '48');
    expect(img).toHaveAttribute('loading', 'lazy');
  });

  it('shows the fallback text when there is no image or it fails to load', () => {
    render(<GameImage src="/lion.png" alt="Lion" width={48} height={27} fallback="Li" />);

    fireEvent.error(screen.getByRole('img', { name: 'Lion' }));

    expect(screen.getByRole('img', { name: 'Lion' })).toHaveTextContent('Li');
  });

  it('makes short fallback text from a name', () => {
    expect(initials('Lion')).toBe('Li');
    expect(initials('Shadow Fiend')).toBe('SF');
    expect(initials('Armlet of Mordiggian')).toBe('AM');
    expect(initials('item 1234')).toBe('?');
  });
});

describe('mismatchText', () => {
  it('names creeps, towers, neutrals and the fountain when the kill logs hold fewer', () => {
    expect(mismatchText(7, 6, 'fewer_in_logs')).toBe(
      'The scoreboard counts 7 deaths, but only 6 were kills by heroes, which the kill logs list with a time. The other 1 were by creeps, towers, neutrals or the fountain, which the kill logs leave out, so the timeline shows the 6 with a time.',
    );
  });
});

describe('Positions', () => {
  it('sets each Radiant position beside the Dire one, with the help behind a button', () => {
    render(<Positions metrics={FULL.metrics} match={FULL.match} />);

    const first = screen.getByRole('listitem', { name: 'Position 1' });
    expect(within(first).getByText('Phantom Lancer')).toBeInTheDocument();
    expect(within(first).getByText('Shadow Fiend')).toBeInTheDocument();
    expect(within(first).getByText('Both richest in the safe lane')).toBeInTheDocument();
    expect(within(first).getByText('K/D/A')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem', { name: /^Position \d$/ })).toHaveLength(5);
  });

  it("shows both players' own values in columns, and the difference in a pill on the better side", () => {
    render(<Positions metrics={FULL.metrics} match={FULL.match} />);

    const third = screen.getByRole('listitem', { name: 'Position 3' });
    const stats = within(third)
      .getAllByRole('term')
      .map((term) => {
        const row = term.parentElement;
        if (row === null) throw new Error('no row');
        return within(row).getAllByRole('definition');
      });
    // Each stat: Radiant bar, Radiant value, Dire value, Dire bar.
    const [worth, xp, kda] = stats;
    // Net worth: Wraith King 18,821 against Centaur 20,928.
    expect(worth?.[1]).toHaveTextContent(/^Radiant 18,821$/);
    expect(worth?.[2]).toHaveTextContent(/^Dire 20,928$/);
    expect(worth?.[2]).toHaveClass('duel-leader');
    expect(worth?.[1]).not.toHaveClass('duel-leader');
    expect(worth?.[3]).toHaveTextContent(/^\+2,107 ahead$/);
    expect(worth?.[0]).toHaveTextContent(/^$/);
    // Experience: Wraith King 29,964 against 29,107.
    expect(xp?.[0]).toHaveTextContent(/^\+857 ahead$/);
    // K/D/A by kills plus assists per death: 22/12 = 1.8 against 17/8 = 2.1.
    expect(kda?.[1]).toHaveTextContent(/^Radiant 8\/12\/14$/);
    expect(kda?.[2]).toHaveTextContent(/^Dire 3\/8\/14$/);
    expect(kda?.[3]).toHaveTextContent(/^\+0\.3 KDA ahead, kills plus assists per death$/);
  });

  it('scales each stat to the largest value of the ten players', () => {
    const scales = positionScales(
      FULL.metrics.positions.applies ? FULL.metrics.positions.value.pairs : [],
    );
    const worths = FULL.match.players.map((p) => p.netWorth);

    expect(scales.netWorth).toBe(Math.max(...worths));
  });

  it('says why when positions do not apply', () => {
    const metrics = {
      ...FULL.metrics,
      positions: { applies: false as const, reason: 'lane role missing for 1 of 10 players' },
    };
    render(<Positions metrics={metrics} match={FULL.match} />);

    expect(
      screen.getByText('Not available: lane role missing for 1 of 10 players.'),
    ).toBeInTheDocument();
  });
});

describe('Radar', () => {
  it('shows each side position 1 by default, with the raw values in a table', () => {
    render(<Radar metrics={FULL.metrics} />);

    expect(
      screen.getByText(/against the best of the ten players in this match/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Radiant')).toHaveDisplayValue('Phantom Lancer');
    expect(screen.getByLabelText('Dire')).toHaveDisplayValue('Shadow Fiend');
    const table = screen.getByRole('table');
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((cell) => cell.firstChild?.textContent),
    ).toEqual(['Farm', 'Damage', 'Push', 'Fight', 'Survival', 'Support']);
  });

  it('switches a side to another hero', () => {
    render(<Radar metrics={FULL.metrics} />);

    fireEvent.change(screen.getByLabelText('Dire'), { target: { value: '132' } });

    expect(screen.getByRole('columnheader', { name: 'Rubick' })).toBeInTheDocument();
  });

  it('lets the keyboard reach every row of values and marks the axis it is on', () => {
    render(<Radar metrics={FULL.metrics} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);

    for (const row of rows) expect(row).toHaveAttribute('tabindex', '0');
    fireEvent.focus(rows[2] as HTMLElement);
    expect(rows[2]).toHaveClass('radar-row-focus');
    expect(screen.getByText('Push', { selector: 'text' })).toHaveClass('radar-label-focus');
  });

  it('says why when the radar does not apply', () => {
    render(<Radar metrics={BASIC.metrics} />);

    expect(screen.getByText(/^Not available:/)).toBeInTheDocument();
  });
});
