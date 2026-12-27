import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  closeOver,
  conditionTokens,
  coveragePercent,
  type CssCoverageReport,
  groupNames,
  hasUnreadableText,
  isComplete,
  MAX_CLASS_NAMES,
  MAX_TOKEN_NAMES,
  parseCssCoverageReport,
  readBlock,
  referencedTokens,
  tokenGroup,
} from '../src/shared/csscoverage.ts';
import { mentionsState } from '../src/shared/rules.ts';

describe('the tokens that CSS reads', () => {
  test('var() with a name, a fallback, spaces, any case and a nested fallback', () => {
    assert.deepEqual(referencedTokens('color: var(--a)'), ['--a']);
    assert.deepEqual(referencedTokens('color: var( --a , red)'), ['--a']);
    assert.deepEqual(referencedTokens('color: VAR(--A)'), ['--A']);
    assert.deepEqual(referencedTokens('x: var(--a, var(--b, var(--c)))'), ['--a', '--b', '--c']);
    assert.deepEqual(referencedTokens('x: calc(var(--a) + var(--a))'), ['--a', '--a']);
    assert.deepEqual(referencedTokens('x: var(\n  --a\n)'), ['--a']);
  });

  test('a comment between the parenthesis and the name does not hide the name', () => {
    assert.deepEqual(referencedTokens('x: var(/* c */ --a)'), ['--a']);
    assert.deepEqual(referencedTokens('x: var(/**/--a)'), ['--a']);
    assert.deepEqual(referencedTokens('x: var(/* a */ /* b */ --a)'), ['--a']);
  });

  test('a name that is not a var() reading, or is not a token name, is not found', () => {
    assert.deepEqual(referencedTokens('x: var(a)'), []);
    assert.deepEqual(referencedTokens('x: var(--)'), []);
    assert.deepEqual(referencedTokens('--a: 1px'), []);
    assert.deepEqual(referencedTokens('x: env(--a)'), []);
    // What is read does not depend on a catalog: a long name is read, up to a limit
    assert.deepEqual(referencedTokens(`x: var(--${'a'.repeat(81)})`), [`--${'a'.repeat(81)}`]);
    assert.deepEqual(referencedTokens(`x: var(--${'a'.repeat(200)})`), [`--${'a'.repeat(200)}`]);
    assert.deepEqual(referencedTokens(`x: var(--${'a'.repeat(201)})`), []);
  });

  test('a name with escapes or outside ASCII is read as the browser has it', () => {
    assert.deepEqual(referencedTokens('x: var(--sp\\.5)'), ['--sp.5']);
    assert.deepEqual(referencedTokens('x: var(--space\\/2, 1px)'), ['--space/2']);
    // A hex escape, with the one space that ends it left out of the name
    assert.deepEqual(referencedTokens('x: var(--\\61 b)'), ['--ab']);
    assert.deepEqual(referencedTokens('x: var(--\\000061b)'), ['--ab']);
    assert.deepEqual(referencedTokens('x: var(--a\\62c)'), [`--a${String.fromCodePoint(0x62c)}`]);
    assert.deepEqual(referencedTokens('x: var(--\u00e9t\u00e9)'), ['--\u00e9t\u00e9']);
    assert.deepEqual(referencedTokens('x: var(--\\0)'), ['--\ufffd']);
    // An escape at the very end ends the name
    assert.deepEqual(referencedTokens('x: var(--a\\'), ['--a']);
    // A code that is no character (zero, past the last one, a surrogate) is the replacement character
    const replacement = String.fromCodePoint(0xfffd);
    assert.deepEqual(referencedTokens('x: var(--a\\110000 b)'), [`--a${replacement}b`]);
    assert.deepEqual(referencedTokens('x: var(--a\\d800 b)'), [`--a${replacement}b`]);
    assert.deepEqual(referencedTokens('x: var(--a\\0 b)'), [`--a${replacement}b`]);
  });

  test('style() of an if() reads a token like var() does', () => {
    assert.deepEqual(referencedTokens('width: if(style(--wide: true): 100%; else: 50%)'), [
      '--wide',
    ]);
    assert.deepEqual(referencedTokens('x: STYLE( --a )'), ['--a']);
  });

  test('a reading in a string is counted: more is used, never less', () => {
    assert.deepEqual(referencedTokens('content: "var(--a)"'), ['--a']);
  });

  test('a comment that is never closed ends the search for names in that place, and is not slow', () => {
    assert.deepEqual(referencedTokens('x: var(/* --a'), []);
    const hostile = 'var(/*'.repeat(30_000);
    const started = performance.now();
    assert.deepEqual(referencedTokens(hostile), []);
    assert.ok(performance.now() - started < 200, `${performance.now() - started} ms`);
    // Many comments that are closed
    const many = 'var(/**/--a) '.repeat(30_000);
    const again = performance.now();
    assert.equal(referencedTokens(many).length, 30_000);
    assert.ok(performance.now() - again < 300, `${performance.now() - again} ms`);
    // Many that open a comment, and one close at the very end: each must not look for it again
    const late = performance.now();
    assert.deepEqual(referencedTokens(`${hostile}*/`), []);
    assert.ok(performance.now() - late < 200, `${performance.now() - late} ms`);
    // A name after a comment that does close is still read when an earlier one never does
    assert.deepEqual(referencedTokens('x: var(/* a */ --a) y: var(/* b'), ['--a']);
  });

  test('the names of a container query', () => {
    assert.deepEqual(conditionTokens('style(--theme: dark)'), ['--theme']);
    assert.deepEqual(conditionTokens('card (min-width: 20em) and style(--a: 1) and style(--b)'), [
      '--a',
      '--b',
    ]);
    assert.deepEqual(conditionTokens('(min-width: 20em)'), []);
    assert.deepEqual(conditionTokens('style(--sp\\.5: 1) and style(--b: var(--c))'), [
      '--sp.5',
      '--b',
      '--c',
    ]);
  });

  test('text that cannot be read for what it reads is known', () => {
    // A shorthand with var() once one of its longhands is set: the browser keeps only the longhands, with no value
    assert.equal(
      hasUnreadableText('margin-right: ; margin-bottom: ; margin-left: ; margin-top: 0px;'),
      true,
    );
    assert.equal(hasUnreadableText('color: red; margin-right: ;'), true);
    assert.equal(hasUnreadableText('margin-right:;'), true);
    // A function name with an escape is kept as written
    assert.equal(hasUnreadableText('color: v\\61r(--a);'), true);
    assert.equal(hasUnreadableText('color: \\76 ar(--a);'), true);
    // An escape takes six digits at most: the seventh is a letter of the name, and a space then is no function's end
    assert.equal(hasUnreadableText('color: \\000076a (--a);'), false);
    assert.equal(hasUnreadableText('color: \\000076a(--a);'), true);
    // A name too long to be read
    assert.equal(hasUnreadableText(`color: var(--${'a'.repeat(200)});`), true);
    assert.equal(hasUnreadableText(`color: var(--${'a'.repeat(199)});`), false);
    assert.equal(hasUnreadableText('color: v\\61 r(--a);'), true);
    // An escape in a string or a comment is no function name: icon fonts write them all the time
    assert.equal(hasUnreadableText('content: "\\f101"; font-family: "a\\"(b"'), false);
    assert.equal(hasUnreadableText("content: '\\201C(';"), false);
    assert.equal(hasUnreadableText('/* v\\61r( */ color: var(--a);'), false);
    // A text that never ends, and a long one, is a moment's work
    const started = performance.now();
    assert.equal(hasUnreadableText('\\'.repeat(100_000)), false);
    assert.equal(hasUnreadableText('"\\'.repeat(50_000)), false);
    assert.equal(hasUnreadableText(';'.repeat(100_000)), false);
    assert.ok(performance.now() - started < 300, `${performance.now() - started} ms`);
    // Not these
    assert.equal(hasUnreadableText('--x: ; color: var(--a);'), false);
    assert.equal(hasUnreadableText('margin: var(--m); color: red;'), false);
    assert.equal(hasUnreadableText('content: "a:b";'), false);
    assert.equal(hasUnreadableText(''), false);
  });
});

describe('what one block of declarations reads', () => {
  test('a property that styles something reads directly, a custom property is an alias', () => {
    const block = readBlock('color: var(--a); --b: var(--c); --d: 4px', [
      ['--b', 'var(--c)'],
      ['--d', '4px'],
    ]);
    assert.deepEqual(block.direct, ['--a']);
    assert.deepEqual(block.edges, [['--b', ['--c']]]);
  });

  test('a shorthand that the longhands have no value for is read from the text of the block', () => {
    const block = readBlock('margin: var(--m) 3px; border: 1px solid var(--bc); --x: var(--y)', [
      ['--x', 'var(--y)'],
    ]);
    assert.deepEqual(block.direct.sort(), ['--bc', '--m']);
    assert.deepEqual(block.edges, [['--x', ['--y']]]);
  });

  test('a token read by an alias and by a property is read directly too', () => {
    const block = readBlock('color: var(--a); --b: var(--a)', [['--b', 'var(--a)']]);
    assert.deepEqual(block.direct, ['--a']);
    assert.deepEqual(block.edges, [['--b', ['--a']]]);
  });

  test('a fallback and a nested fallback are readings of the alias', () => {
    const block = readBlock('--a: var(--b, var(--c))', [['--a', 'var(--b, var(--c))']]);
    assert.deepEqual(block.direct, []);
    assert.deepEqual(block.edges, [['--a', ['--b', '--c']]]);
  });

  test('when the values say more than the text, everything in the text is read directly', () => {
    // A reading in a value that the text of the block does not have: the two do not add up
    const block = readBlock('--a: var(--b)', [['--a', 'var(--b) var(--b)']]);
    assert.deepEqual(block.direct, ['--b']);
    assert.deepEqual(block.edges, [['--a', ['--b']]]);
  });

  test('a block with nothing to read', () => {
    assert.deepEqual(readBlock('color: red', []), { direct: [], edges: [] });
    assert.deepEqual(readBlock('', []), { direct: [], edges: [] });
  });
});

describe('the tokens that are read through other tokens', () => {
  const edges = (pairs: Array<[string, string[]]>) =>
    new Map(pairs.map(([from, to]) => [from, new Set(to)]));

  test('a token read by a property reads what its value reads, level after level', () => {
    const used = closeOver(
      ['--a'],
      edges([
        ['--a', ['--b']],
        ['--b', ['--c']],
        ['--x', ['--y']],
      ]),
    );
    assert.deepEqual([...used].sort(), ['--a', '--b', '--c']);
  });

  test('a loop ends, and a token that nothing reads is not read', () => {
    const used = closeOver(
      ['--a'],
      edges([
        ['--a', ['--b']],
        ['--b', ['--a']],
      ]),
    );
    assert.deepEqual([...used].sort(), ['--a', '--b']);
    assert.deepEqual([...closeOver([], edges([['--a', ['--b']]]))], []);
  });

  test('a long chain and a wide fan are done in a moment', () => {
    const chain: Array<[string, string[]]> = [];
    for (let i = 0; i < 50_000; i++) chain.push([`--t${i}`, [`--t${i + 1}`]]);
    const started = performance.now();
    assert.equal(closeOver(['--t0'], edges(chain)).size, 50_001);
    assert.ok(performance.now() - started < 500, `${performance.now() - started} ms`);
  });
});

describe('families and percentages', () => {
  test('the family of a token is the word after the dashes', () => {
    assert.equal(tokenGroup('--space-3'), 'space');
    assert.equal(tokenGroup('--color-primary-hover'), 'color');
    assert.equal(tokenGroup('--primary'), 'primary');
    assert.equal(tokenGroup('---x'), '(other)');
  });

  test('names go in their family, the largest first, then by name; names in a family by name', () => {
    const groups = groupNames(
      { used: ['--b-9', '--a-1', '--b-2'], unused: ['--b-3', '--c-1', '--b-1'] },
      tokenGroup,
    );
    assert.deepEqual(
      groups.map((g) => [g.name, g.used, g.unused]),
      [
        ['b', ['--b-2', '--b-9'], ['--b-1', '--b-3']],
        ['a', ['--a-1'], []],
        ['c', [], ['--c-1']],
      ],
    );
  });

  test('a percentage is rounded down and is exact where the division is', () => {
    assert.equal(coveragePercent(0, 0), 0);
    assert.equal(coveragePercent(29, 100), 29);
    assert.equal(coveragePercent(57, 100), 57);
    assert.equal(coveragePercent(58, 100), 58);
    assert.equal(coveragePercent(1, 3), 33);
    assert.equal(coveragePercent(2, 3), 66);
    assert.equal(coveragePercent(3, 3), 100);
    assert.equal(coveragePercent(29, 3369), 0);
  });

  test('a selector that names a state anywhere is one that may apply when the state is there', () => {
    assert.equal(mentionsState('.a:hover'), true);
    assert.equal(mentionsState(':is(.a:focus-visible)'), true);
    assert.equal(mentionsState('.a:not(:HOVER)'), true);
    assert.equal(mentionsState('.a::before'), false);
    assert.equal(mentionsState('.a:first-child'), false);
    assert.equal(mentionsState('.a[data-state="open"]'), false);
    assert.equal(mentionsState('.a:focus'), true);
    assert.equal(mentionsState('.a:focused'), false);
  });
});

describe('a report that came over the channel', () => {
  const good = (): Record<string, unknown> => ({
    storyId: 'a--b',
    classes: { used: ['btn'], unused: ['card', 'md:flex'] },
    tokens: { used: ['--a'], unused: ['--b'] },
    elements: 12,
    rules: 3,
    assumed: 1,
    unreadable: 0,
    shadowRoots: 0,
    lost: 0,
    skipped: 2,
    classesTruncated: false,
    tokensTruncated: false,
    truncated: false,
  });

  test('a good report is read as it is', () => {
    const report = parseCssCoverageReport(good());
    assert.deepEqual(report, good());
  });

  test('anything that is not a report is nothing', () => {
    for (const bad of [null, undefined, 'x', 1, [], {}]) {
      assert.equal(parseCssCoverageReport(bad), undefined, JSON.stringify(bad));
    }
  });

  test('a missing or wrong field is nothing: a number that is not a count, a missing kind', () => {
    for (const key of [
      'storyId',
      'classes',
      'tokens',
      'elements',
      'rules',
      'assumed',
      'unreadable',
      'shadowRoots',
      'lost',
      'skipped',
    ]) {
      const input = good();
      delete input[key];
      assert.equal(parseCssCoverageReport(input), undefined, key);
    }
    for (const key of [
      'elements',
      'rules',
      'assumed',
      'unreadable',
      'shadowRoots',
      'lost',
      'skipped',
    ]) {
      for (const bad of [-1, 1.5, '3', NaN, Infinity, null, 1e12]) {
        assert.equal(parseCssCoverageReport({ ...good(), [key]: bad }), undefined, `${key} ${bad}`);
      }
    }
    assert.equal(parseCssCoverageReport({ ...good(), classes: [] }), undefined);
    assert.equal(parseCssCoverageReport({ ...good(), tokens: 'x' }), undefined);
  });

  test('only true switches a flag on', () => {
    for (const key of ['classesTruncated', 'tokensTruncated', 'truncated']) {
      for (const bad of [1, 'true', {}, null]) {
        const report = parseCssCoverageReport({ ...good(), [key]: bad });
        assert.equal(report?.[key as 'truncated'], false, `${key} ${String(bad)}`);
      }
      assert.equal(parseCssCoverageReport({ ...good(), [key]: true })?.[key as 'truncated'], true);
    }
  });

  test('names that are not names, duplicates and names that are in both lists are dropped', () => {
    const report = parseCssCoverageReport({
      ...good(),
      classes: {
        used: ['btn', 'btn', 'bad name', 'x"y', 3, null, '<b>'],
        unused: ['btn', 'card', 'a'.repeat(81)],
      },
      tokens: {
        // An array of one name is the text of that name when it is tested, and is no name
        used: ['--a', 'a', '--', '--a b', '--a', ['--arr']],
        unused: ['--a', '--b', '--c)', `--${'x'.repeat(81)}`],
      },
    });
    assert.deepEqual(report?.classes, { used: ['btn'], unused: ['card'] });
    assert.deepEqual(report?.tokens, { used: ['--a'], unused: ['--b'] });
  });

  test('a list longer than the limit is cut to it', () => {
    const names = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, i) => `${prefix}${i}`);
    const report = parseCssCoverageReport({
      ...good(),
      classes: { used: names(MAX_CLASS_NAMES + 50, 'c'), unused: names(MAX_CLASS_NAMES + 50, 'u') },
      tokens: {
        used: names(MAX_TOKEN_NAMES + 50, '--t'),
        unused: names(MAX_TOKEN_NAMES + 50, '--u'),
      },
    });
    assert.equal(report?.classes.used.length, MAX_CLASS_NAMES);
    assert.equal(report?.classes.unused.length, MAX_CLASS_NAMES);
    assert.equal(report?.tokens.used.length, MAX_TOKEN_NAMES);
    assert.equal(report?.tokens.unused.length, MAX_TOKEN_NAMES);
  });

  test('a report is complete only when nothing was left unread', () => {
    const report = parseCssCoverageReport(good()) as CssCoverageReport;
    assert.equal(isComplete(report), true);
    for (const change of [
      { unreadable: 1 },
      { shadowRoots: 1 },
      { lost: 1 },
      { classesTruncated: true },
      { tokensTruncated: true },
      { truncated: true },
    ]) {
      assert.equal(isComplete({ ...report, ...change }), false, JSON.stringify(change));
    }
    // What was counted as in use or cannot be listed does not make a list less true
    assert.equal(isComplete({ ...report, assumed: 9, skipped: 9 }), true);
  });
});
