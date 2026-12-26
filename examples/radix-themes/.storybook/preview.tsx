import type { Preview } from '@storybook/react-vite';
import { Theme } from '@radix-ui/themes';
import '@radix-ui/themes/styles.css';

const preview: Preview = {
  parameters: { layout: 'padded' },
  // Radix Themes reads its appearance from `Theme`, so the toolbar sets the prop
  globalTypes: {
    appearance: {
      description: 'Appearance',
      toolbar: {
        title: 'Appearance',
        icon: 'circlehollow',
        items: ['light', 'dark'],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { appearance: 'light' },
  decorators: [
    (Story, context) => (
      <Theme appearance={context.globals.appearance === 'dark' ? 'dark' : 'light'}>
        <Story />
      </Theme>
    ),
  ],
};

export default preview;
