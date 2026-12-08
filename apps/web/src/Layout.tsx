import type { ReactElement, ReactNode } from 'react';
import { Link, NavLink } from 'react-router';

export interface LayoutProps {
  // Shown at the right of the top bar, such as the compact lookup form.
  extra?: ReactNode;
  children: ReactNode;
}

export function Layout({ extra, children }: LayoutProps): ReactElement {
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/" className="brand">
            Backtrack
            <span className="brand-note">Dota 2 match review</span>
          </Link>
          <nav aria-label="Pages" className="topnav">
            <NavLink to="/patches">Patches</NavLink>
          </nav>
        </div>
        {extra}
      </header>
      <main className="page">{children}</main>
      <footer className="footer">
        <p>
          Match data comes from OpenDota. Patch notes come from Valve&apos;s Dota 2 data feed. Hero
          and item images are Valve&apos;s, loaded from the Steam CDN. This site is not affiliated
          with Valve.
        </p>
      </footer>
    </div>
  );
}
