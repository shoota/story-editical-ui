import type { StorybookConfig } from '@storybook/react-vite';

// The Story Editor addon on a real design system: Radix Themes. The stories import its components
// straight from the package, so nothing of the design system is copied or wrapped here.
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: ['storybook-addon-story-editor'],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
};

export default config;
