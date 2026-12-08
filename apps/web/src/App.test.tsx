import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { FetchProvider } from './api/index.ts';
import { fakeApi } from './fake-api.ts';
import { PATCHES } from './features/match/fixtures/index.ts';
import { describe, expect, it } from 'vitest';
import { App } from './App.tsx';

describe('App', () => {
  it('opens on the landing page with the match form', () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /Backtrack/ })).toHaveAttribute('href', '/');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Read a Dota 2 match in a minute' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Match id')).toBeInTheDocument();
  });

  it('has a page for the patches, and says when there is no page', async () => {
    render(
      <FetchProvider fetch={fakeApi({ patches: PATCHES })}>
        <MemoryRouter initialEntries={['/patches']}>
          <App />
        </MemoryRouter>
      </FetchProvider>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'Patches' })).toBeInTheDocument();
  });

  it('says when there is no page at an address', () => {
    render(
      <MemoryRouter initialEntries={['/nowhere']}>
        <App />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'There is no page here' })).toBeInTheDocument();
  });
});
