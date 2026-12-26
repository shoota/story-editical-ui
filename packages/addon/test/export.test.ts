import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseSync } from 'oxc-parser';
import { type ComponentImport, exportDesign, isPrintableImport } from '../src/shared/export.ts';

// The code the export prints is parsed back and compared with the document it came from, so what is
// checked is what the code means, not how it looks.

const button: ComponentImport = {
  source: '../components/Button',
  imported: 'Button',
  local: 'Button',
  tag: 'Button',
};
const imports = {
  'example-button--primary': button,
  'example-card--default': {
    source: '../components/Card',
    imported: 'default',
    local: 'Card',
    tag: 'Card',
  },
};

type Tree = { tag: string; attrs: Record<string, unknown>; children: (Tree | string)[] };
type Ast = Record<string, any>;

const evaluate = (node: Ast): unknown => {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'UnaryExpression':
      assert.equal(node.operator, '-');
      return -(evaluate(node.argument) as number);
    case 'ArrayExpression':
      return node.elements.map(evaluate);
    case 'ObjectExpression': {
      const result: Record<string, unknown> = {};
      for (const property of node.properties) {
        assert.equal(property.type, 'Property');
        const key = property.key.type === 'Identifier' ? property.key.name : property.key.value;
        Object.defineProperty(result, key, {
          value: evaluate(property.value),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      return result;
    }
    default:
      throw new Error(`Unexpected ${node.type} in an expression`);
  }
};

/** What JSX makes of the text between tags */
const jsxText = (raw: string) => {
  const lines = raw.split(/\r\n|\n|\r/);
  const kept: string[] = [];
  lines.forEach((line, index) => {
    let text = line.replace(/\t/g, ' ');
    if (index > 0) text = text.replace(/^ +/, '');
    if (index < lines.length - 1) text = text.replace(/ +$/, '');
    if (text) kept.push(text);
  });
  return kept.join(' ');
};

const tagName = (name: Ast): string =>
  name.type === 'JSXMemberExpression'
    ? `${tagName(name.object)}.${tagName(name.property)}`
    : name.name;

function convert(node: Ast): Tree | string | undefined {
  if (node.type === 'ParenthesizedExpression') return convert(node.expression);
  // `return null;` is a page with nothing in it
  if (node.type === 'Literal') return undefined;
  if (node.type === 'JSXText') return jsxText(node.value) || undefined;
  if (node.type === 'JSXExpressionContainer') {
    if (node.expression.type === 'JSXEmptyExpression') return undefined;
    return evaluate(node.expression) as string;
  }
  const attrs: Record<string, unknown> = {};
  for (const attribute of node.openingElement?.attributes ?? []) {
    const name = attribute.name.name as string;
    const value = attribute.value;
    attrs[name] =
      value === null
        ? true
        : value.type === 'JSXExpressionContainer'
          ? evaluate(value.expression)
          : value.value;
  }
  const children = (node.children ?? []).flatMap((child: Ast) => {
    const item = convert(child);
    return item === undefined ? [] : [item];
  });
  return {
    tag: node.type === 'JSXFragment' ? '<>' : tagName(node.openingElement.name),
    attrs,
    children,
  };
}

/** The tree the exported function returns, after checking that the code parses */
function treeOf(code: string): Tree | undefined {
  const { program, errors } = parseSync('Page.tsx', code, { lang: 'tsx' });
  assert.deepEqual(
    errors.map((error) => error.message),
    [],
    code,
  );
  const fn = (program.body as Ast[]).find((item) => item.type === 'ExportNamedDeclaration');
  const returned = fn?.declaration.body.body.find((item: Ast) => item.type === 'ReturnStatement');
  return returned?.argument ? (convert(returned.argument) as Tree) : undefined;
}

const doc = (nodes: unknown[]) => ({ version: 1, nodes });
const text = (id: string, value: string, extra: object = {}) => ({
  id,
  kind: 'text',
  text: value,
  ...extra,
});

describe('exportDesign', () => {
  test('prints the page as a component that returns what the page renders', () => {
    const { code, notes } = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'div',
          children: [
            { id: 'n2', kind: 'element', tag: 'h2', children: [text('n3', 'Welcome back')] },
            {
              id: 'n4',
              kind: 'component',
              story: 'example-button--primary',
              props: { variant: 'primary', disabled: true, count: 3, tags: ['a', 'b'] },
              children: [text('n5', 'Continue')],
            },
            { id: 'n6', kind: 'element', tag: 'img', attrs: { src: '/a.png', alt: 'An image' } },
          ],
        },
      ]),
      imports,
      name: 'Welcome',
    });
    assert.deepEqual(notes, []);
    assert.match(code, /^import \{ Button \} from "\.\.\/components\/Button";/);
    assert.match(code, /export function Welcome\(\) \{/);
    assert.deepEqual(treeOf(code), {
      tag: 'div',
      attrs: {},
      children: [
        { tag: 'h2', attrs: {}, children: ['Welcome back'] },
        {
          tag: 'Button',
          attrs: { variant: 'primary', disabled: true, count: 3, tags: ['a', 'b'] },
          children: ['Continue'],
        },
        { tag: 'img', attrs: { src: '/a.png', alt: 'An image' }, children: [] },
      ],
    });
  });

  test('imports the way the story file does: default, named with an alias, a member of a namespace', () => {
    const { code, notes } = exportDesign({
      doc: doc([
        { id: 'n1', kind: 'component', story: 'a--one' },
        { id: 'n2', kind: 'component', story: 'a--two' },
        { id: 'n3', kind: 'component', story: 'a--three' },
        { id: 'n4', kind: 'component', story: 'a--four' },
      ]),
      imports: {
        'a--one': { source: 'lib', imported: 'default', local: 'One', tag: 'One' },
        'a--two': { source: 'lib', imported: 'Two', local: 'Deux', tag: 'Deux' },
        'a--three': { source: 'lib', imported: '*', local: 'Ns', tag: 'Ns.Three' },
        // The same component for a second story is imported once
        'a--four': { source: 'lib', imported: 'default', local: 'One', tag: 'One' },
      },
    });
    assert.deepEqual(notes, []);
    assert.match(code, /import One, \{ Two as Deux \} from "lib";\nimport \* as Ns from "lib";/);
    assert.equal(code.match(/import One/g)?.length, 1);
    assert.deepEqual(
      treeOf(code)?.children.map((child) => (child as Tree).tag),
      ['One', 'Deux', 'Ns.Three', 'One'],
    );
  });

  test('any text, attribute and prop value comes out as the same value', () => {
    const hostile = [
      '"double" \'single\' `tick` ${x} {brace} </script> <!-- --> & &amp; \\ back\\slash',
      'two  spaces',
      ' leading and trailing ',
      'line one\nline two',
      'tab\there',
      '\u2028 separators \u2029',
      'emoji 😀 and \u00a0 no-break space',
      '*/ comment end /*',
      'plain words only',
    ];
    // An attribute holds no control character (the document refuses one)
    const attribute = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, ' ');
    const nodes = hostile.map((value, i) => ({
      id: `n${i + 1}`,
      kind: 'element',
      tag: 'p',
      attrs: { title: attribute(value) },
      children: [text(`n${i + 100}`, value)],
    }));
    const { code, notes } = exportDesign({ doc: doc(nodes), imports });
    assert.deepEqual(notes, []);
    const tree = treeOf(code)!;
    assert.deepEqual(
      tree.children.map((child) => (child as Tree).attrs.title),
      hostile.map(attribute),
    );
    assert.deepEqual(
      tree.children.map((child) => (child as Tree).children),
      hostile.map((value) => [value]),
    );
  });

  test('props that are not plain words come out as the same JSON, whatever their keys', () => {
    const value = {
      'a b': 1,
      'x"y': ['</div>', null, true, -0.5, 1e21],
      nested: { '\u2028': '\u2029', "it's": '`${1}`' },
    };
    const { code, notes } = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'component',
          story: 'example-button--primary',
          props: { data: value, label: 'He said "hi"', empty: '', zero: 0, off: false, none: null },
        },
      ]),
      imports,
    });
    assert.deepEqual(notes, []);
    assert.deepEqual((treeOf(code) as Tree).attrs, {
      data: value,
      label: 'He said "hi"',
      empty: '',
      zero: 0,
      off: false,
      none: null,
    });
  });

  test('a prop name that is not an attribute name is left out, and says so', () => {
    const { code, notes } = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'component',
          story: 'example-button--primary',
          props: { 'a b': 1, 'x{y}': 2, '1abc': 3, 'data-ok': 4, aria_ok: 5, '': 6 },
        },
      ]),
      imports,
    });
    assert.deepEqual((treeOf(code) as Tree).attrs, { 'data-ok': 4, aria_ok: 5 });
    assert.equal(notes.length, 4);
    assert.ok(notes.every((note) => /not a valid attribute name/.test(note)));
  });

  test('texts next to each other stay separate, and a text is never merged into its neighbour', () => {
    const { code } = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'p',
          children: [text('n2', 'Hello'), text('n3', 'world'), text('n4', ' '), text('n5', '')],
        },
      ]),
      imports,
    });
    // JSX would join "Hello" and "world" with a space if they were written as lines
    assert.deepEqual((treeOf(code) as Tree).children, ['Hello', 'world', ' ']);
  });

  test('child nodes replace the children prop, and without them the prop is the children', () => {
    const withKids = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'component',
          story: 'example-button--primary',
          props: { children: 'From the prop' },
          children: [text('n2', 'From the node')],
        },
      ]),
      imports,
    });
    assert.deepEqual((treeOf(withKids.code) as Tree).children, ['From the node']);
    const withProp = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'component',
          story: 'example-button--primary',
          props: { children: 'From the prop', label: 'x' },
        },
      ]),
      imports,
    });
    assert.deepEqual(treeOf(withProp.code), {
      tag: 'Button',
      attrs: { label: 'x' },
      children: ['From the prop'],
    });
  });

  test('what the page shows now is what is printed: nodes that follow an arg use its value', () => {
    const design = doc([
      {
        id: 'n1',
        kind: 'component',
        story: 'example-button--primary',
        props: { label: 'Fallback', size: 'm' },
        bind: { label: 'label' },
        children: [text('n2', 'Fallback text', { arg: 'caption' })],
      },
    ]);
    const shown = exportDesign({
      doc: design,
      imports,
      args: { label: 'Arg label', caption: 'Hi' },
    });
    assert.deepEqual(treeOf(shown.code), {
      tag: 'Button',
      attrs: { label: 'Arg label', size: 'm' },
      children: ['Hi'],
    });
    const fallback = exportDesign({ doc: design, imports, args: {} });
    assert.deepEqual(treeOf(fallback.code), {
      tag: 'Button',
      attrs: { label: 'Fallback', size: 'm' },
      children: ['Fallback text'],
    });
  });

  test('a component that cannot be imported is a comment, and the notes say why', () => {
    const { code, notes } = exportDesign({
      doc: doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'div',
          children: [
            { id: 'n2', kind: 'component', story: 'a--inline', name: 'Meter */ evil' },
            { id: 'n3', kind: 'component', story: 'a--missing' },
            { id: 'n4', kind: 'component', story: 'a--odd' },
          ],
        },
      ]),
      imports: {
        'a--inline': { error: 'The component is defined in the story file' },
        'a--odd': { source: 'x', imported: 'a b', local: 'A', tag: 'A' } as ComponentImport,
      },
    });
    assert.equal(notes.length, 3);
    assert.match(notes[0]!, /defined in the story file/);
    assert.deepEqual(treeOf(code), { tag: 'div', attrs: {}, children: [] });
    assert.ok(!/\*\/ evil/.test(code));
    assert.ok(!code.includes('import'));
  });

  test('two modules under one name: the second is not exported', () => {
    const { code, notes } = exportDesign({
      doc: doc([
        { id: 'n1', kind: 'component', story: 'a--one' },
        { id: 'n2', kind: 'component', story: 'a--two' },
      ]),
      imports: {
        'a--one': { source: 'one', imported: 'Card', local: 'Card', tag: 'Card' },
        'a--two': { source: 'two', imported: 'Card', local: 'Card', tag: 'Card' },
      },
    });
    assert.equal(notes.length, 1);
    assert.match(notes[0]!, /used for another module/);
    assert.deepEqual(treeOf(code), {
      tag: '<>',
      attrs: {},
      children: [{ tag: 'Card', attrs: {}, children: [] }],
    });
    assert.equal(code.match(/import/g)?.length, 1);
  });

  describe('edits', () => {
    const overrideOf = (selector: string, rest: object) => ({
      selector,
      tag: 'div',
      label: 'div',
      ...rest,
    });
    const page = doc([
      {
        id: 'n1',
        kind: 'element',
        tag: 'div',
        children: [
          { id: 'n2', kind: 'element', tag: 'p', children: [text('n3', 'Words')] },
          { id: 'n4', kind: 'component', story: 'example-button--primary' },
        ],
      },
    ]);

    test('the edits of an element become its style and class names', () => {
      const { code, notes } = exportDesign({
        doc: page,
        imports,
        overrides: [
          overrideOf('[data-se-node="n1"]', {
            style: { display: 'flex', rowGap: '8px', paddingTop: '4px' },
            classes: { add: ['row', 'wide'], remove: ['old'] },
          }),
          overrideOf('[data-se-node="n2"]', { hidden: true, style: { display: 'block' } }),
        ],
      });
      assert.deepEqual(notes, []);
      const tree = treeOf(code) as Tree;
      assert.equal(tree.attrs.className, 'row wide');
      assert.deepEqual(tree.attrs.style, { display: 'flex', rowGap: '8px', paddingTop: '4px' });
      // Hidden wins over a display set by the same edit, and the code has no key twice
      assert.deepEqual((tree.children[0] as Tree).attrs.style, { display: 'none' });
    });

    test('the text edit of an element that holds only text replaces its text', () => {
      const { code } = exportDesign({
        doc: page,
        imports,
        overrides: [overrideOf('[data-se-node="n2"]', { text: 'New words', textFrom: 'Words' })],
      });
      assert.deepEqual(((treeOf(code) as Tree).children[0] as Tree).children, ['New words']);
    });

    test('edits that a prop cannot carry are named, and never put in the code', () => {
      const { code, notes } = exportDesign({
        doc: page,
        imports,
        overrides: [
          overrideOf('[data-se-node="n4"]', { style: { color: 'red' } }),
          overrideOf('[data-se-node="n4"] > span:nth-of-type(1)', { hidden: true }),
          overrideOf('> div:nth-of-type(1)', { hidden: true }),
          overrideOf('[data-se-node="n1"]', { style: { color: 'url(https://evil.example/x)' } }),
        ],
      });
      assert.equal(notes.length, 3, notes.join('\n'));
      assert.ok(!code.includes('evil'));
      assert.ok(!code.includes('color'));
      assert.deepEqual(((treeOf(code) as Tree).children[1] as Tree).attrs, {});
    });
  });

  test('a document that is not valid exports nothing', () => {
    for (const bad of [
      null,
      'x',
      { version: 1, nodes: 'x' },
      doc([{ id: 'n1', kind: 'script' }]),
    ]) {
      const { code, notes } = exportDesign({ doc: bad, imports });
      assert.equal(code, '');
      assert.equal(notes.length, 1);
    }
  });

  test('the function is named safely, and a page of several roots is a fragment', () => {
    const many = doc([
      { id: 'n1', kind: 'element', tag: 'hr' },
      { id: 'n2', kind: 'element', tag: 'br' },
    ]);
    assert.match(exportDesign({ doc: many, imports, name: 'Landing' }).code, /function Landing\(/);
    for (const name of ['a b', 'lower', 'X; evil()', '', '1X']) {
      assert.match(exportDesign({ doc: many, imports, name }).code, /function Page\(/);
    }
    assert.deepEqual((treeOf(exportDesign({ doc: many, imports }).code) as Tree).tag, '<>');
    const empty = exportDesign({ doc: doc([]), imports });
    assert.match(empty.code, /return null;/);
    assert.equal(treeOf(empty.code), undefined);
  });

  test('a long list of nodes is printed, and the notes are capped', () => {
    const nodes = Array.from({ length: 200 }, (_, i) => ({
      id: `n${i + 1}`,
      kind: 'component',
      story: 'a--none',
    }));
    const { notes } = exportDesign({ doc: doc(nodes), imports: {} });
    assert.equal(notes.length, 50);
  });
});

describe('isPrintableImport', () => {
  const ok = { source: '../x', imported: 'Button', local: 'Button', tag: 'Button' };

  test('accepts what a story file can import', () => {
    assert.ok(isPrintableImport(ok));
    assert.ok(isPrintableImport({ ...ok, imported: 'default' }));
    assert.ok(isPrintableImport({ source: 'lib', imported: '*', local: 'ns', tag: 'ns.Root' }));
    assert.ok(isPrintableImport({ ...ok, imported: 'Button', local: 'B', tag: 'B.Group.Item' }));
  });

  test('refuses anything that could become code or an element', () => {
    for (const bad of [
      null,
      'Button',
      { ...ok, source: '' },
      { ...ok, source: 'x\n"; evil(); "' },
      { ...ok, source: 'x'.repeat(400) },
      { ...ok, imported: 'a b' },
      { ...ok, imported: '' },
      { ...ok, local: 'a-b' },
      { ...ok, local: 'a b', tag: 'a b' },
      { ...ok, tag: 'Button evil' },
      { ...ok, tag: 'Other' },
      { ...ok, tag: 'Button.' },
      { ...ok, tag: 'Button[0]' },
      // `<button>` would be an HTML element, not the component
      { ...ok, imported: 'button', local: 'button', tag: 'button' },
      { ...ok, source: 5 },
    ]) {
      assert.equal(isPrintableImport(bad), false, JSON.stringify(bad));
    }
  });
});
