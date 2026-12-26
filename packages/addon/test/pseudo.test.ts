import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  forceSelector,
  INHERITED_STATES,
  isPseudoState,
  normalizeStates,
  PSEUDO_STATES,
  stripForceMark,
} from '../src/shared/pseudo.ts';

const force = (selector: string, ...states: string[]) =>
  forceSelector(selector, states as never) ?? null;

const is = (state: string) => `:is(:${state}, [data-se-force~="${state}"])`;

describe('forceSelector', () => {
  test('a state becomes itself or the mark, which is as specific as the state', () => {
    assert.equal(force('.btn:hover', 'hover'), `.btn${is('hover')}`);
    assert.equal(force('.btn:focus-visible', 'focus-visible'), `.btn${is('focus-visible')}`);
    assert.equal(force('input:disabled', 'disabled'), `input${is('disabled')}`);
    assert.equal(force('.btn:active', 'active'), `.btn${is('active')}`);
    assert.equal(force('.btn:focus', 'focus'), `.btn${is('focus')}`);
  });

  test('only the states that are forced are rewritten, and a rule without them is left alone', () => {
    assert.equal(force('.a:hover:focus', 'hover'), `.a${is('hover')}:focus`);
    assert.equal(force('.a:hover:focus', 'hover', 'focus'), `.a${is('hover')}${is('focus')}`);
    assert.equal(force('.a:hover', 'focus'), null);
    assert.equal(force('.a', 'hover'), null);
    assert.equal(force('.a:hover'), null);
  });

  test('a state is matched whole: focus is not focus-visible or focus-within, hover is not hovered', () => {
    assert.equal(force('.a:focus-visible', 'focus'), null);
    assert.equal(force('.a:focus-within', 'focus'), null);
    assert.equal(force('.a:focus', 'focus-visible'), null);
    assert.equal(force('.a:hovered', 'hover'), null);
    assert.equal(force('.a:hover-x', 'hover'), null);
    assert.equal(force('.a:disabled-x', 'disabled'), null);
  });

  test('a state is read in any case', () => {
    assert.equal(force('.a:HOVER', 'hover'), `.a${is('hover')}`);
    assert.equal(force('.a:Focus-Visible', 'focus-visible'), `.a${is('focus-visible')}`);
  });

  test('a list is returned whole, with the states rewritten where they are', () => {
    assert.equal(force('.a:hover, .b', 'hover'), `.a${is('hover')}, .b`);
    assert.equal(
      force('.a:hover, .b:focus', 'hover', 'focus'),
      `.a${is('hover')}, .b${is('focus')}`,
    );
  });

  test('a state inside :is(), :where() and :has() is rewritten, as Radix writes it', () => {
    assert.equal(
      force('.rt-Button:where(.rt-variant-solid):where(:hover)', 'hover'),
      `.rt-Button:where(.rt-variant-solid):where(${is('hover')})`,
    );
    assert.equal(force(':is(:hover, :focus) > .x', 'hover'), `:is(${is('hover')}, :focus) > .x`);
    assert.equal(force('.card:has(:hover)', 'hover'), `.card:has(${is('hover')})`);
    assert.equal(
      force('.rt-reset:where(:disabled, [data-disabled])', 'disabled'),
      `.rt-reset:where(${is('disabled')}, [data-disabled])`,
    );
  });

  test('a state inside :not() is left alone: a clone cannot make the original stop matching', () => {
    assert.equal(force('.a:not(:hover)', 'hover'), null);
    assert.equal(force('.a:not(:is(:hover))', 'hover'), null);
    assert.equal(force('.a:not(.b:focus-visible)', 'focus-visible'), null);
    // The state outside it is still rewritten, and the one after it
    assert.equal(force('.a:not(:hover):hover', 'hover'), `.a:not(:hover)${is('hover')}`);
    assert.equal(force('.a:not(.b):hover', 'hover'), `.a:not(.b)${is('hover')}`);
    assert.equal(force('.a:hover:not(.b)', 'hover'), `.a${is('hover')}:not(.b)`);
    // A selector that holds :not() inside another function keeps its depth
    assert.equal(
      force(':is(.a:not(:hover), .b):hover', 'hover'),
      `:is(.a:not(:hover), .b)${is('hover')}`,
    );
  });

  test('strings, attribute selectors and escapes are not read as states', () => {
    assert.equal(force('[title=":hover"]', 'hover'), null);
    assert.equal(force("[data-x=':hover']:hover", 'hover'), `[data-x=':hover']${is('hover')}`);
    assert.equal(force('[data-x="a\\"]:hover"]', 'hover'), null);
    // A class named `a:hover` is written with an escape
    assert.equal(force('.a\\:hover', 'hover'), null);
    assert.equal(force('.sm\\:hover\\:flex:hover', 'hover'), `.sm\\:hover\\:flex${is('hover')}`);
    assert.equal(force('.a\\3a hover', 'hover'), null);
    assert.equal(force(':is(.a\\:hover)', 'hover'), null);
  });

  test('pseudo-elements and nesting keep their place', () => {
    assert.equal(force('.a:hover::before', 'hover'), `.a${is('hover')}::before`);
    assert.equal(force('&:hover', 'hover'), `&${is('hover')}`);
    assert.equal(force('& :focus-visible', 'focus-visible'), `& ${is('focus-visible')}`);
    assert.equal(force('.a::hover', 'hover'), null);
  });

  test('a state after a pseudo-element, or inside its parentheses, is left as it is (the mark cannot match there)', () => {
    for (const selector of [
      '.a::before:hover',
      '::part(label):hover',
      '.a::-webkit-scrollbar-thumb:hover',
      '::slotted(.b:hover)',
      '.a::part(x):hover:focus',
    ]) {
      assert.equal(force(selector, 'hover', 'focus'), null, selector);
    }
    // What is next to it in a list, or before it, is still rewritten
    assert.equal(
      force('.a::-webkit-scrollbar-thumb:hover, .b:hover', 'hover'),
      `.a::-webkit-scrollbar-thumb:hover, .b${is('hover')}`,
    );
    assert.equal(force('.a:hover::part(x)', 'hover'), `.a${is('hover')}::part(x)`);
    assert.equal(
      force('.a::part(x):hover > .b:hover', 'hover'),
      `.a::part(x):hover > .b${is('hover')}`,
    );
    // And what comes after the closing parenthesis keeps the state of its compound
    assert.equal(force('.a:not(.b)::before:hover', 'hover'), null);
  });

  test('a state that is written like a function is not a state', () => {
    assert.equal(force('.a:hover(x)', 'hover'), null);
  });

  test('nothing is rewritten for a state that is not in the list, whatever it is made of', () => {
    for (const bad of ['hover; }', '', 'HOVER', 'hover"]', 'constructor', '__proto__']) {
      assert.equal(force('.a:hover', bad), null, bad);
    }
    // A state with a bad name next to a good one does not change what the good one does
    assert.equal(force('.a:hover', 'x"]', 'hover'), `.a${is('hover')}`);
  });

  test('a selector over the limit, and one that is not balanced, give no clone and no error', () => {
    assert.equal(force(`.a${':hover'.repeat(400)}`, 'hover'), null);
    for (const text of [
      ')))',
      ':is(',
      ':not(',
      '[',
      '"',
      "'",
      '\\',
      ':',
      '::',
      ':hover(',
      ':not(:hover',
    ]) {
      assert.doesNotThrow(() => forceSelector(text, ['hover']), text);
    }
    assert.equal(force(':not(:hover', 'hover'), null);
  });

  test('a selector as long as is read stays small and quick, and a longer one is not read', () => {
    // 1,900 characters of states, the worst growth there is: each state is a few times longer
    const selector = `.a${':hover'.repeat(270)}`;
    assert.ok(selector.length < 2000);
    const started = performance.now();
    const out = force(selector, 'hover');
    assert.ok(performance.now() - started < 200);
    assert.ok(out !== null && out.length < selector.length * 7, String(out?.length));
    assert.equal(force(`.a${':hover'.repeat(400)}`, 'hover'), null);
  });

  test('what comes out for the inputs a stylesheet has is balanced', () => {
    const origin = [
      '.a:hover',
      '.a:hover, .b:focus',
      ':where(.a):where(:hover)',
      '.a:not(.b):hover > .c:active',
      'a[href]:focus-visible::after',
    ];
    for (const selector of origin) {
      const out = force(selector, ...PSEUDO_STATES);
      assert.ok(out, selector);
      // Brackets and parentheses balance
      let depth = 0;
      for (const char of out!.replace(/"[^"]*"/g, '')) {
        if (char === '(' || char === '[') depth++;
        if (char === ')' || char === ']') depth--;
        assert.ok(depth >= 0, out!);
      }
      assert.equal(depth, 0, out!);
    }
  });
});

describe('stripForceMark', () => {
  test('takes the mark out of a tag, wherever it is, and nothing else', () => {
    assert.equal(
      stripForceMark(
        '<a data-se-force="hover focus" href="/x">x<b data-se-force="hover">y</b></a>',
      ),
      '<a href="/x">x<b>y</b></a>',
    );
    assert.equal(
      stripForceMark('<a data-se-loc="s:1:1" title="data-se-force">x</a>'),
      '<a data-se-loc="s:1:1" title="data-se-force">x</a>',
    );
    assert.equal(stripForceMark(''), '');
  });
});

describe('the states', () => {
  test('the five of the plan, and the ones that an element has when something in it has them', () => {
    assert.deepEqual([...PSEUDO_STATES], ['hover', 'focus', 'focus-visible', 'active', 'disabled']);
    assert.deepEqual([...INHERITED_STATES], ['hover', 'active']);
    for (const state of PSEUDO_STATES) assert.ok(isPseudoState(state));
    for (const bad of ['Hover', 'visited', '', 'focus-within', null, undefined, 1, {}, []]) {
      assert.equal(isPseudoState(bad), false);
    }
  });

  test('normalizeStates keeps what is known, once, in a fixed order', () => {
    assert.deepEqual(normalizeStates(['active', 'hover', 'hover', 'nope', 3, null]), [
      'hover',
      'active',
    ]);
    assert.deepEqual(normalizeStates([]), []);
    for (const bad of [undefined, null, 'hover', { 0: 'hover', length: 1 }, 7]) {
      assert.deepEqual(normalizeStates(bad), []);
    }
  });

  test('normalizeStates reads only the first 64 entries of a long list', () => {
    let reads = 0;
    const counted = new Proxy(
      Array.from({ length: 100_000 }, () => 'hover'),
      {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    assert.deepEqual(normalizeStates(counted), ['hover']);
    assert.ok(reads > 0 && reads <= 64, String(reads));
  });

  test('normalizeStates reads a list that is too long or hostile without throwing', () => {
    assert.deepEqual(normalizeStates(Array.from({ length: 100_000 }, () => 'hover')), ['hover']);
    const { proxy, revoke } = Proxy.revocable([], {});
    revoke();
    assert.deepEqual(normalizeStates(proxy), []);
    const throwing = new Proxy(['hover'], {
      get() {
        throw new Error('no');
      },
    });
    assert.deepEqual(normalizeStates(throwing), []);
  });
});
