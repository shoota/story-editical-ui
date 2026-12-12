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
  test('length だけ、単位のない数値を px とみなす', () => {
    assert.equal(normalizeValue('marginTop', '40'), '40px');
    assert.equal(normalizeValue('fontSize', ' 18.5 '), '18.5px');
    assert.equal(normalizeValue('marginTop', '0'), '0');
    assert.equal(normalizeValue('marginTop', '2rem'), '2rem');
  });

  test('opacity・font-weight・line-height の数値は単位を付けない', () => {
    assert.equal(normalizeValue('opacity', '0.5'), '0.5');
    assert.equal(normalizeValue('fontWeight', '700'), '700');
    assert.equal(normalizeValue('lineHeight', '1.5'), '1.5');
    assert.equal(normalizeValue('textAlign', 'center'), 'center');
  });
});

describe('normalizeOverrides', () => {
  test('文言だけの編集も残す', () => {
    const list = [{ ...base, text: '新しい名前', textFrom: '山田 花子' }];
    assert.deepEqual(normalizeOverrides(list), list);
  });

  test('空の編集と、元の文言と同じ文言への変更は取り除く', () => {
    assert.deepEqual(normalizeOverrides([base]), []);
    assert.deepEqual(normalizeOverrides([{ ...base, text: '' }]), []);
    assert.deepEqual(normalizeOverrides([{ ...base, text: ' \n ', textFrom: 'A' }]), []);
    assert.deepEqual(normalizeOverrides([{ ...base, text: 'A', textFrom: 'A' }]), []);
    // 文言が元に戻っても、スタイルの編集は残る
    assert.deepEqual(
      normalizeOverrides([{ ...base, text: 'A', textFrom: 'A', style: { opacity: ' 0.5 ' } }]),
      [{ ...base, style: { opacity: '0.5' } }],
    );
  });

  test('キーの順序に依存せず比較できる', () => {
    const a = { ...base, text: 'B', textFrom: 'A', style: { color: 'red', opacity: '0.5' } };
    const b = { style: { opacity: '0.5', color: 'red' }, textFrom: 'A', text: 'B', ...base };
    assert.ok(sameOverrides([a], [b]));
    assert.ok(!sameOverrides([a], [{ ...a, text: 'C' }]));
  });
});

describe('toCssRule', () => {
  const always = () => true;

  test('新しいプロパティも出力し、単位のない数値の扱いが正しい', () => {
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

  test('ブラウザが解釈できない値は出力しない', () => {
    const rule = toCssRule(
      'x',
      { ...base, style: { color: 'not-a-color', opacity: '0.5' } },
      (_, value) => value !== 'not-a-color',
    );
    assert.ok(!rule.includes('not-a-color'));
    assert.ok(rule.includes('opacity: 0.5'));
  });

  test('文言だけの編集では CSS を出さない', () => {
    assert.equal(toCssRule('x', { ...base, text: 'B', textFrom: 'A' }, always), '');
  });
});

describe('sanitizeOverrides', () => {
  test('normalize → sanitize → normalize で値が変わらない', () => {
    const style = {
      marginTop: '8px', // length
      color: '#c92a2a', // color
      opacity: '0.5', // number
      textAlign: 'center', // keyword
    } as const;
    const once = normalizeOverrides([{ ...base, text: '新\n"名前"', textFrom: '山田', style }]);
    const twice = normalizeOverrides(sanitizeOverrides(once));
    assert.deepEqual(twice, once);
    assert.deepEqual(sanitizeOverrides(once), once);
    assert.equal(Object.keys(once[0]!.style!).length, 4);
  });

  test('編集できるプロパティは全部保存できる', () => {
    const style = Object.fromEntries(STYLE_PROPERTIES.map((property) => [property, '1']));
    const [result] = sanitizeOverrides([{ ...base, style }]);
    assert.equal(Object.keys(result!.style!).length, STYLE_PROPERTIES.length);
  });

  test('外部の取得や CSS の区切りになる値は保存しない', () => {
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

  test('長すぎる文言は切り詰めずに拒否する', () => {
    const ok = 'あ'.repeat(MAX_TEXT_LENGTH);
    assert.equal(sanitizeOverrides([{ ...base, text: ok, textFrom: 'x' }])[0]!.text, ok);
    assert.throws(() => sanitizeOverrides([{ ...base, text: `${ok}あ` }]), /長すぎます/);
    assert.throws(() => sanitizeOverrides([{ ...base, text: 'a', textFrom: `${ok}あ` }]));
    assert.throws(() => sanitizeOverrides([{ ...base, text: 123 as unknown as string }]));
  });

  test('空の文言・空白だけの文言は上書きとして保存しない', () => {
    for (const text of ['', '  ', '\n']) {
      const [result] = sanitizeOverrides([{ ...base, hidden: true, text, textFrom: 'A' }]);
      assert.equal(result!.text, undefined);
      assert.equal(result!.textFrom, undefined);
    }
  });
});

describe('colorToHex', () => {
  test('#rgb・#rrggbb・rgb() を #rrggbb にする', () => {
    assert.equal(colorToHex('#c92'), '#cc9922');
    assert.equal(colorToHex('#C92A2A'), '#c92a2a');
    assert.equal(colorToHex('rgb(201, 42, 42)'), '#c92a2a');
    assert.equal(colorToHex('rgba(0, 0, 0, 0.5)'), '#000000');
    assert.equal(colorToHex('rgb(1 2 3 / 50%)'), '#010203');
  });

  test('読み取れない色は undefined', () => {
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
    label: 'h2.card-name "新しい名前"',
    sources: ['src/Card.tsx:12:5'],
    html: '<h2 class="card-name" data-se-loc="src/Card.tsx:12:5">新しい名前</h2>',
    display: 'block',
    text: '山田 花子',
    computed: {} as ElementInfo['computed'],
  };
  const edited: ElementOverride = {
    ...base,
    text: '新しい名前',
    textFrom: '山田 花子',
    style: { color: '#c92a2a', opacity: '0.5' },
  };

  test('文言は「元 → 新」を明示する', () => {
    assert.equal(
      describeOverride(edited),
      'color: #c92a2a, opacity: 0.5'.replace(/^/, '文言: "山田 花子" → "新しい名前", '),
    );
  });

  test('改行や引用符を含む文言も区切りが分かる', () => {
    assert.equal(
      describeOverride({ ...base, text: 'a"b\nc', textFrom: 'x' }),
      '文言: "x" → "a\\"b\\nc"',
    );
  });

  test('選択中の要素が編集済みなら、HTML に編集後の文言が入っていると伝える', () => {
    const prompt = buildPrompt({
      storyId: 'example-card--default',
      storyTitle: 'Example/Card / Default',
      importPath: './Card.stories.tsx',
      instruction: '名前を目立たせて',
      selection,
      overrides: [edited],
    });
    assert.ok(prompt.includes('文言は GUI で編集済み'));
    assert.ok(prompt.includes('元の文言: "山田 花子"'));
    assert.ok(prompt.includes('文言: "山田 花子" → "新しい名前"'));
    // ルールの説明には属性名が出るので、HTML に属性が残っていないことを `="` まで含めて確認する
    assert.ok(!prompt.includes('data-se-loc="'));
  });
});

describe('applyPatch / updateOverrides', () => {
  const target = { selector: base.selector, tag: base.tag, label: base.label, source: base.source };

  test('style は項目ごとに足され、空文字で取り除かれる', () => {
    const one = applyPatch(base, { style: { width: '120px', color: 'red' } });
    assert.deepEqual(one.style, { width: '120px', color: 'red' });
    const two = applyPatch(one, { style: { width: '' } });
    assert.deepEqual(normalizeOverrides([two])[0]!.style, { color: 'red' });
  });

  test('文言は元の文言と同じか空白だけなら取り除く', () => {
    const edited = applyPatch(base, { text: { value: '新', from: '旧' } });
    assert.deepEqual([edited.text, edited.textFrom], ['新', '旧']);
    const reverted = applyPatch(edited, { text: { value: '旧', from: '旧' } });
    assert.equal(reverted.text, undefined);
    assert.equal(applyPatch(edited, { text: { value: '  ', from: '旧' } }).text, undefined);
    // 文言以外の操作では、文言は変わらない
    assert.equal(applyPatch(edited, { style: { color: 'red' } }).text, '新');
  });

  test('hidden は true で付き、false で外れる', () => {
    const hidden = applyPatch(base, { hidden: true });
    assert.equal(hidden.hidden, true);
    assert.equal(applyPatch(hidden, { hidden: false }).hidden, undefined);
    assert.equal(applyPatch(hidden, { style: { color: 'red' } }).hidden, true);
  });

  test('何も変わらない編集になった要素は一覧から外れる', () => {
    const added = updateOverrides([], target, { style: { width: '10px' } });
    assert.equal(added.length, 1);
    assert.deepEqual(updateOverrides(added, target, { style: { width: '' } }), []);
    // 変更のない操作で、空の要素を作らない
    assert.deepEqual(updateOverrides([], target, { style: { width: '' } }), []);
    assert.deepEqual(updateOverrides([], target, { hidden: false }), []);
  });

  test('既存の要素の編集は、順序と他の要素を保つ', () => {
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

describe('自由な CSS（表にないプロパティ）', () => {
  test('プロパティ名は camelCase の英字だけ。カスタムプロパティやベンダー接頭辞は受け付けない', () => {
    assert.equal(isStyleName('flexGrow'), true);
    assert.equal(isStyleName('--brand'), false);
    assert.equal(isStyleName('-webkit-line-clamp'), false);
    assert.equal(isStyleName('color: red; }'), false);
    assert.equal(isStyleName('Color'), false);
    assert.equal(toCamelCase('flex-grow'), 'flexGrow');
    assert.equal(toCamelCase(' flexGrow '), 'flexGrow');
  });

  test('値は許可した関数だけ呼べる。外部を読み込む関数・区切り・コメントは拒否する', () => {
    for (const ok of [
      'red',
      '#c92a2a',
      'calc(100% - 8px)',
      'rgb(0 0 0 / 50%)',
      'var(--brand, #fff)',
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
      'red /* c */',
      '<script>',
      'x'.repeat(201),
    ]) {
      assert.equal(isSafeCssValue(bad), false, bad);
    }
  });

  test('表にあるプロパティを表の順に、続けて表にないものを名前順に並べる', () => {
    const entries = styleEntries({ zIndex: '3', flexGrow: '1', color: 'red', width: '10' });
    assert.deepEqual(entries, [
      ['width', '10px'],
      ['color', 'red'],
      ['flexGrow', '1'],
      ['zIndex', '3'],
    ]);
  });

  test('不正な名前・値は style から落ち、同じ基準で CSS にも出ない', () => {
    const style = { flexGrow: '1', '--x': '1', 'a-b': '1', background: 'url(a.png)', color: '' };
    assert.deepEqual(styleEntries(style), [['flexGrow', '1']]);
    const rule = toCssRule('s1', { ...base, style }, () => true);
    assert.ok(rule.includes('flex-grow: 1 !important;'));
    assert.ok(!rule.includes('url') && !rule.includes('--x'));
  });

  test('サーバーの検査後も、検査前と同じ内容になる（normalize → sanitize → normalize）', () => {
    const input: ElementOverride[] = [
      { ...base, style: { flexGrow: '1', zIndex: '3', width: '120', background: 'url(a.png)' } },
    ];
    const once = normalizeOverrides(input);
    assert.deepEqual(normalizeOverrides(sanitizeOverrides(once)), once);
    assert.deepEqual(once[0]!.style, { width: '120px', flexGrow: '1', zIndex: '3' });
  });

  test('サーバーは表にないプロパティも保存し、危険な名前や値は落とす', () => {
    const [result] = sanitizeOverrides([
      { ...base, style: { gap: '4px', '--evil': '1', filter: 'url(#x)', 'bad name': 'x' } },
    ]);
    assert.deepEqual(result!.style, { gap: '4px' });
  });
});
