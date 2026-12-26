import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  boundArgs,
  type DesignDoc,
  type DesignNode,
  findNode,
  isBoundValue,
  propsOf,
  sanitizeDesign,
  textOf,
} from '../src/shared/design.ts';
import { routeArg, routeText } from '../src/shared/design-args.ts';
import {
  duplicateNode,
  linkProp,
  linkText,
  setProp,
  setText,
  unwrapNode,
  wrapNode,
} from '../src/shared/design-ops.ts';

const tx = (id: string, text: string, arg?: string): DesignNode =>
  ({ id, kind: 'text', text, ...(arg ? { arg } : {}) }) as DesignNode;
const page = (): DesignDoc => {
  const result = sanitizeDesign({
    version: 1,
    nodes: [
      {
        id: 'n1',
        kind: 'element',
        tag: 'div',
        children: [
          { id: 'n2', kind: 'element', tag: 'h2', children: [tx('n3', 'Welcome')] },
          { id: 'n4', kind: 'element', tag: 'p', children: [tx('n5', 'Hello', 'greeting')] },
          {
            id: 'n6',
            kind: 'component',
            story: 'example-profilecard--default',
            props: { name: 'Jane', role: 'Jane', bio: 'Maintains it' },
            bind: { bio: 'about' },
          },
          {
            id: 'n7',
            kind: 'component',
            story: 'example-button--primary',
            props: { variant: 'primary' },
            children: [tx('n8', 'Continue')],
          },
        ],
      },
    ],
  });
  assert.ok(result.ok, JSON.stringify(result));
  return result.doc;
};
const ok = <T extends object>(result: T | { error: string }) => {
  assert.ok(!('error' in result), 'error' in result ? result.error : '');
  return result as T;
};

describe('a document that follows args', () => {
  test('keeps the arg of a text and the binds of a component', () => {
    const doc = page();
    assert.equal((findNode(doc, 'n5') as { arg?: string }).arg, 'greeting');
    assert.deepEqual((findNode(doc, 'n6') as { bind?: object }).bind, { bio: 'about' });
    assert.deepEqual(boundArgs(doc).sort(), ['about', 'greeting']);
  });

  test('refuses names that are not arg names, and binds that are not allowed', () => {
    const bad = (node: object) =>
      assert.equal(sanitizeDesign({ version: 1, nodes: [node] }).ok, false, JSON.stringify(node));
    for (const arg of ['', 'a-b', '__proto__', 'constructor', 5, null, {}, 'x'.repeat(61)]) {
      bad({ id: 'n1', kind: 'text', text: 'x', arg });
    }
    const component = { id: 'n1', kind: 'component', story: 'a--b' };
    for (const bind of [
      { onClick: 'x' },
      { onclick: 'x' },
      { key: 'x' },
      { ref: 'x' },
      { style: 'x' },
      { __proto__x: 'x', constructor: 'x' },
      { label: '__proto__' },
      { label: 'a b' },
      { label: 5 },
      [],
      'x',
    ]) {
      bad({ ...component, bind });
    }
    bad({
      ...component,
      bind: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`p${i}`, 'a'])),
    });
    // `arg` belongs to text and `bind` to components
    bad({ id: 'n1', kind: 'element', tag: 'p', arg: 'x' });
    bad({ id: 'n1', kind: 'text', text: 'x', bind: { a: 'b' } });
    bad({ ...component, arg: 'x' });
  });

  test('a page follows at most 50 different args', () => {
    const texts = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: `n${i + 1}`,
        kind: 'text',
        text: 'x',
        arg: `a${i}`,
      }));
    assert.equal(sanitizeDesign({ version: 1, nodes: texts(50) }).ok, true);
    const over = sanitizeDesign({ version: 1, nodes: texts(51) });
    assert.equal(over.ok, false);
    // The same arg followed many times is one arg
    const same = Array.from({ length: 80 }, (_, i) => ({
      id: `n${i + 1}`,
      kind: 'text',
      text: 'x',
      arg: 'one',
    }));
    assert.equal(sanitizeDesign({ version: 1, nodes: same }).ok, true);
  });

  test('refuses a bind key that reaches the prototype even when built from JSON', () => {
    const node = JSON.parse(
      '{"id":"n1","kind":"component","story":"a--b","bind":{"__proto__":"x"}}',
    );
    assert.equal(sanitizeDesign({ version: 1, nodes: [node] }).ok, false);
  });
});

describe('what a page shows when it follows args', () => {
  const doc = page();
  const text = findNode(doc, 'n5') as Extract<DesignNode, { kind: 'text' }>;
  const card = findNode(doc, 'n6') as Extract<DesignNode, { kind: 'component' }>;

  test('a text shows its arg when that is a string, and its own text otherwise', () => {
    assert.equal(textOf(text, { greeting: 'Hi there' }), 'Hi there');
    assert.equal(textOf(text, {}), 'Hello');
    assert.equal(textOf(text, undefined), 'Hello');
    assert.equal(textOf(text, { greeting: 3 }), 'Hello');
    assert.equal(textOf(text, { greeting: 'x'.repeat(2001) }), 'Hello');
    assert.equal(textOf(text, { other: 'x' }), 'Hello');
    // A text that follows nothing never reads an arg, whatever its text is called
    assert.equal(textOf(findNode(doc, 'n3') as never, { n3: 'x', Welcome: 'y' }), 'Welcome');
  });

  test('a component takes the args its props follow, over its own values', () => {
    assert.equal(propsOf(card, { about: 'About me' }).bio, 'About me');
    assert.equal(propsOf(card, {}).bio, 'Maintains it');
    assert.equal(propsOf(card, { about: 4 }).bio, 4);
    assert.equal(propsOf(card, { about: true }).bio, true);
    // Props it does not follow are left alone
    assert.equal(propsOf(card, { about: 'x', name: 'Other' }).name, 'Jane');
    assert.deepEqual(propsOf(card, undefined), { name: 'Jane', role: 'Jane', bio: 'Maintains it' });
  });

  test('an arg that is not a value a prop may take is not used', () => {
    for (const value of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<b>x']) {
      assert.equal(propsOf(card, { about: value }).bio, 'Maintains it', value);
    }
    for (const value of [{}, [], null, undefined, () => 1, Number.NaN, 'x'.repeat(2001)]) {
      assert.equal(propsOf(card, { about: value as never }).bio, 'Maintains it');
    }
    assert.equal(isBoundValue('bio', 'Plain text with Data: in it'), true);
    assert.equal(isBoundValue('onClick', 'x'), false);
    assert.equal(isBoundValue('__proto__', 'x'), false);
  });

  test('the result is a new object, so the document is never written to', () => {
    const before = JSON.stringify(card);
    propsOf(card, { about: 'x' }).bio = 'changed';
    assert.equal(JSON.stringify(card), before);
  });
});

describe('where a text edit on the canvas goes', () => {
  const doc = page();

  test('into the text of the element that is made of one text', () => {
    assert.deepEqual(routeText(doc, '[data-se-node="n2"]', 'Welcome', {}), {
      to: 'text',
      id: 'n3',
    });
    assert.deepEqual(routeText(doc, '[data-se-node="n7"]', 'Continue', {}), {
      to: 'text',
      id: 'n8',
    });
  });

  test('into the arg a text follows, comparing with what the arg shows now', () => {
    const args = { greeting: 'Hi there' };
    assert.deepEqual(routeText(doc, '[data-se-node="n4"]', 'Hi there', args), {
      to: 'arg',
      name: 'greeting',
      id: 'n5',
    });
    // The text on screen is what the arg holds, not the text saved with the node
    assert.equal(routeText(doc, '[data-se-node="n4"]', 'Hello', args), undefined);
    assert.deepEqual(routeText(doc, '[data-se-node="n4"]', 'Hello', {}), {
      to: 'arg',
      name: 'greeting',
      id: 'n5',
    });
  });

  test('into the one prop of a component that the text is', () => {
    const sel = '[data-se-node="n6"] > div:nth-of-type(1) > p:nth-of-type(1)';
    assert.deepEqual(routeText(doc, sel, 'Maintains it', {}), {
      to: 'arg',
      name: 'about',
      id: 'n6',
      prop: 'bio',
    });
    assert.deepEqual(routeText(doc, sel, 'About', { about: 'About' }), {
      to: 'arg',
      name: 'about',
      id: 'n6',
      prop: 'bio',
    });
    // Two props hold "Jane": which one is shown cannot be told, so it stays an override
    assert.equal(routeText(doc, sel, 'Jane', {}), undefined);
    assert.equal(routeText(doc, sel, 'Nobody', {}), undefined);
  });

  test('a prop that is not linked is edited in the document', () => {
    const next = ok(linkProp(doc, 'n6', 'bio', null)).doc;
    const sel = '[data-se-node="n6"] > div:nth-of-type(1)';
    assert.deepEqual(routeText(next, sel, 'Maintains it', {}), {
      to: 'prop',
      id: 'n6',
      prop: 'bio',
    });
  });

  test('a component with a prop that has the same text as its own text child is not routed', () => {
    const doc = sanitizeDesign({
      version: 1,
      nodes: [
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { title: 'Save' },
          children: [{ id: 'n2', kind: 'text', text: 'Save' }],
        },
      ],
    });
    assert.ok(doc.ok);
    assert.equal(routeText(doc.doc, '[data-se-node="n1"]', 'Save', {}), undefined);
    // With a different prop it is the text child
    const other = sanitizeDesign({
      version: 1,
      nodes: [
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { title: 'Other' },
          children: [{ id: 'n2', kind: 'text', text: 'Save' }],
        },
      ],
    });
    assert.ok(other.ok);
    assert.deepEqual(routeText(other.doc, '[data-se-node="n1"]', 'Save', {}), {
      to: 'text',
      id: 'n2',
    });
  });

  test('a text deeper in a component than its own element is not routed to a prop it equals', () => {
    const nested = sanitizeDesign({
      version: 1,
      nodes: [
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { title: 'Save' },
          children: [
            {
              id: 'n2',
              kind: 'element',
              tag: 'span',
              children: [{ id: 'n3', kind: 'text', text: 'Save' }],
            },
          ],
        },
      ],
    });
    assert.ok(nested.ok);
    // The element inside the component's output could show the child or the prop
    assert.equal(
      routeText(nested.doc, '[data-se-node="n1"] > span:nth-of-type(1)', 'Save', {}),
      undefined,
    );
    // Without a child of the same wording it is the prop
    const alone = sanitizeDesign({
      version: 1,
      nodes: [
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { title: 'Save' },
          children: [{ id: 'n2', kind: 'text', text: 'Other' }],
        },
      ],
    });
    assert.ok(alone.ok);
    assert.deepEqual(
      routeText(alone.doc, '[data-se-node="n1"] > span:nth-of-type(1)', 'Save', {}),
      {
        to: 'prop',
        id: 'n1',
        prop: 'title',
      },
    );
  });

  test('a prop with the name of something every object has is not taken for a link', () => {
    const odd = sanitizeDesign({
      version: 1,
      nodes: [
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { toString: 'Hi', valueOf: 'Yo' },
          bind: { other: 'x' },
        },
      ],
    });
    assert.ok(odd.ok);
    assert.deepEqual(routeText(odd.doc, '[data-se-node="n1"]', 'Hi', {}), {
      to: 'prop',
      id: 'n1',
      prop: 'toString',
    });
  });

  test('stays an override when it cannot be told where the text comes from', () => {
    assert.equal(routeText(doc, '> div:nth-of-type(1)', 'Welcome', {}), undefined);
    assert.equal(routeText(doc, '[data-se-node="n99"]', 'Welcome', {}), undefined);
    assert.equal(routeText(doc, '[data-se-node="n3"]', 'Welcome', {}), undefined);
    // An element that holds more than the one text
    assert.equal(routeText(doc, '[data-se-node="n1"]', 'Welcome', {}), undefined);
    // Text of an element below the node's own element is not the node's text
    assert.equal(
      routeText(doc, '[data-se-node="n2"] > b:nth-of-type(1)', 'Welcome', {}),
      undefined,
    );
  });
});

describe('where a text goes on a story that is not a design page', () => {
  test('into the one string arg that holds it', () => {
    assert.equal(routeArg({ children: 'Button', variant: 'primary' }, 'Button'), 'children');
    assert.equal(routeArg({ a: 'Same', b: 'Same' }, 'Same'), undefined);
    assert.equal(routeArg({ a: 'x' }, 'Button'), undefined);
    assert.equal(routeArg({ count: 3 }, '3'), undefined);
    assert.equal(routeArg(undefined, 'x'), undefined);
  });

  test('not into an arg that is a choice, or one that is not a text field', () => {
    const args = { variant: 'primary', label: 'primary' };
    assert.equal(
      routeArg({ variant: 'primary' }, 'primary', { variant: { options: ['primary'] } }),
      undefined,
    );
    assert.equal(
      routeArg({ variant: 'primary' }, 'primary', { variant: { control: 'radio' } }),
      undefined,
    );
    assert.equal(
      routeArg({ variant: 'primary' }, 'primary', { variant: { control: { type: 'select' } } }),
      undefined,
    );
    assert.equal(
      routeArg({ variant: 'primary' }, 'primary', { variant: { mapping: { a: 'b' } } }),
      undefined,
    );
    // With the choice out of the way, the one text field is the only candidate
    assert.equal(routeArg(args, 'primary', { variant: { control: 'radio' } }), 'label');
    assert.equal(routeArg({ label: 'x' }, 'x', { label: { control: 'text' } }), 'label');
    assert.equal(routeArg({ label: 'x' }, 'x', { label: { control: { type: 'text' } } }), 'label');
    assert.equal(routeArg({ label: 'x' }, 'x', { label: 'not an object' }), 'label');
    assert.equal(routeArg({ label: 'x' }, 'x', { label: null }), 'label');
  });
});

describe('operations on text, props and links', () => {
  const doc = page();

  test('sets the text of a text node and a prop of a component', () => {
    const text = ok(setText(doc, 'n3', 'Hello world')).doc;
    assert.equal((findNode(text, 'n3') as { text: string }).text, 'Hello world');
    const prop = ok(setProp(doc, 'n6', 'name', 'Alex')).doc;
    assert.equal((findNode(prop, 'n6') as { props: Record<string, string> }).props.name, 'Alex');
    const gone = ok(setProp(doc, 'n7', 'variant', undefined)).doc;
    assert.equal((findNode(gone, 'n7') as { props?: object }).props, undefined);
  });

  test('says no to the wrong kind of node, a node that is gone and a value that is not allowed', () => {
    for (const result of [
      setText(doc, 'n2', 'x'),
      setText(doc, 'n99', 'x'),
      setText(doc, 'n3', 'x'.repeat(2001)),
      setProp(doc, 'n3', 'name', 'x'),
      setProp(doc, 'n6', 'href', 'javascript:alert(1)'),
      setProp(doc, 'n6', 'onClick', 'x'),
      linkText(doc, 'n6', 'x'),
      linkText(doc, 'n3', '__proto__'),
      linkProp(doc, 'n3', 'x', 'y'),
      linkProp(doc, 'n6', 'onClick', 'y'),
      linkProp(doc, 'n6', 'bio', 'a b'),
    ]) {
      assert.ok('error' in result);
    }
  });

  test('links and unlinks, leaving no empty fields behind', () => {
    const linked = ok(linkText(doc, 'n3', 'title')).doc;
    assert.equal((findNode(linked, 'n3') as { arg?: string }).arg, 'title');
    const unlinked = ok(linkText(linked, 'n3', null)).doc;
    assert.equal(JSON.stringify(unlinked), JSON.stringify(doc));
    const bound = ok(linkProp(doc, 'n7', 'variant', 'kind')).doc;
    assert.deepEqual((findNode(bound, 'n7') as { bind?: object }).bind, { variant: 'kind' });
    assert.equal(
      JSON.stringify(ok(linkProp(bound, 'n7', 'variant', null)).doc),
      JSON.stringify(doc),
    );
  });

  test('a copy follows the same args, and wrapping and unwrapping keep them', () => {
    const copy = ok(duplicateNode(doc, 'n4'));
    const made = findNode(copy.doc, copy.id) as { children?: { arg?: string }[] };
    assert.equal(made.children?.[0]?.arg, 'greeting');
    const wrapped = ok(wrapNode(doc, 'n6', 'section'));
    assert.deepEqual((findNode(wrapped.doc, 'n6') as { bind?: object }).bind, { bio: 'about' });
    const open = ok(unwrapNode(wrapped.doc, wrapped.id));
    assert.deepEqual((findNode(open.doc, 'n6') as { bind?: object }).bind, { bio: 'about' });
  });
});
