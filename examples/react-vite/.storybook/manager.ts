import { addons } from 'storybook/manager-api';

// 編集用のパネルは縦に長いので、右側に置く
addons.setConfig({ layout: { panelPosition: 'right', rightPanelWidth: 420 } });
