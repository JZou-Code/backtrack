import type { ReactElement, ReactNode } from 'react';
import { clampBox } from './markers.ts';

export const TOOLTIP_WIDTH = 240;

export interface TooltipProps {
  // The point the tooltip belongs to, in pixels from the chart's top left.
  x: number;
  y: number;
  // The chart's width; the tooltip stays inside it.
  limit: number;
  // Above the point when there is room, otherwise below it.
  placeBelow?: boolean;
  children: ReactNode;
}

export function Tooltip({ x, y, limit, placeBelow = false, children }: TooltipProps): ReactElement {
  const width = Math.min(TOOLTIP_WIDTH, limit);
  return (
    <div
      className={placeBelow ? 'tooltip tooltip-below' : 'tooltip'}
      style={{ left: clampBox(x, width, limit), top: y, width }}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}
