import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FetchProvider, type Fetch } from '../../api/index.ts';
import { fakeApi } from '../../fake-api.ts';
import { PATCH_723, PATCH_741D, PATCHES } from '../match/fixtures/index.ts';
import { PatchListPage } from './PatchListPage.tsx';
import { PatchPage } from './PatchPage.tsx';

function renderAt(url: string, fetch: Fetch) {
  return render(
    <FetchProvider fetch={fetch}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/patches" element={<PatchListPage />} />
          <Route path="/patches/:patchNumber" element={<PatchPage />} />
        </Routes>
      </MemoryRouter>
    </FetchProvider>,
  );
}

const api = () => fakeApi({ patches: PATCHES, patch: { '7.41d': PATCH_741D, '7.23': PATCH_723 } });

describe('PatchListPage', () => {
  it('lists the patches newest first, grouped by version, with dates and note counts', async () => {
    renderAt('/patches', api());

    const v742 = await screen.findByRole('region', { name: '7.42' });
    expect(
      within(v742)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['7.42a', '7.42']);
    expect(within(v742).getByText('24 Nov 2026')).toBeInTheDocument();
    expect(within(v742).getByText('92')).toBeInTheDocument();
    const v741 = screen.getByRole('region', { name: '7.41' });
    expect(within(v741).getByRole('link', { name: '7.41d' })).toHaveAttribute(
      'href',
      '/patches/7.41d',
    );
  });

  it('says when the API is not answering', async () => {
    renderAt('/patches', fakeApi({ patches: new TypeError('Failed to fetch') }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The API is not answering.');
  });
});

describe('PatchPage', () => {
  it('shows a patch with its notes grouped as general, heroes, items and neutral items', async () => {
    renderAt('/patches/7.41d', api());

    expect(await screen.findByRole('heading', { level: 2, name: 'Heroes' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Patch 7.41d' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Sections of this patch' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['General 1', 'Heroes 7', 'Items 3', 'Neutral items 10']);
    expect(screen.getByRole('article', { name: 'Anti-Mage' })).toHaveTextContent(
      'Base Agility increased from 24 to 25',
    );
    expect(screen.getByRole('article', { name: 'Dagon' })).toBeInTheDocument();
  });

  it('links the other patches of the version', async () => {
    renderAt('/patches/7.41d', api());

    const siblings = await screen.findByRole('navigation', { name: 'Patches of version 7.41' });
    expect(
      within(siblings)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['7.41', '7.41a', '7.41b', '7.41c', '7.41e', '7.41f']);
    expect(within(siblings).getByText('7.41d')).toHaveAttribute('aria-current', 'page');
  });

  it('says why a patch has no notes', async () => {
    renderAt('/patches/7.23', api());

    expect(
      await screen.findByText(/Valve published 7\.23 as a separate page on the Dota 2 site/),
    ).toBeInTheDocument();
  });

  it('says when there is no such patch', async () => {
    renderAt('/patches/7.99', api());

    expect(await screen.findByRole('alert')).toHaveTextContent('There is no patch 7.99.');
  });
});
