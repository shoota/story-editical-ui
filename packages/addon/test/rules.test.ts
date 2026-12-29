import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  matchableNested,
  matchableSelector,
  MAX_SELECTOR,
  nestSelector,
} from '../src/shared/rules.ts';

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

  test('a pseudo-element that only some elements have is about those, when it stands alone', () => {
    assert.equal(matchableSelector('::file-selector-button'), 'input[type="file" i]');
    assert.equal(matchableSelector('::-webkit-file-upload-button'), 'input[type="file" i]');
    assert.equal(matchableSelector('::placeholder'), ':is(input, textarea)');
    assert.equal(matchableSelector('::-moz-placeholder'), ':is(input, textarea)');
    assert.equal(matchableSelector('::backdrop'), ':is(dialog, [popover])');
    assert.equal(matchableSelector('.form ::placeholder'), '.form :is(input, textarea)');
    assert.equal(
      matchableSelector('*, ::after, ::backdrop, ::file-selector-button'),
      '*, *, :is(dialog, [popover]), input[type="file" i]',
    );
    // The parts of the fields that Chromium and Firefox draw, which a reset writes on their own
    const date =
      'input:is([type="date" i], [type="time" i], [type="datetime-local" i], [type="month" i], [type="week" i])';
    for (const name of [
      '-webkit-datetime-edit',
      '-webkit-datetime-edit-fields-wrapper',
      '-webkit-datetime-edit-year-field',
      '-webkit-date-and-time-value',
      '-webkit-calendar-picker-indicator',
    ]) {
      assert.equal(matchableSelector(`::${name}`), date, name);
    }
    assert.equal(matchableSelector('::-webkit-inner-spin-button'), 'input[type="number" i]');
    assert.equal(matchableSelector('::-webkit-outer-spin-button'), 'input[type="number" i]');
    assert.equal(matchableSelector('::-webkit-search-decoration'), 'input[type="search" i]');
    assert.equal(matchableSelector('::-webkit-search-cancel-button'), 'input[type="search" i]');
    assert.equal(matchableSelector('::-webkit-slider-thumb'), 'input[type="range" i]');
    assert.equal(matchableSelector('::-moz-range-track'), 'input[type="range" i]');
    assert.equal(matchableSelector('::-webkit-color-swatch-wrapper'), 'input[type="color" i]');
    assert.equal(matchableSelector('::-moz-color-swatch'), 'input[type="color" i]');
    assert.equal(matchableSelector('::-webkit-progress-value'), 'progress');
    assert.equal(matchableSelector('::-moz-progress-bar'), 'progress');
    assert.equal(matchableSelector('::-webkit-meter-optimum-value'), 'meter');
    assert.equal(matchableSelector('::-webkit-details-marker'), 'summary');
    // Written in capitals, as a selector may be
    assert.equal(matchableSelector('::PLACEHOLDER'), ':is(input, textarea)');
    // A name that an object has (`constructor`) is a pseudo-element name like another: any element
    assert.equal(matchableSelector('::constructor'), '*');
    assert.equal(matchableSelector('::hasownproperty'), '*');
    // The scrollbar is any element's, and a name that is not known stays any element
    assert.equal(matchableSelector('::-webkit-scrollbar'), '*');
    assert.equal(matchableSelector('::-webkit-unknown-thing'), '*');
    // With an element in front it is that element, as before
    assert.equal(matchableSelector('input::placeholder'), 'input');
    assert.equal(matchableSelector('.a::file-selector-button'), '.a');
    // One colon is not the pseudo-element, and the others stay any element
    assert.equal(matchableSelector('::marker'), '*');
    assert.equal(matchableSelector('::selection'), '*');
    assert.equal(matchableSelector(':placeholder-shown'), ':placeholder-shown');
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

describe('the selector of a rule written inside other rules', () => {
  test('a rule that is not nested is read as it is', () => {
    assert.equal(matchableNested(['.a:hover']), '.a');
    assert.equal(matchableNested([]), '');
  });

  test('a state or a pseudo-element of an outer rule does not keep the inner rule from matching', () => {
    // `.a:hover { .b { } }`: the `.b` inside an `.a`, not only while the `.a` is hovered
    assert.equal(matchableNested(['.a:hover', '.b']), ':is(.a) .b');
    assert.equal(matchableNested(['.a::before', '.b']), ':is(.a) .b');
    // `.a { &:hover { .b { } } }`
    assert.equal(matchableNested(['.a', '&:hover', '.b']), ':is(:is(.a)) .b');
    assert.equal(
      matchableNested(['.a', '&:hover', '&:focus-visible .b:active']),
      ':is(:is(.a)) .b',
    );
  });

  test('a state of the rule itself is taken off as for any rule', () => {
    assert.equal(matchableNested(['.a', '.b:hover']), ':is(.a) .b');
    assert.equal(matchableNested(['.a', '& > .b::after']), ':is(.a) > .b');
  });

  test('a state inside parentheses is left as it is, at any depth', () => {
    assert.equal(matchableNested(['.a:not(:hover)', '.b']), ':is(.a:not(:hover)) .b');
  });

  test('lists are nested part by part, and one that grows past the limit is not read', () => {
    assert.equal(matchableNested(['.a, .b', '&:hover']), ':is(.a, .b)');
    let selectors = ['.a'];
    // Each level writes the parent three times: the selector outgrows the limit within a few levels
    for (let i = 0; i < 12; i++) selectors = [...selectors, '& &, & &, & &'];
    assert.equal(matchableNested(selectors), undefined);
  });

  test('a selector that is too long is not read, whether it is the outer one or the inner one', () => {
    assert.equal(matchableNested(['.a'.repeat(1500), '.b']), undefined);
    assert.equal(matchableNested(['.a', '.b'.repeat(1500)]), undefined);
    assert.equal(matchableNested(['.a'.repeat(1500)]), undefined);
  });

  test('an inner selector with a great many `&` is turned down before it is written out', () => {
    // Written out it would be 200,000 copies of a 1,500-character parent
    const started = performance.now();
    assert.equal(matchableNested(['.a'.repeat(700), '&'.repeat(200_000)]), undefined);
    assert.ok(performance.now() - started < 100, 'not written out');
  });
});
