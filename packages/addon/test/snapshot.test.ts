import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { declarations, RESETS_INHERITED } from '../src/preview/snapshot.ts';
import { defaultFeatures, resolveFeatures } from '../src/shared/features.ts';
import {
  cleanCssValue,
  emptyCounts,
  keepAttribute,
  KEPT_AS_BOX_TAGS,
  MAX_CANVAS_PIXELS,
  MAX_PNG_ELEMENTS,
  MAX_SNAPSHOT_ELEMENTS,
  MAX_SNAPSHOT_HTML,
  MAX_SNAPSHOT_NOTE_CHARS,
  MAX_SNAPSHOT_NOTES,
  MAX_SNAPSHOT_PIXELS,
  MAX_SNAPSHOT_SIDE,
  NOT_COPIED_TAGS,
  parseSnapshot,
  PNG_NOTE,
  type PngSize,
  pngSize,
  pseudoContent,
  safeUrl,
  SNAPSHOT_AS_STYLED,
  SNAPSHOT_CURRENT_COLOR,
  SNAPSHOT_OWN_COLOR,
  SNAPSHOT_PROPERTIES,
  snapshotNotes,
  SVG_ANIMATION_TAGS,
  svgImageSource,
} from '../src/shared/snapshot.ts';

const PAGE = 'http://localhost:6006/iframe.html?id=a--b&viewMode=story';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('the properties that are copied', () => {
  const names = SNAPSHOT_PROPERTIES.map((p) => p.name);

  test('each is named once, in lower case with dashes', () => {
    assert.equal(new Set(names).size, names.length);
    for (const name of names) assert.match(name, /^-?[a-z]+(?:-[a-z]+)*$/);
  });

  test('what is read as the style has it, and what is the color, are among them', () => {
    for (const name of SNAPSHOT_AS_STYLED) assert.ok(names.includes(name), name);
    for (const name of SNAPSHOT_CURRENT_COLOR) assert.ok(names.includes(name), name);
  });

  test('what a child takes from its parent is the text and the color, not the box', () => {
    const inherited = new Set(SNAPSHOT_PROPERTIES.filter((p) => p.inherited).map((p) => p.name));
    for (const name of [
      'color',
      'font-family',
      'font-size',
      'line-height',
      'text-align',
      'visibility',
      'white-space',
      'fill',
    ]) {
      assert.ok(inherited.has(name), name);
    }
    // Wrong the other way costs a style that was not needed; wrong this way loses one that was
    for (const name of [
      'width',
      'height',
      'display',
      'margin-top',
      'padding-top',
      'background-color',
      'border-top-color',
      'opacity',
      'transform',
      'text-decoration-line',
      'vertical-align',
      'overflow-x',
    ]) {
      assert.ok(!inherited.has(name), name);
    }
  });

  test('no shorthand is written next to the longhands it sets', () => {
    for (const shorthand of [
      'margin',
      'padding',
      'border',
      'border-color',
      'border-width',
      'border-radius',
      'background',
      'font',
      'flex',
      'grid',
      'gap',
      'inset',
      'outline',
      'overflow',
      'list-style',
      'text-decoration',
      'columns',
      'mask',
      'place-items',
    ]) {
      assert.ok(!SNAPSHOT_PROPERTIES.some((p) => p.name === shorthand), shorthand);
    }
  });

  test('the sizes are read as the style has them, not as the layout used them', () => {
    for (const name of [
      'width',
      'height',
      'margin-left',
      'grid-template-columns',
      'transform-origin',
      'line-height',
      'top',
    ]) {
      assert.ok(SNAPSHOT_AS_STYLED.has(name), name);
    }
  });

  test('the elements that are not copied include the ones that run, load and style', () => {
    for (const tag of [
      'script',
      'style',
      'link',
      'meta',
      'base',
      'noscript',
      'template',
      'head',
      'title',
      'source',
      'track',
      'param',
    ]) {
      assert.ok(NOT_COPIED_TAGS.has(tag), tag);
    }
    for (const tag of [
      'iframe',
      'frame',
      'object',
      'embed',
      'video',
      'audio',
      'portal',
      'fencedframe',
    ]) {
      assert.ok(KEPT_AS_BOX_TAGS.has(tag), tag);
      assert.ok(!NOT_COPIED_TAGS.has(tag), tag);
    }
  });

  test('so are the ones that are written out as raw text, which text with markup in it would end', () => {
    for (const tag of ['xmp', 'noembed', 'noframes', 'plaintext']) {
      assert.ok(NOT_COPIED_TAGS.has(tag), tag);
    }
  });

  test('so are the ones of an SVG that animate another element (its address among the rest)', () => {
    for (const tag of ['animate', 'set', 'animatetransform', 'animatemotion', 'discard']) {
      assert.ok(SVG_ANIMATION_TAGS.has(tag), tag);
    }
  });

  test('the names are lower case, because an element is looked up by its lower-cased name', () => {
    for (const set of [NOT_COPIED_TAGS, KEPT_AS_BOX_TAGS, SVG_ANIMATION_TAGS]) {
      for (const tag of set) assert.equal(tag, tag.toLowerCase());
    }
  });

  test('the color that an element has unless the page says another is a property that is inherited', () => {
    for (const name of SNAPSHOT_OWN_COLOR) {
      assert.equal(SNAPSHOT_PROPERTIES.find((p) => p.name === name)?.inherited, true, name);
    }
  });

  test('what the browser lays out as a box is among them, for what the page cannot be without', () => {
    const names = new Set(SNAPSHOT_PROPERTIES.map((p) => p.name));
    for (const name of [
      'grid-template-areas',
      '-webkit-line-clamp',
      '-webkit-box-orient',
      '-webkit-text-fill-color',
      'stop-color',
      'text-anchor',
      'fill-rule',
      'marker-start',
      'line-break',
      'background-attachment',
      'border-image-source',
    ]) {
      assert.ok(names.has(name), name);
    }
  });

  test('the limits are of a size that a page can be read in', () => {
    assert.ok(MAX_PNG_ELEMENTS > MAX_SNAPSHOT_ELEMENTS);
    assert.ok(MAX_CANVAS_PIXELS >= 1_000_000 && MAX_CANVAS_PIXELS <= 16_000_000);
  });
});

describe('which address a snapshot keeps', () => {
  test('http and https, as an address', () => {
    assert.equal(
      safeUrl('https://example.com/a?b=1#c', 'link', PAGE),
      'https://example.com/a?b=1#c',
    );
    assert.equal(
      safeUrl('http://127.0.0.1:6099/pic.png', 'image', PAGE),
      'http://127.0.0.1:6099/pic.png',
    );
  });

  test('a relative address is made whole from the page it was taken on', () => {
    assert.equal(safeUrl('/img/a.png', 'image', PAGE), 'http://localhost:6006/img/a.png');
    assert.equal(safeUrl('a.png', 'image', PAGE), 'http://localhost:6006/a.png');
  });

  test('a place in the page itself is kept as that place', () => {
    assert.equal(safeUrl('#grad', 'image', PAGE), '#grad');
    assert.equal(safeUrl(`${PAGE}#grad`, 'image', PAGE), '#grad');
    assert.equal(
      safeUrl('http://localhost:6006/iframe.html?id=a--b&viewMode=story#x', 'link', PAGE),
      '#x',
    );
    // Another page, or the same page with another query, is another address
    assert.equal(
      safeUrl('http://localhost:6006/iframe.html?id=other#x', 'link', PAGE),
      'http://localhost:6006/iframe.html?id=other#x',
    );
  });

  test('a place in the page is a place in it whatever hash the page has', () => {
    const base = 'http://localhost:6006/iframe.html?id=a--b#already';
    assert.equal(safeUrl('#top', 'link', base), '#top');
    assert.equal(safeUrl('http://localhost:6006/iframe.html?id=a--b#top', 'link', base), '#top');
    // Another page with the same hash is another page
    assert.equal(
      safeUrl('http://localhost:6006/other.html#top', 'link', base),
      'http://localhost:6006/other.html#top',
    );
  });

  test('an image is a data URL of an image from its start, not one that is named in it', () => {
    assert.equal(safeUrl('data:text/html,<b>x</b>#data:image/png;x', 'image', PAGE), undefined);
    assert.equal(safeUrl('data:text/html;data:image/png;base64,AAAA', 'image', PAGE), undefined);
    assert.equal(
      safeUrl('data:image/png;base64,AAAA', 'image', PAGE),
      'data:image/png;base64,AAAA',
    );
    assert.equal(safeUrl('data:image/png', 'image', PAGE), undefined);
  });

  test('a hash and nothing else is a place in the page, not the page itself', () => {
    assert.equal(safeUrl('#', 'link', PAGE), '#');
    assert.equal(safeUrl(' # ', 'link', PAGE), '#');
    assert.equal(safeUrl('#top', 'link', PAGE), '#top');
  });

  test('a link may be mailto or tel, an image may not', () => {
    assert.equal(safeUrl('mailto:a@example.com', 'link', PAGE), 'mailto:a@example.com');
    assert.equal(safeUrl('tel:+81312345678', 'link', PAGE), 'tel:+81312345678');
    assert.equal(safeUrl('mailto:a@example.com', 'image', PAGE), undefined);
  });

  test('an image may be a data URL of an image, a link may not be a data URL', () => {
    assert.equal(safeUrl(PNG, 'image', PAGE), PNG);
    assert.equal(
      safeUrl('data:image/svg+xml;utf8,<svg/>', 'image', PAGE),
      'data:image/svg+xml;utf8,<svg/>',
    );
    assert.equal(safeUrl(PNG, 'link', PAGE), undefined);
    assert.equal(safeUrl('data:text/html,<b>x</b>', 'image', PAGE), undefined);
    assert.equal(safeUrl('data:text/html;base64,PGI+eDwvYj4=', 'link', PAGE), undefined);
    assert.equal(safeUrl('data:image/png', 'image', PAGE), undefined);
    assert.equal(safeUrl('data:imagepng;base64,AAAA', 'image', PAGE), undefined);
  });

  test('nothing that runs, reads a file, or is a name is kept', () => {
    for (const raw of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'java\nscript:alert(1)',
      'vbscript:x',
      'blob:http://localhost:6006/1',
      'file:///etc/hosts',
      'about:blank',
      'ftp://example.com/a',
      'chrome://settings',
      '',
      '   ',
    ]) {
      for (const kind of ['link', 'image'] as const) {
        assert.equal(safeUrl(raw, kind, PAGE), undefined, JSON.stringify(raw) + kind);
      }
    }
  });

  test('a base that is not an address keeps nothing relative', () => {
    assert.equal(safeUrl('a.png', 'image', 'not a url'), undefined);
    assert.equal(safeUrl('https://example.com/a.png', 'image', 'not a url'), undefined);
  });

  test('an address that is much too long is not kept', () => {
    assert.equal(safeUrl(`https://example.com/${'a'.repeat(2_000_001)}`, 'link', PAGE), undefined);
  });
});

describe('what a value may carry', () => {
  test('a value with no address is as it was', () => {
    assert.deepEqual(cleanCssValue('rgb(0, 0, 0)', PAGE), { value: 'rgb(0, 0, 0)', external: 0 });
    assert.deepEqual(cleanCssValue('calc(10px + 50%)', PAGE), {
      value: 'calc(10px + 50%)',
      external: 0,
    });
    assert.deepEqual(cleanCssValue('linear-gradient(red, blue)', PAGE), {
      value: 'linear-gradient(red, blue)',
      external: 0,
    });
  });

  test('an address that is kept is written in double quotes, and an http one is counted', () => {
    assert.deepEqual(cleanCssValue('url(http://127.0.0.1:6099/bg.png)', PAGE), {
      value: 'url("http://127.0.0.1:6099/bg.png")',
      external: 1,
    });
    assert.deepEqual(cleanCssValue('url(\'/a.png\'), url("/b.png")', PAGE), {
      value: 'url("http://localhost:6006/a.png"), url("http://localhost:6006/b.png")',
      external: 2,
    });
    assert.deepEqual(cleanCssValue(`url("${PNG}")`, PAGE), { value: `url("${PNG}")`, external: 0 });
  });

  test('a place in the page is written as a place', () => {
    assert.deepEqual(cleanCssValue(`url("${PAGE}#grad")`, PAGE), {
      value: 'url("#grad")',
      external: 0,
    });
    assert.deepEqual(cleanCssValue('url(#clip)', PAGE), { value: 'url("#clip")', external: 0 });
  });

  test('one address that is not kept drops the whole value', () => {
    assert.deepEqual(cleanCssValue('url(javascript:alert(1))', PAGE), {
      dropped: 'address',
      external: 0,
    });
    assert.deepEqual(cleanCssValue('url("javascript:alert(1)")', PAGE), {
      dropped: 'address',
      external: 0,
    });
    assert.deepEqual(cleanCssValue("url(  'JAVASCRIPT:alert(1)' )", PAGE), {
      dropped: 'address',
      external: 0,
    });
    assert.deepEqual(cleanCssValue('url(blob:http://localhost:6006/1)', PAGE), {
      dropped: 'address',
      external: 0,
    });
    assert.deepEqual(cleanCssValue('url(http://a.example/a.png), url(file:///etc/hosts)', PAGE), {
      dropped: 'address',
      external: 0,
    });
  });

  test('an address written with escapes is read as the browser reads it', () => {
    assert.deepEqual(cleanCssValue('url("java\\73 cript:alert(1)")', PAGE), {
      dropped: 'address',
      external: 0,
    });
    assert.deepEqual(cleanCssValue('url("\\68 ttp://a.example/x.png")', PAGE), {
      value: 'url("http://a.example/x.png")',
      external: 1,
    });
  });

  test('what would break out of the quotes is written out of the way', () => {
    const kept = cleanCssValue('url("http://a.example/a%22b(c)d e")', PAGE);
    assert.ok(kept.value !== undefined);
    assert.match(kept.value, /^url\("[^"\\<>() ]*"\)$/);
  });

  test('a function that loads another way is not written', () => {
    for (const value of [
      'image-set("a.png" 1x)',
      '-webkit-image-set(url(a.png) 1x)',
      'src("a.png")',
      'element(#id)',
      'paint(worklet)',
      'cross-fade(url(a.png), url(b.png), 50%)',
      'image("a.png")',
    ]) {
      assert.equal(cleanCssValue(value, PAGE).dropped, 'function', value);
    }
    // A name that only looks like one
    assert.equal(cleanCssValue('translateX(3px)', PAGE).value, 'translateX(3px)');
    assert.equal(
      cleanCssValue('radial-gradient(red, blue)', PAGE).value,
      'radial-gradient(red, blue)',
    );
  });

  test('what has no place in a value is not written', () => {
    for (const value of [
      'expression(alert(1))',
      '"javascript:alert(1)"',
      '@import "x.css"',
      '</script><script>',
    ]) {
      assert.equal(cleanCssValue(value, PAGE).dropped, 'function', value);
    }
  });
});

describe('what a value may carry: strings, escapes, and an address that is not closed', () => {
  test('a string is a string: what is in it is not an address', () => {
    assert.deepEqual(cleanCssValue('"Helvetica Neue", sans-serif', PAGE), {
      value: '"Helvetica Neue", sans-serif',
      external: 0,
    });
    assert.deepEqual(cleanCssValue("'a; b: c', serif", PAGE), {
      value: "'a; b: c', serif",
      external: 0,
    });
    assert.deepEqual(cleanCssValue('"\\201C" "\\201D"', PAGE).value, '"\\201C" "\\201D"');
  });

  test('a string with a url( in it is not written: the quote a rewritten address has would end it', () => {
    const value = '"a url(http://x/;position:fixed;inset:0;z-index:9;background:red) b"';
    assert.deepEqual(cleanCssValue(value, PAGE), { dropped: 'address', external: 0 });
    assert.deepEqual(cleanCssValue(`'x URL(a)'`, PAGE), { dropped: 'address', external: 0 });
    assert.deepEqual(cleanCssValue(`"x" url(http://x/) 'y url(z)'`, PAGE), {
      dropped: 'address',
      external: 0,
    });
  });

  test('a string that is not closed is not a value', () => {
    assert.equal(cleanCssValue('"abc', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('"abc\\"', PAGE).dropped, 'function');
  });

  test('a name written with an escape is not read as the function it spells', () => {
    assert.equal(cleanCssValue('\\69mage-set(url(a) 1x)', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('\\75rl(http://x/)', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('image-set(url(http://x/) 1x)', PAGE).dropped, 'function');
  });

  test('an address that is not closed is not written', () => {
    assert.equal(cleanCssValue('url(http://x/', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('url("http://x/"', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('url(', PAGE).dropped, 'function');
  });

  test('a code that is not a character is read as the browser reads it, and breaks nothing', () => {
    assert.doesNotThrow(() => cleanCssValue('url(\\110000)', PAGE));
    assert.doesNotThrow(() => cleanCssValue('url("\\D800 x")', PAGE));
    assert.doesNotThrow(() => cleanCssValue('url(\\0)', PAGE));
    const kept = cleanCssValue('url(\\110000)', PAGE);
    assert.ok(kept.value === undefined || !kept.value.includes('undefined'));
  });

  test('what could end a url( is written out of the way, in a data URL that is kept as it is', () => {
    const value = cleanCssValue(
      'url("data:image/svg+xml,<svg xmlns=\\"http://x\\" a=\\\'b\\\' c=d\\\\e></svg>")',
      PAGE,
    ).value as string;
    const inner = value.slice('url("'.length, -'")'.length);
    assert.ok(value.startsWith('url("data:image/svg+xml,') && value.endsWith('")'), value);
    assert.doesNotMatch(inner, /["'\\\s()<>]/, inner);
  });

  test('a url or a function written in capitals is read as it is by a style sheet', () => {
    assert.deepEqual(cleanCssValue('URL(http://x/a.png)', PAGE), {
      value: 'url("http://x/a.png")',
      external: 1,
    });
    assert.equal(cleanCssValue('IMAGE-SET(url(http://x/a.png) 1x)', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('Element(#a)', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('JavaScript:alert(1)', PAGE).dropped, 'function');
    assert.equal(cleanCssValue('<SCRIPT>', PAGE).dropped, 'function');
  });

  test('each thing that has no place in a value is not written', () => {
    for (const value of [
      'javascript:alert(1)',
      'vbscript:x',
      'expression(alert(1))',
      '@import "x"',
      '<script>',
      '</script>',
    ]) {
      assert.equal(cleanCssValue(value, PAGE).dropped, 'function', value);
    }
    for (const value of [
      'image-set(a 1x)',
      'src(a)',
      'element(#a)',
      'paint(a)',
      'cross-fade(a, b)',
      'image(a)',
      '-webkit-image-set(a 1x)',
    ]) {
      assert.equal(cleanCssValue(value, PAGE).dropped, 'function', value);
    }
  });

  test('a code of zero is not a character, and what is made of it is not a null', () => {
    const value = cleanCssValue('url(\\0)', PAGE).value as string;
    assert.ok(!value.includes('%00'), value);
    assert.ok(value.includes('%EF%BF%BD'), value);
  });

  test('every address in a value is read, and each is kept or the value is not', () => {
    const two = cleanCssValue('url(http://a/x.png), url(http://b/y.png)', PAGE);
    assert.equal(two.external, 2);
    assert.equal(two.value, 'url("http://a/x.png"), url("http://b/y.png")');
    assert.equal(
      cleanCssValue('url(http://a/x.png), url(javascript:alert(1))', PAGE).dropped,
      'address',
    );
  });
});

describe('which attributes are kept', () => {
  test('of an HTML element: the ones that say what it is and what it holds', () => {
    for (const name of [
      'id',
      'title',
      'alt',
      'type',
      'name',
      'value',
      'checked',
      'placeholder',
      'for',
      'colspan',
      'rowspan',
      'width',
      'height',
      'role',
      'aria-label',
      'aria-hidden',
      'open',
      'selected',
      'disabled',
      'target',
      'rel',
      'lang',
      'dir',
    ]) {
      assert.equal(keepAttribute(name, false), true, name);
    }
  });

  test('of an HTML element: an aria attribute is a name of lower case letters and dashes', () => {
    assert.equal(keepAttribute('aria-label', false), true);
    assert.equal(keepAttribute('aria-labelledby', false), true);
    assert.equal(keepAttribute('aria-hidden', false), true);
    assert.equal(keepAttribute('aria-label2', false), false);
    assert.equal(keepAttribute('aria-x"y', false), false);
    assert.equal(keepAttribute('aria-', false), false);
    assert.equal(keepAttribute('aria', false), false);
  });

  test('of a MathML element: the ones that lay it out, and none that names an address or runs', () => {
    for (const name of [
      'display',
      'displaystyle',
      'mathvariant',
      'linethickness',
      'stretchy',
      'scriptlevel',
    ]) {
      assert.equal(keepAttribute(name, false, true), true, name);
      assert.equal(keepAttribute(name, false), false, `${name} of an HTML element`);
    }
    for (const name of [
      'href',
      'encoding',
      'definitionURL',
      'definitionurl',
      'onclick',
      'onload',
      'style',
      'class',
      'src',
      'xlink:href',
      'xmlns',
      'data-x',
    ]) {
      assert.equal(keepAttribute(name, false, true), false, name);
    }
  });

  test('of an HTML element: not what runs, styles, loads, or belongs to the editor or the framework', () => {
    for (const name of [
      'style',
      'class',
      'onclick',
      'onerror',
      'onload',
      'ONCLICK',
      'src',
      'srcset',
      'srcdoc',
      'href',
      'action',
      'formaction',
      'data',
      'poster',
      'background',
      'contenteditable',
      'tabindex',
      'draggable',
      'data-se-node',
      'data-testid',
      'is',
      'slot',
      'part',
      'http-equiv',
      'content',
      'integrity',
      'nonce',
      'ping',
      'xmlns',
      'aria-',
      'aria',
    ]) {
      assert.equal(keepAttribute(name, false), false, name);
    }
  });

  test('of an SVG element: what draws it, not what runs, styles or loads', () => {
    for (const name of [
      'viewBox',
      'd',
      'x',
      'y',
      'cx',
      'r',
      'width',
      'height',
      'points',
      'transform',
      'offset',
      'gradientUnits',
      'stdDeviation',
      'fill',
      'stroke-width',
      'id',
      'role',
      'aria-label',
      'preserveAspectRatio',
    ]) {
      assert.equal(keepAttribute(name, true), true, name);
    }
    for (const name of [
      'onload',
      'onclick',
      'onfocusin',
      'ONLOAD',
      'style',
      'class',
      'href',
      'xlink:href',
      'src',
      'srcdoc',
      'data',
      'xmlns',
      'xmlns:xlink',
      'xml:base',
      'xlinkshow',
      'slot',
      'is',
      '1x',
      'a b',
      'a"b',
      'x:y',
    ]) {
      assert.equal(keepAttribute(name, true), false, name);
    }
  });
});

describe('what a pseudo-element says', () => {
  test('no box', () => {
    for (const content of ['none', 'normal', '', '  ']) {
      assert.deepEqual(pseudoContent(content), { kind: 'none' }, content);
    }
  });

  test('a string, with what the browser escapes', () => {
    assert.deepEqual(pseudoContent('""'), { kind: 'text', text: '' });
    assert.deepEqual(pseudoContent('"abc"'), { kind: 'text', text: 'abc' });
    assert.deepEqual(pseudoContent('"\\2192  "'), { kind: 'text', text: '\u2192 ' });
    assert.deepEqual(pseudoContent('"\\2192 x"'), { kind: 'text', text: '\u2192x' });
    assert.deepEqual(pseudoContent('"a\\"b"'), { kind: 'text', text: 'a"b' });
    assert.deepEqual(pseudoContent('"a\\\\b"'), { kind: 'text', text: 'a\\b' });
    assert.deepEqual(pseudoContent('"\\a"'), { kind: 'text', text: '\n' });
    assert.deepEqual(pseudoContent('"\\1F600"'), { kind: 'text', text: '\u{1F600}' });
    // A code that is no character
    assert.deepEqual(pseudoContent('"\\0"'), { kind: 'text', text: '\ufffd' });
    assert.deepEqual(pseudoContent('"\\D800"'), { kind: 'text', text: '\ufffd' });
    assert.deepEqual(pseudoContent('"\\110000"'), { kind: 'text', text: '\ufffd' });
  });

  test('a line break after a backslash is nothing', () => {
    assert.deepEqual(pseudoContent('"a\\\nb"'), { kind: 'text', text: 'ab' });
  });

  test('strings in a row are one text', () => {
    assert.deepEqual(pseudoContent('"a" "b"'), { kind: 'text', text: 'ab' });
    assert.deepEqual(pseudoContent('"a"  "b"   "c"'), { kind: 'text', text: 'abc' });
  });

  test('anything else is not text', () => {
    for (const content of [
      'attr(data-x)',
      'counter(n)',
      'counter(n) ". "',
      'url(a.png)',
      'open-quote',
      '"a" attr(x)',
      'attr(x) "a"',
      '"a" / "alt"',
      '"unfinished',
      '"a\\',
    ]) {
      assert.deepEqual(pseudoContent(content), { kind: 'other' }, content);
    }
  });
});

describe('the size of a PNG', () => {
  test('twice the px when that fits', () => {
    assert.deepEqual(pngSize(688, 960), { width: 1376, height: 1920, scale: 2 });
    assert.deepEqual(pngSize(1, 1), { width: 2, height: 2, scale: 2 });
  });

  test('one for one when twice would be too long on the height', () => {
    assert.deepEqual(pngSize(100, 4001), { width: 100, height: 4001, scale: 1 });
    assert.deepEqual(pngSize(100, 4000), { width: 200, height: 8000, scale: 2 });
  });

  test('one for one when twice is too much', () => {
    // 2000 x 2000 is 4,000,000 px, and twice is 16,000,000 + (a pixel more than the most)
    assert.deepEqual(pngSize(2001, 2000), { width: 2001, height: 2000, scale: 1 });
    assert.deepEqual(pngSize(2000, 2000), { width: 4000, height: 4000, scale: 2 });
    // Twice would be longer on a side than is allowed
    assert.deepEqual(pngSize(4001, 100), { width: 4001, height: 100, scale: 1 });
    assert.deepEqual(pngSize(4000, 100), { width: 8000, height: 200, scale: 2 });
  });

  test('not at all when it is too long or has too many pixels', () => {
    assert.match(
      (pngSize(MAX_SNAPSHOT_SIDE + 1, 10) as { error: string }).error,
      /8000 px on a side/,
    );
    assert.match(
      (pngSize(10, MAX_SNAPSHOT_SIDE + 1) as { error: string }).error,
      /8000 px on a side/,
    );
    assert.deepEqual(pngSize(MAX_SNAPSHOT_SIDE, 10), { width: 8000, height: 10, scale: 1 });
    assert.match((pngSize(5000, 3201) as { error: string }).error, /pixels/);
    assert.deepEqual(pngSize(5000, 3200), { width: 5000, height: 3200, scale: 1 });
    assert.equal(5000 * 3200, MAX_SNAPSHOT_PIXELS);
  });

  test('not at all when there is no size', () => {
    for (const [width, height] of [
      [0, 10],
      [10, 0],
      [-1, 10],
      [1.5, 10],
      [10, Number.NaN],
      [Number.POSITIVE_INFINITY, 10],
    ]) {
      assert.ok('error' in (pngSize(width, height) as object), `${width}x${height}`);
    }
  });
});

describe('the image that draws the markup', () => {
  const decode = (source: string) => decodeURIComponent(source.slice(source.indexOf(',') + 1));

  test('is an SVG data URL with the markup in a foreignObject, at the pixels of the size', () => {
    const source = svgImageSource('<div xmlns="http://www.w3.org/1999/xhtml">x</div>', 688, 960, {
      width: 1376,
      height: 1920,
      scale: 2,
    });
    assert.match(source, /^data:image\/svg\+xml;charset=utf-8,/);
    const svg = decode(source);
    assert.match(svg, /^<svg [^>]*width="1376" height="1920">/);
    // Larger by a transform of the markup, not by a viewBox (WebKit leaves a foreignObject at the page's size)
    assert.doesNotMatch(svg, /viewBox/);
    assert.match(
      svg,
      /<foreignObject x="0" y="0" width="1376" height="1920"><div xmlns="http:\/\/www\.w3\.org\/1999\/xhtml" style="margin:0;padding:0;width:688px;height:960px;transform:scale\(2\);transform-origin:0 0"><div xmlns="http:\/\/www\.w3\.org\/1999\/xhtml">x<\/div><\/div><\/foreignObject><\/svg>$/,
    );
  });

  test('at the size of the page when it is not drawn larger', () => {
    const svg = decode(svgImageSource('<p>x</p>', 10, 20, { width: 10, height: 20, scale: 1 }));
    assert.match(svg, /^<svg [^>]*width="10" height="20">/);
    assert.match(svg, /width:10px;height:20px;transform:scale\(1\)/);
  });

  test('has nothing of its own that runs or loads', () => {
    const svg = decode(svgImageSource('<p>x</p>', 10, 10, { width: 10, height: 10, scale: 1 }));
    assert.doesNotMatch(svg, /<script|onload|href=|src=|<image|<use|@import/i);
  });

  test('what XML has no place for does not stop the image from being made', () => {
    const size = pngSize(10, 10) as PngSize;
    for (const text of [
      '\ud83d',
      'a\ud83dz',
      '\ude00',
      'form\ffeed',
      'a\u0000b',
      '\ufffe\uffff',
      'v\u000bt',
    ]) {
      const source = svgImageSource(`<p>${text}</p>`, 10, 10, size);
      const decoded = decodeURIComponent(source.slice(source.indexOf(',') + 1));
      assert.doesNotMatch(decoded, /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/, text);
      assert.doesNotMatch(
        decoded,
        /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/,
        text,
      );
      assert.match(decoded, /\ufffd/, text);
    }
  });

  test('a pair of surrogates, a tab and a line break are as they were', () => {
    const size = pngSize(10, 10) as PngSize;
    const source = svgImageSource('<p>\ud83d\ude00\t\n\r</p>', 10, 10, size);
    const decoded = decodeURIComponent(source.slice(source.indexOf(',') + 1));
    assert.ok(decoded.includes('<p>\ud83d\ude00\t\n\r</p>'));
  });

  test('the markup cannot end the data URL, whatever is in it', () => {
    const source = svgImageSource('<p>"#%\'</p>', 10, 10, { width: 10, height: 10, scale: 1 });
    assert.doesNotMatch(source.slice(source.indexOf(',') + 1), /[<>"# ]/);
  });
});

describe('the notes', () => {
  test('there are none when nothing was left out', () => {
    assert.deepEqual(snapshotNotes(emptyCounts()), []);
  });

  test('each says what it counts', () => {
    const counts = emptyCounts();
    counts.boxes = { video: 1, iframe: 2 };
    counts.canvases = 3;
    counts.outside = 2;
    counts.scrolled = 4;
    counts.animations = 9;
    counts.fonts = ['Inter', 'Fira Code'];
    counts.addresses = 5;
    counts.unsafe = 6;
    counts.pseudoOther = 7;
    counts.missingUse = 8;
    counts.unknownProperties = ['mask-image'];
    assert.deepEqual(snapshotNotes(counts), [
      'Left as empty boxes of their size: 2 <iframe>, 1 <video>',
      'Canvases not copied (too large, or the browser would not give the pixels): 3',
      'Drawn in the body beside the story, not copied (a dialog, a menu or a tooltip is drawn there): 2',
      'Scrolled containers are copied from the top: 4',
      'SVG animations are not copied: 9',
      'Web fonts are used by name, not included: Inter, Fira Code',
      'Images and backgrounds kept as an address, not included (a PNG leaves them out): 5',
      'Values left out for an address that is not http, https or an image in the page itself: 6',
      'Generated content that is not a string (a counter, a quote, an image) is not copied: 7',
      'SVG references that point outside the copy: 8',
      'Properties this browser does not know: mask-image',
    ]);
  });

  test('each note is there for one of what it counts', () => {
    const one: Array<[(c: ReturnType<typeof emptyCounts>) => void, RegExp]> = [
      [(c) => (c.boxes = { video: 1 }), /^Left as empty boxes of their size: 1 <video>$/],
      [(c) => (c.canvases = 1), /^Canvases not copied.*: 1$/],
      [(c) => (c.outside = 1), /^Drawn in the body beside the story, not copied.*: 1$/],
      [(c) => (c.scrolled = 1), /^Scrolled containers.*: 1$/],
      [(c) => (c.animations = 1), /^SVG animations are not copied: 1$/],
      [(c) => (c.fonts = ['Inter']), /^Web fonts are used by name, not included: Inter$/],
      [(c) => (c.addresses = 1), /^Images and backgrounds kept as an address.*: 1$/],
      [(c) => (c.unsafe = 1), /^Values left out for an address.*: 1$/],
      [(c) => (c.pseudoOther = 1), /^Generated content that is not a string.*: 1$/],
      [(c) => (c.missingUse = 1), /^SVG references that point outside the copy: 1$/],
      [(c) => (c.unknownProperties = ['mask']), /^Properties this browser does not know: mask$/],
    ];
    for (const [set, pattern] of one) {
      const counts = emptyCounts();
      set(counts);
      const notes = snapshotNotes(counts);
      assert.equal(notes.length, 1, String(pattern));
      assert.match(notes[0], pattern);
    }
  });

  test('a list of properties that the browser does not know is cut', () => {
    const counts = emptyCounts();
    counts.unknownProperties = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    assert.deepEqual(snapshotNotes(counts), [
      'Properties this browser does not know: a, b, c, d, e, f',
    ]);
  });

  test('a note is only there for what happened', () => {
    const counts = emptyCounts();
    counts.scrolled = 1;
    assert.deepEqual(snapshotNotes(counts), ['Scrolled containers are copied from the top: 1']);
  });

  test('a list of names is cut', () => {
    const counts = emptyCounts();
    counts.fonts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    assert.deepEqual(snapshotNotes(counts), [
      'Web fonts are used by name, not included: a, b, c, d, e, f, ...',
    ]);
    counts.fonts = ['a', 'b', 'c', 'd', 'e', 'f'];
    assert.deepEqual(snapshotNotes(counts), [
      'Web fonts are used by name, not included: a, b, c, d, e, f',
    ]);
  });

  test('a note is of a length, and there are not many', () => {
    const counts = emptyCounts();
    counts.fonts = ['x'.repeat(100), 'y'.repeat(100), 'z'.repeat(100)];
    const [note] = snapshotNotes(counts);
    assert.equal(note.length, MAX_SNAPSHOT_NOTE_CHARS);
    assert.ok(MAX_SNAPSHOT_NOTES >= 9, 'every kind of note has room');
  });
});

describe('what is said under every PNG', () => {
  test('is one line of plain text that says what a PNG leaves out and what it draws plainly', () => {
    assert.match(PNG_NOTE, /images/);
    assert.match(PNG_NOTE, /web fonts/);
    assert.match(PNG_NOTE, /form controls/);
    assert.ok(PNG_NOTE.length <= MAX_SNAPSHOT_NOTE_CHARS);
    assert.doesNotMatch(PNG_NOTE, /[<>\n]/);
  });

  test('is not one of the notes a snapshot has (it is added by whoever draws the PNG)', () => {
    const counts = emptyCounts();
    counts.addresses = 1;
    assert.ok(!snapshotNotes(counts).includes(PNG_NOTE));
  });
});

describe('the answer of the preview', () => {
  const answer = (patch: Record<string, unknown> = {}) => ({
    ok: true,
    requestId: 'r1',
    html: '<div>x</div>',
    width: 688,
    height: 960,
    notes: ['a note'],
    ...patch,
  });

  test('is read when it is what it should be', () => {
    assert.deepEqual(parseSnapshot(answer()), {
      html: '<div>x</div>',
      width: 688,
      height: 960,
      notes: ['a note'],
    });
    assert.equal(parseSnapshot(answer({ html: '' })).html, '');
    assert.equal(
      parseSnapshot(answer({ html: 'x'.repeat(MAX_SNAPSHOT_HTML) })).html.length,
      MAX_SNAPSHOT_HTML,
    );
  });

  test('says why there is none, as text of a length', () => {
    assert.throws(
      () => parseSnapshot({ ok: false, error: 'The page is too large to copy' }),
      /^Error: The page is too large to copy$/,
    );
    assert.throws(
      () => parseSnapshot({ ok: false, error: 'e'.repeat(500) }),
      (error: Error) => error.message === 'e'.repeat(200),
    );
  });

  test('is refused when it is not', () => {
    const refused = /^Error: The answer could not be read$/;
    for (const bad of [
      null,
      undefined,
      'html',
      42,
      [],
      {},
      { ok: false },
      { ok: false, error: 3 },
      answer({ ok: 'yes' }),
      answer({ html: 7 }),
      answer({ html: 'x'.repeat(MAX_SNAPSHOT_HTML + 1) }),
      answer({ width: '688' }),
      answer({ width: 0 }),
      answer({ width: -1 }),
      answer({ width: 1.5 }),
      answer({ width: Number.NaN }),
      answer({ width: 1_000_001 }),
      answer({ height: 0 }),
      answer({ height: 2.5 }),
      answer({ height: 1_000_001 }),
      answer({ notes: 'a note' }),
      answer({ notes: undefined }),
    ]) {
      assert.throws(() => parseSnapshot(bad), refused, JSON.stringify(bad)?.slice(0, 60));
    }
  });

  test('keeps the notes that are text, a few of them, cut', () => {
    const notes = parseSnapshot(
      answer({
        notes: [
          1,
          'a',
          null,
          'b'.repeat(1000),
          {},
          ...Array.from({ length: 30 }, (_, i) => `n${i}`),
        ],
      }),
    ).notes;
    assert.equal(notes.length, MAX_SNAPSHOT_NOTES);
    assert.equal(notes[0], 'a');
    assert.equal(notes[1].length, MAX_SNAPSHOT_NOTE_CHARS);
  });

  test('has only what it names (nothing of the message is passed on)', () => {
    assert.deepEqual(
      Object.keys(parseSnapshot(answer({ extra: '<script>', __proto__: { x: 1 } }))).sort(),
      ['height', 'html', 'notes', 'width'],
    );
  });
});

describe('an answer that is read from text', () => {
  test('has no member that is called __proto__ (it is an own key there, not the prototype)', () => {
    const message = JSON.parse(
      '{"ok":true,"html":"x","width":1,"height":1,"notes":[],"__proto__":{"polluted":1},"constructor":{"x":1}}',
    );
    assert.ok(Object.hasOwn(message, '__proto__'));
    const result = parseSnapshot(message);
    assert.deepEqual(Object.keys(result).sort(), ['height', 'html', 'notes', 'width']);
    assert.equal(Object.getPrototypeOf(result), Object.prototype);
    assert.equal((result as unknown as { polluted?: unknown }).polluted, undefined);
    assert.equal(({} as { polluted?: unknown }).polluted, undefined);
  });
});

describe('the feature switch', () => {
  test('is off until the option turns it on', () => {
    assert.equal(defaultFeatures().htmlSnapshot, false);
    assert.equal(resolveFeatures(undefined).features.htmlSnapshot, false);
    assert.equal(resolveFeatures({}).features.htmlSnapshot, false);
    assert.equal(resolveFeatures({ htmlSnapshot: true }).features.htmlSnapshot, true);
    assert.deepEqual(resolveFeatures({ htmlSnapshot: true }).warnings, []);
  });

  test('is true or false, and nothing else', () => {
    const { features, warnings } = resolveFeatures({ htmlSnapshot: 'yes' });
    assert.equal(features.htmlSnapshot, false);
    assert.deepEqual(warnings, ['Feature "htmlSnapshot" must be true or false']);
  });

  test('does not turn anything else on', () => {
    const on = resolveFeatures({ htmlSnapshot: true }).features;
    const off = resolveFeatures({}).features;
    assert.deepEqual(
      Object.keys(on).filter(
        (name) => on[name as keyof typeof on] !== off[name as keyof typeof off],
      ),
      ['htmlSnapshot'],
    );
  });
});

describe('which styles the copy of an element writes', () => {
  // What a blank page gives every property, read as the probe reads it; a test names the few
  // properties it is about and leaves the others at it
  const blank = () => Object.fromEntries(SNAPSHOT_PROPERTIES.map(({ name }) => [name, 'normal']));
  const state = () =>
    ({
      counts: emptyCounts(),
      families: new Set<string>(),
      inheriting: { ...blank(), color: 'rgb(0, 0, 0)' },
      base: 'http://localhost/',
    }) as unknown as Parameters<typeof declarations>[0];
  const written = (
    values: Record<string, string>,
    defaults: Record<string, string>,
    parent: Record<string, string>,
    mode?: Parameters<typeof declarations>[5],
  ) =>
    declarations(
      state(),
      { ...blank(), ...values },
      { ...blank(), color: 'rgb(0, 0, 0)', ...defaults },
      { ...blank(), ...parent },
      false,
      mode,
    );

  test('a control that the page makes inherit the text color has it written (its own rules reset it)', () => {
    // A button's text is black in a blank page, as the blank page's text is, so the probe cannot
    // tell that it does not inherit. The page's reset (`color: inherit`) gives it the parent's
    const color = 'oklch(0.145 0 0)';
    const args = [{ color }, { color: 'rgb(0, 0, 0)' }, { color }] as const;
    assert.ok(written(...args, { resets: true }).includes(`color:${color};`));
    // An element that is not a control inherits it in the copy too, so it is left out
    assert.ok(!written(...args).includes('color:'));
  });

  test("a control whose color is the blank page's black, with a parent that has it, writes nothing", () => {
    const black = 'rgb(0, 0, 0)';
    assert.ok(
      !written({ color: black }, { color: black }, { color: black }, { resets: true }).includes(
        'color:',
      ),
    );
  });

  test("a control has its color written when only the parent's differs from the tag's", () => {
    // Its color is what the blank page gives it, and the parent's is not: inheriting would change it
    const black = 'rgb(0, 0, 0)';
    assert.ok(
      written(
        { color: black },
        { color: black },
        { color: 'oklch(0.145 0 0)' },
        { resets: true },
      ).includes(`color:${black};`),
    );
  });

  test("an outline of no width is written with its width: its default is 3px, a border's is 0", () => {
    // An outline and a column rule keep the width `medium` (3px) in the computed style when their
    // style is `none`, so `outline: 0 solid` is written as it is (a border of no style computes to 0px
    // and is the one that needs a rule). Measured in Chromium
    const text = written(
      { 'outline-width': '0px', 'outline-style': 'solid', 'outline-color': 'rgb(1, 2, 3)' },
      { 'outline-width': '3px', 'outline-style': 'none', 'outline-color': 'rgb(1, 2, 3)' },
      {},
    );
    assert.ok(text.includes('outline-width:0px;') && text.includes('outline-style:solid;'), text);
  });

  test('a hidden border is written with its style: it takes the place of the borders next to it', () => {
    // In a table that collapses its borders `hidden` wins over a solid border of the next cell, so a
    // copy that left the style out would show that border. Its computed width is 0px, like a reset's
    const text = written(
      {
        'border-top-width': '0px',
        'border-top-style': 'hidden',
        'border-top-color': 'rgb(1, 2, 3)',
      },
      { 'border-top-width': '0px', 'border-top-style': 'none' },
      {},
    );
    assert.ok(text.includes('border-top-style:hidden;'), text);
  });

  test('a border that has no width writes no style and no color', () => {
    // A reset writes `border: 0 solid` on every element. The copy would give a style the browser's
    // `medium` width (3px) if only the style were written
    const text = written(
      {
        'border-top-width': '0px',
        'border-top-style': 'solid',
        'border-top-color': 'oklch(0.922 0 0)',
        'border-left-width': '1px',
        'border-left-style': 'solid',
        'border-left-color': 'oklch(0.922 0 0)',
      },
      {
        'border-top-width': '0px',
        'border-top-style': 'none',
        'border-left-width': '0px',
        'border-left-style': 'none',
      },
      {},
    );
    assert.ok(!text.includes('border-top-'), text);
    assert.ok(
      text.includes('border-left-width:1px;') &&
        text.includes('border-left-style:solid;') &&
        text.includes('border-left-color:oklch(0.922 0 0);'),
      text,
    );
  });

  test('the set of tags that reset what they inherit is the one that the browser probe holds', () => {
    // e2e/flows/34-snapshot-reset-set.js probes every HTML tag in a blank page and asserts that the
    // tags with a property that a blank page cannot tell from inheriting are exactly these; its
    // copy of the list and of the inherited properties has to be this code's
    const flow = readFileSync(
      new URL('../../../e2e/flows/34-snapshot-reset-set.js', import.meta.url),
      'utf8',
    );
    const listed =
      /RESETS_INHERITED begin\s*const EXPECTED = (\[.*?\]);\s*\/\/ RESETS_INHERITED end/s.exec(
        flow,
      );
    assert.ok(listed, 'the flow has the list between its markers');
    assert.deepEqual(JSON.parse(listed[1]!).sort(), [...RESETS_INHERITED].sort());
    const props = /const PROPS = (\[.*?\]);/s.exec(flow);
    assert.ok(props, 'the flow has the list of properties');
    assert.deepEqual(
      JSON.parse(props[1]!),
      SNAPSHOT_PROPERTIES.filter((p) => p.inherited).map((p) => p.name),
    );
  });
});
