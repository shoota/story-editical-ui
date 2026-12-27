import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  coveragePercent,
  createTally,
  type DeclarationVerdict,
  isSwatchColor,
  judgeDeclaration,
  judgeRaw,
  judgeToken,
  type Longhand,
  lintTypeOf,
  type LintType,
  MAX_EXAMPLES,
  MAX_FINDINGS,
  MAX_PROPERTIES,
  MAX_TOKENS_PER_VALUE,
  parseTokenLintReport,
  splitDeclarations,
  type TokenIndex,
  usesToken,
} from '../src/shared/tokenlint.ts';

const target = (n: number) => ({
  selector: `> div:nth-of-type(${n})`,
  tag: 'div',
  label: `div ${n}`,
});

/** A stand-in for the browser's computed form: lower case, one space after a comma, `rem` as 16px */
const normalize = (_type: LintType, value: string) => {
  const rem = /^(-?[\d.]+)rem$/i.exec(value);
  if (rem) return `${Number(rem[1]) * 16}px`;
  return value.toLowerCase().replace(/\s*,\s*/g, ', ');
};

const index = (entries: Partial<Record<LintType, Record<string, string[]>>>): TokenIndex =>
  new Map(
    Object.entries(entries).map(([type, byValue]) => [
      type as LintType,
      new Map(Object.entries(byValue!)),
    ]),
  );

const longhands = (...pairs: Array<[string, string]>): Longhand[] =>
  pairs.map(([property, value]) => ({ property, value }));

describe('declarations of a block of css', () => {
  test('split at the semicolons, without the spacing and `!important`', () => {
    assert.deepEqual(splitDeclarations('color: red; margin: 0 auto !important;'), [
      { name: 'color', value: 'red', important: false },
      { name: 'margin', value: '0 auto', important: true },
    ]);
    // An element's `style` attribute has no closing semicolon
    assert.deepEqual(splitDeclarations('padding: 8px'), [
      { name: 'padding', value: '8px', important: false },
    ]);
    assert.deepEqual(splitDeclarations('a:b ! IMPORTANT'), [
      { name: 'a', value: 'b', important: true },
    ]);
    // Only the last `!important` is one, and an exclamation mark that is not followed by it is not
    assert.deepEqual(splitDeclarations('a: b!important !important; c: d! e; f: g !important x'), [
      { name: 'a', value: 'b!important', important: true },
      { name: 'c', value: 'd! e', important: false },
      { name: 'f', value: 'g !important x', important: false },
    ]);
  });

  test('a long run of spaces is read in one pass (the custom property keeps them)', () => {
    const started = performance.now();
    // A pattern that looks for `\s*!\s*important` from every position takes half a second on this
    const [declaration] = splitDeclarations(`--x: a${' '.repeat(9000)}!${' '.repeat(9000)}b`);
    assert.equal(declaration?.name, '--x');
    assert.equal(declaration?.important, false);
    assert.ok(performance.now() - started < 200, 'one pass over the text');
  });

  test('a semicolon inside a string, parentheses or a url is not a split', () => {
    const [first, second] = splitDeclarations(
      'font-family: "A;B", serif; background: url(data:image/png;base64,AAA) no-repeat; x: y',
    );
    assert.equal(first?.value, '"A;B", serif');
    assert.equal(second?.value, 'url(data:image/png;base64,AAA) no-repeat');
    assert.equal(splitDeclarations('a: b; c: d').length, 2);
    assert.equal(splitDeclarations("content: ';'; color: red").length, 2);
  });

  test('odd text gives nothing and never throws', () => {
    for (const text of ['', ';', ';;', ':', 'a', 'a:', ': b', 'a b: c', '"', '(', 'a: "']) {
      assert.ok(Array.isArray(splitDeclarations(text)), text);
    }
    assert.deepEqual(splitDeclarations('a:'), []);
    assert.deepEqual(splitDeclarations(': b'), []);
    assert.deepEqual(splitDeclarations('a b: c'), []);
  });

  test('a block is read up to a limit, and the declaration the limit cut is not read', () => {
    const many = Array.from({ length: 1000 }, (_, i) => `--v${i}: ${i}`).join('; ');
    assert.equal(splitDeclarations(many).length, 400);
    const long = `color: red; ${'x'.repeat(30_000)}`;
    assert.deepEqual(
      splitDeclarations(long).map((d) => d.name),
      ['color'],
    );
  });

  test('a value that holds a var() is a use of a token', () => {
    assert.ok(usesToken('var(--x)'));
    assert.ok(usesToken('1px solid VAR(--c, red)'));
    assert.ok(usesToken('calc(var(--a) * 2)'));
    assert.ok(!usesToken('1px solid red'));
    assert.ok(!usesToken('variable'));
    // A function of another name that ends in "var" is not var()
    assert.ok(!usesToken('invar(1)'));
    assert.ok(!usesToken('somevar(--x)'));
  });
});

describe('which properties a token could stand for', () => {
  test('colors, lengths, shadows, fonts and durations', () => {
    assert.equal(lintTypeOf('background-color'), 'color');
    assert.equal(lintTypeOf('border-top-color'), 'color');
    assert.equal(lintTypeOf('padding-left'), 'length');
    assert.equal(lintTypeOf('margin-block-start'), 'length');
    assert.equal(lintTypeOf('border-top-left-radius'), 'length');
    assert.equal(lintTypeOf('row-gap'), 'length');
    assert.equal(lintTypeOf('box-shadow'), 'shadow');
    assert.equal(lintTypeOf('font-family'), 'font');
    assert.equal(lintTypeOf('transition-duration'), 'duration');
  });

  test('size, position and shorthands are not in the table: only the longhands that they set are', () => {
    for (const name of [
      'width',
      'height',
      'top',
      'left',
      'z-index',
      'opacity',
      'display',
      'padding',
      'margin',
      'border',
      'background',
    ]) {
      assert.equal(lintTypeOf(name), undefined, name);
    }
    assert.equal(lintTypeOf(undefined), undefined);
    assert.equal(lintTypeOf(3), undefined);
    assert.equal(lintTypeOf('__proto__'), undefined);
    assert.equal(lintTypeOf('constructor'), undefined);
  });
});

describe('which written-out values count', () => {
  test('a named color is a value to flag, the ones that depend on the context are not compared', () => {
    assert.equal(judgeRaw('color', 'red'), 'raw');
    assert.equal(judgeRaw('color', '#1c7ed6'), 'raw');
    assert.equal(judgeRaw('color', 'rgb(0 0 0 / 50%)'), 'raw');
    assert.equal(judgeRaw('color', 'color-mix(in srgb, red 50%, blue)'), 'raw');
    assert.equal(judgeRaw('color', 'currentcolor'), 'ignore');
    assert.equal(judgeRaw('color', 'CurrentColor'), 'ignore');
    assert.equal(judgeRaw('color', 'transparent'), 'ignore');
    assert.equal(judgeRaw('color', 'CanvasText'), 'ignore');
    assert.equal(judgeRaw('color', 'inherit'), 'ignore');
    assert.equal(judgeRaw('color', 'light-dark(#fff, #000)'), 'context');
    assert.equal(judgeRaw('color', 'color-mix(in srgb, currentcolor 50%, white)'), 'context');
    assert.equal(judgeRaw('color', 'rgb(from red r g b)'), 'context');
  });

  test('a length is compared only when it is one absolute length', () => {
    for (const value of [
      '16px',
      '1rem',
      '0.5rem',
      '.5rem',
      '12pt',
      '2cm',
      '10vw',
      '-4px',
      '+4px',
    ]) {
      assert.equal(judgeRaw('length', value), 'raw', value);
    }
    for (const value of [
      '0',
      '0px',
      '0rem',
      '0.0px',
      'auto',
      '50%',
      '1em',
      '2ex',
      'calc(1px + 2px)',
      'thin',
      'inherit',
      'min(1px, 2px)',
      '8px 16px',
      '',
    ]) {
      assert.equal(judgeRaw('length', value), 'ignore', value);
    }
  });

  test('a shadow depends on the context when it has a currentcolor or a relative length', () => {
    assert.equal(judgeRaw('shadow', '0 1px 2px rgba(0, 0, 0, 0.1)'), 'raw');
    assert.equal(judgeRaw('shadow', '0 1px 2px 0.5em red'), 'context');
    assert.equal(judgeRaw('shadow', '0 0 4px currentcolor'), 'context');
    assert.equal(judgeRaw('shadow', 'inset 0 0 0 1px CurrentColor'), 'context');
    assert.equal(judgeRaw('shadow', 'none'), 'ignore');
    assert.equal(judgeRaw('shadow', 'initial'), 'ignore');
  });

  test('a font family list is compared whole, a duration only when it is not zero', () => {
    assert.equal(judgeRaw('font', 'Inter, sans-serif'), 'raw');
    assert.equal(judgeRaw('font', 'inherit'), 'ignore');
    assert.equal(judgeRaw('duration', '200ms'), 'raw');
    assert.equal(judgeRaw('duration', '.2s'), 'raw');
    assert.equal(judgeRaw('duration', '0s'), 'ignore');
    assert.equal(judgeRaw('duration', '0ms'), 'ignore');
    assert.equal(judgeRaw('duration', 'var(--d)'), 'ignore');
    assert.equal(judgeRaw('duration', '1x'), 'ignore');
  });

  test('a value that is empty or very long is ignored', () => {
    assert.equal(judgeRaw('color', ''), 'ignore');
    assert.equal(judgeRaw('color', '   '), 'ignore');
    assert.equal(judgeRaw('font', 'a'.repeat(301)), 'ignore');
  });
});

describe('which values of a token count', () => {
  test('a length written as a sum of absolute lengths is a value, the same as one written out', () => {
    assert.equal(judgeToken('length', 'calc(4px * 4)'), 'raw');
    assert.equal(judgeToken('length', 'calc(4px * 1)'), 'raw');
    assert.equal(judgeToken('length', 'calc(1rem + 2px)'), 'raw');
    assert.equal(judgeToken('length', 'min(10px, 2rem)'), 'raw');
    assert.equal(judgeToken('length', 'clamp(1rem, 2vw, 3rem)'), 'raw');
    assert.equal(judgeToken('length', '16px'), 'raw');
    assert.equal(judgeToken('length', '0'), 'ignore');
  });

  test('a length that is relative to the element it is used on depends on the context', () => {
    assert.equal(judgeToken('length', 'calc(1em + 2px)'), 'context');
    assert.equal(judgeToken('length', 'calc(100% - 4px)'), 'context');
    assert.equal(judgeToken('length', 'calc(2ch * 3)'), 'context');
    assert.equal(judgeToken('length', 'calc(1lh)'), 'context');
    assert.equal(judgeToken('length', 'calc(var(--a) * 2)'), 'context');
    assert.equal(judgeToken('length', 'calc(env(safe-area-inset-top) + 4px)'), 'context');
    // `rem` and the viewport units mean the same on every element of the page
    assert.equal(judgeToken('length', 'calc(2rem + 1vh)'), 'raw');
  });

  test('anything else is judged as a written-out value', () => {
    assert.equal(judgeToken('color', '#1c7ed6'), 'raw');
    assert.equal(judgeToken('color', 'color-mix(in srgb, currentcolor 50%, white)'), 'context');
    assert.equal(judgeToken('shadow', '0 1px 2px red'), 'raw');
    assert.equal(judgeToken('duration', '0.2s'), 'raw');
    // A math function is only read for a length
    assert.equal(judgeToken('duration', 'calc(1s * 2)'), 'ignore');
  });
});

describe('what one declaration is', () => {
  const tokens = index({
    color: { '#1c7ed6': ['--blue-6'] },
    length: { '16px': ['--space-4', '--size-4'], '8px': ['--space-2'] },
    duration: { '200ms': ['--fast'] },
  });

  test('a declaration with no property of the table is skipped', () => {
    const verdict = judgeDeclaration('100px', longhands(['width', '100px']), normalize, tokens);
    assert.deepEqual(verdict, { kind: 'skip' });
    assert.deepEqual(judgeDeclaration('', [], normalize, tokens), { kind: 'skip' });
  });

  test('a var() in a property that no token stands for is nothing at all', () => {
    for (const [name, value] of [
      ['width', 'var(--w)'],
      ['display', 'var(--d)'],
      ['z-index', 'calc(var(--z) + 1)'],
    ] as const) {
      assert.deepEqual(
        judgeDeclaration(value, longhands([name, value]), normalize, tokens),
        { kind: 'skip' },
        name,
      );
    }
  });

  test('a var() is a use of a token, whatever else the value holds', () => {
    for (const value of ['var(--space-4)', 'var(--x) 8px', '1px solid var(--c)']) {
      const verdict = judgeDeclaration(value, longhands(['padding-top', '']), normalize, tokens);
      assert.deepEqual(verdict, { kind: 'token' }, value);
    }
    // A shorthand with a var(): the browser gives longhands with no value, which is enough
    assert.deepEqual(
      judgeDeclaration(
        'var(--a) 0',
        longhands(['margin-top', ''], ['margin-left', '']),
        normalize,
        tokens,
      ),
      { kind: 'token' },
    );
    // `border: 1px solid var(--c)` sets a width and a color; the 1px is not counted as written out
    assert.deepEqual(
      judgeDeclaration(
        '1px solid var(--c)',
        longhands(['border-top-width', '1px'], ['border-top-color', '']),
        normalize,
        tokens,
      ),
      { kind: 'token' },
    );
  });

  test('a value that equals a token comes with the tokens that have it', () => {
    const verdict = judgeDeclaration('16px', longhands(['padding-top', '16px']), normalize, tokens);
    assert.deepEqual(verdict, {
      kind: 'raw',
      matches: [
        {
          type: 'length',
          property: 'padding-top',
          value: '16px',
          tokens: ['--space-4', '--size-4'],
        },
      ],
    });
  });

  test('two spellings of a value are one value', () => {
    const verdict = judgeDeclaration('1rem', longhands(['margin-top', '1rem']), normalize, tokens);
    assert.equal(verdict.kind, 'raw');
    assert.deepEqual(verdict.kind === 'raw' && verdict.matches.map((m) => m.value), ['16px']);
    const color = judgeDeclaration('#1C7ED6', longhands(['color', '#1C7ED6']), normalize, tokens);
    assert.deepEqual(color.kind === 'raw' && color.matches.map((m) => m.tokens), [['--blue-6']]);
  });

  test('the property of a match is the longhand that has the value, not the first one of the declaration', () => {
    // `border: 1px solid #ccc`: the width has no token, the color has
    const verdict = judgeDeclaration(
      '1px solid #ccc',
      longhands(['border-top-width', '1px'], ['border-top-color', '#CCC']),
      normalize,
      index({ color: { '#ccc': ['--gray-4'] } }),
    );
    assert.deepEqual(verdict, {
      kind: 'raw',
      matches: [
        { type: 'color', property: 'border-top-color', value: '#ccc', tokens: ['--gray-4'] },
      ],
    });
  });

  test('a shorthand that sets one value on four sides is one value, with the first side that has it', () => {
    const verdict = judgeDeclaration(
      '8px',
      longhands(
        ['padding-top', '8px'],
        ['padding-right', '8px'],
        ['padding-bottom', '8px'],
        ['padding-left', '8px'],
      ),
      normalize,
      tokens,
    );
    assert.deepEqual(verdict, {
      kind: 'raw',
      matches: [{ type: 'length', property: 'padding-top', value: '8px', tokens: ['--space-2'] }],
    });
  });

  test('a shorthand with two different values gives two', () => {
    const verdict = judgeDeclaration(
      '8px 16px',
      longhands(
        ['padding-top', '8px'],
        ['padding-right', '16px'],
        ['padding-bottom', '8px'],
        ['padding-left', '16px'],
      ),
      normalize,
      tokens,
    );
    assert.equal(verdict.kind === 'raw' && verdict.matches.length, 2);
  });

  test('a value that no token has is written out, with nothing to compare', () => {
    assert.deepEqual(
      judgeDeclaration('13px', longhands(['padding-top', '13px']), normalize, tokens),
      { kind: 'raw', matches: [] },
    );
  });

  test('0, auto, keywords, percentages and em are not written-out values at all', () => {
    for (const value of ['0', 'auto', '50%', '1.5em', 'calc(1px + 2px)']) {
      assert.deepEqual(
        judgeDeclaration(value, longhands(['margin-top', value]), normalize, tokens),
        { kind: 'skip' },
        value,
      );
    }
    // `margin: 0 auto 8px`: the 8px is counted, the others are not
    const verdict = judgeDeclaration(
      '0 auto 8px',
      longhands(
        ['margin-top', '0px'],
        ['margin-right', 'auto'],
        ['margin-bottom', '8px'],
        ['margin-left', 'auto'],
      ),
      normalize,
      tokens,
    );
    assert.equal(verdict.kind, 'raw');
  });

  test('a color that depends on the context is written out and never compared', () => {
    const verdict = judgeDeclaration(
      'color-mix(in srgb, currentcolor 50%, white)',
      longhands(['background-color', 'color-mix(in srgb, currentcolor 50%, white)']),
      normalize,
      tokens,
    );
    assert.deepEqual(verdict, { kind: 'raw', matches: [] });
  });

  test('a value that the property does not take is not counted', () => {
    const verdict = judgeDeclaration(
      '16px',
      longhands(['padding-top', '16px']),
      () => undefined,
      tokens,
    );
    assert.deepEqual(verdict, { kind: 'skip' });
  });

  test('a list of durations is read one by one', () => {
    const verdict = judgeDeclaration(
      '200ms, 0s, 13ms',
      longhands(['transition-duration', '200ms, 0s, 13ms']),
      normalize,
      tokens,
    );
    assert.deepEqual(verdict, {
      kind: 'raw',
      matches: [
        { type: 'duration', property: 'transition-duration', value: '200ms', tokens: ['--fast'] },
      ],
    });
  });

  test('a token list in the index is cut at the limit', () => {
    const many = index({ length: { '16px': ['--a', '--b', '--c', '--d', '--e', '--f'] } });
    const verdict = judgeDeclaration('16px', longhands(['padding-top', '16px']), normalize, many);
    assert.equal(verdict.kind === 'raw' && verdict.matches[0]?.tokens.length, MAX_TOKENS_PER_VALUE);
  });
});

describe('the tally of a scan', () => {
  const raw = (
    value: string,
    tokens: string[],
    property = 'padding-top',
    type: LintType = 'length',
  ): DeclarationVerdict => ({ kind: 'raw', matches: [{ type, property, value, tokens }] });
  const nothing: DeclarationVerdict = { kind: 'raw', matches: [] };

  test('declarations are counted per group, as tokens or as written out', () => {
    const tally = createTally<number>();
    tally.add('sheets', { kind: 'token' }, 1);
    tally.add('sheets', { kind: 'token' }, 1);
    tally.add('sheets', nothing, 1);
    tally.add('inline', nothing, 2);
    tally.add('edits', raw('16px', ['--a']), 3);
    tally.add('sheets', { kind: 'skip' }, 4);
    assert.deepEqual(tally.coverage, {
      sheets: { tokens: 2, raw: 1 },
      inline: { tokens: 0, raw: 1 },
      edits: { tokens: 0, raw: 1 },
    });
  });

  test('a value is one finding however many declarations have it, with a count, the edits among them and a few examples', () => {
    const tally = createTally<number>();
    for (let i = 1; i <= 6; i++)
      tally.add('sheets', raw('16px', ['--a'], i % 2 ? 'padding-top' : 'margin-top'), i);
    tally.add('edits', raw('16px', ['--a', '--b']), 7);
    tally.add('inline', raw('8px', ['--c']), 1);
    const { findings, findingCount, dropped } = tally.finish((n) => target(n));
    assert.equal(findingCount, 2);
    assert.equal(dropped, false);
    assert.equal(findings[0]?.value, '16px');
    assert.equal(findings[0]?.count, 7);
    assert.equal(findings[0]?.edits, 1);
    assert.deepEqual(findings[0]?.tokens, ['--a', '--b']);
    assert.deepEqual(findings[0]?.properties, ['padding-top', 'margin-top']);
    assert.equal(findings[0]?.examples.length, MAX_EXAMPLES);
    assert.equal(findings[1]?.value, '8px');
  });

  test('the same element is one example however many declarations it has', () => {
    const tally = createTally<number>();
    tally.add('sheets', raw('16px', ['--a']), 1);
    tally.add('sheets', raw('16px', ['--a']), 1);
    const { findings } = tally.finish((n) => target(n));
    assert.equal(findings[0]?.count, 2);
    assert.equal(findings[0]?.examples.length, 1);
  });

  test('the same value of two kinds is two findings', () => {
    const tally = createTally<number>();
    tally.add('sheets', raw('0.2s', ['--t'], 'transition-duration', 'duration'), 1);
    tally.add('sheets', raw('0.2s', ['--u'], 'animation-duration', 'duration'), 1);
    tally.add('sheets', raw('red', ['--r'], 'color', 'color'), 1);
    tally.add('sheets', raw('red', ['--r'], 'fill', 'color'), 1);
    // The same text as a color and as a font is two values; the two above are one each
    tally.add('sheets', raw('same', ['--s'], 'color', 'color'), 1);
    tally.add('sheets', raw('same', ['--f'], 'font-family', 'font'), 1);
    assert.equal(tally.finish(() => undefined).findingCount, 4);
  });

  test('most used first, ties by value, and the list is cut with the real count kept', () => {
    const tally = createTally<number>();
    for (let i = 0; i < MAX_FINDINGS + 10; i++) tally.add('sheets', raw(`${i + 1}px`, ['--a']), i);
    tally.add('sheets', raw('999px', ['--a']), 1);
    tally.add('sheets', raw('999px', ['--a']), 2);
    const { findings, findingCount } = tally.finish((n) => target(n));
    assert.equal(findings.length, MAX_FINDINGS);
    assert.equal(findingCount, MAX_FINDINGS + 11);
    assert.equal(findings[0]?.value, '999px');
    // The rest have one declaration each: they come in the order of their text
    assert.equal(findings[1]?.value, '10px');
    assert.equal(findings[2]?.value, '11px');
  });

  test('properties and tokens are kept to a few', () => {
    const tally = createTally<number>();
    for (let i = 0; i < 10; i++) {
      tally.add(
        'sheets',
        raw(
          '16px',
          [`--t${i}`],
          ['padding-top', 'padding-left', 'margin-top', 'margin-left', 'row-gap', 'column-gap'][
            i % 6
          ],
        ),
        i,
      );
    }
    const [finding] = tally.finish((n) => target(n)).findings;
    assert.equal(finding?.properties.length, MAX_PROPERTIES);
    assert.equal(finding?.tokens.length, MAX_TOKENS_PER_VALUE);
  });

  test('an element that is no longer on the page is not an example, and many values are not tracked without end', () => {
    const tally = createTally<number>();
    tally.add('sheets', raw('16px', ['--a']), 1);
    assert.deepEqual(tally.finish(() => undefined).findings[0]?.examples, []);

    const big = createTally<number>();
    for (let i = 0; i < 1000; i++) big.add('sheets', raw(`${i + 1}px`, ['--a']), i);
    const done = big.finish((n) => target(n));
    assert.equal(done.dropped, true);
    assert.ok(done.findingCount <= 400);
  });
});

describe('the share of declarations that use a token', () => {
  test('whole percent, rounded down so that a screen with one value left is never "100%"', () => {
    assert.equal(coveragePercent({ tokens: 0, raw: 0 }), undefined);
    assert.equal(coveragePercent({ tokens: 0, raw: 5 }), 0);
    assert.equal(coveragePercent({ tokens: 5, raw: 0 }), 100);
    assert.equal(coveragePercent({ tokens: 1, raw: 2 }), 33);
    assert.equal(coveragePercent({ tokens: 2, raw: 1 }), 66);
    assert.equal(coveragePercent({ tokens: 999, raw: 1 }), 99);
  });

  test('a share that is a whole percent is not rounded down to the one before it', () => {
    // 29 / 100 * 100 is 28.999999999999996 in floating point
    assert.equal(coveragePercent({ tokens: 29, raw: 71 }), 29);
    assert.equal(coveragePercent({ tokens: 57, raw: 43 }), 57);
    assert.equal(coveragePercent({ tokens: 58, raw: 42 }), 58);
    assert.equal(coveragePercent({ tokens: 87, raw: 63 }), 58);
    for (let total = 1; total <= 300; total++) {
      for (let tokens = 0; tokens <= total; tokens++) {
        assert.equal(
          coveragePercent({ tokens, raw: total - tokens }),
          Math.floor((tokens * 100) / total),
        );
      }
    }
  });
});

describe('a swatch is shown only for a color that cannot fetch anything', () => {
  test('colors', () => {
    for (const value of [
      '#fff',
      '#1c7ed6',
      '#1c7ed6cc',
      'red',
      'rgb(28, 126, 214)',
      'rgba(0, 0, 0, 0.1)',
      'oklch(60% 0.2 250 / 50%)',
      'hsl(210deg 80% 50%)',
    ]) {
      assert.ok(isSwatchColor(value), value);
    }
  });

  test('anything that holds a url, a quote or a script is not', () => {
    for (const value of [
      'url(http://a.example/x.png)',
      'red; background: url(x)',
      'rgb(0, 0, 0) !important',
      'a'.repeat(101),
      '',
      '"red"',
      'var(--x)',
      'expression(alert(1))x',
      'rgb(url(x))',
      'url(x)',
      'image(red)',
      'rgb(var(--x))',
      'rgb(0 0 0 / var(--a))',
    ]) {
      assert.ok(!isSwatchColor(value), value);
    }
  });
});

describe('reading what the preview says', () => {
  const coverage = { tokens: 3, raw: 2 };
  const good = {
    storyId: 'a--b',
    sheets: coverage,
    inline: { tokens: 0, raw: 0 },
    edits: { tokens: 0, raw: 1 },
    findings: [
      {
        type: 'length',
        value: '16px',
        tokens: ['--space-4'],
        properties: ['padding-top', 'margin-top'],
        count: 2,
        edits: 1,
        examples: [target(1)],
      },
    ],
    findingCount: 1,
    rules: 4,
    notEvaluated: 1,
    unreadable: 2,
    tokens: 10,
    tokensSkipped: 2,
    truncated: false,
  };

  test('a good report comes through whole', () => {
    assert.deepEqual(parseTokenLintReport(good), good);
  });

  test('a report that is not the right shape is nothing', () => {
    for (const input of [
      null,
      undefined,
      3,
      'x',
      [],
      {},
      { ...good, storyId: '' },
      { ...good, sheets: null },
      { ...good, sheets: { tokens: -1, raw: 0 } },
      { ...good, inline: { tokens: 1.5, raw: 0 } },
      { ...good, rules: '4' },
      { ...good, tokens: 1e9 },
      { ...good, unreadable: -1 },
      { ...good, unreadable: '1' },
      { ...good, unreadable: undefined },
    ]) {
      assert.equal(parseTokenLintReport(input), undefined, JSON.stringify(input));
    }
  });

  test('a finding that is not the right shape is dropped, the others stay', () => {
    const bad = [
      { ...good.findings[0], type: 'width' },
      { ...good.findings[0], value: '' },
      { ...good.findings[0], tokens: [] },
      { ...good.findings[0], tokens: ['not a token', 'x'] },
      { ...good.findings[0], count: -1 },
      { ...good.findings[0], count: 1, edits: 2 },
      null,
      7,
    ];
    const parsed = parseTokenLintReport({
      ...good,
      findings: [...bad, good.findings[0]],
      findingCount: 9,
    });
    assert.equal(parsed?.findings.length, 1);
    assert.equal(parsed?.findingCount, 9);
  });

  test('inside a finding, only what is in the fixed lists and the right shape is kept', () => {
    const parsed = parseTokenLintReport({
      ...good,
      findings: [
        {
          ...good.findings[0],
          tokens: ['--ok', 'bad', '--ok2', '--ok3', '--ok4', '--ok5'],
          properties: [
            'padding-top',
            'width',
            '<script>',
            'margin-top',
            'row-gap',
            'column-gap',
            'font-size',
          ],
          examples: [target(1), { selector: 3 }, null, target(2), target(3), target(4)],
          value: `16px${'x'.repeat(300)}`,
        },
      ],
    });
    const finding = parsed?.findings[0];
    assert.deepEqual(finding?.tokens, ['--ok', '--ok2', '--ok3']);
    assert.ok((finding?.properties.length ?? 9) <= MAX_PROPERTIES);
    assert.ok(finding?.properties.every((name) => lintTypeOf(name) !== undefined));
    // Only the first three are read: of those the first is right, the next two are not
    assert.deepEqual(finding?.examples, [target(1)]);
    assert.ok((finding?.value.length ?? 999) <= 120);
  });

  test('the number of findings is never less than the list, and a list is read up to a limit', () => {
    const many = Array.from({ length: MAX_FINDINGS + 20 }, () => good.findings[0]);
    const parsed = parseTokenLintReport({ ...good, findings: many, findingCount: 1 });
    assert.equal(parsed?.findings.length, MAX_FINDINGS);
    assert.equal(parsed?.findingCount, MAX_FINDINGS);
  });

  test('only a true `truncated` is true', () => {
    assert.equal(parseTokenLintReport({ ...good, truncated: true })?.truncated, true);
    assert.equal(parseTokenLintReport({ ...good, truncated: 'yes' })?.truncated, false);
    assert.equal(parseTokenLintReport({ ...good, truncated: undefined })?.truncated, false);
  });
});
