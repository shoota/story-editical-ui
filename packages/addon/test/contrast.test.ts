import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  colorDistance,
  composite,
  contrastRatio,
  formatRatio,
  isLargeText,
  isLevel,
  MAX_FAILING,
  parseContrastReport,
  passes,
  requiredRatio,
  toHex,
} from '../src/shared/contrast.ts';

const rgb = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
const WHITE = rgb(255, 255, 255);
const BLACK = rgb(0, 0, 0);
const gray = (n: number) => rgb(n, n, n);

describe('ratio', () => {
  test('black on white is 21 and a color on itself is 1', () => {
    assert.ok(Math.abs(contrastRatio(BLACK, WHITE) - 21) < 1e-9);
    assert.ok(Math.abs(contrastRatio(WHITE, BLACK) - 21) < 1e-9);
    assert.equal(contrastRatio(rgb(12, 99, 200), rgb(12, 99, 200)), 1);
  });

  test('the well-known edge: #767676 on white passes 4.5 and #777777 does not', () => {
    const pass = contrastRatio(gray(0x76), WHITE);
    const fail = contrastRatio(gray(0x77), WHITE);
    assert.ok(pass >= 4.5 && pass < 4.55, String(pass));
    assert.ok(fail < 4.5 && fail > 4.45, String(fail));
    assert.equal(passes(pass, 4.5), true);
    assert.equal(passes(fail, 4.5), false);
  });

  test('a ratio is compared as it is, and shown cut, never rounded up to the line', () => {
    assert.equal(passes(4.499999, 4.5), false);
    assert.equal(passes(4.5, 4.5), true);
    assert.equal(formatRatio(4.4999), '4.49');
    assert.equal(formatRatio(4.5), '4.50');
    assert.equal(formatRatio(2.999), '2.99');
    assert.equal(formatRatio(21), '21.00');
  });
});

describe('size and level', () => {
  test('large text starts at 24px, or 18.66px in bold', () => {
    assert.equal(isLargeText(24, 400), true);
    assert.equal(isLargeText(23.99, 400), false);
    assert.equal(isLargeText(18.66, 700), true);
    assert.equal(isLargeText(18.66, 699), false);
    assert.equal(isLargeText(18.65, 700), false);
    assert.equal(isLargeText(14, 900), false);
    assert.equal(isLargeText(40, 100), true);
  });

  test('what each level asks of each size', () => {
    assert.equal(requiredRatio('AA', false), 4.5);
    assert.equal(requiredRatio('AA', true), 3);
    assert.equal(requiredRatio('AAA', false), 7);
    assert.equal(requiredRatio('AAA', true), 4.5);
  });

  test('only the two levels are levels', () => {
    assert.equal(isLevel('AA'), true);
    assert.equal(isLevel('AAA'), true);
    for (const bad of ['aa', 'A', '', undefined, null, 1, {}]) assert.equal(isLevel(bad), false);
  });
});

describe('composite', () => {
  test('half black over white is the middle gray, and over nothing it stays as it was', () => {
    const half = composite(rgb(0, 0, 0, 0.5), WHITE);
    assert.ok(Math.abs(half.r - 127.5) < 1e-9 && half.a === 1);
    const alone = composite(rgb(10, 20, 30, 0.5), rgb(0, 0, 0, 0));
    assert.deepEqual(alone, rgb(10, 20, 30, 0.5));
  });

  test('a color that is not there leaves what is under it, and an opaque one hides it', () => {
    assert.deepEqual(composite(rgb(1, 2, 3, 0), WHITE), WHITE);
    assert.deepEqual(composite(rgb(1, 2, 3, 1), WHITE), rgb(1, 2, 3, 1));
  });

  test('two translucent layers over white come out as the layers stacked', () => {
    // 50% black over 50% black over white: 75% black, so 63.75
    const middle = composite(rgb(0, 0, 0, 0.5), WHITE);
    const top = composite(rgb(0, 0, 0, 0.5), middle);
    assert.ok(Math.abs(top.r - 63.75) < 1e-9, String(top.r));
  });
});

describe('colors out', () => {
  test('hex is clamped and rounded, and the distance is the straight one', () => {
    assert.equal(toHex(rgb(255.4, -3, 127.5)), '#ff0080');
    assert.equal(colorDistance(rgb(0, 0, 0), rgb(3, 4, 0)), 5);
  });
});

describe('parseContrastReport', () => {
  const target = { selector: '> p:nth-of-type(1)', tag: 'p', label: 'p "Hello"' };
  const row = {
    target,
    text: 'Hello',
    fg: '#777777',
    bg: '#ffffff',
    ratio: 4.48,
    required: 4.5,
    large: false,
    size: 16,
    weight: 400,
    suggestions: [{ side: 'text', name: '--gray-12', color: '#202020', ratio: 15.9 }],
  };
  const report = {
    storyId: 'a--b',
    level: 'AA',
    scanned: 3,
    passing: 1,
    exempt: 0,
    onCanvas: 0,
    offscreen: 0,
    failing: [row],
    failingCount: 1,
    unknownCount: 1,
    unknownByReason: [{ reason: 'opacity', count: 1 }],
    unknown: [{ target, reason: 'opacity' }],
    truncated: false,
  };

  test('a good report comes back as it is', () => {
    assert.deepEqual(parseContrastReport(report), report);
  });

  test('what is not a report is refused, whatever it is', () => {
    for (const bad of [
      null,
      undefined,
      1,
      'x',
      [],
      [report],
      {},
      { ...report, level: 'A' },
      { ...report, scanned: -1 },
      { ...report, scanned: 1.5 },
      { ...report, storyId: '' },
    ]) {
      assert.equal(parseContrastReport(bad), undefined, JSON.stringify(bad)?.slice(0, 40));
    }
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    assert.equal(parseContrastReport(proxy), undefined);
  });

  test('a selector is kept whole up to the length the editor accepts, and a longer one drops its row', () => {
    const deep = (steps: number) =>
      `> ${Array.from({ length: steps }, () => 'div:nth-of-type(1)').join(' > ')}`;
    const fits = deep(40);
    assert.ok(fits.length > 400 && fits.length < 1000, String(fits.length));
    const parsed = parseContrastReport({
      ...report,
      failing: [{ ...row, target: { ...target, selector: fits } }],
      unknown: [{ target: { ...target, selector: fits }, reason: 'opacity' }],
    });
    assert.equal(parsed?.failing[0]?.target.selector, fits);
    assert.equal(parsed?.unknown[0]?.target.selector, fits);
    const tooLong = deep(60);
    assert.ok(tooLong.length > 1000);
    const dropped = parseContrastReport({
      ...report,
      failing: [{ ...row, target: { ...target, selector: tooLong } }, row],
    });
    assert.equal(dropped?.failing.length, 1);
    assert.equal(dropped?.failing[0]?.target.selector, target.selector);
  });

  test('a tag is a name as the editor writes it: SVG names keep their capitals, markup does not pass', () => {
    for (const tag of ['foreignObject', 'textPath', 'my-element', 'p']) {
      const parsed = parseContrastReport({
        ...report,
        failing: [{ ...row, target: { ...target, tag } }],
      });
      assert.equal(parsed?.failing[0]?.target.tag, tag, tag);
    }
    for (const tag of ['<img>', 'a b', '1p', '', 'p;', 'x'.repeat(41)]) {
      const parsed = parseContrastReport({
        ...report,
        failing: [{ ...row, target: { ...target, tag } }],
      });
      assert.equal(parsed?.failing.length, 0, tag);
    }
  });

  test('a story id of the length a draft may have is accepted', () => {
    const long = `a${'b'.repeat(300)}--c`;
    assert.equal(parseContrastReport({ ...report, storyId: long })?.storyId, long);
  });

  test('the counts of what was judged on the canvas or off the screen are counts', () => {
    for (const bad of [-1, 1.5, '2', null, Number.NaN, 2_000_000]) {
      assert.equal(parseContrastReport({ ...report, onCanvas: bad }), undefined, String(bad));
      assert.equal(parseContrastReport({ ...report, offscreen: bad }), undefined, String(bad));
    }
    const { onCanvas: _a, ...without } = report;
    assert.equal(parseContrastReport(without), undefined);
  });

  test('every reason is one that can be shown, and only those', () => {
    for (const reason of ['covered', 'shadow', 'outside', 'svg', 'color', 'text-fill']) {
      const parsed = parseContrastReport({ ...report, unknown: [{ target, reason }] });
      assert.equal(parsed?.unknown[0]?.reason, reason);
    }
    const parsed = parseContrastReport({ ...report, unknown: [{ target, reason: 'covered ' }] });
    assert.equal(parsed?.unknown.length, 0);
  });

  test('a row that is wrong in any field is dropped and the others stay', () => {
    const bad = [
      { ...row, fg: 'red' },
      { ...row, bg: '#fff' },
      { ...row, ratio: Number.NaN },
      { ...row, ratio: 22 },
      { ...row, ratio: 0.5 },
      { ...row, required: 5 },
      { ...row, large: 'yes' },
      { ...row, size: -1 },
      { ...row, weight: 0 },
      { ...row, target: { ...target, selector: '> p, body' } },
      { ...row, target: { ...target, selector: 'a { color: red }' } },
      { ...row, target: { ...target, tag: 'p q' } },
      { ...row, target: null },
      null,
      7,
    ];
    const parsed = parseContrastReport({ ...report, failing: [...bad, row] });
    assert.deepEqual(parsed?.failing, [row]);
  });

  test('a token that is not a token name, and a color that is not a color, are dropped from the suggestions', () => {
    const suggestions = [
      { side: 'text', name: '--ok', color: '#000000', ratio: 7 },
      { side: 'background', name: '--ok2', color: '#ffffff', ratio: 12 },
      { side: 'text', name: 'color', color: '#000000', ratio: 7 },
      { side: 'text', name: '--a b', color: '#000000', ratio: 7 },
      { side: 'text', name: '--x);}', color: '#000000', ratio: 7 },
      { side: 'text', name: '--ok', color: 'url(x)', ratio: 7 },
      { side: 'both', name: '--ok', color: '#000000', ratio: 7 },
    ];
    const parsed = parseContrastReport({ ...report, failing: [{ ...row, suggestions }] });
    assert.deepEqual(
      parsed?.failing[0]?.suggestions.map((s) => s.name),
      ['--ok', '--ok2'],
    );
    // Only the first few are looked at, so the ones that are wrong in their ratio get a list of their own
    const ratios = [
      { side: 'text', name: '--high', color: '#000000', ratio: 22 },
      { side: 'text', name: '--low', color: '#000000', ratio: 0.5 },
      { side: 'text', name: '--nan', color: '#000000', ratio: Number.NaN },
      { side: 'text', name: '--str', color: '#000000', ratio: '7' },
      null,
      { side: 'text', name: '--fine', color: '#000000', ratio: 21 },
    ];
    const second = parseContrastReport({ ...report, failing: [{ ...row, suggestions: ratios }] });
    assert.deepEqual(
      second?.failing[0]?.suggestions.map((s) => s.name),
      ['--fine'],
    );
  });

  test('rows, suggestions, text and labels are held to their limits', () => {
    const many = Array.from({ length: MAX_FAILING + 50 }, () => row);
    assert.equal(parseContrastReport({ ...report, failing: many })?.failing.length, MAX_FAILING);
    const long = parseContrastReport({
      ...report,
      failing: [{ ...row, text: 'x'.repeat(5000), target: { ...target, label: 'y'.repeat(5000) } }],
    });
    assert.equal(long?.failing[0]?.text.length, 60);
    assert.equal(long?.failing[0]?.target.label.length, 200);
    const sixty = Array.from({ length: 60 }, () => row.suggestions[0]);
    assert.ok(
      (parseContrastReport({ ...report, failing: [{ ...row, suggestions: sixty }] })?.failing[0]
        ?.suggestions.length ?? 99) <= 6,
    );
  });

  test('a reason that is not one of the reasons is dropped, and line breaks in text are collapsed', () => {
    const parsed = parseContrastReport({
      ...report,
      unknown: [
        { target, reason: 'because' },
        { target, reason: 'covered' },
      ],
      unknownByReason: [
        { reason: 'because', count: 1 },
        { reason: 'covered', count: 2 },
      ],
      failing: [{ ...row, text: 'a\nb\r\nc' }],
    });
    assert.deepEqual(
      parsed?.unknown.map((item) => item.reason),
      ['covered'],
    );
    assert.deepEqual(parsed?.unknownByReason, [{ reason: 'covered', count: 2 }]);
    assert.equal(parsed?.failing[0]?.text, 'a b c');
  });
});
