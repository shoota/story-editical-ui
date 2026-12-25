import { useSyncExternalStore } from 'react';
import type { Channel } from 'storybook/internal/channels';
import { PREVIEW_INITIALIZED } from 'storybook/internal/core-events';
import { addons, type useStorybookApi } from 'storybook/manager-api';
import { type ComponentClip, parseClip } from '../shared/component.ts';
import { defaultFeatures, type Features, resolveFeatures } from '../shared/features.ts';
import { type ClassCatalog, cleanElementClasses, parseClassCatalog } from '../shared/classes.ts';
import { parseCatalog, type TokenCatalog } from '../shared/tokens.ts';
import {
  appendNode,
  type DesignDoc,
  isNodeId,
  nodeSelector,
  parseDesign,
  removeNode,
  sanitizeDesign,
  selectorNode,
  walkNodes,
} from '../shared/design.ts';
import {
  DRAFT_KEY,
  type Draft,
  type Drafts,
  parseDrafts,
  sameDraft,
  updateOverrides,
  withoutStrayDesign,
} from '../shared/overrides.ts';
import {
  type AgentEvent,
  type CommitEdit,
  type DesignDescribed,
  type EditCommand,
  type EditPatch,
  type EditTarget,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  type OverridesStatus,
  type ServerInfo,
  PARAM_KEY,
  type PasteResult,
  type ResponsePayload,
  type StoryEditorParameters,
  type TreePayload,
} from '../shared/protocol.ts';

type StorybookApi = ReturnType<typeof useStorybookApi>;

interface AgentState {
  jobId?: string;
  running: boolean;
  lines: { kind: AgentEvent['kind']; text: string }[];
  /** The story whose draft is discarded once "Apply edits to source" succeeds. */
  discardOnDone?: string;
  /** The discarded draft, kept so it can be restored if the agent did not apply everything. */
  discarded?: { storyId: string; draft: Draft };
}

interface State {
  /** Mode for editing directly on the canvas. Mirrors the state held by the preview. */
  editMode: boolean;
  selection?: ElementInfo;
  /** Layer tree per story. A tree from another preview (e.g. a compare pane) never overwrites the one for the displayed story. */
  trees: Record<string, TreePayload>;
  /** Number of available undo and redo steps per story. */
  history: Record<string, { undo: number; redo: number }>;
  unmatched: Record<string, string[]>;
  staleText: Record<string, string[]>;
  drafts: Drafts;
  agent: AgentState;
  /** The component copied with "Copy component". It stays while the user moves to other stories. */
  clip?: ComponentClip;
  paste: { running: boolean; status?: { text: string; tone?: 'error' } };
  lastCopy?: { source: string; copy: string };
  compare?: { left: string; right: string };
  /** Which features the dev server turned on (the defaults when there is no dev server) */
  features: Features;
  /** Whether `features` is settled (the server answered, or did not). Nothing optional starts before */
  featuresKnown: boolean;
  /** Design tokens (CSS custom properties) found in the preview's stylesheets */
  tokens?: TokenCatalog;
  classes?: ClassCatalog;
}

const CLIP_KEY = 'story-editor:clip';

function readClip(): ComponentClip | undefined {
  try {
    const clip = parseClip(JSON.parse(sessionStorage.getItem(CLIP_KEY) ?? 'null'));
    return typeof clip === 'string' ? undefined : clip;
  } catch {
    return undefined;
  }
}

let state: State = {
  editMode: false,
  clip: readClip(),
  paste: { running: false },
  trees: {},
  history: {},
  unmatched: {},
  staleText: {},
  drafts: parseDrafts(sessionStorage.getItem(DRAFT_KEY)),
  agent: { running: false, lines: [] },
  features: defaultFeatures(),
  featuresKnown: false,
};

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export const getState = () => state;

export const useStore = <T>(select: (current: State) => T) =>
  useSyncExternalStore(subscribe, () => select(state));

export function writeDraft(storyId: string, draft: Draft | null) {
  const drafts = { ...state.drafts };
  if (draft) drafts[storyId] = draft;
  else delete drafts[storyId];
  // The preview iframe picks this up through the storage event. A full storage is not a reason to
  // lose the edit on screen: the draft stays in memory and the preview is told nothing new
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  } catch {
    // The edits in the manager's state are the ones that get saved
  }
  setState({ drafts });
}

// ---- Editing, undo and redo ------------------------------------------------------------------
// Only the manager writes drafts. Panel input and canvas actions both go through here and are pushed onto the history.

let api: StorybookApi | undefined;

const parametersOf = (storyId: string) =>
  api?.getParameters(storyId, PARAM_KEY) as StoryEditorParameters | undefined;

/** The document saved in the story. A document that is not valid counts as no document */
export const savedDesignOf = (storyId: string) => {
  const design = parametersOf(storyId)?.design;
  return design === undefined ? undefined : parseDesign(design);
};

/** What the story file holds */
export const savedDraftOf = (storyId: string): Draft => {
  const design = savedDesignOf(storyId);
  return { overrides: parametersOf(storyId)?.overrides ?? [], ...(design ? { design } : {}) };
};

/** The edits currently shown: the draft, or what is saved in the story if there is no draft. */
export const effective = (storyId: string): Draft => {
  const draft = state.drafts[storyId];
  if (!draft) return savedDraftOf(storyId);
  return withoutStrayDesign(draft, draft.design && savedDesignOf(storyId)) ?? savedDraftOf(storyId);
};

/** An edit never names a node that is not on the page: the node's id could come back for another */
function withoutOrphans(draft: Draft): Draft {
  if (!draft.design) return draft;
  const ids = new Set<string>();
  walkNodes(draft.design.nodes, (node) => ids.add(node.id));
  const overrides = draft.overrides.filter((override) => {
    const node = selectorNode(override.selector);
    return !node || ids.has(node);
  });
  return overrides.length === draft.overrides.length ? draft : { ...draft, overrides };
}

interface History {
  past: Draft[];
  future: Draft[];
  key?: string;
  at: number;
}
const histories = new Map<string, History>();
const MAX_HISTORY = 100;
/** Input to the same field within this interval is merged into one step. */
const COALESCE_MS = 1000;

function historyOf(storyId: string) {
  let history = histories.get(storyId);
  if (!history) histories.set(storyId, (history = { past: [], future: [], at: 0 }));
  return history;
}

const publishHistory = (storyId: string) => {
  const { past, future } = historyOf(storyId);
  setState({
    history: { ...state.history, [storyId]: { undo: past.length, redo: future.length } },
  });
};

/** If the result matches what is saved, no draft is kept. */
function setEffective(storyId: string, next: Draft) {
  writeDraft(storyId, sameDraft(next, savedDraftOf(storyId)) ? null : next);
}

export function commitList(storyId: string, next: ElementOverride[], coalesce?: string) {
  commitDraft(storyId, { ...effective(storyId), overrides: next }, coalesce);
}

/** One undo step over the overrides and the document together */
export function commitDraft(storyId: string, draft: Draft, coalesce?: string) {
  const next = withoutOrphans(draft);
  const before = effective(storyId);
  if (sameDraft(before, next)) return;
  const history = historyOf(storyId);
  const now = Date.now();
  const merge =
    coalesce !== undefined && history.key === coalesce && now - history.at < COALESCE_MS;
  if (!merge || history.past.length === 0) {
    history.past.push(before);
    if (history.past.length > MAX_HISTORY) history.past.shift();
  }
  history.future = [];
  history.key = coalesce;
  history.at = now;
  setEffective(storyId, next);
  publishHistory(storyId);
}

export function editElement(
  storyId: string,
  target: EditTarget,
  patch: EditPatch,
  coalesce?: string,
) {
  commitList(storyId, updateOverrides(effective(storyId).overrides, target, patch), coalesce);
}

export function removeOverride(storyId: string, selector: string) {
  commitList(
    storyId,
    effective(storyId).overrides.filter((override) => override.selector !== selector),
  );
}

/** Discards unsaved edits. This is pushed onto the history so it can be undone. */
export function discardDraft(storyId: string) {
  if (state.drafts[storyId]) commitDraft(storyId, savedDraftOf(storyId));
}

/** For when this story's history becomes meaningless, e.g. after its edits were moved to another story. */
export function resetHistory(storyId: string) {
  histories.delete(storyId);
  publishHistory(storyId);
}

export function undo(storyId: string) {
  const history = histories.get(storyId);
  const previous = history?.past.pop();
  if (!history || !previous) return;
  history.future.push(effective(storyId));
  history.key = undefined;
  setEffective(storyId, previous);
  publishHistory(storyId);
}

export function redo(storyId: string) {
  const history = histories.get(storyId);
  const next = history?.future.pop();
  if (!history || !next) return;
  history.past.push(effective(storyId));
  history.key = undefined;
  setEffective(storyId, next);
  publishHistory(storyId);
}

export const selectionTarget = (info: ElementInfo): EditTarget => ({
  selector: info.selector,
  tag: info.tag,
  label: info.label,
  source: info.sources[0],
});

function runCommand(command: EditCommand) {
  const storyId = api?.getCurrentStoryData()?.id;
  if (!storyId) return;
  if (command === 'undo') undo(storyId);
  else if (command === 'redo') redo(storyId);
  else if (command === 'copy') copyComponent();
  else if (command === 'paste') void pasteClip();
  else if (state.selection?.storyId === storyId) {
    const { selection } = state;
    // On a design page the element of a node is the node: deleting it takes it out of the page
    // (and can be undone), rather than hiding what it renders
    if (
      state.features.design &&
      selection.node &&
      selection.selector === nodeSelector(selection.node)
    ) {
      deleteDesignNode(storyId, selection.node);
    } else {
      editElement(storyId, selectionTarget(selection), { hidden: true });
    }
  }
}

// ---- Design pages ----------------------------------------------------------------------------

/**
 * Adds a node (from `DESIGN_DESCRIBED`, so from the preview: not trusted) as the last child of
 * `parentId`, or at the end of the page. Returns why it could not be done, if it could not
 */
export function insertDesignNode(
  storyId: string,
  parentId: string | undefined,
  candidate: unknown,
): string | undefined {
  const current = effective(storyId);
  if (!current.design) return 'This story is not a design page';
  const checked = sanitizeDesign({ version: 1, nodes: [candidate] });
  if (!checked.ok) return checked.error;
  const result = appendNode(current.design, parentId, checked.doc.nodes[0]!);
  if ('error' in result) return result.error;
  commitDraft(storyId, { ...current, design: result.doc });
  return undefined;
}

/** Takes a node out of the page with what is under it, and the edits that were made to them */
export function deleteDesignNode(storyId: string, id: string) {
  const current = effective(storyId);
  if (!current.design) return;
  const { doc, removed } = removeNode(current.design, id);
  if (removed.length === 0) return;
  const gone = new Set(removed);
  const overrides = current.overrides.filter((override) => {
    const node = selectorNode(override.selector);
    return !node || !gone.has(node);
  });
  commitDraft(storyId, { overrides, design: doc });
  // The selection may be what was deleted: an edit from it would name a node that is gone
  if (state.selection?.node && gone.has(state.selection.node)) {
    setState({ selection: undefined });
    addons.getChannel().emit(EVENTS.SELECT_ELEMENT, null);
  }
}

/** Asks the preview to describe a story of the design system as a node that can be inserted */
export function describeStory(story: string, timeoutMs = 10_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<{ node: unknown; dropped: string[] }>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.DESIGN_DESCRIBED, onAnswer);
    };
    // Anything in the preview can send this event: only the shape is trusted here
    const onAnswer = (answer: DesignDescribed) => {
      if (answer?.requestId !== requestId) return;
      done();
      if (answer.ok) {
        const dropped = Array.isArray(answer.dropped)
          ? answer.dropped.filter((name): name is string => typeof name === 'string').slice(0, 50)
          : [];
        resolve({ node: answer.node, dropped });
      } else {
        reject(new Error(typeof answer.error === 'string' ? answer.error.slice(0, 200) : 'Failed'));
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.DESIGN_DESCRIBED, onAnswer);
    channel.emit(EVENTS.DESIGN_DESCRIBE, { requestId, story });
  });
}

/** Copy the component that renders the selected element */
export function copyComponent(info: ElementInfo | undefined = state.selection) {
  const clip = info?.component;
  if (!clip) return;
  sessionStorage.setItem(CLIP_KEY, JSON.stringify(clip));
  setState({ clip, paste: { running: false } });
}

export function clearClip() {
  sessionStorage.removeItem(CLIP_KEY);
  setState({ clip: undefined, paste: { running: false } });
}

/** Add the copied component to the end of what the current story renders. Writes the story file */
export async function pasteClip() {
  const entry = api?.getCurrentStoryData();
  const { clip, paste } = state;
  if (!clip || paste.running || entry?.type !== 'story') return;
  // A design page renders its document and never calls `render`, so a paste would not show
  if (effective(entry.id).design) {
    setState({
      paste: {
        running: false,
        status: {
          text: 'A design page cannot take a pasted component. Add one from the palette instead',
          tone: 'error',
        },
      },
    });
    return;
  }
  setState({ paste: { running: true } });
  try {
    const result = await request<PasteResult>(EVENTS.PASTE_REQUEST, {
      storyId: entry.id,
      importPath: entry.importPath,
      clip,
    });
    const skipped = result.omitted.length > 0 ? ` (without ${result.omitted.join(', ')})` : '';
    setState({
      paste: {
        running: false,
        status: { text: `Pasted <${result.name}> into ${result.exportName}${skipped}` },
      },
    });
  } catch (error) {
    setState({
      paste: { running: false, status: { text: (error as Error).message, tone: 'error' } },
    });
  }
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (/^(input|textarea|select)$/i.test(target.localName) || target.isContentEditable);

export const setEditMode = (enabled: boolean) =>
  addons.getChannel().emit(EVENTS.SET_EDIT_MODE, { enabled });

export function connect(channel: Channel, storybookApi: StorybookApi) {
  api = storybookApi;
  // Key handling while the manager has focus in edit mode. Inside an input, the input's own keys take priority.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!state.editMode || isEditable(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const act = (run: () => void) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      };
      if (event.key === 'Escape') {
        act(() =>
          state.selection
            ? channel.emit(EVENTS.SELECT_ELEMENT, null)
            : channel.emit(EVENTS.SET_EDIT_MODE, { enabled: false }),
        );
      } else if (mod && key === 'z') act(() => runCommand(event.shiftKey ? 'redo' : 'undo'));
      else if (mod && key === 'y') act(() => runCommand('redo'));
      // A text selection in the panel or the sidebar keeps the browser's own copy
      else if (
        mod &&
        key === 'c' &&
        state.selection?.component &&
        !window.getSelection()?.toString()
      ) {
        act(() => runCommand('copy'));
      } else if (mod && key === 'v' && state.clip) act(() => runCommand('paste'));
      else if ((event.key === 'Delete' || event.key === 'Backspace') && state.selection) {
        act(() => runCommand('delete'));
      }
    },
    true,
  );
  channel.on(EVENTS.EDIT_MODE_CHANGED, ({ enabled }: { enabled: boolean }) =>
    setState({ editMode: enabled }),
  );
  // A reloaded preview is back to its initial state: edit mode off, nothing selected
  channel.on(PREVIEW_INITIALIZED, () => {
    setState({ editMode: false, selection: undefined });
    requestCatalogs();
  });
  // Any script in the preview can send this event, so the catalog is checked again before it is used
  channel.on(EVENTS.TOKENS, (tokens: unknown) => setState({ tokens: parseCatalog(tokens) }));
  channel.on(EVENTS.CLASSES, (classes: unknown) =>
    setState({ classes: parseClassCatalog(classes) }),
  );
  channel.on(EVENTS.EDITOR_READY, requestCatalogs);
  // What is switched on comes from the dev server. Until it has answered, or failed to (a static
  // build has no server), no optional feature starts, so a feature that is off never does any work
  request<ServerInfo>(EVENTS.SERVER_INFO_REQUEST, {}, 5000)
    .then(
      // Checked again: a response can be forged by anything that runs in the preview
      (info) =>
        setState({ features: resolveFeatures(info.features).features, featuresKnown: true }),
      () => setState({ featuresKnown: true }),
    )
    .then(requestCatalogs);
  channel.on(EVENTS.COMMIT_EDIT, ({ storyId, target, patch, coalesce }: CommitEdit) =>
    editElement(storyId, target, patch, coalesce),
  );
  channel.on(EVENTS.EDIT_COMMAND, runCommand);
  channel.on(EVENTS.TREE, (tree: TreePayload) =>
    setState({ trees: { ...state.trees, [tree.storyId]: tree } }),
  );
  channel.on(EVENTS.ELEMENT_SELECTED, (info: ElementInfo | null) =>
    setState({
      selection: info
        ? {
            ...info,
            classes: cleanElementClasses(info.classes),
            node: isNodeId(info.node) ? info.node : undefined,
          }
        : undefined,
    }),
  );
  channel.on(EVENTS.OVERRIDES_STATUS, ({ storyId, unmatched, staleText }: OverridesStatus) =>
    setState({
      unmatched: { ...state.unmatched, [storyId]: unmatched },
      staleText: { ...state.staleText, [storyId]: staleText },
    }),
  );
  channel.on(EVENTS.AGENT_EVENT, ({ jobId, kind, text }: AgentEvent) => {
    const { agent } = state;
    if (agent.jobId !== jobId) return;
    let { discarded } = agent;
    const target = agent.discardOnDone;
    if (kind === 'done' && target) {
      const draft = state.drafts[target];
      if (draft) {
        discarded = { storyId: target, draft };
        writeDraft(target, null);
      }
    }
    setState({
      agent: {
        ...agent,
        discarded,
        running: kind === 'log',
        lines: [...agent.lines, { kind, text }],
      },
    });
  });
}

/**
 * Asks the preview for the catalogs of the features that are on (design tokens, classes). Nothing
 * is asked before the dev server has said which features are on, and a feature that is off is not
 * named, so the preview does no work for it.
 */
export function requestCatalogs() {
  if (!state.featuresKnown) return;
  const { tokens, classes } = state.features;
  if (tokens || classes) addons.getChannel().emit(EVENTS.REQUEST_CATALOGS, { tokens, classes });
}

/** Asks the dev server to do something and waits for the response. */
export function request<T>(event: string, payload: object = {}, timeoutMs = 20_000): Promise<T> {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      channel.off(EVENTS.RESPONSE, onResponse);
    };
    const onResponse = (response: ResponsePayload<T>) => {
      if (response.requestId !== requestId) return;
      cleanup();
      if (response.ok) resolve(response.data);
      else reject(new Error(response.error));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('No response from the dev server'));
    }, timeoutMs);
    channel.on(EVENTS.RESPONSE, onResponse);
    channel.emit(event, { ...payload, requestId });
  });
}

export const createId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Waits for something that happens elsewhere, such as the story list picking up a new file */
export async function waitUntil(condition: () => boolean, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error('The file was updated, but the story list has not picked it up');
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
