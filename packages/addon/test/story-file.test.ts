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
  name: '標準',
  args: { name: '山田', tags: ['a'] },
};
`;

describe('duplicateInCsf', () => {
  test('args と型注釈を保ったまま複製し、name は引き継がない', () => {
    const csf = load(source);
    duplicateInCsf(csf, 'Default', 'DefaultCopy');
    const output = printCsf(csf).code;
    assert.ok(output.startsWith(source), '元のコードは変更しない');
    assert.match(output, /export const DefaultCopy: Story = \{\s+args: \{ name: '山田'/);
    assert.equal(load(output).stories.length, 2);
    assert.doesNotMatch(output.slice(source.length), /標準/);
  });

  test('override を parameters に書き込む', () => {
    const csf = load(source);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [override]);
    assert.match(printCsf(csf).code, /DefaultCopy[\s\S]*storyEditor: \{ overrides: \[/);
  });

  test('spread で引き継いだ parameters を失わない', () => {
    const csf = load(`import { Base } from './base';
export default { title: 'A/B' };
export const Default = { ...Base };
`);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [override]);
    assert.match(printCsf(csf).code, /\.\.\.Base\.parameters, storyEditor/);
  });

  test('CSF factories の Story も複製できる', () => {
    const csf = load(`import preview from '../.storybook/preview';
const meta = preview.meta({ title: 'A/B' });
export const Default = meta.story({ args: { a: 1 } });
`);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [override]);
    const output = printCsf(csf).code;
    assert.match(output, /export const DefaultCopy = meta\.story\(\{ args: \{ a: 1 \}, parameters/);
    assert.equal(load(output).stories.length, 2);
  });

  test('client 由来の文字列はコードとして解釈されない', () => {
    const label = `'\n}; throw new Error("x"); // \` \${1} \\`;
    const csf = load(source);
    duplicateInCsf(csf, 'Default', 'DefaultCopy', [{ ...override, label }]);
    const copy = load(printCsf(csf).code).storyObject('DefaultCopy');
    assert.ok(copy?.ok);
    const saved = copy.object.getValue(['parameters', 'storyEditor', 'overrides']) as any;
    assert.equal(saved[0].label, label);
  });

  test('使用済みの名前・不正な名前・CSF2 は拒否し、ファイルを変えない', () => {
    for (const [code, name] of [
      [source, 'Default'],
      [source, '1abc'],
      [source, 'a;b'],
      [`export default { title: 'A' };\nexport const Default = T.bind({});\n`, 'Copy'],
    ] as const) {
      const csf = load(code);
      assert.throws(() => duplicateInCsf(csf, 'Default', name), `${name} は拒否される`);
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

  test('複製した Story の ID を返し、保存と削除ができる', async () => {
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

  test('プロジェクト外・Story 以外・symlink 経由の脱出は拒否する', async () => {
    const { dir } = await setup();
    const outside = await setup();
    await symlink(outside.file, join(dir, 'Link.stories.ts'));
    await writeFile(join(dir, 'plain.ts'), '');

    assert.ok(await resolveStoryFile('./Card.stories.ts', dir, dir));
    for (const path of ['./plain.ts', outside.file, './Link.stories.ts', './none.stories.ts', 1]) {
      await assert.rejects(() => resolveStoryFile(path, dir, dir));
    }
  });

  test('CSS を壊す値は保存しない', () => {
    const [result] = sanitizeOverrides([
      { ...override, style: { marginTop: '1px } body {', marginLeft: '4px', color: 'red' } },
    ]);
    // color は編集できるプロパティなので残り、CSS を壊す marginTop だけが落ちる
    assert.deepEqual(result!.style, { marginLeft: '4px', color: 'red' });
    assert.throws(() => sanitizeOverrides([{ ...override, selector: '> a {}' }]));
  });
});
