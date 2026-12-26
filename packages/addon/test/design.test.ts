import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  appendNode,
  canHaveChildren,
  countNodes,
  type DesignDoc,
  type DesignNode,
  findNode,
  isNodeId,
  isStoryId,
  MAX_DESIGN_DEPTH,
  MAX_DESIGN_NODES,
  nodeLabel,
  nodeSelector,
  reanchorSelector,
  plainProps,
  removeNode,
  sanitizeDesign,
  selectorNode,
} from '../src/shared/design.ts';
import {
  isDraftKey,
  isOverrideSelector,
  parseDrafts,
  sameDraft,
  withoutOrphanOverrides,
  withoutStrayDesign,
} from '../src/shared/overrides.ts';

const doc = (nodes: unknown[]) => ({ version: 1, nodes });
const refused = (input: unknown) => {
  const result = sanitizeDesign(input);
  let shown = '';
  try {
    shown = String(JSON.stringify(input)).slice(0, 120);
  } catch {
    shown = '(circular)';
  }
  assert.equal(result.ok, false, shown);
  return result.ok ? '' : result.error;
};
const accepted = (input: unknown): DesignDoc => {
  const result = sanitizeDesign(input);
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.ok ? result.doc : { version: 1, nodes: [] };
};

const card: DesignNode = {
  id: 'n1',
  kind: 'component',
  story: 'example-profilecard--default',
  props: { name: 'Jane' },
  children: [{ id: 'n2', kind: 'text', text: 'Hello' }],
};

describe('sanitizeDesign: documents that are fine', () => {
  test('accepts an empty page, components, elements and text', () => {
    accepted(doc([]));
    const result = accepted(
      doc([
        card,
        {
          id: 'n3',
          kind: 'element',
          tag: 'a',
          attrs: { href: 'https://example.com/a?b=c', title: 'x' },
          children: [{ id: 'n4', kind: 'text', text: 'link' }],
        },
        { id: 'n5', kind: 'element', tag: 'img', attrs: { src: '/logo.png', alt: 'Logo' } },
      ]),
    );
    assert.equal(countNodes(result), 5);
  });

  test('returns a copy that shares nothing with the input', () => {
    const input = doc([{ ...card }]);
    const result = accepted(input);
    assert.notEqual(result.nodes[0], (input.nodes as DesignNode[])[0]);
    (
      (input.nodes[0] as DesignNode & { props: Record<string, unknown> }).props as Record<
        string,
        unknown
      >
    ).name = 'changed';
    assert.deepEqual((result.nodes[0] as { props: unknown }).props, { name: 'Jane' });
  });

  test('allows relative links, anchors and small data images', () => {
    for (const href of [
      '/a/b',
      'page.html',
      '#top',
      '../up',
      '',
      'https://x.test',
      'http://x.test',
    ]) {
      accepted(doc([{ id: 'n1', kind: 'element', tag: 'a', attrs: { href } }]));
    }
    accepted(
      doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'img',
          attrs: { src: 'a.png', alt: '' },
        },
      ]),
    );
    accepted(doc([{ ...card, props: { icon: 'data:image/png;base64,iVBORw0KGgo=' } }]));
  });
});

describe('sanitizeDesign: hostile documents', () => {
  test('refuses what is not a document', () => {
    for (const input of [
      null,
      undefined,
      1,
      'x',
      [],
      doc([]).nodes,
      { version: 2, nodes: [] },
      { version: 1 },
      { version: 1, nodes: {} },
    ]) {
      refused(input);
    }
    refused({ version: 1, nodes: [], extra: true });
  });

  test('refuses fields and kinds it does not know', () => {
    refused(doc([{ ...card, style: { color: 'red' } }]));
    refused(doc([{ ...card, className: 'x' }]));
    refused(doc([{ id: 'n1', kind: 'script', text: 'x' }]));
    refused(doc([{ id: 'n1', kind: 'text', text: 'x', story: 'a--b' }]));
    refused(doc([{ id: 'n1', kind: 'element', tag: 'div', story: 'a--b' }]));
    refused(doc([{ kind: 'text', text: 'x' }]));
  });

  test('refuses key, ref and style under any spelling of the name', () => {
    for (const name of ['Style', 'STYLE', 'Key', 'Ref', 'style']) {
      const result = sanitizeDesign({
        version: 1,
        nodes: [{ id: 'n1', kind: 'component', story: 'a--b', props: { [name]: 'x' } }],
      });
      assert.equal(result.ok, false, name);
    }
  });

  test('refuses tags outside the allowlist', () => {
    for (const tag of [
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'link',
      'meta',
      'form',
      'input',
      'button',
      'svg',
      'video',
      'base',
      'DIV',
      '__proto__',
      'constructor',
    ]) {
      refused(doc([{ id: 'n1', kind: 'element', tag }]));
    }
  });

  test('refuses attributes outside the allowlist, event handlers and style', () => {
    for (const attrs of [
      { onclick: 'x()' },
      { onerror: 'x()' },
      { style: 'color:red' },
      { class: 'x' },
      { id: 'x' },
      { srcdoc: '<script>' },
      { 'data-x': '1' },
      { target: '_blank' },
      { href: 'https://a.test', src: 'x' },
    ]) {
      refused(doc([{ id: 'n1', kind: 'element', tag: 'a', attrs }]));
    }
    refused(doc([{ id: 'n1', kind: 'element', tag: 'div', attrs: { href: '/x' } }]));
    refused(doc([{ id: 'n1', kind: 'element', tag: 'a', attrs: { src: '/x' } }]));
    refused(doc([{ id: 'n1', kind: 'element', tag: 'a', attrs: { alt: 'x' } }]));
  });

  test('refuses URLs that could run something or leave the page in a surprising way', () => {
    for (const href of [
      'javascript:alert(1)',
      ' javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>',
      'vbscript:x',
      '//evil.test/x',
      '/\\evil.test',
      'https://a.test/ b',
      'ftp://x.test',
      'mailto:a@b.test',
      'a:b',
      'x'.repeat(501),
    ]) {
      refused(doc([{ id: 'n1', kind: 'element', tag: 'a', attrs: { href } }]));
    }
    refused(
      doc([
        { id: 'n1', kind: 'element', tag: 'img', attrs: { src: 'data:text/html;base64,AAAA' } },
      ]),
    );
  });

  test('refuses props that would make a component run something', () => {
    for (const props of [
      { dangerouslySetInnerHTML: { __html: '<img onerror=x>' } },
      { ref: 'x' },
      { key: 'x' },
      { onClick: 'x' },
      { onMouseOver: 'x' },
      { style: { color: 'red' } },
      { __proto__: { a: 1 } },
      JSON.parse('{"__proto__": {"polluted": true}}'),
      JSON.parse('{"a": {"__proto__": {"polluted": true}}}'),
      JSON.parse('{"constructor": {"prototype": {}}}'),
      { href: 'javascript:alert(1)' },
      { nested: { url: ' JAVASCRIPT:alert(1)' } },
      { url: 'java\tscript:alert(1)' },
      { url: '\u0001 javascript:alert(1)' },
      { url: 'jav\nascript:alert(1)' },
      { url: 'data:image/svg+xml,<svg onload=x>' },
      { url: 'DATA:text/html;base64,AAAA' },
      { list: ['ok', 'vbscript:x'] },
      { html: 'data:text/html,<script>' },
      { n: Number.POSITIVE_INFINITY },
      { n: Number.NaN },
      { f: () => 1 },
      { s: Symbol('x') },
      { d: new Date() },
      { m: new Map() },
      { c: new (class A {})() },
      { u: undefined },
      // The same names inside a props bag that a component forwards to an element (`slotProps`)
      {
        slotProps: {
          root: { dangerouslySetInnerHTML: { __html: '<img src=x onerror=alert(1)>' } },
        },
      },
      { inputProps: { DANGEROUSLYSETINNERHTML: { __html: 'x' } } },
      { slotProps: { root: { onClick: 'x' } } },
      { slotProps: [{ onerror: 'alert(1)' }] },
      { ONCLICK: 'alert(1)' },
      { 'onClick\n': 'x' },
      { frame: { srcDoc: '<script>alert(1)</script>' } },
      { srcdoc: '<script>alert(1)</script>' },
      // A prop that forges the editor's own mark would make two elements answer to one node
      { 'data-se-node': 'n1' },
      { rest: { 'data-se-stamped': '' } },
      { 'DATA-SE-NODE': 'n1' },
    ]) {
      refused(doc([{ id: 'n1', kind: 'component', story: 'a--b', props }]));
    }
    // Prose that starts like a scheme is only prose
    accepted(
      doc([
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { label: 'Data: 5 rows', title: 'Learn JavaScript: the good parts', note: 'data' },
        },
      ]),
    );
    // A prop whose name merely starts with "on" in lowercase is an ordinary name
    accepted(
      doc([{ id: 'n1', kind: 'component', story: 'a--b', props: { online: true, once: 1 } }]),
    );
    // Data that has a `key` or a `ref` in it is data (table columns, for one), only the props object
    // itself cannot have them
    accepted(
      doc([
        {
          id: 'n1',
          kind: 'component',
          story: 'a--b',
          props: { columns: [{ key: 'name', label: 'Name' }], opts: { ref: 'a', style: 'dense' } },
        },
      ]),
    );
  });

  test('refuses a document whose nodes together are too large', () => {
    // 2000 nodes that are each under the limit, and over it together
    const nodes = Array.from({ length: 100 }, (_, i) => ({
      id: `n${i + 1}`,
      kind: 'component' as const,
      story: 'a--b',
      props: { text: 'x'.repeat(5000) },
    }));
    refused(doc(nodes));
  });

  test('refuses props that are too big or too deep', () => {
    refused(
      doc([{ id: 'n1', kind: 'component', story: 'a--b', props: { text: 'x'.repeat(10_001) } }]),
    );
    let deep: unknown = 'x';
    for (let i = 0; i < 20; i++) deep = { a: deep };
    refused(doc([{ id: 'n1', kind: 'component', story: 'a--b', props: { deep } }]));
  });

  test('refuses story ids that are not story ids', () => {
    for (const story of [
      '',
      'a',
      'a--',
      '--b',
      'A--B',
      'a--b c',
      'a/b--c',
      '../x--y',
      'a--b"]',
      'a'.repeat(200) + '--b',
    ]) {
      refused(doc([{ id: 'n1', kind: 'component', story }]));
    }
    assert.ok(isStoryId('example-button--primary'));
  });

  test('refuses node ids that are not ids, and ids used twice', () => {
    for (const id of ['', 'n', 'n0x', 'N1', 'n1234567', '1', 'n1"] { color: red', 'n-1', 7, null]) {
      refused(doc([{ id, kind: 'text', text: 'x' }]));
    }
    refused(
      doc([
        { id: 'n1', kind: 'text', text: 'a' },
        { id: 'n1', kind: 'text', text: 'b' },
      ]),
    );
    refused(
      doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'div',
          children: [{ id: 'n1', kind: 'text', text: 'a' }],
        },
      ]),
    );
    assert.ok(isNodeId('n1') && !isNodeId('n01x'));
  });

  test('refuses void elements with children, and children that are not a list', () => {
    refused(
      doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'img',
          children: [{ id: 'n2', kind: 'text', text: 'x' }],
        },
      ]),
    );
    refused(
      doc([
        { id: 'n1', kind: 'element', tag: 'div', children: { id: 'n2', kind: 'text', text: 'x' } },
      ]),
    );
  });

  test('holds the limits on size, depth and text', () => {
    refused(doc([{ id: 'n1', kind: 'text', text: 'x'.repeat(2001) }]));
    refused(doc([{ id: 'n1', kind: 'element', tag: 'div', name: 'x'.repeat(81) }]));
    const many = Array.from({ length: MAX_DESIGN_NODES + 1 }, (_, i) => ({
      id: `n${i + 1}`,
      kind: 'text',
      text: 'x',
    }));
    refused(doc(many));
    accepted(doc(many.slice(0, MAX_DESIGN_NODES)));
    const nest = (levels: number): unknown => {
      let node: unknown = { id: `n${levels}`, kind: 'element', tag: 'div' };
      for (let i = levels - 1; i >= 1; i--)
        node = { id: `n${i}`, kind: 'element', tag: 'div', children: [node] };
      return node;
    };
    accepted(doc([nest(MAX_DESIGN_DEPTH)]));
    refused(doc([nest(MAX_DESIGN_DEPTH + 1)]));
    // A document that nests far past anything real is refused without overflowing the stack
    refused(doc([nest(5000)]));
  });

  test('refuses a document that points at itself', () => {
    const loop: Record<string, unknown> = { id: 'n1', kind: 'element', tag: 'div' };
    loop.children = [loop];
    refused(doc([loop]));
  });

  test('never touches the prototype of what it returns', () => {
    const result = accepted(doc([{ ...card, props: JSON.parse('{"a":1}') }]));
    assert.equal(Object.getPrototypeOf(result.nodes[0]), Object.prototype);
    assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  });
});

describe('plainProps (the args of a story, for a node)', () => {
  test('keeps plain data and names what it left out', () => {
    const { props, dropped } = plainProps({
      variant: 'primary',
      size: 3,
      flags: [true, null],
      onClick: () => {},
      icon: { $$typeof: Symbol.for('react.element') },
      ref: 'x',
      style: { color: 'red' },
      link: 'javascript:alert(1)',
    });
    assert.deepEqual(props, { variant: 'primary', size: 3, flags: [true, null] });
    assert.deepEqual(dropped.sort(), ['icon', 'link', 'onClick', 'ref', 'style']);
  });

  test('stays within the size limit', () => {
    const { props, dropped } = plainProps({ a: 'x'.repeat(6000), b: 'y'.repeat(6000), c: 1 });
    assert.ok(JSON.stringify(props).length <= 10_000);
    assert.ok(dropped.length >= 1);
  });

  test('copes with things that are not objects', () => {
    assert.deepEqual(plainProps(undefined), { props: {}, dropped: [] });
    assert.deepEqual(plainProps('x'), { props: {}, dropped: [] });
  });
});

describe('operations', () => {
  const base = accepted(
    doc([
      { id: 'n1', kind: 'element', tag: 'div', children: [{ id: 'n2', kind: 'text', text: 'a' }] },
      { id: 'n3', kind: 'component', story: 'a--b' },
      { id: 'n4', kind: 'element', tag: 'hr' },
    ]),
  );

  test('appends at the end of the page or into a container, with fresh ids', () => {
    const candidate: DesignNode = {
      id: 'n1',
      kind: 'component',
      story: 'c--d',
      children: [{ id: 'n2', kind: 'text', text: 'Go' }],
    };
    const atEnd = appendNode(base, undefined, candidate);
    assert.ok('doc' in atEnd);
    if ('doc' in atEnd) {
      assert.equal(atEnd.id, 'n5');
      assert.deepEqual(
        atEnd.doc.nodes.map((n) => n.id),
        ['n1', 'n3', 'n4', 'n5'],
      );
      assert.equal(findNode(atEnd.doc, 'n6')?.kind, 'text');
    }
    const inside = appendNode(base, 'n1', candidate);
    assert.ok('doc' in inside);
    if ('doc' in inside) {
      const container = findNode(inside.doc, 'n1');
      assert.equal(container?.kind === 'element' && container.children?.length, 2);
    }
    assert.equal(countNodes(base), 4, 'the original is not changed');
  });

  test('says no when the target cannot hold children or is gone', () => {
    const text: DesignNode = { id: 'n1', kind: 'text', text: 'x' };
    assert.ok('error' in appendNode(base, 'n4', text));
    assert.ok('error' in appendNode(base, 'n2', text));
    assert.ok('error' in appendNode(base, 'n99', text));
    assert.equal(canHaveChildren(findNode(base, 'n3')!), true);
    assert.equal(canHaveChildren(findNode(base, 'n4')!), false);
  });

  test('refuses an insert that would pass a limit', () => {
    const full = accepted(
      doc(
        Array.from({ length: MAX_DESIGN_NODES }, (_, i) => ({
          id: `n${i + 1}`,
          kind: 'text',
          text: 'x',
        })),
      ),
    );
    assert.ok('error' in appendNode(full, undefined, { id: 'n1', kind: 'text', text: 'y' }));
  });

  test('removes a node with everything under it, and says which ids went', () => {
    const { doc: next, removed } = removeNode(base, 'n1');
    assert.deepEqual(removed.sort(), ['n1', 'n2']);
    assert.deepEqual(
      next.nodes.map((n) => n.id),
      ['n3', 'n4'],
    );
    const none = removeNode(base, 'n99');
    assert.deepEqual(none.removed, []);
    assert.equal(none.doc, base);
  });

  test('does not reuse the id of a node that is still there', () => {
    const { doc: without } = removeNode(base, 'n3');
    const result = appendNode(without, undefined, { id: 'n1', kind: 'text', text: 'x' });
    assert.ok('doc' in result);
    if ('doc' in result) assert.equal(result.id, 'n5');
  });

  test('labels nodes', () => {
    assert.equal(nodeLabel({ id: 'n1', kind: 'element', tag: 'div' }), 'div');
    assert.equal(
      nodeLabel({ id: 'n1', kind: 'component', story: 'example-button--primary' }),
      'example-button / primary',
    );
    assert.equal(
      nodeLabel({ id: 'n1', kind: 'component', story: 'a--b', name: 'Button' }),
      'Button',
    );
    assert.equal(
      nodeLabel({ id: 'n1', kind: 'text', text: 'x'.repeat(40) }),
      `"${'x'.repeat(24)}…"`,
    );
  });
});

describe('selectors anchored to a node', () => {
  test('the shapes that can be saved', () => {
    for (const selector of [
      '> div:nth-of-type(1)',
      'body > div:nth-of-type(1)',
      '[data-se-node="n3"]',
      '[data-se-node="n3"] > span:nth-of-type(1)',
      '[data-se-node="n12"] > div:nth-of-type(2) > p:nth-of-type(1)',
    ]) {
      assert.ok(isOverrideSelector(selector), selector);
    }
  });

  test('the shapes that cannot', () => {
    for (const selector of [
      '[data-se-node="n3"] span',
      '[data-se-node="n3"] > ',
      '[data-se-node="x3"]',
      '[data-se-node="n3"]{}',
      '[data-se-node="n3"] > span:nth-of-type(1) { color: red }',
      '[data-se-node="n3"], body',
      '[data-se-node="n3"]\n> span:nth-of-type(1)',
      '[data-se-node=n3]',
      '[data-se-node="n3"] > span:nth-of-type(1) >',
      '> ',
      'body > ',
      '',
    ]) {
      assert.ok(!isOverrideSelector(selector), JSON.stringify(selector));
    }
  });

  test('moves a path to another node', () => {
    assert.equal(reanchorSelector('[data-se-node="n3"]', 'n9'), '[data-se-node="n9"]');
    assert.equal(
      reanchorSelector('[data-se-node="n3"] > h2:nth-of-type(1) > span:nth-of-type(2)', 'n12'),
      '[data-se-node="n12"] > h2:nth-of-type(1) > span:nth-of-type(2)',
    );
    // A path that is not anchored to a node is left as it is
    assert.equal(reanchorSelector('> p:nth-of-type(1)', 'n9'), '> p:nth-of-type(1)');
  });

  test('builds and reads them', () => {
    assert.equal(nodeSelector('n3'), '[data-se-node="n3"]');
    assert.equal(selectorNode('[data-se-node="n3"] > p:nth-of-type(1)'), 'n3');
    assert.equal(selectorNode('> p:nth-of-type(1)'), undefined);
  });
});

describe('drafts', () => {
  test('reads a draft saved before design pages existed (a bare list)', () => {
    const override = { selector: '> p:nth-of-type(1)', tag: 'p', label: 'p', hidden: true };
    const drafts = parseDrafts(JSON.stringify({ 'a--b': [override] }));
    assert.deepEqual(drafts['a--b'], { overrides: [override] });
  });

  test('reads the new shape and checks the document in it', () => {
    const good = parseDrafts(JSON.stringify({ 'a--b': { overrides: [], design: doc([card]) } }));
    assert.equal(good['a--b']?.design?.nodes.length, 1);
    const hostile = parseDrafts(
      JSON.stringify({
        'a--b': { overrides: [], design: doc([{ id: 'n1', kind: 'element', tag: 'script' }]) },
      }),
    );
    assert.deepEqual(hostile['a--b'], { overrides: [] });
  });

  test('survives garbage', () => {
    for (const raw of [
      null,
      '',
      'not json',
      '[]',
      '"x"',
      '{"a":1}',
      '{"a":null}',
      '{"a":{"overrides":5}}',
    ]) {
      const drafts = parseDrafts(raw);
      assert.ok(drafts && typeof drafts === 'object');
    }
    assert.deepEqual(parseDrafts('{"a":{"overrides":5}}'), { a: { overrides: [] } });
  });

  test('a key that would reach the prototype is not a draft, other ids are (they are not only ASCII)', () => {
    const accented = 'caf\u00e9--primary';
    const japanese = '\u30dc\u30bf\u30f3--\u4e3b';
    const drafts = parseDrafts(
      JSON.stringify({ [accented]: { overrides: [] }, [japanese]: { overrides: [] } }).replace(
        '{',
        '{"__proto__":{"overrides":[]},"constructor":{"overrides":[]},"prototype":{"overrides":[]},',
      ),
    );
    assert.deepEqual(Object.keys(drafts), [accented, japanese]);
    assert.equal(Object.getPrototypeOf(drafts), Object.prototype);
    assert.ok(isDraftKey(accented) && isDraftKey(japanese) && isDraftKey('a--b'));
    for (const key of [
      '__proto__',
      'constructor',
      'prototype',
      'toString',
      'valueOf',
      'hasOwnProperty',
      '',
      5,
      null,
      {},
    ]) {
      assert.equal(isDraftKey(key), false);
    }
  });

  test('keeps only the overrides that have a tag and the selector shape the editor writes', () => {
    const good = { selector: '> p:nth-of-type(1)', tag: 'p', label: 'p', hidden: true };
    const onNode = { selector: '[data-se-node="n2"] > p:nth-of-type(1)', tag: 'p', hidden: true };
    const drafts = parseDrafts(
      JSON.stringify({
        'a--b': {
          overrides: [
            good,
            onNode,
            null,
            5,
            'x',
            [],
            {},
            { selector: 5, tag: 'p' },
            { selector: '> div, body *', tag: 'div', hidden: true },
            { selector: '> p:nth-of-type(1) { x: y } a', tag: 'p' },
            { selector: '> p:nth-of-type(1)' },
          ],
        },
        'c--d': [null, good, { selector: 'body *', tag: 'p' }],
      }),
    );
    assert.deepEqual(drafts['a--b'], { overrides: [good, onNode] });
    assert.deepEqual(drafts['c--d'], { overrides: [good] });
  });

  test('a document in a draft counts only for a story that has one saved', () => {
    const draft = { overrides: [], design: accepted(doc([card])) };
    assert.deepEqual(withoutStrayDesign(draft, undefined), { overrides: [] });
    assert.equal(withoutStrayDesign(draft, accepted(doc([card]))), draft);
    assert.equal(withoutStrayDesign(undefined, undefined), undefined);
    const plain = { overrides: [] };
    assert.equal(withoutStrayDesign(plain, undefined), plain);
  });

  test('drops an edit that names a node that is not on the page', () => {
    const edit = (selector: string) => ({ selector, tag: 'p', label: 'p', hidden: true as const });
    const design = accepted(
      doc([
        {
          id: 'n1',
          kind: 'element',
          tag: 'div',
          children: [{ id: 'n3', kind: 'text', text: 'x' }],
        },
      ]),
    );
    const draft = {
      overrides: [
        edit('[data-se-node="n1"]'),
        edit('[data-se-node="n3"] > p:nth-of-type(1)'),
        edit('[data-se-node="n2"] > p:nth-of-type(1)'),
        edit('> p:nth-of-type(2)'),
      ],
      design,
    };
    assert.deepEqual(
      withoutOrphanOverrides(draft).overrides.map((o) => o.selector),
      ['[data-se-node="n1"]', '[data-se-node="n3"] > p:nth-of-type(1)', '> p:nth-of-type(2)'],
    );
    // Nothing to drop: the same object comes back
    const clean = { overrides: [edit('[data-se-node="n1"]')], design };
    assert.equal(withoutOrphanOverrides(clean), clean);
    // A story that is not a page has no nodes to name
    const plainDraft = { overrides: [edit('[data-se-node="n9"]')] };
    assert.equal(withoutOrphanOverrides(plainDraft), plainDraft);
  });

  test('compares overrides and document together', () => {
    const a = { overrides: [], design: doc([card]) as DesignDoc };
    assert.ok(sameDraft(a, { overrides: [], design: accepted(doc([card])) }));
    assert.ok(!sameDraft(a, { overrides: [] }));
    assert.ok(
      !sameDraft(a, {
        overrides: [{ selector: '> p:nth-of-type(1)', tag: 'p', label: 'p', hidden: true }],
        design: a.design,
      }),
    );
  });
});
