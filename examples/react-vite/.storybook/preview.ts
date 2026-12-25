import type { Preview } from '@storybook/react-vite';
import '../src/tokens.css';
import '../src/utilities.css';

const preview: Preview = {
  parameters: { layout: 'centered' },
  // A theme switch for trying the tokens: it sets `data-theme` on <html>, which tokens.css reacts to
  globalTypes: {
    theme: {
      description: 'Color theme',
      toolbar: { title: 'Theme', icon: 'paintbrush', items: ['light', 'dark'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, context) => {
      document.documentElement.dataset.theme = String(context.globals.theme ?? 'light');
      return Story();
    },
  ],
};

export default preview;
