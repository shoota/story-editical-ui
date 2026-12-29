import { addons } from 'storybook/manager-api';

// The editing panel is tall, so put it on the right, and open it first: on the static site it is
// the first thing a visitor needs, and its tab is cut off when the panel is narrow
addons.setConfig({
  layout: { panelPosition: 'right', rightPanelWidth: 420 },
  selectedPanel: 'story-editor/panel',
});
