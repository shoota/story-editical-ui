import type { StorybookConfig } from '@storybook/react-vite';

// The Story Editor addon on shadcn/ui, a design system that is copied into the project: the
// components in `src/components/ui` are the files the shadcn CLI wrote (`components.json` says
// how), and Tailwind CSS v4 writes the classes they use.
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  // The sample site opens on the introduction, then the screens, then the components
  storySorts: [{ order: ['Introduction', 'Screens', 'shadcn'] }],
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
          // Describes the tokens of the stylesheet with what `design/shadcn.tokens.json` says
          tokensJson: true,
          // Copy the canvas as HTML with the computed styles written on it, or as a PNG
          htmlSnapshot: true,
        },
        tokensFile: 'design/shadcn.tokens.json',
      },
    },
  ],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
};

export default config;
