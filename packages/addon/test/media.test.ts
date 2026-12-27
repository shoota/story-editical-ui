import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  isEmptyMedia,
  isMediaValue,
  MAX_MEDIA_TEXT,
  MEDIA_FALSE,
  MEDIA_TRUE,
  type MediaEmulation,
  mediaKey,
  namedFeatures,
  normalizeMedia,
  parseMediaReport,
  rewriteMediaText,
} from '../src/shared/media.ts';

const T = MEDIA_TRUE;
const F = MEDIA_FALSE;
const dark: MediaEmulation = { scheme: 'dark' };
const light: MediaEmulation = { scheme: 'light' };

describe('the tests of a media feature that are answered', () => {
  test('a value test is true for the emulated value and false for the other', () => {
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark)', dark), T);
    assert.equal(rewriteMediaText('(prefers-color-scheme: light)', dark), F);
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark)', light), F);
    assert.equal(rewriteMediaText('(prefers-reduced-motion: reduce)', { motion: 'reduce' }), T);
    assert.equal(
      rewriteMediaText('(prefers-reduced-motion: no-preference)', { motion: 'reduce' }),
      F,
    );
    assert.equal(rewriteMediaText('(forced-colors: active)', { forced: 'active' }), T);
    assert.equal(rewriteMediaText('(forced-colors: none)', { forced: 'active' }), F);
    assert.equal(rewriteMediaText('(forced-colors: none)', { forced: 'none' }), T);
  });

  test('a test with no value is as the browser reads it: `reduce` and `active` are true, a scheme always is', () => {
    assert.equal(rewriteMediaText('(prefers-color-scheme)', dark), T);
    assert.equal(rewriteMediaText('(prefers-color-scheme)', light), T);
    assert.equal(rewriteMediaText('(prefers-reduced-motion)', { motion: 'reduce' }), T);
    assert.equal(rewriteMediaText('(prefers-reduced-motion)', { motion: 'no-preference' }), F);
    assert.equal(rewriteMediaText('(forced-colors)', { forced: 'active' }), T);
    assert.equal(rewriteMediaText('(forced-colors)', { forced: 'none' }), F);
  });

  test('case and spaces do not matter, the way the browser reads them', () => {
    assert.equal(rewriteMediaText('(PREFERS-COLOR-SCHEME:DARK)', dark), T);
    assert.equal(rewriteMediaText('(  prefers-color-scheme  :  Dark  )', dark), T);
    assert.equal(rewriteMediaText('(\tprefers-color-scheme:\nlight)', dark), F);
  });

  test('the rest of the query stays as it is, in `and`, `or`, `not` and lists', () => {
    assert.equal(
      rewriteMediaText('screen and (prefers-color-scheme: dark) and (min-width: 600px)', dark),
      `screen and ${T} and (min-width: 600px)`,
    );
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark), print', light), `${F}, print`);
    assert.equal(rewriteMediaText('not (prefers-color-scheme: dark)', dark), `not ${T}`);
    assert.equal(
      rewriteMediaText('((prefers-color-scheme: dark) or (prefers-reduced-motion: reduce))', {
        scheme: 'light',
        motion: 'reduce',
      }),
      `(${F} or ${T})`,
    );
    // Two features in one query, one of them not emulated
    assert.equal(
      rewriteMediaText('(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)', dark),
      `${T} and (prefers-reduced-motion: reduce)`,
    );
  });

  test('a feature that is not emulated, another feature and a value it does not have are left as written', () => {
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark)', { motion: 'reduce' }), undefined);
    assert.equal(rewriteMediaText('(min-width: 600px)', dark), undefined);
    assert.equal(rewriteMediaText('(width >= 600px)', dark), undefined);
    assert.equal(rewriteMediaText('(prefers-color-scheme: banana)', dark), undefined);
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark light)', dark), undefined);
    assert.equal(rewriteMediaText('(prefers-color-scheme = dark)', dark), undefined);
    assert.equal(rewriteMediaText('(prefers-contrast: more)', dark), undefined);
    assert.equal(rewriteMediaText('print', dark), undefined);
    assert.equal(rewriteMediaText('', dark), undefined);
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark)', {}), undefined);
  });

  test('only a pair with no other pair in it is a test', () => {
    // The outer pair of `((prefers-color-scheme: dark))` is a group, not a test
    assert.equal(rewriteMediaText('((prefers-color-scheme: dark))', dark), `(${T})`);
    assert.equal(rewriteMediaText('(not (prefers-color-scheme: dark))', dark), `(not ${T})`);
    assert.equal(rewriteMediaText('(prefers-color-scheme: dark', dark), undefined);
    assert.equal(rewriteMediaText('prefers-color-scheme: dark)', dark), undefined);
    assert.equal(rewriteMediaText(')(prefers-color-scheme: dark)(', dark), `)${T}(`);
  });

  test('a name of an object that is not a feature is no feature', () => {
    assert.equal(rewriteMediaText('(__proto__: dark)', dark), undefined);
    assert.equal(rewriteMediaText('(constructor)', dark), undefined);
    assert.equal(rewriteMediaText('(toString: dark)', dark), undefined);
  });

  test('a long text is not read', () => {
    const long = `(prefers-color-scheme: dark)${' and (min-width: 1px)'.repeat(200)}`;
    assert.ok(long.length > MAX_MEDIA_TEXT);
    assert.equal(rewriteMediaText(long, dark), undefined);
  });

  test('a hostile text that is within the limit is read, and read right', () => {
    // 900 parentheses open, the test, 900 closed: only the test is replaced, whatever it is wrapped in
    const deep = `${'('.repeat(900)}(prefers-color-scheme: dark)${')'.repeat(900)}`;
    assert.ok(deep.length <= MAX_MEDIA_TEXT);
    assert.equal(rewriteMediaText(deep, dark), `${'('.repeat(900)}${T}${')'.repeat(900)}`);
    const spaces = `(${' '.repeat(MAX_MEDIA_TEXT - 40)}prefers-color-scheme: dark)`;
    assert.equal(rewriteMediaText(spaces, dark), T);
    const many = '(prefers-color-scheme: dark),'.repeat(60);
    assert.equal(rewriteMediaText(many, dark), `${T},`.repeat(60));
  });

  test('case is folded as the browser folds it: A to Z only', () => {
    assert.equal(rewriteMediaText('(Prefers-Color-Scheme: DARK)', dark), T);
    // The Kelvin sign is no `k`: this is not the feature, and not a value of it
    assert.equal(rewriteMediaText('(prefers-color-scheme: dar\u212A)', dark), undefined);
  });
});

describe('which features a media query names', () => {
  test('in any case, in a query of any length', () => {
    assert.deepEqual(namedFeatures('(prefers-color-scheme: dark)'), ['scheme']);
    assert.deepEqual(namedFeatures('(PREFERS-REDUCED-MOTION)'), ['motion']);
    assert.deepEqual(namedFeatures('(forced-colors: active) and (prefers-color-scheme)').sort(), [
      'forced',
      'scheme',
    ]);
    assert.deepEqual(namedFeatures('(min-width: 600px)'), []);
    assert.deepEqual(namedFeatures(`${' '.repeat(MAX_MEDIA_TEXT)}(forced-colors)`), ['forced']);
  });
});

describe('what comes over the channel as an emulation', () => {
  test('the known keys with a known value are kept, in nothing else', () => {
    assert.deepEqual(normalizeMedia({ scheme: 'dark', motion: 'reduce', forced: 'active' }), {
      scheme: 'dark',
      motion: 'reduce',
      forced: 'active',
    });
    assert.deepEqual(normalizeMedia({ scheme: 'dark', motion: 'banana', extra: 1 }), {
      scheme: 'dark',
    });
    assert.deepEqual(normalizeMedia({ scheme: ['dark'] }), {});
    assert.deepEqual(normalizeMedia({ scheme: 'DARK' }), {});
    assert.deepEqual(normalizeMedia({}), {});
  });

  test('anything that is not an object is nothing', () => {
    for (const input of [undefined, null, 'dark', 1, true, [], ['scheme']]) {
      assert.deepEqual(normalizeMedia(input), {});
    }
  });

  test('names of an object are no keys, and a getter that throws is nothing', () => {
    const inherited = Object.create({ scheme: 'dark' });
    assert.deepEqual(normalizeMedia(inherited), {});
    // A request that came over the channel has `__proto__` as an own key of its own: it is no setting
    const forged = JSON.parse('{"__proto__": {"scheme": "dark"}, "motion": "reduce"}');
    assert.ok(Object.prototype.hasOwnProperty.call(forged, '__proto__'));
    assert.deepEqual(normalizeMedia(forged), { motion: 'reduce' });
    const hostile = {
      get scheme(): string {
        throw new Error('no');
      },
    };
    assert.deepEqual(normalizeMedia(hostile), {});
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    assert.deepEqual(normalizeMedia(revoked.proxy), {});
  });

  test('keys, values and an empty emulation', () => {
    assert.ok(isMediaValue('motion', 'reduce'));
    assert.ok(!isMediaValue('motion', 'dark'));
    assert.ok(!isMediaValue('motion', undefined));
    assert.ok(!isMediaValue('scheme', ['dark']));
    assert.ok(isEmptyMedia({}));
    assert.ok(!isEmptyMedia({ forced: 'none' }));
    // The same emulation reads the same, however its keys were written; another emulation reads another
    assert.equal(
      mediaKey({ scheme: 'dark', motion: 'reduce' }),
      mediaKey({ motion: 'reduce', scheme: 'dark' }),
    );
    assert.notEqual(mediaKey({ scheme: 'dark' }), mediaKey({ motion: 'reduce' }));
    assert.notEqual(mediaKey({ scheme: 'dark' }), mediaKey({ scheme: 'light' }));
    assert.notEqual(mediaKey({}), mediaKey({ forced: 'none' }));
  });
});

describe('the report that the preview sends', () => {
  const good = {
    emulation: { scheme: 'dark' },
    real: { scheme: 'light', motion: 'no-preference', forced: 'none' },
    named: { scheme: 3, motion: 0, forced: 1 },
    changed: 2,
    skipped: 0,
    unreadable: 1,
    tooDeep: 0,
  };

  test('a good report is read as it is', () => {
    assert.deepEqual(parseMediaReport(good), good);
  });

  test('an emulation in it is read like one from the channel', () => {
    const read = parseMediaReport({ ...good, emulation: { scheme: 'banana', motion: 'reduce' } });
    assert.deepEqual(read?.emulation, { motion: 'reduce' });
    assert.deepEqual(parseMediaReport({ ...good, emulation: 'x' })?.emulation, {});
  });

  test('a wrong or missing field makes it no report', () => {
    for (const bad of [
      { ...good, real: { ...good.real, scheme: 'dim' } },
      { ...good, real: { scheme: 'light', motion: 'no-preference' } },
      { ...good, real: undefined },
      { ...good, named: { ...good.named, scheme: -1 } },
      { ...good, named: { ...good.named, motion: 1.5 } },
      { ...good, named: { ...good.named, forced: '1' } },
      { ...good, named: { scheme: 1, motion: 1 } },
      { ...good, changed: -1 },
      { ...good, changed: 1e12 },
      { ...good, skipped: undefined },
      { ...good, unreadable: '1' },
      { ...good, tooDeep: null },
    ]) {
      assert.equal(parseMediaReport(bad), undefined, JSON.stringify(bad));
    }
    for (const bad of [undefined, null, 'report', 1, [], [good]]) {
      assert.equal(parseMediaReport(bad), undefined);
    }
  });

  test('inherited fields and throwing getters are no report', () => {
    assert.equal(
      parseMediaReport({ ...good, real: Object.create(good.real), named: good.named }),
      undefined,
    );
    assert.equal(
      parseMediaReport({ ...good, named: Object.create(good.named), real: good.real }),
      undefined,
    );
    const hostile = {
      ...good,
      get changed(): number {
        throw new Error('no');
      },
    };
    assert.equal(parseMediaReport(hostile), undefined);
  });
});
