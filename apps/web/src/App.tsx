import type { ReactElement } from 'react';
import { Link, Route, Routes } from 'react-router';
import { MatchPage } from './features/match/index.ts';
import { PatchListPage, PatchPage } from './features/patches/index.ts';
import { Layout } from './Layout.tsx';

function NotFoundPage(): ReactElement {
  return (
    <Layout>
      <section className="status-block status-problem" aria-labelledby="missing-heading">
        <h1 id="missing-heading">There is no page here</h1>
        <p>
          <Link to="/">Look up a match</Link> or <Link to="/patches">browse the patches</Link>.
        </p>
      </section>
    </Layout>
  );
}

export function App(): ReactElement {
  return (
    <Routes>
      <Route path="/" element={<MatchPage />} />
      <Route path="/patches" element={<PatchListPage />} />
      <Route path="/patches/:patchNumber" element={<PatchPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
