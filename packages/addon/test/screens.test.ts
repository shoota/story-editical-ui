import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { loadCsf } from 'storybook/internal/csf-tools';
import { createScreen, screenSource } from '../src/node/screen.ts';
import { duplicateStory, saveOverrides, StoryEditorError } from '../src/node/story-file.ts';
import type { DesignDoc } from '../src/shared/design.ts';
import type { ElementOverride } from '../src/shared/protocol.ts';

const page: DesignDoc = {
  version: 1,
  nodes: [
    {
      id: 'n1',
      kind: 'component',
      story: 'example-button--primary',
      props: { variant: 'primary' },
      children: [{ id: 'n2', kind: 'text', text: 'Go' }],
    },
  ],
};
const override: ElementOverride = {
  selector: '[data-se-node="n1"]',
  tag: 'button',
  label: 'button',
  style: { color: 'red' },
};

const storyFile = `export default { title: 'Screens/Checkout' };
export const Default = {
  parameters: { storyEditor: { design: ${JSON.stringify(page)} } },
};
`;

const setup = async (content = storyFile) => {
  const dir = await mkdtemp(join(tmpdir(), 'se-screens-'));
  const file = join(dir, 'Checkout.stories.tsx');
  await writeFile(file, content);
  return { dir, file };
};
const request = (extra: object = {}) => ({
  storyId: 'screens-checkout--default',
  importPath: 'x',
  overrides: [] as ElementOverride[],
  ...extra,
});

describe('saving a design page', () => {
  test('writes the document next to the overrides', async () => {
    const { file } = await setup(
      `export default { title: 'Screens/Checkout' };\nexport const Default = {};\n`,
    );
    await saveOverrides(file, request({ overrides: [override], design: page }));
    const out = await readFile(file, 'utf8');
    assert.match(out, /storyEditor/);
    assert.match(out, /example-button--primary/);
    assert.equal(loadCsf(out, { makeTitle: (t) => t || 'x' }).parse().stories.length, 1);
  });

  test('keeps the document when only the overrides are saved', async () => {
    const { file } = await setup();
    await saveOverrides(file, request({ overrides: [override] }));
    const out = await readFile(file, 'utf8');
    assert.match(out, /example-button--primary/);
    assert.match(out, /color: ['"]red['"]/);
    // And again with nothing left to override: the page is still there
    await saveOverrides(file, request({ overrides: [] }));
    const after = await readFile(file, 'utf8');
    assert.match(after, /example-button--primary/);
    assert.doesNotMatch(after, /color/);
  });

  test('replaces the document, and removes it when asked to', async () => {
    const { file } = await setup();
    const next: DesignDoc = { version: 1, nodes: [{ id: 'n1', kind: 'element', tag: 'hr' }] };
    await saveOverrides(file, request({ design: next }));
    const out = await readFile(file, 'utf8');
    assert.doesNotMatch(out, /example-button--primary/);
    assert.match(out, /tag: ['"]hr['"]/);
    await saveOverrides(file, request({ design: null }));
    assert.doesNotMatch(await readFile(file, 'utf8'), /storyEditor/);
  });

  test('writes text that is hard to quote, and reads it back as it was', async () => {
    const tricky =
      'He said "hi" \\ it\'s `x` ${y} */ // <script>alert(1)</script>\nline two \u2028 ✓';
    const oneLine = tricky.split('\n')[0]!;
    const { file } = await setup(
      `export default { title: 'Screens/Checkout' };\nexport const Default = {};\n`,
    );
    const design: DesignDoc = {
      version: 1,
      nodes: [
        { id: 'n1', kind: 'text', text: tricky },
        {
          id: 'n2',
          kind: 'element',
          tag: 'a',
          name: oneLine.slice(0, 60),
          attrs: { title: oneLine.slice(0, 100) },
        },
      ],
    };
    await saveOverrides(file, request({ design }));
    const out = await readFile(file, 'utf8');
    const read = loadCsf(out, { makeTitle: (t) => t || 'x' }).parse();
    const story = read.storyObject('Default');
    assert.ok(story?.ok);
    const value = story.ok
      ? story.object.getValue(['parameters', 'storyEditor', 'design'])
      : undefined;
    assert.deepEqual(value, design);
  });

  test('refuses a hostile document and writes nothing', async () => {
    const { file } = await setup();
    const before = await readFile(file, 'utf8');
    for (const design of [
      { version: 1, nodes: [{ id: 'n1', kind: 'element', tag: 'script' }] },
      {
        version: 1,
        nodes: [{ id: 'n1', kind: 'component', story: 'a--b', props: { onClick: 'x' } }],
      },
      {
        version: 1,
        nodes: [{ id: 'n1', kind: 'element', tag: 'a', attrs: { href: 'javascript:alert(1)' } }],
      },
      'text',
      [],
      { version: 1, nodes: 'x' },
    ]) {
      await assert.rejects(saveOverrides(file, request({ design })), StoryEditorError);
    }
    assert.equal(await readFile(file, 'utf8'), before);
  });

  test('refuses an override whose selector is not one of the allowed shapes', async () => {
    const { file } = await setup();
    await assert.rejects(
      saveOverrides(
        file,
        request({ overrides: [{ ...override, selector: '[data-se-node="n1"] span' }] }),
      ),
      StoryEditorError,
    );
  });

  test('refuses to write a document when the feature is off, but still saves overrides', async () => {
    const { file } = await setup();
    await assert.rejects(saveOverrides(file, request({ design: page }), false), /turned off/);
    await saveOverrides(file, request({ overrides: [override] }), false);
    assert.match(await readFile(file, 'utf8'), /example-button--primary/);
  });

  test('does not replace a document it cannot read', async () => {
    const { file } = await setup(`import { makeDesign } from './design';
export default { title: 'Screens/Checkout' };
export const Default = { parameters: { storyEditor: { design: makeDesign() } } };
`);
    const before = await readFile(file, 'utf8');
    await assert.rejects(
      saveOverrides(file, request({ overrides: [override] })),
      /The design in this story is not valid/,
    );
    assert.equal(await readFile(file, 'utf8'), before);
    // The manager sends the whole document it has, which is then what the file gets
    await saveOverrides(file, request({ overrides: [override], design: page }));
    assert.match(await readFile(file, 'utf8'), /example-button--primary/);
  });

  test('a duplicate of a page keeps the document', async () => {
    const { file } = await setup();
    await duplicateStory(file, { ...request({ overrides: [override] }), newName: 'Second' });
    const out = await readFile(file, 'utf8');
    assert.equal(out.match(/example-button--primary/g)?.length, 2);
  });
});

describe('design pages switched off', () => {
  test('a duplicate that carries a document is refused, one without is not', async () => {
    const { file } = await setup();
    const before = await readFile(file, 'utf8');
    await assert.rejects(
      duplicateStory(
        file,
        { ...request({ overrides: [override], design: page }), newName: 'Second' },
        false,
      ),
      /turned off/,
    );
    assert.equal(await readFile(file, 'utf8'), before);
    await duplicateStory(
      file,
      { storyId: request({}).storyId, importPath: '', newName: 'Third', overrides: [override] },
      false,
    );
    assert.match(await readFile(file, 'utf8'), /Third/);
  });
});

describe('createScreen', () => {
  test('writes a story file that holds an empty page', async () => {
    const { dir, file } = await setup();
    const result = await createScreen(file, { name: 'Profile' }, dir);
    assert.equal(result.file, 'Profile.stories.tsx');
    assert.equal(result.storyId, 'screens-profile--default');
    const out = await readFile(join(dir, 'Profile.stories.tsx'), 'utf8');
    const csf = loadCsf(out, { makeTitle: (t) => t || 'x' }).parse();
    assert.equal(csf.stories[0]?.id, 'screens-profile--default');
    assert.match(out, /design: \{ version: 1, nodes: \[\] \}/);
  });

  test('never overwrites a file', async () => {
    const { dir, file } = await setup();
    await writeFile(join(dir, 'Taken.stories.tsx'), 'mine');
    await assert.rejects(createScreen(file, { name: 'Taken' }, dir), /already exists/);
    assert.equal(await readFile(join(dir, 'Taken.stories.tsx'), 'utf8'), 'mine');
  });

  test('only writes next to the neighbor, under a name that is just a name', async () => {
    const { dir, file } = await setup();
    for (const name of [
      '../Evil',
      'a/b',
      'lower',
      '',
      ' Spaces',
      'Has Space',
      'X'.repeat(41),
      'Ünï',
      'A.b',
      'A\u0000',
      7,
      null,
      undefined,
      {},
    ]) {
      await assert.rejects(
        createScreen(file, { name: name as string }, dir),
        StoryEditorError,
        String(name),
      );
    }
    assert.deepEqual(await readdir(dir), ['Checkout.stories.tsx']);
  });

  test('the source it writes is a valid design', () => {
    assert.match(screenSource('Profile'), /title: 'Screens\/Profile'/);
  });
});

describe('which frameworks get the design page renderer', () => {
  test('React ones do, by name or by the absolute path of the package', async () => {
    const { isReactFramework } = await import('../src/preset.ts');
    for (const name of [
      '@storybook/react-vite',
      '@storybook/react-webpack5',
      '@storybook/nextjs',
      '@storybook/nextjs-vite',
      '@storybook/react-native-web-vite',
      'storybook-react-rsbuild',
      '/work/app/node_modules/@storybook/react-vite',
      '/work/app/node_modules/.pnpm/@storybook+react-vite@11.0.1/node_modules/@storybook/react-vite/',
      'C:\\work\\node_modules\\@storybook\\react-vite',
    ]) {
      assert.equal(isReactFramework(name), true, name);
    }
    for (const name of [
      '@storybook/preact-vite',
      '@storybook/vue3-vite',
      '@storybook/web-components-vite',
      '/home/react/projects/app/node_modules/@storybook/vue3-vite',
      '/work/app/node_modules/@storybook/angular',
      '',
    ]) {
      assert.equal(isReactFramework(name), false, name);
    }
  });
});

describe('screen names', () => {
  test('reserved Windows file names are refused', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'story-editor-screen-'));
    await writeFile(join(dir, 'Neighbor.stories.tsx'), "export default { title: 'A' };\n");
    for (const name of ['Con', 'Nul', 'Aux', 'Prn', 'Com1', 'Lpt9']) {
      await assert.rejects(
        createScreen(join(dir, 'Neighbor.stories.tsx'), { name }, dir),
        /capital letter/,
        name,
      );
    }
  });
});
