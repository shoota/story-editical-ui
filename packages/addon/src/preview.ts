import { addons } from 'storybook/preview-api';
import { mountStory } from './preview/apply.ts';
import { setupEditor } from './preview/editor.ts';
import { PARAM_KEY, type StoryEditorParameters } from './shared/protocol.ts';

let ready = false;

interface BeforeEachContext {
  id: string;
  canvasElement: unknown;
  parameters: Record<string, unknown>;
}

export const beforeEach = ({ id, canvasElement, parameters }: BeforeEachContext) => {
  if (!(canvasElement instanceof HTMLElement)) return;
  if (!ready) {
    ready = true;
    setupEditor(addons.getChannel());
  }
  const saved = (parameters[PARAM_KEY] as StoryEditorParameters | undefined)?.overrides ?? [];
  return mountStory(canvasElement, id, saved);
};
