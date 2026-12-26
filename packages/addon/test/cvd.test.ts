import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  CVD_COLOR_SPACE,
  CVD_INFO,
  CVD_MATRICES,
  CVD_MODES,
  type CvdMode,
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
  test('they are the numbers that the authors print for severity 1.0, entry by entry', () => {
    // Machado, Oliveira and Fernandes 2009, Table 1, copied from the authors' page
    assert.deepEqual(
      [...CVD_MATRICES.protanopia],
      [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    );
    assert.deepEqual(
      [...CVD_MATRICES.deuteranopia],
      [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    );
    assert.deepEqual(
      [...CVD_MATRICES.tritanopia],
      [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
    );
  });

  test('colors that no channel clips, worked out apart from the code, so no entry can move unseen', () => {
    // Worked out in a separate script from the published numbers: sRGB to linear light, the
    // matrix, back to sRGB (colors chosen so that every entry of the matrix counts)
    const worked: [CvdMode, [number, number, number], [number, number, number]][] = [
      ['protanopia', [200, 100, 50], [128, 114, 44]],
      ['deuteranopia', [200, 100, 50], [152, 137, 48]],
      ['tritanopia', [200, 100, 50], [219, 79, 89]],
      ['protanopia', [120, 80, 160], [57, 97, 163]],
      ['deuteranopia', [120, 80, 160], [68, 98, 158]],
      ['tritanopia', [120, 80, 160], [114, 94, 112]],
      ['protanopia', [30, 200, 90], [202, 182, 80]],
      ['deuteranopia', [30, 200, 90], [184, 169, 99]],
    ];
    for (const [mode, from, want] of worked) {
      assert.deepEqual(simulateColor(from, mode), want, `${mode} ${from}`);
    }
  });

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
    // Red and green under deuteranopia end up in the same yellow-brown family: both have a lot of
    // red and green (and red has no blue, green only a little)
    const red = simulateColor([255, 0, 0], 'deuteranopia');
    const green = simulateColor([0, 255, 0], 'deuteranopia');
    assert.equal(red[2], 0);
    assert.ok(green[2] < 100, `green gives ${green}`);
    assert.ok(red[0] > 100 && red[1] > 100, `red gives ${red}`);
    assert.ok(green[0] > 200 && green[1] > 200, `green gives ${green}`);
    // Blue under tritanopia loses most of its blue to green
    const blue = simulateColor([0, 0, 255], 'tritanopia');
    assert.ok(blue[1] > 80, `blue gives ${blue}`);
    assert.ok(blue[2] < 200, `blue gives ${blue}`);
  });

  test('simulateColor works in linear light: the same numbers on sRGB values give other colors', () => {
    // (that the filter in the page says the same is checked in the browser flow, which reads the
    // attribute and the pixels)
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
