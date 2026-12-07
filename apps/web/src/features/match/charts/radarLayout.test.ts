import { describe, expect, it } from 'vitest';
import { labelWidth, RADAR_BOX, radarLayout, scorePoints } from './radarLayout.ts';

const LABELS = ['Farm', 'Damage', 'Push', 'Fight', 'Survival', 'Support'];

function box(label: { x: number; y: number; anchor: string }, text: string) {
  const width = labelWidth(text);
  const left =
    label.anchor === 'start'
      ? label.x
      : label.anchor === 'end'
        ? label.x - width
        : label.x - width / 2;
  return { left, right: left + width, top: label.y - 12, bottom: label.y + 4 };
}

describe('radarLayout', () => {
  it('starts the first axis straight up and goes clockwise', () => {
    const layout = radarLayout(6);

    expect(layout.spokes[0]).toEqual({ x: layout.centre.x, y: layout.centre.y - layout.radius });
    expect(layout.spokes[1]?.x).toBeGreaterThan(layout.centre.x);
    expect(layout.rings).toHaveLength(4);
  });

  it.each([5, 6])(
    'keeps every label inside the box and apart from the others with %i axes',
    (count) => {
      const layout = radarLayout(count);
      const boxes = layout.labels.map((label, index) => box(label, LABELS[index] ?? ''));

      for (const b of boxes) {
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(RADAR_BOX.width);
        expect(b.top).toBeGreaterThanOrEqual(0);
        expect(b.bottom).toBeLessThanOrEqual(RADAR_BOX.height);
      }
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const apart =
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
          expect(apart).toBe(true);
        }
      }
    },
  );

  it('puts a score of 100 on the outer ring and 0 at the centre', () => {
    const layout = radarLayout(6);
    const points = scorePoints([100, 0, 50, 100, 100, 100]);

    expect(points[0]).toEqual(layout.spokes[0]);
    expect(points[1]).toEqual(layout.centre);
  });
});
