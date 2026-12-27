// Stories for the embedStory flows: stories whose `render` shows something other than their
// `component`, so that "this block is the story's own render" can be told from "this block is the
// story's component". Used by e2e/flows/31-embed-*.js, which copy this file into
// examples/radix-themes/src/screens/ for the run and delete it again.
//
//   Compose      render: a <section class="emb-render"> with a title and a counter (a hook). The
//                meta's component (Box) renders <div class="emb-component"> for the same args.
//   TwoRoots     render: two sibling elements (.emb-a, .emb-b): only the first can carry the stamp
//   Throws       render: throws
//   NeedsContext render: reads a context that only its own decorator (a story-level one) provides
//   MetaWrapped  render: reads a context that the meta's decorator provides
//   UsesArgs     render: uses Storybook's own `useArgs` hook
//   OwnHook      render: calls useState itself, with no component in between
//   EffectArgs   render: an effect that depends on `args` and sets state (counts its renders)
//   Picky        render: throws until its `ok` arg is true
//   Multi        render: throws with a message of several lines
//   Conditional  render: shows two args, one of which Storybook lets through only in the dark theme,
//                the other one mapped (so "the story's own args" can be told from the node's)
//   BrokenPage   `design: null`, which the page decorator treats as a page (it cannot be embedded)
//   Plain        no render: the default render shows the component (so embedding gives the same as
//                using it as a component)
//   Page         a design page (it cannot be embedded)
//   Host         a design page: a component node (Plain), an embed node of Compose with props, and an
//                embed node of Compose whose title follows the page's `heading` arg
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { useArgs } from 'storybook/preview-api';

const Ctx = createContext<string | undefined>(undefined);
const MetaCtx = createContext<string | undefined>(undefined);

function Box(props: { label?: string; children?: ReactNode }) {
  // Used as a component with this label, the component itself fails (not the story's render)
  if (props.label === 'explode') throw new Error('boom from the component');
  return (
    <div className="emb-component" data-label={props.label ?? ''}>
      component {props.label ?? ''}
      {props.children}
    </div>
  );
}

function Counter({ start }: { start: number }) {
  const [count, setCount] = useState(start);
  return (
    <button type="button" className="emb-count" onClick={() => setCount(count + 1)}>
      count {count}
    </button>
  );
}

export default {
  title: 'Screens/EmbedTemp',
  component: Box,
  decorators: [
    (Story: () => ReactNode, context: { name: string }) =>
      context.name === 'Meta Wrapped' ? (
        <MetaCtx.Provider value="from the meta decorator">
          <Story />
        </MetaCtx.Provider>
      ) : (
        <Story />
      ),
  ],
};

export const Compose = {
  args: { title: 'Embedded title', start: 2 },
  argTypes: { title: { control: 'text' }, start: { control: 'number' } },
  render: (args: { title: string; start: number }) => (
    <section className="emb-render" id="emb-render">
      <h3 className="emb-title">{args.title}</h3>
      <Counter start={args.start} />
    </section>
  ),
};

export const TwoRoots = {
  render: () => (
    <>
      <p className="emb-a">first root</p>
      <p className="emb-b">second root</p>
    </>
  ),
};

export const Throws = {
  render: () => {
    throw new Error('boom from the story');
  },
};

export const NeedsContext = {
  decorators: [
    (Story: () => ReactNode) => (
      <Ctx.Provider value="from its own decorator">
        <Story />
      </Ctx.Provider>
    ),
  ],
  render: () => {
    const value = useContext(Ctx);
    if (!value) throw new Error('Needs the context its own decorator gives');
    return <p className="emb-ctx">{value}</p>;
  },
};

export const MetaWrapped = {
  name: 'Meta Wrapped',
  render: () => {
    const value = useContext(MetaCtx);
    if (!value) throw new Error('Needs the context the meta decorator gives');
    return <p className="emb-meta">{value}</p>;
  },
};

export const UsesArgs = {
  args: { label: 'with hook' },
  render: () => {
    const [args] = useArgs();
    return <p className="emb-useargs">args: {JSON.stringify(args)}</p>;
  },
};

// The render calls a hook itself (the other stories only render a component that does)
export const OwnHook = {
  render: () => {
    const [count, setCount] = useState(0);
    return (
      <button type="button" className="emb-own" onClick={() => setCount(count + 1)}>
        own {count}
      </button>
    );
  },
};

// An effect that lists `args` as a dependency and sets state: it settles only when `args` is the
// same object from one render to the next, as Storybook keeps it. Counts its renders on `window`
export const EffectArgs = {
  args: { start: 3 },
  render: (args: { start: number }) => {
    const w = window as unknown as { __embRenders?: number; __embEffects?: number };
    w.__embRenders = (w.__embRenders ?? 0) + 1;
    const [derived, setDerived] = useState({ n: 0 });
    useEffect(() => {
      w.__embEffects = (w.__embEffects ?? 0) + 1;
      setDerived({ n: args.start * 2 });
    }, [args]);
    return <p className="emb-effect">derived {derived.n}</p>;
  },
};

// Throws until its `ok` arg is true, so a failure can be followed by an edit that mends it
export const Picky = {
  render: (args: { ok?: boolean }) => {
    if (!args.ok) throw new Error('not ok yet');
    return <p className="emb-picky">ok</p>;
  },
};

export const Multi = {
  render: () => {
    throw new Error('first line\n\n    second line');
  },
};

export const Conditional = {
  args: { label: 'shown in dark', size: 'big' },
  argTypes: {
    label: { if: { global: 'appearance', eq: 'dark' } },
    size: { mapping: { big: 'BIG' } },
  },
  render: (args: { label?: string; size?: string }) => (
    <p className="emb-cond">{`${args.label ?? 'no label'} ${args.size}`}</p>
  ),
};

export const Plain = { args: { label: 'plain' } };

export const BrokenPage = { parameters: { storyEditor: { design: null } } };

export const Page = {
  parameters: { storyEditor: { design: { version: 1, nodes: [] } } },
};

export const Host = {
  args: { heading: 'From the host arg' },
  argTypes: { heading: { control: 'text' } },
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'element',
            tag: 'div',
            name: 'Page',
            children: [
              {
                id: 'n2',
                kind: 'component',
                story: 'screens-embedtemp--plain',
                name: 'Box',
                props: { label: 'as a component' },
              },
              {
                id: 'n3',
                kind: 'component',
                story: 'screens-embedtemp--compose',
                embed: true,
                name: 'Composed',
                props: { title: 'On the page', start: 5 },
              },
              {
                id: 'n6',
                kind: 'component',
                story: 'screens-embedtemp--compose',
                embed: true,
                name: 'Bound',
                props: { title: 'fallback' },
                bind: { title: 'heading' },
              },
              {
                id: 'n4',
                kind: 'element',
                tag: 'p',
                children: [{ id: 'n5', kind: 'text', text: 'after' }],
              },
            ],
          },
        ],
      },
    },
  },
};
