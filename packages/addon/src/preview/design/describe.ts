import type { Channel } from 'storybook/internal/channels';
import {
  type ComponentNode,
  type DesignNode,
  isStoryId,
  MAX_NODE_NAME,
  plainProps,
} from '../../shared/design.ts';
import {
  type DesignDescribed,
  type DesignDescribeRequest,
  type DesignPropsDescribed,
  type DesignPropsRequest,
  EVENTS,
} from '../../shared/protocol.ts';
import { type PropSpec, propSpecsOf } from '../../shared/props.ts';
import { loadStoryEntry } from './stories.ts';

/**
 * What goes into a document when a story of the design system is inserted: a component node with
 * the story's args as props. Only the preview can load a story, so this is where the content of an
 * insert comes from; the receiver checks it again before it uses it.
 */
export async function describeStory(
  story: string,
): Promise<{ node: DesignNode; dropped: string[] } | { error: string }> {
  if (!isStoryId(story)) return { error: 'Not a story id' };
  const entry = await loadStoryEntry(story);
  if (entry.status !== 'ready') {
    return { error: entry.status === 'error' ? entry.message : 'The story is still loading' };
  }
  const { props, dropped } = plainProps(entry.initialArgs);
  // A text `children` becomes a text node, so it can be selected and removed like any other
  const node: ComponentNode = {
    id: 'n1',
    kind: 'component',
    story,
    name: (entry.title.split('/').pop() ?? entry.title).slice(0, MAX_NODE_NAME),
  };
  if (typeof props.children === 'string') {
    node.children = [{ id: 'n2', kind: 'text', text: props.children }];
    delete props.children;
  }
  if (Object.keys(props).length > 0) node.props = props;
  return { node, dropped };
}

/** What the component of a story takes: its `argTypes`, reduced to the props a field can edit */
export async function describeProps(
  story: unknown,
): Promise<{ specs: PropSpec[] } | { error: string }> {
  if (!isStoryId(story)) return { error: 'Not a story id' };
  const entry = await loadStoryEntry(story);
  if (entry.status !== 'ready') {
    return { error: entry.status === 'error' ? entry.message : 'The story is still loading' };
  }
  return { specs: propSpecsOf(entry.argTypes, entry.initialArgs) };
}

export function setupDesignDescribe(channel: Channel) {
  channel.on(EVENTS.DESIGN_PROPS, async (request: DesignPropsRequest) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!requestId) return;
    const result = await describeProps(request.story).catch((error) => ({
      error: error instanceof Error ? error.message.slice(0, 200) : 'Failed',
    }));
    channel.emit(
      EVENTS.DESIGN_PROPS_DESCRIBED,
      ('error' in result
        ? { requestId, ok: false, error: result.error }
        : { requestId, ok: true, specs: result.specs }) satisfies DesignPropsDescribed,
    );
  });
  channel.on(EVENTS.DESIGN_DESCRIBE, async (request: DesignDescribeRequest) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!requestId) return;
    const result = await describeStory(request.story).catch((error) => ({
      error: error instanceof Error ? error.message.slice(0, 200) : 'Failed',
    }));
    channel.emit(
      EVENTS.DESIGN_DESCRIBED,
      ('error' in result
        ? { requestId, ok: false, error: result.error }
        : {
            requestId,
            ok: true,
            node: result.node,
            dropped: result.dropped,
          }) satisfies DesignDescribed,
    );
  });
}
