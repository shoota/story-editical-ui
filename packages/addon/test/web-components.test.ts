import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { resolveExportImports } from '../src/node/export.ts';
import { duplicateStory, saveOverrides, StoryEditorError } from '../src/node/story-file.ts';
import {
  addedEmbeds,
  appendNode,
  canHaveChildren,
  type ComponentNode,
  customElementTag,
  type DesignDoc,
  embedRefusal,
  embedsOf,
  type ElementNode,
  findNode,
  isSlotName,
  sanitizeDesign,
} from '../src/shared/design.ts';
import { isContainer, moveNode, setSlot, wrapNode } from '../src/shared/design-ops.ts';
import { exportDesign, isPrintableElement } from '../src/shared/export.ts';
import { defaultFeatures, resolveFeatures } from '../src/shared/features.ts';

// A custom element in a design page is a component node with `element: true`: the story's
// `component` is a tag name (`component: 'my-card'`), and the node's children are the element's own,
// so they can fill its slots (feature `webComponents`).

const doc = (nodes: unknown[]) => ({ version: 1, nodes });
const accepted = (input: unknown): DesignDoc => {
  const result = sanitizeDesign(input);
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.ok ? result.doc : { version: 1, nodes: [] };
};
const refused = (input: unknown) => {
  const result = sanitizeDesign(input);
  assert.equal(result.ok, false, JSON.stringify(input).slice(0, 120));
  return result.ok ? '' : result.error;
};

const card = {
  id: 'n2',
  kind: 'component',
  story: 'example-card--primary',
  element: true,
  name: 'Card',
  props: { heading: 'On the page' },
};
const page = doc([
  { id: 'n1', kind: 'element', tag: 'div', children: [card] },
  { id: 'n3', kind: 'element', tag: 'p' },
]);

describe('webComponents is an optional feature', () => {
  test('it is off until the option turns it on, and nothing else moves with it', () => {
    assert.equal(defaultFeatures().webComponents, false);
    const { features, warnings } = resolveFeatures({ webComponents: true });
    assert.equal(features.webComponents, true);
    assert.deepEqual(warnings, []);
    assert.deepEqual({ ...features, webComponents: false }, defaultFeatures());
    for (const bad of ['true', 1, {}, null]) {
      assert.equal(
        resolveFeatures({ webComponents: bad }).features.webComponents,
        false,
        String(bad),
      );
    }
  });
});

describe('customElementTag', () => {
  test('a name with a hyphen, in lower case from a letter, is a custom element', () => {
    for (const name of ['my-card', 'sl-button', 'x-a', 'a-', 'my-card-2', 'x-a_b', 'a-0']) {
      assert.equal(customElementTag(name), name, name);
    }
  });

  test('anything else is not: a plain tag, a bad shape, the names the standard keeps', () => {
    const bad: unknown[] = [
      'button',
      'div',
      'My-card',
      'my-Card',
      '-card',
      '1-card',
      'my card',
      'my-card ',
      'my-card"x',
      'my-<card>',
      'my-card\n',
      '\u00fc-card',
      // The standard allows a dot; JSX cannot write a tag with one
      'x-a.b',
      'x.y-z',
      '',
      'font-face',
      'annotation-xml',
      'color-profile',
      'font-face-src',
      'font-face-uri',
      'font-face-format',
      'font-face-name',
      'missing-glyph',
      `x-${'a'.repeat(60)}`,
      null,
      undefined,
      7,
      {},
      ['my-card'],
    ];
    for (const name of bad) assert.equal(customElementTag(name), undefined, String(name));
    // The longest allowed
    assert.equal(customElementTag(`x-${'a'.repeat(57)}`)?.length, 59);
    assert.equal(customElementTag(`x-${'a'.repeat(58)}`)?.length, 60);
  });

  test('a name that looks like a reserved one but is longer is a custom element', () => {
    assert.equal(customElementTag('font-face-x'), 'font-face-x');
    assert.equal(customElementTag('my-font-face'), 'my-font-face');
  });
});

describe('isSlotName', () => {
  test('letters, digits, "_" and "-", from a letter, up to 40', () => {
    for (const name of ['icon', 'Header', 'a', 'footer-actions', 'slot_2', 'a'.repeat(40)]) {
      assert.equal(isSlotName(name), true, name);
    }
    for (const name of [
      '',
      ' icon',
      'icon ',
      '1a',
      '-a',
      'a b',
      'a"b',
      'a'.repeat(41),
      '\u00e9',
      7,
      null,
    ]) {
      assert.equal(isSlotName(name), false, String(name));
    }
  });
});

describe('sanitizeDesign: element', () => {
  test('a custom element keeps element, props, bind and children, in one canonical order', () => {
    const checked = accepted(
      doc([
        {
          children: [{ id: 'n2', kind: 'text', text: 'Hello' }],
          bind: { heading: 'label' },
          props: { heading: 'x', items: [1, { a: 2 }] },
          element: true,
          story: 'a-b--c',
          kind: 'component',
          id: 'n1',
        },
      ]),
    );
    const node = checked.nodes[0] as ComponentNode;
    assert.equal(node.element, true);
    assert.deepEqual(Object.keys(node), [
      'id',
      'kind',
      'story',
      'element',
      'props',
      'bind',
      'children',
    ]);
    // Checking what was checked gives the same
    assert.deepEqual(accepted(checked), checked);
  });

  test('only true marks an element: every other value is refused, not read as false', () => {
    for (const value of [false, 'true', 1, 0, null, {}, [], 'yes']) {
      assert.match(
        refused(doc([{ id: 'n1', kind: 'component', story: 'a-b--c', element: value }])),
        /element must be true/,
        String(value),
      );
    }
    assert.equal(
      (accepted(doc([{ id: 'n1', kind: 'component', story: 'a-b--c' }])).nodes[0] as ComponentNode)
        .element,
      undefined,
    );
  });

  test('only a component node can be one', () => {
    for (const other of [
      { id: 'n1', kind: 'element', tag: 'div', element: true },
      { id: 'n1', kind: 'text', text: 'x', element: true },
    ]) {
      assert.match(refused(doc([other])), /field "element" is not allowed/);
    }
  });

  test('a node is an embedded story or a custom element, not both', () => {
    assert.match(
      refused(doc([{ ...card, embed: true }])),
      /n2: a node is an embedded story or a custom element, not both/,
    );
    assert.match(refused(doc([{ ...card, embed: false }])), /embed must be true/);
  });

  test('a custom element takes children, at any depth, and they are checked like any other', () => {
    const kid = { id: 'n3', kind: 'element', tag: 'span', attrs: { slot: 'icon' } };
    const checked = accepted(doc([{ ...card, children: [kid] }]));
    assert.equal(((checked.nodes[0] as ComponentNode).children ?? []).length, 1);
    assert.match(refused(doc([{ ...card, children: [{ ...kid, tag: 'script' }] }])), /tag/i);
  });
});

describe('what a custom element is given, since props go onto the element', () => {
  test('innerHTML and outerHTML are refused as props, at any depth and in any case', () => {
    for (const name of ['innerHTML', 'outerHTML', 'innerhtml', 'OUTERHTML', 'InnerHtml']) {
      assert.match(
        refused(doc([{ ...card, props: { [name]: '<b>x</b>' } }])),
        /not allowed|may not/i,
        name,
      );
      assert.match(
        refused(doc([{ ...card, props: { items: [{ nested: { [name]: 'x' } }] } }])),
        /not allowed|may not/i,
        `nested ${name}`,
      );
    }
    // The ones that were refused before still are
    for (const name of ['dangerouslySetInnerHTML', 'srcDoc', 'style', 'ref', 'key', 'onclick']) {
      refused(doc([{ ...card, props: { [name]: 'x' } }]));
    }
  });

  test('the same names are refused for a component that is not a custom element', () => {
    refused(doc([{ id: 'n1', kind: 'component', story: 'a-b--c', props: { innerHTML: 'x' } }]));
    refused(doc([{ id: 'n1', kind: 'component', story: 'a-b--c', props: { outerHTML: 'x' } }]));
  });

  test('names that only look like them are props like any other', () => {
    const checked = accepted(
      doc([{ ...card, props: { innerHTMLish: 'a', inner: 'b', outer: 'c', html: 'd' } }]),
    );
    assert.deepEqual(Object.keys((checked.nodes[0] as ComponentNode).props ?? {}), [
      'innerHTMLish',
      'inner',
      'outer',
      'html',
    ]);
  });

  test('objects, lists, switches and numbers are props, which an element takes as properties', () => {
    const props = { items: [1, 2, { a: 'b' }], open: true, count: 3, off: false, config: { x: 1 } };
    const checked = accepted(doc([{ ...card, props }]));
    assert.deepEqual((checked.nodes[0] as ComponentNode).props, props);
  });

  test('a handler or an address that runs code is still refused', () => {
    refused(doc([{ ...card, props: { onClick: 'alert(1)' } }]));
    refused(doc([{ ...card, props: { onclick: 'alert(1)' } }]));
    refused(doc([{ ...card, props: { href: 'javascript:alert(1)' } }]));
  });

  test('a handler is refused under any spelling, holding a text or a list', () => {
    // React writes a prop it does not know as an attribute under the name it was given and the
    // browser lower-cases it: `Onclick: ['x']` was `onclick="x"` on a custom element, and ran
    for (const name of [
      'onclick',
      'Onclick',
      'ONCLICK',
      'oNclick',
      'onfocus',
      'Onfocus',
      'onload',
    ]) {
      for (const value of ['alert(1)', ['alert(1)'], [['alert(1)']], [], ['a', 'b']]) {
        refused(doc([{ ...card, props: { [name]: value } }]));
        refused(doc([{ ...card, props: { items: [{ [name]: value }] } }]));
      }
    }
    // A camel-case handler is refused whatever it holds
    for (const value of [true, 1, null, 'x', ['x']]) {
      refused(doc([{ ...card, props: { onClick: value } }]));
    }
  });

  test('a name that starts with "on" is a prop when it holds a switch, a number, null or an object', () => {
    const props = {
      only: true,
      online: 3,
      once: false,
      onboarding: null,
      ongoing: 0,
      Onclick: 5,
      ONFOCUS: { a: ['x'] },
    };
    const checked = accepted(doc([{ ...card, props }]));
    assert.deepEqual((checked.nodes[0] as ComponentNode).props, props);
    // and a name that only has "on" inside is any prop
    accepted(doc([{ ...card, props: { icon: ['a'], button: { a: 1 }, canon: 'x' } }]));
  });
});

describe('the slot attribute', () => {
  const span = (attrs: unknown) => doc([{ id: 'n1', kind: 'element', tag: 'span', attrs }]);

  test('an element may carry a slot name', () => {
    const checked = accepted(span({ slot: 'icon' }));
    assert.deepEqual((checked.nodes[0] as ElementNode).attrs, { slot: 'icon' });
  });

  test('a slot name is a name, not text or markup', () => {
    for (const slot of ['', 'a b', 'a"b', '<x>', '1a', 'a'.repeat(41), 'a\n', 7, null, ['a']]) {
      refused(span({ slot }));
    }
  });

  test('the other attributes are as they were', () => {
    refused(span({ onclick: 'x' }));
    refused(span({ style: 'x' }));
    refused(span({ part: 'x' }));
    accepted(span({ slot: 'a', title: 't', role: 'note', 'aria-label': 'l' }));
  });
});

describe('operations on a page with a custom element', () => {
  const base = accepted(page);

  test('it is a container, and so is an element that is not void; another component is not', () => {
    assert.equal(isContainer(findNode(base, 'n2')), true);
    assert.equal(isContainer(findNode(base, 'n1')), true);
    assert.equal(isContainer({ id: 'n9', kind: 'component', story: 'a-b--c' }), false);
    assert.equal(isContainer({ id: 'n9', kind: 'component', story: 'a-b--c', embed: true }), false);
    assert.equal(isContainer(undefined), false);
    assert.equal(canHaveChildren(findNode(base, 'n2')!), true);
  });

  test('things can be put into it, in a place, and moved into it', () => {
    const added = appendNode(base, 'n2', { id: 'n1', kind: 'text', text: 'Hello' });
    assert.ok(!('error' in added), 'error' in added ? added.error : '');
    const inside = (added as { doc: DesignDoc }).doc;
    assert.equal(((findNode(inside, 'n2') as ComponentNode).children ?? []).length, 1);
    const moved = moveNode(base, 'n3', { parent: 'n2' });
    assert.ok(!('error' in moved), 'error' in moved ? moved.error : '');
    assert.equal(
      ((findNode((moved as { doc: DesignDoc }).doc, 'n2') as ComponentNode).children ?? [])[0]?.id,
      'n3',
    );
  });

  test('a component that is not one still takes nothing from a move', () => {
    const plain = accepted(
      doc([
        { id: 'n1', kind: 'component', story: 'a-b--c' },
        { id: 'n2', kind: 'element', tag: 'p' },
      ]),
    );
    assert.ok('error' in moveNode(plain, 'n2', { parent: 'n1' }));
  });

  test('it can be wrapped, and stays a custom element', () => {
    const wrapped = wrapNode(base, 'n2');
    assert.ok(!('error' in wrapped));
    const inner = findNode((wrapped as { doc: DesignDoc }).doc, 'n2') as ComponentNode;
    assert.equal(inner.element, true);
  });

  test('slots: an element is given the attribute, a component the prop, a text none', () => {
    const tree = accepted(
      doc([
        {
          ...card,
          children: [
            { id: 'n3', kind: 'element', tag: 'span' },
            { id: 'n4', kind: 'component', story: 'example-icon--primary', element: true },
            { id: 'n5', kind: 'text', text: 'Hi' },
          ],
        },
      ]),
    );
    const slot = (id: string, name: string) => setSlot(tree, id, name);
    const withSpan = slot('n3', 'icon') as { doc: DesignDoc };
    assert.deepEqual((findNode(withSpan.doc, 'n3') as ElementNode).attrs, { slot: 'icon' });
    const withIcon = slot('n4', 'footer') as { doc: DesignDoc };
    assert.deepEqual((findNode(withIcon.doc, 'n4') as ComponentNode).props, { slot: 'footer' });
    assert.match((slot('n5', 'icon') as { error: string }).error, /A text has no slot/);
    assert.match((slot('n3', 'a b') as { error: string }).error, /slot name/);
    // A component's `slot` prop is not checked by the document (it is a prop like any other), so
    // the operation is what refuses a name that is not one
    for (const bad of ['a b', '<b>', 'a"b', '1a', 'x'.repeat(41)]) {
      assert.match((slot('n4', bad) as { error: string }).error, /slot name/, bad);
    }
    assert.match((slot('n9', 'icon') as { error: string }).error, /no longer exists/);
    // An empty name takes it off, and leaves no empty attrs or props behind
    const cleared = setSlot(withSpan.doc, 'n3', '  ') as { doc: DesignDoc };
    assert.equal('attrs' in (findNode(cleared.doc, 'n3') as ElementNode), false);
    const clearedIcon = setSlot(withIcon.doc, 'n4', '') as { doc: DesignDoc };
    assert.equal('props' in (findNode(clearedIcon.doc, 'n4') as ComponentNode), false);
    // The other props of the component stay
    const keep = accepted(doc([{ ...card, props: { heading: 'x', slot: 'a' } }]));
    const kept = setSlot(keep, 'n2', '') as { doc: DesignDoc };
    assert.deepEqual((findNode(kept.doc, 'n2') as ComponentNode).props, { heading: 'x' });
  });
});

describe('the custom elements a page has', () => {
  const base = accepted(page);
  const signatures = (d: DesignDoc) => [...embedsOf(d, 'element').values()];

  test('only a node marked as one has a signature, and an embed is not one', () => {
    assert.deepEqual(signatures(base), ['n2']);
    const both = accepted(
      doc([card, { id: 'n3', kind: 'component', story: 'a-b--c', embed: true }]),
    );
    assert.deepEqual(signatures(both), ['n2']);
    assert.deepEqual([...embedsOf(both, 'embed').values()], ['n3']);
    assert.deepEqual([...embedsOf(both).values()], ['n3']);
    assert.deepEqual(
      signatures(accepted(doc([{ id: 'n1', kind: 'component', story: 'a-b--c' }]))),
      [],
    );
  });

  test('what a page may keep: the same elements, renamed, moved or with children changed', () => {
    const renamed = accepted(doc([{ ...card, name: 'Other' }]));
    const moved = accepted(doc([{ id: 'n1', kind: 'element', tag: 'section', children: [card] }]));
    const kids = accepted(
      doc([{ ...card, children: [{ id: 'n3', kind: 'text', text: 'Added' }] }]),
    );
    for (const next of [base, renamed, moved, kids]) {
      assert.deepEqual(addedEmbeds(base, next, 'element'), [], JSON.stringify(next).slice(0, 80));
    }
    // A page with none has none to keep
    assert.deepEqual(addedEmbeds(undefined, accepted(doc([])), 'element'), []);
  });

  test('what it may not get: a new element, a copy, another prop, another story, an arg it follows', () => {
    const changed = (patch: Record<string, unknown>) =>
      accepted(doc([{ id: 'n1', kind: 'element', tag: 'div', children: [{ ...card, ...patch }] }]));
    const had = accepted(doc([{ id: 'n1', kind: 'element', tag: 'div', children: [card] }]));
    assert.deepEqual(addedEmbeds(had, changed({ props: { heading: 'Another' } }), 'element'), [
      'n2',
    ]);
    assert.deepEqual(
      addedEmbeds(had, changed({ props: { heading: 'On the page', x: 1 } }), 'element'),
      ['n2'],
    );
    assert.deepEqual(addedEmbeds(had, changed({ story: 'example-other--primary' }), 'element'), [
      'n2',
    ]);
    assert.deepEqual(addedEmbeds(had, changed({ bind: { heading: 'label' } }), 'element'), ['n2']);
    assert.deepEqual(addedEmbeds(had, changed({ id: 'n7' }), 'element'), ['n7']);
    assert.deepEqual(addedEmbeds(undefined, had, 'element'), ['n2']);
    assert.deepEqual(addedEmbeds(accepted(doc([])), had, 'element'), ['n2']);
    const copy = accepted(
      doc([{ id: 'n1', kind: 'element', tag: 'div', children: [card, { ...card, id: 'n4' }] }]),
    );
    assert.deepEqual(addedEmbeds(had, copy, 'element'), ['n4']);
  });

  test('a node that was an embed and became an element is a new element', () => {
    const embedded = accepted(doc([{ ...card, element: undefined, embed: true }]));
    assert.deepEqual(addedEmbeds(embedded, base, 'element'), ['n2']);
    assert.deepEqual(addedEmbeds(base, embedded, 'element'), []);
    assert.deepEqual(addedEmbeds(base, embedded, 'embed'), ['n2']);
  });

  test('the refusal names the nodes and the feature', () => {
    assert.equal(
      embedRefusal(['n2'], 'element'),
      'Using custom elements is turned off (addon option "features"): n2 is new or changed',
    );
    assert.match(embedRefusal(['n2', 'n3'], 'element'), /: n2, n3 are new or changed$/);
    assert.match(
      embedRefusal(['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'], 'element'),
      /n5 and more are new/,
    );
    assert.match(embedRefusal(['n2']), /^Embedding stories is turned off/);
  });
});

describe('export of a custom element', () => {
  const imports = {
    'example-card--primary': { element: 'my-card' },
    'example-button--primary': {
      source: '../components/Button',
      imported: 'Button',
      local: 'Button',
      tag: 'Button',
    },
  };
  const run = (nodes: unknown[], more: Record<string, unknown> = {}) =>
    exportDesign({ doc: accepted(doc(nodes)), imports: imports as never, ...more });

  test('it is a tag with its props and its children, with nothing to import, and a note', () => {
    const { code, notes } = run([
      {
        ...card,
        props: { heading: 'On the page', open: true, items: [1, 2], count: 3 },
        children: [
          { id: 'n3', kind: 'element', tag: 'span', attrs: { slot: 'icon' } },
          { id: 'n4', kind: 'text', text: 'Hello' },
        ],
      },
    ]);
    assert.match(code, /<my-card heading="On the page" open items=\{\[1,2\]\} count=\{3\}>/);
    assert.match(code, /<span slot="icon" \/>/);
    assert.match(code, /<\/my-card>/);
    assert.doesNotMatch(code, /import/);
    assert.deepEqual(notes, [
      'my-card is a custom element, written as a tag: import the module that defines it, and declare it in JSX.IntrinsicElements in a TypeScript project',
    ]);
  });

  test('it sits among components, which are imported as before', () => {
    const { code, notes } = run([
      { id: 'n1', kind: 'component', story: 'example-button--primary' },
      card,
      { ...card, id: 'n5' },
    ]);
    assert.match(code, /import \{ Button \} from "\.\.\/components\/Button"/);
    assert.match(code, /<Button \/>/);
    assert.equal(code.match(/<my-card heading="On the page" \/>/g)?.length, 2);
    // One note for the element, however often it is used
    assert.equal(notes.length, 1);
  });

  test('a node that is marked must have a custom element in its story, and the other way round', () => {
    const asComponent = run([{ ...card, element: undefined }]);
    assert.match(
      asComponent.code,
      /not exported \(the component of the story is a custom element, which the page does not mark\)/,
    );
    assert.doesNotMatch(asComponent.code, /<my-card/);
    const marked = run([
      { id: 'n1', kind: 'component', story: 'example-button--primary', element: true },
    ]);
    assert.match(
      marked.code,
      /not exported \(the component of the story is not a custom element\)/,
    );
    assert.doesNotMatch(marked.code, /<Button|import/);
    assert.equal(marked.notes.length, 1);
  });

  test('an answer that is not a custom element is not written as a tag', () => {
    for (const element of [
      'Bad',
      'button',
      'font-face',
      'x y-z',
      '',
      'a-b"c',
      5,
      null,
      undefined,
    ]) {
      assert.equal(isPrintableElement({ element }), false, String(element));
      const { code } = exportDesign({
        doc: accepted(doc([card])),
        imports: { 'example-card--primary': { element } as never },
      });
      assert.doesNotMatch(code, /<[a-z]+-[a-z]/, String(element));
      assert.match(code, /not exported/);
    }
    assert.equal(isPrintableElement(null), false);
    assert.equal(isPrintableElement('my-card'), false);
    assert.equal(isPrintableElement({ element: 'my-card' }), true);
  });

  test('a failure from the server is the reason, and an embed is not written as an element', () => {
    const { code, notes } = exportDesign({
      doc: accepted(doc([card])),
      imports: { 'example-card--primary': { error: 'The story could not be read' } },
    });
    assert.match(code, /Card: not exported \(The story could not be read\)/);
    assert.equal(notes.length, 1);
    const embedded = exportDesign({
      doc: accepted(doc([{ ...card, element: undefined, embed: true }])),
      imports: imports as never,
    });
    assert.doesNotMatch(embedded.code, /<my-card/);
  });

  test('props that are not attribute names are left out, as for a component', () => {
    const { code, notes } = run([{ ...card, props: { 'a b': 'x', ok: 'y' } }]);
    assert.match(code, /<my-card ok="y" \/>/);
    assert.equal(
      notes.some((note) => /was left out/.test(note)),
      true,
    );
  });

  test('a note is never longer than a note can be', () => {
    const tag = `x-${'a'.repeat(58)}`;
    const { notes } = exportDesign({
      doc: accepted(doc([card])),
      imports: { 'example-card--primary': { element: tag } },
    });
    assert.equal(notes.length, 1);
    // The longest tag a note names still has the whole of its advice (a note is cut at 200 characters)
    assert.match(
      notes[0]!,
      new RegExp(`^${tag}.*JSX\\.IntrinsicElements in a TypeScript project$`),
    );
  });
});

describe('the story file says what the component is', () => {
  const TARGET = 'src/Target.stories.tsx';
  const project = async (files: Record<string, string>) => {
    const dir = await mkdtemp(join(tmpdir(), 'story-editor-wc-'));
    for (const [name, content] of Object.entries({ [TARGET]: 'export default {};\n', ...files })) {
      await mkdir(join(dir, name, '..'), { recursive: true });
      await writeFile(join(dir, name), content);
    }
    return dir;
  };
  const stories = (title: string, component: string) =>
    `const meta = { title: '${title}', component: ${component} };\nexport default meta;\nexport const Primary = {};\n`;

  test('a string that names a custom element is an element; another string, or a template, is not', async () => {
    const dir = await project({
      'src/A.stories.tsx': stories('Example/Card', "'my-card'"),
      'src/B.stories.tsx': stories('Example/Plain', "'button'"),
      'src/C.stories.tsx': stories('Example/Template', '`my-card`'),
      'src/D.stories.tsx': stories('Example/Double', '"sl-button"'),
      'src/E.stories.tsx': stories('Example/Reserved', "'font-face'"),
      'src/F.stories.tsx': stories('Example/Upper', "'My-Card'"),
      'src/G.stories.tsx':
        stories('Example/Component', 'Button') + "import { Button } from './Button';\n",
    });
    const ask = (name: string, story: string) => ({
      storyId: story,
      importPath: `src/${name}.stories.tsx`,
    });
    const answers = await resolveExportImports(
      {
        target: TARGET,
        stories: [
          ask('A', 'example-card--primary'),
          ask('B', 'example-plain--primary'),
          ask('C', 'example-template--primary'),
          ask('D', 'example-double--primary'),
          ask('E', 'example-reserved--primary'),
          ask('F', 'example-upper--primary'),
          ask('G', 'example-component--primary'),
        ],
      },
      dir,
      dir,
    );
    assert.deepEqual(answers['example-card--primary'], { element: 'my-card' });
    assert.deepEqual(answers['example-double--primary'], { element: 'sl-button' });
    for (const id of ['example-plain', 'example-reserved', 'example-upper']) {
      assert.match(
        (answers[`${id}--primary`] as { error: string }).error,
        /not the name of a custom element/,
        id,
      );
    }
    assert.match(
      (answers['example-template--primary'] as { error: string }).error,
      /not a name, or a member of one, that JSX can use/,
    );
    assert.equal('source' in (answers['example-component--primary'] as object), true);
  });
});

describe('the server and custom elements while webComponents is off', () => {
  const source = (design: string) => `export default { title: 'Screens/Home' };
export const Default = {
  parameters: { storyEditor: { design: ${design} } },
};
`;
  const withElement =
    '{ version: 1, nodes: [{ id: "n1", kind: "component", story: "a-b--c", element: true, props: { title: "x" } }] }';
  const without = '{ version: 1, nodes: [{ id: "n1", kind: "element", tag: "div" }] }';
  const setup = async (design: string) => {
    const dir = await mkdtemp(join(tmpdir(), 'story-editor-wc-'));
    const file = join(dir, 'Home.stories.tsx');
    await writeFile(file, source(design));
    return file;
  };
  const request = (file: string, design: unknown) => ({
    storyId: 'screens-home--default',
    importPath: file,
    overrides: [],
    design: design as DesignDoc,
  });
  const elements = (...extra: unknown[]) =>
    accepted(
      doc([
        { id: 'n1', kind: 'component', story: 'a-b--c', element: true, props: { title: 'x' } },
        ...extra,
      ]),
    );
  const embeds = () =>
    accepted(
      doc([{ id: 'n1', kind: 'component', story: 'a-b--c', embed: true, props: { title: 'x' } }]),
    );
  const isRefusal = (error: unknown) =>
    error instanceof StoryEditorError && /Using custom elements is turned off/.test(error.message);

  test('a page that has an element can still be saved: the element it has is kept', async () => {
    const file = await setup(withElement);
    const next = elements({ id: 'n2', kind: 'element', tag: 'p' });
    await saveOverrides(file, request(file, next), true, true, true, false);
    assert.match(await readFile(file, 'utf8'), /element: true/);
    assert.match(await readFile(file, 'utf8'), /tag: "p"|tag: 'p'/);
  });

  test('a new element, or a changed one, is refused and the file is not touched', async () => {
    const plain = await setup(without);
    const before = await readFile(plain, 'utf8');
    await assert.rejects(
      saveOverrides(plain, request(plain, elements()), true, true, true, false),
      isRefusal,
    );
    assert.equal(await readFile(plain, 'utf8'), before);

    const has = await setup(withElement);
    const kept = await readFile(has, 'utf8');
    const changed = accepted(
      doc([{ id: 'n1', kind: 'component', story: 'a-b--c', element: true, props: { title: 'y' } }]),
    );
    await assert.rejects(
      saveOverrides(has, request(has, changed), true, true, true, false),
      isRefusal,
    );
    assert.equal(await readFile(has, 'utf8'), kept);
  });

  test('the refusal names the nodes that are new or changed', async () => {
    const has = await setup(withElement);
    const two = elements({
      id: 'n8',
      kind: 'component',
      story: 'a-b--c',
      element: true,
      props: { title: 'x' },
    });
    await assert.rejects(
      saveOverrides(has, request(has, two), true, true, true, false),
      (error) => error instanceof StoryEditorError && /: n8 is new or changed$/.test(error.message),
    );
  });

  test('the two flags are separate: embeds are not allowed by the one for elements, nor the other way', async () => {
    const a = await setup(without);
    await assert.rejects(
      saveOverrides(a, request(a, embeds()), true, true, false, true),
      /Embedding stories is turned off/,
    );
    await saveOverrides(a, request(a, elements()), true, true, false, true);
    assert.match(await readFile(a, 'utf8'), /element: true/);
    const b = await setup(without);
    await assert.rejects(
      saveOverrides(b, request(b, elements()), true, true, true, false),
      isRefusal,
    );
    await saveOverrides(b, request(b, embeds()), true, true, true, false);
    assert.match(await readFile(b, 'utf8'), /embed: true/);
    // The one that is off is named, even when both are
    const c = await setup(without);
    await assert.rejects(
      saveOverrides(c, request(c, embeds()), true, true, false, false),
      /Embedding stories is turned off/,
    );
  });

  test('with the feature on, elements are written; the flags left out allow them', async () => {
    const on = await setup(without);
    await saveOverrides(on, request(on, elements()), true, true, true, true);
    assert.match(await readFile(on, 'utf8'), /element: true/);
    const left = await setup(without);
    await saveOverrides(left, request(left, elements()));
    assert.match(await readFile(left, 'utf8'), /element: true/);
  });

  test('duplicating a page keeps its elements, and does not add new ones', async () => {
    const file = await setup(withElement);
    const base = {
      storyId: 'screens-home--default',
      importPath: file,
      newName: 'Copy',
      overrides: [],
    };
    await duplicateStory(
      file,
      { ...base, design: elements() as DesignDoc },
      true,
      true,
      true,
      false,
    );
    assert.equal((await readFile(file, 'utf8')).match(/element: true/g)?.length, 2);

    const plain = await setup(without);
    const before = await readFile(plain, 'utf8');
    await assert.rejects(
      duplicateStory(
        plain,
        { ...base, importPath: plain, design: elements() as DesignDoc },
        true,
        true,
        true,
        false,
      ),
      /Using custom elements is turned off/,
    );
    assert.equal(await readFile(plain, 'utf8'), before);
    const open = await setup(without);
    await duplicateStory(open, {
      ...base,
      importPath: open,
      newName: 'Open',
      design: elements() as DesignDoc,
    });
    assert.match(await readFile(open, 'utf8'), /element: true/);
  });

  test('a document that cannot be read from the file counts as one with no elements', async () => {
    const file = await setup('someVariable');
    const before = await readFile(file, 'utf8');
    await assert.rejects(
      saveOverrides(file, request(file, elements()), true, true, true, false),
      isRefusal,
    );
    assert.equal(await readFile(file, 'utf8'), before);
  });

  test('a document the request leaves out keeps the file as it is, and a null one removes the page', async () => {
    const file = await setup(withElement);
    await saveOverrides(
      file,
      { ...request(file, undefined), design: undefined },
      true,
      true,
      true,
      false,
    );
    assert.match(await readFile(file, 'utf8'), /element: true/);
    const removed = await setup(withElement);
    await saveOverrides(
      removed,
      { ...request(removed, undefined), design: null },
      true,
      true,
      true,
      false,
    );
    assert.doesNotMatch(await readFile(removed, 'utf8'), /element: true/);
  });
});
