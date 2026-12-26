import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  FINDING_KINDS,
  type Finding,
  findingLens,
  findingSeverity,
  findingText,
  headingFindings,
  headingLevel,
  landmarkFindings,
  landmarkRole,
  MAX_FINDINGS,
  MAX_NAME,
  MAX_ROWS,
  nameFindings,
  orderStops,
  parseA11yReport,
  parseInteger,
  pickRadioStops,
  roleToken,
  tabFindings,
  tidyName,
} from '../src/shared/a11y.ts';

const target = (n = 1) => ({ selector: `> div:nth-of-type(${n})`, tag: 'div', label: `div ${n}` });

const context = (tag: string, extra: Partial<Parameters<typeof landmarkRole>[0]> = {}) => ({
  tag,
  role: null,
  inSectioning: false,
  named: false,
  ...extra,
});

describe('roleToken', () => {
  test('the first word that is a role', () => {
    assert.equal(roleToken('banner'), 'banner');
    assert.equal(roleToken('  Banner  '), 'banner');
    assert.equal(roleToken('banner navigation'), 'banner');
    assert.equal(roleToken('foo main'), 'main');
    assert.equal(roleToken('doc-toc'), 'doc-toc');
  });

  test('nothing when no word is one', () => {
    assert.equal(roleToken(null), undefined);
    assert.equal(roleToken(undefined), undefined);
    assert.equal(roleToken(''), undefined);
    assert.equal(roleToken('foo bar'), undefined);
    // An abstract role is not one an author can write
    assert.equal(roleToken('landmark widget'), undefined);
  });

  test('a long attribute is read to its first words only', () => {
    assert.equal(roleToken(`${'x '.repeat(100)}main`), undefined);
  });
});

describe('landmarkRole: what Chromium was seen to do', () => {
  test('nav, main and aside are landmarks with no name, wherever they are', () => {
    assert.equal(landmarkRole(context('nav')), 'navigation');
    assert.equal(landmarkRole(context('main')), 'main');
    assert.equal(landmarkRole(context('aside')), 'complementary');
    assert.equal(landmarkRole(context('aside', { inSectioning: true })), 'complementary');
    assert.equal(landmarkRole(context('search')), 'search');
  });

  test('a header or footer is a banner or a contentinfo only outside a sectioning element', () => {
    assert.equal(landmarkRole(context('header')), 'banner');
    assert.equal(landmarkRole(context('footer')), 'contentinfo');
    assert.equal(landmarkRole(context('header', { inSectioning: true })), undefined);
    assert.equal(landmarkRole(context('footer', { inSectioning: true })), undefined);
  });

  test('a section and a form are landmarks only when they have a name', () => {
    assert.equal(landmarkRole(context('section')), undefined);
    assert.equal(landmarkRole(context('section', { named: true })), 'region');
    assert.equal(landmarkRole(context('form')), undefined);
    assert.equal(landmarkRole(context('form', { named: true })), 'form');
  });

  test('a role that is written wins, and the first one that is a role', () => {
    assert.equal(landmarkRole(context('div', { role: 'search', named: true })), 'search');
    assert.equal(landmarkRole(context('div', { role: 'banner navigation' })), 'banner');
    assert.equal(landmarkRole(context('div', { role: 'foo main' })), 'main');
    assert.equal(landmarkRole(context('div', { role: 'BANNER' })), 'banner');
    assert.equal(landmarkRole(context('div', { role: 'region' })), undefined);
    assert.equal(landmarkRole(context('div', { role: 'region', named: true })), 'region');
    assert.equal(landmarkRole(context('div', { role: 'form', named: true })), 'form');
  });

  test('a role that is not a landmark takes the element out of them', () => {
    assert.equal(landmarkRole(context('nav', { role: 'button' })), undefined);
    assert.equal(landmarkRole(context('main', { role: 'presentation' })), undefined);
    // A word that is no role is passed over: the element is what its tag says
    assert.equal(landmarkRole(context('nav', { role: 'foo' })), 'navigation');
  });

  test('a div and a span are not landmarks', () => {
    assert.equal(landmarkRole(context('div')), undefined);
    assert.equal(landmarkRole(context('span', { named: true })), undefined);
  });
});

describe('headingLevel', () => {
  test('h1 to h6 have their number', () => {
    for (let n = 1; n <= 6; n++) assert.equal(headingLevel(`h${n}`, null, null), n);
  });

  test('role=heading has its aria-level, and 2 without one', () => {
    assert.equal(headingLevel('div', 'heading', null), 2);
    assert.equal(headingLevel('div', 'heading', '4'), 4);
    assert.equal(headingLevel('div', 'heading', ' 3'), 3);
    assert.equal(headingLevel('div', 'heading', '9'), 9);
  });

  test('an aria-level that is not a level is not read', () => {
    assert.equal(headingLevel('div', 'heading', '0'), 2);
    assert.equal(headingLevel('div', 'heading', '10'), 2);
    assert.equal(headingLevel('div', 'heading', 'x'), 2);
    assert.equal(headingLevel('div', 'heading', ''), 2);
    assert.equal(headingLevel('h3', null, '0'), 3);
  });

  test('an aria-level overrides the number of an h element', () => {
    assert.equal(headingLevel('h2', null, '4'), 4);
    assert.equal(headingLevel('h2', 'heading', '5'), 5);
  });

  test('another role, or no heading, is not one', () => {
    assert.equal(headingLevel('h2', 'tab', null), undefined);
    assert.equal(headingLevel('h2', 'presentation', null), undefined);
    assert.equal(headingLevel('div', null, '3'), undefined);
    assert.equal(headingLevel('p', null, null), undefined);
    assert.equal(headingLevel('h7', null, null), undefined);
  });
});

describe('parseInteger (the HTML rules, for tabindex)', () => {
  test('a number, with white space and a sign before it and anything after it', () => {
    assert.equal(parseInteger('3'), 3);
    assert.equal(parseInteger(' \t\n\f\r 3'), 3);
    assert.equal(parseInteger('+2'), 2);
    assert.equal(parseInteger('-1'), -1);
    assert.equal(parseInteger('2abc'), 2);
    assert.equal(parseInteger('007'), 7);
    assert.equal(parseInteger('0'), 0);
    assert.equal(Object.is(parseInteger('-0'), -0), false);
  });

  test('no number is no value', () => {
    assert.equal(parseInteger(null), undefined);
    assert.equal(parseInteger(''), undefined);
    assert.equal(parseInteger('abc'), undefined);
    assert.equal(parseInteger('-'), undefined);
    assert.equal(parseInteger('.5'), undefined);
    assert.equal(parseInteger('x1'), undefined);
  });

  test('a number that does not fit in 32 bits is no value, as the browser takes it', () => {
    assert.equal(parseInteger('2147483647'), 2147483647);
    assert.equal(parseInteger('-2147483648'), -2147483648);
    assert.equal(parseInteger('2147483648'), undefined);
    assert.equal(parseInteger('-2147483649'), undefined);
    assert.equal(parseInteger('99999999999999'), undefined);
    assert.equal(parseInteger('9'.repeat(400)), undefined);
  });

  test('digits then a letter stop at the letter', () => {
    assert.equal(parseInteger('1e2'), 1);
    assert.equal(parseInteger(' +3'), 3);
  });
});

describe('orderStops', () => {
  test('a positive tabindex goes first, by its number, then the rest as they come', () => {
    const stops = [
      { id: 'a' },
      { id: 'b', tabindex: 0 },
      { id: 'c', tabindex: 2 },
      { id: 'd', tabindex: 1 },
      { id: 'e' },
      { id: 'f', tabindex: 1 },
    ];
    assert.deepEqual(
      orderStops(stops).map((stop) => stop.id),
      ['d', 'f', 'c', 'a', 'b', 'e'],
    );
  });

  test('no positive tabindex leaves the order alone', () => {
    const stops = [{ id: 'a' }, { id: 'b', tabindex: 0 }, { id: 'c' }];
    assert.deepEqual(orderStops(stops), stops);
  });

  test('it is a permutation, stable inside a group, for any input', () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let round = 0; round < 200; round++) {
      const stops = Array.from({ length: 1 + (next() % 30) }, (_, id) => {
        const roll = next() % 5;
        return { id, ...(roll === 0 ? {} : { tabindex: roll === 1 ? 0 : (next() % 4) + 1 }) };
      });
      const ordered = orderStops(stops);
      assert.deepEqual(
        ordered.map((stop) => stop.id).sort((a, b) => a - b),
        stops.map((stop) => stop.id),
      );
      const keyOf = (stop: { tabindex?: number }) =>
        (stop.tabindex ?? 0) > 0 ? stop.tabindex! : 0;
      for (let i = 1; i < ordered.length; i++) {
        const a = ordered[i - 1]!;
        const b = ordered[i]!;
        // A positive tabindex is never behind one that is not, and a smaller one is ahead
        if (keyOf(a) > 0 && keyOf(b) > 0) assert.ok(keyOf(a) <= keyOf(b));
        if (keyOf(a) === 0) assert.equal(keyOf(b), 0);
        // Equal keys keep the order they came in
        if (keyOf(a) === keyOf(b)) assert.ok(a.id < b.id);
      }
    }
  });
});

describe('pickRadioStops', () => {
  test('a group is one stop: the checked one', () => {
    assert.deepEqual(
      pickRadioStops([
        { group: 'g', checked: false },
        { group: 'g', checked: true },
        { group: 'g', checked: false },
      ]),
      [false, true, false],
    );
  });

  test('with none checked the first is the stop', () => {
    assert.deepEqual(
      pickRadioStops([
        { group: 'h', checked: false },
        { group: 'h', checked: false },
      ]),
      [true, false],
    );
  });

  test('groups do not mix', () => {
    assert.deepEqual(
      pickRadioStops([
        { group: 'a', checked: false },
        { group: 'b', checked: true },
        { group: 'a', checked: false },
        { group: 'b', checked: false },
      ]),
      [true, true, false, false],
    );
    assert.deepEqual(pickRadioStops([]), []);
  });

  test('thousands of groups of one are all stops, and are found at once', () => {
    // Every radio button is a group of its own; the work is the number of buttons, not its square
    const radios = Array.from({ length: 50_000 }, (_, index) => ({
      group: `g${index}`,
      checked: false,
    }));
    const started = performance.now();
    const stops = pickRadioStops(radios);
    assert.equal(stops.length, 50_000);
    assert.ok(stops.every(Boolean));
    assert.ok(performance.now() - started < 1_000);
  });
});

describe('tidyName', () => {
  test('white space is collapsed and trimmed', () => {
    assert.equal(tidyName('  Save \n  the   changes\t'), 'Save the changes');
    assert.equal(tidyName(''), '');
  });

  test('a long name is cut to the limit, with an ellipsis', () => {
    const name = tidyName('x'.repeat(5000));
    assert.equal(name.length, MAX_NAME);
    assert.ok(name.endsWith('…'));
    assert.equal(tidyName('x'.repeat(MAX_NAME)), 'x'.repeat(MAX_NAME));
  });
});

describe('landmarkFindings', () => {
  const row = (role: Parameters<typeof landmarkFindings>[0][number]['role'], name = '', n = 1) => ({
    target: target(n),
    role,
    name,
  });

  test('no landmark at all is no finding: a component is not a page', () => {
    assert.deepEqual(landmarkFindings([]), []);
  });

  test('landmarks without a main say so, as a note', () => {
    const found = landmarkFindings([row('banner'), row('navigation')]);
    assert.deepEqual(
      found.map((item) => item.kind),
      ['no-main'],
    );
    assert.equal(findingSeverity('no-main'), 'note');
  });

  test('more than one main, banner or contentinfo, at the second', () => {
    const found = landmarkFindings([
      row('main', '', 1),
      row('main', '', 2),
      row('banner', '', 3),
      row('banner', '', 4),
      row('contentinfo', '', 5),
      row('contentinfo', '', 6),
    ]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.target?.selector, item.count]),
      [
        ['many-main', target(2).selector, 2],
        ['many-banner', target(4).selector, 2],
        ['many-contentinfo', target(6).selector, 2],
      ],
    );
  });

  test('two navigations with no name, or the same one, cannot be told apart', () => {
    const found = landmarkFindings([
      row('main'),
      row('navigation', '', 2),
      row('navigation', '', 3),
    ]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.role, item.count]),
      [['same-name-landmarks', 'navigation', 2]],
    );
    const same = landmarkFindings([
      row('main'),
      row('navigation', 'Site', 2),
      row('navigation', 'Site', 3),
    ]);
    assert.equal(same.length, 1);
  });

  test('two navigations with their own names are fine', () => {
    assert.deepEqual(
      landmarkFindings([row('main'), row('navigation', 'Site', 2), row('navigation', 'Footer', 3)]),
      [],
    );
  });

  test('a lone landmark of a role is never a finding', () => {
    assert.deepEqual(landmarkFindings([row('main'), row('search'), row('complementary')]), []);
  });
});

describe('headingFindings', () => {
  const row = (level: number, name = 'x', n = level) => ({ target: target(n), level, name });

  test('no headings is no finding', () => {
    assert.deepEqual(headingFindings([]), []);
  });

  test('headings without an h1 say so, as a note', () => {
    assert.deepEqual(
      headingFindings([row(2), row(3)]).map((item) => item.kind),
      ['no-h1'],
    );
  });

  test('more than one h1, at the second', () => {
    const found = headingFindings([row(1, 'a', 1), row(1, 'b', 2)]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.target?.selector, item.count]),
      [['many-h1', target(2).selector, 2]],
    );
    assert.equal(findingSeverity('many-h1'), 'note');
  });

  test('a level that is skipped on the way down, and only then', () => {
    const found = headingFindings([row(1, 'a', 1), row(2, 'b', 2), row(4, 'c', 3), row(2, 'd', 4)]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.from, item.to]),
      [['skipped-level', 2, 4]],
    );
  });

  test('the first heading may be at any level, and going back up skips nothing', () => {
    assert.deepEqual(
      headingFindings([row(3, 'a', 1), row(1, 'b', 2), row(6, 'c', 3)]).map((i) => i.kind),
      ['skipped-level'],
    );
    assert.deepEqual(
      headingFindings([row(1, 'a', 1), row(3, 'b', 2)]).map((i) => i.kind),
      ['skipped-level'],
    );
    assert.deepEqual(headingFindings([row(2, 'a', 1), row(1, 'b', 2)]), []);
  });

  test('a heading with no text', () => {
    const found = headingFindings([row(1, 'a', 1), row(2, '', 2)]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.target?.selector]),
      [['empty-heading', target(2).selector]],
    );
  });
});

describe('tabFindings and nameFindings', () => {
  const stop = (extra: object = {}, n = 1) => ({
    target: target(n),
    order: n,
    role: 'button',
    name: 'x',
    hidden: false,
    ...extra,
  });

  test('a positive tabindex, and a stop that is aria-hidden', () => {
    const found = tabFindings([
      stop({ tabindex: 3 }, 1),
      stop({ tabindex: 0 }, 2),
      stop({ hidden: true }, 3),
      stop({}, 4),
    ]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.from, item.target?.selector]),
      [
        ['positive-tabindex', 3, target(1).selector],
        ['hidden-focusable', undefined, target(3).selector],
      ],
    );
  });

  test('an element with no name', () => {
    const found = nameFindings([
      { target: target(1), role: 'button', name: 'Save' },
      { target: target(2), role: 'link', name: '' },
    ]);
    assert.deepEqual(
      found.map((item) => [item.kind, item.target?.selector]),
      [['no-name', target(2).selector]],
    );
  });
});

describe('findings and their texts', () => {
  test('every kind has a lens, a severity and a text of its own', () => {
    const texts = new Set<string>();
    for (const kind of FINDING_KINDS) {
      const finding: Finding = { kind, count: 2, from: 2, to: 4, role: 'navigation' };
      const text = findingText(finding);
      assert.ok(text.length > 10, kind);
      texts.add(text);
      assert.ok(['landmarks', 'headings', 'tabs', 'names'].includes(findingLens(kind)));
      assert.ok(['note', 'warning'].includes(findingSeverity(kind)));
    }
    assert.equal(texts.size, FINDING_KINDS.length);
  });

  test('the text says what the numbers are', () => {
    assert.match(findingText({ kind: 'skipped-level', from: 2, to: 4 }), /level 2 to level 4/);
    assert.match(findingText({ kind: 'many-main', count: 3 }), /3 main landmarks/);
    assert.match(
      findingText({ kind: 'same-name-landmarks', role: 'navigation', count: 2 }),
      /2 navigation landmarks/,
    );
  });
});

describe('findingLens', () => {
  test('each kind is listed under the lens it is about', () => {
    const expected: Record<string, string> = {
      'no-main': 'landmarks',
      'many-main': 'landmarks',
      'many-banner': 'landmarks',
      'many-contentinfo': 'landmarks',
      'same-name-landmarks': 'landmarks',
      'no-h1': 'headings',
      'many-h1': 'headings',
      'skipped-level': 'headings',
      'empty-heading': 'headings',
      'positive-tabindex': 'tabs',
      'hidden-focusable': 'tabs',
      'no-name': 'names',
    };
    assert.deepEqual(Object.keys(expected).sort(), [...FINDING_KINDS].sort());
    for (const kind of FINDING_KINDS) assert.equal(findingLens(kind), expected[kind], kind);
  });
});

describe('parseA11yReport', () => {
  const good = () => ({
    storyId: 'a--b',
    scanned: 40,
    landmarks: [{ target: target(1), role: 'main', name: 'Page' }],
    landmarkCount: 1,
    headings: [{ target: target(2), level: 2, name: 'Title' }],
    headingCount: 1,
    tabs: [{ target: target(3), order: 1, role: 'button', name: 'Save', hidden: false }],
    tabCount: 1,
    names: [{ target: target(3), role: 'button', name: 'Save' }],
    nameCount: 1,
    unnamedCount: 0,
    findings: [{ kind: 'no-h1' }],
    findingCount: 1,
    skipped: { shadow: 0, frames: 1, media: 0, untold: 0 },
    truncated: false,
  });

  test('a good report is read as it is', () => {
    const report = parseA11yReport(good(), 'a--b');
    assert.deepEqual(report, good());
  });

  test('truncated is true only when it is true', () => {
    assert.equal(parseA11yReport({ ...good(), truncated: true }, 'a--b')?.truncated, true);
    for (const value of ['yes', 1, {}, [], 'true', null]) {
      assert.equal(parseA11yReport({ ...good(), truncated: value }, 'a--b')?.truncated, false);
    }
  });

  test('another story, or no object, is refused', () => {
    assert.equal(parseA11yReport(good(), 'other--story'), undefined);
    for (const input of [null, undefined, 3, 'x', [], true]) {
      assert.equal(parseA11yReport(input, 'a--b'), undefined);
    }
  });

  test('a count that is not a count refuses the report', () => {
    for (const field of [
      'scanned',
      'landmarkCount',
      'headingCount',
      'tabCount',
      'nameCount',
      'unnamedCount',
      'findingCount',
    ]) {
      for (const bad of [-1, 1.5, '3', null, Number.NaN, 10_000_000, undefined]) {
        assert.equal(
          parseA11yReport({ ...good(), [field]: bad }, 'a--b'),
          undefined,
          `${field} ${String(bad)}`,
        );
      }
    }
    assert.equal(parseA11yReport({ ...good(), skipped: undefined }, 'a--b'), undefined);
    assert.equal(
      parseA11yReport(
        { ...good(), skipped: { shadow: -1, frames: 0, media: 0, untold: 0 } },
        'a--b',
      ),
      undefined,
    );
  });

  test('a row that is not what it should be is dropped, and the others stay', () => {
    const input = good();
    input.landmarks.push({ target: target(2), role: 'nonsense' as never, name: 'x' });
    input.landmarks.push({
      target: { selector: 'html', tag: 'x', label: 'y' },
      role: 'main',
      name: 'x',
    });
    input.landmarks.push(null as never, 5 as never);
    input.headings.push(
      { target: target(2), level: 0, name: 'x' },
      { target: target(2), level: 10, name: 'x' },
    );
    input.tabs.push({ target: target(2), order: 0, role: 'button', name: 'x', hidden: false });
    input.tabs.push({ target: target(2), order: 2, role: 'Bad Role', name: 'x', hidden: false });
    input.tabs.push({
      target: target(2),
      order: 3,
      role: 'button',
      name: 'x',
      hidden: 'no' as never,
    });
    input.names.push({ target: target(2), role: '', name: 'x' });
    input.findings.push(
      { kind: 'nonsense' } as never,
      { kind: 'skipped-level', from: -1 } as never,
    );
    const report = parseA11yReport(input, 'a--b')!;
    assert.equal(report.landmarks.length, 1);
    assert.equal(report.headings.length, 1);
    assert.equal(report.tabs.length, 1);
    assert.equal(report.names.length, 1);
    assert.equal(report.findings.length, 1);
  });

  test('a name is one line, and cut', () => {
    const input = good();
    input.names[0]!.name = `first\nsecond\r${'x'.repeat(1000)}`;
    const report = parseA11yReport(input, 'a--b')!;
    assert.ok(!/[\n\r]/.test(report.names[0]!.name));
    assert.equal(report.names[0]!.name.length, MAX_NAME);
  });

  test('rows and findings are kept to their limits', () => {
    const input = good();
    input.names = Array.from({ length: MAX_ROWS * 3 }, (_, n) => ({
      target: target(n + 1),
      role: 'button',
      name: 'x',
    }));
    input.findings = Array.from({ length: MAX_FINDINGS * 3 }, () => ({ kind: 'no-h1' }));
    const report = parseA11yReport(input, 'a--b')!;
    assert.equal(report.names.length, MAX_ROWS);
    assert.equal(report.findings.length, MAX_FINDINGS);
  });

  test('a tabindex is kept only as a whole number', () => {
    const input = good();
    (input.tabs[0] as Record<string, unknown>).tabindex = 2;
    assert.equal(parseA11yReport(input, 'a--b')!.tabs[0]!.tabindex, 2);
    (input.tabs[0] as Record<string, unknown>).tabindex = 1.5;
    assert.equal(parseA11yReport(input, 'a--b')!.tabs[0]!.tabindex, undefined);
    (input.tabs[0] as Record<string, unknown>).tabindex = 'x';
    assert.equal('tabindex' in parseA11yReport(input, 'a--b')!.tabs[0]!, false);
  });

  test('a hostile object does not get past: no prototype keys, no extra fields', () => {
    const input = JSON.parse(
      `{"__proto__": {"polluted": true}, "storyId": "a--b", "scanned": 1, "landmarks": [], "landmarkCount": 0, "headings": [], "headingCount": 0, "tabs": [], "tabCount": 0, "names": [], "nameCount": 0, "unnamedCount": 0, "findings": [], "findingCount": 0, "skipped": {"shadow": 0, "frames": 0, "media": 0, "untold": 0}, "extra": "<img src=x onerror=alert(1)>"}`,
    );
    const report = parseA11yReport(input, 'a--b')!;
    assert.equal(Object.keys(report).includes('extra'), false);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    // A getter that throws is an answer that cannot be read, not a crash
    const trap = new Proxy(
      {},
      {
        get: () => {
          throw new Error('no');
        },
      },
    );
    assert.equal(parseA11yReport(trap, 'a--b'), undefined);
  });
});
