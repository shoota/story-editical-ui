import React from 'react';
import { AddonPanel } from 'storybook/internal/components';
import { addons, types } from 'storybook/manager-api';
import { CompareTool } from './manager/Compare.tsx';
import { CvdTool } from './manager/Cvd.tsx';
import { EditModeTool } from './manager/EditTool.tsx';
import { Panel } from './manager/Panel.tsx';
import { StressTool } from './manager/Stress.tsx';
import { ThemesTool } from './manager/Themes.tsx';
import { ViewportsTool } from './manager/Viewports.tsx';
import { connect } from './manager/store.ts';
import {
  ADDON_ID,
  CVD_TOOL_ID,
  EDIT_TOOL_ID,
  PANEL_ID,
  STRESS_TOOL_ID,
  THEMES_TOOL_ID,
  TOOL_ID,
  VIEWPORTS_TOOL_ID,
} from './shared/protocol.ts';

addons.register(ADDON_ID, (api) => {
  connect(addons.getChannel(), api);

  addons.add(PANEL_ID, {
    type: types.PANEL,
    title: 'Story Editor',
    match: ({ viewMode }) => viewMode === 'story',
    render: ({ active }) => (
      <AddonPanel active={Boolean(active)}>
        <Panel />
      </AddonPanel>
    ),
  });

  addons.add(EDIT_TOOL_ID, {
    type: types.TOOL,
    title: 'Edit mode',
    match: ({ viewMode }) => viewMode === 'story',
    render: () => <EditModeTool />,
  });

  addons.add(TOOL_ID, {
    type: types.TOOL,
    title: 'Compare stories side by side',
    match: ({ viewMode }) => viewMode === 'story',
    render: () => <CompareTool />,
  });

  addons.add(THEMES_TOOL_ID, {
    type: types.TOOL,
    title: 'Themes',
    match: ({ viewMode }) => viewMode === 'story',
    render: () => <ThemesTool />,
  });

  addons.add(STRESS_TOOL_ID, {
    type: types.TOOL,
    title: 'Content stress',
    match: ({ viewMode }) => viewMode === 'story',
    render: () => <StressTool />,
  });

  addons.add(CVD_TOOL_ID, {
    type: types.TOOL,
    title: 'Color vision',
    // Not for a story of a composed Storybook (`refs`): that one is shown in an iframe of its own
    // and the preview iframe that the filter is on is hidden, so the control would say that a
    // simulation is on for a canvas that is not filtered
    match: ({ viewMode, refId }) => viewMode === 'story' && !refId,
    render: () => <CvdTool />,
  });

  addons.add(VIEWPORTS_TOOL_ID, {
    type: types.TOOL,
    title: 'Viewports',
    match: ({ viewMode }) => viewMode === 'story',
    render: () => <ViewportsTool />,
  });
});
