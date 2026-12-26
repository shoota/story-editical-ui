import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sanitizeOverrides } from '../src/node/story-file.ts';
import {
  applyPatch,
  colorToHex,
  isSafeCssValue,
  isStyleName,
  normalizeOverrides,
  normalizeValue,
  sameOverrides,
  styleEntries,
  toCamelCase,
  toCssRule,
  updateOverrides,
} from '../src/shared/overrides.ts';
import { buildPrompt, describeOverride } from '../src/shared/prompt.ts';
import {
  type ElementInfo,
  type ElementOverride,
  MAX_TEXT_LENGTH,
  STYLE_PROPERTIES,
} from '../src/shared/protocol.ts';

const base: ElementOverride = {
  selector: '> article:nth-of-type(1) > h2:nth-of-type(1)',
  tag: 'h2',
  label: 'h2.card-name',
  source: 'src/Card.tsx:12:5',
};

describe('normalizeValue', () => {
  test('only length treats a bare number as px', () => {
    assert.equal(normalizeValue('marginTop', '40'), '40px');
    assert.equal(normalizeValue('fontSize', ' 18.5 '), '18.5px');
    assert.equal(normalizeValue('marginTop', '0'), '0');
    assert.equal(normalizeValue('marginTop', '2rem'), '2rem');
  });

  test('numbers for opacity, font-weight and line-height get no unit', () => {
    assert.equal(normalizeValue('opacity', '0.5'), '0.5');
    assert.equal(normalizeValue('fontWeight', '700'), '700');
    assert.equal(normalizeValue('lineHeight', '1.5'), '1.5');
    assert.equal(normalizeValue('textAlign', 'center'), 'center');
  });
});

describe('normalizeOverrides', () => {
  test('keeps text-only edits', () => {
    const list = [{ ...base, text: 'New name', textFrom: 'Jane Cooper' }];
    assert.deepEqual(normalizeOverrides(list), list);
  });

  test('removes empty edits and changes to text identical to the original', () => {
    assert.deepEqual(normalizeOverrides([base]), []);
    assert.deepEqual(normalizeOverrides([{ ...base, text: '' }]), []);
    assert.deepEqual(normalizeOverrides([{ ...base, text: ' \n ', textFrom: 'A' }]), []);
    assert.deepEqual(normalizeOverrides([{ ...base, text: 'A', textFrom: 'A' }]), []);
    // Style edits remain even when the text is back to the original
    assert.deepEqual(
      normalizeOverrides([{ ...base, text: 'A', textFrom: 'A', style: { opacity: ' 0.5 ' } }]),
      [{ ...base, style: { opacity: '0.5' } }],
    );
  });

  test('compares equal regardless of key order', () => {
    const a = { ...base, text: 'B', textFrom: 'A', style: { color: 'red', opacity: '0.5' } };
    const b = { style: { opacity: '0.5', color: 'red' }, textFrom: 'A', text: 'B', ...base };
    assert.ok(sameOverrides([a], [b]));
    assert.ok(!sameOverrides([a], [{ ...a, text: 'C' }]));
  });
});

describe('toCssRule', () => {
  const always = () => true;

  test('outputs the newer properties too and handles bare numbers correctly', () => {
    const rule = toCssRule(
      'example--default',
      { ...base, style: { opacity: '0.5', fontWeight: '700', fontSize: '20', color: '#c92a2a' } },
      always,
    );
    assert.ok(rule.includes('color: #c92a2a !important;'));
    assert.ok(rule.includes('font-size: 20px !important;'));
    assert.ok(rule.includes('font-weight: 700 !important;'));
    assert.ok(rule.includes('opacity: 0.5 !important;'));
    assert.ok(rule.startsWith('[data-se-root="example--default"] > article'));
  });

  test('does not output values the browser cannot interpret', () => {
    const rule = toCssRule(
      'x',
      { ...base, style: { color: 'not-a-color', opacity: '0.5' } },
      (_, value) => value !== 'not-a-color',
    );
    assert.ok(!rule.includes('not-a-color'));
    assert.ok(rule.includes('opacity: 0.5'));
  });

  test('outputs no CSS for text-only edits', () => {
    assert.equal(toCssRule('x', { ...base, text: 'B', textFrom: 'A' }, always), '');
  });
});

describe('sanitizeOverrides', () => {
  test('values do not change through normalize → sanitize → normalize', () => {
    const style = {
      marginTop: '8px', // length
      color: '#c92a2a', // color
      opacity: '0.5', // number
      textAlign: 'center', // keyword
    } as const;
    const once = normalizeOverrides([{ ...base, text: 'New\n"name"', textFrom: 'Jane', style }]);
    const twice = normalizeOverrides(sanitizeOverrides(once));
    assert.deepEqual(twice, once);
    assert.deepEqual(sanitizeOverrides(once), once);
    assert.equal(Object.keys(once[0]!.style!).length, 4);
  });

  test('can save every editable property', () => {
    const style = Object.fromEntries(STYLE_PROPERTIES.map((property) => [property, '1']));
    const [result] = sanitizeOverrides([{ ...base, style }]);
    assert.equal(Object.keys(result!.style!).length, STYLE_PROPERTIES.length);
  });

  test('does not save values that fetch external resources or act as CSS delimiters', () => {
    const [result] = sanitizeOverrides([
      {
        ...base,
        style: {
          color: 'red',
          backgroundColor: 'url(https://example.com/a.png)',
          borderColor: 'red; display: none',
          width: '10px\\',
          height: 'x'.repeat(201),
        },
      },
    ]);
    assert.deepEqual(result!.style, { color: 'red' });
  });

  test('rejects text that is too long instead of truncating it (multibyte: accented é and a surrogate-pair emoji)', () => {
    const ok = 'é'.repeat(MAX_TEXT_LENGTH);
    assert.equal(sanitizeOverrides([{ ...base, text: ok, textFrom: 'x' }])[0]!.text, ok);
    assert.throws(() => sanitizeOverrides([{ ...base, text: `${ok}é` }]), /too long/);
    assert.throws(() => sanitizeOverrides([{ ...base, text: 'a', textFrom: `${ok}😀` }]));
    assert.throws(() => sanitizeOverrides([{ ...base, text: 123 as unknown as string }]));
  });

  test('does not save empty or whitespace-only text as an override', () => {
    for (const text of ['', '  ', '\n']) {
      const [result] = sanitizeOverrides([{ ...base, hidden: true, text, textFrom: 'A' }]);
      assert.equal(result!.text, undefined);
      assert.equal(result!.textFrom, undefined);
    }
  });
});

describe('colorToHex', () => {
  test('turns #rgb, #rrggbb and rgb() into #rrggbb', () => {
    assert.equal(colorToHex('#c92'), '#cc9922');
    assert.equal(colorToHex('#C92A2A'), '#c92a2a');
    assert.equal(colorToHex('rgb(201, 42, 42)'), '#c92a2a');
    assert.equal(colorToHex('rgba(0, 0, 0, 0.5)'), '#000000');
    assert.equal(colorToHex('rgb(1 2 3 / 50%)'), '#010203');
  });

  test('colors that cannot be read give undefined', () => {
    assert.equal(colorToHex('red'), undefined);
    assert.equal(colorToHex('var(--x)'), undefined);
    assert.equal(colorToHex('rgb(300, 0, 0)'), undefined);
    assert.equal(colorToHex('#12'), undefined);
  });
});

describe('prompt', () => {
  const selection: ElementInfo = {
    storyId: 'example-card--default',
    selector: base.selector,
    tag: 'h2',
    label: 'h2.card-name "New name"',
    sources: ['src/Card.tsx:12:5'],
    html: '<h2 class="card-name" data-se-loc="src/Card.tsx:12:5">New name</h2>',
    display: 'block',
    text: 'Jane Cooper',
    computed: {} as ElementInfo['computed'],
    classes: [],
  };
  const edited: ElementOverride = {
    ...base,
    text: 'New name',
    textFrom: 'Jane Cooper',
    style: { color: '#c92a2a', opacity: '0.5' },
  };

  test('text states "original → new" explicitly', () => {
    assert.equal(
      describeOverride(edited),
      'color: #c92a2a, opacity: 0.5'.replace(/^/, 'Text: "Jane Cooper" → "New name", '),
    );
  });

  test('text containing newlines or quotes still has clear boundaries', () => {
    assert.equal(
      describeOverride({ ...base, text: 'a"b\nc', textFrom: 'x' }),
      'Text: "x" → "a\\"b\\nc"',
    );
  });

  test('when the selected element is already edited, says the HTML contains the edited text', () => {
    const prompt = buildPrompt({
      storyId: 'example-card--default',
      storyTitle: 'Example/Card / Default',
      importPath: './Card.stories.tsx',
      instruction: 'Make the name stand out',
      selection,
      overrides: [edited],
    });
    assert.ok(prompt.includes('has already been edited in the GUI'));
    assert.ok(prompt.includes('element labels, class names, JSX locations'));
    assert.ok(prompt.includes('original text: "Jane Cooper"'));
    assert.ok(prompt.includes('Text: "Jane Cooper" → "New name"'));
    // The rules mention the attribute name, so check that no attribute is left in the HTML, including the `="`
    assert.ok(!prompt.includes('data-se-loc="'));
  });

  test('the mark of a forced state is not in the HTML the agent is shown', () => {
    const prompt = buildPrompt({
      storyId: 'example-card--default',
      storyTitle: 'Example/Card / Default',
      importPath: './Card.stories.tsx',
      instruction: 'Make the name stand out',
      selection: {
        ...selection,
        html: '<button class="b" data-se-force="hover focus" data-se-loc="src/B.tsx:1:1">Go</button>',
      },
      overrides: [],
    });
    assert.ok(prompt.includes('<button class="b">Go</button>'), prompt);
    assert.ok(!prompt.includes('data-se-force="'));
  });
});

describe('applyPatch / updateOverrides', () => {
  const target = { selector: base.selector, tag: base.tag, label: base.label, source: base.source };

  test('style is added per property and removed with an empty string', () => {
    const one = applyPatch(base, { style: { width: '120px', color: 'red' } });
    assert.deepEqual(one.style, { width: '120px', color: 'red' });
    const two = applyPatch(one, { style: { width: '' } });
    assert.deepEqual(normalizeOverrides([two])[0]!.style, { color: 'red' });
  });

  test('a text value that is not text is ignored (the channel turns a date-like text into a Date)', () => {
    const date = new Date('2026-12-26T10:00:00Z') as unknown as string;
    for (const text of [
      { value: date, from: 'Old' },
      { value: 'New', from: date },
      { value: 5 as unknown as string, from: 'Old' },
    ]) {
      const result = applyPatch(base, { text });
      assert.equal(result.text, base.text);
      assert.equal(result.textFrom, base.textFrom);
    }
  });

  test('text is removed when it equals the original or is whitespace-only', () => {
    const edited = applyPatch(base, { text: { value: 'New', from: 'Old' } });
    assert.deepEqual([edited.text, edited.textFrom], ['New', 'Old']);
    const reverted = applyPatch(edited, { text: { value: 'Old', from: 'Old' } });
    assert.equal(reverted.text, undefined);
    assert.equal(applyPatch(edited, { text: { value: '  ', from: 'Old' } }).text, undefined);
    // Actions other than text leave the text unchanged
    assert.equal(applyPatch(edited, { style: { color: 'red' } }).text, 'New');
  });

  test('hidden is set by true and cleared by false', () => {
    const hidden = applyPatch(base, { hidden: true });
    assert.equal(hidden.hidden, true);
    assert.equal(applyPatch(hidden, { hidden: false }).hidden, undefined);
    assert.equal(applyPatch(hidden, { style: { color: 'red' } }).hidden, true);
  });

  test('an element whose edits end up changing nothing is dropped from the list', () => {
    const added = updateOverrides([], target, { style: { width: '10px' } });
    assert.equal(added.length, 1);
    assert.deepEqual(updateOverrides(added, target, { style: { width: '' } }), []);
    // An action that changes nothing does not create an empty element
    assert.deepEqual(updateOverrides([], target, { style: { width: '' } }), []);
    assert.deepEqual(updateOverrides([], target, { hidden: false }), []);
  });

  test('editing an existing element keeps the order and the other elements', () => {
    const other = { ...base, selector: '> p:nth-of-type(1)', hidden: true };
    const list = updateOverrides([other], target, { style: { color: 'red' } });
    assert.deepEqual(
      list.map((o) => o.selector),
      [other.selector, target.selector],
    );
    const next = updateOverrides(list, other, { style: { width: '8px' } });
    assert.equal(next[0]!.style?.width, '8px');
    assert.equal(next[0]!.hidden, true);
  });
});

describe('free-form CSS (properties not in the table)', () => {
  test('property names are camelCase letters only; custom properties and vendor prefixes are not accepted', () => {
    assert.equal(isStyleName('flexGrow'), true);
    assert.equal(isStyleName('--brand'), false);
    assert.equal(isStyleName('-webkit-line-clamp'), false);
    assert.equal(isStyleName('color: red; }'), false);
    assert.equal(isStyleName('Color'), false);
    assert.equal(toCamelCase('flex-grow'), 'flexGrow');
    assert.equal(toCamelCase(' flexGrow '), 'flexGrow');
  });

  test('values may call only allowed functions; functions that load external resources, delimiters and comments are rejected', () => {
    for (const ok of [
      'red',
      '#c92a2a',
      'calc(100% - 8px)',
      'rgb(0 0 0 / 50%)',
      'var(--brand, #fff)',
      'var(--space-2)',
      'calc(var(--space-2) * 2)',
      'var(--a, var(--b, 8px))',
      'color-mix(in srgb, var(--color-primary) 40%, white)',
      'linear-gradient(90deg, red, blue)',
      '0 2px 4px rgba(0, 0, 0, 0.2), 0 0 0 1px #ccc',
      'translate(4px, 2px) rotate(3deg)',
      'clamp(8px, 2vw, 16px)',
    ]) {
      assert.equal(isSafeCssValue(ok), true, ok);
    }
    for (const bad of [
      'url(https://example.com/a.png)',
      'URL (x)',
      'image-set(\"a.png\" 1x)',
      'expression(alert(1))',
      'red; background: blue',
      'red } body { color: blue',
      '@import "x"',
      'u\\72l(x)',
      'url/**/(x)',
      // A token reference must not smuggle in a loader through its fallback
      'var(--x, url(https://example.com/a.png))',
      'var(--x, URL (https://example.com/a.png))',
      'var(--x,image-set("a.png" 1x))',
      'var(--x); color: red',
      'var(--x) } body { color: red',
      'red /* c */',
      '<script>',
      'x'.repeat(201),
    ]) {
      assert.equal(isSafeCssValue(bad), false, bad);
    }
  });

  test('values with open parentheses or quotes are rejected, because CSS would close them at the end of the rule', () => {
    for (const bad of [
      'calc(1px',
      'rgb(1 2 3',
      'red)',
      'var(--a',
      '"abc',
      "'abc",
      'a) (b',
      'calc((1px)',
    ]) {
      assert.equal(isSafeCssValue(bad), false, bad);
    }
    for (const ok of [
      'calc((1px + 2px) * 2)',
      '"a)b", serif',
      "'(' , sans-serif",
      'var(--a, "x)")',
    ]) {
      assert.equal(isSafeCssValue(ok), true, ok);
    }
  });

  test('orders properties in the table by table order, followed by the others by name', () => {
    const entries = styleEntries({ zIndex: '3', flexGrow: '1', color: 'red', width: '10' });
    assert.deepEqual(entries, [
      ['width', '10px'],
      ['color', 'red'],
      ['flexGrow', '1'],
      ['zIndex', '3'],
    ]);
  });

  test('invalid names and values drop out of style, and by the same criteria do not appear in the CSS either', () => {
    const style = { flexGrow: '1', '--x': '1', 'a-b': '1', background: 'url(a.png)', color: '' };
    assert.deepEqual(styleEntries(style), [['flexGrow', '1']]);
    const rule = toCssRule('s1', { ...base, style }, () => true);
    assert.ok(rule.includes('flex-grow: 1 !important;'));
    assert.ok(!rule.includes('url') && !rule.includes('--x'));
  });

  test('the content is the same after the server check as before it (normalize → sanitize → normalize)', () => {
    const input: ElementOverride[] = [
      { ...base, style: { flexGrow: '1', zIndex: '3', width: '120', background: 'url(a.png)' } },
    ];
    const once = normalizeOverrides(input);
    assert.deepEqual(normalizeOverrides(sanitizeOverrides(once)), once);
    assert.deepEqual(once[0]!.style, { width: '120px', flexGrow: '1', zIndex: '3' });
  });

  test('the server also saves properties not in the table, and drops dangerous names and values', () => {
    const [result] = sanitizeOverrides([
      { ...base, style: { gap: '4px', '--evil': '1', filter: 'url(#x)', 'bad name': 'x' } },
    ]);
    assert.deepEqual(result!.style, { gap: '4px' });
  });
});

describe('edits that arrive from outside', () => {
  test('only the fields of a target are used when an override is created', () => {
    const target = {
      selector: base.selector,
      tag: base.tag,
      label: base.label,
      classes: { add: 5 },
      style: { color: 'red' },
      extra: 1,
    } as never;
    const [created] = updateOverrides([], target, { hidden: true });
    assert.deepEqual(Object.keys(created!).sort(), ['hidden', 'label', 'selector', 'tag']);
  });
  test('stored class changes that are not lists are repaired when an edit is applied', () => {
    const broken = { ...base, classes: { add: 5, remove: 'x' } } as never;
    assert.equal(applyPatch(broken, { hidden: true }).classes, undefined);
    assert.deepEqual(applyPatch(broken, { classes: { add: ['a'] } }).classes, { add: ['a'] });
  });
});

describe('classes in overrides', () => {
  test('an override with only classes is kept, and an empty one is dropped', () => {
    assert.deepEqual(normalizeOverrides([{ ...base, classes: { add: ['b', 'a'] } }]), [
      { ...base, classes: { add: ['a', 'b'] } },
    ]);
    for (const classes of [{}, { add: [] }, { add: ['x y'] }, { add: ['a'], remove: ['a'] }]) {
      assert.deepEqual(normalizeOverrides([{ ...base, classes }]), [], JSON.stringify(classes));
    }
    // Not objects: ignored rather than thrown on, because drafts come from sessionStorage
    for (const classes of ['a', 1, null, ['a']]) {
      assert.deepEqual(normalizeOverrides([{ ...base, classes } as never]), []);
    }
  });

  test('classes keep an element in the list alongside other edits, and are canonical', () => {
    const [kept] = normalizeOverrides([
      { ...base, hidden: true, classes: { remove: ['z', 'a', 'z'], add: ['b'] } },
    ]);
    assert.deepEqual(kept!.classes, { add: ['b'], remove: ['a', 'z'] });
    assert.equal(
      sameOverrides(
        [{ ...base, classes: { add: ['b', 'a'] } }],
        [{ ...base, classes: { add: ['a', 'b', 'a'] } }],
      ),
      true,
    );
    assert.equal(
      sameOverrides(
        [{ ...base, classes: { add: ['a'] } }],
        [{ ...base, classes: { remove: ['a'] } }],
      ),
      false,
    );
    assert.equal(sameOverrides([{ ...base, classes: { add: ['a'] } }], []), false);
  });

  test('updateOverrides adds the element on the first class change and drops it on the last forget', () => {
    const target = { selector: base.selector, tag: base.tag, label: base.label };
    let list = updateOverrides([], target, { classes: { add: ['u-flex'] } });
    assert.deepEqual(list[0]!.classes, { add: ['u-flex'] });
    list = updateOverrides(list, target, { classes: { remove: ['card-name'] } });
    assert.deepEqual(list[0]!.classes, { add: ['u-flex'], remove: ['card-name'] });
    list = updateOverrides(list, target, { style: { color: 'red' } });
    assert.deepEqual(list[0]!.classes, { add: ['u-flex'], remove: ['card-name'] });
    list = updateOverrides(list, target, { classes: { forget: ['u-flex', 'card-name'] } });
    assert.equal(list[0]!.classes, undefined);
    list = updateOverrides(list, target, { style: { color: '' } });
    assert.deepEqual(list, []);
  });

  test('applyPatch keeps classes when the patch does not mention them', () => {
    const next = applyPatch({ ...base, classes: { add: ['a'] } }, { hidden: true });
    assert.deepEqual(next.classes, { add: ['a'] });
    assert.equal(applyPatch({ ...base }, { hidden: true }).classes, undefined);
  });

  test('the prompt for the agent says which classes changed', () => {
    assert.match(
      describeOverride({ ...base, classes: { add: ['u-flex'], remove: ['card-name'] } }),
      /Classes: \+u-flex -card-name/,
    );
    assert.equal(describeOverride({ ...base, classes: { add: ['x y'] } }), '');
  });

  test('a class change is not CSS', () => {
    assert.equal(
      toCssRule('s', { ...base, classes: { add: ['a'] } }, () => true),
      '',
    );
  });
});
