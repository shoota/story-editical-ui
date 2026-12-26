import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  breakpointsIn,
  clampWidth,
  MAX_BREAKPOINTS,
  MAX_WIDTH,
  MIN_WIDTH,
  parseBreakpoints,
  tallyBreakpoints,
  widthsAround,
} from '../src/shared/viewports.ts';

describe('breakpointsIn', () => {
  test('min-width and max-width, in px, em and rem', () => {
    assert.deepEqual(breakpointsIn('(min-width: 768px)'), [{ width: 768, kind: 'min' }]);
    assert.deepEqual(breakpointsIn('(min-width:48em)'), [{ width: 768, kind: 'min' }]);
    assert.deepEqual(breakpointsIn('(min-width: 40rem)'), [{ width: 640, kind: 'min' }]);
    assert.deepEqual(breakpointsIn('(max-width: 600px)'), [{ width: 600, kind: 'max' }]);
    assert.deepEqual(breakpointsIn('(MIN-WIDTH: 768PX)'), [{ width: 768, kind: 'min' }]);
  });

  test('a width is the whole pixel where the condition flips, whatever the fraction', () => {
    // Holds from 768 on
    assert.deepEqual(breakpointsIn('(min-width: 767.5px)'), [{ width: 768, kind: 'min' }]);
    // Holds up to 767 (767.98 is between 767 and 768)
    assert.deepEqual(breakpointsIn('(max-width: 767.98px)'), [{ width: 767, kind: 'max' }]);
    assert.deepEqual(breakpointsIn('(max-width: 47.9375em)'), [{ width: 767, kind: 'max' }]);
  });

  test('the range syntax, with its strict and loose comparisons', () => {
    assert.deepEqual(breakpointsIn('(width >= 768px)'), [{ width: 768, kind: 'min' }]);
    assert.deepEqual(breakpointsIn('(width > 768px)'), [{ width: 769, kind: 'min' }]);
    assert.deepEqual(breakpointsIn('(width <= 600px)'), [{ width: 600, kind: 'max' }]);
    assert.deepEqual(breakpointsIn('(width < 600px)'), [{ width: 599, kind: 'max' }]);
    assert.deepEqual(breakpointsIn('(inline-size > 30em)'), [{ width: 481, kind: 'min' }]);
    // The same, with the length first
    assert.deepEqual(breakpointsIn('(768px <= width)'), [{ width: 768, kind: 'min' }]);
    assert.deepEqual(breakpointsIn('(768px > width)'), [{ width: 767, kind: 'max' }]);
    assert.deepEqual(breakpointsIn('(400px <= width <= 900px)'), [
      { width: 400, kind: 'min' },
      { width: 900, kind: 'max' },
    ]);
    assert.deepEqual(breakpointsIn('(400px < width < 900px)'), [
      { width: 401, kind: 'min' },
      { width: 899, kind: 'max' },
    ]);
  });

  test('several features in one condition', () => {
    assert.deepEqual(
      breakpointsIn('@media screen and (min-width: 640px) and (max-width: 1023px)'),
      [
        { width: 640, kind: 'min' },
        { width: 1023, kind: 'max' },
      ],
    );
  });

  test('what is not a plain width in px, em or rem is not a breakpoint', () => {
    for (const condition of [
      '(min-height: 600px)',
      '(min-resolution: 2dppx)',
      '(min-width: calc(1px + 2px))',
      '(min-width: 100vw)',
      '(min-width: 50%)',
      '(min-width: 0px)',
      '(min-width: -5px)',
      '(min-width: 99999px)',
      '(min-width: 1e3px)',
      '(width = 768px)',
      '(prefers-color-scheme: dark)',
      '(orientation: landscape)',
      'print',
      '',
      '(min-width: )',
      '(min-width: 768px',
    ]) {
      assert.deepEqual(breakpointsIn(condition), [], condition);
    }
  });

  test('what is not text, or is too long, gives nothing', () => {
    for (const input of [undefined, null, 5, {}, [], Symbol.iterator] as unknown[]) {
      assert.deepEqual(breakpointsIn(input as string), []);
    }
    assert.deepEqual(breakpointsIn(`(min-width: 768px)${' '.repeat(400)}`), []);
  });
});

describe('tallyBreakpoints', () => {
  test('counts the rules of every condition that has the breakpoint, per source and kind', () => {
    const tally = tallyBreakpoints(
      new Map([
        ['@media (min-width: 768px)', 10],
        ['@media screen and (min-width: 768px) and (max-width: 1023px)', 5],
        ['@container card (min-width: 400px)', 3],
        ['@container (width >= 768px)', 2],
        ['@layer base', 40],
        ['@supports (min-width: 100px)', 40],
        ['@media (prefers-color-scheme: dark)', 7],
      ]),
    );
    assert.deepEqual(tally, [
      { width: 400, kind: 'min', source: 'container', count: 3 },
      { width: 768, kind: 'min', source: 'container', count: 2 },
      { width: 768, kind: 'min', source: 'media', count: 15 },
      { width: 1023, kind: 'max', source: 'media', count: 5 },
    ]);
  });

  test('keeps the most used, at most the limit, and sorts them by width', () => {
    const contexts = new Map<string, number>();
    for (let i = 1; i <= 100; i++) contexts.set(`@media (min-width: ${i * 10}px)`, i);
    const tally = tallyBreakpoints(contexts);
    assert.equal(tally.length, MAX_BREAKPOINTS);
    assert.ok(tally.every((item, i) => i === 0 || tally[i - 1]!.width < item.width));
    // The ones with the fewest rules are the ones that went
    assert.ok(tally.every((item) => item.count > 100 - MAX_BREAKPOINTS));
  });
});

describe('widthsAround', () => {
  test('both sides of the switch, one pixel apart', () => {
    assert.deepEqual(
      widthsAround({ width: 768, kind: 'min', source: 'media', count: 1 }),
      [767, 768],
    );
    assert.deepEqual(
      widthsAround({ width: 600, kind: 'max', source: 'media', count: 1 }),
      [600, 601],
    );
  });

  test('a width a frame cannot have is left out', () => {
    assert.deepEqual(widthsAround({ width: 120, kind: 'min', source: 'media', count: 1 }), [120]);
    assert.deepEqual(widthsAround({ width: 100, kind: 'min', source: 'media', count: 1 }), []);
    assert.deepEqual(widthsAround({ width: 4000, kind: 'max', source: 'media', count: 1 }), [4000]);
    assert.deepEqual(widthsAround({ width: 9000, kind: 'max', source: 'media', count: 1 }), []);
  });
});

describe('clampWidth', () => {
  test('whole pixels, held between the limits', () => {
    assert.equal(clampWidth('375'), 375);
    assert.equal(clampWidth(' 375 '), 375);
    assert.equal(clampWidth(12.6 + 400), 413);
    assert.equal(clampWidth('1e3'), 1000);
    assert.equal(clampWidth(5), MIN_WIDTH);
    assert.equal(clampWidth('99999'), MAX_WIDTH);
    assert.equal(clampWidth(-300), MIN_WIDTH);
  });

  test('what is not a number is nothing', () => {
    for (const input of [
      '',
      ' ',
      'abc',
      '12px',
      NaN,
      Infinity,
      null,
      undefined,
      {},
      [],
      true,
      '0x10x',
    ]) {
      assert.equal(clampWidth(input), undefined, String(input));
    }
  });
});

describe('parseBreakpoints', () => {
  const good = { width: 768, kind: 'min', source: 'media', count: 12 };

  test('what is not a list is refused', () => {
    for (const input of [undefined, null, 'x', 5, {}, { length: 1, 0: good }]) {
      assert.equal(parseBreakpoints(input), undefined);
    }
  });

  test('an entry that is wrong in any field is left out and the others stay', () => {
    const parsed = parseBreakpoints([
      good,
      { ...good, width: 0 },
      { ...good, width: 1.5 },
      { ...good, width: 10_001 },
      { ...good, width: '768' },
      { ...good, kind: 'MIN' },
      { ...good, source: 'style' },
      { ...good, count: -1 },
      { ...good, count: 1.5 },
      { ...good, count: 2_000_000 },
      { ...good, count: '3' },
      null,
      7,
      'x',
      { ...good, width: 1024, kind: 'max' },
    ]);
    assert.deepEqual(parsed, [good, { ...good, width: 1024, kind: 'max' }]);
  });

  test('only the four fields are kept, and an entry is not kept twice', () => {
    const parsed = parseBreakpoints([
      { ...good, extra: '<img>', __proto__: { polluted: 1 } },
      good,
    ]);
    assert.deepEqual(parsed, [good]);
    assert.equal(Object.hasOwn(parsed![0]!, 'extra'), false);
  });

  test('a list of any length is cut', () => {
    const many = Array.from({ length: 100_000 }, (_, i) => ({ ...good, width: (i % 9_000) + 1 }));
    assert.equal(parseBreakpoints(many)?.length, MAX_BREAKPOINTS);
  });
});
