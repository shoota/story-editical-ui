import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  CVD_COLOR_SPACE,
  CVD_INFO,
  CVD_MATRICES,
  CVD_MODES,
  cvdFilterId,
  cvdFilterValues,
  cvdRule,
  isCvdMode,
  PREVIEW_IFRAME_ID,
  simulateColor,
} from '../src/shared/cvd.ts';

describe('the modes', () => {
  test('every mode has a label, a summary and a matrix, and nothing else is a mode', () => {
    assert.deepEqual(Object.keys(CVD_INFO).sort(), [...CVD_MODES].sort());
    assert.deepEqual(Object.keys(CVD_MATRICES).sort(), [...CVD_MODES].sort());
    for (const mode of CVD_MODES) {
      assert.ok(CVD_INFO[mode].label.length > 0, mode);
      assert.ok(CVD_INFO[mode].summary.length > 0, mode);
      assert.equal(CVD_MATRICES[mode].length, 9, mode);
      assert.ok(isCvdMode(mode), mode);
    }
  });

  test('a value that is not one of the names is no mode, including names an object has', () => {
    for (const bad of [
      '',
      'none',
      'Protanopia',
      ' protanopia',
      'toString',
      'constructor',
      '__proto__',
      'hasOwnProperty',
      null,
      undefined,
      0,
      {},
      ['protanopia'],
    ]) {
      assert.equal(isCvdMode(bad), false, String(bad));
    }
  });
});

describe('the matrices', () => {
  test('each row sums to 1, so a gray stays a gray, white stays white and black stays black', () => {
    for (const mode of CVD_MODES) {
      const m = CVD_MATRICES[mode];
      for (let row = 0; row < 3; row++) {
        const sum = m[row * 3]! + m[row * 3 + 1]! + m[row * 3 + 2]!;
        assert.ok(Math.abs(sum - 1) < 1e-5, `${mode} row ${row} sums to ${sum}`);
      }
      assert.deepEqual(simulateColor([0, 0, 0], mode), [0, 0, 0], `${mode} black`);
      assert.deepEqual(simulateColor([255, 255, 255], mode), [255, 255, 255], `${mode} white`);
      for (const level of [32, 128, 200]) {
        const out = simulateColor([level, level, level], mode);
        for (const channel of out) assert.ok(Math.abs(channel - level) <= 1, `${mode} ${level}`);
      }
    }
  });

  test('achromatopsia gives the luminance: one gray for all three channels', () => {
    for (const rgb of [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [0, 102, 204],
      [110, 140, 40],
    ] as const) {
      const [r, g, b] = simulateColor(rgb, 'achromatopsia');
      assert.ok(r === g && g === b, `${rgb} gives ${r} ${g} ${b}`);
    }
    // The Rec. 709 weights of linear light, worked out by hand: 0.2126, 0.7152 and 0.0722 of
    // full intensity are 127, 220 and 76 once they are put back through the sRGB curve
    assert.deepEqual(simulateColor([255, 0, 0], 'achromatopsia'), [127, 127, 127]);
    assert.deepEqual(simulateColor([0, 255, 0], 'achromatopsia'), [220, 220, 220]);
    assert.deepEqual(simulateColor([0, 0, 255], 'achromatopsia'), [76, 76, 76]);
  });

  test('a dichromacy moves the colors that the lost cone told apart', () => {
    // Pure blue under protanopia keeps its blue and takes the 0.099216 of the matrix's second row
    // as green: 0.099216 of linear light is 89 as sRGB; the red row is negative and is cut at 0
    assert.deepEqual(simulateColor([0, 0, 255], 'protanopia'), [0, 89, 255]);
    // Red and green under deuteranopia end up in the same yellow-brown family: both have red and
    // green and no blue
    const red = simulateColor([255, 0, 0], 'deuteranopia');
    const green = simulateColor([0, 255, 0], 'deuteranopia');
    assert.equal(red[2], 0);
    assert.ok(red[0] > 100 && red[1] > 100, `red gives ${red}`);
    assert.ok(green[0] > 200 && green[1] > 200, `green gives ${green}`);
    // Blue under tritanopia loses most of its blue to green
    const blue = simulateColor([0, 0, 255], 'tritanopia');
    assert.ok(blue[1] > 80, `blue gives ${blue}`);
    assert.ok(blue[2] < 200, `blue gives ${blue}`);
  });

  test('the matrices are applied to linear light: the same numbers on sRGB values give other colors', () => {
    assert.equal(CVD_COLOR_SPACE, 'linearRGB');
    // On the sRGB values themselves, pure blue under protanopia would get 0.099216 * 255 = 25
    // as its green, not 89
    assert.notEqual(simulateColor([0, 0, 255], 'protanopia')[1], Math.round(0.099216 * 255));
  });

  test('a color always comes out as whole numbers from 0 to 255', () => {
    for (const mode of CVD_MODES) {
      for (const r of [0, 17, 128, 255]) {
        for (const g of [0, 99, 255]) {
          for (const b of [0, 64, 255]) {
            for (const channel of simulateColor([r, g, b], mode)) {
              assert.ok(Number.isInteger(channel) && channel >= 0 && channel <= 255, `${mode}`);
            }
          }
        }
      }
    }
  });
});

describe('the filter text', () => {
  test('the values are three rows of the matrix with no offset, then alpha kept', () => {
    for (const mode of CVD_MODES) {
      const values = cvdFilterValues(mode);
      assert.ok(/^[-0-9. ]+$/.test(values), `${mode}: ${values}`);
      const n = values.split(' ').map(Number);
      assert.equal(n.length, 20, mode);
      const m = CVD_MATRICES[mode];
      for (let row = 0; row < 3; row++) {
        assert.deepEqual(n.slice(row * 5, row * 5 + 5), [
          m[row * 3],
          m[row * 3 + 1],
          m[row * 3 + 2],
          0,
          0,
        ]);
      }
      assert.deepEqual(n.slice(15), [0, 0, 0, 1, 0], `${mode} keeps alpha`);
    }
  });

  test('the rule is one constant selector and one filter reference, and no mode can change either', () => {
    for (const mode of CVD_MODES) {
      assert.equal(
        cvdRule(mode),
        `#${PREVIEW_IFRAME_ID} { filter: url(#story-editor-cvd-${mode}); }`,
      );
      assert.equal(cvdFilterId(mode), `story-editor-cvd-${mode}`);
    }
    assert.equal(new Set(CVD_MODES.map(cvdFilterId)).size, CVD_MODES.length);
    assert.equal(PREVIEW_IFRAME_ID, 'storybook-preview-iframe');
  });
});
