import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  countOrZero,
  describeTheme,
  familyOf,
  finishThemes,
  MAX_THEMES,
  parseThemes,
  type Theme,
  themeKey,
  themesInSelector,
} from '../src/shared/themes.ts';

const attr = (value: string, name = 'data-theme') => ({
  kind: 'attribute' as const,
  name,
  value,
});
const klass = (value: string) => ({ kind: 'class' as const, name: 'class', value });

describe('themesInSelector', () => {
  test('an attribute equal to a value, quoted or not, alone or after html, body or :root', () => {
    assert.deepEqual(themesInSelector('[data-theme="dark"]'), [attr('dark')]);
    assert.deepEqual(themesInSelector("[data-theme='dark']"), [attr('dark')]);
    assert.deepEqual(themesInSelector('[data-theme=dark]'), [attr('dark')]);
    assert.deepEqual(themesInSelector('html[data-theme="dark"]'), [
      { ...attr('dark'), host: 'html' },
    ]);
    assert.deepEqual(themesInSelector(':root[data-color-mode="night"]'), [
      { ...attr('night', 'data-color-mode'), host: 'root' },
    ]);
    assert.deepEqual(themesInSelector('body[data-appearance="x"]'), [
      { ...attr('x', 'data-appearance'), host: 'body' },
    ]);
  });

  test('a lone class that names a look, alone or after html, body or :root', () => {
    assert.deepEqual(themesInSelector('.dark'), [klass('dark')]);
    assert.deepEqual(themesInSelector('html.light'), [{ ...klass('light'), host: 'html' }]);
    assert.deepEqual(themesInSelector(':root.theme-sepia'), [
      { ...klass('theme-sepia'), host: 'root' },
    ]);
    assert.deepEqual(themesInSelector('body.dark-mode'), [{ ...klass('dark-mode'), host: 'body' }]);
    for (const name of ['dark-theme', 'dark-mode', 'x-dark', 'dark-x', 'theme', 'color-scheme-x']) {
      assert.deepEqual(themesInSelector(`.${name}`), [klass(name)], name);
    }
  });

  test('a list gives the names in the order written, and the others are left out', () => {
    assert.deepEqual(themesInSelector(':root, .light, .light-theme'), [
      klass('light'),
      klass('light-theme'),
    ]);
    assert.deepEqual(themesInSelector('.dark, .dark-theme, .button'), [
      klass('dark'),
      klass('dark-theme'),
    ]);
    // A comma inside brackets, parentheses or quotes does not split
    assert.deepEqual(themesInSelector('[data-theme="a,b"], .dark'), [klass('dark')]);
    assert.deepEqual(themesInSelector('.x:is(.a, .b), .dark'), [klass('dark')]);
  });

  test('what is not a lone name is not a theme', () => {
    for (const selector of [
      '.card:not(.dark)',
      ':not(.dark)',
      ':where(.dark)',
      ':is(.dark, .light)',
      '.a .dark',
      '.a > .dark',
      '.card.dark',
      'div.dark',
      '.dark::before',
      '.dark:hover',
      '[data-theme]',
      '[data-theme^="dark"]',
      '[data-theme~="dark"]',
      '[data-theme="dark" i]',
      '[data-state="open"]',
      '[data-accent-color="blue"]',
      '[title="dark"]',
      '[data-theme="a b"]',
      '[data-theme="a\\"b"]',
      '.button',
      '.dark *',
      '#dark',
      '*',
      '',
    ]) {
      assert.deepEqual(themesInSelector(selector), [], selector);
    }
  });

  test('an escape is an escape, in or out of quotes', () => {
    // `.x\\,.dark` is one compound with an escaped comma, not a list with `.dark` in it
    assert.deepEqual(themesInSelector('.x\\,.dark'), []);
    // an escaped parenthesis or quote does not swallow the rest of the list
    assert.deepEqual(themesInSelector('.a\\(b, .dark'), [klass('dark')]);
    assert.deepEqual(themesInSelector(".a\\'b, .dark"), [klass('dark')]);
    assert.deepEqual(themesInSelector('[data-x="a\\"b"], .dark'), [klass('dark')]);
  });

  test('which attributes pick a look', () => {
    for (const name of [
      'data-theme',
      'data-bs-theme',
      'data-color-mode',
      'data-darkmode',
      'data-mantine-color-scheme',
      'data-appearance',
      'data-colortheme',
    ]) {
      assert.deepEqual(themesInSelector(`[${name}="x"]`), [attr('x', name)], name);
    }
    for (const name of [
      'data-model',
      'data-moderator',
      'data-state',
      'data-accent-color',
      'data-themed-by',
      'data-schemes',
      'data-appearances',
    ]) {
      assert.deepEqual(themesInSelector(`[${name}="x"]`), [], name);
    }
  });

  test('a name outside the alphabet or too long is not one', () => {
    assert.deepEqual(themesInSelector(`.dark-${'x'.repeat(60)}`), []);
    // 40 characters are allowed, 41 are not
    assert.equal(themesInSelector(`.dark-${'x'.repeat(35)}`).length, 1);
    assert.deepEqual(themesInSelector(`.dark-${'x'.repeat(36)}`), []);
    assert.deepEqual(themesInSelector(`[data-theme="${'x'.repeat(41)}"]`), []);
    assert.deepEqual(themesInSelector('[data-theme="dark<img>"]'), []);
    assert.deepEqual(themesInSelector('.dark\\:x'), []);
  });

  test('what is not text, or is too long, gives nothing', () => {
    for (const input of [undefined, null, 7, {}, [], ['.dark']]) {
      assert.deepEqual(themesInSelector(input), []);
    }
    assert.deepEqual(themesInSelector(`${'.a, '.repeat(300)}.dark`), []);
  });

  test('a list is looked at for its first twenty names only', () => {
    const list = Array.from({ length: 30 }, (_, i) => `.dark-${i}`).join(',');
    const names = themesInSelector(list).map((name) => name.value);
    assert.equal(names.length, 20);
    assert.equal(names[0], 'dark-0');
    assert.equal(names[19], 'dark-19');
  });

  test('a long list of names that are not themes is read in bounded time', () => {
    const started = performance.now();
    themesInSelector(`${'[data-theme="'.repeat(40)}x`);
    themesInSelector(`${'.a,'.repeat(190)}.dark`);
    assert.ok(performance.now() - started < 200);
  });
});

describe('describeTheme and finishThemes', () => {
  test('a theme is written as a person would write the selector', () => {
    assert.equal(describeTheme(attr('dark')), '[data-theme="dark"]');
    assert.equal(describeTheme(klass('dark')), '.dark');
    assert.equal(describeTheme({ ...klass('dark'), host: 'html' }), 'html.dark');
    assert.equal(describeTheme({ ...klass('dark'), host: 'body' }), 'body.dark');
    assert.equal(describeTheme({ ...attr('dark'), host: 'root' }), ':root[data-theme="dark"]');
  });

  test('the most used are kept, at most the limit, in a steady order', () => {
    const many: Theme[] = Array.from({ length: 60 }, (_, i) => ({
      ...klass(`theme-${String(i).padStart(2, '0')}`),
      kind: 'class',
      count: i + 1,
    })) as Theme[];
    const out = finishThemes(many);
    assert.equal(out.length, MAX_THEMES);
    assert.ok(out.every((theme) => theme.count > 60 - MAX_THEMES));
    assert.deepEqual(
      out.map(themeKey),
      [...out.map(themeKey)].sort((a, b) => a.localeCompare(b)),
    );
  });
});

describe('familyOf', () => {
  const family = (value: string) => familyOf(klass(value));

  test('values of one attribute replace one another, and the attributes do not', () => {
    assert.equal(familyOf(attr('dark')), familyOf(attr('night')));
    assert.notEqual(familyOf(attr('dark')), familyOf(attr('dark', 'data-mode')));
    assert.notEqual(familyOf(attr('dark')), family('dark'));
  });

  test('classes of one shape replace one another', () => {
    assert.equal(family('dark'), family('light'));
    assert.equal(family('theme-paper'), family('theme-ink'));
    assert.equal(family('theme-a-b'), family('theme-ink'));
    assert.equal(family('dark-theme'), family('light-theme'));
    assert.equal(family('Dark-Mode'), family('light_mode'));
    assert.equal(family('x-dark'), family('y-light'));
  });

  test('a color scheme and a brand on one page are two families', () => {
    assert.notEqual(family('dark'), family('theme-paper'));
    assert.notEqual(family('dark'), family('dark-theme'));
    assert.notEqual(family('theme-paper'), family('paper-theme'));
    assert.notEqual(family('theme-paper'), family('paper-mode'));
  });
});

describe('parseThemes', () => {
  const good = { ...attr('dark'), count: 3 };

  test('what is not a list is refused', () => {
    for (const input of ['x', 7, null, undefined, {}, { 0: good, length: 1 }]) {
      assert.equal(parseThemes(input), undefined);
    }
    assert.deepEqual(parseThemes([]), []);
  });

  test('an entry that is wrong in any field is left out and the others stay', () => {
    const out = parseThemes([
      good,
      { ...good, kind: 'selector' },
      { ...good, kind: 'ATTRIBUTE' },
      { ...good, name: 'data-state' },
      { ...good, name: 'onclick' },
      { ...good, name: 'data-theme"]' },
      { ...good, value: 'a b' },
      { ...good, value: '"><img>' },
      { ...good, value: 7 },
      { ...good, value: 'x'.repeat(41) },
      { ...attr('c1'), count: -1 },
      { ...attr('c2'), count: 1e12 },
      { ...attr('c3'), count: '3' },
      { ...klass('dark'), count: 1 },
      { ...klass('button'), count: 1 },
      { ...klass('dark'), name: 'data-theme', count: 1 },
      null,
      7,
      'x',
    ]);
    assert.deepEqual(out, [good, { ...klass('dark'), count: 1 }]);
  });

  test('only the fields that are ours are kept (four, and `host` when there is one), and a theme is not kept twice', () => {
    const out = parseThemes([{ ...good, extra: '<b>', __proto__: { polluted: true } }, good]);
    assert.deepEqual(out, [good]);
    assert.equal(
      Object.keys(out?.[0] ?? {})
        .sort()
        .join(),
      'count,kind,name,value',
    );
    const hosted = parseThemes([{ ...good, host: 'html', extra: 1 }]);
    assert.equal(
      Object.keys(hosted?.[0] ?? {})
        .sort()
        .join(),
      'count,host,kind,name,value',
    );
    assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  });

  test('a list of any length is cut', () => {
    const huge = Array.from({ length: 100_000 }, (_, i) => ({
      ...klass(`theme-${i}`),
      count: 1,
    }));
    assert.equal(parseThemes(huge)?.length, MAX_THEMES);
  });

  test('a list of entries that are all wrong is not read to its end', () => {
    let reads = 0;
    const list = new Proxy(
      Array.from({ length: 100_000 }, () => null),
      {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    assert.deepEqual(parseThemes(list), []);
    assert.ok(reads <= MAX_THEMES * 2, `read ${reads} entries`);
  });

  test('a host is html, body or root, or there is none; a theme with another host is dropped', () => {
    const out = parseThemes([
      { ...good, host: 'html' },
      { ...klass('dark'), host: 'body', count: 1 },
      { ...klass('light'), host: 'root', count: 1 },
      { ...good, host: 'head' },
      { ...good, host: 'HTML' },
      { ...good, host: null },
      { ...good, host: 7 },
      { ...good, host: { toString: () => 'html' } },
    ]);
    assert.deepEqual(
      out?.map((theme) => `${theme.host ?? ''}:${theme.value}`),
      ['html:dark', 'body:dark', 'root:light'],
    );
  });

  test('the same name on two hosts is two themes', () => {
    const out = parseThemes([
      { ...klass('dark'), count: 1 },
      { ...klass('dark'), host: 'html', count: 1 },
      { ...klass('dark'), host: 'body', count: 1 },
    ]);
    assert.equal(out?.length, 3);
    assert.equal(new Set(out?.map(themeKey)).size, 3);
  });

  test('a count is a count or zero', () => {
    assert.equal(countOrZero(5), 5);
    for (const input of [-1, 1.5, 1e12, '5', null, undefined, NaN]) {
      assert.equal(countOrZero(input), 0);
    }
  });
});
