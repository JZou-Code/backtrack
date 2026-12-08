import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Help, HelpHeading } from './Help.tsx';

function note(): HTMLElement {
  return screen.getByRole('tooltip', { hidden: true });
}

describe('Help', () => {
  it('names the button and describes it with the note, which starts hidden', () => {
    render(<Help label="About the scoreboard">Select a hero to see that player.</Help>);

    const button = screen.getByRole('button', { name: 'About the scoreboard' });
    expect(button).toHaveTextContent('?');
    expect(button).toHaveAccessibleDescription('Select a hero to see that player.');
    expect(note()).not.toBeVisible();
  });

  it('opens on hover and closes when the pointer leaves', () => {
    render(<Help label="About this">The note.</Help>);
    const button = screen.getByRole('button', { name: 'About this' });

    fireEvent.mouseEnter(button);
    expect(note()).toBeVisible();
    fireEvent.mouseLeave(button);
    expect(note()).not.toBeVisible();
  });

  it('opens on keyboard focus, closes on Escape and on blur', () => {
    render(<Help label="About this">The note.</Help>);
    const button = screen.getByRole('button', { name: 'About this' });

    act(() => button.focus());
    expect(note()).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(note()).not.toBeVisible();
    expect(button).toHaveFocus();
    act(() => button.blur());
    act(() => button.focus());
    expect(note()).toBeVisible();
    act(() => button.blur());
    expect(note()).not.toBeVisible();
  });

  it('opens on a tap and closes on a tap anywhere else', () => {
    render(
      <div>
        <Help label="About this">The note.</Help>
        <p>Elsewhere</p>
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'About this' }));
    expect(note()).toBeVisible();
    fireEvent.pointerDown(note());
    expect(note()).toBeVisible();
    fireEvent.pointerDown(screen.getByText('Elsewhere'));
    expect(note()).not.toBeVisible();
  });
});

describe('HelpHeading', () => {
  it('puts the heading and its help on one row', () => {
    render(<HelpHeading level={2} id="h" title="Lanes" label="About the lanes" help="Paired." />);

    const heading = screen.getByRole('heading', { level: 2, name: 'Lanes' });
    expect(heading.parentElement).toHaveClass('section-head', 'help-row');
    expect(screen.getByRole('button', { name: 'About the lanes' })).toHaveAccessibleDescription(
      'Paired.',
    );
  });
});
