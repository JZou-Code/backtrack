import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BASIC, FULL, ROAMING, UNPARSED } from '../fixtures/index.ts';
import { Draft, GameNotes, gameNotes } from './Draft.tsx';
import { DamageTakenBlock, LaneHeatmap, PlayerEvents } from './PlayerExtras.tsx';
import { wardPhases, Wards, wardsIn } from './Wards.tsx';

function player(slot: number) {
  const found = FULL.metrics.players.find((p) => p.playerSlot === slot);
  if (found === undefined) throw new Error(`no slot ${slot}`);
  return found;
}

describe('Draft', () => {
  it('shows each side with its bans struck out and its picks numbered in order', () => {
    render(<Draft metrics={FULL.metrics} match={FULL.match} />);

    const radiantPicks = screen.getByRole('list', { name: 'Radiant picks' });
    expect(within(radiantPicks).getAllByRole('listitem')).toHaveLength(5);
    expect(within(radiantPicks).getByText('2. Ring Master, picked')).toBeInTheDocument();
    const direBans = screen.getByRole('list', { name: 'Dire bans' });
    expect(within(direBans).getAllByRole('listitem')).toHaveLength(3);
    expect(within(direBans).getAllByText(/, banned$/)).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'About the draft' })).toHaveAccessibleDescription(
      /bans come from a vote before any pick/,
    );
  });

  it('numbers every step of a Captains Mode draft', () => {
    render(<Draft metrics={ROAMING.metrics} match={ROAMING.match} />);

    expect(screen.getByText('1. Magnus, banned')).toBeInTheDocument();
    expect(screen.getByText('8. Earthshaker, picked')).toBeInTheDocument();
    expect(screen.getByText('9. Monkey King, picked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About the draft' })).toHaveAccessibleDescription(
      /order of the draft/,
    );
  });

  it('shows the draft of an unparsed match, and says why there is none', () => {
    render(<Draft metrics={UNPARSED.metrics} match={UNPARSED.match} />);
    expect(screen.getByRole('list', { name: 'Radiant picks' })).toBeInTheDocument();

    render(<Draft metrics={BASIC.metrics} match={BASIC.match} />);
    expect(
      screen.getByText('Not available: OpenDota lists no picks or bans for this match.'),
    ).toBeInTheDocument();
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
