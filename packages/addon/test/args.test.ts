import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { duplicateStory, saveOverrides, StoryEditorError } from '../src/node/story-file.ts';
import { isArgName, isArgValue, sameArgs, sanitizeArgs } from '../src/shared/args.ts';
import { parseDrafts, sameDraft } from '../src/shared/overrides.ts';

describe('args', () => {
  test('a text the channel would turn into something else is not an arg value', () => {
    for (const text of [
      '2026-12-26T10:00:00Z',
      '2026-12-26T10:00:00.123Z',
      '_date_2026-12-26T10:00:00Z',
      '_bigint_12',
      '_regexp_g|a',
      '_duplicate_[]',
      '_symbol_x',
      '_gsymbol_x',
      '_NaN_',
      '_Infinity_',
      '_-Infinity_',
      '_undefined_',
    ]) {
      assert.equal(isArgValue(text), false, text);
      assert.deepEqual(sanitizeArgs({ a: text, b: 'ok' }), { b: 'ok' });
    }
    // Close to those, but carried as they are
    for (const text of [
      '2026-12-26',
      '2026-12-26T10:00:00',
      '2026-12-26T10:00:00+09:00',
      '_date',
      'x_date_',
      '_NaN_ and more',
      'Today',
    ]) {
      assert.equal(isArgValue(text), true, text);
    }
  });

  test('names are identifiers and never reach the prototype', () => {
    for (const name of ['label', 'children', '_x', 'a1', 'A'.repeat(60)])
      assert.ok(isArgName(name));
    for (const name of [
      '',
      '1a',
      'a-b',
      'a b',
      'a.b',
      '__proto__',
      'constructor',
      'prototype',
      'A'.repeat(61),
      5,
      null,
      {},
    ]) {
      assert.equal(isArgName(name), false, String(name));
    }
  });

  test('values are text, finite numbers and booleans', () => {
    for (const value of ['', 'text', 0, -1.5, true, false]) assert.ok(isArgValue(value));
    for (const value of [
      'x'.repeat(2001),
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
      undefined,
      {},
      [],
      () => 1,
      1n,
    ]) {
      assert.equal(isArgValue(value), false);
    }
  });

  test('sanitizeArgs keeps what is valid in a new object', () => {
    const input = JSON.parse(
      '{"label":"Hi","n":3,"on":true,"__proto__":{"x":1},"bad-name":"x","obj":{},"nan":null}',
    );
    const out = sanitizeArgs(input);
    assert.deepEqual(out, { label: 'Hi', n: 3, on: true });
    assert.equal(Object.getPrototypeOf(out), Object.prototype);
    assert.deepEqual(sanitizeArgs(null), {});
    assert.deepEqual(sanitizeArgs([1, 2]), {});
    assert.deepEqual(sanitizeArgs('x'), {});
  });

  test('sanitizeArgs keeps at most 50 entries', () => {
    const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`a${i}`, i]));
    assert.equal(Object.keys(sanitizeArgs(many)).length, 50);
  });

  test('sameArgs treats nothing and an empty object alike', () => {
    assert.ok(sameArgs(undefined, {}));
    assert.ok(sameArgs({ a: 1 }, { a: 1 }));
    assert.equal(sameArgs({ a: 1 }, { a: '1' }), false);
    assert.equal(sameArgs({ a: 1 }, { a: 1, b: 2 }), false);
    assert.equal(sameArgs({ a: 1 }, undefined), false);
  });
});

describe('drafts with args', () => {
  test('are read from storage, checked, and compared', () => {
    const drafts = parseDrafts(
      JSON.stringify({
        'a--b': { overrides: [], args: { label: 'Hi', __proto__: 1, bad: {}, n: 2 } },
        'c--d': { overrides: [], args: 5 },
      }),
    );
    assert.deepEqual(drafts['a--b']?.args, { label: 'Hi', n: 2 });
    assert.equal(drafts['c--d']?.args, undefined);
    assert.ok(sameDraft({ overrides: [] }, { overrides: [], args: {} }));
    assert.equal(sameDraft({ overrides: [] }, { overrides: [], args: { a: 'x' } }), false);
  });
});

const setup = async (content: string) => {
  const dir = await mkdtemp(join(tmpdir(), 'story-editor-args-'));
  const file = join(dir, 'Card.stories.tsx');
  await writeFile(file, content);
  return file;
};
const request = (extra: object = {}) => ({
  storyId: 'example-card--default',
  importPath: 'x',
  overrides: [],
  ...extra,
});

describe('saving args', () => {
  test('sets them in the story and keeps the other args', async () => {
    const file = await setup(
      `export default { title: 'Example/Card' };\nexport const Default = {\n  args: { name: 'Jane', role: 'Engineer' },\n};\n`,
    );
    await saveOverrides(file, request({ args: { name: 'Alex', open: true, count: 3 } }));
    const out = await readFile(file, 'utf8');
    assert.match(out, /name: ['"]Alex['"]/);
    assert.match(out, /role: ['"]Engineer['"]/);
    assert.match(out, /open: true/);
    assert.match(out, /count: 3/);
  });

  test('adds an args object to a story that has none', async () => {
    const file = await setup(
      `export default { title: 'Example/Card' };\nexport const Default = {};\n`,
    );
    await saveOverrides(file, request({ args: { label: 'Hello' } }));
    assert.match(await readFile(file, 'utf8'), /args: \{\s*label: ['"]Hello['"]/);
  });

  test('writes text that is hard to quote as the text it is', async () => {
    const tricky = 'He said "hi" \\ it\'s `x` ${y} */ // <script>alert(1)</script> \u2028';
    const file = await setup(
      `export default { title: 'Example/Card' };\nexport const Default = {};\n`,
    );
    await saveOverrides(file, request({ args: { label: tricky } }));
    const out = await readFile(file, 'utf8');
    const module = await import(
      `data:text/javascript,${encodeURIComponent(out.replace(/^export default[^\n]*\n/, ''))}`
    );
    assert.equal(module.Default.args.label, tricky);
  });

  test('refuses a request with anything that is not valid, and writes nothing', async () => {
    const content = `export default { title: 'Example/Card' };\nexport const Default = {};\n`;
    const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`a${i}`, i]));
    for (const args of [
      JSON.parse('{"__proto__":{"x":1},"ok":"yes"}'),
      { 'a-b': 1, ok: 'yes' },
      { o: {}, ok: 'yes' },
      { n: Number.NaN, ok: 'yes' },
      { long: 'x'.repeat(2001), ok: 'yes' },
      many,
      null,
      [],
      'text',
    ]) {
      const file = await setup(content);
      await assert.rejects(
        saveOverrides(file, request({ args })),
        (error: unknown) =>
          error instanceof StoryEditorError && /args cannot be saved/.test(error.message),
        JSON.stringify(args).slice(0, 60),
      );
      assert.equal(await readFile(file, 'utf8'), content);
    }
    // Nothing to write is not an error
    const empty = await setup(content);
    await saveOverrides(empty, request({ args: {} }));
    assert.doesNotMatch(await readFile(empty, 'utf8'), /args/);
  });

  test('writes next to a spread of shared args, which stay', async () => {
    const file = await setup(
      `import { Base } from './base';\nexport default { title: 'Example/Card' };\nexport const Default = {\n  args: { ...Base.args },\n};\n`,
    );
    await saveOverrides(file, request({ args: { label: 'x' } }));
    const out = await readFile(file, 'utf8');
    assert.match(out, /\.\.\.Base\.args/);
    assert.match(out, /label: ['"]x['"]/);
  });

  test('refuses when the story takes its args from somewhere it cannot rewrite (shared with another story, or a call)', async () => {
    for (const args of ['sharedArgs', 'makeArgs()']) {
      const file = await setup(
        `const sharedArgs = { a: 1 };\nconst makeArgs = () => ({});\nexport default { title: 'Example/Card' };\nexport const Default = {\n  args: ${args},\n};\nexport const Other = {\n  args: sharedArgs,\n};\n`,
      );
      await assert.rejects(
        saveOverrides(file, request({ args: { label: 'x' } })),
        (error: unknown) => error instanceof StoryEditorError,
        args,
      );
      assert.doesNotMatch(await readFile(file, 'utf8'), /label/, args);
    }
  });
});

const followed = {
  version: 1,
  nodes: [
    {
      id: 'n1',
      kind: 'element',
      tag: 'h2',
      children: [{ id: 'n2', kind: 'text', text: 'Hi', arg: 'title' }],
    },
    {
      id: 'n3',
      kind: 'component',
      story: 'example-button--primary',
      bind: { disabled: 'off', size: 'big' },
    },
  ],
};
const empty = `export default { title: 'Screens/Page' };\nexport const Default = {};\n`;

describe('saving a page that follows args', () => {
  test('gives the followed args a control of a fixed shape, and leaves the others alone', async () => {
    const file = await setup(empty);
    await saveOverrides(
      file,
      request({
        storyId: 'screens-page--default',
        design: followed,
        args: { title: 'Hi', off: false, big: 3, extra: 'x' },
      }),
    );
    const out = await readFile(file, 'utf8');
    assert.match(out, /title: \{\s*control: ['"]text['"]/);
    assert.match(out, /off: \{\s*control: ['"]boolean['"]/);
    assert.match(out, /big: \{\s*control: ['"]number['"]/);
    assert.doesNotMatch(out, /extra: \{/);
    assert.match(out, /extra: ['"]x['"]/);
  });

  test('keeps a control the story already has, and takes the followed names from the saved page too', async () => {
    const file = await setup(
      `export default { title: 'Screens/Page' };\nexport const Default = {\n  argTypes: { title: { control: 'textarea' } },\n  parameters: { storyEditor: { design: ${JSON.stringify(followed)} } },\n};\n`,
    );
    // No document in the request: the one the file has says which args are followed
    await saveOverrides(
      file,
      request({ storyId: 'screens-page--default', args: { title: 'New', big: 2 } }),
    );
    const out = await readFile(file, 'utf8');
    assert.match(out, /title: \{ control: ['"]textarea['"] \}/);
    assert.match(out, /big: \{\s*control: ['"]number['"]/);
  });

  test('is refused when args are turned off, and writes nothing', async () => {
    const file = await setup(empty);
    await assert.rejects(
      saveOverrides(
        file,
        request({ storyId: 'screens-page--default', design: followed, args: { title: 'x' } }),
        true,
        false,
      ),
      (error: unknown) =>
        error instanceof StoryEditorError && /Args are turned off/.test(error.message),
    );
    assert.equal(await readFile(file, 'utf8'), empty);
    // A save with no args is not a use of args
    await saveOverrides(
      file,
      request({ storyId: 'screens-page--default', design: followed }),
      true,
      false,
    );
  });

  test('carries the args into a copy', async () => {
    const file = await setup(empty);
    await duplicateStory(
      file,
      {
        storyId: 'screens-page--default',
        importPath: 'x',
        newName: 'Copy',
        overrides: [],
        design: followed,
        args: { title: 'Hi' },
      },
      true,
      true,
    );
    const out = await readFile(file, 'utf8');
    assert.match(out, /export const Copy/);
    assert.match(out, /title: ['"]Hi['"]/);
    await assert.rejects(
      duplicateStory(
        file,
        {
          storyId: 'screens-page--default',
          importPath: 'x',
          newName: 'Other',
          args: { title: 'x' },
        },
        true,
        false,
      ),
      /Args are turned off/,
    );
  });
});
