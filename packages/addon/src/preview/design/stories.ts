// The only place that reaches into Storybook's story store. A design page names the stories of the
// design system whose components it uses; loading one is asynchronous, so the renderer (which is
// not) reads what has been loaded from here and asks for the rest.

/** What the renderer needs from a story: the component it is about */
export type StoryEntry =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      component: unknown;
      title: string;
      name: string;
      initialArgs: Record<string, unknown>;
      /** Storybook's description of the component's args. Anything: it is reduced where it is used */
      argTypes: unknown;
    };

interface LoadedStory {
  component?: unknown;
  title?: unknown;
  name?: unknown;
  initialArgs?: unknown;
  argTypes?: unknown;
}

interface StoryStore {
  loadStory(args: { storyId: string }): Promise<LoadedStory>;
}

function storeHandle(): StoryStore | undefined {
  const globals = window as unknown as {
    __STORYBOOK_PREVIEW__?: { storyStoreValue?: StoryStore };
    __STORYBOOK_STORY_STORE__?: StoryStore;
  };
  const candidate =
    globals.__STORYBOOK_PREVIEW__?.storyStoreValue ?? globals.__STORYBOOK_STORY_STORE__;
  return typeof candidate?.loadStory === 'function' ? candidate : undefined;
}

/** A component React can render: a function (or class), or a memo / forwardRef object */
const isComponent = (value: unknown) =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && '$$typeof' in value);

const entries = new Map<string, StoryEntry>();
const pending = new Map<string, Promise<StoryEntry>>();
const listeners = new Set<() => void>();
let version = 0;

const publish = (id: string, entry: StoryEntry) => {
  entries.set(id, entry);
  version++;
  for (const listener of listeners) listener();
  return entry;
};

export const storiesVersion = () => version;
export const subscribeStories = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const storyEntry = (id: string) => entries.get(id);

const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 200);

/** Loads a story once; asking again for one that is loading or loaded costs nothing */
export function loadStoryEntry(id: string): Promise<StoryEntry> {
  const known = entries.get(id);
  if (known && known.status !== 'loading') return Promise.resolve(known);
  const running = pending.get(id);
  if (running) return running;

  const store = storeHandle();
  // Nothing is published before this function returns: it is called while a page renders, and a
  // listener that sets state then would be a React error
  entries.set(id, { status: 'loading' });
  const task = (
    store
      ? store.loadStory({ storyId: id })
      : Promise.reject(new Error('The story store is not available'))
  )
    .then((story): StoryEntry => {
      if (!isComponent(story.component)) {
        return { status: 'error', message: 'This story does not belong to a component' };
      }
      const initialArgs =
        story.initialArgs && typeof story.initialArgs === 'object'
          ? (story.initialArgs as Record<string, unknown>)
          : {};
      return {
        status: 'ready',
        component: story.component,
        title: typeof story.title === 'string' ? story.title : id,
        name: typeof story.name === 'string' ? story.name : id,
        initialArgs,
        argTypes: story.argTypes,
      };
    })
    .catch((error): StoryEntry => ({ status: 'error', message: message(error) }))
    .then((entry) => {
      pending.delete(id);
      return publish(id, entry);
    });
  pending.set(id, task);
  return task;
}
