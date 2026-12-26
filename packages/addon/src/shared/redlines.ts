// Redlines (M8, `redlines`): the distances between the selected element and the one the pointer is
// over, drawn on the canvas the way a design tool shows them. This file is the geometry only: it
// takes two boxes and says which segments to draw and what each one measures, so it runs under
// `node --test` with no browser.
//
// Per axis, the two intervals are apart (a gap between them, which can be 0 when they touch),
// or they overlap. What is drawn follows from the pair:
//
// - apart on x, overlapping on y: one horizontal segment across the gap, at the middle of the part
//   of the y range that both share (two elements in a row)
// - overlapping on x, apart on y: the same, vertical (two elements in a column)
// - apart on both (a diagonal): a horizontal segment and a vertical one, both from the SELECTED
//   box (at the middle of its side), each with a dashed guide that extends the facing edge of the
//   other box to where the segment ends, so that it is clear what the segment is measured to
// - one box inside the other on both axes: the four insets, each at the middle of the inner box
// - anything else (the boxes cross, or one sticks out of the other on one side): nothing. There
//   is no gap to measure and no inset that is the same on both ends
//
// A distance of 0 (two edges that touch, a box flush with its container) is a segment of no length:
// it is returned and drawn as a tick with the label 0, because "flush" is something to see.
//
// The distance is the difference of the two edges, rounded to a tenth of a CSS px after the
// subtraction, not before (edges at 10.4 and 20.6 are 10.2 apart, where rounding each edge first
// would say 11). The boxes are the boxes the browser reports for the elements, in the viewport of
// the page, so a transform counts as it looks and the page's own zoom does not change a number.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** One measured distance: the segment to draw, the dashed guides that tie it to the boxes, and the number */
export interface Redline extends Segment {
  /** Which way the segment runs: 'x' is horizontal (it measures a width of empty space), 'y' vertical */
  axis: 'x' | 'y';
  /** The distance in CSS px, rounded to a tenth */
  distance: number;
  /** What is written beside the segment: the distance, with no unit and no trailing zero */
  label: string;
  guides: Segment[];
}

const roundTenth = (value: number) => {
  const rounded = Math.round(value * 10) / 10 + 0;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** The distance as it is written: a tenth of a px at most, 12 and not 12.0, never -0 */
export const formatDistance = (value: number): string => String(roundTenth(value));

const isBox = (box: Box) =>
  [box.left, box.top, box.right, box.bottom].every(Number.isFinite) &&
  box.left <= box.right &&
  box.top <= box.bottom;

const make = (axis: 'x' | 'y', from: Segment, guides: Segment[] = []): Redline => {
  const length = axis === 'x' ? from.x2 - from.x1 : from.y2 - from.y1;
  return {
    ...from,
    axis,
    distance: roundTenth(length),
    label: formatDistance(length),
    guides,
  };
};

/**
 * Edges closer than this are the same edge. A transform or a scale adds float error, so two boxes
 * that share an edge can report edges a hair apart; that is "touching" (0), not "crossing"
 * (nothing). It is not meant to absorb a layout unit (a 64th of a px, 0.0156): boxes that overlap
 * by that much do overlap
 */
const SAME_EDGE = 0.01;

/** The gap between two intervals on one axis, or undefined when they are not apart */
const gap = (a0: number, a1: number, b0: number, b1: number) => {
  if (a1 <= b0 + SAME_EDGE) return { start: a1, end: Math.max(a1, b0), aFirst: true };
  if (b1 <= a0 + SAME_EDGE) return { start: b1, end: Math.max(b1, a0), aFirst: false };
  return undefined;
};

/** Whether the first interval lies inside the second (the ends may touch) */
const within = (a0: number, a1: number, b0: number, b1: number) =>
  b0 - SAME_EDGE <= a0 && a1 <= b1 + SAME_EDGE;

const middle = (a: number, b: number) => (a + b) / 2;

/**
 * What to draw to show the distances from the selected box `a` to the hovered box `b`.
 * Boxes that are not finite, or turned inside out, give nothing.
 */
export function measure(a: Box, b: Box): Redline[] {
  if (!isBox(a) || !isBox(b)) return [];
  const gx = gap(a.left, a.right, b.left, b.right);
  const gy = gap(a.top, a.bottom, b.top, b.bottom);

  if (gx && gy) {
    // A diagonal. Both segments leave the selected box at the middle of the side that faces the other
    const y = middle(a.top, a.bottom);
    const x = middle(a.left, a.right);
    // The edges of `b` that face `a` (the segments end on them), and the corner of `b` that is nearest to `a`
    const bx = gx.aFirst ? b.left : b.right;
    const by = gy.aFirst ? b.top : b.bottom;
    const startX = gx.aFirst ? a.right : a.left;
    const startY = gy.aFirst ? a.bottom : a.top;
    const horizontal = make(
      'x',
      { x1: Math.min(startX, bx), y1: y, x2: Math.max(startX, bx), y2: y },
      [{ x1: bx, y1: y, x2: bx, y2: by }],
    );
    const vertical = make(
      'y',
      { x1: x, y1: Math.min(startY, by), x2: x, y2: Math.max(startY, by) },
      [{ x1: x, y1: by, x2: bx, y2: by }],
    );
    return [horizontal, vertical];
  }

  if (gx) {
    // In a row: the part of the y range that both boxes have is not empty (they are not apart on y)
    const y = middle(Math.max(a.top, b.top), Math.min(a.bottom, b.bottom));
    return [make('x', { x1: gx.start, y1: y, x2: gx.end, y2: y })];
  }
  if (gy) {
    const x = middle(Math.max(a.left, b.left), Math.min(a.right, b.right));
    return [make('y', { x1: x, y1: gy.start, x2: x, y2: gy.end })];
  }

  // Neither apart: only a box that is inside the other on both axes has distances to show
  const aInside =
    within(a.left, a.right, b.left, b.right) && within(a.top, a.bottom, b.top, b.bottom);
  const bInside =
    within(b.left, b.right, a.left, a.right) && within(b.top, b.bottom, a.top, a.bottom);
  if (!aInside && !bInside) return [];
  const [inner, outer] = aInside ? [a, b] : [b, a];
  const y = middle(inner.top, inner.bottom);
  const x = middle(inner.left, inner.right);
  return [
    make('x', { x1: outer.left, y1: y, x2: inner.left, y2: y }),
    make('x', { x1: inner.right, y1: y, x2: outer.right, y2: y }),
    make('y', { x1: x, y1: outer.top, x2: x, y2: inner.top }),
    make('y', { x1: x, y1: inner.bottom, x2: x, y2: outer.bottom }),
  ];
}
