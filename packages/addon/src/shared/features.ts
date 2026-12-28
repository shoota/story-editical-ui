// Feature flags. Core features are on by default and can be switched off; optional features are
// off until the addon option `features` turns them on.

export const FEATURE_DEFS = {
  tokens: {
    core: true,
    summary:
      'Token picker (CSS custom properties) next to color, spacing, radius, shadow and font fields',
  },
  classes: {
    core: true,
    summary:
      "Class editor: add and remove an element's CSS classes, with a list of the classes the page's stylesheets define",
  },
  args: {
    core: true,
    summary:
      "Story args: a text that is an arg's value is edited through the arg (the Controls panel follows), and a design page's text or props can follow an arg",
  },
  design: {
    core: true,
    summary:
      "Design pages: build a screen from the design system's components, and start new screens (saved pages are rendered whatever this says)",
  },
  pseudoStates: {
    core: false,
    summary:
      'Force :hover, :focus, :focus-visible, :active and :disabled on the selected element, to see and style a state without the pointer or the keyboard',
  },
  contrast: {
    core: false,
    summary:
      "WCAG contrast of the story's texts against what is behind them, the ones that fail outlined on the canvas, with color tokens that would pass",
  },
  themeMatrix: {
    core: false,
    summary:
      'Show the story in every theme the style sheets define (a data-theme value or a class such as .dark) side by side',
  },
  contentStress: {
    core: false,
    summary:
      'Show the story with its text made long, empty, pseudo-localized, CJK or right-to-left side by side, to see what the layout does with it',
  },
  a11yOutline: {
    core: false,
    summary:
      'Landmarks, the heading outline, the Tab order and the accessible names of the story, drawn over the canvas, with what is missing or out of order',
  },
  cvdSimulation: {
    core: false,
    summary:
      'See the canvas as a person with protanopia, deuteranopia, tritanopia or achromatopsia would, with a filter on the preview that leaves the story itself untouched',
  },
  tokenLint: {
    core: false,
    summary:
      'Count which values of a screen are written as design tokens and which are written out, and list the written-out ones that are the very value of a token',
  },
  cssCoverage: {
    core: false,
    summary:
      "List which classes and tokens of the page's stylesheets the screen uses and which it does not, by family, to see how much of a design system a screen draws on",
  },
  mediaEmulation: {
    core: false,
    summary:
      'Emulate the preferences a user can have (dark color scheme, reduced motion, forced colors) by answering the media queries that ask, to see a screen as that user does',
  },
  embedStory: {
    core: false,
    summary:
      'Put a story on a design page as it renders (its own `render`, not just its component), so a story that composes several components, or sets up what its component needs, can be a block of a page',
  },
  webComponents: {
    core: false,
    summary:
      "Use a story whose component is a custom element (`component: 'my-button'`, as a design system built on Web Components writes it) as a component of a design page, with its props, its slots and an export that writes the tag",
  },
  tokensJson: {
    core: false,
    summary:
      'Read a Design Tokens Community Group `tokens.json` (the addon options `tokensFile` and `tokensPrefix`) to add descriptions, types and groups to the tokens the stylesheets declare, in the token picker',
  },
  redlines: {
    core: false,
    summary:
      'Show the distances in px between the selected element and the one under the pointer, drawn on the canvas, to see spacing without a ruler',
  },
  viewports: {
    core: false,
    summary:
      "Show the story at several widths side by side, with the breakpoints the page's @media and @container rules switch at",
  },
  htmlSnapshot: {
    core: false,
    summary:
      'Copy the canvas as static HTML with the computed styles written on each element, so that it looks the same with none of the stylesheets, or as a PNG',
  },
} as const satisfies Record<string, { core: boolean; summary: string }>;

export type FeatureId = keyof typeof FEATURE_DEFS;
export type Features = Record<FeatureId, boolean>;

export const defaultFeatures = (): Features =>
  Object.fromEntries(Object.entries(FEATURE_DEFS).map(([id, def]) => [id, def.core])) as Features;

/**
 * Turns the addon option `features` into the full set of flags. Anything that is not a known name
 * with a boolean value is reported in `warnings` and otherwise ignored, so a typo never silently
 * enables or disables something.
 */
export function resolveFeatures(input: unknown): { features: Features; warnings: string[] } {
  const features = defaultFeatures();
  const warnings: string[] = [];
  if (input === undefined || input === null) return { features, warnings };
  if (typeof input !== 'object' || Array.isArray(input)) {
    warnings.push('The "features" option must be an object such as { tokens: false }');
    return { features, warnings };
  }
  for (const [id, value] of Object.entries(input)) {
    if (!Object.hasOwn(FEATURE_DEFS, id)) {
      warnings.push(`Unknown feature "${id}" (known: ${Object.keys(FEATURE_DEFS).join(', ')})`);
    } else if (typeof value !== 'boolean') {
      warnings.push(`Feature "${id}" must be true or false`);
    } else {
      features[id as FeatureId] = value;
    }
  }
  if (features.tokensJson && !features.tokens) {
    warnings.push(
      'The feature "tokensJson" describes the tokens of the token picker: it does nothing while "tokens" is off',
    );
  }
  return { features, warnings };
}
