import { useSyncExternalStore } from 'react';
import type { Channel } from 'storybook/internal/channels';
import {
  PREVIEW_INITIALIZED,
  RESET_STORY_ARGS,
  STORY_ARGS_UPDATED,
  STORY_CHANGED,
  STORY_PREPARED,
  STORY_RENDERED,
  UPDATE_STORY_ARGS,
} from 'storybook/internal/core-events';
import { addons, type useStorybookApi } from 'storybook/manager-api';
import {
  type Args,
  type ArgValue,
  isArgName,
  isArgValue,
  MAX_ARGS,
  MAX_READ_ARGS,
  sameArgs,
  sanitizeArgs,
} from '../shared/args.ts';
import { type A11yLens, type A11yReport, parseA11yReport } from '../shared/a11y.ts';
import { type ComponentClip, parseClip } from '../shared/component.ts';
import {
  type ContrastReport,
  type Level,
  MAX_CANDIDATES,
  parseContrastReport,
} from '../shared/contrast.ts';
import { type CvdMode } from '../shared/cvd.ts';
import { type CssCoverageReport, parseCssCoverageReport } from '../shared/csscoverage.ts';
import {
  type MediaEmulation,
  type MediaReport,
  normalizeMedia,
  parseMediaReport,
} from '../shared/media.ts';
import { parseSnapshot, type Snapshot } from '../shared/snapshot.ts';
import { parseTokenLintReport, type TokenLintReport } from '../shared/tokenlint.ts';
import { defaultFeatures, type Features, resolveFeatures } from '../shared/features.ts';
import { type ClassCatalog, cleanElementClasses, parseClassCatalog } from '../shared/classes.ts';
import { normalizeStates, type PseudoState } from '../shared/pseudo.ts';
import { parseCatalog, type TokenCatalog } from '../shared/tokens.ts';
import { parseTokensJson, plainText, type TokensJsonMeta } from '../shared/tokens-json.ts';
import { countOrZero, parseThemes, type Theme } from '../shared/themes.ts';
import { type Breakpoint, parseBreakpoints } from '../shared/viewports.ts';
import {
  addedEmbeds,
  appendNode,
  embedRefusal,
  type DesignDoc,
  findNode,
  isBoundValue,
  isNodeId,
  isStoryId,
  type Json,
  nodeSelector,
  parseDesign,
  propsOf,
  removeNode,
  sanitizeDesign,
  reanchorSelector,
  selectorNode,
  textOf,
  walkNodes,
} from '../shared/design.ts';
import { routeArg, routeText, writeProp } from '../shared/design-args.ts';
import { exportDesign, type ExportResult, type ImportAnswer } from '../shared/export.ts';
import { parsePropSpecs, type PropSpec } from '../shared/props.ts';
import {
  duplicateNode,
  linkProp,
  linkText,
  moveBy,
  moveRelative,
  type Position,
  renameNode,
  setSlot,
  setProp,
  setText,
  unwrapNode,
  where,
  wrapNode,
} from '../shared/design-ops.ts';
import {
  DRAFT_KEY,
  type Draft,
  type Drafts,
  isDraftKey,
  parseDrafts,
  sameDraft,
  updateOverrides,
  withoutOrphanOverrides,
  withoutStrayDesign,
} from '../shared/overrides.ts';
import {
  type A11yDone,
  type A11yRequest,
  type AgentEvent,
  type CommitEdit,
  type ContrastDone,
  type ContrastRequest,
  type CssCoverageDone,
  type CssCoverageRequest,
  type TokenLintDone,
  type TokenLintRequest,
  type DesignDescribed,
  type DesignMove,
  type DesignPropsDescribed,
  type EditCommand,
  type EditPatch,
  type EditTarget,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  type ExportHtmlDone,
  type ExportHtmlRequest,
  MAX_EXPORT_HTML,
  type SnapshotDone,
  type SnapshotRequest,
  MAX_EXPORT_STORIES,
  type OverridesStatus,
  type ServerInfo,
  PARAM_KEY,
  type PasteResult,
  type UndoResult,
  type ResponsePayload,
  type StoryEditorParameters,
  type StoryReadyDone,
  type StoryReadyRequest,
  type TreePayload,
  type ThemesDone,
  type ThemesRequest,
  type ViewportsDone,
  type ViewportsRequest,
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

/** A file the addon wrote, and what is needed to take it back (the server holds the file's content) */
export interface FileWrite {
  /** The id the server gave. The only thing the manager sends to take the write back */
  undoId: string;
  label: string;
  /** The story file, as the index gives it */
  file: string;
  at: number;
  /**
   * The edits that the write took in (they are the story's draft again once it is undone).
   * `fileBefore`: the write put them in that story's own file, and this is how the manager saw the
   * story (`fileFingerprint`) before the write: once it sees that again, it has read the old file
   */
  restore?: { storyId: string; draft: Draft; fileBefore?: string };
  /** A story the write added, and the story to be on when it goes */
  created?: { storyId: string; returnTo: string };
}
const MAX_REMEMBERED_WRITES = 8;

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
  /** The files the addon wrote in this session that can still be taken back, the last first */
  fileWrites: FileWrite[];
  /**
   * Stories whose draft came back with a take-back: until the manager has read the story file again
   * (`expected` is how it looked before the write; `left` is set once the manager has seen
   * something else), the draft must not be dropped for matching the file it still sees
   */
  restoreGuards: Record<string, { expected: string; left: boolean }>;
  /** What the last take-back said: the section that shows it is drawn again when the story changes */
  fileStatus?: { text: string; tone?: 'error' };
  undoing: boolean;
  compare?: { left: string; right: string };
  /** Which features the dev server turned on (the defaults when there is no dev server) */
  features: Features;
  /** Whether `features` is settled (the server answered, or did not). Nothing optional starts before */
  featuresKnown: boolean;
  /** The last contrast check (feature `contrast`) */
  contrast?: ContrastState;
  /** The last token lint (feature `tokenLint`) */
  tokenLint?: TokenLintState;
  /** The last coverage report (feature `cssCoverage`) */
  cssCoverage?: CssCoverageState;
  /** The last accessibility check (feature `a11yOutline`) */
  a11y?: A11yState;
  /** The color-vision simulation that is on the canvas now (feature `cvdSimulation`), if any */
  cvdMode: CvdMode | null;
  /** Whether the distances between the selected and the hovered element are on (feature `redlines`); the preview is told, and starts off */
  redlines: boolean;
  /** What the preview says it is answering the page's media queries with (feature `mediaEmulation`); the preview starts with none, so nothing is known until it answers */
  media?: MediaReport;
  /** What the manager last asked the preview for: the next ask builds on this, not on an answer that may not have come yet */
  mediaWanted?: MediaEmulation;
  /** Design tokens (CSS custom properties) found in the preview's stylesheets */
  tokens?: TokenCatalog;
  /** What the tokens file says about tokens (feature `tokensJson`), or why it could not be read, and when it was asked */
  tokensJson?: { meta?: TokensJsonMeta; error?: string; at: number };
  classes?: ClassCatalog;
}

export type ContrastState =
  | { storyId: string; level: Level; status: 'running' }
  | { storyId: string; level: Level; status: 'done' | 'stale'; report: ContrastReport }
  | { storyId: string; level: Level; status: 'error'; error: string };

export type TokenLintState =
  | { storyId: string; status: 'running' }
  | { storyId: string; status: 'done' | 'stale'; report: TokenLintReport }
  | { storyId: string; status: 'error'; error: string };

export type CssCoverageState =
  | { storyId: string; status: 'running' }
  | { storyId: string; status: 'done' | 'stale'; report: CssCoverageReport }
  | { storyId: string; status: 'error'; error: string };

export type A11yState =
  | { storyId: string; status: 'running' }
  | { storyId: string; status: 'done' | 'stale'; lens: A11yLens; report: A11yReport }
  | { storyId: string; status: 'error'; error: string };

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
  fileWrites: [],
  restoreGuards: {},
  undoing: false,
  agent: { running: false, lines: [] },
  features: defaultFeatures(),
  featuresKnown: false,
  cvdMode: null,
  redlines: false,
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
  const before = state.drafts[storyId]?.args;
  setState({
    drafts,
    ...(draft ? {} : { restoreGuards: withoutKey(state.restoreGuards, storyId) }),
  });
  // The args a draft holds are set in Storybook too, so the canvas and the Controls panel show them
  if (!sameArgs(before, draft?.args)) syncArgs(storyId, before, draft?.args);
}

// ---- Args ------------------------------------------------------------------------------------
// The args the editor sets (a text that is an arg's value, a text or a prop that follows an arg) are
// part of the draft, so they are undone with everything else. Storybook holds the values the story
// shows: the draft is pushed to it, never read back from it (an edit in the Controls panel is
// Storybook's own, until the draft is saved, which saves what Storybook shows for those names).

interface StoryData {
  id?: string;
  args?: unknown;
  initialArgs?: unknown;
  argTypes?: unknown;
}
const storyData = (storyId: string) => {
  const data = api?.getCurrentStoryData() as StoryData | undefined;
  return data?.id === storyId ? data : undefined;
};
/** The args of the story that is shown, as Storybook holds them now (only plain values) */
export const argsOf = (storyId: string): Args =>
  sanitizeArgs(storyData(storyId)?.args, MAX_READ_ARGS);
/** The args the story file gives it */
export const initialArgsOf = (storyId: string): Args =>
  sanitizeArgs(storyData(storyId)?.initialArgs, MAX_READ_ARGS);
const argTypesOf = (storyId: string) => {
  const argTypes = storyData(storyId)?.argTypes;
  return argTypes && typeof argTypes === 'object'
    ? (argTypes as Record<string, unknown>)
    : undefined;
};

/**
 * The edits of `args` that are saved: the story file holds the value, and the story shows it (a
 * value the story shows differently is still an edit, so that it gets pushed). A name the story
 * cannot show at all (a text the channel turns into something else) counts on the file alone.
 * With args switched off there is nothing to save, so what is left in a draft counts as saved
 */
export const argsSavedIn = (
  initial: Args,
  shown: Args,
  args: Args | undefined,
  enabled = true,
): Args | undefined => {
  if (!args) return undefined;
  if (!enabled) return args;
  const held = Object.entries(args).filter(
    ([name, value]) =>
      Object.hasOwn(initial, name) &&
      initial[name] === value &&
      (!Object.hasOwn(shown, name) || shown[name] === value),
  );
  return Object.fromEntries(held);
};

/** What is saved of `draft`: its overrides and document are compared as they are, its args by `argsSavedIn` */
export const savedViewOf = (storyId: string, draft: Draft): Draft => ({
  ...savedDraftOf(storyId),
  ...(draft.args
    ? {
        args: argsSavedIn(initialArgsOf(storyId), argsOf(storyId), draft.args, state.features.args),
      }
    : {}),
});

/** The draft's args with one more (or changed) name, or nothing when that would be more than a draft may hold */
const withArg = (args: Args | undefined, name: string, value: ArgValue): Args | undefined => {
  const next = { ...args, [name]: value };
  return Object.keys(next).length > MAX_ARGS ? undefined : next;
};

/**
 * The args to write to the story file for a draft: the names the editor set, with the values the
 * story shows now (an edit of one in the Controls panel since is saved too)
 */
export function argsToSave(storyId: string, draft: Draft | undefined): Args | undefined {
  if (!draft?.args || !state.features.args) return undefined;
  const shown = argsOf(storyId);
  return Object.fromEntries(
    Object.entries(draft.args).map(([name, value]) => [
      name,
      Object.hasOwn(shown, name) && isArgValue(shown[name]) ? shown[name]! : value,
    ]),
  );
}

/**
 * What has been pushed to a story's args and not been heard back as `STORY_ARGS_UPDATED` yet. The
 * story draws again after a push, and `STORY_RENDERED` comes before the update that tells the
 * manager the new values: without this the draw would push the same values again, and a value that
 * Storybook cannot hold as it is (a text that looks like a date is sent back as a date) would be
 * pushed after every draw for good
 */
const pending = new Map<string, { args: Args; at: number }>();
/** A push that was not heard back in this time is taken as lost (the story was not ready), and is pushed again */
const PENDING_MS = 3000;

function syncArgs(storyId: string, before: Args | undefined, after: Args | undefined) {
  if (!state.featuresKnown || !state.features.args) return;
  const channel = addons.getChannel();
  // A reset names the story, so it is sent even when another story is shown
  const argNames = Object.keys(before ?? {}).filter(
    (name) => !after || !Object.hasOwn(after, name),
  );
  if (argNames.length > 0) channel.emit(RESET_STORY_ARGS, { storyId, argNames });
  // A value is only pushed to the story that is shown: what it shows now is what is compared with
  if (storyData(storyId) === undefined) return;
  const current = argsOf(storyId);
  const held = pending.get(storyId);
  const waiting = held && Date.now() - held.at < PENDING_MS ? held.args : {};
  const updatedArgs = Object.fromEntries(
    Object.entries(after ?? {}).filter(
      ([name, value]) =>
        current[name] !== value && !(Object.hasOwn(waiting, name) && waiting[name] === value),
    ),
  );
  if (Object.keys(updatedArgs).length > 0) {
    pending.set(storyId, { args: { ...waiting, ...updatedArgs }, at: Date.now() });
    channel.emit(UPDATE_STORY_ARGS, { storyId, updatedArgs });
  }
}

/** After a story is shown (or a reload), the args of its draft are set again: they live in the draft, not in Storybook */
function applyDraftArgs(storyId: string) {
  const args = state.drafts[storyId]?.args;
  if (args) syncArgs(storyId, undefined, args);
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
  writeDraft(storyId, sameDraft(next, savedViewOf(storyId, next)) ? null : next);
}

export function commitList(storyId: string, next: ElementOverride[], coalesce?: string) {
  commitDraft(storyId, { ...effective(storyId), overrides: next }, coalesce);
}

/** One undo step over the overrides and the document together */
export function commitDraft(storyId: string, draft: Draft, coalesce?: string) {
  // Whatever built the draft, its args are plain values and no more than a draft may hold
  const next = withoutOrphanOverrides(
    draft.args ? { ...draft, args: sanitizeArgs(draft.args) } : draft,
  );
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
  dropStaleSelection(storyId);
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

/** Takes one arg out of the draft: Storybook goes back to the value the story file gives it */
export function removeDraftArg(storyId: string, name: string) {
  const current = effective(storyId);
  if (!current.args || !Object.hasOwn(current.args, name)) return;
  const { [name]: _, ...rest } = current.args;
  const { args: __, ...without } = current;
  commitDraft(storyId, Object.keys(rest).length > 0 ? { ...without, args: rest } : without);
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
  dropStaleSelection(storyId);
}

export function redo(storyId: string) {
  const history = histories.get(storyId);
  const next = history?.future.pop();
  if (!history || !next) return;
  history.past.push(effective(storyId));
  history.key = undefined;
  setEffective(storyId, next);
  publishHistory(storyId);
  dropStaleSelection(storyId);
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

/** What a change to the document produces: the document, the edits that go with it, what to select next */
interface DocumentChange {
  doc: DesignDoc;
  overrides?: ElementOverride[];
  /** The args of the draft after the change, when it changes them */
  args?: Args;
  /** A node id to select, `null` to select nothing, nothing to leave the selection alone */
  select?: string | null;
}

/**
 * The one place a change to a design page is committed: it checks that design pages are on, that
 * the story is one, and that the result is a valid document, and it makes the change one undo step.
 * Every structure operation goes through here, so none of them can skip a check
 */
function changeDocument(
  storyId: string,
  change: (design: DesignDoc, overrides: ElementOverride[]) => DocumentChange | { error: string },
): { error: string } | { ok: true } {
  // Until the dev server has said what is switched on, the flag is not known: nothing changes yet
  if (!state.featuresKnown) return { error: 'Waiting for the dev server' };
  if (!state.features.design) return { error: 'Design pages are turned off' };
  const current = effective(storyId);
  if (!current.design) return { error: 'This story is not a design page' };
  const result = change(current.design, current.overrides);
  if ('error' in result) return result;
  const checked = sanitizeDesign(result.doc);
  if (!checked.ok) return { error: checked.error };
  // A page keeps the embedded stories and the custom elements it has, and gets no new or changed
  // ones, while `embedStory` or `webComponents` is off (the server holds the same line for what is
  // saved)
  for (const mark of ['embed', 'element'] as const) {
    if (state.features[mark === 'embed' ? 'embedStory' : 'webComponents']) continue;
    const added = addedEmbeds(current.design, checked.doc, mark);
    if (added.length > 0) return { error: embedRefusal(added, mark) };
  }
  commitDraft(storyId, {
    ...current,
    overrides: result.overrides ?? current.overrides,
    design: checked.doc,
    ...(result.args ? { args: result.args } : {}),
  });
  if (result.select !== undefined) selectNode(storyId, result.select);
  return { ok: true };
}

/**
 * A selection on a node that is not on the page (an undo took the node away, or a document was
 * discarded) is cleared: an edit from it would name a node that is not there and be dropped
 */
function dropStaleSelection(storyId: string) {
  const selection = state.selection;
  if (!selection?.node || selection.storyId !== storyId) return;
  const design = effective(storyId).design;
  if (!design || !where(design, selection.node)) selectNode(storyId, null);
}

/** Selects a node on the canvas. A node that is new is not on the page yet: the preview keeps the selection until it is */
function selectNode(storyId: string, id: string | null) {
  const channel = addons.getChannel();
  if (id === null) {
    setState({ selection: undefined });
    channel.emit(EVENTS.SELECT_ELEMENT, null);
  } else {
    channel.emit(EVENTS.SELECT_ELEMENT, { storyId, selector: nodeSelector(id) });
  }
}

const withoutNodes = (overrides: ElementOverride[], gone: Set<string>) =>
  overrides.filter((override) => {
    const node = selectorNode(override.selector);
    return !node || !gone.has(node);
  });

/**
 * Adds a node (from `DESIGN_DESCRIBED`, so from the preview: not trusted) as the last child of
 * `parentId`, or at the end of the page. Returns the id it got, or why it could not be done
 */
export function insertDesignNode(
  storyId: string,
  parentId: string | undefined,
  candidate: unknown,
  /** Style for the new node's own element, which goes in with it as one undo step (a row, a column) */
  style?: Record<string, string>,
): { id: string } | { error: string } {
  let id = '';
  const result = changeDocument(storyId, (design, overrides) => {
    const checked = sanitizeDesign({ version: 1, nodes: [candidate] });
    if (!checked.ok) return { error: checked.error };
    const node = checked.doc.nodes[0]!;
    const appended = appendNode(design, parentId, node);
    if ('error' in appended) return appended;
    id = appended.id;
    const edit: ElementOverride[] =
      style && node.kind === 'element'
        ? [{ selector: nodeSelector(id), tag: node.tag, label: node.tag, style }]
        : [];
    return { doc: appended.doc, overrides: [...overrides, ...edit] };
  });
  return 'error' in result ? result : { id };
}

/** Takes a node out of the page with what is under it, and the edits that were made to them */
export function deleteDesignNode(storyId: string, id: string) {
  changeDocument(storyId, (design, overrides) => {
    const { doc, removed } = removeNode(design, id);
    if (removed.length === 0) return { error: 'The element no longer exists' };
    const gone = new Set(removed);
    // The selection may be what was deleted: an edit from it would name a node that is gone
    const selected = state.selection?.node;
    return {
      doc,
      overrides: withoutNodes(overrides, gone),
      ...(selected && gone.has(selected) ? { select: null } : {}),
    };
  });
}

/** Moves a node next to or into another one. Returns why it could not be done */
export function moveDesignNode(
  storyId: string,
  id: string,
  target: string,
  position: Position,
): string | undefined {
  const result = changeDocument(storyId, (design) => moveRelative(design, id, target, position));
  return 'error' in result ? result.error : undefined;
}

/** One step up or down among the siblings */
export function reorderDesignNode(storyId: string, id: string, delta: -1 | 1) {
  const result = changeDocument(storyId, (design) => moveBy(design, id, delta));
  return 'error' in result ? result.error : undefined;
}

/** A copy of a node right after it. The edits made to the original (style, classes, text) are copied to the new nodes */
export function duplicateDesignNode(storyId: string, id: string) {
  const result = changeDocument(storyId, (design, overrides) => {
    const copy = duplicateNode(design, id);
    if ('error' in copy) return copy;
    const copied = overrides.flatMap((override) => {
      const node = selectorNode(override.selector);
      const next = node && copy.ids.get(node);
      return next ? [{ ...override, selector: reanchorSelector(override.selector, next) }] : [];
    });
    return { doc: copy.doc, overrides: [...overrides, ...copied], select: copy.id };
  });
  return 'error' in result ? result.error : undefined;
}

/** Puts a container around a node and selects the container */
export function wrapDesignNode(storyId: string, id: string, tag?: string) {
  const result = changeDocument(storyId, (design) => {
    const wrapped = wrapNode(design, id, tag);
    return 'error' in wrapped ? wrapped : { doc: wrapped.doc, select: wrapped.id };
  });
  return 'error' in result ? result.error : undefined;
}

/** Takes a container away and keeps what was in it. The edits made to the container itself go with it */
export function unwrapDesignNode(storyId: string, id: string) {
  const result = changeDocument(storyId, (design, overrides) => {
    const unwrapped = unwrapNode(design, id);
    if ('error' in unwrapped) return unwrapped;
    const selected = state.selection?.node;
    return {
      doc: unwrapped.doc,
      overrides: withoutNodes(overrides, new Set([id])),
      ...(selected === id ? { select: null } : {}),
    };
  });
  return 'error' in result ? result.error : undefined;
}

/** The slot of a custom element that a node goes into (an empty name for none) */
export function setDesignNodeSlot(storyId: string, id: string, slot: string) {
  const result = changeDocument(storyId, (design) => setSlot(design, id, slot));
  return 'error' in result ? result.error : undefined;
}

/** The name a node has in the layers list */
export function renameDesignNode(storyId: string, id: string, name: string) {
  const result = changeDocument(storyId, (design) => renameNode(design, id, name));
  return 'error' in result ? result.error : undefined;
}

// ---- Text, props and the args they follow -----------------------------------------------------

const MAX_TEXT_EDIT = 2000;

/**
 * A text edit on the canvas goes to the place the text comes from when that is clear (see
 * `routeText` and `routeArg`): the document's text or prop, the arg a text or a prop follows, or the
 * arg of an ordinary story that holds the text. Anything else is an override, as it always was.
 * `patch` and `target` come from the preview, so their shape is checked first. Returns whether the
 * edit was taken
 */
function routeTextEdit(storyId: string, target: EditTarget, patch: EditPatch, coalesce?: string) {
  const text = patch?.text;
  if (!text || typeof text.value !== 'string' || typeof text.from !== 'string') return false;
  if (Object.keys(patch).length !== 1 || typeof target?.selector !== 'string') return false;
  const { value, from } = text;
  if (!value.trim() || value === from || value.length > MAX_TEXT_EDIT) return false;
  // Until the dev server has said what is switched on, the edit is an override
  if (!state.featuresKnown) return false;

  const current = effective(storyId);
  const args = argsOf(storyId);
  // The text the element had is not an override any more (its original text has changed)
  const withoutText = (list: ElementOverride[]) =>
    updateOverrides(list, target, { text: { value: from, from } });

  if (!current.design) {
    if (!state.features.args || !isArgValue(value)) return false;
    const name = routeArg(args, from, argTypesOf(storyId));
    const next = name ? withArg(current.args, name, value) : undefined;
    if (!next) return false;
    commitDraft(
      storyId,
      { ...current, overrides: withoutText(current.overrides), args: next },
      coalesce,
    );
    return true;
  }

  const route = routeText(current.design, target.selector, from, args);
  if (!route || (route.to === 'arg' && (!state.features.args || !isArgValue(value)))) return false;
  const result = changeDocument(storyId, (doc, overrides) => {
    // The text or the prop that follows an arg keeps the new value too, so the page still reads
    // right where the arg is missing
    if (route.to === 'text' || route.prop === undefined) {
      const changed = setText(doc, route.id, value);
      if ('error' in changed) return changed;
      const args = route.to === 'arg' ? withArg(current.args, route.name, value) : undefined;
      if (route.to === 'arg' && !args) return { error: 'Too many args' };
      return { doc: changed.doc, overrides: withoutText(overrides), ...(args ? { args } : {}) };
    }
    const changed = writeProp(doc, route.id, route.prop, value, current.args, state.features.args);
    if ('error' in changed) return changed;
    return {
      doc: changed.doc,
      overrides: withoutText(overrides),
      ...(changed.args ? { args: changed.args } : {}),
    };
  });
  return !('error' in result);
}

/** The value an arg starts with when a text or a prop is linked to it */
const startValue = (
  storyId: string,
  name: string,
  own: unknown,
  accepts: (value: unknown) => boolean,
) => {
  const existing = argsOf(storyId)[name];
  return existing !== undefined && accepts(existing) ? existing : own;
};

/** Makes a text of the page follow the arg `name`. An arg that exists keeps its value; a new one starts with the text */
export function linkTextToArg(storyId: string, id: string, name: string) {
  if (!state.features.args) return 'Args are turned off';
  if (!isArgName(name))
    return 'An arg name starts with a letter and has letters, digits and _ only';
  const result = changeDocument(storyId, (doc) => {
    const node = findNode(doc, id);
    if (node?.kind !== 'text') return { error: 'That is not a text' };
    const value = startValue(
      storyId,
      name,
      textOf(node, argsOf(storyId)),
      (v) => typeof v === 'string',
    );
    if (!isArgValue(value)) return { error: 'That text cannot be the value of an arg' };
    const args = withArg(effective(storyId).args, name, value);
    if (!args) return { error: `A story can have at most ${MAX_ARGS} args set here` };
    const linked = linkText(doc, id, name);
    if ('error' in linked) return linked;
    const synced = setText(linked.doc, id, value as string);
    if ('error' in synced) return synced;
    return { doc: synced.doc, args };
  });
  return 'error' in result ? result.error : undefined;
}

/** Stops a text following its arg. It keeps the text it shows now */
export function unlinkText(storyId: string, id: string) {
  const result = changeDocument(storyId, (doc) => {
    const node = findNode(doc, id);
    if (node?.kind !== 'text') return { error: 'That is not a text' };
    const shown = textOf(node, argsOf(storyId));
    const set = setText(doc, id, shown);
    if ('error' in set) return set;
    return linkText(set.doc, id, null);
  });
  return 'error' in result ? result.error : undefined;
}

/** Makes a prop of a component follow the arg `name` */
export function linkPropToArg(storyId: string, id: string, prop: string, name: string) {
  if (!state.features.args) return 'Args are turned off';
  if (!isArgName(name))
    return 'An arg name starts with a letter and has letters, digits and _ only';
  const result = changeDocument(storyId, (doc) => {
    const node = findNode(doc, id);
    if (node?.kind !== 'component') return { error: 'That is not a component' };
    const own = propsOf(node, argsOf(storyId))[prop];
    const value = startValue(storyId, name, own, (v) => isBoundValue(prop, v));
    if (!isBoundValue(prop, value)) {
      return { error: 'Only a text, a number or a yes/no value can follow an arg' };
    }
    const args = withArg(effective(storyId).args, name, value as ArgValue);
    if (!args) return { error: `A story can have at most ${MAX_ARGS} args set here` };
    const linked = linkProp(doc, id, prop, name);
    if ('error' in linked) return linked;
    const synced = setProp(linked.doc, id, prop, value as ArgValue);
    if ('error' in synced) return synced;
    return { doc: synced.doc, args };
  });
  return 'error' in result ? result.error : undefined;
}

/** Stops a prop following its arg. It keeps the value it has now */
export function unlinkProp(storyId: string, id: string, prop: string) {
  const result = changeDocument(storyId, (doc) => {
    const node = findNode(doc, id);
    if (node?.kind !== 'component') return { error: 'That is not a component' };
    const shown = propsOf(node, argsOf(storyId))[prop];
    const set = setProp(doc, id, prop, shown);
    if ('error' in set) return set;
    return linkProp(set.doc, id, prop, null);
  });
  return 'error' in result ? result.error : undefined;
}

/** Forces these pseudo-class states on the selected element (feature `pseudoStates`); an empty list takes them off */
export function setPseudoStates(states: PseudoState[]) {
  if (!state.featuresKnown || !state.features.pseudoStates) return;
  addons.getChannel().emit(EVENTS.SET_PSEUDO, { states: normalizeStates(states) });
}

/** Asks the preview to describe a story of the design system as a node that can be inserted */
export function describeStory(story: string, embed = false, timeoutMs = 10_000) {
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
    channel.emit(EVENTS.DESIGN_DESCRIBE, { requestId, story, ...(embed ? { embed: true } : {}) });
  });
}

/**
 * Asks the preview what the component of a story takes. The answer is data from the preview, so it
 * is reduced again here: it only chooses the kind of field and a few labels
 */
export function requestPropSpecs(story: string, timeoutMs = 10_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  let cancel = () => {};
  const answer = new Promise<PropSpec[]>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.DESIGN_PROPS_DESCRIBED, onAnswer);
    };
    const onAnswer = (message: DesignPropsDescribed) => {
      if (message?.requestId !== requestId) return;
      done();
      try {
        if (message.ok) resolve(parsePropSpecs(message.specs));
        else {
          reject(
            new Error(typeof message.error === 'string' ? message.error.slice(0, 200) : 'Failed'),
          );
        }
      } catch {
        reject(new Error('The answer could not be read'));
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    cancel = done;
    channel.on(EVENTS.DESIGN_PROPS_DESCRIBED, onAnswer);
    channel.emit(EVENTS.DESIGN_PROPS, { requestId, story });
  });
  return { answer, cancel: () => cancel() };
}

/** The code of a design page and what could not be put in it (roadmap M6a) */
export async function exportPage(
  storyId: string,
  name: string,
  importPathOf: (storyId: string) => string | undefined,
): Promise<ExportResult> {
  if (!state.featuresKnown || !state.features.design) {
    throw new Error('Design pages are turned off');
  }
  // What the page is now, read before the server is asked, so that the code is of one moment
  const { design, overrides } = effective(storyId);
  const args = argsOf(storyId);
  if (!design) throw new Error('This story is not a design page');
  const stories: { storyId: string; importPath: string }[] = [];
  const seen = new Set<string>();
  walkNodes(design.nodes, (node) => {
    // An embedded story renders by its own function, not as a tag: there is no import to ask for
    if (node.kind !== 'component' || node.embed || seen.has(node.story)) return;
    seen.add(node.story);
    const importPath = importPathOf(node.story);
    if (importPath) stories.push({ storyId: node.story, importPath });
  });
  const target = importPathOf(storyId);
  if (!target) throw new Error('The story file of this page is not known');
  // A page can use more stories than the server reads at a time
  const imports: Record<string, ImportAnswer> = {};
  for (let from = 0; from < stories.length; from += MAX_EXPORT_STORIES) {
    const answers = await request<Record<string, ImportAnswer>>(EVENTS.EXPORT_IMPORTS_REQUEST, {
      target,
      stories: stories.slice(from, from + MAX_EXPORT_STORIES),
    });
    // Copied by own keys (an answer is data from the server, and is checked where it is printed)
    for (const [id, answer] of Object.entries(answers ?? {})) {
      if (isStoryId(id)) imports[id] = answer;
    }
  }
  return exportDesign({ doc: design, args, overrides, imports, name });
}

/** The HTML of what a story renders now, from the preview */
export function requestHtml(storyId: string, timeoutMs = 10_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<string>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.EXPORT_HTML_DONE, onAnswer);
    };
    const onAnswer = (message: ExportHtmlDone) => {
      if (message?.requestId !== requestId) return;
      done();
      if (
        message.ok &&
        typeof message.html === 'string' &&
        message.html.length <= MAX_EXPORT_HTML
      ) {
        resolve(message.html);
      } else {
        reject(
          new Error(
            !message.ok && typeof message.error === 'string'
              ? message.error.slice(0, 200)
              : 'The answer could not be read',
          ),
        );
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.EXPORT_HTML_DONE, onAnswer);
    channel.emit(EVENTS.EXPORT_HTML, { requestId, storyId } satisfies ExportHtmlRequest);
  });
}

/**
 * The markup of what a story renders now with its styles written on it, from the preview (feature
 * `htmlSnapshot`). Nothing is asked while the feature is off. The answer is checked here, and it is
 * text from then on: the preview is page code
 */
export function requestSnapshot(storyId: string, timeoutMs = 20_000) {
  if (!state.featuresKnown || !state.features.htmlSnapshot) {
    return Promise.reject(new Error('Snapshots are turned off (addon option "features")'));
  }
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<Snapshot>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.SNAPSHOT_DONE, onAnswer);
    };
    const onAnswer = (message: SnapshotDone) => {
      if (message?.requestId !== requestId) return;
      done();
      try {
        resolve(parseSnapshot(message));
      } catch (error) {
        reject(error);
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.SNAPSHOT_DONE, onAnswer);
    channel.emit(EVENTS.SNAPSHOT, { requestId, storyId } satisfies SnapshotRequest);
  });
}

/** The texts of a story against what is behind them, from the preview. The answer is checked here: the preview is page code */
export function requestContrast(
  storyId: string,
  level: Level,
  tokens: string[],
  timeoutMs = 15_000,
) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<ContrastReport>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.CONTRAST_DONE, onAnswer);
    };
    const onAnswer = (message: ContrastDone) => {
      if (message?.requestId !== requestId) return;
      done();
      if (message.ok) {
        const report = parseContrastReport(message.report);
        if (report && report.storyId === storyId && report.level === level) resolve(report);
        else reject(new Error('The answer could not be read'));
      } else {
        reject(
          new Error(
            typeof message.error === 'string'
              ? message.error.slice(0, 200)
              : 'The answer could not be read',
          ),
        );
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.CONTRAST_DONE, onAnswer);
    channel.emit(EVENTS.CONTRAST, { requestId, storyId, level, tokens } satisfies ContrastRequest);
  });
}

/** Which values of a story are written as tokens and which are written out, from the preview. The answer is checked here: the preview is page code */
export function requestTokenLint(storyId: string, timeoutMs = 15_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<TokenLintReport>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.TOKENLINT_DONE, onAnswer);
    };
    const onAnswer = (message: TokenLintDone) => {
      if (message?.requestId !== requestId) return;
      done();
      if (message.ok) {
        const report = parseTokenLintReport(message.report);
        if (report && report.storyId === storyId) resolve(report);
        else reject(new Error('The answer could not be read'));
      } else {
        reject(
          new Error(
            typeof message.error === 'string'
              ? message.error.slice(0, 200)
              : 'The answer could not be read',
          ),
        );
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.TOKENLINT_DONE, onAnswer);
    channel.emit(EVENTS.TOKENLINT, { requestId, storyId } satisfies TokenLintRequest);
  });
}

/** Which classes and tokens a story uses, from the preview. The answer is checked here: the preview is page code */
export function requestCssCoverage(storyId: string, timeoutMs = 15_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<CssCoverageReport>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.CSSCOVERAGE_DONE, onAnswer);
    };
    const onAnswer = (message: CssCoverageDone) => {
      if (message?.requestId !== requestId) return;
      done();
      if (message.ok) {
        const report = parseCssCoverageReport(message.report);
        if (report && report.storyId === storyId) resolve(report);
        else reject(new Error('The answer could not be read'));
      } else {
        reject(
          new Error(
            typeof message.error === 'string'
              ? message.error.slice(0, 200)
              : 'The answer could not be read',
          ),
        );
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.CSSCOVERAGE_DONE, onAnswer);
    channel.emit(EVENTS.CSSCOVERAGE, { requestId, storyId } satisfies CssCoverageRequest);
  });
}

/** The landmarks, headings, Tab order and names of a story, from the preview. The answer is checked here: the preview is page code */
export function requestA11y(storyId: string, timeoutMs = 15_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<A11yReport>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.A11Y_DONE, onAnswer);
    };
    const onAnswer = (message: A11yDone) => {
      if (message?.requestId !== requestId) return;
      done();
      if (message.ok) {
        const report = parseA11yReport(message.report, storyId);
        if (report) resolve(report);
        else reject(new Error('The answer could not be read'));
      } else {
        reject(
          new Error(
            typeof message.error === 'string'
              ? message.error.slice(0, 200)
              : 'The answer could not be read',
          ),
        );
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.A11Y_DONE, onAnswer);
    channel.emit(EVENTS.A11Y, { requestId, storyId } satisfies A11yRequest);
  });
}

/** The breakpoints of the preview's stylesheets. The answer is checked here: the preview is page code */
export function requestViewports(storyId: string, timeoutMs = 10_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<{ breakpoints: Breakpoint[]; unreadable: number }>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.VIEWPORTS_DONE, onAnswer);
    };
    const onAnswer = (message: ViewportsDone) => {
      if (message?.requestId !== requestId) return;
      done();
      const breakpoints = message.ok ? parseBreakpoints(message.breakpoints) : undefined;
      if (breakpoints) {
        const { unreadable } = message;
        resolve({
          breakpoints,
          unreadable:
            typeof unreadable === 'number' &&
            Number.isInteger(unreadable) &&
            unreadable >= 0 &&
            unreadable <= 1_000_000
              ? unreadable
              : 0,
        });
      } else {
        reject(
          new Error(
            !message.ok && typeof message.error === 'string'
              ? message.error.slice(0, 200)
              : 'The answer could not be read',
          ),
        );
      }
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('No answer from the preview'));
    }, timeoutMs);
    channel.on(EVENTS.VIEWPORTS_DONE, onAnswer);
    channel.emit(EVENTS.VIEWPORTS, { requestId, storyId } satisfies ViewportsRequest);
  });
}

/** The themes of the preview's stylesheets. The answer is checked here: the preview is page code */
export function requestThemes(storyId: string, timeoutMs = 10_000) {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise<{ themes: Theme[]; preferenceRules: number; unreadable: number }>(
    (resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        channel.off(EVENTS.THEMES_DONE, onAnswer);
      };
      const onAnswer = (message: ThemesDone) => {
        if (message?.requestId !== requestId) return;
        done();
        const themes = message.ok ? parseThemes(message.themes) : undefined;
        if (themes) {
          resolve({
            themes,
            preferenceRules: countOrZero(message.preferenceRules),
            unreadable: countOrZero(message.unreadable),
          });
        } else {
          reject(
            new Error(
              !message.ok && typeof message.error === 'string'
                ? message.error.slice(0, 200)
                : 'The answer could not be read',
            ),
          );
        }
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error('No answer from the preview'));
      }, timeoutMs);
      channel.on(EVENTS.THEMES_DONE, onAnswer);
      channel.emit(EVENTS.THEMES, { requestId, storyId } satisfies ThemesRequest);
    },
  );
}

let contrastRun = 0;

/** Checks the contrast of a story and keeps the answer in the store. Does nothing while the feature is off */
export async function runContrast(storyId: string, level: Level) {
  if (!state.featuresKnown || !state.features.contrast) return;
  const run = ++contrastRun;
  setState({ contrast: { storyId, level, status: 'running' } });
  // The color tokens the catalog found: what a failing text can be given instead
  const tokens = (state.tokens?.tokens ?? [])
    .filter((token) => token.type === 'color')
    .map((token) => token.name)
    .slice(0, MAX_CANDIDATES);
  try {
    const report = await requestContrast(storyId, level, tokens);
    if (run === contrastRun) setState({ contrast: { storyId, level, status: 'done', report } });
  } catch (error) {
    if (run !== contrastRun) return;
    const text = error instanceof Error ? error.message : 'Failed';
    setState({ contrast: { storyId, level, status: 'error', error: text } });
  }
}

/** Forgets the last check and takes its outlines off the canvas */
export function clearContrast() {
  contrastRun++;
  if (!state.contrast) return;
  addons.getChannel().emit(EVENTS.CONTRAST_CLEAR);
  setState({ contrast: undefined });
}

let tokenLintRun = 0;

/** Reads a story's tokens against its written-out values and keeps the answer in the store. Does nothing while the feature is off */
export async function runTokenLint(storyId: string) {
  if (!state.featuresKnown || !state.features.tokenLint) return;
  const run = ++tokenLintRun;
  setState({ tokenLint: { storyId, status: 'running' } });
  try {
    const report = await requestTokenLint(storyId);
    if (run === tokenLintRun) setState({ tokenLint: { storyId, status: 'done', report } });
  } catch (error) {
    if (run !== tokenLintRun) return;
    const text = error instanceof Error ? error.message : 'Failed';
    setState({ tokenLint: { storyId, status: 'error', error: text } });
  }
}

/** Forgets the last token lint and tells the preview to stop watching the page for it */
export function clearTokenLint() {
  tokenLintRun++;
  if (!state.tokenLint) return;
  addons.getChannel().emit(EVENTS.TOKENLINT_CLEAR);
  setState({ tokenLint: undefined });
}

let cssCoverageRun = 0;

/** Reads which classes and tokens a story uses and keeps the answer in the store. Does nothing while the feature is off */
export async function runCssCoverage(storyId: string) {
  if (!state.featuresKnown || !state.features.cssCoverage) return;
  const run = ++cssCoverageRun;
  setState({ cssCoverage: { storyId, status: 'running' } });
  try {
    const report = await requestCssCoverage(storyId);
    if (run === cssCoverageRun) setState({ cssCoverage: { storyId, status: 'done', report } });
  } catch (error) {
    if (run !== cssCoverageRun) return;
    const text = error instanceof Error ? error.message : 'Failed';
    setState({ cssCoverage: { storyId, status: 'error', error: text } });
  }
}

/** Forgets the last coverage report and tells the preview to stop watching the page for it */
export function clearCssCoverage() {
  cssCoverageRun++;
  if (!state.cssCoverage) return;
  addons.getChannel().emit(EVENTS.CSSCOVERAGE_CLEAR);
  setState({ cssCoverage: undefined });
}

let a11yRun = 0;

/** Checks the accessibility of a story and keeps the answer in the store. Does nothing while the feature is off */
export async function runA11y(storyId: string) {
  if (!state.featuresKnown || !state.features.a11yOutline) return;
  const run = ++a11yRun;
  setState({ a11y: { storyId, status: 'running' } });
  try {
    const report = await requestA11y(storyId);
    // The preview draws the landmarks first
    if (run === a11yRun) setState({ a11y: { storyId, status: 'done', lens: 'landmarks', report } });
  } catch (error) {
    if (run !== a11yRun) return;
    const text = error instanceof Error ? error.message : 'Failed';
    setState({ a11y: { storyId, status: 'error', error: text } });
  }
}

/** Draws another lens of the last check on the canvas */
export function showA11yLens(lens: A11yLens) {
  const current = state.a11y;
  // A result that went stale has nothing on the canvas any more
  if (current?.status !== 'done') return;
  addons.getChannel().emit(EVENTS.A11Y_LENS, { lens });
  setState({ a11y: { ...current, lens } });
}

/** Forgets the last check and takes its labels off the canvas */
export function clearA11y() {
  a11yRun++;
  if (!state.a11y) return;
  addons.getChannel().emit(EVENTS.A11Y_CLEAR);
  setState({ a11y: undefined });
}

/**
 * Sets one prop of a component node of the page (`undefined` takes it off, so the component's own
 * default applies). A prop that follows an arg changes the arg as well. Returns why it could not
 */
export function editProp(storyId: string, id: string, prop: string, value: Json | undefined) {
  const result = changeDocument(storyId, (doc) => {
    const written = writeProp(doc, id, prop, value, effective(storyId).args, state.features.args);
    if ('error' in written) return written;
    return { doc: written.doc, ...(written.args ? { args: written.args } : {}) };
  });
  return 'error' in result ? result.error : undefined;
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
    rememberWrite({
      undoId: result.undoId,
      label: `Paste of <${result.name}> in ${result.exportName}`,
      file: entry.importPath,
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

/** A key pressed inside a modal view (the viewports view, Compare) is that view's own: edit mode does not take it */
const inModal = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[aria-modal="true"]') !== null;

/** Whether the story's args differ from the ones it starts with: a value changed in Controls, or by an edit that follows an arg */
export const argsChanged = (storyId: string) => !sameArgs(initialArgsOf(storyId), argsOf(storyId));

export const setCvdMode = (mode: CvdMode | null) => setState({ cvdMode: mode });

/** Turns the distances between the selected and the hovered element on or off (feature `redlines`) */
export function setRedlines(enabled: boolean) {
  if (!state.featuresKnown || !state.features.redlines) return;
  setState({ redlines: enabled });
  addons.getChannel().emit(EVENTS.SET_REDLINES, { enabled });
}

/** Asks the preview to answer the media queries that ask about preferences as `emulation` says; an empty one ends it (feature `mediaEmulation`) */
export function setMedia(emulation: MediaEmulation) {
  if (!state.featuresKnown || !state.features.mediaEmulation) return;
  const wanted = normalizeMedia(emulation);
  setState({ mediaWanted: wanted });
  addons.getChannel().emit(EVENTS.SET_MEDIA, wanted);
}

export const setEditMode = (enabled: boolean) =>
  addons.getChannel().emit(EVENTS.SET_EDIT_MODE, { enabled });

export function connect(channel: Channel, storybookApi: StorybookApi) {
  api = storybookApi;
  // Key handling while the manager has focus in edit mode. Inside an input, the input's own keys take priority.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!state.editMode || isEditable(event.target) || inModal(event.target)) return;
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
    pending.clear();
    // A check that is still waiting for its answer will not get one from the page that was
    contrastRun++;
    a11yRun++;
    tokenLintRun++;
    cssCoverageRun++;
    // The preview starts without distances, so the switch does too
    setState({
      editMode: false,
      selection: undefined,
      contrast: undefined,
      tokenLint: undefined,
      cssCoverage: undefined,
      a11y: undefined,
      redlines: false,
      // The preview starts with the browser's own preferences
      media: undefined,
      mediaWanted: undefined,
    });
    requestCatalogs();
    // A section that opened before the preview was ready asked for nothing that was heard
    if (state.featuresKnown && state.features.mediaEmulation) setMedia({});
  });
  // Any script in the preview can send this event, so the catalog is checked again before it is used
  channel.on(EVENTS.TOKENS, (tokens: unknown) => setState({ tokens: parseCatalog(tokens) }));
  // The preview says that the page changed since a check: its outlines are gone, and what it said may not hold
  channel.on(EVENTS.CONTRAST_STALE, (message: { storyId?: unknown } | null) => {
    const current = state.contrast;
    if (current?.status === 'done' && message?.storyId === current.storyId) {
      setState({ contrast: { ...current, status: 'stale' } });
    }
  });
  channel.on(EVENTS.TOKENLINT_STALE, (message: { storyId?: unknown } | null) => {
    const current = state.tokenLint;
    if (current?.status === 'done' && message?.storyId === current.storyId) {
      setState({ tokenLint: { ...current, status: 'stale' } });
    }
  });
  // Any script in the preview can send this event, so the report is rebuilt field by field
  channel.on(EVENTS.MEDIA_APPLIED, (message: unknown) => {
    const report = parseMediaReport(message);
    if (report) setState({ media: report });
  });
  channel.on(EVENTS.CSSCOVERAGE_STALE, (message: { storyId?: unknown } | null) => {
    const current = state.cssCoverage;
    if (current?.status === 'done' && message?.storyId === current.storyId) {
      setState({ cssCoverage: { ...current, status: 'stale' } });
    }
  });
  channel.on(EVENTS.A11Y_STALE, (message: { storyId?: unknown } | null) => {
    const current = state.a11y;
    if (current?.status === 'done' && message?.storyId === current.storyId) {
      setState({ a11y: { ...current, status: 'stale' } });
    }
  });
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
    .then(() => {
      requestCatalogs();
      const id = api?.getCurrentStoryData()?.id;
      if (id) applyDraftArgs(id);
    });
  channel.on(EVENTS.COMMIT_EDIT, ({ storyId, target, patch, coalesce }: CommitEdit) => {
    // The id is a key of the drafts, so it must be one (not `__proto__`)
    if (!isDraftKey(storyId)) return;
    if (!routeTextEdit(storyId, target, patch, coalesce))
      editElement(storyId, target, patch, coalesce);
  });
  // The args the editor set follow an edit in the Controls panel, so a reload or a save does not
  // bring back the value the editor had. Only names the draft already holds are followed, and
  // only plain values: anything in the preview can send this event
  channel.on(STORY_ARGS_UPDATED, (event: unknown) => {
    const { storyId, args } = (event ?? {}) as { storyId?: unknown; args?: unknown };
    if (typeof storyId !== 'string' || !isDraftKey(storyId)) return;
    // What was pushed has been heard back, so the story shows what it shows now
    pending.delete(storyId);
    if (!state.features.args) return;
    const draft = state.drafts[storyId];
    if (!draft?.args) return;
    const shown = sanitizeArgs(args, MAX_READ_ARGS);
    const next = { ...draft.args };
    let changed = false;
    for (const name of Object.keys(next)) {
      if (Object.hasOwn(shown, name) && shown[name] !== next[name]) {
        next[name] = shown[name]!;
        changed = true;
      }
    }
    if (changed) writeDraft(storyId, { ...draft, args: next });
  });
  channel.on(STORY_CHANGED, () => pending.clear());
  // A push made before the story was ready may have been lost: the story starts again from its own args
  channel.on(STORY_PREPARED, () => pending.clear());
  // A story was drawn: the args of its draft are put back (after a reload, or a change of story)
  channel.on(STORY_RENDERED, (id: unknown) => {
    if (typeof id === 'string' && id === api?.getCurrentStoryData()?.id) applyDraftArgs(id);
  });
  channel.on(EVENTS.EDIT_COMMAND, runCommand);
  // A drag on the canvas. Anything in the preview can send this, so only a well-formed request for
  // the story that is shown is acted on, and the document operation checks the rest
  channel.on(EVENTS.DESIGN_MOVE, (move: unknown) => {
    if (!move || typeof move !== 'object') return;
    const { storyId, id, target, position } = move as Partial<DesignMove>;
    if (typeof storyId !== 'string' || storyId !== api?.getCurrentStoryData()?.id) return;
    if (!isNodeId(id) || !isNodeId(target)) return;
    if (position !== 'before' && position !== 'after' && position !== 'inside') return;
    moveDesignNode(storyId, id, target, position);
  });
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
            // The preview is the page's code: only the known names, and none when the feature is off
            pseudo: state.features.pseudoStates ? normalizeStates(info.pseudo) : undefined,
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

let tokensJsonRun: Promise<void> | undefined;

/**
 * Asks the dev server what the tokens file says (feature `tokensJson`). Every token field has a
 * picker, so a page asks many times: one request is in flight at a time and an answer younger than
 * `maxAgeMs` is used again. The file is read at each request, so a change of it shows the next time a
 * picker opens. Nothing is asked before the dev server has said the feature is on (so a static
 * build asks nothing), and the answer is checked again here before it is kept
 */
export function requestTokensJson(maxAgeMs = 2_000): Promise<void> {
  if (!state.featuresKnown || !state.features.tokens || !state.features.tokensJson) {
    return Promise.resolve();
  }
  if (tokensJsonRun) return tokensJsonRun;
  const at = state.tokensJson?.at;
  if (at !== undefined && Date.now() - at < maxAgeMs) return Promise.resolve();
  const run = request<unknown>(EVENTS.TOKENS_JSON_REQUEST, {}, 10_000)
    .then(
      (data) => {
        const meta = parseTokensJson(data);
        setState({
          tokensJson: meta
            ? { meta, at: Date.now() }
            : { error: 'The answer could not be read', at: Date.now() },
        });
      },
      (error) => {
        const text = error instanceof Error ? plainText(error.message, 200) : undefined;
        setState({ tokensJson: { error: text ?? 'Failed', at: Date.now() } });
      },
    )
    .finally(() => {
      tokensJsonRun = undefined;
    });
  tokensJsonRun = run;
  return run;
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
      // Any script in the preview can send this event: an error that is not text is not turned into one
      else reject(new Error(typeof response.error === 'string' ? response.error : 'Failed'));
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

/** Asks the preview whether it can load a story now; no answer in time is a "no" */
function askStoryReady(storyId: string, timeoutMs: number): Promise<boolean> {
  const channel = addons.getChannel();
  const requestId = createId();
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      channel.off(EVENTS.STORY_READY_DONE, onAnswer);
      resolve(ok);
    };
    const onAnswer = (message: StoryReadyDone) => {
      if (message?.requestId === requestId) done(message.ok === true);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    channel.on(EVENTS.STORY_READY_DONE, onAnswer);
    channel.emit(EVENTS.STORY_READY, { requestId, story: storyId } satisfies StoryReadyRequest);
  });
}

/** How long the preview is given to learn of a story file that was just written, before it is loaded again */
export const PREVIEW_CATCH_UP_MS = 4000;

/**
 * Waits until the preview can load a story, for a story that is in a file that was just created.
 * The manager lists such a story before the preview's import function has the file, and a story
 * that is opened in that gap fails (`importers[path] is not a function`) and stays failed. In
 * Chromium the preview catches up within a fraction of a second; where it does not (it did not in
 * a third of the tries in WebKit, and in two of ten in Chromium), loading the preview again is
 * what makes it have the file. Resolves in any case: a story that fails for its own reasons is
 * opened and shows its error
 */
export async function waitForPreview(storyId: string): Promise<'ready' | 'reloaded' | 'unknown'> {
  const deadline = Date.now() + PREVIEW_CATCH_UP_MS;
  do {
    if (await askStoryReady(storyId, 1500)) return 'ready';
    await new Promise((resolve) => setTimeout(resolve, 250));
  } while (Date.now() < deadline);
  const frame = document.getElementById('storybook-preview-iframe');
  const target = frame instanceof HTMLIFrameElement ? frame.contentWindow : null;
  if (!target) return 'unknown';
  // The preview says so when it is set up again, and the story is opened after that: an
  // event sent while it loads is lost
  const channel = addons.getChannel();
  const back = new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      channel.off(EVENTS.EDITOR_READY, done);
      resolve();
    };
    const timer = setTimeout(done, 10_000);
    channel.on(EVENTS.EDITOR_READY, done);
  });
  try {
    target.location.reload();
  } catch {
    return 'unknown';
  }
  await back;
  return 'reloaded';
}

// ---- Taking a file write back ----------------------------------------------------------------

const withoutKey = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _gone, ...rest } = record;
  return rest;
};

/**
 * Keeps a write that the server can take back. Nothing is kept without an id, and nothing from an
 * answer that is not shaped like one (the preview can send the manager's answers too)
 */
export function rememberWrite(write: Omit<FileWrite, 'at' | 'undoId'> & { undoId?: unknown }) {
  const { undoId, ...rest } = write;
  if (typeof undoId !== 'string' || !undoId || undoId.length > 200) return;
  if (typeof rest.file !== 'string' || rest.file.length > 400) return;
  if (typeof rest.label !== 'string' || rest.label.length > 400) return;
  if (rest.restore && !isDraftKey(rest.restore.storyId)) return;
  if (rest.created && !(isDraftKey(rest.created.storyId) && isDraftKey(rest.created.returnTo))) {
    return;
  }
  const kept: FileWrite = { ...rest, undoId, at: Date.now() };
  setState({
    fileWrites: [kept, ...state.fileWrites.filter((w) => w.undoId !== undoId)].slice(
      0,
      MAX_REMEMBERED_WRITES,
    ),
    fileStatus: undefined,
  });
}

/**
 * What the manager knows of a story file's content: it changes when the manager has read the file
 * again (the story's saved parameters, and the args its file gives it while it is the story shown)
 */
export function fileFingerprint(storyId: string) {
  try {
    return JSON.stringify([parametersOf(storyId), storyData(storyId)?.initialArgs]);
  } catch {
    return '';
  }
}

/** How long a draft that came back is kept from being dropped while the file is not read again */
export const RESTORE_GUARD_MS = 10_000;

export function releaseRestoreGuard(storyId: string) {
  if (state.restoreGuards[storyId]) {
    setState({ restoreGuards: withoutKey(state.restoreGuards, storyId) });
  }
}

/**
 * The story shown looks like `fingerprint` to the manager. A guard goes once the manager has seen
 * the story file change and come back to what it was before the write: only then does a draft that
 * equals the saved view really mean that it was saved
 */
export function checkRestoreGuard(storyId: string, fingerprint: string) {
  const guard = state.restoreGuards[storyId];
  if (!guard) return;
  if (fingerprint !== guard.expected) {
    if (!guard.left) {
      setState({ restoreGuards: { ...state.restoreGuards, [storyId]: { ...guard, left: true } } });
    }
  } else if (guard.left) {
    releaseRestoreGuard(storyId);
  }
}

/**
 * Takes a write of the addon back. The server puts the file back only if it still holds what the
 * write left. What the write took in then goes back where it came from: the saved edits become the
 * story's draft again (guarded until the manager has read the old file, or the draft would be
 * dropped for matching the file that still held them), and a story that the write added is left
 * first. The outcome is in `fileStatus`, which is in the store because the story changes
 */
export async function undoWrite(undoId: string) {
  if (state.undoing) return;
  const write = state.fileWrites.find((w) => w.undoId === undoId);
  if (!write) return;
  const { restore, created } = write;
  const say = (text: string, tone?: 'error') =>
    setState({ fileStatus: { text, ...(tone ? { tone } : {}) } });
  // Edits made since would be written over by the ones that come back
  if (restore && state.drafts[restore.storyId]) {
    say('Save or discard the edits made since first', 'error');
    return;
  }
  setState({ undoing: true, fileStatus: undefined });
  // The story the manager was moved off, to go back to if the file is not taken back
  let left: string | undefined;
  try {
    if (created && api?.getCurrentStoryData()?.id === created.storyId) {
      left = created.storyId;
      api.selectStory(created.returnTo);
      await waitUntil(() => api?.getCurrentStoryData()?.id === created.returnTo, 5_000);
    }
    const result = await request<UndoResult>(EVENTS.UNDO_WRITE_REQUEST, { undoId });
    left = undefined;
    setState({ fileWrites: state.fileWrites.filter((w) => w.undoId !== undoId) });
    if (created && state.drafts[created.storyId]) writeDraft(created.storyId, null);
    let kept = false;
    if (restore) {
      // The edits made while the file was put back stay: they are newer
      kept = Boolean(state.drafts[restore.storyId]);
      if (!kept) {
        resetHistory(restore.storyId);
        if (restore.fileBefore !== undefined) {
          setState({
            restoreGuards: {
              ...state.restoreGuards,
              [restore.storyId]: { expected: restore.fileBefore, left: false },
            },
          });
        }
        writeDraft(restore.storyId, restore.draft);
      }
    }
    say(
      `${result.removed ? 'Removed' : 'Put back'} ${result.file}` +
        (kept ? '; the edits made since were kept and the saved edits did not come back' : ''),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed';
    // The server does not know the id (it restarted, or forgot it): the row cannot work again
    if (message.startsWith('Nothing to undo')) {
      setState({ fileWrites: state.fileWrites.filter((w) => w.undoId !== undoId) });
    }
    say(message, 'error');
    if (left && api?.getData(left)) api.selectStory(left);
  } finally {
    setState({ undoing: false });
  }
}
