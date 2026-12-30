import React, { useMemo, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { addons, useStorybookApi } from 'storybook/manager-api';
import {
  canHaveChildren,
  type DesignDoc,
  type DesignNode,
  findNode,
  nodeLabel,
  nodeSelector,
} from '../shared/design.ts';
import { isContainer, type Position } from '../shared/design-ops.ts';
import { type ElementInfo, EVENTS, type NewScreenResult } from '../shared/protocol.ts';
import {
  deleteDesignNode,
  describeStory,
  insertDesignNode,
  moveDesignNode,
  rememberWrite,
  request,
  useStore,
  waitForPreview,
  waitUntil,
} from './store.ts';
import { ArgLinks } from './ArgLinks.tsx';
import { PageTools } from './PageTools.tsx';
import { PropsInspector } from './PropsInspector.tsx';
import { Details, Input, Note, Row, Section } from './ui.tsx';

interface Props {
  story: { id: string; importPath: string };
  /** The document the page shows now (the draft's, or the saved one); none when it is not a design page */
  design?: DesignDoc;
  selection?: ElementInfo;
  /** Whether there is a dev server to write files */
  serverAvailable: boolean;
}

type Status = { text: string; tone?: 'error' } | undefined;

/** Things that are not stories of the design system: plain elements to lay a screen out with */
const PRESETS: { label: string; node: DesignNode; style?: Record<string, string> }[] = [
  { label: 'Container', node: { id: 'n1', kind: 'element', tag: 'div' } },
  {
    label: 'Row',
    node: { id: 'n1', kind: 'element', tag: 'div', name: 'Row' },
    style: { display: 'flex', flexDirection: 'row', rowGap: '8px', columnGap: '8px' },
  },
  {
    label: 'Column',
    node: { id: 'n1', kind: 'element', tag: 'div', name: 'Column' },
    style: { display: 'flex', flexDirection: 'column', rowGap: '8px', columnGap: '8px' },
  },
  {
    label: 'Heading',
    node: {
      id: 'n1',
      kind: 'element',
      tag: 'h2',
      children: [{ id: 'n2', kind: 'text', text: 'Heading' }],
    },
  },
  {
    label: 'Paragraph',
    node: {
      id: 'n1',
      kind: 'element',
      tag: 'p',
      children: [{ id: 'n2', kind: 'text', text: 'Text' }],
    },
  },
  {
    label: 'Link',
    node: {
      id: 'n1',
      kind: 'element',
      tag: 'a',
      attrs: { href: '#' },
      children: [{ id: 'n2', kind: 'text', text: 'Link' }],
    },
  },
  { label: 'Divider', node: { id: 'n1', kind: 'element', tag: 'hr' } },
];

const MAX_LISTED = 80;

export function DesignSection({ story, design, selection, serverAvailable }: Props) {
  const enabled = useStore((s) => s.features.design);
  if (!enabled) return null;
  return (
    <Section>
      <h3>Design page</h3>
      {design ? (
        <Page story={story} design={design} selection={selection} />
      ) : (
        <Note>
          This story renders a component. A design page is built from components and elements
          instead. Start one below.
        </Note>
      )}
      <NewScreen story={story} serverAvailable={serverAvailable} />
    </Section>
  );
}

function Page({
  story,
  design,
  selection,
}: {
  story: Props['story'];
  design: DesignDoc;
  selection?: ElementInfo;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>();
  // Feature `embedStory`: a story from the palette goes in as it renders, not as its component
  const embedOn = useStore((s) => s.featuresKnown && s.features.embedStory);
  // Feature `webComponents`: a story whose component is a custom element can be added
  const elementOn = useStore((s) => s.featuresKnown && s.features.webComponents);
  const [embed, setEmbed] = useState(false);

  // New nodes go into the selected node when it can hold them, otherwise at the end of the page
  const selected = selection?.node ? findNode(design, selection.node) : undefined;
  // Only an element and a custom element are containers: what is put into another component is
  // passed to it as `children`, and a component that does not render them would show nothing
  const parent =
    selected && isContainer(selected) && canHaveChildren(selected) ? selected : undefined;

  const insert = async (
    make: () => Promise<{ node: unknown; dropped: string[] }>,
    style?: Record<string, string>,
  ) => {
    setBusy(true);
    setStatus(undefined);
    try {
      const { node, dropped } = await make();
      // Said here in the palette's words: the document's own refusal names a node id
      if ((node as { element?: unknown } | null)?.element === true && !elementOn) {
        throw new Error(
          'The component of this story is a custom element: turn on the "webComponents" feature (addon option "features") to use it',
        );
      }
      const result = insertDesignNode(story.id, parent?.id, node, style);
      if ('error' in result) setStatus({ text: result.error, tone: 'error' });
      else if (dropped.length > 0) {
        setStatus({ text: `Added without ${dropped.join(', ')} (not plain data)` });
      }
    } catch (error) {
      setStatus({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Note>
        {parent
          ? `New items go into ${nodeLabel(parent)}`
          : 'New items go at the end of the page. Select a container element to add into it'}
      </Note>
      <Layers story={story} design={design} selection={selection} />
      <PageTools storyId={story.id} design={design} selection={selection} />
      <PropsInspector storyId={story.id} design={design} selection={selection} />
      <ArgLinks storyId={story.id} design={design} selection={selection} />
      <Row>
        {PRESETS.map((preset) => (
          <Button
            key={preset.label}
            size="small"
            ariaLabel={false}
            disabled={busy}
            onClick={() => insert(async () => ({ node: preset.node, dropped: [] }), preset.style)}
          >
            + {preset.label}
          </Button>
        ))}
      </Row>
      {embedOn && (
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
          <input
            type="checkbox"
            checked={embed}
            onChange={(event) => setEmbed(event.target.checked)}
          />
          Embed the story as it renders (its own render, not just its component)
        </label>
      )}
      <Palette disabled={busy} onPick={(id) => insert(() => describeStory(id, embedOn && embed))} />
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </>
  );
}

/** Where a drop lands on a row: the upper quarter is before it, the lower quarter after it, the rest inside (for a container) or the nearer half */
const zoneOf = (event: React.DragEvent<HTMLElement>, container: boolean): Position => {
  const box = event.currentTarget.getBoundingClientRect();
  const at = box.height > 0 ? (event.clientY - box.top) / box.height : 0.5;
  if (container) return at < 0.25 ? 'before' : at > 0.75 ? 'after' : 'inside';
  return at < 0.5 ? 'before' : 'after';
};

function Layers({
  story,
  design,
  selection,
}: {
  story: Props['story'];
  design: DesignDoc;
  selection?: ElementInfo;
}) {
  const [dragging, setDragging] = useState<string>();
  const [over, setOver] = useState<{ id: string; position: Position }>();
  const [problem, setProblem] = useState<string>();
  const select = (id: string) =>
    addons
      .getChannel()
      .emit(EVENTS.SELECT_ELEMENT, { storyId: story.id, selector: nodeSelector(id) });

  const rows: { node: DesignNode; depth: number }[] = [];
  const visit = (nodes: DesignNode[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth });
      if (node.kind !== 'text' && node.children) visit(node.children, depth + 1);
    }
  };
  visit(design.nodes, 0);

  if (rows.length === 0) return <Note>The page is empty. Add a component below.</Note>;
  const finish = () => {
    setDragging(undefined);
    setOver(undefined);
  };
  return (
    <>
      <div role="tree" aria-label="Page layers">
        {rows.map(({ node, depth }) => {
          const mark = over?.id === node.id ? over.position : undefined;
          return (
            <Row
              key={node.id}
              role="treeitem"
              aria-selected={selection?.node === node.id}
              draggable
              onDragStart={(event: React.DragEvent) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', node.id);
                setDragging(node.id);
                setProblem(undefined);
              }}
              onDragEnd={finish}
              onDragOver={(event: React.DragEvent<HTMLElement>) => {
                if (!dragging || dragging === node.id) return;
                event.preventDefault();
                const position = zoneOf(event, isContainer(node));
                if (over?.id !== node.id || over.position !== position) {
                  setOver({ id: node.id, position });
                }
              }}
              onDragLeave={() => setOver((now) => (now?.id === node.id ? undefined : now))}
              onDrop={(event: React.DragEvent<HTMLElement>) => {
                event.preventDefault();
                if (dragging && dragging !== node.id) {
                  const position = zoneOf(event, isContainer(node));
                  setProblem(moveDesignNode(story.id, dragging, node.id, position));
                }
                finish();
              }}
              style={{
                paddingLeft: depth * 12,
                flexWrap: 'nowrap',
                borderTop: mark === 'before' ? '2px solid #1c7ed6' : '2px solid transparent',
                borderBottom: mark === 'after' ? '2px solid #1c7ed6' : '2px solid transparent',
                outline: mark === 'inside' ? '2px solid #1c7ed6' : undefined,
                opacity: dragging === node.id ? 0.5 : 1,
              }}
            >
              <button
                type="button"
                disabled={node.kind === 'text'}
                onClick={() => select(node.id)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  textAlign: 'left',
                  background: 'none',
                  border: 0,
                  color: 'inherit',
                  font: 'inherit',
                  cursor: node.kind === 'text' ? 'default' : 'pointer',
                  fontWeight: selection?.node === node.id ? 700 : 400,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {nodeLabel(node)}
                <span style={{ opacity: 0.55 }}>
                  {' '}
                  {node.kind === 'component'
                    ? node.embed
                      ? 'embed'
                      : node.element
                        ? 'element'
                        : ''
                    : node.kind}
                </span>
              </button>
              <Button
                size="small"
                variant="ghost"
                ariaLabel={`Delete ${nodeLabel(node)}`}
                onClick={() => deleteDesignNode(story.id, node.id)}
              >
                Delete
              </Button>
            </Row>
          );
        })}
      </div>
      {problem && <Note tone="error">{problem}</Note>}
    </>
  );
}

/** The stories of the design system, from Storybook's own list */
function Palette({ disabled, onPick }: { disabled: boolean; onPick: (storyId: string) => void }) {
  const api = useStorybookApi();
  const [filter, setFilter] = useState('');
  const entries = api.getIndex()?.entries;
  const groups = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const byTitle = new Map<string, { id: string; name: string }[]>();
    let listed = 0;
    for (const entry of Object.values(entries ?? {})) {
      if (entry.type !== 'story') continue;
      if (needle && !`${entry.title} ${entry.name}`.toLowerCase().includes(needle)) continue;
      if (listed++ >= MAX_LISTED) break;
      const list = byTitle.get(entry.title) ?? [];
      list.push({ id: entry.id, name: entry.name });
      byTitle.set(entry.title, list);
    }
    return [...byTitle];
  }, [entries, filter]);

  return (
    <Details open>
      <summary>Components</summary>
      <Input
        aria-label="Filter components"
        placeholder="Filter"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        style={{ width: '100%' }}
      />
      {groups.length === 0 && <Note>No stories match</Note>}
      {groups.map(([title, stories]) => (
        <div key={title}>
          <Note>{title}</Note>
          <Row>
            {stories.map((item) => (
              <Button
                key={item.id}
                size="small"
                ariaLabel={false}
                disabled={disabled}
                onClick={() => onPick(item.id)}
              >
                + {item.name}
              </Button>
            ))}
          </Row>
        </div>
      ))}
    </Details>
  );
}

function NewScreen({ story, serverAvailable }: Pick<Props, 'story' | 'serverAvailable'>) {
  const api = useStorybookApi();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>();

  const create = async () => {
    setBusy(true);
    setStatus(undefined);
    try {
      // The title is always `Screens/<Name>`, whichever file the page is written to, so a name that
      // is taken in another directory would make two stories with one id
      const id = `screens-${name.trim().toLowerCase()}--default`;
      if (api.getData(id))
        throw new Error(`A story with the id ${id} exists already. Choose another name`);
      const result = await request<NewScreenResult>(EVENTS.NEW_SCREEN_REQUEST, {
        importPath: story.importPath,
        name: name.trim(),
      });
      setStatus({ text: `Created ${result.file}` });
      setName('');
      try {
        await waitUntil(() => Boolean(api.getData(result.storyId)));
        await waitForPreview(result.storyId);
        api.selectStory(result.storyId);
      } finally {
        // Listed once the manager is on the screen (or has failed to get there): a take-back in
        // between would remove a story that the manager is about to open
        rememberWrite({
          undoId: result.undoId,
          label: `Created ${result.file}`,
          file: result.file,
          created: { storyId: result.storyId, returnTo: story.id },
        });
      }
    } catch (error) {
      setStatus({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Row>
        <Input
          aria-label="Name of the new screen"
          placeholder="Name, such as Checkout"
          value={name}
          onChange={(event) => setName(event.target.value)}
          style={{ flex: 1 }}
        />
        <Button
          size="small"
          ariaLabel={false}
          disabled={busy || !name.trim() || !serverAvailable}
          onClick={create}
        >
          New screen
        </Button>
      </Row>
      <Note>The file is written next to {story.importPath}</Note>
      {!serverAvailable && <Note tone="warning">Creating a screen requires storybook dev</Note>}
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </>
  );
}
