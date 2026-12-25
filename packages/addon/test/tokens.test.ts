import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  classifyValue,
  clip,
  isTokenName,
  parseTokenReference,
  tokenFits,
  tokenReference,
  tokenTypesFor,
} from '../src/shared/tokens.ts';

// A stand-in for the browser's `CSS.supports`: it only knows the shapes used in these tests
const supports = (property: string, value: string) => {
  const color = /^(#[0-9a-f]{3,8}|rgb[a]?\(.*\)|oklch\(.*\)|red|blue|transparent|currentcolor)$/i;
  const length = /^(-?[\d.]+(px|rem|em|%)|calc\(.*\)|0)$/;
  const shadow = /^(-?[\d.]+(px)?\s+){1,3}[^;]*$/;
  if (property === 'color') return color.test(value);
  if (property === 'width') return length.test(value) || value === 'auto';
  if (property === 'box-shadow') return value === 'none' || shadow.test(value);
  if (property === 'font-family') return !/^[\d.]/.test(value);
  return false;
};
const classify = (name: string, value: string, syntax?: string) =>
  classifyValue({ name, value, syntax }, supports);

describe('token names and references', () => {
  test('isTokenName accepts custom properties only', () => {
    for (const ok of ['--a', '--color-primary', '--_x', '--Space-2', `--${'a'.repeat(80)}`]) {
      assert.ok(isTokenName(ok), ok);
    }
    for (const bad of [
      'color',
      '-x',
      '--',
      '--1a',
      '--a b',
      '--a;b',
      'var(--a)',
      `--${'a'.repeat(81)}`,
    ]) {
      assert.ok(!isTokenName(bad), bad);
    }
  });

  test('tokenReference and parseTokenReference round-trip', () => {
    assert.equal(tokenReference('--space-2'), 'var(--space-2)');
    assert.equal(parseTokenReference('var(--space-2)'), '--space-2');
    assert.equal(parseTokenReference(' var( --space-2 , 8px ) '), '--space-2');
  });

  test('parseTokenReference rejects anything that is not exactly one reference', () => {
    for (const bad of [
      'calc(var(--a) * 2)',
      'var(--a) var(--b)',
      'var(--a',
      'var(a)',
      'var(--a, var(--b))',
      '8px',
      '',
    ]) {
      assert.equal(parseTokenReference(bad), undefined, bad);
    }
  });

  test('clip shortens long text', () => {
    assert.equal(clip('abc', 5), 'abc');
    assert.equal(clip('abcdef', 5), 'abcd…');
  });
});

describe('classifyValue', () => {
  test('uses the registered syntax first', () => {
    assert.equal(classify('--x', 'red', '<length>'), 'length');
    assert.equal(classify('--x', '1', '<color>'), 'color');
    assert.equal(classify('--x', '0', '<number>'), 'number');
    assert.equal(classify('--x', '1s', '<time>'), 'duration');
  });

  test('sorts values into types by what the browser accepts', () => {
    assert.equal(classify('--a', '#3b82f6'), 'color');
    assert.equal(classify('--a', 'rgb(0 0 0 / .2)'), 'color');
    assert.equal(classify('--a', '8px'), 'length');
    assert.equal(classify('--a', '0.5rem'), 'length');
    assert.equal(classify('--a', 'calc(1rem + 2px)'), 'length');
    assert.equal(classify('--a', '400'), 'number');
    assert.equal(classify('--a', '150ms'), 'duration');
    assert.equal(classify('--a', '0 1px 2px rgb(0 0 0 / .2)'), 'shadow');
  });

  test('fonts need a hint, because a single word is valid for many properties', () => {
    assert.equal(classify('--a', 'Inter, sans-serif'), 'font');
    assert.equal(classify('--a', 'system-ui'), 'font');
    assert.equal(classify('--font-body', 'Inter'), 'font');
    assert.equal(classify('--align', 'center'), 'other');
  });

  test('empty values and CSS-wide keywords are other', () => {
    for (const value of ['', '  ', 'inherit', 'initial', 'unset']) {
      assert.equal(classify('--a', value), 'other', value);
    }
  });
});

describe('which tokens fit which property', () => {
  test('tokenTypesFor', () => {
    assert.deepEqual(tokenTypesFor('backgroundColor'), ['color']);
    assert.deepEqual(tokenTypesFor('borderColor'), ['color']);
    assert.deepEqual(tokenTypesFor('paddingLeft'), ['length']);
    assert.deepEqual(tokenTypesFor('rowGap'), ['length']);
    assert.deepEqual(tokenTypesFor('borderRadius'), ['length']);
    assert.deepEqual(tokenTypesFor('maxWidth'), ['length']);
    assert.deepEqual(tokenTypesFor('boxShadow'), ['shadow']);
    assert.deepEqual(tokenTypesFor('fontFamily'), ['font']);
    assert.deepEqual(tokenTypesFor('fontWeight'), ['number']);
    assert.deepEqual(tokenTypesFor('lineHeight'), ['number', 'length']);
    assert.equal(tokenTypesFor('cursor'), 'any');
  });

  test('tokenFits', () => {
    assert.ok(tokenFits({ type: 'color', value: '#fff' }, ['color']));
    assert.ok(!tokenFits({ type: 'length', value: '8px' }, ['color']));
    assert.ok(tokenFits({ type: 'length', value: '8px' }, 'any'));
    // A plain 0 is a number to the browser but fits where a length is wanted
    assert.ok(tokenFits({ type: 'number', value: '0' }, ['length']));
    assert.ok(!tokenFits({ type: 'number', value: '2' }, ['length']));
  });
});
