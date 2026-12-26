// Color-vision simulation (feature `cvdSimulation`, off by default): the canvas seen as a person
// with a color-vision deficiency would see it. The filter is put on the preview's iframe element
// from the manager, so the story's own document is not touched: nothing is marked, nothing is
// added to its styles, and nothing of it can reach an edit, a draft, an export or a prompt (one
// way is left to the user: a color picked from the screen with the browser's own eyedropper in a
// color field gets the color that is on the screen). A filter on the iframe also covers what a
// filter inside the page would miss or disturb: a portal in <body>, and an element with `position:
// fixed` (a filtered ancestor becomes the containing block of its fixed descendants; the iframe
// element is outside the page, so none does).

/** The id of the iframe that shows the story (Storybook's, the one the addon's toolbar belongs to) */
export const PREVIEW_IFRAME_ID = 'storybook-preview-iframe';

export const CVD_MODES = ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'] as const;
export type CvdMode = (typeof CVD_MODES)[number];

export const CVD_INFO: Record<CvdMode, { label: string; summary: string }> = {
  protanopia: {
    label: 'Protanopia (no red cones)',
    summary: 'Reds look dark and olive; red and green are hard to tell apart',
  },
  deuteranopia: {
    label: 'Deuteranopia (no green cones)',
    summary: 'Reds and greens look alike, in yellow and brown tones',
  },
  tritanopia: {
    label: 'Tritanopia (no blue cones)',
    summary: 'Blue and green look alike, and yellow and pink look alike',
  },
  achromatopsia: {
    label: 'Achromatopsia (no color)',
    summary: 'Only lightness is left: the page in grays',
  },
};

export const isCvdMode = (value: unknown): value is CvdMode =>
  typeof value === 'string' && Object.hasOwn(CVD_INFO, value);

type Matrix3 = readonly [number, number, number, number, number, number, number, number, number];

/**
 * The matrices are applied to LINEAR light (before the sRGB curve). They are those of Machado,
 * Oliveira and Fernandes, "A Physiologically-based Model for Simulation of Color
 * Vision Deficiency", 2009, severity 1.0 (full loss of one kind of cone), as the authors print them
 * on their page; that page does not say which space they are for, and they are applied here to
 * linear light, which is the SVG filter default and the usual way these matrices are applied.
 * Achromatopsia is the luminance of the Rec. 709 primaries, which is the same for the three
 * outputs. Every row sums to 1, so a gray stays the same gray, white stays white and black stays
 * black.
 * Chromium's own vision emulation in DevTools agrees on achromatopsia and on grays and gives other
 * colors on saturated hues for the three dichromacies (by up to 44 levels on the flow's swatches),
 * so it is not the reference here
 */
export const CVD_MATRICES: Record<CvdMode, Matrix3> = {
  protanopia: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
  achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
};

/**
 * The color space the filter works in. SVG filters default to linearRGB; it is written out so
 * that the page does not depend on that default. In sRGB the same numbers give other colors
 * (off by 70 to 90 levels on a saturated primary in the browser check)
 */
export const CVD_COLOR_SPACE = 'linearRGB';

export const cvdFilterId = (mode: CvdMode) => `story-editor-cvd-${mode}`;

/** The `values` of the `feColorMatrix`: three rows of the matrix with no offset, and alpha kept */
export function cvdFilterValues(mode: CvdMode): string {
  const m = CVD_MATRICES[mode];
  return [
    `${m[0]} ${m[1]} ${m[2]} 0 0`,
    `${m[3]} ${m[4]} ${m[5]} 0 0`,
    `${m[6]} ${m[7]} ${m[8]} 0 0`,
    '0 0 0 1 0',
  ].join(' ');
}

/** The one rule that puts the filter on the preview. Everything in it is a constant of this file */
export const cvdRule = (mode: CvdMode) =>
  `#${PREVIEW_IFRAME_ID} { filter: url(#${cvdFilterId(mode)}); }`;

const toLinear = (value: number) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (value: number) => {
  const v = Math.min(1, Math.max(0, value));
  return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
};

/**
 * The color that the filter gives for an sRGB color (0 to 255 a channel), worked out here with no
 * browser: sRGB to linear light, the matrix, back to sRGB, each channel kept in range. The browser
 * flow reads the pixels of flat swatches and holds them to this
 */
export function simulateColor(
  rgb: readonly [number, number, number],
  mode: CvdMode,
): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  const m = CVD_MATRICES[mode];
  return [
    fromLinear(m[0] * r + m[1] * g + m[2] * b),
    fromLinear(m[3] * r + m[4] * g + m[5] * b),
    fromLinear(m[6] * r + m[7] * g + m[8] * b),
  ];
}
