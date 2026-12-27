import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { matchableSelector, MAX_SELECTOR, nestSelector } from '../src/shared/rules.ts';

describe('the selector of what a rule is about', () => {
  test('a state that comes and goes is taken off: the element is there without it', () => {
    assert.equal(matchableSelector('.a:hover'), '.a');
    assert.equal(matchableSelector('.a:focus-visible'), '.a');
    assert.equal(matchableSelector('.a:focus-within:active'), '.a');
    assert.equal(matchableSelector('a:visited'), 'a');
    assert.equal(matchableSelector('.a:HOVER'), '.a');
  });

  test('a pseudo-element is taken off, in both spellings, with its arguments', () => {
    assert.equal(matchableSelector('.a::before'), '.a');
    assert.equal(matchableSelector('.a:after'), '.a');
    assert.equal(matchableSelector('.a::first-line'), '.a');
    assert.equal(matchableSelector('.a::part(label)'), '.a');
    assert.equal(matchableSelector('.a::slotted(.b:hover)'), '.a');
    assert.equal(matchableSelector('.a:hover::before'), '.a');
    assert.equal(matchableSelector('input::-webkit-slider-thumb'), 'input');
  });

  test('a compound that is only a state or a pseudo-element is any element', () => {
    assert.equal(matchableSelector('::before'), '*');
    assert.equal(matchableSelector(':hover'), '*');
    assert.equal(matchableSelector('.a > :hover'), '.a > *');
    assert.equal(matchableSelector('.a ::after'), '.a *');
    assert.equal(matchableSelector('.a, :hover'), '.a, *');
    assert.equal(matchableSelector(':is(.a, .b) ::before'), ':is(.a, .b) *');
  });

  test('a state that is a state of an element now is left alone', () => {
    assert.equal(matchableSelector('.a:disabled'), '.a:disabled');
    assert.equal(matchableSelector('.a:checked'), '.a:checked');
    assert.equal(matchableSelector('.a:not(:hover)'), '.a:not(:hover)');
    assert.equal(matchableSelector('.a:is(:hover, .b)'), '.a:is(:hover, .b)');
    assert.equal(matchableSelector('.a:nth-child(2n+1)'), '.a:nth-child(2n+1)');
  });

  test('`:scope` is the root of the document, as it is in a style sheet', () => {
    assert.equal(matchableSelector(':scope > .a'), ':root > .a');
    assert.equal(matchableSelector('.a:scope'), '.a:root');
    assert.equal(matchableSelector(':is(:scope, .b) .c'), ':is(:root, .b) .c');
    assert.equal(matchableSelector(':SCOPE:hover'), ':root');
    // Not another name, not a pseudo-element, not inside a string or an attribute selector
    assert.equal(matchableSelector('.a:scoped'), '.a:scoped');
    assert.equal(matchableSelector('.a::scope'), '.a');
    assert.equal(matchableSelector('[data-x=":scope"]'), '[data-x=":scope"]');
    assert.equal(matchableSelector('.a\\:scope'), '.a\\:scope');
  });

  test('strings, attribute selectors and escapes are never read as states', () => {
    assert.equal(matchableSelector('[data-x=":hover"]'), '[data-x=":hover"]');
    assert.equal(matchableSelector("[data-x='::before']:hover"), "[data-x='::before']");
    assert.equal(matchableSelector('.a\\:hover'), '.a\\:hover');
    assert.equal(matchableSelector('.a\\:hover:hover'), '.a\\:hover');
    assert.equal(matchableSelector('[title="a]b"]:active'), '[title="a]b"]');
    // A string among the arguments of a pseudo-class is not read either
    assert.equal(matchableSelector(':lang(":scope")'), ':lang(":scope")');
    assert.equal(matchableSelector(":is([a=':hover'], .b):hover"), ":is([a=':hover'], .b)");
  });

  test('a selector that is too long is not read, and nothing throws on odd text', () => {
    assert.equal(matchableSelector('a'.repeat(MAX_SELECTOR + 1)), undefined);
    assert.equal(matchableSelector('a'.repeat(MAX_SELECTOR))?.length, MAX_SELECTOR);
    for (const text of [
      '',
      ':',
      '::',
      '(',
      ')))',
      '[',
      '"',
      '\\',
      '.a::part(',
      '.a:hover(',
      ':is(:',
    ]) {
      assert.equal(typeof matchableSelector(text), 'string', text);
    }
  });
});

describe('a nested selector written out in full', () => {
  test('`&` is the parent', () => {
    assert.equal(nestSelector('.a', '& .b'), ':is(.a) .b');
    assert.equal(nestSelector('.a', '&:hover'), ':is(.a):hover');
    assert.equal(nestSelector('.a', '.b &'), '.b :is(.a)');
    assert.equal(nestSelector('.a', '& + &'), ':is(.a) + :is(.a)');
  });

  test('a part with no `&` is a descendant of the parent', () => {
    assert.equal(nestSelector('.a', '.b'), ':is(.a) .b');
    assert.equal(nestSelector('.a, .c', 'p'), ':is(.a, .c) p');
  });

  test('each part of a list is nested on its own', () => {
    assert.equal(nestSelector('.a', '.b, & .c'), ':is(.a) .b, :is(.a) .c');
    assert.equal(nestSelector('.a', ':is(.x, .y), &:hover'), ':is(.a) :is(.x, .y), :is(.a):hover');
  });

  test('an ampersand in a string or an attribute selector is not the parent', () => {
    assert.equal(nestSelector('.a', '[href*="a&b"]'), ':is(.a) [href*="a&b"]');
    assert.equal(nestSelector('.a', "& [title='&']"), ":is(.a) [title='&']");
    assert.equal(nestSelector('.a', '.b\\&c'), ':is(.a) .b\\&c');
    assert.equal(
      nestSelector('.a', '[title="a,b"], &:hover'),
      ':is(.a) [title="a,b"], :is(.a):hover',
    );
  });

  test('a parent that is itself written with `&` nests again from the outside in', () => {
    // `.a { & .b { &:hover {} } }`: the inner rule first with its parent, then that with the outer one
    const inner = nestSelector('& .b', '&:hover');
    assert.equal(inner, ':is(& .b):hover');
    assert.equal(nestSelector('.a', inner), ':is(:is(.a) .b):hover');
  });
});
