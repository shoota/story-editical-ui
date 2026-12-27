import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { duplicateStory, saveOverrides, StoryEditorError } from '../src/node/story-file.ts';
import {
  addedEmbeds,
  appendNode,
  canHaveChildren,
  type ComponentNode,
  type DesignDoc,
  embedRefusal,
  embedSignature,
  embedsOf,
  findNode,
  sanitizeDesign,
} from '../src/shared/design.ts';
import {
  duplicateNode,
  moveNode,
  moveRelative,
  renameNode,
  unwrapNode,
  wrapNode,
} from '../src/shared/design-ops.ts';
import { sameValues } from '../src/preview/design/stories.ts';
import { exportDesign } from '../src/shared/export.ts';
import { defaultFeatures, resolveFeatures } from '../src/shared/features.ts';

// An embedded story is a component node with `embed: true`: the page shows what the story's own
// `render` makes, so the node has no children and its props are args laid over the story's own.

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

const embed = {
  id: 'n2',
  kind: 'component',
  story: 'screens-embedtemp--compose',
  embed: true,
  name: 'Composed',
  props: { title: 'On the page' },
};
const page = doc([
  { id: 'n1', kind: 'element', tag: 'div', children: [embed] },
  { id: 'n3', kind: 'element', tag: 'p' },
]);

describe('embedStory is an optional feature', () => {
  test('it is off until the option turns it on, and nothing else moves with it', () => {
    assert.equal(defaultFeatures().embedStory, false);
    const { features, warnings } = resolveFeatures({ embedStory: true });
    assert.equal(features.embedStory, true);
    assert.deepEqual(warnings, []);
    assert.deepEqual({ ...features, embedStory: false }, defaultFeatures());
    for (const bad of ['true', 1, {}, null]) {
      assert.equal(resolveFeatures({ embedStory: bad }).features.embedStory, false, String(bad));
    }
  });
});

describe('sanitizeDesign: embed', () => {
  test('an embedded story keeps embed, props and bind, in one canonical order', () => {
    const checked = accepted(
      doc([
        {
          children: undefined,
          bind: { title: 'label' },
          props: { title: 'x' },
          embed: true,
          story: 'a-b--c',
          kind: 'component',
          id: 'n1',
        },
      ]),
    );
    const node = checked.nodes[0] as ComponentNode;
    assert.equal(node.embed, true);
    assert.deepEqual(Object.keys(node), ['id', 'kind', 'story', 'embed', 'props', 'bind']);
    // Checking what was checked gives the same
    assert.deepEqual(accepted(checked), checked);
  });

  test('only true is an embed: every other value is refused, not read as false', () => {
    for (const value of [false, 'true', 1, 0, null, {}, [], 'yes']) {
      assert.match(
        refused(doc([{ id: 'n1', kind: 'component', story: 'a-b--c', embed: value }])),
        /embed must be true/,
        String(value),
      );
    }
    // Left out, a node is a component, as before
    assert.equal(
      (accepted(doc([{ id: 'n1', kind: 'component', story: 'a-b--c' }])).nodes[0] as ComponentNode)
        .embed,
      undefined,
    );
  });

  test('only a component node can embed', () => {
    assert.match(
      refused(doc([{ id: 'n1', kind: 'element', tag: 'div', embed: true }])),
      /field "embed" is not allowed/,
    );
    assert.match(
      refused(doc([{ id: 'n1', kind: 'text', text: 'x', embed: true }])),
      /field "embed" is not allowed/,
    );
  });

  test('an embedded story has no children, at any depth', () => {
    const child = { id: 'n3', kind: 'text', text: 'x' };
    assert.match(
      refused(doc([{ ...embed, children: [child] }])),
      /an embedded story cannot have children/,
    );
    assert.match(
      refused(
        doc([
          { id: 'n1', kind: 'element', tag: 'div', children: [{ ...embed, children: [child] }] },
        ]),
      ),
      /n2: an embedded story cannot have children/,
    );
    // An empty list is no children, as for any component
    assert.equal(
      (accepted(doc([{ ...embed, children: [] }])).nodes[0] as ComponentNode).children,
      undefined,
    );
  });

  test('it is still a story id, props, names and ids that are checked', () => {
    const why = (node: unknown, pattern: RegExp) => assert.match(refused(doc([node])), pattern);
    why({ ...embed, story: 'Not A Story' }, /story must be a story id/);
    why({ ...embed, story: '../x' }, /story must be a story id/);
    why({ ...embed, props: { onClick: 'alert(1)' } }, /prop "onClick" is not allowed/);
    why({ ...embed, props: { href: 'javascript:alert(1)' } }, /prop "href" is not allowed/);
    why(
      { ...embed, props: JSON.parse('{"__proto__": {"x": 1}}') },
      /prop "__proto__" is not allowed/,
    );
    why({ ...embed, id: 'x1' }, /needs an id/);
    why({ ...embed, extra: 1 }, /field "extra" is not allowed/);
    assert.match(refused(doc([embed, { ...embed }])), /Two nodes have the id n2/);
  });
});

describe('operations on a page with an embedded story', () => {
  const start = accepted(page);

  test('nothing can be put into it', () => {
    assert.equal(canHaveChildren(findNode(start, 'n2')!), false);
    const text = { id: 'n1', kind: 'text', text: 'x' } as const;
    const appended = appendNode(start, 'n2', text);
    assert.ok('error' in appended);
    for (const position of ['inside'] as const) {
      const moved = moveRelative(start, 'n3', 'n2', position);
      assert.ok('error' in moved, position);
    }
    const into = moveNode(start, 'n3', { parent: 'n2' });
    assert.ok('error' in into);
  });

  test('it can be moved, wrapped, renamed and duplicated, and stays an embed', () => {
    const moved = moveRelative(start, 'n2', 'n3', 'after');
    assert.ok('doc' in moved);
    assert.equal((findNode((moved as { doc: DesignDoc }).doc, 'n2') as ComponentNode).embed, true);

    const wrapped = wrapNode(start, 'n2', 'section');
    assert.ok('doc' in wrapped);
    assert.equal(
      (findNode((wrapped as { doc: DesignDoc }).doc, 'n2') as ComponentNode).embed,
      true,
    );
    const unwrapped = unwrapNode(
      (wrapped as { doc: DesignDoc }).doc,
      (wrapped as { id: string }).id,
    );
    assert.deepEqual((unwrapped as { doc: DesignDoc }).doc, start);

    const renamed = renameNode(start, 'n2', 'Hero');
    assert.equal(
      (findNode((renamed as { doc: DesignDoc }).doc, 'n2') as ComponentNode).name,
      'Hero',
    );

    const copy = duplicateNode(start, 'n2');
    assert.ok('doc' in copy);
    const copied = findNode(
      (copy as { doc: DesignDoc }).doc,
      (copy as { id: string }).id,
    ) as ComponentNode;
    assert.equal(copied.embed, true);
    assert.notEqual(copied.id, 'n2');
    assert.equal(copied.story, 'screens-embedtemp--compose');
    assert.deepEqual(copied.props, { title: 'On the page' });
  });
});

describe('the embeds a page has', () => {
  const start = accepted(page);
  const asComponent = accepted(
    doc([{ id: 'n1', kind: 'component', story: 'screens-embedtemp--compose' }]),
  );

  test('a component that is not embedded has no signature', () => {
    assert.equal(embedsOf(asComponent).size, 0);
    assert.equal(embedsOf(undefined).size, 0);
    assert.equal(embedsOf(start).size, 1);
  });

  test('what a page may keep: the same embeds, moved, renamed or with other things changed', () => {
    assert.deepEqual(addedEmbeds(start, start), []);
    const moved = (moveRelative(start, 'n2', 'n3', 'after') as { doc: DesignDoc }).doc;
    assert.deepEqual(addedEmbeds(start, moved), []);
    const renamed = (renameNode(start, 'n2', 'Hero') as { doc: DesignDoc }).doc;
    assert.deepEqual(addedEmbeds(start, renamed), []);
    const wrapped = (wrapNode(start, 'n2', 'section') as { doc: DesignDoc }).doc;
    assert.deepEqual(addedEmbeds(start, wrapped), []);
    // Taking it away is not adding
    assert.deepEqual(addedEmbeds(start, accepted(doc([page.nodes[1]]))), []);
  });

  test('what a page may not get: a new embed, a copy, another prop, another story, another arg it follows', () => {
    assert.equal(addedEmbeds(undefined, start).length, 1);
    assert.equal(addedEmbeds(asComponent, start).length, 1);
    const copy = (duplicateNode(start, 'n2') as { doc: DesignDoc }).doc;
    assert.equal(addedEmbeds(start, copy).length, 1);
    const changed = (n: Partial<typeof embed> & { bind?: unknown }) =>
      accepted(
        doc([
          { id: 'n1', kind: 'element', tag: 'div', children: [{ ...embed, ...n }] },
          page.nodes[1],
        ]),
      );
    assert.equal(addedEmbeds(start, changed({ props: { title: 'Other' } })).length, 1);
    assert.equal(addedEmbeds(start, changed({ story: 'screens-embedtemp--plain' })).length, 1);
    assert.equal(addedEmbeds(start, changed({ bind: { title: 'label' } })).length, 1);
    // A component turned into an embed is new
    assert.equal(
      addedEmbeds(
        asComponent,
        accepted(
          doc([{ id: 'n1', kind: 'component', story: 'screens-embedtemp--compose', embed: true }]),
        ),
      ).length,
      1,
    );
  });

  test('the signature does not depend on the order of props or on the name', () => {
    const a = findNode(accepted(doc([{ ...embed, props: { a: 1, b: 2 } }])), 'n2') as ComponentNode;
    const b = findNode(
      accepted(doc([{ ...embed, name: 'Other', props: { b: 2, a: 1 } }])),
      'n2',
    ) as ComponentNode;
    assert.equal(embedSignature(a), embedSignature(b));
    // Nested objects and objects in arrays are sorted too; arrays keep their order
    const nested = (props: unknown) =>
      embedSignature(findNode(accepted(doc([{ ...embed, props }])), 'n2') as ComponentNode);
    assert.equal(
      nested({ a: { y: 1, x: [{ q: 1, p: 2 }] }, b: null }),
      nested({ b: null, a: { x: [{ p: 2, q: 1 }], y: 1 } }),
    );
    assert.notEqual(nested({ a: [1, 2] }), nested({ a: [2, 1] }));
    // A list is not an object with the keys 0 and 1
    assert.notEqual(nested({ a: [1, 2] }), nested({ a: { 0: 1, 1: 2 } }));
    assert.notEqual(nested({ a: { x: 1 } }), nested({ a: { x: 2 } }));
    // Two nodes differ by id even when all else is the same
    const c = findNode(accepted(doc([{ ...embed, id: 'n9' }])), 'n9') as ComponentNode;
    assert.notEqual(embedSignature(a), embedSignature(c));
  });
});

describe('export of an embedded story', () => {
  test('it is a comment and a note, with no import and no tag, and the rest is exported', () => {
    const imports = {
      'example-button--primary': {
        source: '../components/Button',
        imported: 'Button',
        local: 'Button',
        tag: 'Button',
      },
    };
    const mixed = accepted(
      doc([
        { id: 'n1', kind: 'component', story: 'example-button--primary' },
        { ...embed, id: 'n2' },
      ]),
    );
    const { code, notes } = exportDesign({ doc: mixed, imports });
    assert.match(code, /import \{ Button \} from "\.\.\/components\/Button"/);
    assert.match(code, /<Button \/>/);
    assert.match(code, /\{\/\* Composed: an embedded story is not exported \*\/\}/);
    assert.doesNotMatch(code, /embedtemp|Compose\b/i);
    assert.deepEqual(notes, [
      'Composed: not exported (an embedded story renders by its own function)',
    ]);
  });

  test('an answer for the embed in the imports is not used', () => {
    const imports = {
      'screens-embedtemp--compose': {
        source: '../Compose',
        imported: 'Compose',
        local: 'Compose',
        tag: 'Compose',
      },
    };
    const { code } = exportDesign({ doc: accepted(doc([embed])), imports });
    assert.doesNotMatch(code, /import|<Compose/);
  });

  test('edits to the element of an embed are noted once, as for a component', () => {
    const { notes } = exportDesign({
      doc: accepted(doc([embed])),
      imports: {},
      overrides: [
        {
          selector: '[data-se-node="n2"]',
          tag: 'section',
          label: 'section',
          style: { color: 'red' },
        },
      ],
    });
    assert.equal(notes.length, 2);
    assert.match(notes[0]!, /edits to the element it renders are not in the code/);
    assert.match(notes[1]!, /not exported \(an embedded story/);
  });
});

describe('the server and embeds while embedStory is off', () => {
  const source = (design: string) => `export default { title: 'Screens/Home' };
export const Default = {
  parameters: { storyEditor: { design: ${design} } },
};
`;
  const withEmbed =
    '{ version: 1, nodes: [{ id: "n1", kind: "component", story: "a-b--c", embed: true, props: { title: "x" } }] }';
  const without = '{ version: 1, nodes: [{ id: "n1", kind: "element", tag: "div" }] }';
  const setup = async (design: string) => {
    const dir = await mkdtemp(join(tmpdir(), 'story-editor-embed-'));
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
  const embeds = (...extra: unknown[]) =>
    accepted(
      doc([
        { id: 'n1', kind: 'component', story: 'a-b--c', embed: true, props: { title: 'x' } },
        ...extra,
      ]),
    );

  test('a page that has an embed can still be saved: the embed it has is kept', async () => {
    const file = await setup(withEmbed);
    const next = embeds({ id: 'n2', kind: 'element', tag: 'p' });
    await saveOverrides(file, request(file, next), true, true, false);
    const text = await readFile(file, 'utf8');
    assert.match(text, /embed: true/);
    assert.match(text, /tag: "p"/);
  });

  test('a new embed, or a changed one, is refused and the file is not touched', async () => {
    const file = await setup(without);
    const before = await readFile(file, 'utf8');
    await assert.rejects(
      saveOverrides(file, request(file, embeds()), true, true, false),
      (error: unknown) =>
        error instanceof StoryEditorError && /Embedding stories is turned off/.test(error.message),
    );
    assert.equal(await readFile(file, 'utf8'), before);

    const has = await setup(withEmbed);
    const kept = await readFile(has, 'utf8');
    for (const changed of [
      accepted(
        doc([{ id: 'n1', kind: 'component', story: 'a-b--c', embed: true, props: { title: 'y' } }]),
      ),
      accepted(
        doc([{ id: 'n1', kind: 'component', story: 'a-b--d', embed: true, props: { title: 'x' } }]),
      ),
      accepted(
        doc([{ id: 'n7', kind: 'component', story: 'a-b--c', embed: true, props: { title: 'x' } }]),
      ),
    ]) {
      await assert.rejects(
        saveOverrides(has, request(has, changed), true, true, false),
        /Embedding stories is turned off/,
      );
    }
    assert.equal(await readFile(has, 'utf8'), kept);
  });

  test('the refusal names the embeds that are new or changed', async () => {
    const file = await setup(withEmbed);
    const two = embeds({ id: 'n8', kind: 'component', story: 'a-b--c', embed: true });
    await assert.rejects(
      saveOverrides(file, request(file, two), true, true, false),
      (error: unknown) =>
        error instanceof StoryEditorError && /: n8 is new or changed$/.test(error.message),
    );
    assert.equal(embedRefusal(['n1', 'n2']).endsWith(': n1, n2 are new or changed'), true);
    assert.match(
      embedRefusal(['n1', 'n2', 'n3', 'n4', 'n5', 'n6']),
      /n1, n2, n3, n4, n5 and more are/,
    );
  });

  test('a second embed is a new one even when it is the same as the first', async () => {
    const file = await setup(withEmbed);
    const twice = embeds({
      id: 'n2',
      kind: 'component',
      story: 'a-b--c',
      embed: true,
      props: { title: 'x' },
    });
    await assert.rejects(
      saveOverrides(file, request(file, twice), true, true, false),
      /Embedding stories is turned off/,
    );
  });

  test('with the feature on, embeds are written; a save that leaves the document out keeps it', async () => {
    const file = await setup(without);
    await saveOverrides(file, request(file, embeds()), true, true, true);
    assert.match(await readFile(file, 'utf8'), /embed: true/);
    // The default of the parameter is on too (the rule is the caller's to switch off)
    const second = await setup(without);
    await saveOverrides(second, request(second, embeds()));
    assert.match(await readFile(second, 'utf8'), /embed: true/);

    // No document in the request: the file's own is left as it is, whatever the flag says
    const kept = await setup(withEmbed);
    await saveOverrides(
      kept,
      { storyId: 'screens-home--default', importPath: kept, overrides: [] },
      true,
      true,
      false,
    );
    assert.match(await readFile(kept, 'utf8'), /embed: true/);
  });

  test('duplicating a page keeps its embeds, and does not add new ones', async () => {
    const file = await setup(withEmbed);
    const base = {
      storyId: 'screens-home--default',
      importPath: file,
      newName: 'Copy',
      // The document of the request is written only with overrides (an empty list is enough)
      overrides: [],
    };
    await duplicateStory(file, { ...base, design: embeds() as DesignDoc }, true, true, false);
    assert.equal((await readFile(file, 'utf8')).match(/embed: true/g)?.length, 2);

    // With the flag left out, as for the other two, embeds are written (the caller switches it off)
    const open = await setup(without);
    await duplicateStory(open, {
      ...base,
      importPath: open,
      newName: 'Open',
      design: embeds() as DesignDoc,
    });
    assert.match(await readFile(open, 'utf8'), /embed: true/);

    const plain = await setup(without);
    const before = await readFile(plain, 'utf8');
    await assert.rejects(
      duplicateStory(
        plain,
        { ...base, importPath: plain, design: embeds() as DesignDoc },
        true,
        true,
        false,
      ),
      /Embedding stories is turned off/,
    );
    assert.equal(await readFile(plain, 'utf8'), before);
  });

  test('a document that cannot be read from the file counts as one with no embeds', async () => {
    const file = await setup('someVariable');
    const before = await readFile(file, 'utf8');
    await assert.rejects(
      saveOverrides(file, request(file, embeds()), true, true, false),
      /Embedding stories is turned off/,
    );
    assert.equal(await readFile(file, 'utf8'), before);
  });
});

describe('the args an embedded story was last given', () => {
  test('are the same when keys and values are', () => {
    assert.equal(sameValues({}, {}), true);
    assert.equal(sameValues({ a: 1, b: 'x' }, { b: 'x', a: 1 }), true);
    assert.equal(sameValues({ a: Number.NaN }, { a: Number.NaN }), true);
    const value = { deep: 1 };
    assert.equal(sameValues({ a: value }, { a: value }), true);
  });

  test('are not when a key or a value differs, in either direction', () => {
    assert.equal(sameValues({ a: 1, b: 2 }, { a: 1 }), false);
    assert.equal(sameValues({ a: 1 }, { a: 1, b: 2 }), false);
    assert.equal(sameValues({ a: 1 }, { a: 2 }), false);
    assert.equal(sameValues({ a: 1 }, { b: 1 }), false);
    // A key that holds undefined is not a missing key
    assert.equal(sameValues({ a: undefined }, { b: undefined }), false);
    assert.equal(sameValues({ a: undefined }, {}), false);
    // An object is compared by identity, not by its content
    assert.equal(sameValues({ a: { x: 1 } }, { a: { x: 1 } }), false);
    assert.equal(sameValues({ a: 0 }, { a: -0 }), false);
  });
});
