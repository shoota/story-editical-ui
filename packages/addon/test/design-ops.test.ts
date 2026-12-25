import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  type DesignDoc,
  type DesignNode,
  findNode,
  MAX_DESIGN_NODES,
  sameDesign,
  sanitizeDesign,
  walkNodes,
} from '../src/shared/design.ts';
import {
  duplicateNode,
  moveBy,
  moveNode,
  moveRelative,
  renameNode,
  unwrapNode,
  where,
  wrapNode,
} from '../src/shared/design-ops.ts';

const el = (id: string, tag: string, children?: DesignNode[]): DesignNode =>
  ({ id, kind: 'element', tag, ...(children ? { children } : {}) }) as DesignNode;
const cmp = (id: string, children?: DesignNode[]): DesignNode =>
  ({
    id,
    kind: 'component',
    story: 'example-button--primary',
    props: { variant: 'primary' },
    ...(children ? { children } : {}),
  }) as DesignNode;
const tx = (id: string, text: string): DesignNode => ({ id, kind: 'text', text });

const checked = (nodes: DesignNode[]): DesignDoc => {
  const result = sanitizeDesign({ version: 1, nodes });
  assert.ok(result.ok, JSON.stringify(result));
  return result.doc;
};
/** The document as a list of "parent>child" paths, which is what order and nesting come to */
const shape = (doc: DesignDoc) => {
  const out: string[] = [];
  const visit = (list: DesignNode[], path: string) => {
    for (const node of list) {
      out.push(`${path}${node.id}`);
      if (node.kind !== 'text' && node.children) visit(node.children, `${path}${node.id}>`);
    }
  };
  visit(doc.nodes, '');
  return out;
};
const ok = <T extends { doc?: DesignDoc }>(result: T | { error: string }) => {
  assert.ok(!('error' in result), 'error' in result ? result.error : '');
  return result as T;
};
const refused = (result: { error: string } | object, pattern?: RegExp) => {
  assert.ok('error' in result, 'expected a refusal');
  if (pattern) assert.match(result.error, pattern);
};

// page
//   n1 div
//     n2 h2
//       n3 "Title"
//     n4 section
//       n5 Button (component)
//       n6 hr
//   n7 p
//   n8 footer
const page = () =>
  checked([
    el('n1', 'div', [
      el('n2', 'h2', [tx('n3', 'Title')]),
      el('n4', 'section', [cmp('n5'), el('n6', 'hr')]),
    ]),
    el('n7', 'p'),
    el('n8', 'footer'),
  ]);

describe('where', () => {
  test('finds a node among its siblings', () => {
    assert.deepEqual(where(page(), 'n4'), { parent: 'n1', index: 1, count: 2 });
    assert.deepEqual(where(page(), 'n8'), { parent: undefined, index: 2, count: 3 });
    assert.equal(where(page(), 'n99'), undefined);
  });
});

describe('moveNode', () => {
  test('moves into another container, to the end or before a sibling', () => {
    const end = ok(moveNode(page(), 'n7', { parent: 'n4' }));
    assert.deepEqual(shape(end.doc!), [
      'n1',
      'n1>n2',
      'n1>n2>n3',
      'n1>n4',
      'n1>n4>n5',
      'n1>n4>n6',
      'n1>n4>n7',
      'n8',
    ]);
    const before = ok(moveNode(page(), 'n7', { parent: 'n4', before: 'n5' }));
    assert.deepEqual(
      shape(before.doc!).filter((path) => path.startsWith('n1>n4')),
      ['n1>n4', 'n1>n4>n7', 'n1>n4>n5', 'n1>n4>n6'],
    );
  });

  test('moves to the page level, before a node there', () => {
    const result = ok(moveNode(page(), 'n4', { before: 'n7' }));
    assert.deepEqual(
      shape(result.doc!).filter((path) => !path.includes('>')),
      ['n1', 'n4', 'n7', 'n8'],
    );
  });

  test('leaves the parent without a children list when its last child goes', () => {
    const result = ok(moveNode(page(), 'n3', { parent: 'n7' }));
    assert.equal((findNode(result.doc!, 'n2') as { children?: unknown }).children, undefined);
    assert.deepEqual(shape(result.doc!).slice(-3), ['n7', 'n7>n3', 'n8']);
  });

  test('what a component was given as children can be put in another order, and can leave, but nothing goes in', () => {
    const doc = checked([cmp('n5', [el('n9', 'p'), el('n10', 'span')]), el('n7', 'p')]);
    assert.deepEqual(shape(ok(moveBy(doc, 'n10', -1)).doc!), ['n5', 'n5>n10', 'n5>n9', 'n7']);
    assert.deepEqual(shape(ok(moveRelative(doc, 'n9', 'n10', 'after')).doc!), [
      'n5',
      'n5>n10',
      'n5>n9',
      'n7',
    ]);
    assert.deepEqual(shape(ok(moveNode(doc, 'n9', {})).doc!), ['n5', 'n5>n10', 'n7', 'n9']);
    refused(moveRelative(doc, 'n7', 'n9', 'before'), /cannot hold/);
    refused(moveNode(doc, 'n7', { parent: 'n5' }), /cannot hold/);
  });

  test('a move there and back is the identity', () => {
    const start = page();
    const there = ok(moveNode(start, 'n5', { parent: 'n7' }));
    const back = ok(moveNode(there.doc!, 'n5', { parent: 'n4', before: 'n6' }));
    assert.ok(sameDesign(back.doc, start));
  });

  test('refuses what cannot hold the node, or would put it inside itself', () => {
    refused(moveNode(page(), 'n1', { parent: 'n1' }), /itself/);
    refused(moveNode(page(), 'n1', { parent: 'n4' }), /itself/);
    refused(moveNode(page(), 'n1', { parent: 'n5' }), /itself|cannot hold/);
    refused(moveNode(page(), 'n7', { parent: 'n5' }), /cannot hold/); // a component
    refused(moveNode(page(), 'n7', { parent: 'n3' }), /cannot hold/); // text
    refused(moveNode(page(), 'n7', { parent: 'n6' }), /cannot hold/); // a void tag
    refused(moveNode(page(), 'n7', { parent: 'n99' }), /no longer exists/);
    refused(moveNode(page(), 'n99', { parent: 'n4' }), /no longer exists/);
    refused(moveNode(page(), 'n7', { parent: 'n4', before: 'n2' }), /not in that container/);
    refused(moveNode(page(), 'n7', { before: 'n99' }), /not in that container/);
  });

  test('moving before itself changes nothing', () => {
    const start = page();
    assert.equal(ok(moveNode(start, 'n7', { before: 'n7' })).doc, start);
  });

  test('does not change the document it was given', () => {
    const start = page();
    const snapshot = JSON.stringify(start);
    moveNode(start, 'n5', { parent: 'n7' });
    moveNode(start, 'n1', { parent: 'n4' });
    assert.equal(JSON.stringify(start), snapshot);
  });

  test('refuses an id that is not an id', () => {
    for (const id of ['__proto__', 'constructor', '', 'n', 'toString', '../x']) {
      refused(moveNode(page(), id, { parent: 'n4' }));
      refused(moveNode(page(), 'n7', { parent: id }));
    }
  });

  test('refuses a result that would be nested too deeply', () => {
    let deep: DesignNode = el('n40', 'div');
    for (let i = 39; i >= 1; i--) deep = el(`n${i}`, 'div', [deep]);
    const doc = checked([deep, el('n41', 'div', [el('n42', 'span')])]);
    // n41 holds one more level: putting it inside the deepest div makes 42 levels
    refused(moveNode(doc, 'n41', { parent: 'n40' }), /nested too deeply/);
  });
});

describe('moveBy', () => {
  test('goes up and down among the siblings and stops at the ends', () => {
    const down = ok(moveBy(page(), 'n7', 1));
    assert.deepEqual(
      shape(down.doc!).filter((path) => !path.includes('>')),
      ['n1', 'n8', 'n7'],
    );
    const up = ok(moveBy(page(), 'n7', -1));
    assert.deepEqual(
      shape(up.doc!).filter((path) => !path.includes('>')),
      ['n7', 'n1', 'n8'],
    );
    refused(moveBy(page(), 'n1', -1), /at the end/);
    refused(moveBy(page(), 'n8', 1), /at the end/);
    refused(moveBy(page(), 'n99', 1), /no longer exists/);
  });

  test('down then up is the identity', () => {
    const start = page();
    const down = ok(moveBy(start, 'n2', 1));
    assert.ok(sameDesign(ok(moveBy(down.doc!, 'n2', -1)).doc, start));
  });
});

describe('moveRelative', () => {
  test('before, after and inside a target', () => {
    const before = ok(moveRelative(page(), 'n8', 'n1', 'before'));
    assert.deepEqual(
      shape(before.doc!).filter((path) => !path.includes('>')),
      ['n8', 'n1', 'n7'],
    );
    const after = ok(moveRelative(page(), 'n1', 'n8', 'after'));
    assert.deepEqual(
      shape(after.doc!).filter((path) => !path.includes('>')),
      ['n7', 'n8', 'n1'],
    );
    const inside = ok(moveRelative(page(), 'n8', 'n4', 'inside'));
    assert.ok(shape(inside.doc!).includes('n1>n4>n8'));
    const afterLast = ok(moveRelative(page(), 'n2', 'n6', 'after'));
    assert.ok(shape(afterLast.doc!).includes('n1>n4>n2'));
  });

  test('refuses what cannot be a target', () => {
    refused(moveRelative(page(), 'n7', 'n5', 'inside'), /cannot hold/);
    refused(moveRelative(page(), 'n7', 'n99', 'before'), /no longer exists/);
    refused(moveRelative(page(), 'n1', 'n6', 'after'), /itself/);
    refused(moveRelative(page(), 'n1', 'n5', 'inside'), /itself|cannot hold/);
    const start = page();
    assert.equal(ok(moveRelative(start, 'n7', 'n7', 'inside')).doc, start);
  });

  test('beside a node that is inside the moved one is refused', () => {
    // n3 is inside n1, so "before n3" puts n1 inside itself
    refused(moveRelative(page(), 'n1', 'n3', 'before'), /itself/);
  });
});

describe('wrapNode and unwrapNode', () => {
  test('wrap puts a container around a node where it was, and unwrap undoes it', () => {
    for (const id of ['n1', 'n2', 'n3', 'n5', 'n6', 'n7', 'n8']) {
      const start = page();
      const wrapped = ok(wrapNode(start, id));
      const spot = where(wrapped.doc!, wrapped.id)!;
      assert.deepEqual(where(start, id)!.parent, spot.parent, id);
      assert.equal(where(start, id)!.index, spot.index, id);
      assert.deepEqual(where(wrapped.doc!, id), { parent: wrapped.id, index: 0, count: 1 });
      const back = ok(unwrapNode(wrapped.doc!, wrapped.id));
      assert.ok(sameDesign(back.doc, start), id);
    }
  });

  test('the wrapper gets a fresh id and the tag it was asked for', () => {
    const wrapped = ok(wrapNode(page(), 'n7', 'section'));
    assert.equal(wrapped.id, 'n9');
    assert.equal((findNode(wrapped.doc!, 'n9') as { tag: string }).tag, 'section');
    refused(wrapNode(page(), 'n7', 'script'), /cannot be a container/);
    refused(wrapNode(page(), 'n7', 'hr'), /cannot be a container/);
    refused(wrapNode(page(), 'n99'), /no longer exists/);
  });

  test('unwrap leaves the children where the container was, in order', () => {
    const result = ok(unwrapNode(page(), 'n4'));
    assert.deepEqual(
      shape(result.doc!).filter((path) => path.startsWith('n1')),
      ['n1', 'n1>n2', 'n1>n2>n3', 'n1>n5', 'n1>n6'],
    );
  });

  test('unwrap refuses what is not a container with something in it', () => {
    refused(unwrapNode(page(), 'n5'), /Only a container/);
    refused(unwrapNode(page(), 'n3'), /Only a container/);
    refused(unwrapNode(page(), 'n7'), /nothing in it/);
    refused(unwrapNode(page(), 'n99'), /no longer exists/);
  });

  test('wrapping again and again stops at the depth limit', () => {
    let doc = checked([el('n1', 'div')]);
    let target = 'n1';
    let wrappedTimes = 0;
    for (let i = 0; i < 60; i++) {
      const result = wrapNode(doc, target);
      if ('error' in result) {
        assert.match(result.error, /nested too deeply/);
        break;
      }
      doc = result.doc;
      target = result.id;
      wrappedTimes++;
    }
    assert.equal(wrappedTimes, 39);
  });
});

describe('duplicateNode', () => {
  test('copies the node and what is under it right after it, with fresh ids', () => {
    const result = ok(duplicateNode(page(), 'n4'));
    assert.equal(result.id, 'n9');
    assert.deepEqual(
      [...result.ids],
      [
        ['n4', 'n9'],
        ['n5', 'n10'],
        ['n6', 'n11'],
      ],
    );
    assert.deepEqual(
      shape(result.doc!).filter((path) => path.startsWith('n1>')),
      ['n1>n2', 'n1>n2>n3', 'n1>n4', 'n1>n4>n5', 'n1>n4>n6', 'n1>n9', 'n1>n9>n10', 'n1>n9>n11'],
    );
    const ids: string[] = [];
    walkNodes(result.doc!.nodes, (node) => ids.push(node.id));
    assert.equal(new Set(ids).size, ids.length);
  });

  test('the copy has the content of the original and shares nothing with it', () => {
    const start = page();
    const result = ok(duplicateNode(start, 'n5'));
    const copy = findNode(result.doc!, result.id) as { props: Record<string, unknown> };
    assert.deepEqual(copy.props, { variant: 'primary' });
    const original = findNode(result.doc!, 'n5') as { props: Record<string, unknown> };
    assert.notEqual(copy.props, original.props);
    assert.ok(sameDesign(start, page()));
  });

  test('duplicating a text node or a page-level node works', () => {
    assert.ok(shape(ok(duplicateNode(page(), 'n3')).doc!).includes('n1>n2>n9'));
    assert.deepEqual(
      shape(ok(duplicateNode(page(), 'n8')).doc!).filter((path) => !path.includes('>')),
      ['n1', 'n7', 'n8', 'n9'],
    );
  });

  test('stops at the node limit', () => {
    const many = Array.from({ length: MAX_DESIGN_NODES }, (_, i) => el(`n${i + 1}`, 'p'));
    const doc = checked(many);
    refused(duplicateNode(doc, 'n1'), /Too many nodes/);
    refused(duplicateNode(page(), 'n99'), /no longer exists/);
  });
});

describe('renameNode', () => {
  test('sets, changes and clears the name', () => {
    const named = ok(renameNode(page(), 'n4', '  Hero  '));
    assert.equal(findNode(named.doc!, 'n4')?.name, 'Hero');
    const again = ok(renameNode(named.doc!, 'n4', 'Banner'));
    assert.equal(findNode(again.doc!, 'n4')?.name, 'Banner');
    const cleared = ok(renameNode(again.doc!, 'n4', '   '));
    assert.equal('name' in findNode(cleared.doc!, 'n4')!, false);
    assert.ok(sameDesign(cleared.doc, page()));
  });

  test('refuses a name that is too long and cleans control characters', () => {
    refused(renameNode(page(), 'n4', 'x'.repeat(81)), /too long/);
    refused(renameNode(page(), 'n99', 'x'), /no longer exists/);
    assert.equal(findNode(ok(renameNode(page(), 'n4', 'a\nb\u0000c')).doc!, 'n4')?.name, 'a b c');
  });
});

describe('any sequence of operations keeps the document valid', () => {
  test('a long random run', () => {
    // A small linear congruential generator, so a failure can be replayed from the seed
    let seed = 20_261_226;
    const random = (n: number) => {
      seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
      return seed % n;
    };
    let doc = page();
    let done = 0;
    for (let step = 0; step < 600; step++) {
      const ids: string[] = [];
      walkNodes(doc.nodes, (node) => ids.push(node.id));
      const pick = () => ids[random(ids.length)]!;
      const op = random(7);
      const result =
        op === 0
          ? moveNode(doc, pick(), {
              parent: random(3) === 0 ? undefined : pick(),
              before: random(2) ? pick() : undefined,
            })
          : op === 1
            ? moveBy(doc, pick(), random(2) ? 1 : -1)
            : op === 2
              ? moveRelative(
                  doc,
                  pick(),
                  pick(),
                  (['before', 'after', 'inside'] as const)[random(3)]!,
                )
              : op === 3
                ? wrapNode(doc, pick())
                : op === 4
                  ? unwrapNode(doc, pick())
                  : op === 5
                    ? duplicateNode(doc, pick())
                    : renameNode(doc, pick(), `name ${step}`);
      if ('error' in result) continue;
      const check = sanitizeDesign(result.doc);
      assert.ok(check.ok, `step ${step} op ${op}: ${check.ok ? '' : check.error}`);
      assert.ok(sameDesign(check.doc, result.doc), `step ${step} op ${op} is not canonical`);
      doc = result.doc;
      done++;
    }
    // Most steps are refused (a random target is mostly not a container), but many are not
    assert.ok(done > 100, `only ${done} operations went through`);
    assert.ok(shape(doc).length > 0);
  });
});
