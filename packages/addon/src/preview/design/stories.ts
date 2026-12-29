// The only place that reaches into Storybook's story store. A design page names the stories of the
// design system whose components it uses; loading one is asynchronous, so the renderer (which is
// not) reads what has been loaded from here and asks for the rest.

import type { ReactNode } from 'react';
import { customElementTag } from '../../shared/design.ts';

/**
 * What the renderer needs from a story: the component it is about (a story with none can still be
 * embedded), and, for a story that is embedded, a way to call its own `render`
 */
export type StoryEntry =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      /**
       * What React renders for the story: a component, or, for a story whose `component` names a
       * custom element, the tag (a string). Undefined when the story has none: it cannot be used
       * as one, whatever it renders
       */
      component: unknown;
      title: string;
      name: string;
      initialArgs: Record<string, unknown>;
      /**
       * Counted up when a custom element is defined after the page stopped waiting for it, so that
       * the page makes the element again (a property is only set on an element made with its class)
       */
      generation?: number;
      /** Storybook's description of the component's args. Anything: it is reduced where it is used */
      argTypes: unknown;
      /**
       * The story's own `render` called with these args laid over its own. It must be called while a
       * component renders (it may use hooks). Undefined when `embedError` says why not
       */
      renderStory?: (args: Record<string, unknown>) => ReactNode;
      /** Why the story cannot be embedded */
      embedError?: string;
    };

/** Said wherever a story is used as a component and has none */
export const NO_COMPONENT = 'This story does not belong to a component';

/** Said when a node is marked as a custom element and the story's component is not one */
export const NOT_ELEMENT = 'The component of this story is not a custom element';

/** Said when a node is not marked as a custom element and the story's component is one */
export const IS_ELEMENT =
  'The component of this story is a custom element: it is used with the web components feature';

interface LoadedStory {
  component?: unknown;
  title?: unknown;
  name?: unknown;
  initialArgs?: unknown;
  argTypes?: unknown;
  parameters?: unknown;
  originalStoryFn?: unknown;
  undecoratedStoryFn?: unknown;
}

interface StoryStore {
  loadStory(args: { storyId: string }): Promise<LoadedStory>;
  getStoryContext?(story: LoadedStory, options?: { forceInitialArgs?: boolean }): unknown;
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

/**
 * What a story's `component` is taken for: a component, or the tag of a custom element (a string
 * that is a valid name for one: see `customElementTag`). A string is never a component otherwise,
 * so a story that names a plain tag (`'button'`) is still one that belongs to no component
 */
const componentOf = (value: unknown): unknown =>
  isComponent(value) ? value : customElementTag(value);

/** How long a page waits for a custom element to be defined before it shows the tag as it is */
export const DEFINE_WAIT_MS = 2000;

/**
 * Settles when the element is defined, or after `DEFINE_WAIT_MS`: an element that is defined after
 * it is shown keeps only the attributes it was given (a property is set when the element is created
 * with its class), so a page waits for the definition that a story file normally has made. The
 * tag was checked by `customElementTag`, so `whenDefined` accepts it. A late element is shown as
 * it is, not refused: a library that defines elements when they first appear would otherwise
 * never show one
 */
function whenDefined(tag: string): Promise<boolean> {
  const registry: CustomElementRegistry | undefined = window.customElements;
  if (!registry || registry.get(tag)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), DEFINE_WAIT_MS);
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    registry.whenDefined(tag).then(done, done);
  });
}

/**
 * An element that was not defined when the page stopped waiting is made again once it is: the
 * entry is published with a new `generation`, which changes the key of the element
 */
function remakeWhenDefined(id: string, tag: string) {
  window.customElements.whenDefined(tag).then(
    () => {
      const known = entries.get(id);
      if (known?.status === 'ready')
        publish(id, { ...known, generation: (known.generation ?? 0) + 1 });
    },
    () => {},
  );
}

/**
 * Whether the story is itself a design page, by the test the page decorator uses (a document
 * that is `null` is a page that shows why it is not valid). Anything in `parameters` is untrusted
 * shape
 */
const isDesignPage = (parameters: unknown) => {
  const editor = (parameters as { storyEditor?: unknown } | null | undefined)?.storyEditor;
  const design = (editor as { design?: unknown } | null | undefined)?.design;
  return design !== undefined;
};

/**
 * How a story is embedded: its own `render`, called at its initial args with the node's args laid
 * over them. Only the render runs. The story's decorators (its own and its meta's) are not applied,
 * since the page is already inside the project's, and nothing that Storybook runs around a story
 * (loaders, `play`, `beforeEach`, its own hooks such as `useArgs`) is.
 */
function embedOf(
  store: StoryStore | undefined,
  story: LoadedStory,
): Pick<Extract<StoryEntry, { status: 'ready' }>, 'renderStory' | 'embedError'> {
  // A page inside a page would be a cycle that nothing here could see (a page embedding itself)
  if (isDesignPage(story.parameters)) {
    return { embedError: 'This story is a design page, which cannot be embedded' };
  }
  const { originalStoryFn, undecoratedStoryFn } = story;
  if (typeof originalStoryFn !== 'function' || typeof undecoratedStoryFn !== 'function') {
    return {
      embedError: 'This story has no render function to call (it builds its canvas in play)',
    };
  }
  if (typeof store?.getStoryContext !== 'function') {
    return { embedError: 'The story store cannot give the context a story renders with' };
  }
  const context = store.getStoryContext.bind(store);
  // Storybook gives a story the same `args` object until they change; a render that lists it as a
  // dependency of an effect relies on that. So the merged args are one object for as long as the
  // story's own args and the node's args (an object that its caller keeps) are the same ones
  const merged = new WeakMap<object, { initial: object; args: Record<string, unknown> }>();
  return {
    renderStory: (args) => {
      const own = context(story, { forceInitialArgs: true }) as { args?: unknown };
      const initial = own.args && typeof own.args === 'object' ? own.args : {};
      let known = merged.get(args);
      // `getStoryContext` makes a new object each time, so what is compared is what is in it
      if (!known || !sameValues(known.initial, initial)) {
        known = { initial, args: { ...initial, ...args } };
        merged.set(args, known);
      }
      return (undecoratedStoryFn as (context: unknown) => ReactNode)({ ...own, args: known.args });
    },
  };
}

/** Whether two records have the same keys and the same values (`Object.is`) */
export const sameValues = (a: object, b: object) => {
  const left = Object.entries(a);
  return (
    left.length === Object.keys(b).length &&
    left.every(
      ([key, value]) =>
        Object.hasOwn(b, key) && Object.is(value, (b as Record<string, unknown>)[key]),
    )
  );
};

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

/**
 * Whether the preview can load a story now. Nothing is remembered, so a "no" does not stand for a
 * later "yes": Storybook lists a story file that was just written before the preview's import
 * function has it, and a story that is opened in that gap fails (`importers[path] is not a
 * function`) and stays failed until the preview is loaded again
 */
export async function canLoadStory(id: string): Promise<boolean> {
  const store = storeHandle();
  if (!store) return false;
  try {
    await store.loadStory({ storyId: id });
    return true;
  } catch {
    return false;
  }
}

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
    .then(async (story): Promise<StoryEntry> => {
      const initialArgs =
        story.initialArgs && typeof story.initialArgs === 'object'
          ? (story.initialArgs as Record<string, unknown>)
          : {};
      const component = componentOf(story.component);
      if (typeof component === 'string' && !(await whenDefined(component))) {
        remakeWhenDefined(id, component);
      }
      return {
        status: 'ready',
        component,
        title: typeof story.title === 'string' ? story.title : id,
        name: typeof story.name === 'string' ? story.name : id,
        initialArgs,
        argTypes: story.argTypes,
        ...embedOf(store, story),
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
