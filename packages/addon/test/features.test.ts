import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { defaultFeatures, FEATURE_DEFS, resolveFeatures } from '../src/shared/features.ts';

describe('resolveFeatures', () => {
  test('core features are on and optional ones are off by default', () => {
    const { features, warnings } = resolveFeatures(undefined);
    assert.deepEqual(warnings, []);
    for (const [id, def] of Object.entries(FEATURE_DEFS)) {
      assert.equal(features[id as keyof typeof features], def.core, id);
    }
    assert.deepEqual(features, defaultFeatures());
  });

  test('a core feature can be switched off', () => {
    const { features, warnings } = resolveFeatures({ tokens: false });
    assert.equal(features.tokens, false);
    assert.deepEqual(warnings, []);
  });

  test('an optional feature is off until it is listed', () => {
    assert.equal(defaultFeatures().pseudoStates, false);
    const { features, warnings } = resolveFeatures({ pseudoStates: true });
    assert.equal(features.pseudoStates, true);
    assert.deepEqual(warnings, []);
    // Nothing else changes with it
    assert.deepEqual({ ...features, pseudoStates: false }, defaultFeatures());
    // A value that is not a boolean does not turn it on
    for (const bad of ['true', 1, {}, null]) {
      const answer = resolveFeatures({ pseudoStates: bad });
      assert.equal(answer.features.pseudoStates, false, String(bad));
      assert.equal(answer.warnings.length, 1, String(bad));
    }
  });

  test('every optional feature is off by default, is turned on by name, and nothing else moves with it', () => {
    for (const name of ['pseudoStates', 'contrast'] as const) {
      assert.equal(defaultFeatures()[name], false, name);
      const { features, warnings } = resolveFeatures({ [name]: true });
      assert.equal(features[name], true, name);
      assert.deepEqual(warnings, [], name);
      assert.deepEqual({ ...features, [name]: false }, defaultFeatures(), name);
      for (const bad of ['true', 1, {}, null]) {
        assert.equal(
          resolveFeatures({ [name]: bad }).features[name],
          false,
          `${name} ${String(bad)}`,
        );
      }
    }
  });

  test('unknown names and non-boolean values warn and change nothing', () => {
    const { features, warnings } = resolveFeatures({ tokenz: true, tokens: 'no' });
    assert.deepEqual(features, defaultFeatures());
    assert.equal(warnings.length, 2);
    assert.match(warnings[0]!, /Unknown feature "tokenz"/);
    assert.match(warnings[1]!, /"tokens" must be true or false/);
  });

  test('a value that is not an object is reported', () => {
    for (const bad of ['tokens', 1, true, ['tokens']]) {
      const { features, warnings } = resolveFeatures(bad);
      assert.deepEqual(features, defaultFeatures());
      assert.equal(warnings.length, 1, String(bad));
    }
  });

  test('inherited property names are not treated as features', () => {
    const { warnings } = resolveFeatures(JSON.parse('{"constructor": true, "__proto__": true}'));
    assert.equal(warnings.length, 2);
  });
});
