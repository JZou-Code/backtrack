import type { ReactElement } from 'react';
import { clock } from '../format.ts';
import type { LinearScale } from './scale.ts';

export interface TimeAxisProps {
  x: LinearScale;
  ticks: readonly number[];
  y: number;
}

// Tick labels at game times, under the plot, with a hairline along the top.
export function TimeAxis({ x, ticks, y }: TimeAxisProps): ReactElement {
  const [left, right] = x.range;
  return (
    <g className="axis" aria-hidden="true">
      <line x1={left} x2={right} y1={y} y2={y} className="axis-line" />
      {ticks.map((t) => (
        <text key={t} x={x.map(t)} y={y + 16} textAnchor="middle" className="axis-label">
          {clock(t)}
        </text>
      ))}
    </g>
  );
}
