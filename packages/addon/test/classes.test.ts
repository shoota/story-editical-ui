import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  addClass,
  applyClassPatch,
  type ClassEntry,
  classesInSelector,
  classGroup,
  cleanElementClasses,
  isClassName,
  MAX_CLASS_CHANGES,
  MAX_CLASSES,
  MAX_EXAMPLES,
  normalizeClasses,
  parseClassCatalog,
} from '../src/shared/classes.ts';

const roles = (selector: string, nested = false) =>
  Object.fromEntries(classesInSelector(selector, nested).found.map((f) => [f.name, f.role]));

describe('isClassName', () => {
  test('accepts plain names', () => {
    for (const ok of ['a', 'btn', 'btn--primary', 'u-flex', '_x', 'Card__title', 'a'.repeat(80)]) {
      assert.ok(isClassName(ok), ok);
    }
  });
  test('accepts what design systems put between the letters', () => {
    for (const ok of [
      'md:flex',
      'sm:rt-r-size-2',
      'w-1/2',
      'p-0.5',
      '!p-4',
      '-mt-2',
      '2xl:flex',
      'w-[10px]',
      '@md:p-2',
      '*:p-4',
      'grid-cols-[1fr,2fr]',
      'min-h-[calc(100%-2rem)]',
      'bg-[#fff]',
      'hover:bg-blue-500/50',
    ]) {
      assert.ok(isClassName(ok), ok);
    }
  });
  test('rejects everything else', () => {
    for (const bad of [
      '',
      '-',
      '...',
      'a b',
      'a\tb',
      'a\u00a0b',
      "a'b",
      'a`b',
      'a\\b',
      'a<b',
      'a>b',
      'a&b',
      'a;b',
      'a{b}',
      'a|b',
      'a$b',
      'a?b',
      'a'.repeat(81),
      'ä',
      'a\nb',
      'a"b',
      null,
      undefined,
      1,
      {},
    ]) {
      assert.ok(!isClassName(bad), String(bad));
    }
  });
});

describe('normalizeClasses', () => {
  test('keeps valid names, sorted and without duplicates', () => {
    assert.deepEqual(normalizeClasses({ add: ['b', 'a', 'b', 'x y', 7], remove: ['z'] }), {
      add: ['a', 'b'],
      remove: ['z'],
    });
  });
  test('a name in both lists is dropped from both', () => {
    assert.deepEqual(normalizeClasses({ add: ['a', 'b'], remove: ['a'] }), { add: ['b'] });
    assert.equal(normalizeClasses({ add: ['a'], remove: ['a'] }), undefined);
  });
  test('empty and malformed input gives undefined', () => {
    for (const bad of [undefined, null, 'x', 1, [], {}, { add: 'a' }, { add: [], remove: [] }]) {
      assert.equal(normalizeClasses(bad), undefined, JSON.stringify(bad));
    }
  });
  test('is capped', () => {
    const many = Array.from({ length: 200 }, (_, i) => `c${String(i).padStart(3, '0')}`);
    assert.equal(normalizeClasses({ add: many })!.add!.length, MAX_CLASS_CHANGES);
  });
  test('prototype keys are not read as lists', () => {
    assert.equal(normalizeClasses(JSON.parse('{"__proto__": {"add": ["a"]}}')), undefined);
  });
});

describe('applyClassPatch', () => {
  test('add, remove and forget', () => {
    let state = applyClassPatch(undefined, { add: ['a'] });
    assert.deepEqual(state, { add: ['a'] });
    state = applyClassPatch(state, { remove: ['b'] });
    assert.deepEqual(state, { add: ['a'], remove: ['b'] });
    state = applyClassPatch(state, { forget: ['a'] });
    assert.deepEqual(state, { remove: ['b'] });
    state = applyClassPatch(state, { forget: ['b'] });
    assert.equal(state, undefined);
  });
  test('adding a removed class and removing an added class switch sides', () => {
    assert.deepEqual(applyClassPatch({ remove: ['a'] }, { add: ['a'] }), { add: ['a'] });
    assert.deepEqual(applyClassPatch({ add: ['a'] }, { remove: ['a'] }), { remove: ['a'] });
  });
  test('invalid names in a patch are ignored', () => {
    assert.equal(applyClassPatch(undefined, { add: ['a b', '', "x'y", 'x<y', 'a\nb'] }), undefined);
    // A name with a variant prefix is a name
    assert.deepEqual(applyClassPatch(undefined, { add: ['x:y'] }), { add: ['x:y'] });
  });
  test('at the limit a new name is ignored, and what is there is kept', () => {
    const names = Array.from(
      { length: MAX_CLASS_CHANGES },
      (_, i) => `c${String(i).padStart(2, '0')}`,
    );
    const full = applyClassPatch(undefined, { add: names });
    assert.equal(full?.add?.length, MAX_CLASS_CHANGES);
    // 'aaa' sorts first: cutting the sorted list would have dropped 'c49' to make room for it
    const more = applyClassPatch(full, { add: ['aaa', 'zzz'] });
    assert.deepEqual(more, full);
    // Taking one away makes room again
    const room = applyClassPatch(applyClassPatch(full, { forget: ['c00'] }), { add: ['aaa'] });
    assert.equal(room?.add?.length, MAX_CLASS_CHANGES);
    assert.ok(room?.add?.includes('aaa') && !room.add.includes('c00'));
  });
  test('stored data that is not a list of names does not throw', () => {
    for (const bad of [{ add: 5 }, { add: 'xyz' }, { remove: { includes: 1 } }, { add: [{}, 3] }]) {
      assert.doesNotThrow(() => applyClassPatch(bad as never, { add: ['a'] }));
      assert.deepEqual(applyClassPatch(bad as never, { add: ['a'] }), { add: ['a'] });
    }
  });
  test('a patch that is not made of lists does not throw', () => {
    for (const bad of [{ add: 5 }, { remove: 'xyz' }, { forget: { length: 3 } }, null, 7, [1]]) {
      assert.doesNotThrow(() => applyClassPatch({ add: ['a'] }, bad as never));
      assert.deepEqual(applyClassPatch({ add: ['a'] }, bad as never), { add: ['a'] });
    }
  });
  test('a class called __proto__ is only a name', () => {
    const result = applyClassPatch(undefined, { add: ['__proto__', 'constructor'] });
    assert.deepEqual(result, { add: ['__proto__', 'constructor'] });
    assert.equal(({} as Record<string, unknown>).add, undefined);
  });
});

describe('work on hostile input', () => {
  test('a huge list is cut before it is processed', () => {
    const huge = Array.from({ length: 200_000 }, (_, i) => `n${i}`);
    const started = performance.now();
    normalizeClasses({ add: huge, remove: huge });
    assert.ok(performance.now() - started < 500, 'normalizeClasses took too long');
  });
});

describe('cleanElementClasses', () => {
  test('keeps strings of 1 to 80 characters, at most 100, without duplicates', () => {
    assert.deepEqual(cleanElementClasses(['a', 'a', '', 'x'.repeat(81), 5, null, 'b:c']), [
      'a',
      'b:c',
    ]);
    assert.equal(cleanElementClasses(Array.from({ length: 300 }, (_, i) => `c${i}`)).length, 100);
    for (const bad of [undefined, null, 'a', 5, { length: 3 }]) {
      assert.deepEqual(cleanElementClasses(bad), []);
    }
  });
});

describe('classesInSelector', () => {
  test('a class on its own is own', () => {
    assert.deepEqual(roles('.btn'), { btn: 'own' });
    assert.deepEqual(roles('button.btn.btn--primary'), { btn: 'own', 'btn--primary': 'own' });
    assert.deepEqual(roles('.btn::before'), { btn: 'own' });
    assert.deepEqual(roles('a.link#top[href]'), { link: 'own' });
  });
  test('a state or position makes it dependent', () => {
    assert.deepEqual(roles('.btn:hover'), { btn: 'dependent' });
    assert.deepEqual(roles('.btn:first-child'), { btn: 'dependent' });
    assert.deepEqual(roles('.btn:nth-child(2n + 1)'), { btn: 'dependent' });
  });
  test('ancestors are containers, the subject needs them', () => {
    assert.deepEqual(roles('.card .title'), { card: 'container', title: 'dependent' });
    assert.deepEqual(roles('.row > .col + .col'), { row: 'container', col: 'dependent' });
    assert.deepEqual(roles('.a ~ .b'), { a: 'container', b: 'dependent' });
  });
  test('a list reads every item', () => {
    assert.deepEqual(roles('.a, .b:hover, .c .d'), {
      a: 'own',
      b: 'dependent',
      c: 'container',
      d: 'dependent',
    });
  });
  test('classes of :is() and :where() belong to the compound that holds them', () => {
    assert.deepEqual(roles(':is(.a, .b)'), { a: 'own', b: 'own' });
    assert.deepEqual(roles(':where(.a, .b) .c'), {
      a: 'container',
      b: 'container',
      c: 'dependent',
    });
  });
  test('classes under :not() and :has() are not read', () => {
    assert.deepEqual(roles('.a:not(.b)'), { a: 'dependent' });
    assert.deepEqual(roles('.a:has(.b)'), { a: 'dependent' });
    assert.deepEqual(roles(':not(.b)'), {});
  });
  test('dots that are not classes are not read', () => {
    assert.deepEqual(roles('a[href$=".pdf"]'), {});
    assert.deepEqual(roles("a[href$='.pdf'].file"), { file: 'own' });
    assert.deepEqual(roles(':nth-child(2.5n)'), {});
    assert.deepEqual(roles('50.5%'), {});
    assert.deepEqual(roles('[data-x="a.b"] .c'), { c: 'dependent' });
  });
  test('escapes are decoded: the name is the one the class attribute holds', () => {
    assert.deepEqual(roles('.md\\:flex'), { 'md:flex': 'own' });
    assert.deepEqual(roles('.w-1\\/2'), { 'w-1/2': 'own' });
    assert.deepEqual(roles('.p-0\\.5'), { 'p-0.5': 'own' });
    assert.deepEqual(roles('.\\!p-4'), { '!p-4': 'own' });
    assert.deepEqual(roles('.w-\\[10px\\]'), { 'w-[10px]': 'own' });
    assert.deepEqual(roles('.\\@md\\:p-2'), { '@md:p-2': 'own' });
    assert.deepEqual(roles('.sm\\:rt-r-size-2'), { 'sm:rt-r-size-2': 'own' });
    assert.deepEqual(roles('.hover\\:bg-blue-500\\/50:hover'), {
      'hover:bg-blue-500/50': 'dependent',
    });
  });
  test('a hex escape is decoded, and the white space after it is part of it', () => {
    assert.deepEqual(roles('.\\32 xl\\:flex'), { '2xl:flex': 'own' });
    assert.deepEqual(roles('.\\000032xl'), { '2xl': 'own' });
    assert.deepEqual(roles('.\\31 0'), { '10': 'own' });
    // Without the white space the next character is part of the number: `\3a` is `:`
    assert.deepEqual(roles('.a\\3a b'), { 'a:b': 'own' });
    assert.deepEqual(roles('.a\\3ab'), {});
  });
  test('an escape that decodes to something a name cannot hold is skipped and counted', () => {
    for (const selector of [
      '.a\\22 b', // a quote
      '.a\\3c b', // <
      '.a\\20 b', // a space
      '.a\\ b', // a space
      '.a\\0 b', // NUL
      '.a\\d800 b', // a lone surrogate
      '.a\\110000 b', // past the last code point
      '.a\\e9', // a letter with an accent
    ]) {
      const result = classesInSelector(selector);
      assert.deepEqual(result.found, [], selector);
      assert.equal(result.skipped.length, 1, selector);
    }
    const mixed = classesInSelector('.md\\:flex, .a\\22 b, .ok');
    assert.deepEqual(
      mixed.found.map((f) => f.name),
      ['md:flex', 'ok'],
    );
    assert.equal(mixed.skipped.length, 1);
  });
  test('a name that starts with an unescaped digit is not a class', () => {
    assert.deepEqual(roles('.5'), {});
    assert.deepEqual(roles('.-5x'), {});
    assert.equal(classesInSelector('.5').skipped.length, 1);
    assert.deepEqual(roles('.\\35 x'), { '5x': 'own' });
  });
  test('escapes inside :is() and :where() count for the compound that holds them', () => {
    assert.deepEqual(roles(':where(.sm\\:a, .md\\:a)'), { 'sm:a': 'own', 'md:a': 'own' });
    assert.deepEqual(roles('.a:is(.sm\\:b) .c'), {
      a: 'container',
      'sm:b': 'container',
      c: 'dependent',
    });
  });
  test('a backslash at the end or before a line break does not run away', () => {
    assert.deepEqual(roles('.a\\'), {});
    assert.equal(classesInSelector('.a\\').skipped.length, 1);
    // The line break is white space, so `.a` and `.b` are two compounds
    assert.deepEqual(roles('.a\\\n.b'), { a: 'container', b: 'dependent' });
  });
  test('a hex escape swallows one white space of any kind, a CRLF as one', () => {
    for (const space of [' ', '\t', '\n', '\f', '\r\n']) {
      assert.deepEqual(roles(`.\\32${space}xl`), { '2xl': 'own' }, JSON.stringify(space));
    }
    // A second white space is a combinator
    assert.deepEqual(roles('.\\32  .b'), { '2': 'container', b: 'dependent' });
  });
  test('an escape where a compound starts is a type selector, not the start of a class', () => {
    // `\.foo` is the element named ".foo", so `foo` is not a class
    assert.deepEqual(roles('\\.foo'), {});
    assert.deepEqual(roles('\\.foo.bar'), { bar: 'own' });
    assert.deepEqual(roles('\\66 oo.bar'), { bar: 'own' });
    assert.deepEqual(roles('.a \\.b'), { a: 'container' });
    // At the very end, and before a line break, it must still move on
    assert.deepEqual(roles('\\'), {});
    assert.deepEqual(roles('\\\n.a'), { a: 'dependent' });
  });
  test('every name that is found can be used', () => {
    const selectors = [
      '.sm\\:flex',
      '.w-1\\/2',
      '.\\32 xl\\:p-4',
      '.a\\22 b',
      '.a\\.b',
      '.\\31 23',
      '.-x',
      '.--x',
      '.x\\\\y',
      '.\\@sm\\:x',
      '.a\\;b',
      ':is(.m\\:a, .n\\:b) .c',
    ];
    for (const selector of selectors) {
      for (const { name } of classesInSelector(selector).found) {
        assert.ok(isClassName(name), `${selector} gave ${JSON.stringify(name)}`);
      }
    }
  });
  test('deeply nested :is() with many names does not blow up', () => {
    // 2,000 characters of `:is(` around distinct names: every level used to copy all of them
    let selector = '';
    for (let i = 0; i < 120; i++) selector += `.n${i}:is(`;
    selector += '.x';
    const started = performance.now();
    const found = classesInSelector(selector.slice(0, 2000)).found;
    assert.ok(performance.now() - started < 500);
    // A compound holds a bounded number of names
    assert.ok(found.length <= 64 + 1, String(found.length));
  });
  test('non-ASCII names are skipped', () => {
    const result = classesInSelector('.ä, .ok');
    assert.deepEqual(
      result.found.map((f) => f.name),
      ['ok'],
    );
    assert.equal(result.skipped.length, 1);
  });
  test('a nested rule is relative to its parent, so its own classes are dependent', () => {
    assert.deepEqual(roles('& .title', true), { title: 'dependent' });
    assert.deepEqual(roles('.x &', true), { x: 'container' });
    assert.deepEqual(roles('&.on', true), { on: 'dependent' });
  });
  test('garbage never throws', () => {
    for (const bad of [
      '',
      '.',
      '..',
      ':',
      '::',
      '(((',
      ')))',
      '[',
      '"',
      "'\\",
      '\\',
      ':is(',
      ':is(.a',
      '.a,,.b',
      '>',
      '> > .a',
      '@media',
      'a{b}',
      '.a\\',
    ]) {
      assert.doesNotThrow(() => classesInSelector(bad), bad);
    }
    assert.doesNotThrow(() => classesInSelector('.a '.repeat(5000)));
    assert.ok(classesInSelector('.a '.repeat(5000)).found.length < 700);
  });
});

describe('addClass and classGroup', () => {
  test('merges roles and keeps a few examples, preferring a standalone one', () => {
    const entries = new Map<string, ClassEntry>();
    const example = (selector: string) => ({ selector, css: 'color: red', context: [] });
    for (const selector of ['.a .x', '.b .x', '.c .x']) {
      addClass(entries, { name: 'x', role: 'dependent' }, example(selector));
    }
    addClass(entries, { name: 'x', role: 'dependent' }, example('.d .x'));
    assert.equal(entries.get('x')!.examples.length, MAX_EXAMPLES);
    assert.ok(!entries.get('x')!.examples.some((e) => e.selector === '.d .x'));
    addClass(entries, { name: 'x', role: 'own' }, example('.x'));
    assert.ok(entries.get('x')!.examples.some((e) => e.selector === '.x'));
    assert.deepEqual(entries.get('x')!.roles, ['dependent', 'own']);
  });
  test('stops adding names at the limit but still updates the ones it has', () => {
    const entries = new Map<string, ClassEntry>();
    const example = { selector: '.x', css: '', context: [] };
    for (let i = 0; i < MAX_CLASSES; i++)
      addClass(entries, { name: `c${i}`, role: 'own' }, example);
    assert.equal(addClass(entries, { name: 'extra', role: 'own' }, example), false);
    assert.equal(addClass(entries, { name: 'c1', role: 'container' }, example), true);
    assert.equal(entries.size, MAX_CLASSES);
  });
  test('groups by prefix', () => {
    assert.equal(classGroup('btn'), 'btn');
    assert.equal(classGroup('btn-primary'), 'btn');
    assert.equal(classGroup('btn--lg'), 'btn');
    assert.equal(classGroup('Card__title'), 'Card');
    assert.equal(classGroup('u-flex'), 'u');
    assert.equal(classGroup('_x'), '_x');
  });
  test('groups a name with variants by its variants and its first word', () => {
    // Without this every `xs:rt-r-size-N` would be a group of its own
    assert.equal(classGroup('xs:rt-r-size-1'), 'xs:rt');
    assert.equal(classGroup('sm:rt-r-size-2'), 'sm:rt');
    assert.equal(classGroup('hover:md:bg-red-500'), 'hover:md:bg');
    assert.equal(classGroup('w-1/2'), 'w');
    assert.equal(classGroup('2xl:flex'), '2xl:flex');
  });
  test('a name with a variant keeps one example, the others a few', () => {
    const entries = new Map<string, ClassEntry>();
    const example = (selector: string) => ({ selector, css: 'color: red', context: [] });
    for (const selector of ['.a', '.b', '.c']) {
      addClass(entries, { name: 'md:flex', role: 'own' }, example(selector));
      addClass(entries, { name: 'flex', role: 'own' }, example(selector));
    }
    assert.equal(entries.get('md:flex')!.examples.length, 1);
    assert.equal(entries.get('flex')!.examples.length, MAX_EXAMPLES);
  });
});

describe('parseClassCatalog', () => {
  const good = {
    name: 'btn',
    roles: ['own'],
    examples: [{ selector: '.btn', css: 'x: y', context: [] }],
  };
  test('accepts what the preview sends', () => {
    const catalog = parseClassCatalog({
      classes: [good],
      truncated: false,
      unreadable: 1,
      skipped: 2,
    });
    assert.equal(catalog?.classes.length, 1);
    assert.equal(catalog?.skipped, 2);
  });
  test('rejects what is not a catalog', () => {
    for (const bad of [null, undefined, 'x', 1, [], {}, { classes: 'x' }]) {
      assert.equal(parseClassCatalog(bad), undefined, JSON.stringify(bad));
    }
  });
  test('drops bad entries and enforces the limits', () => {
    const catalog = parseClassCatalog({
      classes: [
        good,
        good,
        { ...good, name: 'a b' },
        { ...good, name: 'md:flex' },
        { ...good, name: 'a"b' },
        { ...good, name: 'a\\b' },
        null,
        'x',
        { name: 'ok', roles: 'x', examples: 'y' },
        {
          name: 'long',
          roles: ['own', 'weird'],
          examples: Array.from({ length: 9 }, () => ({
            selector: 's'.repeat(999),
            css: 'c'.repeat(999),
            context: ['k'.repeat(999)],
          })),
        },
      ],
      unreadable: -1,
      skipped: 'many',
    });
    assert.deepEqual(
      catalog?.classes.map((c) => c.name),
      ['btn', 'md:flex', 'ok', 'long'],
    );
    assert.deepEqual(catalog?.classes[2], { name: 'ok', roles: [], examples: [] });
    const long = catalog!.classes[3]!;
    assert.deepEqual(long.roles, ['own']);
    assert.equal(long.examples.length, MAX_EXAMPLES);
    assert.ok(long.examples[0]!.selector.length <= 120 && long.examples[0]!.css.length <= 200);
    assert.ok(long.examples[0]!.context[0]!.length <= 100);
    assert.equal(catalog?.unreadable, 0);
    assert.equal(catalog?.skipped, 0);
  });
  test('more than the limit is truncated', () => {
    const many = Array.from({ length: MAX_CLASSES + 10 }, (_, i) => ({ ...good, name: `c${i}` }));
    const catalog = parseClassCatalog({ classes: many });
    assert.equal(catalog?.classes.length, MAX_CLASSES);
    assert.equal(catalog?.truncated, true);
  });
});
