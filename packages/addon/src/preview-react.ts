import { addons } from 'storybook/preview-api';
import { onBeforeApply } from './preview/apply.ts';
import { setupDesignDescribe } from './preview/design/describe.ts';
import { currentDesign, DesignRoot, stampDesign, storiesOf } from './preview/design/render.ts';
import { loadStoryEntry } from './preview/design/stories.ts';
import { PARAM_KEY, type StoryEditorParameters } from './shared/protocol.ts';

// The part of the preview that renders design pages. It needs React, so it is a separate entry that
// the preset adds only for a React framework (see `previewAnnotations` in the preset).

const designOf = (parameters: Record<string, unknown> | undefined) =>
  (parameters?.[PARAM_KEY] as StoryEditorParameters | undefined)?.design;

interface StoryContext {
  id: string;
  parameters?: Record<string, unknown>;
  canvasElement?: unknown;
  args?: unknown;
}

/**
 * A story without a document is returned as it is: nothing about it changes.
 *
 * A story with one is rendered by Storybook's own render function with `DesignRoot` as its
 * component, not by returning the page from here. The project's decorators (a theme provider, a
 * router, a layout) sit between this decorator and the render function, so they wrap the page the
 * way they wrap any story. They see `args` of `{ storyId, saved, canvas, values }`, where `values` is the story's own args.
 */
export const decorators = [
  (Story: (update?: Record<string, unknown>) => unknown, context: StoryContext) => {
    const saved = designOf(context.parameters);
    if (saved === undefined) return Story();
    const canvas = context.canvasElement instanceof Element ? context.canvasElement : undefined;
    return Story({
      component: DesignRoot,
      args: { storyId: context.id, saved, canvas, values: context.args },
    });
  },
];

/** The stories a page uses are loaded before it renders, so it does not flash placeholders */
export const loaders = [
  async (context: StoryContext) => {
    const saved = designOf(context.parameters);
    if (saved === undefined) return {};
    const result = currentDesign(context.id, saved);
    if (result.ok) await Promise.all(storiesOf(result.doc).slice(0, 200).map(loadStoryEntry));
    return {};
  },
];

let ready = false;

export const beforeEach = () => {
  if (ready) return;
  ready = true;
  // The editor puts component stamps back before it looks elements up
  onBeforeApply(stampDesign);
  setupDesignDescribe(addons.getChannel());
};
