import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { resolveExportImports } from '../src/node/export.ts';
import { MAX_EXPORT_STORIES } from '../src/shared/protocol.ts';

const TARGET = 'src/Target.stories.tsx';
const project = async (files: Record<string, string>) => {
  const dir = await mkdtemp(join(tmpdir(), 'story-editor-export-'));
  for (const [name, content] of Object.entries({ [TARGET]: 'export default {};\n', ...files })) {
    await mkdir(join(dir, name, '..'), { recursive: true });
    await writeFile(join(dir, name), content);
  }
  return dir;
};
const resolve = (
  dir: string,
  stories: { storyId: string; importPath: string }[],
  target = TARGET,
) => resolveExportImports({ target, stories }, dir, dir);

const stories = (component: string, imports: string, extra = '') => `${imports}
${extra}
const meta = { title: 'Example/Thing', component: ${component} };
export default meta;
export const Primary = {};
`;

describe('resolveExportImports', () => {
  test('reads how a story file imports the component of its stories', async () => {
    const dir = await project({
      'src/Named.stories.tsx': stories('Button', "import { Button } from './Button';"),
      'src/Default.stories.tsx': stories('Card', "import Card from './Card';"),
      'src/Alias.stories.tsx': stories('Btn', "import { Button as Btn } from '../ui';"),
      'src/Member.stories.tsx': stories('Tabs.Root', "import * as Tabs from '@lib/tabs';"),
      'src/Package.stories.tsx': stories('Button', "import { Button } from '@radix-ui/themes';"),
    });
    const answers = await resolve(dir, [
      { storyId: 'example-thing--primary', importPath: 'src/Named.stories.tsx' },
      { storyId: 'example-card--primary', importPath: 'src/Default.stories.tsx' },
      { storyId: 'example-alias--primary', importPath: 'src/Alias.stories.tsx' },
      { storyId: 'example-member--primary', importPath: 'src/Member.stories.tsx' },
      { storyId: 'example-package--primary', importPath: 'src/Package.stories.tsx' },
    ]);
    // The ids are the file's own (the title is the same in each file, so only the first matches)
    assert.deepEqual(Object.keys(answers).length, 5);
    assert.deepEqual(answers['example-thing--primary'], {
      source: './Button',
      imported: 'Button',
      local: 'Button',
      tag: 'Button',
    });
    assert.deepEqual(answers['example-card--primary'], {
      source: './Card',
      imported: 'default',
      local: 'Card',
      tag: 'Card',
    });
    assert.deepEqual(answers['example-alias--primary'], {
      source: '../ui',
      imported: 'Button',
      local: 'Btn',
      tag: 'Btn',
    });
    assert.deepEqual(answers['example-member--primary'], {
      source: '@lib/tabs',
      imported: '*',
      local: 'Tabs',
      tag: 'Tabs.Root',
    });
    assert.deepEqual(answers['example-package--primary'], {
      source: '@radix-ui/themes',
      imported: 'Button',
      local: 'Button',
      tag: 'Button',
    });
  });

  test('a part of a named export (Radix Themes: import { Callout }, component: Callout.Root)', async () => {
    const dir = await project({
      'src/Root.stories.tsx': stories(
        'Callout.Root',
        "import { Callout } from '@radix-ui/themes';",
      ),
      'src/Text.stories.tsx': stories(
        'Callout.Text',
        "import { Callout, Button } from '@radix-ui/themes';",
      ),
    });
    const answers = await resolve(dir, [
      { storyId: 'example-thing--primary', importPath: 'src/Root.stories.tsx' },
      { storyId: 'example-text--primary', importPath: 'src/Text.stories.tsx' },
    ]);
    // The package is kept as written (it is not a path to rebase), and the member is the tag
    assert.deepEqual(answers['example-thing--primary'], {
      source: '@radix-ui/themes',
      imported: 'Callout',
      local: 'Callout',
      tag: 'Callout.Root',
    });
    // A second part of the same component comes from the same package, next to `Button`
    assert.deepEqual(answers['example-text--primary'], {
      source: '@radix-ui/themes',
      imported: 'Callout',
      local: 'Callout',
      tag: 'Callout.Text',
    });
    assert.deepEqual(Object.keys(answers).length, 2);
  });

  test('relative imports are made relative to the file the code goes next to', async () => {
    const dir = await project({
      'src/components/Button.stories.tsx': stories('Button', "import { Button } from './Button';"),
      'src/components/Deep.stories.tsx': stories('Deep', "import Deep from '../shared/Deep';"),
      'src/components/Lib.stories.tsx': stories('Lib', "import { Lib } from '@lib/ui';"),
      'src/screens/Page.stories.tsx': 'export default {};\nexport const Default = {};\n',
      'src/Top.stories.tsx': 'export default {};\nexport const Default = {};\n',
    });
    const all = [
      { storyId: 'a--primary', importPath: 'src/components/Button.stories.tsx' },
      { storyId: 'b--primary', importPath: 'src/components/Deep.stories.tsx' },
      { storyId: 'c--primary', importPath: 'src/components/Lib.stories.tsx' },
    ];
    const fromScreens = await resolve(dir, all, 'src/screens/Page.stories.tsx');
    assert.equal((fromScreens['a--primary'] as { source: string }).source, '../components/Button');
    assert.equal((fromScreens['b--primary'] as { source: string }).source, '../shared/Deep');
    // A package or an alias is the same wherever the code goes
    assert.equal((fromScreens['c--primary'] as { source: string }).source, '@lib/ui');
    const fromTop = await resolve(dir, all, 'src/Top.stories.tsx');
    assert.equal((fromTop['a--primary'] as { source: string }).source, './components/Button');
    assert.equal((fromTop['b--primary'] as { source: string }).source, './shared/Deep');
    // The code can go next to the component itself
    const beside = await resolve(dir, all, 'src/components/Lib.stories.tsx');
    assert.equal((beside['a--primary'] as { source: string }).source, './Button');
    assert.equal((beside['b--primary'] as { source: string }).source, '../shared/Deep');
  });

  test('a module that is the folder itself, its parent, or a folder with a dot in its name', async () => {
    const dir = await project({
      'src/components/Dot.stories.tsx': stories('Dot', "import { Dot } from '.';"),
      'src/components/Up.stories.tsx': stories('Up', "import { Up } from '..';"),
      'src/components/Hidden.stories.tsx': stories(
        'Hidden',
        "import { Hidden } from './.hidden/x';",
      ),
      'src/screens/Page.stories.tsx': 'export default {};\nexport const Default = {};\n',
    });
    const answers = await resolve(
      dir,
      [
        { storyId: 'a--primary', importPath: 'src/components/Dot.stories.tsx' },
        { storyId: 'b--primary', importPath: 'src/components/Up.stories.tsx' },
        { storyId: 'c--primary', importPath: 'src/components/Hidden.stories.tsx' },
      ],
      'src/screens/Page.stories.tsx',
    );
    const source = (id: string) => (answers[id] as { source: string }).source;
    assert.equal(source('a--primary'), '../components');
    assert.equal(source('b--primary'), '..');
    assert.equal(source('c--primary'), '../components/.hidden/x');
    // From the folder itself
    const same = await resolve(
      dir,
      [
        { storyId: 'a--primary', importPath: 'src/components/Dot.stories.tsx' },
        { storyId: 'b--primary', importPath: 'src/components/Up.stories.tsx' },
        { storyId: 'c--primary', importPath: 'src/components/Hidden.stories.tsx' },
      ],
      'src/components/Dot.stories.tsx',
    );
    assert.equal((same['a--primary'] as { source: string }).source, '.');
    assert.equal((same['b--primary'] as { source: string }).source, '..');
    assert.equal((same['c--primary'] as { source: string }).source, './.hidden/x');
  });

  test('a story file that several stories of a page share is read once', async () => {
    const dir = await project({
      'src/Button.stories.tsx': `${stories('Button', "import { Button } from './Button';")}export const Secondary = {};\n`,
    });
    const answers = await resolve(dir, [
      { storyId: 'a--primary', importPath: 'src/Button.stories.tsx' },
      { storyId: 'a--secondary', importPath: 'src/Button.stories.tsx' },
    ]);
    assert.equal((answers['a--primary'] as { tag: string }).tag, 'Button');
    assert.equal((answers['a--secondary'] as { tag: string }).tag, 'Button');
  });

  test('the file the code goes next to must be a story file of the project', async () => {
    const dir = await project({
      'src/Ok.stories.tsx': stories('Button', "import { Button } from './Button';"),
      'secret.txt': 'x',
    });
    for (const target of ['secret.txt', '../x.stories.tsx', 'src/Missing.stories.tsx', 5]) {
      await assert.rejects(
        resolveExportImports(
          {
            target: target as string,
            stories: [{ storyId: 'a--primary', importPath: 'src/Ok.stories.tsx' }],
          },
          dir,
          dir,
        ),
        /story files|not found|outside/i,
      );
    }
  });

  test('says why a component cannot be imported, and goes on with the others', async () => {
    const dir = await project({
      'src/Inline.stories.tsx': stories('Meter', '', 'const Meter = () => null;'),
      'src/None.stories.tsx': `export default { title: 'Example/None' };\nexport const Primary = {};\n`,
      'src/Call.stories.tsx': stories('make()', "import { make } from './make';"),
      'src/Lower.stories.tsx': stories('button', "import { button } from './x';"),
      'src/Ok.stories.tsx': stories('Button', "import { Button } from './Button';"),
      'notes.md': 'x',
    });
    const answers = await resolve(dir, [
      { storyId: 'example-inline--primary', importPath: 'src/Inline.stories.tsx' },
      { storyId: 'example-none--primary', importPath: 'src/None.stories.tsx' },
      { storyId: 'example-call--primary', importPath: 'src/Call.stories.tsx' },
      { storyId: 'example-lower--primary', importPath: 'src/Lower.stories.tsx' },
      { storyId: 'example-ok--primary', importPath: 'src/Ok.stories.tsx' },
      { storyId: 'example-missing--primary', importPath: 'src/Missing.stories.tsx' },
      { storyId: 'example-md--primary', importPath: 'notes.md' },
      { storyId: 'example-outside--primary', importPath: '../outside.stories.tsx' },
    ]);
    const error = (id: string) => (answers[id] as { error: string }).error;
    assert.match(error('example-inline--primary'), /defined there/);
    assert.match(error('example-none--primary'), /declare no `component`/);
    assert.match(error('example-call--primary'), /not a name/);
    assert.match(error('example-lower--primary'), /cannot be written as code/);
    assert.match(error('example-missing--primary'), /not found/i);
    assert.match(error('example-md--primary'), /Only story files/);
    assert.match(error('example-outside--primary'), /not found|outside the project/i);
    assert.equal((answers['example-ok--primary'] as { tag: string }).tag, 'Button');
  });

  test('a story id that is not one, or a list that is not a list, is not read', async () => {
    const dir = await project({
      'src/Ok.stories.tsx': stories('Button', "import { Button } from './Button';"),
    });
    const answers = await resolve(dir, [
      { storyId: '__proto__', importPath: 'src/Ok.stories.tsx' },
      { storyId: 'constructor', importPath: 'src/Ok.stories.tsx' },
      { storyId: 5 as unknown as string, importPath: 'src/Ok.stories.tsx' },
      null as never,
      { storyId: 'example-thing--primary', importPath: 5 as unknown as string },
    ]);
    assert.deepEqual(Object.keys(answers), ['example-thing--primary']);
    assert.match(
      (answers['example-thing--primary'] as { error: string }).error,
      /Only story files/,
    );
    for (const bad of [undefined, null, 'x', {}, { stories: 'x', target: 'src/Ok.stories.tsx' }]) {
      await assert.rejects(resolveExportImports(bad as never, dir, dir), /at most/);
    }
  });

  test('at most MAX_EXPORT_STORIES stories at a time', async () => {
    const dir = await project({});
    const many = Array.from({ length: MAX_EXPORT_STORIES + 1 }, (_, i) => ({
      storyId: `a--s${i}`,
      importPath: 'src/x.stories.tsx',
    }));
    await assert.rejects(resolve(dir, many), /at most/);
  });
});
