import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { loadCsf, printCsf } from 'storybook/internal/csf-tools';
import { exportKind, importSpecifier, pasteComponent, pasteInCsf } from '../src/node/paste.ts';
import {
  componentToJsx,
  type ComponentClip,
  parseClip,
  splitProps,
} from '../src/shared/component.ts';

const load = (code: string) => loadCsf(code, { makeTitle: (title) => title || 'x' }).parse();
const clip: ComponentClip = {
  name: 'Button',
  file: 'src/Button.tsx',
  props: { variant: 'primary', children: 'Follow' },
  omitted: [],
};
const paste = (
  code: string,
  story = 'Default',
  value = clip,
  kind: 'named' | 'default' = 'named',
) => {
  const csf = load(code);
  pasteInCsf(csf, story, value, './Button', kind);
  return printCsf(csf).code;
};

const plain = `import { Card } from './Card';
const meta = { title: 'Example/Card', component: Card };
export default meta;
export const Default = { args: { name: 'Jane' } };
`;

describe('componentToJsx', () => {
  test('writes strings as attributes and the string children as text', () => {
    assert.equal(componentToJsx(clip), '<Button variant="primary">Follow</Button>');
  });

  test('writes everything else as an expression, and self-closes without children', () => {
    const jsx = componentToJsx({
      ...clip,
      props: { disabled: true, count: 2, off: false, tags: ['a', 'b'], title: 'say "hi"' },
    });
    assert.equal(
      jsx,
      '<Button disabled count={2} off={false} tags={["a","b"]} title={"say \\"hi\\""} />',
    );
  });

  test('keeps characters that JSX would read as syntax out of text and attributes', () => {
    const jsx = componentToJsx({ ...clip, props: { label: 'a & b', children: '{x} <y>' } });
    assert.equal(jsx, '<Button label={"a & b"}>{"{x} <y>"}</Button>');
  });

  test('uses the local name the component is imported under', () => {
    assert.equal(componentToJsx(clip, 'Button2'), '<Button2 variant="primary">Follow</Button2>');
  });
});

describe('splitProps / parseClip', () => {
  test('leaves out props that are not plain data and names them', () => {
    const element = { $$typeof: Symbol.for('react.element'), type: 'b', props: {} };
    const { props, omitted } = splitProps({
      variant: 'primary',
      onClick: () => {},
      icon: element,
      date: new Date(0),
      ref: () => {},
      key: 'k',
      skipped: undefined,
      nested: { a: [1, { b: null }] },
      loop: [undefined],
    });
    assert.deepEqual(props, { variant: 'primary', nested: { a: [1, { b: null }] } });
    assert.deepEqual(omitted.sort(), ['date', 'icon', 'loop', 'onClick']);
  });

  test('accepts a valid clip and rejects what could not be written safely', () => {
    assert.deepEqual(parseClip(clip), clip);
    const bad: unknown[] = [
      null,
      { ...clip, name: 'button' },
      { ...clip, name: 'Button x' },
      { ...clip, name: 'A"><script' },
      { ...clip, file: '../../etc/passwd.tsx' },
      { ...clip, file: 'src/Button.txt' },
      { ...clip, file: 'src/"x".tsx' },
      { ...clip, props: [] },
      { ...clip, props: { onClick: () => {} } },
      { ...clip, props: { 'bad name': 1 } },
      { ...clip, props: { children: 'x'.repeat(20_000) } },
    ];
    for (const value of bad) assert.equal(typeof parseClip(value), 'string', JSON.stringify(value));
  });
});

describe('exportKind / importSpecifier', () => {
  const kind = (code: string, name = 'Button') => exportKind(code, 'x.tsx', name);

  test('finds named and default exports', () => {
    assert.equal(kind('export function Button() { return <b /> }'), 'named');
    assert.equal(kind('export const Button = () => <b />'), 'named');
    assert.equal(kind('export class Button {}'), 'named');
    assert.equal(kind('const B = 1; export { B as Button }'), 'named');
    assert.equal(kind('export default function Button() { return <b /> }'), 'default');
    assert.equal(kind('const Button = () => <b />; export default Button'), 'default');
  });

  test('does not find what is not exported, or code that does not parse', () => {
    assert.equal(kind('function Button() { return <b /> }'), undefined);
    assert.equal(kind('export const Other = 1'), undefined);
    assert.equal(kind('export const Button = ('), undefined);
  });

  test('writes a relative path without the extension', () => {
    assert.equal(importSpecifier('/p/src/stories/A.stories.tsx', '/p/src/Button.tsx'), '../Button');
    assert.equal(importSpecifier('/p/src/A.stories.tsx', '/p/src/Button.tsx'), './Button');
    assert.equal(importSpecifier('/p/src/A.stories.tsx', '/p/src/ui/Button.jsx'), './ui/Button');
  });
});

describe('pasteInCsf', () => {
  test('gives a story with no render one that shows the meta component and then the pasted one', () => {
    const output = paste(plain);
    assert.match(output, /import \{ Button \} from ['"]\.\/Button['"]/);
    assert.ok(
      output.includes(
        'render: (args) => <><Card {...args} /><Button variant="primary">Follow</Button></>',
      ),
      output,
    );
    assert.ok(output.includes("args: { name: 'Jane' }"), 'the rest of the story is kept');
  });

  test('wraps what an existing render returns', () => {
    const output = paste(
      plain.replace('{ args:', '{ render: (args) => <Card {...args} compact />, args:'),
    );
    assert.ok(
      output.includes(
        'render: (args) => <><Card {...args} compact /><Button variant="primary">Follow</Button></>',
      ),
      output,
    );
  });

  test('appends to a fragment instead of nesting one, so a second paste stacks up', () => {
    const once = paste(plain);
    const twice = paste(once, 'Default', {
      ...clip,
      props: { variant: 'secondary', children: 'Message' },
    });
    assert.ok(
      twice.includes(
        '<><Card {...args} /><Button variant="primary">Follow</Button><Button variant="secondary">Message</Button></>',
      ),
      twice,
    );
    assert.equal(twice.match(/import \{ Button \}/g)?.length, 1, 'the import is added once');
  });

  test('handles a block body that only returns, and keeps parameter types', () => {
    const output = paste(
      plain.replace(
        '{ args:',
        '{ render: function (args: object) { return (<Card {...args} />); }, args:',
      ),
    );
    assert.match(
      output,
      /render: function \(args: object\) \{ return \(<><Card \{\.\.\.args\} \/><Button/,
    );
  });

  test('copies the meta render into the story instead of changing it for every story', () => {
    const code = plain.replace(
      'component: Card }',
      'component: Card, render: (args) => <section><Card {...args} /></section> }',
    );
    const output = paste(code);
    assert.ok(
      output.includes('render: (args) => <><section><Card {...args} /></section><Button'),
      output,
    );
    assert.ok(
      output.includes('render: (args) => <section><Card {...args} /></section> }'),
      'meta unchanged',
    );
  });

  test('reuses an import it already has, and picks another name when the name is taken', () => {
    const reused = paste(`import { Button } from './Button.tsx';\n${plain}`);
    assert.equal(reused.match(/import \{ Button/g)?.length, 1);
    assert.ok(reused.includes('<Button variant="primary">'));

    const taken = paste(`import { Button } from '@other/ui';\n${plain}`);
    assert.match(taken, /import \{ Button as Button2 \} from ['"]\.\/Button['"]/);
    assert.ok(taken.includes('<Button2 variant="primary">Follow</Button2>'), taken);
  });

  test('imports a default export as a default import', () => {
    const output = paste(plain, 'Default', clip, 'default');
    assert.match(output, /import Button from ['"]\.\/Button['"]/);
  });

  test('copies a local helper that render points at, and handles the method shorthand', () => {
    const helper = paste(
      `const Template = (args) => <Card {...args} />;\n${plain.replace('{ args:', '{ render: Template, args:')}`,
    );
    assert.ok(
      helper.includes(
        'render: (args) => <><Card {...args} /><Button variant="primary">Follow</Button></>',
      ),
      helper,
    );
    assert.ok(
      helper.includes('const Template = (args) => <Card {...args} />;'),
      'the helper is unchanged',
    );

    const method = paste(
      plain.replace('{ args:', '{ render(args) { return <Card {...args} />; }, args:'),
    );
    assert.match(method, /render\(args\) \{ return <><Card \{\.\.\.args\} \/><Button/);
  });

  test('follows a spread to the render function an inherited story brings along', () => {
    const inherit = (code: string) => {
      const csf = load(`${code}export const Other = { ...Default, args: { name: 'Alex' } };\n`);
      pasteInCsf(csf, 'Other', clip, './Button', 'named', {
        editor: csf.editor,
        filePath: '/virtual/Card.stories.tsx',
      });
      return printCsf(csf).code;
    };
    const none = inherit(plain);
    assert.ok(
      none.includes(
        'render: (args) => <><Card {...args} /><Button variant="primary">Follow</Button></>',
      ),
      none,
    );

    const own = inherit(
      plain.replace('{ args:', '{ render: (args) => <section><Card {...args} /></section>, args:'),
    );
    assert.ok(
      own.includes('render: (args) => <><section><Card {...args} /></section><Button'),
      own,
    );
    const inherited =
      'export const Default = { render: (args) => <section><Card {...args} /></section>,';
    assert.ok(own.includes(inherited), 'the inherited story is unchanged');
  });

  test('refuses an inherited story when the spread cannot be followed', () => {
    const csf = load(`${plain}export const Other = { ...elsewhere(), args: {} };\n`);
    const references = { editor: csf.editor, filePath: '/virtual/a.tsx' };
    assert.throws(
      () => pasteInCsf(csf, 'Other', clip, './Button', 'named', references),
      /cannot be read/,
    );
  });

  test('refuses what it cannot rewrite, and leaves the file as it was', () => {
    const cases: [string, RegExp][] = [
      [
        plain.replace(
          '{ args:',
          '{ render: (args) => { const x = 1; return <Card {...args} x={x} />; }, args:',
        ),
        /single expression/,
      ],
      [
        plain.replace('{ args:', '{ render: async (args) => <Card {...args} />, args:'),
        /single expression/,
      ],
      [plain.replace('component: Card', 'title2: 1'), /no render function/],
      [plain.replace('{ args:', '{ render: renderFromElsewhere, args:'), /cannot be read/],
    ];
    for (const [code, message] of cases) {
      const csf = load(code);
      assert.throws(() => pasteInCsf(csf, 'Default', clip, './Button', 'named'), message);
      assert.equal(printCsf(csf).code, printCsf(load(code)).code, 'unchanged after a refusal');
    }
  });
});

describe('pasteComponent', () => {
  const setup = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'story-editor-paste-'));
    await mkdir(join(dir, 'src', 'stories'), { recursive: true });
    await writeFile(
      join(dir, 'src', 'Button.tsx'),
      'export function Button() { return <button />; }\n',
    );
    await writeFile(join(dir, 'src', 'Card.tsx'), 'export function Card() { return <div />; }\n');
    const file = join(dir, 'src', 'stories', 'Card.stories.tsx');
    await writeFile(file, plain.replace("'./Card'", "'../Card'"));
    return { dir, file };
  };
  const request = (value: unknown) => ({
    storyId: 'example-card--default',
    importPath: '',
    clip: value as ComponentClip,
  });

  test('adds the import and the component to the story file', async () => {
    const { dir, file } = await setup();
    const result = await pasteComponent(file, request(clip), dir, dir);
    assert.deepEqual(result, { name: 'Button', exportName: 'Default', omitted: [] });
    const output = await readFile(file, 'utf8');
    assert.match(output, /import \{ Button \} from ['"]\.\.\/Button['"]/);
    assert.match(output, /<Card \{\.\.\.args\} \/>/);
    assert.match(output, /<Button variant="primary">Follow<\/Button>/);
  });

  test('refuses to paste into a design page, which would never show it', async () => {
    const { dir, file } = await setup();
    const page = `export default { title: 'Example/Card' };
export const Default = { parameters: { storyEditor: { design: { version: 1, nodes: [] } } } };
`;
    await writeFile(file, page);
    await assert.rejects(pasteComponent(file, request(clip), dir, dir), /design page/);
    assert.equal(await readFile(file, 'utf8'), page);
  });

  test('pastes into stories whose parameters cannot be read, as before design pages', async () => {
    // The check that refuses a design page must not refuse a story only because it is built from
    // something else: a spread, a shared object, a call
    for (const story of [
      '{ ...Base }',
      '{ ...Base, parameters: { layout: "centered" } }',
      '{ parameters: shared }',
      '{ parameters: { ...shared } }',
      '{ parameters: { storyEditor: shared } }',
      '{ parameters: { storyEditor: { overrides: [] } } }',
      '{ parameters: makeParameters() }',
    ]) {
      const { dir, file } = await setup();
      await writeFile(
        file,
        `import { Card } from '../Card';
const shared = { layout: 'padded' };
const makeParameters = () => ({ layout: 'centered' });
const Base = { args: { name: 'Jane' } };
export default { title: 'Example/Card', component: Card };
export const Default = ${story};
`,
      );
      const result = await pasteComponent(file, request(clip), dir, dir);
      assert.equal(result.name, 'Button', story);
      assert.match(
        await readFile(file, 'utf8'),
        /<Button variant="primary">Follow<\/Button>/,
        story,
      );
    }
  });

  test('refuses a design page however its document is written', async () => {
    for (const parameters of [
      '{ storyEditor: { design: { version: 1, nodes: [] } } }',
      '{ storyEditor: { design: makeDesign() } }',
      '{ storyEditor: { overrides: [], design: null } }',
    ]) {
      const { dir, file } = await setup();
      const page = `import { Card } from '../Card';
const makeDesign = () => ({ version: 1, nodes: [] });
export default { title: 'Example/Card', component: Card };
export const Default = { parameters: ${parameters} };
`;
      await writeFile(file, page);
      await assert.rejects(
        pasteComponent(file, request(clip), dir, dir),
        /design page/,
        parameters,
      );
      assert.equal(await readFile(file, 'utf8'), page);
    }
  });

  test('reports the props that were not copied', async () => {
    const { dir, file } = await setup();
    const result = await pasteComponent(file, request({ ...clip, omitted: ['onClick'] }), dir, dir);
    assert.deepEqual(result.omitted, ['onClick']);
  });

  test('refuses components that are not exported, outside the project, or not source files', async () => {
    const { dir, file } = await setup();
    await writeFile(join(dir, 'src', 'data.json'), '{}');
    for (const bad of [
      { ...clip, name: 'Missing' },
      { ...clip, file: 'src/Nope.tsx' },
      { ...clip, file: '../outside/Button.tsx' },
      { ...clip, file: 'src/data.json' },
      { ...clip, file: 'node_modules/pkg/Button.tsx' },
    ]) {
      await assert.rejects(() => pasteComponent(file, request(bad), dir, dir), JSON.stringify(bad));
    }
    assert.doesNotMatch(await readFile(file, 'utf8'), /Button/);
  });

  test('refuses story files that cannot hold JSX', async () => {
    const { dir } = await setup();
    const file = join(dir, 'src', 'stories', 'Card.stories.ts');
    await writeFile(file, plain);
    await assert.rejects(() => pasteComponent(file, request(clip), dir, dir), /\.tsx or \.jsx/);
  });
});
