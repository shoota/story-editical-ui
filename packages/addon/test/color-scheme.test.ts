import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { showsOwnCanvas, usedScheme } from '../src/shared/color-scheme.ts';

describe('usedScheme', () => {
  test('normal and light are light, dark is dark', () => {
    assert.equal(usedScheme('normal', false), 'light');
    assert.equal(usedScheme('normal', true), 'light');
    assert.equal(usedScheme('light', true), 'light');
    assert.equal(usedScheme('dark', false), 'dark');
  });
  test('a list that offers both takes the system choice, in either order', () => {
    assert.equal(usedScheme('light dark', true), 'dark');
    assert.equal(usedScheme('light dark', false), 'light');
    assert.equal(usedScheme('dark light', true), 'dark');
    assert.equal(usedScheme('dark light', false), 'light');
  });
  test('only forces one, and case and spaces do not matter', () => {
    assert.equal(usedScheme('only dark', false), 'dark');
    assert.equal(usedScheme('only light', true), 'light');
    assert.equal(usedScheme('  DARK  ', false), 'dark');
    assert.equal(usedScheme('', true), 'light');
  });
  test('a value that names neither is light', () => {
    assert.equal(usedScheme('sepia', true), 'light');
  });
});

describe('showsOwnCanvas', () => {
  test('only when the page and the frame differ', () => {
    assert.equal(showsOwnCanvas('dark', 'light'), true);
    assert.equal(showsOwnCanvas('light', 'dark'), true);
    assert.equal(showsOwnCanvas('dark', 'dark'), false);
    assert.equal(showsOwnCanvas('light', 'light'), false);
  });
});
