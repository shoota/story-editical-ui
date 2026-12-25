import assert from 'node:assert/strict';
import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { loadCsf, printCsf } from 'storybook/internal/csf-tools';
import {
  duplicateInCsf,
  duplicateStory,
  resolveStoryFile,
  sanitizeOverrides,
  saveOverrides,
} from '../src/node/story-file.ts';
import type { ElementOverride } from '../src/shared/protocol.ts';

const load = (code: string) => loadCsf(code, { makeTitle: (title) => title || 'x' }).parse();
const override: ElementOverride = {
  selector: '> article:nth-of-type(1)',
  tag: 'article',
  label: 'article',
  hidden: true,
};

const source = `type Story = { args?: object; name?: string; parameters?: object };
export default { title: 'Example/Card' };

export const Default: Story = {
  name: 'Standard',
  args: { name: 'Jane', tags: ['a'] },
};
`;

describe('duplicateInCsf', () => {
  test('duplicates while keeping args and the type annotation, and does not carry over name', () => {
    const csf = load(source);
    duplicateInCsf(csf, 'Default', 'DefaultCopy');
    const output = printCsf(csf).code;
    assert.ok(output.startsWith(source), 'does not change the original code');
    assert.match(output, /export const DefaultCopy: Story = \{\s+args: \{ name: 'Jane'/);
    assert.equal(load(output).stories.length, 2);
    assert.doesNotMatch(output.slice(source.length), /Standard/);
  });

  test('writes the override into parameters', () => {
    const csf = load(source);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [override]);
    assert.match(printCsf(csf).code, /DefaultCopy[\s\S]*storyEditor: \{ overrides: \[/);
  });

  test('does not lose parameters inherited through a spread', () => {
    const csf = load(`import { Base } from './base';
export default { title: 'A/B' };
export const Default = { ...Base };
`);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [override]);
    assert.match(printCsf(csf).code, /\.\.\.Base\.parameters, storyEditor/);
  });

  test('duplicates CSF factories stories too', () => {
    const csf = load(`import preview from '../.storybook/preview';
const meta = preview.meta({ title: 'A/B' });
export const Default = meta.story({ args: { a: 1 } });
`);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [override]);
    const output = printCsf(csf).code;
    assert.match(output, /export const DefaultCopy = meta\.story\(\{ args: \{ a: 1 \}, parameters/);
    assert.equal(load(output).stories.length, 2);
  });

  test('strings from the client are not interpreted as code', () => {
    const label = `'\n}; throw new Error("x"); // \` \${1} \\`;
    const csf = load(source);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [{ ...override, label }]);
    const copy = load(printCsf(csf).code).storyObject('DefaultCopy');
    assert.ok(copy?.ok);
    const saved = copy.object.getValue(['parameters', 'storyEditor', 'overrides']) as any;
    assert.equal(saved[0].label, label);
  });

  test('rejects used names, invalid names and CSF2, and leaves the file unchanged', () => {
    for (const [code, name] of [
      [source, 'Default'],
      [source, '1abc'],
      [source, 'a;b'],
      [`export default { title: 'A' };\nexport const Default = T.bind({});\n`, 'Copy'],
    ] as const) {
      const csf = load(code);
      assert.throws(() => duplicateInCsf(csf, 'Default', name), `${name} is rejected`);
      assert.equal(printCsf(csf).code, code);
    }
  });
});

describe('file operations', () => {
  const setup = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'story-editor-'));
    const file = join(dir, 'Card.stories.ts');
    await writeFile(file, source);
    return { dir, file };
  };

  test('returns the ID of the duplicated story, and can save and remove overrides', async () => {
    const { file } = await setup();
    const result = await duplicateStory(file, {
      storyId: 'example-card--default',
      importPath: file,
      newName: 'DefaultCopy',
    });
    assert.equal(result.newStoryId, 'example-card--default-copy');

    const request = { storyId: result.newStoryId, importPath: file };
    await saveOverrides(file, { ...request, overrides: [override] });
    assert.match(await readFile(file, 'utf8'), /hidden: true/);

    await saveOverrides(file, { ...request, overrides: [] });
    const cleared = await readFile(file, 'utf8');
    assert.doesNotMatch(cleared, /storyEditor|parameters: \{/);
  });

  test('rejects files outside the project, non-story files and escapes through symlinks', async () => {
    const { dir } = await setup();
    const outside = await setup();
    await symlink(outside.file, join(dir, 'Link.stories.ts'));
    await writeFile(join(dir, 'plain.ts'), '');

    assert.ok(await resolveStoryFile('./Card.stories.ts', dir, dir));
    for (const path of ['./plain.ts', outside.file, './Link.stories.ts', './none.stories.ts', 1]) {
      await assert.rejects(() => resolveStoryFile(path, dir, dir));
    }
  });

  test('does not save values that break the CSS', () => {
    const [result] = sanitizeOverrides([
      { ...override, style: { marginTop: '1px } body {', marginLeft: '4px', color: 'red' } },
    ]);
    // color is an editable property so it stays; only marginTop, which breaks the CSS, is dropped
    assert.deepEqual(result!.style, { marginLeft: '4px', color: 'red' });
    assert.throws(() => sanitizeOverrides([{ ...override, selector: '> a {}' }]));
  });

  test('accepts only the selectors the editor writes', () => {
    for (const selector of [
      '> div:nth-of-type(1)',
      '> article:nth-of-type(1) > header:nth-of-type(2) > h2:nth-of-type(1)',
      'body > div:nth-of-type(3) > my-element:nth-of-type(1)',
      '> linearGradient:nth-of-type(1)',
    ]) {
      assert.equal(sanitizeOverrides([{ ...override, selector }])[0]!.selector, selector);
    }
    for (const selector of [
      '',
      '>',
      '> div',
      'div:nth-of-type(1)',
      '> div:nth-of-type(1), body',
      '> div:nth-of-type(1) ~ p:nth-of-type(1)',
      '> div:nth-of-type(1)\n{ color: red }',
      '> div:nth-of-type(1);',
      '> div[data-x]:nth-of-type(1)',
      '> div:nth-of-type(99999999)',
      `> ${'div:nth-of-type(1) > '.repeat(80)}p:nth-of-type(1)`,
    ]) {
      assert.throws(
        () => sanitizeOverrides([{ ...override, selector }]),
        /Invalid override selector/,
        selector,
      );
    }
  });

  test('rejects a tag that is not a tag name', () => {
    for (const tag of ['', 'div p', 'a{', '1a', 'x'.repeat(41)]) {
      assert.throws(
        () => sanitizeOverrides([{ ...override, tag }]),
        /Invalid override selector/,
        tag,
      );
    }
  });

  test('limits how much one story can hold', () => {
    const many = Array.from({ length: 1001 }, (_, i) => ({
      ...override,
      selector: `> div:nth-of-type(${i + 1})`,
    }));
    assert.throws(() => sanitizeOverrides(many), /Too many edited elements/);
    assert.equal(sanitizeOverrides(many.slice(0, 1000)).length, 1000);

    const style = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`prop${i}`, 'x']));
    assert.throws(() => sanitizeOverrides([{ ...override, style }]), /Too many style properties/);

    const [clipped] = sanitizeOverrides([
      { ...override, label: 'l'.repeat(1000), source: 's'.repeat(1000) },
    ]);
    assert.equal(clipped!.label.length, 300);
    assert.equal(clipped!.source!.length, 300);
  });
});
