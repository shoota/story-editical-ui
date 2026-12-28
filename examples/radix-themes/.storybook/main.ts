import type { StorybookConfig } from '@storybook/react-vite';

// The Story Editor addon on a real design system: Radix Themes. The stories import its components
// straight from the package, so nothing of the design system is copied or wrapped here.
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: [
    {
      name: 'storybook-addon-story-editor',
      // Optional features are off until listed: this example turns the ones that fit a design system on
      options: {
        features: {
          pseudoStates: true,
          contrast: true,
          a11yOutline: true,
          cvdSimulation: true,
          redlines: true,
          tokenLint: true,
          cssCoverage: true,
          mediaEmulation: true,
          embedStory: true,
          webComponents: true,
          viewports: true,
          themeMatrix: true,
          contentStress: true,
          // Describes the tokens of the stylesheets with what `design/radix.tokens.json` says (this folder's)
          tokensJson: true,
          // Copy the canvas as HTML with the computed styles written on it, or as a PNG
          htmlSnapshot: true,
        },
        tokensFile: 'design/radix.tokens.json',
      },
    },
  ],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
};

export default config;
