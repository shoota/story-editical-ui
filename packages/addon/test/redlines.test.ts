import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Box, formatDistance, measure, type Redline } from '../src/shared/redlines.ts';

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

const summary = (lines: Redline[]) =>
  lines.map((line) => `${line.axis}:${line.label}@${line.x1},${line.y1}-${line.x2},${line.y2}`);

describe('how a distance is written', () => {
  test('a tenth of a px at most, without a trailing zero, and never -0', () => {
    assert.equal(formatDistance(12), '12');
    assert.equal(formatDistance(12.5), '12.5');
    assert.equal(formatDistance(12.54), '12.5');
    assert.equal(formatDistance(12.56), '12.6');
    assert.equal(formatDistance(0), '0');
    assert.equal(formatDistance(-0), '0');
    assert.equal(formatDistance(-0.04), '0');
    assert.equal(formatDistance(1000.04), '1000');
  });

  test('the difference of the edges is rounded, not the edges', () => {
    // Edges at 10.4 and 20.6 are 10.2 apart; rounding each edge first would say 11
    const [line] = measure(box(0, 0, 10.4, 10), box(20.6, 0, 40, 10));
    assert.equal(line?.label, '10.2');
    assert.equal(line?.distance, 10.2);
  });
});

describe('two boxes side by side', () => {
  test('a row: one horizontal segment across the gap, at the middle of the rows they share', () => {
    // a: x 10..60, y 20..120. b: x 100..180, y 70..250. The shared rows are 70..120, so y = 95
    const lines = measure(box(10, 20, 60, 120), box(100, 70, 180, 250));
    assert.deepEqual(summary(lines), ['x:40@60,95-100,95']);
    assert.deepEqual(lines[0]?.guides, []);
  });

  test('the same row the other way round: the same gap, from the other side', () => {
    const lines = measure(box(100, 70, 180, 250), box(10, 20, 60, 120));
    assert.deepEqual(summary(lines), ['x:40@60,95-100,95']);
  });

  test('a column: one vertical segment, at the middle of the columns they share', () => {
    // a: x 40..140, y 10..50. b: x 90..300, y 80..120. The shared columns are 90..140, so x = 115
    const lines = measure(box(40, 10, 140, 50), box(90, 80, 300, 120));
    assert.deepEqual(summary(lines), ['y:30@115,50-115,80']);
  });

  test('a box that is inside the other one on the other axis still has its gap', () => {
    // b is narrower than a and sits below it: the shared columns are all of b's
    const lines = measure(box(0, 0, 200, 40), box(50, 100, 80, 130));
    assert.deepEqual(summary(lines), ['y:60@65,40-65,100']);
  });

  test('boxes that touch are 0 apart: a segment of no length that still says so', () => {
    const lines = measure(box(0, 0, 50, 50), box(50, 10, 90, 30));
    assert.deepEqual(summary(lines), ['x:0@50,20-50,20']);
  });

  test('edges a hair apart are the same edge: touching, not crossing', () => {
    // A transform or a scale adds float error: 10.004 is 10
    const lines = measure(box(0, 0, 10.004, 50), box(10, 10, 40, 30));
    assert.deepEqual(
      lines.map((line) => `${line.axis}:${line.label}`),
      ['x:0'],
    );
    assert.deepEqual(
      measure(box(0, 0, 10.004, 10.004), box(10, 10, 20, 20)).map((line) => line.label),
      ['0', '0'],
    );
    // A box that is flush with its container by that much is inside it, and its flush side says 0
    // (the segment is drawn from its two ends, whichever comes first)
    const inset = measure(box(-0.004, 10, 50, 40), box(0, 0, 100, 100));
    assert.equal(inset.length, 4);
    assert.deepEqual(
      inset.map((line) => line.label),
      ['0', '50', '10', '60'],
    );
    // A layout unit (a 64th of a px, 0.0156) is not float error: it is a real overlap
    assert.deepEqual(measure(box(0, 0, 10.02, 50), box(10, 10, 40, 30)), []);
    assert.deepEqual(measure(box(0, 0, 10 + 1 / 64, 50), box(10, 10, 40, 30)), []);
  });

  test('a box of no width is still a box', () => {
    const lines = measure(box(0, 0, 10, 10), box(30, 0, 30, 10));
    assert.deepEqual(summary(lines), ['x:20@10,5-30,5']);
  });
});

describe('two boxes on a diagonal', () => {
  test('b below and to the right: both segments leave a, each with a guide on the side of b', () => {
    // a: x 10..70 (centre 40), y 10..50 (centre 30). b: x 110..200, y 90..140
    const lines = measure(box(10, 10, 70, 50), box(110, 90, 200, 140));
    assert.deepEqual(summary(lines), ['x:40@70,30-110,30', 'y:40@40,50-40,90']);
    // The left edge of b is extended up to the horizontal segment, and its top edge to the vertical one
    assert.deepEqual(lines[0]?.guides, [{ x1: 110, y1: 30, x2: 110, y2: 90 }]);
    assert.deepEqual(lines[1]?.guides, [{ x1: 40, y1: 90, x2: 110, y2: 90 }]);
  });

  test('b above and to the left: the same, mirrored', () => {
    // a: x 110..200 (centre 155), y 90..140 (centre 115). b: x 10..70, y 10..50
    const lines = measure(box(110, 90, 200, 140), box(10, 10, 70, 50));
    assert.deepEqual(summary(lines), ['x:40@70,115-110,115', 'y:40@155,50-155,90']);
    assert.deepEqual(lines[0]?.guides, [{ x1: 70, y1: 115, x2: 70, y2: 50 }]);
    assert.deepEqual(lines[1]?.guides, [{ x1: 155, y1: 50, x2: 70, y2: 50 }]);
  });

  test('b above and to the right, and below and to the left', () => {
    const upRight = measure(box(0, 100, 40, 140), box(100, 0, 150, 60));
    assert.deepEqual(summary(upRight), ['x:60@40,120-100,120', 'y:40@20,60-20,100']);
    assert.deepEqual(upRight[0]?.guides, [{ x1: 100, y1: 120, x2: 100, y2: 60 }]);
    assert.deepEqual(upRight[1]?.guides, [{ x1: 20, y1: 60, x2: 100, y2: 60 }]);
    const downLeft = measure(box(100, 0, 150, 60), box(0, 100, 40, 140));
    assert.deepEqual(summary(downLeft), ['x:60@40,30-100,30', 'y:40@125,60-125,100']);
    assert.deepEqual(downLeft[0]?.guides, [{ x1: 40, y1: 30, x2: 40, y2: 100 }]);
    assert.deepEqual(downLeft[1]?.guides, [{ x1: 125, y1: 100, x2: 40, y2: 100 }]);
  });

  test('corners that touch are 0 apart on both axes', () => {
    const lines = measure(box(0, 0, 10, 10), box(10, 10, 20, 20));
    assert.deepEqual(
      lines.map((line) => line.label),
      ['0', '0'],
    );
  });
});

describe('one box inside the other', () => {
  test('the four insets, each at the middle of the inner box', () => {
    // outer: x 0..300, y 0..200. inner: x 20..110, y 50..80 (centre 65, 65). All four insets differ
    const lines = measure(box(20, 50, 110, 80), box(0, 0, 300, 200));
    assert.deepEqual(summary(lines), [
      'x:20@0,65-20,65',
      'x:190@110,65-300,65',
      'y:50@65,0-65,50',
      'y:120@65,80-65,200',
    ]);
  });

  test('the same pair the other way round gives the same four', () => {
    const lines = measure(box(0, 0, 300, 200), box(20, 50, 110, 80));
    assert.deepEqual(summary(lines), [
      'x:20@0,65-20,65',
      'x:190@110,65-300,65',
      'y:50@65,0-65,50',
      'y:120@65,80-65,200',
    ]);
  });

  test('a box flush with its container has a 0 on that side', () => {
    const lines = measure(box(0, 10, 50, 40), box(0, 0, 100, 100));
    assert.deepEqual(
      lines.map((line) => `${line.axis}:${line.label}`),
      ['x:0', 'x:50', 'y:10', 'y:60'],
    );
  });

  test('two equal boxes: four zeros', () => {
    const lines = measure(box(5, 5, 25, 15), box(5, 5, 25, 15));
    assert.deepEqual(
      lines.map((line) => line.label),
      ['0', '0', '0', '0'],
    );
  });
});

describe('where there is nothing to measure', () => {
  test('boxes that cross have no gap and no inset', () => {
    assert.deepEqual(measure(box(0, 0, 100, 100), box(50, 50, 150, 150)), []);
  });

  test('boxes that cross like a plus sign', () => {
    assert.deepEqual(measure(box(0, 40, 100, 60), box(40, 0, 60, 100)), []);
  });

  test('a box that sticks out of the other on one side', () => {
    // b is inside a on x and on the top, and ends below a
    assert.deepEqual(measure(box(0, 0, 100, 100), box(20, 20, 60, 140)), []);
    assert.deepEqual(measure(box(20, 20, 60, 140), box(0, 0, 100, 100)), []);
  });

  test('a box that is not finite or is turned inside out', () => {
    const good = box(0, 0, 10, 10);
    assert.deepEqual(measure(box(Number.NaN, 0, 10, 10), good), []);
    assert.deepEqual(measure(good, box(0, 0, Number.POSITIVE_INFINITY, 10)), []);
    assert.deepEqual(measure(box(10, 0, 0, 10), good), []);
    assert.deepEqual(measure(good, box(0, 10, 10, 0)), []);
  });
});

describe('against a count of the empty space, worked out another way', () => {
  // Every integer box in a small field, every pair: the segments are walked one unit at a time and
  // the units that are empty (in neither box, or in the outer box and not the inner one) are counted.
  // This does not use the way `measure` finds its numbers: it checks them against the picture
  const inside = (b: Box, x: number, y: number) =>
    x > b.left && x < b.right && y > b.top && y < b.bottom;
  // A unit step at (x, y) is "empty" when its middle is inside neither box
  const empty = (a: Box, b: Box, x: number, y: number) => !inside(a, x, y) && !inside(b, x, y);

  const boxes: Box[] = [];
  for (const left of [0, 2, 5])
    for (const width of [1, 3, 6])
      for (const top of [0, 3, 4])
        for (const height of [2, 5]) boxes.push(box(left, top, left + width, top + height));

  test('the gap segments cover exactly the empty units between the boxes', () => {
    let checked = 0;
    for (const a of boxes) {
      for (const b of boxes) {
        const lines = measure(a, b);
        // Four lines are the insets, which have a test of their own below; any other line is a gap
        if (lines.length === 4) continue;
        for (const line of lines) {
          // The middle of a gap is in neither box (a segment drawn across a box would fail here)
          const [mx, my] = mid(line);
          if (line.x1 !== line.x2 || line.y1 !== line.y2) {
            assert.ok(
              !inside(a, mx, my) && !inside(b, mx, my),
              `across a box: ${summary([line]).join()}`,
            );
          }
          let units = 0;
          if (line.axis === 'x') {
            for (let x = line.x1; x < line.x2; x++) if (empty(a, b, x + 0.5, line.y1)) units++;
          } else {
            for (let y = line.y1; y < line.y2; y++) if (empty(a, b, line.x1, y + 0.5)) units++;
          }
          // The segment is a whole number of units here, all empty
          assert.equal(
            units,
            line.axis === 'x' ? line.x2 - line.x1 : line.y2 - line.y1,
            summary([line]).join(),
          );
          checked++;
        }
      }
    }
    assert.ok(checked > 1000, `only ${checked} segments were checked`);
  });

  test('a gap segment lies across the rows or columns that it is measured in', () => {
    let rows = 0;
    let diagonals = 0;
    for (const a of boxes) {
      for (const b of boxes) {
        const lines = measure(a, b);
        if (lines.length === 4 || lines.length === 0) continue;
        const [first, second] = lines;
        if (lines.length === 1 && first) {
          // A row: at a height that both boxes cover; a column: at an x that both cover
          if (first.axis === 'x') {
            assert.ok(
              first.y1 > Math.max(a.top, b.top) && first.y1 < Math.min(a.bottom, b.bottom),
              summary(lines).join(),
            );
          } else {
            assert.ok(
              first.x1 > Math.max(a.left, b.left) && first.x1 < Math.min(a.right, b.right),
              summary(lines).join(),
            );
          }
          assert.deepEqual(first.guides, []);
          rows++;
        } else if (first && second) {
          // A diagonal: each segment leaves a at a height (x) that a covers, and each guide ends on a corner of b
          const across = first.axis === 'x' ? first : second;
          const down = first.axis === 'x' ? second : first;
          assert.ok(across.y1 > a.top && across.y1 < a.bottom, summary(lines).join());
          assert.ok(down.x1 > a.left && down.x1 < a.right, summary(lines).join());
          const corners = [
            [b.left, b.top],
            [b.left, b.bottom],
            [b.right, b.top],
            [b.right, b.bottom],
          ];
          for (const line of [across, down]) {
            assert.equal(line.guides.length, 1);
            const guide = line.guides[0]!;
            assert.ok(
              corners.some(([x, y]) => x === guide.x2 && y === guide.y2),
              `a guide that does not end on a corner of b: ${JSON.stringify(guide)}`,
            );
            // and it starts where the segment ends
            assert.ok(
              (guide.x1 === line.x2 && guide.y1 === line.y2) ||
                (guide.x1 === line.x1 && guide.y1 === line.y1),
              `a guide that does not start at an end of its segment: ${JSON.stringify([guide, line])}`,
            );
          }
          diagonals++;
        }
      }
    }
    assert.ok(rows > 100 && diagonals > 100, `${rows} rows and columns, ${diagonals} diagonals`);
  });

  test('the insets cover exactly the units between the inner and the outer edge', () => {
    let checked = 0;
    for (const a of boxes) {
      for (const b of boxes) {
        const lines = measure(a, b);
        if (lines.length !== 4) continue;
        const [inner, outer] = within(a, b) ? [a, b] : [b, a];
        for (const line of lines) {
          let units = 0;
          const step = (x: number, y: number) => {
            if (inside(outer, x, y) && !inside(inner, x, y)) units++;
          };
          if (line.axis === 'x') {
            for (let x = line.x1; x < line.x2; x++) step(x + 0.5, line.y1);
          } else {
            for (let y = line.y1; y < line.y2; y++) step(line.x1, y + 0.5);
          }
          const length = line.axis === 'x' ? line.x2 - line.x1 : line.y2 - line.y1;
          assert.equal(units, length, summary([line]).join());
          checked++;
        }
      }
    }
    assert.ok(checked > 40, `only ${checked} insets were checked`);
  });

  test('swapping the two boxes gives the same distances, and every distance is a whole count of units here', () => {
    const key = (lines: Redline[]) => lines.map((line) => `${line.axis}${line.label}`).sort();
    for (const a of boxes) {
      for (const b of boxes) {
        assert.deepEqual(key(measure(a, b)), key(measure(b, a)), `${JSON.stringify([a, b])}`);
        for (const line of measure(a, b)) {
          assert.ok(line.distance >= 0 && Number.isInteger(line.distance));
          assert.equal(line.label, String(line.distance));
        }
      }
    }
  });

  test('a pair has a gap on an axis exactly when its intervals do not overlap', () => {
    for (const a of boxes) {
      for (const b of boxes) {
        const apartX = a.right <= b.left || b.right <= a.left;
        const apartY = a.bottom <= b.top || b.bottom <= a.top;
        const lines = measure(a, b);
        const horizontal = lines.filter((line) => line.axis === 'x').length;
        const vertical = lines.filter((line) => line.axis === 'y').length;
        if (apartX && apartY) assert.deepEqual([horizontal, vertical], [1, 1]);
        else if (apartX) assert.deepEqual([horizontal, vertical], [1, 0]);
        else if (apartY) assert.deepEqual([horizontal, vertical], [0, 1]);
        else assert.ok(lines.length === 0 || lines.length === 4);
      }
    }
  });

  function within(inner: Box, outer: Box) {
    return (
      outer.left <= inner.left &&
      inner.right <= outer.right &&
      outer.top <= inner.top &&
      inner.bottom <= outer.bottom
    );
  }

  function mid(line: Redline): [number, number] {
    return [(line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2];
  }
});
