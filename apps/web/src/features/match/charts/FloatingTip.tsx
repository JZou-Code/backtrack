import { useEffect, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { clampBox } from './markers.ts';

export const FLOATING_TIP_WIDTH = 220;

export interface TipAnchor {
  element: HTMLElement;
  lines: string[];
}

// The chart tooltip for a small thing in a scrolling table: fixed to the viewport, so the
// table's scroll box cannot cut it off, kept inside the viewport, and moved with its anchor when
// anything scrolls.
export function FloatingTip({ anchor }: { anchor: TipAnchor | null }): ReactElement | null {
  const [, setMoves] = useState(0);
  useEffect(() => {
    if (anchor === null) return;
    const follow = () => setMoves((count) => count + 1);
    window.addEventListener('scroll', follow, { passive: true, capture: true });
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', follow);
    };
  }, [anchor]);
  if (anchor === null) return null;
  const rect = anchor.element.getBoundingClientRect();
  const viewport = document.documentElement.clientWidth;
  const width = Math.min(FLOATING_TIP_WIDTH, viewport - 16);
  const left = 8 + clampBox(rect.left + rect.width / 2 - 8, width, viewport - 16);
  const below = rect.top < 90;
  return createPortal(
    <div
      className={below ? 'tooltip tooltip-fixed tooltip-below' : 'tooltip tooltip-fixed'}
      style={{ left, top: below ? rect.bottom : rect.top, width }}
      aria-hidden="true"
    >
      <strong>{anchor.lines[0]}</strong>
      {anchor.lines.slice(1).map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>,
    document.body,
  );
}
