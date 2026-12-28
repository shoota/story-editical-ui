import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import {
  appendFile,
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  MAX_TOKENS_FILE_BYTES,
  readTokensJson,
  readUpTo,
  tokensJsonReader,
} from '../src/node/tokens-json.ts';
import { StoryEditorError } from '../src/node/story-file.ts';
import { defaultFeatures, resolveFeatures } from '../src/shared/features.ts';
import type { Token } from '../src/shared/tokens.ts';
import {
  describeTokens,
  groupLabel,
  headingAbove,
  MAX_JSON_DEPTH,
  MAX_JSON_GROUPS,
  MAX_JSON_NODES,
  MAX_JSON_TOKENS,
  parseDtcg,
  parseTokensJson,
  plainText,
  resolveTokensOptions,
  type TokensJsonMeta,
  tokenTypeOf,
} from '../src/shared/tokens-json.ts';

// The shapes of the first four tests are those of the examples in the text of the Design Tokens
// Format Module 2025.10 (Examples 11, 12, 20 and 24), written down here so that the parser is
// checked against something that was not written to fit it. A file in the format is written with
// `JSON.parse`, as the server does, so that a key such as `__proto__` is an ordinary one

const names = (meta: TokensJsonMeta) => meta.tokens.map((token) => token.name);
const byName = (meta: TokensJsonMeta, name: string) => meta.tokens.find((t) => t.name === name);

describe('tokens file: the format', () => {
  test('a group $type reaches the tokens in it, at any depth, and a token can have its own', () => {
    // Example 12
    const meta = parseDtcg({
      color: {
        $type: 'color',
        primary: { $value: { colorSpace: 'srgb', components: [0, 0.4, 0.8], hex: '#0066cc' } },
        secondary: { $value: { colorSpace: 'srgb', components: [0.4, 0.6, 1], hex: '#6699ff' } },
        semantic: {
          success: { $value: { colorSpace: 'srgb', components: [0, 0.8, 0.4], hex: '#00cc66' } },
          warning: { $type: 'gradient', $value: [{ color: {}, position: 0 }] },
        },
      },
    });
    assert.deepEqual(names(meta), [
      '--color-primary',
      '--color-secondary',
      '--color-semantic-success',
      '--color-semantic-warning',
    ]);
    assert.equal(byName(meta, '--color-primary')?.dtcgType, 'color');
    assert.equal(byName(meta, '--color-semantic-success')?.dtcgType, 'color');
    assert.equal(byName(meta, '--color-semantic-warning')?.dtcgType, 'gradient');
    assert.deepEqual(byName(meta, '--color-semantic-success')?.group, ['color', 'semantic']);
    assert.deepEqual(byName(meta, '--color-primary')?.group, ['color']);
    assert.equal(meta.skipped, 0);
  });

  test('a group description is kept with its path, and $root is the token of the group', () => {
    // Examples 11 and 24
    const meta = parseDtcg({
      spacing: {
        $type: 'dimension',
        $description: 'Base spacing scale',
        $root: { $value: { value: 16, unit: 'px' } },
        small: { $value: { value: 8, unit: 'px' }, $description: 'Small' },
        large: { $value: { value: 32, unit: 'px' } },
      },
    });
    assert.deepEqual(names(meta), ['--spacing', '--spacing-small', '--spacing-large']);
    assert.deepEqual(meta.groups, [{ path: ['spacing'], description: 'Base spacing scale' }]);
    // The token of a group is in that group (a heading above it says which)
    assert.deepEqual(byName(meta, '--spacing')?.group, ['spacing']);
    assert.deepEqual(byName(meta, '--spacing-small')?.group, ['spacing']);
    assert.equal(byName(meta, '--spacing-small')?.description, 'Small');
    assert.equal(byName(meta, '--spacing-large')?.dtcgType, 'dimension');
  });

  test('a token that is an alias has the type of the token it points at', () => {
    // Example 20 has no types: the alias has none either
    assert.equal(
      byName(parseDtcg({ base: { $value: 1 }, alias: { $value: '{base}' } }), '--alias')?.dtcgType,
      undefined,
    );
    const meta = parseDtcg({
      color: { brand: { $type: 'color', $value: '#06c' } },
      accent: { $value: '{color.brand}' },
      more: { $value: '{accent}' },
    });
    assert.equal(byName(meta, '--accent')?.dtcgType, 'color');
    assert.equal(byName(meta, '--more')?.dtcgType, 'color');
  });

  test('the type comes from the token, then the token it points at, then the closest group', () => {
    const meta = parseDtcg({
      $type: 'number',
      size: {
        $type: 'dimension',
        own: { $type: 'color', $value: '{size.other}' },
        other: { $type: 'duration', $value: 1 },
        viaAlias: { $value: '{size.other}' },
        viaGroup: { $value: 4 },
        brokenAlias: { $value: '{size.nothing}' },
      },
      top: { $value: 1 },
    });
    assert.equal(byName(meta, '--size-own')?.dtcgType, 'color');
    assert.equal(byName(meta, '--size-viaAlias')?.dtcgType, 'duration');
    assert.equal(byName(meta, '--size-viaGroup')?.dtcgType, 'dimension');
    assert.equal(byName(meta, '--size-brokenAlias')?.dtcgType, 'dimension');
    assert.equal(byName(meta, '--top')?.dtcgType, 'number');
  });

  test('aliases in a loop, or to a group, give the type of the group and do not hang', () => {
    const meta = parseDtcg({
      g: { $type: 'color', a: { $value: '{g.b}' }, b: { $value: '{g.a}' }, c: { $value: '{g}' } },
    });
    assert.equal(byName(meta, '--g-a')?.dtcgType, 'color');
    assert.equal(byName(meta, '--g-b')?.dtcgType, 'color');
    assert.equal(byName(meta, '--g-c')?.dtcgType, 'color');
    // A chain longer than the steps that are followed ends in the group's type as well
    const chain: Record<string, unknown> = { end: { $type: 'duration', $value: 1 } };
    for (let i = 0; i < 40; i++)
      chain[`l${i}`] = { $value: `{c.${i === 0 ? 'end' : `l${i - 1}`}}` };
    const long = parseDtcg({ c: { $type: 'color', ...chain } });
    assert.equal(byName(long, '--c-l0')?.dtcgType, 'duration');
    assert.equal(byName(long, '--c-l39')?.dtcgType, 'color');
  });

  test('only a whole value that is a reference is an alias', () => {
    const meta = parseDtcg({
      $type: 'shadow',
      a: { $type: 'color', $value: '#000' },
      b: { $value: '0 0 {a} 1px' },
      c: { $value: { $ref: '#/a/$value' } },
    });
    assert.equal(byName(meta, '--b')?.dtcgType, 'shadow');
    assert.equal(byName(meta, '--c')?.dtcgType, 'shadow');
  });

  test('a token written with $ref in place of $value is a token, and has the type of its target', () => {
    // Examples 21 and 32 of the format: `{ "$ref": "#/base" }` and `{ "$ref": "#/colors/blue/$value", "$type": "color" }`
    const meta = parseDtcg({
      base: { $type: 'dimension', $value: { value: 1, unit: 'px' } },
      alias: { $ref: '#/base' },
      colors: { blue: { $type: 'color', $value: '#00f' } },
      semantic: {
        primary: { $ref: '#/colors/blue/$value', $description: 'Primary' },
        own: { $ref: '#/colors/blue/$value', $type: 'number' },
        part: { $ref: '#/colors/blue/$value/components/0' },
        escaped: { $ref: '#/a~1b/c~0d' },
        badStart: { $ref: 'xxcolors/blue' },
        gone: { $ref: '#/nothing/here' },
        notPointer: { $ref: 'colors.blue' },
      },
      'a/b': { 'c~d': { $type: 'duration', $value: 1 } },
    });
    assert.deepEqual(names(meta), [
      '--base',
      '--alias',
      '--colors-blue',
      '--semantic-primary',
      '--semantic-own',
      '--semantic-part',
      '--semantic-escaped',
      '--semantic-badStart',
      '--semantic-gone',
      '--semantic-notPointer',
    ]);
    assert.equal(byName(meta, '--alias')?.dtcgType, 'dimension');
    assert.equal(byName(meta, '--semantic-primary')?.dtcgType, 'color');
    assert.equal(byName(meta, '--semantic-primary')?.description, 'Primary');
    assert.equal(byName(meta, '--semantic-own')?.dtcgType, 'number');
    assert.equal(byName(meta, '--semantic-part')?.dtcgType, 'color');
    // `~1` is a slash and `~0` a tilde in a name of the pointer: the target is the token 'a/b' > 'c~d'
    assert.equal(byName(meta, '--semantic-escaped')?.dtcgType, 'duration');
    assert.equal(byName(meta, '--semantic-gone')?.dtcgType, undefined);
    assert.equal(byName(meta, '--semantic-notPointer')?.dtcgType, undefined);
    // A text that does not start with `#/` is not a pointer, whatever follows its first two characters
    assert.equal(byName(meta, '--semantic-badStart')?.dtcgType, undefined);
    // Its description is its own, not a group's
    assert.deepEqual(meta.groups, []);
    assert.equal(meta.extended, 0);
  });

  test('an object with $ref and tokens of its own is a group that takes from another, and is counted', () => {
    const meta = parseDtcg({
      button: { background: { $value: '#fff' } },
      primary: { $ref: '#/button', $description: 'Like button', text: { $value: '#000' } },
    });
    assert.deepEqual(names(meta), ['--button-background', '--primary-text']);
    assert.equal(meta.extended, 1);
    assert.deepEqual(meta.groups, [{ path: ['primary'], description: 'Like button' }]);
  });

  test('what a token carries in $extensions does not make it a group', () => {
    const meta = parseDtcg({
      a: { $value: 1 },
      t: { $ref: '#/a', $extensions: { vendor: { x: 1 } } },
    });
    assert.deepEqual(names(meta), ['--a', '--t']);
    assert.equal(meta.extended, 0);
  });

  test('a pointer that points at itself, or at a loop, does not hang', () => {
    const meta = parseDtcg({
      $type: 'color',
      a: { $ref: '#/b' },
      b: { $ref: '#/a' },
      c: { $ref: '#/c' },
    });
    assert.deepEqual(
      meta.tokens.map((t) => t.dtcgType),
      ['color', 'color', 'color'],
    );
  });

  test('the names of the format are written as custom properties, and the prefix goes first', () => {
    const json = {
      font: { 'size-1': { $value: 1 }, family: { $root: { $value: 'x' }, mono: { $value: 'y' } } },
      borderWidth: { thin: { $value: 1 } },
      '2': { '4': { $value: 1 } },
      under_score: { $value: 1 },
    };
    // A key that is a whole number comes first in an object, whatever its place in the text
    assert.deepEqual(names(parseDtcg(json)), [
      '--2-4',
      '--font-size-1',
      '--font-family',
      '--font-family-mono',
      '--borderWidth-thin',
      '--under_score',
    ]);
    assert.deepEqual(names(parseDtcg(json, 'ds')).slice(0, 2), ['--ds-2-4', '--ds-font-size-1']);
    // A prefix that is not one is not used
    assert.deepEqual(names(parseDtcg({ a: { $value: 1 } }, '--ds')), ['--a']);
    assert.deepEqual(names(parseDtcg({ a: { $value: 1 } }, 'a b')), ['--a']);
  });

  test('a name that cannot be a custom property name is counted and left out', () => {
    const meta = parseDtcg({
      'brand colors': { primary: { $value: 1 } },
      'my/group': { a: { $value: 1 } },
      'caf\u00e9': { $value: 1 },
      ok: { $value: 1 },
      x: { [`${'a'.repeat(80)}`]: { $value: 1 }, [`${'b'.repeat(81)}`]: { $value: 1 } },
      long: { [`${'c'.repeat(78)}`]: { $value: 1 } },
      '': { $value: 1 },
    });
    assert.deepEqual(names(meta), ['--ok']);
    assert.equal(meta.skipped, 7);
  });

  test('two paths that make one name keep the first and count the other', () => {
    const meta = parseDtcg({
      a: { 'b-c': { $value: 1, $description: 'first' } },
      'a-b': { c: { $value: 2, $description: 'second' } },
    });
    assert.deepEqual(names(meta), ['--a-b-c']);
    assert.equal(meta.tokens[0].description, 'first');
    assert.equal(meta.skipped, 1);
  });

  test('an object with a $value is a token and its other entries are not read', () => {
    const meta = parseDtcg({ t: { $value: 1, child: { $value: 2 } }, g: { child: { $value: 3 } } });
    assert.deepEqual(names(meta), ['--t', '--g-child']);
  });

  test('what is not an object, and the properties of the format that are not read, are not tokens', () => {
    for (const input of [null, undefined, 3, 'text', [], [{ $value: 1 }], true]) {
      assert.deepEqual(parseDtcg(input).tokens, []);
    }
    const meta = parseDtcg({
      $description: 'the file',
      $extensions: { a: { $value: 1 } },
      $deprecated: true,
      list: [{ $value: 1 }],
      text: 'x',
      nothing: null,
      none: {},
      ok: { $value: 1, $extensions: { b: { $value: 2 } } },
    });
    assert.deepEqual(names(meta), ['--ok']);
    // Nothing of what is not read is counted as a name that could not be used
    assert.equal(meta.skipped, 0);
    // The description of the file itself is not a group's
    assert.deepEqual(meta.groups, []);
  });

  test('a $root that holds tokens of its own is not a group, and a $root at the top is not a token', () => {
    const meta = parseDtcg({ g: { $root: { a: { $value: 1 } }, b: { $value: 1 } } });
    assert.deepEqual(names(meta), ['--g-b']);
    assert.equal(meta.skipped, 0);
    // With a prefix the name of a `$root` at the top would be the prefix alone: there is no group to name
    const top = parseDtcg({ $root: { $value: 1 } }, 'ds');
    assert.deepEqual(names(top), []);
    assert.equal(top.skipped, 1);
  });

  test('a group that extends another is counted, and what it inherits is not read', () => {
    const meta = parseDtcg({ a: { x: { $value: 1 } }, b: { $extends: '{a}', y: { $value: 2 } } });
    assert.deepEqual(names(meta), ['--a-x', '--b-y']);
    assert.equal(meta.extended, 1);
  });

  test('a long file name is clipped in the answer', () => {
    assert.equal(parseDtcg({ a: { $value: 1 } }, '', 'f'.repeat(1000)).file.length, 200);
  });

  test('the file name and the counts are in the answer', () => {
    const meta = parseDtcg({ a: { $value: 1 } }, '', 'tokens.json');
    assert.equal(meta.file, 'tokens.json');
    assert.equal(meta.truncated, false);
    assert.equal(meta.extended, 0);
  });
});

describe('tokens file: a file that is not what it should be', () => {
  test('a key that is the name of something on every object is a name like any other', () => {
    const json = JSON.parse(
      '{"__proto__":{"$value":1,"$type":"color","polluted":true},"constructor":{"$value":2},"toString":{"$value":3},"g":{"__proto__":{"x":{"$value":4}}}}',
    );
    const meta = parseDtcg(json);
    assert.deepEqual(names(meta).sort(), [
      '--__proto__',
      '--constructor',
      '--g-__proto__-x',
      '--toString',
    ]);
    assert.equal(byName(meta, '--__proto__')?.dtcgType, 'color');
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.getPrototypeOf({}), Object.prototype);
    // The answer has no key that could change what it is read into
    assert.equal(Object.getPrototypeOf(meta), Object.prototype);
    const described = describeTokens(
      [{ name: '--constructor', type: 'other', value: '2', declarations: [] }],
      meta,
    );
    assert.equal(described.described, 1);
  });

  test('a file with more tokens than are read is cut, and says so', () => {
    const many: Record<string, unknown> = {};
    for (let i = 0; i < MAX_JSON_TOKENS + 50; i++) many[`t${i}`] = { $value: i };
    const meta = parseDtcg(many);
    assert.equal(meta.tokens.length, MAX_JSON_TOKENS);
    assert.equal(meta.truncated, true);
  });

  test('a file with more objects than are read is cut, and says so', () => {
    const wide: Record<string, unknown> = {};
    for (let i = 0; i < MAX_JSON_NODES + 10; i++) wide[`g${i}`] = {};
    const meta = parseDtcg(wide);
    assert.equal(meta.truncated, true);
    assert.deepEqual(meta.tokens, []);
  });

  test('a file nested deeper than is read is cut, and does not overflow the stack', () => {
    let deep: Record<string, unknown> = { leaf: { $value: 1 } };
    for (let i = 0; i < 5000; i++) deep = { n: deep };
    const meta = parseDtcg(deep);
    assert.equal(meta.truncated, true);
    assert.deepEqual(meta.tokens, []);
    // Just inside the depth is read
    let inside: Record<string, unknown> = { leaf: { $value: 1 } };
    for (let i = 0; i < MAX_JSON_DEPTH - 1; i++) inside = { n: inside };
    assert.equal(parseDtcg(inside).tokens.length, 1);
  });

  test('a text of the file is one line, without the characters that move or hide text', () => {
    assert.equal(plainText('a\n\tb \u0000c\u202ed\u2066e\u200bf  g'), 'a b c d e f g');
    assert.equal(plainText('  '), undefined);
    assert.equal(plainText(5), undefined);
    assert.equal(plainText('x'.repeat(300)), 'x'.repeat(300));
    assert.equal(plainText('x'.repeat(301))?.length, 300);
    assert.equal(plainText('x'.repeat(500))?.length, 300);
    assert.ok(plainText('x'.repeat(500))?.endsWith('\u2026'));
    const meta = parseDtcg({
      a: { $value: 1, $description: 'one\u202etwo\nthree' },
      b: { $value: 1, $description: 7 },
    });
    assert.equal(byName(meta, '--a')?.description, 'one two three');
    assert.equal(byName(meta, '--b')?.description, undefined);
  });

  test('the characters that are not drawn, or draw blank, or reorder text, are not kept', () => {
    const hidden = [
      '\u00ad',
      '\u034f',
      '\u061c',
      '\u115f',
      '\u1160',
      '\u180e',
      '\u200b',
      '\u200e',
      '\u200f',
      '\u202a',
      '\u202e',
      '\u2066',
      '\u2069',
      '\u2800',
      '\u3164',
      '\ufeff',
      '\uffa0',
      '\ufff9',
      '\u{e0041}',
      '\u{e007f}',
      '\u0085',
      '\u009f',
      '\u007f',
    ];
    for (const char of hidden) {
      assert.equal(plainText(`a${char}b`), 'a b', `U+${char.codePointAt(0)?.toString(16)}`);
    }
    // An emoji keeps its variation selector, and a letter with an accent keeps its mark
    assert.equal(plainText('\u2764\ufe0f ok'), '\u2764\ufe0f ok');
    assert.equal(plainText('e\u0301'), 'e\u0301');
  });

  test('a cut text does not end in half of a character that takes two units', () => {
    const smile = '\u{1f600}';
    // 299 units, then a pair that would be cut in the middle
    const text = `${'a'.repeat(298)}${smile}${smile}`;
    const cutText = plainText(text) ?? '';
    assert.equal(cutText.length, 299);
    assert.ok(cutText.endsWith('\u2026'));
    assert.equal(cutText.slice(0, 298), 'a'.repeat(298));
    // No lone half is left in any cut
    for (let n = 290; n < 310; n++) {
      const out = plainText(`${'a'.repeat(n)}${smile}${smile}`) ?? '';
      assert.ok(
        !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(out),
        String(n),
      );
      assert.ok(out.length <= 300);
    }
  });

  test('a group whose name cannot be part of a custom property name is not listed', () => {
    const meta = parseDtcg({
      'my group': { $description: 'a name with a space', x: { $value: 1 } },
      fine: { $description: 'listed', y: { $value: 1 } },
      [`${'k'.repeat(1500)}`]: { $description: 'a very long name', z: { $value: 1 } },
    });
    assert.deepEqual(meta.groups, [{ path: ['fine'], description: 'listed' }]);
    // Their tokens are left out as well (the names cannot be used)
    assert.deepEqual(names(meta), ['--fine-y']);
    assert.equal(meta.skipped, 2);
  });

  test('a group is listed when every name on its path is one a custom property can have, up to 80 characters', () => {
    const meta = parseDtcg({
      [`${'a'.repeat(80)}`]: { $description: 'longest', x: { $value: 1 } },
      [`${'b'.repeat(81)}`]: { $description: 'too long', x: { $value: 1 } },
      'dotted.name': { $description: 'a dot', x: { $value: 1 } },
      '': { $description: 'no name', x: { $value: 1 } },
    });
    assert.deepEqual(meta.groups, [{ path: ['a'.repeat(80)], description: 'longest' }]);
  });

  test('more groups than are read are cut', () => {
    const many: Record<string, unknown> = {};
    for (let i = 0; i < MAX_JSON_GROUPS + 50; i++) many[`g${i}`] = { $description: 'd' };
    assert.equal(parseDtcg(many).groups.length, MAX_JSON_GROUPS);
  });

  test('a $type that is not a name is not kept, and a $type that is not a string is ignored', () => {
    const meta = parseDtcg({
      a: { $value: 1, $type: 'color; background: red' },
      b: { $value: 1, $type: 'x'.repeat(60) },
      c: { $value: 1, $type: 3 },
      d: { $value: 1, $type: '<img src=x>' },
      e: { $value: 1, $type: 'custom-string' },
    });
    assert.deepEqual(
      meta.tokens.map((t) => t.dtcgType),
      [undefined, undefined, undefined, undefined, 'custom-string'],
    );
  });

  test("the types of the format are the addon's, and the others are other", () => {
    assert.deepEqual(
      ['color', 'dimension', 'number', 'duration', 'fontFamily', 'shadow'].map(tokenTypeOf),
      ['color', 'length', 'number', 'duration', 'font', 'shadow'],
    );
    for (const type of [
      // A weight can be a word (`bold`), which is no number: the page's reading decides
      'fontWeight',
      'cubicBezier',
      'border',
      'transition',
      'gradient',
      'typography',
      'strokeStyle',
      'custom-string',
      '__proto__',
      'constructor',
      'toString',
    ]) {
      assert.equal(tokenTypeOf(type), 'other', type);
    }
  });
});

const catalog = (...tokens: [string, Token['type'], string][]): Token[] =>
  tokens.map(([name, type, value]) => ({ name, type, value, declarations: [] }));

describe('tokens file: what it says about the tokens of the page', () => {
  const meta = parseDtcg({
    color: {
      $type: 'color',
      $description: 'The colors',
      brand: { $value: '#06c', $description: 'The brand color' },
      muted: { $value: '#999' },
    },
    space: {
      $type: 'dimension',
      one: { $value: 1 },
      zero: { $value: 0 },
      weight: { $type: 'fontWeight', $value: 'bold' },
    },
    unused: { $value: 1, $description: 'Not in the page' },
  });

  test('a token of the page gets the description, the group and the type of its entry', () => {
    const done = describeTokens(
      catalog(
        ['--color-brand', 'color', '#06c'],
        ['--other', 'color', 'red'],
        ['--space-one', 'length', '4px'],
      ),
      meta,
    );
    const brand = done.tokens[0];
    assert.equal(brand.description, 'The brand color');
    assert.deepEqual(brand.group, ['color']);
    assert.equal(brand.groupDescription, 'The colors');
    assert.equal(brand.dtcgType, 'color');
    assert.equal(brand.typeNote, undefined);
    // A token the file does not know is the same object
    assert.deepEqual(
      done.tokens.find((t) => t.name === '--other'),
      {
        name: '--other',
        type: 'color',
        value: 'red',
        declarations: [],
      },
    );
    assert.equal(done.described, 2);
    assert.equal(done.tokens.length, 3);
  });

  test('a token of the file at its top level has an empty group, and one the file does not know has none', () => {
    const done = describeTokens(
      catalog(
        ['--unused', 'color', 'red'],
        ['--elsewhere', 'color', 'blue'],
        ['--color-brand', 'color', '#06c'],
      ),
      meta,
    );
    const byTokenName = (name: string) => done.tokens.find((t) => t.name === name);
    assert.deepEqual(byTokenName('--unused')?.group, []);
    assert.equal(byTokenName('--elsewhere')?.group, undefined);
    assert.ok(!('group' in (byTokenName('--elsewhere') ?? {})));
    assert.deepEqual(byTokenName('--color-brand')?.group, ['color']);
  });

  test("the kind of value stays the browser's, and a disagreement is a note", () => {
    const done = describeTokens(catalog(['--color-brand', 'length', '4px']), meta);
    assert.equal(done.tokens[0].type, 'length');
    assert.equal(
      done.tokens[0].typeNote,
      "The file says color, the stylesheet's value is a length",
    );
  });

  test('a value the browser could not classify takes the type of the file', () => {
    const done = describeTokens(
      catalog(
        ['--color-brand', 'other', 'var(--x)'],
        ['--space-weight', 'other', 'bold'],
        ['--unused', 'other', 'var(--y)'],
      ),
      meta,
    );
    assert.equal(done.tokens[0].type, 'color');
    assert.equal(done.tokens[0].typeNote, undefined);
    // A weight written as a word stays what the browser says: it is no number, and is not offered where a number is
    assert.equal(done.tokens[1].type, 'other');
    // No $type there: still other
    assert.equal(done.tokens[2].type, 'other');
  });

  test('a type of the file that has no kind here does not change the kind', () => {
    const odd = parseDtcg({ ease: { $type: 'cubicBezier', $value: [0, 0, 1, 1] } });
    const done = describeTokens(catalog(['--ease', 'other', 'cubic-bezier(0,0,1,1)']), odd);
    assert.equal(done.tokens[0].type, 'other');
    assert.equal(done.tokens[0].typeNote, undefined);
    assert.equal(done.tokens[0].dtcgType, 'cubicBezier');
    // And a token that is a length is not said to disagree with it
    assert.equal(
      describeTokens(catalog(['--ease', 'length', '1px']), odd).tokens[0].typeNote,
      undefined,
    );
  });

  test('a plain 0 is a dimension of the file, not a disagreement', () => {
    const done = describeTokens(
      catalog(['--space-zero', 'number', '0'], ['--space-one', 'number', '1']),
      meta,
    );
    const note = (name: string) => done.tokens.find((t) => t.name === name)?.typeNote;
    assert.equal(note('--space-zero'), undefined);
    assert.ok(note('--space-one'));
  });

  test("the tokens the file describes come first, in the file's order, then the others as they were", () => {
    const done = describeTokens(
      catalog(
        ['--b-other', 'color', 'red'],
        ['--space-weight', 'other', 'bold'],
        ['--color-muted', 'color', '#999'],
        ['--a-other', 'color', 'blue'],
        ['--color-brand', 'color', '#06c'],
      ),
      meta,
    );
    assert.deepEqual(
      done.tokens.map((t) => t.name),
      ['--color-brand', '--color-muted', '--space-weight', '--b-other', '--a-other'],
    );
    assert.equal(done.described, 3);
  });

  test('the tokens of the file that the page does not declare are not described', () => {
    const done = describeTokens(catalog(['--color-brand', 'color', '#06c']), meta);
    // brand is declared; muted, space-one, space-zero, space-weight and unused are not
    assert.equal(done.described, 1);
    assert.equal(meta.tokens.length - done.described, 5);
    assert.equal(describeTokens([], meta).described, 0);
  });

  test('the tokens that came in are not changed', () => {
    const input = catalog(['--color-brand', 'other', 'var(--x)']);
    describeTokens(input, meta);
    assert.deepEqual(input, [
      { name: '--color-brand', type: 'other', value: 'var(--x)', declarations: [] },
    ]);
  });
});

describe('tokens file: the headings of the list', () => {
  test('a label is the path of the group, "Ungrouped" at the top of the file, and "Other tokens" for the rest', () => {
    assert.equal(groupLabel({ group: ['color'] }, true), 'color');
    assert.equal(groupLabel({ group: ['color', 'brand'] }, true), 'color / brand');
    assert.equal(groupLabel({ group: [] }, true), 'Ungrouped');
    assert.equal(groupLabel({ group: [] }, false), 'Ungrouped');
    assert.equal(groupLabel({}, true), 'Other tokens');
    // A page the file describes nothing of has no labels at all
    assert.equal(groupLabel({}, false), undefined);
    assert.equal(groupLabel(undefined, true), undefined);
  });

  test('a heading goes where the label changes, and not above every row', () => {
    const rows: { group?: string[] }[] = [
      { group: ['space'] },
      { group: ['space'] },
      { group: ['radius'] },
      { group: [] },
      { group: [] },
      {},
      {},
    ];
    assert.deepEqual(
      rows.map((row, i) => headingAbove(row, rows[i - 1], true)),
      ['space', undefined, 'radius', 'Ungrouped', undefined, 'Other tokens', undefined],
    );
    // No heading when the file describes none of the tokens
    const plain: { group?: string[] }[] = [{}, {}];
    assert.deepEqual(
      plain.map((row, i) => headingAbove(row, plain[i - 1], false)),
      [undefined, undefined],
    );
    // The same group again after another is a new run, so it has its heading again
    const again: { group?: string[] }[] = [{ group: ['a'] }, { group: ['b'] }, { group: ['a'] }];
    assert.deepEqual(
      again.map((row, i) => headingAbove(row, again[i - 1], true)),
      ['a', 'b', 'a'],
    );
  });
});

describe('tokens file: the answer, checked where it is used', () => {
  const entry = (extra: Record<string, unknown> = {}) => ({ name: '--a', group: [], ...extra });

  test('what is not an answer is not one', () => {
    for (const input of [undefined, null, 3, 'x', [], {}, { tokens: 'x' }, { tokens: {} }]) {
      assert.equal(parseTokensJson(input), undefined);
    }
  });

  test('an entry that is not valid is dropped and the others stay', () => {
    const meta = parseTokensJson({
      file: 'tokens.json',
      tokens: [
        entry(),
        entry({ name: 'a' }),
        entry({ name: '--has space' }),
        entry({ name: '--a' }),
        entry({ name: '--b', group: 'x' }),
        entry({ name: '--c', group: ['ok', 'no good'] }),
        entry({ name: '--d', group: new Array(40).fill('g') }),
        entry({ name: '--e', group: ['g'], description: 'text', dtcgType: 'color' }),
        entry({ name: '--f', dtcgType: 'color; x' }),
        null,
        3,
        'x',
      ],
      groups: [
        { path: ['g'], description: 'the group' },
        { path: [], description: 'x' },
        { path: ['a b'], description: 'x' },
        { path: ['g'], description: '' },
        null,
      ],
      skipped: 3.7,
      truncated: false,
      extended: -1,
    });
    assert.ok(meta);
    assert.deepEqual(
      meta.tokens.map((t) => t.name),
      ['--a', '--e', '--f'],
    );
    assert.deepEqual(meta.tokens[1], {
      name: '--e',
      group: ['g'],
      description: 'text',
      dtcgType: 'color',
    });
    assert.equal(meta.tokens[2].dtcgType, undefined);
    assert.deepEqual(meta.groups, [{ path: ['g'], description: 'the group' }]);
    assert.equal(meta.skipped, 3);
    assert.equal(meta.extended, 0);
    assert.equal(meta.file, 'tokens.json');
  });

  test('the sizes are bounded again, and no type is taken from the answer', () => {
    const tokens = Array.from({ length: MAX_JSON_TOKENS + 5 }, (_, i) =>
      entry({ name: `--t${i}`, type: 'color', description: 'x'.repeat(2000) }),
    );
    const meta = parseTokensJson({ file: 'f'.repeat(1000), tokens, groups: [] });
    assert.ok(meta);
    assert.equal(meta.tokens.length, MAX_JSON_TOKENS);
    assert.equal(meta.truncated, true);
    assert.equal(meta.tokens[0].description?.length, 300);
    assert.equal(meta.file.length, 200);
    assert.ok(!('type' in meta.tokens[0]));
    const manyGroups = Array.from({ length: 5000 }, (_, i) => ({
      path: [`g${i}`],
      description: 'd',
    }));
    assert.equal(parseTokensJson({ tokens: [], groups: manyGroups })?.groups.length, 1000);
    // A count that is absurd is capped
    assert.equal(parseTokensJson({ tokens: [], skipped: 1e12, extended: 5e9 })?.skipped, 1_000_000);
    assert.equal(
      parseTokensJson({ tokens: [], skipped: 1e12, extended: 5e9 })?.extended,
      1_000_000,
    );
    assert.equal(parseTokensJson({ tokens: [], skipped: Infinity, extended: NaN })?.skipped, 0);
  });

  test('a file that was cut says so in the answer, and so does an answer that is too long', () => {
    assert.equal(parseTokensJson({ tokens: [], truncated: true })?.truncated, true);
    assert.equal(parseTokensJson({ tokens: [], truncated: 'yes' })?.truncated, false);
    assert.equal(parseTokensJson({ tokens: [] })?.truncated, false);
  });

  test('text from the answer is one line without the characters that hide text', () => {
    const meta = parseTokensJson({
      file: 'a\u202eb',
      tokens: [entry({ description: 'x\u202ey\nz' })],
    });
    assert.equal(meta?.file, 'a b');
    assert.equal(meta?.tokens[0].description, 'x y z');
  });

  test('a name that is the name of something on every object does no harm', () => {
    const meta = parseTokensJson(
      JSON.parse(
        '{"tokens":[{"name":"--__proto__","group":[]},{"name":"--constructor","group":["__proto__"]}],"groups":[{"path":["__proto__"],"description":"d"}]}',
      ),
    );
    assert.deepEqual(
      meta?.tokens.map((t) => t.name),
      ['--__proto__', '--constructor'],
    );
    assert.equal(({} as Record<string, unknown>).d, undefined);
    const done = describeTokens(catalog(['--constructor', 'color', 'red']), meta as TokensJsonMeta);
    assert.equal(done.tokens[0].groupDescription, 'd');
  });
});

describe('tokens file: the addon options', () => {
  test('the defaults', () => {
    assert.deepEqual(resolveTokensOptions({}), { file: 'tokens.json', prefix: '', warnings: [] });
  });

  test('a file inside the project, and a prefix', () => {
    const answer = resolveTokensOptions({ tokensFile: 'design/tokens.json', tokensPrefix: 'ds' });
    assert.deepEqual(answer, { file: 'design/tokens.json', prefix: 'ds', warnings: [] });
    assert.equal(resolveTokensOptions({ tokensFile: 'a\\b.JSON' }).file, 'a\\b.JSON');
    // The extensions the format recommends
    assert.equal(resolveTokensOptions({ tokensFile: 'design.tokens' }).file, 'design.tokens');
    assert.equal(resolveTokensOptions({ tokensFile: 'design.tokens.json' }).warnings.length, 0);
  });

  test('a path that goes up is fine here: the server reads only a file inside the project', () => {
    for (const up of [
      '../tokens.json',
      'a/../../tokens.json',
      'a\\..\\tokens.json',
      '../design/x.tokens',
    ]) {
      const answer = resolveTokensOptions({ tokensFile: up });
      assert.deepEqual(answer, { file: up, prefix: '', warnings: [] }, up);
    }
  });

  test('a file that is not usable is reported and the default is used', () => {
    for (const bad of [
      '/etc/tokens.json',
      '\\\\host\\share\\tokens.json',
      'C:\\tokens.json',
      'c:tokens.json',
      'tokens.txt',
      'tokens.json.txt',
      'tokens',
      '',
      'a\nb.json',
      `${'a'.repeat(200)}.json`,
      3,
      null,
      ['tokens.json'],
      { x: 1 },
    ]) {
      const answer = resolveTokensOptions({ tokensFile: bad });
      assert.equal(answer.file, 'tokens.json', String(bad));
      assert.equal(answer.warnings.length, 1, String(bad));
    }
  });

  test('a prefix that is not usable is reported and none is used', () => {
    for (const bad of ['--ds', '-ds', 'a b', '', 'a'.repeat(41), 'a.b', 'a/b', 3, null, ['ds']]) {
      const answer = resolveTokensOptions({ tokensPrefix: bad });
      assert.equal(answer.prefix, '', String(bad));
      assert.equal(answer.warnings.length, 1, String(bad));
    }
    assert.equal(resolveTokensOptions({ tokensPrefix: 'a'.repeat(40) }).prefix, 'a'.repeat(40));
  });
});

describe('tokens file: the feature', () => {
  test('it is off until the option turns it on, and nothing else moves with it', () => {
    assert.equal(defaultFeatures().tokensJson, false);
    const { features, warnings } = resolveFeatures({ tokensJson: true });
    assert.equal(features.tokensJson, true);
    assert.equal(features.tokens, true);
    assert.deepEqual(warnings, []);
    const others = Object.entries(features).filter(([id]) => id !== 'tokensJson');
    const base = Object.entries(defaultFeatures()).filter(([id]) => id !== 'tokensJson');
    assert.deepEqual(others, base);
  });

  test('on while tokens are off, it is said that it does nothing', () => {
    const { features, warnings } = resolveFeatures({ tokensJson: true, tokens: false });
    assert.equal(features.tokensJson, true);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /tokensJson/);
    assert.deepEqual(resolveFeatures({ tokens: false }).warnings, []);
  });
});

const project = async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'story-editor-tokens-')));
  await mkdir(join(dir, 'app'));
  return { dir, app: join(dir, 'app') };
};

describe('tokens file: the server reads it', () => {
  test('a file in the project is read, with the prefix, and the answer names the file as it was asked', async () => {
    const { dir } = await project();
    await writeFile(
      join(dir, 'tokens.json'),
      JSON.stringify({
        color: { $type: 'color', brand: { $value: '#06c', $description: 'Brand' } },
      }),
    );
    const meta = await readTokensJson('tokens.json', 'ds', dir, dir);
    assert.equal(meta.file, 'tokens.json');
    assert.deepEqual(meta.tokens, [
      { name: '--ds-color-brand', group: ['color'], description: 'Brand', dtcgType: 'color' },
    ]);
    assert.ok(!JSON.stringify(meta).includes(dir));
  });

  test('a file in a folder below, and a file with a byte order mark', async () => {
    const { dir } = await project();
    await mkdir(join(dir, 'design'));
    await writeFile(join(dir, 'design/t.json'), `\uFEFF${JSON.stringify({ a: { $value: 1 } })}`);
    assert.equal((await readTokensJson('design/t.json', '', dir, dir)).tokens.length, 1);
  });

  test('a file that is not there, or is not a file', async () => {
    const { dir } = await project();
    await assert.rejects(readTokensJson('missing.json', '', dir, dir), {
      message: 'missing.json was not found',
    });
    await mkdir(join(dir, 'folder.json'));
    await assert.rejects(readTokensJson('folder.json', '', dir, dir), {
      message: 'folder.json is not a file',
    });
    // A file named as if it were a folder is not there either
    await writeFile(join(dir, 'plain.json'), '{}');
    await assert.rejects(readTokensJson('plain.json/inner.json', '', dir, dir), {
      message: 'plain.json/inner.json was not found',
    });
  });

  test('a file outside the project is not read, by a path or by a link', async () => {
    const { dir, app } = await project();
    await writeFile(
      join(dir, 'outside.json'),
      JSON.stringify({ secret: { $value: 'x', $description: 'must not be read' } }),
    );
    // The folder Storybook runs in is `app`, the project is `app` too
    await assert.rejects(readTokensJson('../outside.json', '', app, app), {
      message: '../outside.json is outside the project',
    });
    await symlink(join(dir, 'outside.json'), join(app, 'link.json'));
    await assert.rejects(readTokensJson('link.json', '', app, app), {
      message: 'link.json is outside the project',
    });
    // A link that stays inside is fine
    await writeFile(join(app, 'real.json'), JSON.stringify({ a: { $value: 1 } }));
    await symlink(join(app, 'real.json'), join(app, 'inside.json'));
    assert.equal((await readTokensJson('inside.json', '', app, app)).tokens.length, 1);
  });

  test('a file that is too large is refused, not cut', async () => {
    const { dir } = await project();
    const filler = ' '.repeat(MAX_TOKENS_FILE_BYTES);
    await writeFile(join(dir, 'big.json'), `{"a":{"$value":1}}${filler}`);
    await assert.rejects(readTokensJson('big.json', '', dir, dir), {
      message: 'big.json is too large (max 2 MB)',
    });
    await writeFile(
      join(dir, 'edge.json'),
      `{"a":{"$value":1}}${' '.repeat(MAX_TOKENS_FILE_BYTES - 18)}`,
    );
    assert.equal((await readTokensJson('edge.json', '', dir, dir)).tokens.length, 1);
  });

  test('a read that comes in pieces still stops at one byte past the limit, and refuses', async () => {
    // A handle that gives at most 50,000 bytes a time, as a slow disk or a network share may; the
    // limit is a whole number of pieces, so that a read ends exactly at the limit with more to come
    const piecewise = (total: number) => ({
      read: async (buffer: Buffer, offset: number, length: number, position: number) => {
        const bytesRead = Math.max(0, Math.min(length, 50_000, total - position));
        buffer.fill(0x20, offset, offset + bytesRead);
        return { bytesRead, buffer };
      },
    });
    const limit = 200_000;
    assert.equal((await readUpTo(piecewise(limit + 1) as never, limit)) === undefined, true);
    assert.equal((await readUpTo(piecewise(limit) as never, limit))?.length, limit);
    assert.equal((await readUpTo(piecewise(10) as never, limit))?.length, 10);
    assert.equal((await readUpTo(piecewise(0) as never, limit))?.length, 0);
  });

  test('a file that grows after its size was looked at is refused, not cut', async () => {
    const { dir } = await project();
    const file = join(dir, 'grow.json');
    // Exactly the largest size that is read: valid JSON, and one more byte comes in before it is read
    await writeFile(file, `{"a":{"$value":1}}${' '.repeat(MAX_TOKENS_FILE_BYTES - 18)}`);
    await assert.rejects(
      readTokensJson('grow.json', '', dir, dir, async () => {
        await appendFile(file, ' ');
      }),
      { message: 'grow.json is too large (max 2 MB)' },
    );
  });

  test('every read closes its file', { skip: !existsSync('/dev/fd') }, async () => {
    const { dir } = await project();
    await writeFile(join(dir, 't.json'), JSON.stringify({ a: { $value: 1 } }));
    const before = readdirSync('/dev/fd').length;
    for (let i = 0; i < 100; i++) await readTokensJson('t.json', '', dir, dir);
    // A read that left its file open would leave a hundred behind
    assert.ok(readdirSync('/dev/fd').length - before < 20, 'files are left open');
  });

  test(
    'a folder that cannot be searched is said to be unreadable, not missing',
    { skip: process.platform === 'win32' || process.getuid?.() === 0 },
    async () => {
      const { app } = await project();
      await mkdir(join(app, 'sealed'));
      await writeFile(join(app, 'sealed/tokens.json'), '{}');
      await chmod(join(app, 'sealed'), 0);
      try {
        await assert.rejects(readTokensJson('sealed/tokens.json', '', app, app), {
          message: 'sealed/tokens.json could not be read',
        });
      } finally {
        await chmod(join(app, 'sealed'), 0o755);
      }
    },
  );

  test('a file that is not JSON is said so, without its text and without the path', async () => {
    const { dir } = await project();
    await writeFile(join(dir, 'bad.json'), '{"password": hunter2, nope}');
    let message = '';
    await readTokensJson('bad.json', '', dir, dir).catch((error: Error) => {
      message = error.message;
    });
    assert.equal(message, 'bad.json is not valid JSON');
    await writeFile(join(dir, 'empty.json'), '');
    await assert.rejects(readTokensJson('empty.json', '', dir, dir), {
      message: 'empty.json is not valid JSON',
    });
  });

  test('a file in a folder above the one Storybook runs in is read when it is inside the project', async () => {
    const { dir, app } = await project();
    await mkdir(join(dir, 'shared'));
    await writeFile(join(dir, 'shared/t.tokens'), JSON.stringify({ a: { $value: 1 } }));
    // The project is `dir` (as a repository root is), Storybook runs in `app`
    assert.equal((await readTokensJson('../shared/t.tokens', '', app, dir)).tokens.length, 1);
    // Were the project `app`, it is outside
    await assert.rejects(readTokensJson('../shared/t.tokens', '', app, app), {
      message: '../shared/t.tokens is outside the project',
    });
  });

  test('a name that only starts like the way up is a name', async () => {
    const { dir } = await project();
    await writeFile(join(dir, '..hidden.json'), JSON.stringify({ a: { $value: 1 } }));
    assert.equal((await readTokensJson('..hidden.json', '', dir, dir)).tokens.length, 1);
  });

  test('the project may be named by a link', async () => {
    const { dir } = await project();
    await writeFile(join(dir, 'tokens.json'), JSON.stringify({ a: { $value: 1 } }));
    const alias = join(
      await realpath(await mkdtemp(join(tmpdir(), 'story-editor-alias-'))),
      'project',
    );
    await symlink(dir, alias);
    assert.equal((await readTokensJson('tokens.json', '', alias, alias)).tokens.length, 1);
    assert.equal((await readTokensJson('tokens.json', '', dir, alias)).tokens.length, 1);
  });

  test('a folder that is swapped for a link to outside after the check is noticed', async () => {
    const { dir, app } = await project();
    await mkdir(join(app, 'design'));
    await writeFile(join(app, 'design/tokens.json'), JSON.stringify({ a: { $value: 1 } }));
    const outside = join(dir, 'elsewhere');
    await mkdir(outside);
    await writeFile(join(outside, 'tokens.json'), JSON.stringify({ secret: { $value: 1 } }));
    let message = '';
    await readTokensJson('design/tokens.json', '', app, app, async () => {
      await rename(join(app, 'design'), join(app, 'design-moved'));
      await symlink(outside, join(app, 'design'));
    }).catch((error: Error) => {
      message = error.message;
    });
    assert.equal(message, 'design/tokens.json changed while it was being read');
  });

  test(
    'what is not a regular file is refused without being read: a pipe, a device',
    { skip: process.platform === 'win32' },
    async () => {
      const { app } = await project();
      execFileSync('mkfifo', [join(app, 'pipe.json')]);
      const timeout = new Promise<string>((resolve) => setTimeout(() => resolve('HUNG'), 5000));
      const refused = readTokensJson('pipe.json', '', app, app).then(
        () => 'READ',
        (error: Error) => error.message,
      );
      // Nothing writes to the pipe: reading it would never end
      assert.equal(await Promise.race([refused, timeout]), 'pipe.json is not a file');
      // A link to a device that never ends is outside the project, and is not followed
      await symlink('/dev/zero', join(app, 'zero.json'));
      await assert.rejects(readTokensJson('zero.json', '', app, app), {
        message: 'zero.json is outside the project',
      });
    },
  );

  test(
    'a file that cannot be opened is said so, not that it is not there',
    { skip: process.platform === 'win32' || process.getuid?.() === 0 },
    async () => {
      const { app } = await project();
      await writeFile(join(app, 'locked.json'), '{}');
      await chmod(join(app, 'locked.json'), 0);
      await assert.rejects(readTokensJson('locked.json', '', app, app), {
        message: 'locked.json could not be read',
      });
      await chmod(join(app, 'locked.json'), 0o644);
      await rm(join(app, 'locked.json'));
    },
  );

  test('a file that is JSON but not tokens has none', async () => {
    const { dir } = await project();
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'x', version: '1', scripts: { a: 'b' }, dependencies: { c: '1' } }),
    );
    const meta = await readTokensJson('package.json', '', dir, dir);
    // Nothing of the file is in the answer: no token, no group, only what was asked
    assert.deepEqual(meta, {
      file: 'package.json',
      tokens: [],
      groups: [],
      skipped: 0,
      truncated: false,
      extended: 0,
    });
  });
});

describe('tokens file: what answers a request', () => {
  const meta = (file: string): TokensJsonMeta => ({
    file,
    tokens: [],
    groups: [],
    skipped: 0,
    truncated: false,
    extended: 0,
  });
  const later = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

  test('requests that come while a read is in flight share it, and the next one reads again', async () => {
    let reads = 0;
    const answer = tokensJsonReader(
      async () => {
        reads++;
        await later();
        return meta(`read-${reads}`);
      },
      () => {},
    );
    const crowd = await Promise.all([answer(), answer(), answer(), answer()]);
    assert.equal(reads, 1);
    assert.deepEqual(
      crowd.map((m) => m.file),
      ['read-1', 'read-1', 'read-1', 'read-1'],
    );
    // A change of the file shows at the next request: the finished read is not kept
    assert.equal((await answer()).file, 'read-2');
    assert.equal(reads, 2);
  });

  test('a failure is told once until a read succeeds, and every request still gets it', async () => {
    const told: string[] = [];
    let result: () => Promise<TokensJsonMeta> = async () => {
      throw new StoryEditorError('a.json was not found');
    };
    const answer = tokensJsonReader(
      () => result(),
      (message) => told.push(message),
    );
    for (let i = 0; i < 3; i++) {
      await assert.rejects(answer(), { message: 'a.json was not found' });
    }
    assert.deepEqual(told, ['a.json was not found']);
    // Another failure is news
    result = async () => {
      throw new StoryEditorError('a.json is not valid JSON');
    };
    await assert.rejects(answer(), { message: 'a.json is not valid JSON' });
    assert.deepEqual(told, ['a.json was not found', 'a.json is not valid JSON']);
    // After a read that worked, the same failure is told again
    result = async () => meta('a.json');
    assert.equal((await answer()).file, 'a.json');
    result = async () => {
      throw new StoryEditorError('a.json was not found');
    };
    await assert.rejects(answer(), { message: 'a.json was not found' });
    assert.equal(told.length, 3);
  });

  test('a failure that the reader did not mean is not told here, and a failed read is not kept', async () => {
    const told: string[] = [];
    let fail = true;
    const answer = tokensJsonReader(
      async () => {
        if (fail) throw new TypeError('not meant');
        return meta('ok.json');
      },
      (message) => told.push(message),
    );
    await assert.rejects(answer(), { message: 'not meant' });
    assert.deepEqual(told, []);
    fail = false;
    assert.equal((await answer()).file, 'ok.json');
  });
});
