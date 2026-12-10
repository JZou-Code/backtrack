import type { DraftEntry } from '@backtrack/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { BASIC, FULL, ROAMING, UNPARSED } from '../fixtures/index.ts';
import { BANS_SHOWN, headerBans } from './BanStrip.tsx';
import { Draft, GameNotes, gameNotes } from './Draft.tsx';
import { MatchHeader } from './MatchHeader.tsx';
import { DamageTakenBlock, LaneHeatmap, PlayerEvents } from './PlayerExtras.tsx';
import { wardPhases, Wards, wardsIn } from './Wards.tsx';

function player(slot: number) {
  const found = FULL.metrics.players.find((p) => p.playerSlot === slot);
  if (found === undefined) throw new Error(`no slot ${slot}`);
  return found;
}

// A listed draft with n bans, built on the all-pick match: its ten picks, then n bans of the heroes
// of the other fixtures and made-up ids past them.
function withBans(n: number): typeof FULL.metrics {
  if (!FULL.metrics.draft.applies) throw new Error('no draft');
  const picks = FULL.metrics.draft.value.entries.filter((e) => e.kind === 'pick');
  const bans = Array.from({ length: n }, (_, i) => ({
    order: picks.length + i,
    side: null,
    kind: 'ban' as const,
    heroId: 200 + i,
    heroName: `Hero ${i + 1}`,
    played: false,
  }));
  return {
    ...FULL.metrics,
    draft: { applies: true, value: { order: 'listed', entries: [...picks, ...bans] } },
  };
}

describe('Draft: an ordered draft', () => {
  it('shows a Captains Mode draft in true order, each step named, bans and picks per side', () => {
    render(<Draft metrics={ROAMING.metrics} match={ROAMING.match} />);

    const steps = within(screen.getByRole('group', { name: 'The draft in order' })).getAllByRole(
      'listitem',
    );
    expect(steps).toHaveLength(24);
    expect(steps[0]).toHaveAccessibleName('Step 1, Radiant ban: Magnus');
    expect(steps[2]).toHaveAccessibleName('Step 3, Dire ban: Largo');
    expect(steps[7]).toHaveAccessibleName('Step 8, Radiant pick: Earthshaker');
    expect(steps[7]).toHaveAttribute('tabindex', '0');
    expect(steps[7]).toHaveAttribute('data-evidence', 'draft-7');
    expect(screen.getByRole('heading', { name: 'Draft' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bans' })).toBeNull();
  });

  it('lays a wide board out like a broadcast: a row per team, one tile size, numbered', () => {
    render(<Draft metrics={ROAMING.metrics} match={ROAMING.match} />);

    const steps = within(screen.getByRole('group', { name: 'The draft in order' })).getAllByRole(
      'listitem',
    );
    const tiles = steps.map((step) => step.querySelector<HTMLElement>('.draft-tile'));
    expect(new Set(tiles.map((tile) => tile?.style.width)).size).toBe(1);
    expect(within(steps[0] as HTMLElement).getByText('Magnus')).toHaveClass('draft-name');
    expect(within(steps[0] as HTMLElement).getByText('1')).toHaveClass('draft-number');
    expect(within(steps[23] as HTMLElement).getByText('24')).toHaveClass('draft-number');
    expect(steps[0]).toHaveClass('draft-ban', 'draft-radiant');
    expect(steps[0]?.style.gridRow).toBe('1');
    expect(steps[2]).toHaveClass('draft-ban', 'draft-dire');
    expect(steps[2]?.style.gridRow).toBe('2');
    expect(screen.getAllByRole('list')).toHaveLength(1);
  });

  it("lays a narrow board out like the game's draft screen, still in draft order", () => {
    // A board 358 pixels wide, as on a phone.
    class PhoneWidth {
      readonly report: ResizeObserverCallback;
      constructor(report: ResizeObserverCallback) {
        this.report = report;
      }
      observe() {
        this.report(
          [{ contentRect: { width: 358 } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', PhoneWidth);
    try {
      render(<Draft metrics={ROAMING.metrics} match={ROAMING.match} />);
    } finally {
      vi.unstubAllGlobals();
    }

    const group = screen.getByRole('group', { name: 'The draft in order' });
    const lists = within(group).getAllByRole('list');
    expect(lists.map((list) => list.getAttribute('aria-label'))).toEqual([
      'Bans 1: steps 1 to 7',
      'Picks 1: steps 8 to 9',
      'Bans 2: steps 10 to 12',
      'Picks 2: steps 13 to 18',
      'Bans 3: steps 19 to 22',
      'Picks 3: steps 23 to 24',
    ]);
    const steps = within(group).getAllByRole('listitem');
    expect(steps.map((step) => step.getAttribute('data-evidence'))).toEqual(
      Array.from({ length: 24 }, (_, i) => `draft-${i}`),
    );
    expect(steps[0]?.style.gridColumn).toBe('1');
    expect(steps[2]?.style.gridColumn).toBe('2');
    // Radiant's third ban is step 5, under its first two.
    expect(steps[4]?.style.gridRow).toBe('3');
  });

  it('says why when a Captains Mode draft cannot be shown', () => {
    const metrics = {
      ...ROAMING.metrics,
      draft: { applies: false as const, reason: 'the draft lists 9 of the 10 heroes played' },
    };
    render(<Draft metrics={metrics} match={ROAMING.match} />);

    expect(
      screen.getByText('Not available: the draft lists 9 of the 10 heroes played.'),
    ).toBeInTheDocument();
  });

  it('is not a section in other modes, whatever their draft lists', () => {
    for (const fixture of [FULL, UNPARSED, BASIC]) {
      const { container, unmount } = render(
        <Draft metrics={fixture.metrics} match={fixture.match} />,
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});

// The all-pick match's header, with the bans given; the header links to its patch.
function Header({ bans }: { bans: DraftEntry[] }) {
  return (
    <MemoryRouter>
      <MatchHeader match={FULL.match} bans={bans} />
    </MemoryRouter>
  );
}

describe('MatchHeader: bans outside an ordered draft', () => {
  it('shows the bans as one line of small struck-through thumbnails, named for a screen reader', () => {
    render(<Header bans={headerBans(FULL.metrics, FULL.match)} />);

    const strip = screen.getByRole('group', { name: 'Bans' });
    const bans = within(strip).getAllByRole('listitem');
    expect(bans).toHaveLength(8);
    expect(bans[0]).toHaveAccessibleName('Banned: Juggernaut');
    expect(bans[0]).toHaveAttribute('data-evidence', 'draft-10');
    expect(bans[0]).toHaveAttribute('tabindex', '0');
    expect(bans[0]?.querySelector('img')).toHaveAttribute('width', '40');
    expect(
      within(strip).getByRole('button', { name: 'About the bans' }),
    ).toHaveAccessibleDescription(/closed to both teams/);
    expect(screen.queryByText(/Radiant ban|Dire ban|Pick 1|not played/)).toBeNull();
  });

  it('shows nothing for a match with no bans, no draft, or a draft board', () => {
    for (const fixture of [UNPARSED, BASIC, ROAMING]) {
      expect(headerBans(fixture.metrics, fixture.match)).toEqual([]);
    }
    expect(headerBans(null, FULL.match)).toEqual([]);
    render(<Header bans={headerBans(withBans(0), FULL.match)} />);

    expect(screen.queryByRole('group', { name: 'Bans' })).toBeNull();
    expect(screen.queryByText(/ban/i)).toBeNull();
  });

  it('shows 16 bans whole, and folds a longer list behind a more button', () => {
    const { unmount } = render(<Header bans={headerBans(withBans(16), FULL.match)} />);
    expect(
      within(screen.getByRole('list', { name: 'Banned heroes' })).getAllByRole('listitem'),
    ).toHaveLength(16);
    expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
    unmount();

    render(<Header bans={headerBans(withBans(34), FULL.match)} />);
    const list = () => within(screen.getByRole('list', { name: 'Banned heroes' }));
    expect(list().getAllByRole('listitem')).toHaveLength(BANS_SHOWN);
    const toggle = screen.getByRole('button', { name: '+18 more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(list().getAllByRole('listitem')).toHaveLength(34);
    expect(screen.getByRole('button', { name: 'Show fewer' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});

describe('GameNotes', () => {
  it('says how long the game was paused when it adds up to a minute', () => {
    expect(gameNotes(FULL.metrics)).toEqual([
      'The game was paused 3 times, 1:04 in all; the longest was 54 s at 27:56.',
    ]);
    expect(gameNotes(ROAMING.metrics)).toEqual(['The game was paused once, for 1:22 at 15:00.']);
  });

  it('shows nothing when there were no long pauses or disconnects', () => {
    const { container } = render(<GameNotes metrics={BASIC.metrics} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names a player disconnected for a minute or more', () => {
    const metrics = {
      ...FULL.metrics,
      pauses: { applies: true as const, value: { pauses: [], totalSeconds: 0 } },
      players: FULL.metrics.players.map((p) =>
        p.playerSlot === 0
          ? {
              ...p,
              connection: {
                applies: true as const,
                value: { disconnects: [{ from: 600, to: null }], secondsDisconnected: 2066 },
              },
            }
          : p,
      ),
    };

    expect(gameNotes(metrics)).toEqual([
      'Lion (Radiant) was disconnected for 34:26 of game time, first at 10:00, and had not reconnected when the game ended.',
    ]);
  });
});

describe('Wards', () => {
  it('shows the wards of the first ten minutes, and the whole game on request', () => {
    render(<Wards metrics={FULL.metrics} />);

    const map = screen.getByRole('img', { name: /^Wards standing from 0:00 to 10:00/ });
    const early = map.querySelectorAll('.ward').length;
    expect(early).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('radio', { name: 'Whole game' }));
    const all = screen.getByRole('img', { name: /^Wards standing from Whole game/ });
    expect(all.querySelectorAll('.ward')).toHaveLength(105);
    expect(screen.getByRole('button', { name: 'About the ward map' })).toHaveAccessibleDescription(
      /map of patch 7\.40/,
    );
  });

  it('cuts the game into ten-minute phases, the last running to the end', () => {
    const phases = wardPhases(2666);
    expect(phases.map((p) => p.label)).toEqual([
      '0:00 to 10:00',
      '10:00 to 20:00',
      '20:00 to 30:00',
      '30:00 to 40:00',
      '40:00 to the end',
      'Whole game',
    ]);
    const ward = {
      playerSlot: 0,
      side: 'radiant' as const,
      kind: 'observer' as const,
      x: 100,
      y: 100,
      placed: 550,
      removed: 910,
      ended: 'expired' as const,
    };
    expect(phases.filter((p) => wardsIn([ward], p).length === 1).map((p) => p.id)).toEqual([
      'p0',
      'p600',
      'all',
    ]);
  });

  it('says why there is no map for a match whose patch has not been checked', () => {
    const metrics = {
      ...FULL.metrics,
      map: { applies: false as const, reason: 'no map image has been checked for patch 7.23e' },
    };
    render(<Wards metrics={metrics} />);
    expect(
      screen.getByText('Not available: no map image has been checked for patch 7.23e.'),
    ).toBeInTheDocument();
  });
});

describe('the player panel extras', () => {
  it('lists buybacks and runes by name with their times', () => {
    render(<PlayerEvents player={player(3)} />);

    expect(screen.getByText('Buybacks').nextSibling).toHaveTextContent('None');
    expect(screen.getByText('Bounty')).toBeInTheDocument();
  });

  it('gives the damage taken by source, with Armlet as its own', () => {
    render(<DamageTakenBlock player={player(2)} />);

    expect(screen.getByRole('heading', { name: 'Damage taken: 87,148' })).toBeInTheDocument();
    const own = screen.getByRole('row', { name: /Its own abilities and items/ });
    expect(own).toHaveTextContent('37,197');
    expect(screen.getByText(/^Most from Shadow Fiend/)).toBeInTheDocument();
  });

  it('shades the cells the hero stood in until 10:00 on the map', () => {
    const { container } = render(<LaneHeatmap player={player(2)} map={FULL.metrics.map} />);
    const cells = player(2).lanePositions;
    if (!cells.applies) throw new Error('no cells');

    expect(container.querySelectorAll('rect.heat')).toHaveLength(cells.value.cells.length);
    expect(
      screen.getByRole('heading', { name: 'Where Wraith King stood until 10:00' }),
    ).toBeInTheDocument();
  });
});
