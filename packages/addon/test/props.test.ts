import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  type ComponentNode,
  type DesignDoc,
  findNode,
  propsOf,
  sanitizeDesign,
} from '../src/shared/design.ts';
import { writeProp } from '../src/shared/design-args.ts';
import {
  MAPPED,
  MAX_OPTIONS,
  MAX_SPECS,
  parsePropSpecs,
  propRows,
  propSpecsOf,
} from '../src/shared/props.ts';

const specNames = (argTypes: unknown) => propSpecsOf(argTypes).map((spec) => spec.name);
const one = (argType: unknown) => propSpecsOf({ prop: argType })[0];

describe('propSpecsOf', () => {
  test('reads the kinds Storybook gives the controls of an arg', () => {
    assert.deepEqual(one({ control: 'select', options: ['a', 'b'] }), {
      name: 'prop',
      kind: 'select',
      options: ['a', 'b'],
    });
    assert.deepEqual(one({ control: { type: 'radio' }, options: [1, 2] })?.options, [1, 2]);
    assert.equal(one({ control: { type: 'boolean' } })?.kind, 'boolean');
    assert.equal(one({ control: 'number' })?.kind, 'number');
    assert.equal(one({ control: { type: 'range', min: 0, max: 5 } })?.kind, 'number');
    assert.equal(one({ control: 'text' })?.kind, 'text');
    assert.equal(one({ control: 'color' })?.kind, 'text');
    assert.equal(one({ control: 'object' })?.kind, 'json');
    assert.equal(one({ control: 'multi-select', options: ['a', 'b'] })?.kind, 'json');
  });

  test('reads the type when there is no control, and an enum as a select', () => {
    assert.equal(one({ type: { name: 'boolean' } })?.kind, 'boolean');
    assert.equal(one({ type: { name: 'number' } })?.kind, 'number');
    assert.equal(one({ type: { name: 'string' } })?.kind, 'text');
    assert.equal(one({ type: 'string' })?.kind, 'text');
    assert.equal(one({ type: { name: 'array', value: { name: 'string' } } })?.kind, 'json');
    assert.deepEqual(one({ type: { name: 'enum', value: ['x', 'y'] } }), {
      name: 'prop',
      kind: 'select',
      options: ['x', 'y'],
    });
  });

  test('leaves out what no field can edit', () => {
    assert.deepEqual(
      specNames({
        hidden: { control: false },
        normalized: { control: { disable: true } },
        normalizedWithType: { control: { type: 'text', disable: true } },
        table: { control: 'text', table: { disable: true } },
        fn: { type: { name: 'function' } },
        date: { control: 'date' },
        file: { control: 'file' },
        nothing: {},
        notObject: 'text',
        onClick: { control: 'text' },
        children: { control: 'text' },
        style: { control: 'text' },
        key: { control: 'text' },
        dangerouslySetInnerHTML: { control: 'object' },
        'not-a-name': { control: 'text' },
        ok: { control: 'text' },
      }),
      ['ok'],
    );
  });

  test('a mapped arg is shown, not edited', () => {
    const spec = one({ control: 'select', options: ['one', 'two'], mapping: { one: 1, two: 2 } });
    assert.equal(spec?.kind, 'select');
    assert.equal(spec?.readonly, MAPPED);
    // An empty mapping maps nothing
    assert.equal(one({ control: 'select', options: ['one'], mapping: {} })?.readonly, undefined);
  });

  test('options are plain values, few, and short', () => {
    assert.equal(one({ control: 'select', options: ['a', {}] }), undefined);
    assert.equal(one({ control: 'select', options: [] }), undefined);
    assert.equal(one({ control: 'select', options: [() => 1] }), undefined);
    assert.equal(one({ control: 'select', options: [Number.NaN] }), undefined);
    assert.equal(one({ control: 'select', options: ['x'.repeat(101)] }), undefined);
    const many = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => `o${i}`);
    assert.equal(one({ control: 'select', options: many }), undefined);
    assert.deepEqual(one({ control: 'select', options: ['a', 'a', 'b'] })?.options, ['a', 'b']);
    // A select with unusable options is not a text field by accident
    assert.equal(
      one({ control: 'select', options: ['a', {}], type: { name: 'string' } }),
      undefined,
    );
  });

  test('a description is one short line', () => {
    const spec = one({
      control: 'text',
      description: `First line\n\u0000second ${'x'.repeat(400)}`,
    });
    assert.ok(spec?.description);
    assert.ok(spec.description.length <= 200);
    assert.doesNotMatch(spec.description, /[\u0000-\u001f]/);
    assert.equal(one({ control: 'text', description: 5 })?.description, undefined);
  });

  test('names that reach the prototype are not props, and nothing inherited is read', () => {
    const argTypes = JSON.parse(
      '{"__proto__":{"control":"text"},"constructor":{"control":"text"},"prototype":{"control":"text"},"toString":{"control":"text"}}',
    );
    assert.deepEqual(specNames(argTypes), ['toString']);
    // `control` is read from the entry itself, never from its prototype
    const inherits = Object.create({ control: 'text' });
    assert.equal(one(inherits), undefined);
    assert.deepEqual(specNames(Object.create({ inherited: { control: 'text' } })), []);
  });

  test('data that throws or is not an object costs nothing', () => {
    const throwing = {
      get control(): string {
        throw new Error('no');
      },
    };
    const argTypes = new Proxy(
      { ok: { control: 'text' }, bad: throwing },
      {
        get(target, key) {
          if (key === 'bad') throw new Error('no');
          return Reflect.get(target, key);
        },
      },
    );
    assert.deepEqual(specNames(argTypes), ['ok']);
    for (const input of [undefined, null, 5, 'text', [], () => 1]) {
      assert.deepEqual(propSpecsOf(input), []);
    }
    const cyclic: Record<string, unknown> = { control: 'object' };
    cyclic.self = cyclic;
    assert.equal(one(cyclic)?.kind, 'json');
  });

  test('at most MAX_SPECS props', () => {
    const argTypes = Object.fromEntries(
      Array.from({ length: MAX_SPECS + 30 }, (_, i) => [`p${i}`, { control: 'text' }]),
    );
    assert.equal(propSpecsOf(argTypes).length, MAX_SPECS);
  });
});

describe('propSpecsOf with the args of the story', () => {
  const kinds = (argTypes: unknown, args: unknown) =>
    Object.fromEntries(propSpecsOf(argTypes, args).map((spec) => [spec.name, spec.kind]));

  test('args that cannot be fields do not use up the places of those that can', () => {
    const args: Record<string, unknown> = {};
    // More than MAX_SPECS args that a field is refused for (a name with a dash, a text under `on…`)
    for (let i = 0; i < MAX_SPECS + 20; i++) args[i % 2 ? `aria-x${i}` : `onx${i}`] = 'text';
    args.size = 2;
    args.variant = 'solid';
    assert.deepEqual(kinds({}, args), { size: 'number', variant: 'text' });
  });

  test('an arg that argTypes do not describe is a field typed by its value', () => {
    assert.deepEqual(
      kinds(
        {},
        { variant: 'solid', size: 2, loading: false, tags: ['a'], theme: { a: 1 }, children: 'x' },
      ),
      { variant: 'text', size: 'number', loading: 'boolean', tags: 'json', theme: 'json' },
    );
  });
  test('argTypes win over the arg of the same name, and a disabled one stays disabled', () => {
    const argTypes = {
      color: { control: 'select', options: ['red', 'green'] },
      hidden: { control: false },
    };
    const specs = propSpecsOf(argTypes, { color: 'red', hidden: 'x', size: '2' });
    assert.deepEqual(
      specs.map((spec) => [spec.name, spec.kind]),
      [
        ['color', 'select'],
        ['size', 'text'],
      ],
    );
    assert.deepEqual(specs[0]?.options, ['red', 'green']);
  });
  test('what a field cannot hold is left out', () => {
    const element = { $$typeof: Symbol.for('react.element'), type: 'div', props: {} };
    class Thing {}
    assert.deepEqual(
      kinds(undefined, {
        onClick: () => 1,
        icon: element,
        thing: new Thing(),
        nothing: null,
        missing: undefined,
        big: Number.POSITIVE_INFINITY,
        sym: Symbol('x'),
        ok: 'yes',
        proto: Object.create(null),
      }),
      { ok: 'text', proto: 'json' },
    );
  });
  test('names the document would refuse are left out', () => {
    // `onSelect` as text would be refused when written, so it is not offered; `style` and the like too
    const args = JSON.parse(
      '{"onSelect": "x", "style": "x", "__proto__": "x", "constructor": "x", "ok": 1}',
    );
    assert.deepEqual(kinds({}, args), { ok: 'number' });
  });
  test('a getter that throws costs only its entry, and the answer is never longer than MAX_SPECS', () => {
    const args = {
      ok: 'x',
      get bad(): string {
        throw new Error('no');
      },
    };
    assert.deepEqual(kinds({}, args), { ok: 'text' });
    const many = Object.fromEntries(
      Array.from({ length: MAX_SPECS + 30 }, (_, i) => [`p${i}`, 'x']),
    );
    assert.equal(propSpecsOf({}, many).length, MAX_SPECS);
    const some = Object.fromEntries(
      Array.from({ length: MAX_SPECS }, (_, i) => [`q${i}`, { control: 'text' }]),
    );
    assert.equal(propSpecsOf(some, { extra: 'x' }).length, MAX_SPECS);
    for (const input of [undefined, null, 5, 'x', [], () => 1]) {
      assert.deepEqual(propSpecsOf({}, input), []);
    }
    const revoked = Proxy.revocable({ a: 'x' }, {});
    revoked.revoke();
    assert.deepEqual(propSpecsOf({}, revoked.proxy), []);
  });
});

describe('parsePropSpecs', () => {
  test('keeps well-formed entries once each and nothing else', () => {
    const specs = parsePropSpecs([
      { name: 'a', kind: 'text' },
      { name: 'a', kind: 'number' },
      { name: 'b', kind: 'select', options: ['x'] },
      { name: 'c', kind: 'select' },
      { name: 'd', kind: 'select', options: [{}] },
      { name: 'e', kind: 'binary' },
      { name: '__proto__', kind: 'text' },
      { name: 'children', kind: 'text' },
      { name: 'onClick', kind: 'text' },
      { name: 'style', kind: 'text' },
      { name: 5, kind: 'text' },
      { kind: 'text' },
      null,
      'text',
      { name: 'f', kind: 'json', description: 'x'.repeat(500), readonly: 'why', extra: 1 },
    ]);
    assert.deepEqual(
      specs.map((spec) => [spec.name, spec.kind]),
      [
        ['a', 'text'],
        ['b', 'select'],
        ['f', 'json'],
      ],
    );
    assert.equal(specs[2]?.description?.length, 200);
    assert.equal(specs[2]?.readonly, 'why');
    assert.ok(!('extra' in specs[2]!));
  });

  test('an answer that cannot be read is no specs, and costs nothing', () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const throwingList = new Proxy([], {
      get() {
        throw new Error('no');
      },
    });
    assert.deepEqual(parsePropSpecs(throwingList), []);
    // An entry that throws is left out; the others stay
    assert.deepEqual(
      parsePropSpecs([
        revoked.proxy,
        { name: 'a', kind: 'text' },
        { name: 'b', kind: 'select', options: revoked.proxy },
      ]).map((spec) => spec.name),
      ['a'],
    );
  });

  test('a name that starts with "on" is a prop when no text goes under it', () => {
    const names = (specs: unknown[]) => parsePropSpecs(specs).map((spec) => spec.name);
    assert.deepEqual(
      names([
        { name: 'only', kind: 'boolean' },
        { name: 'online', kind: 'number' },
        { name: 'onions', kind: 'json' },
        { name: 'onset', kind: 'select', options: [1, 2] },
        // A lowercase handler name that holds a number or an object is a value, not code: the
        // document accepts it (a text or a list under it is refused), and so does the inspector
        { name: 'onclick', kind: 'json' },
        { name: 'onerror', kind: 'number' },
        { name: 'onload', kind: 'text' },
        // A text under such a name is refused by the document, so there is no field for it
        { name: 'onboarding', kind: 'text' },
        { name: 'onlooker', kind: 'select', options: ['a', 'b'] },
        // A handler is a handler whatever it holds
        { name: 'onClick', kind: 'boolean' },
        { name: 'onChange', kind: 'json' },
      ]),
      ['only', 'online', 'onions', 'onset', 'onclick', 'onerror'],
    );
    // And the document agrees with what the field would write
    const design = doc({});
    assert.ok('doc' in writeProp(design, 'n1', 'only', true, {}));
    assert.ok('error' in writeProp(design, 'n1', 'onboarding', 'x', {}));
    // A list is the text its items make (`Onclick: ['x']` became `onclick="x"`), so it is refused too
    assert.ok('error' in writeProp(design, 'n1', 'onions', ['x'], {}));
    assert.ok('doc' in writeProp(design, 'n1', 'onions', { a: 1 }, {}));
  });

  test('anything that is not a list is no specs, and a long list is cut', () => {
    for (const input of [undefined, null, {}, 'a', 5]) assert.deepEqual(parsePropSpecs(input), []);
    const many = Array.from({ length: 500 }, (_, i) => ({ name: `p${i}`, kind: 'text' }));
    assert.equal(parsePropSpecs(many).length, MAX_SPECS);
  });
});

const doc = (node: Record<string, unknown>): DesignDoc => {
  const result = sanitizeDesign({
    version: 1,
    nodes: [{ id: 'n1', kind: 'component', story: 'a--b', ...node }],
  });
  assert.ok(result.ok, JSON.stringify(result));
  return result.doc;
};
const component = (design: DesignDoc) => findNode(design, 'n1') as ComponentNode;

describe('propRows', () => {
  test('lists the described props, then the others typed by their value, never children', () => {
    const node = component(
      doc({
        props: { variant: 'primary', label: 'Hi', count: 3, on: true, tags: ['a'], children: 'x' },
      }),
    );
    const rows = propRows(
      node,
      [
        { name: 'variant', kind: 'select', options: ['primary', 'secondary'] },
        { name: 'size', kind: 'number' },
      ],
      {},
    );
    assert.deepEqual(
      rows.map((row) => [row.name, row.kind, row.set]),
      [
        ['variant', 'select', true],
        ['size', 'number', false],
        ['label', 'text', true],
        ['count', 'number', true],
        ['on', 'boolean', true],
        ['tags', 'json', true],
      ],
    );
    assert.equal(rows[0]?.value, 'primary');
    assert.equal(rows[1]?.value, undefined);
  });

  test('a prop that follows an arg shows what the arg holds, and says which arg', () => {
    const node = component(doc({ props: { label: 'Fallback' }, bind: { label: 'title' } }));
    const [row] = propRows(node, [{ name: 'label', kind: 'text' }], { title: 'From the arg' });
    assert.deepEqual([row?.value, row?.arg, row?.set], ['From the arg', 'title', true]);
    // The arg is not there: the prop's own value
    assert.equal(propRows(node, [], {})[0]?.value, 'Fallback');
  });

  test('a prop that is only linked (no value of its own) is a row too', () => {
    const node = component(doc({ bind: { label: 'title' } }));
    // `propsOf` gives it a value only when the arg holds one
    assert.deepEqual(propRows(node, [{ name: 'label', kind: 'text' }], {})[0]?.arg, 'title');
    assert.equal(propRows(node, [{ name: 'label', kind: 'text' }], { title: 'T' })[0]?.value, 'T');
  });

  test('names that every object has are rows only when the node has them', () => {
    const node = component(doc({ props: { toString: 'x' } }));
    assert.deepEqual(
      propRows(node, [], {}).map((row) => row.name),
      ['toString'],
    );
    const empty = component(doc({}));
    assert.deepEqual(propRows(empty, [{ name: 'valueOf', kind: 'text' }], {})[0]?.set, false);
  });
});

describe('writeProp', () => {
  test('sets and takes off a prop of a component', () => {
    const design = doc({ props: { label: 'Hi' } });
    const set = writeProp(design, 'n1', 'label', 'Hello', undefined);
    assert.ok('doc' in set);
    assert.equal(propsOf(component(set.doc)).label, 'Hello');
    assert.equal(set.args, undefined);
    const off = writeProp(set.doc, 'n1', 'label', undefined, undefined);
    assert.ok('doc' in off);
    assert.equal(component(off.doc).props, undefined);
  });

  test('a value the document refuses is refused', () => {
    const design = doc({});
    for (const [prop, value] of [
      ['onClick', 'x'],
      ['style', 'x'],
      ['ref', 'x'],
      ['dangerouslySetInnerHTML', { __html: 'x' }],
      ['href', 'javascript:alert(1)'],
    ] as const) {
      assert.ok('error' in writeProp(design, 'n1', prop, value, undefined), prop);
    }
  });

  test('a prop that follows an arg writes the arg and keeps the value', () => {
    const design = doc({ props: { label: 'Hi' }, bind: { label: 'title' } });
    const written = writeProp(design, 'n1', 'label', 'New', { other: 1 });
    assert.ok('doc' in written);
    assert.deepEqual(written.args, { other: 1, title: 'New' });
    assert.equal(component(written.doc).props?.label, 'New');
  });

  test('a prop that follows an arg is not taken off, and only takes plain values', () => {
    const design = doc({ props: { label: 'Hi' }, bind: { label: 'title' } });
    assert.match(
      (writeProp(design, 'n1', 'label', undefined, {}) as { error: string }).error,
      /unlink/,
    );
    for (const value of [{ a: 1 }, ['x'], null, 'javascript:alert(1)', 'data:text/html,x']) {
      assert.ok(
        'error' in writeProp(design, 'n1', 'label', value as never, {}),
        JSON.stringify(value),
      );
    }
  });

  test('with args off a prop that follows an arg cannot be edited, one that does not can', () => {
    const design = doc({ props: { label: 'Hi', other: 'x' }, bind: { label: 'title' } });
    assert.match(
      (writeProp(design, 'n1', 'label', 'New', {}, false) as { error: string }).error,
      /turned off/,
    );
    assert.ok('doc' in writeProp(design, 'n1', 'other', 'y', {}, false));
  });

  test('the number of args is capped, and what is not a component is refused', () => {
    const design = doc({ props: { label: 'Hi' }, bind: { label: 'title' } });
    const full = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`a${i}`, i]));
    assert.ok('error' in writeProp(design, 'n1', 'label', 'x', full));
    assert.ok('error' in writeProp(design, 'n9', 'label', 'x', {}));
    const element = sanitizeDesign({
      version: 1,
      nodes: [{ id: 'n1', kind: 'element', tag: 'div' }],
    });
    assert.ok(element.ok);
    assert.ok('error' in writeProp(element.doc, 'n1', 'label', 'x', {}));
  });

  test('a prop called toString is its own prop, not a link', () => {
    const design = doc({ props: { toString: 'x' }, bind: { other: 'a' } });
    const written = writeProp(design, 'n1', 'toString', 'y', {});
    assert.ok('doc' in written);
    assert.equal(written.args, undefined);
    assert.equal(component(written.doc).props?.toString, 'y');
  });
});
