import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { MAX_TOKENS_FILE_BYTES, readTokensJson } from '../src/node/tokens-json.ts';
import { defaultFeatures, resolveFeatures } from '../src/shared/features.ts';
import type { Token } from '../src/shared/tokens.ts';
import {
  describeTokens,
  MAX_JSON_DEPTH,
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
    assert.deepEqual(byName(meta, '--spacing')?.group, []);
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
    // The description of the file itself is not a group's
    assert.deepEqual(meta.groups, []);
  });

  test('a group that extends another is counted, and what it inherits is not read', () => {
    const meta = parseDtcg({ a: { x: { $value: 1 } }, b: { $extends: '{a}', y: { $value: 2 } } });
    assert.deepEqual(names(meta), ['--a-x', '--b-y']);
    assert.equal(meta.extended, 1);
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
    assert.equal(plainText('x'.repeat(500))?.length, 300);
    assert.ok(plainText('x'.repeat(500))?.endsWith('\u2026'));
    const meta = parseDtcg({
      a: { $value: 1, $description: 'one\u202etwo\nthree' },
      b: { $value: 1, $description: 7 },
    });
    assert.equal(byName(meta, '--a')?.description, 'one two three');
    assert.equal(byName(meta, '--b')?.description, undefined);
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
      ['color', 'dimension', 'number', 'fontWeight', 'duration', 'fontFamily', 'shadow'].map(
        tokenTypeOf,
      ),
      ['color', 'length', 'number', 'number', 'duration', 'font', 'shadow'],
    );
    for (const type of [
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
    assert.equal(done.tokens[1].type, 'number');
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
  });

  test('a file that is not usable is reported and the default is used', () => {
    for (const bad of [
      '/etc/tokens.json',
      '\\\\host\\share\\tokens.json',
      'C:\\tokens.json',
      'c:tokens.json',
      '../tokens.json',
      'a/../../tokens.json',
      'a\\..\\tokens.json',
      'tokens.txt',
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
    await assert.rejects(
      readTokensJson('missing.json', '', dir, dir),
      /missing\.json was not found/,
    );
    await mkdir(join(dir, 'folder.json'));
    await assert.rejects(readTokensJson('folder.json', '', dir, dir), /folder\.json is not a file/);
  });

  test('a file outside the project is not read, by a path or by a link', async () => {
    const { dir, app } = await project();
    await writeFile(
      join(dir, 'outside.json'),
      JSON.stringify({ secret: { $value: 'x', $description: 'must not be read' } }),
    );
    // The folder Storybook runs in is `app`, the project is `app` too
    await assert.rejects(readTokensJson('../outside.json', '', app, app), /outside the project/);
    await symlink(join(dir, 'outside.json'), join(app, 'link.json'));
    await assert.rejects(readTokensJson('link.json', '', app, app), /outside the project/);
    // A link that stays inside is fine
    await writeFile(join(app, 'real.json'), JSON.stringify({ a: { $value: 1 } }));
    await symlink(join(app, 'real.json'), join(app, 'inside.json'));
    assert.equal((await readTokensJson('inside.json', '', app, app)).tokens.length, 1);
  });

  test('a file that is too large is refused, not cut', async () => {
    const { dir } = await project();
    const filler = ' '.repeat(MAX_TOKENS_FILE_BYTES);
    await writeFile(join(dir, 'big.json'), `{"a":{"$value":1}}${filler}`);
    await assert.rejects(
      readTokensJson('big.json', '', dir, dir),
      /big\.json is too large \(max 2 MB\)/,
    );
    await writeFile(
      join(dir, 'edge.json'),
      `{"a":{"$value":1}}${' '.repeat(MAX_TOKENS_FILE_BYTES - 18)}`,
    );
    assert.equal((await readTokensJson('edge.json', '', dir, dir)).tokens.length, 1);
  });

  test('a file that is not JSON is said so, without its text and without the path', async () => {
    const { dir } = await project();
    await writeFile(join(dir, 'bad.json'), '{"password": hunter2, nope}');
    let message = '';
    await readTokensJson('bad.json', '', dir, dir).catch((error: Error) => {
      message = error.message;
    });
    assert.equal(message, 'bad.json is not valid JSON');
    await writeFile(join(dir, 'empty.json'), '');
    await assert.rejects(
      readTokensJson('empty.json', '', dir, dir),
      /empty\.json is not valid JSON/,
    );
  });

  test('a file that is JSON but not tokens has none', async () => {
    const { dir } = await project();
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'x', version: '1', scripts: { a: 'b' }, dependencies: { c: '1' } }),
    );
    const meta = await readTokensJson('package.json', '', dir, dir);
    assert.deepEqual(meta.tokens, []);
    assert.equal(JSON.stringify(meta).includes('scripts'), false);
  });
});
