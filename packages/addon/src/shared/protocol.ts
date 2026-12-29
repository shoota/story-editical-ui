// Definitions shared by the manager, the preview and the server

import type { ComponentClip } from './component.ts';
import type { Features } from './features.ts';

export const ADDON_ID = 'story-editor';
export const PANEL_ID = `${ADDON_ID}/panel`;
export const TOOL_ID = `${ADDON_ID}/compare`;
export const EDIT_TOOL_ID = `${ADDON_ID}/edit-mode`;
export const VIEWPORTS_TOOL_ID = `${ADDON_ID}/viewports-tool`;
export const THEMES_TOOL_ID = `${ADDON_ID}/themes-tool`;
export const STRESS_TOOL_ID = `${ADDON_ID}/content-stress-tool`;
export const CVD_TOOL_ID = `${ADDON_ID}/cvd-tool`;
export const PARAM_KEY = 'storyEditor';
export const SOURCE_ATTR = 'data-se-loc';
export const ROOT_ATTR = 'data-se-root';

export const EVENTS = {
  // manager -> preview
  SET_EDIT_MODE: `${ADDON_ID}/set-edit-mode`,
  SELECT_ELEMENT: `${ADDON_ID}/select-element`,
  HOVER_ELEMENT: `${ADDON_ID}/hover-element`,
  /** Forces pseudo-class states (`{ states }`, from `PSEUDO_STATES`) on the selected element, for as long as it stays selected */
  SET_PSEUDO: `${ADDON_ID}/set-pseudo`,
  /** Turns the distances between the selected element and the hovered one on or off (`{ enabled }`; feature `redlines`) */
  SET_REDLINES: `${ADDON_ID}/set-redlines`,
  /** Emulates media preferences (`{ scheme?, motion?, forced? }`, from `MEDIA_VALUES`; an empty one ends it; feature `mediaEmulation`). Answered with `MEDIA_APPLIED` */
  SET_MEDIA: `${ADDON_ID}/set-media`,
  /** The answer to `SET_MEDIA`: what is in force and what was changed (`MediaReport`) */
  MEDIA_APPLIED: `${ADDON_ID}/media-applied`,
  /** Asks the preview for the contrast of the texts of a story (`ContrastRequest`; feature `contrast`) */
  CONTRAST: `${ADDON_ID}/contrast`,
  /** The answer to `CONTRAST`: the report (`ContrastDone`) */
  CONTRAST_DONE: `${ADDON_ID}/contrast-done`,
  /** Takes the outlines of the texts that failed off the canvas */
  CONTRAST_CLEAR: `${ADDON_ID}/contrast-clear`,
  /** The page changed after a contrast check, so what it said may no longer be true (`{ storyId }`) */
  CONTRAST_STALE: `${ADDON_ID}/contrast-stale`,
  /** Asks the preview which values of a story are written as tokens and which are written out (`TokenLintRequest`; feature `tokenLint`) */
  TOKENLINT: `${ADDON_ID}/tokenlint`,
  /** The answer to `TOKENLINT`: the report (`TokenLintDone`) */
  TOKENLINT_DONE: `${ADDON_ID}/tokenlint-done`,
  /** The manager has dropped the last token lint: the preview stops watching the page for it */
  TOKENLINT_CLEAR: `${ADDON_ID}/tokenlint-clear`,
  /** The page changed after a token lint, so what it said may no longer be true (`{ storyId }`) */
  TOKENLINT_STALE: `${ADDON_ID}/tokenlint-stale`,
  /** Asks the preview which classes and tokens of the page's stylesheets the screen uses (`CssCoverageRequest`; feature `cssCoverage`) */
  CSSCOVERAGE: `${ADDON_ID}/csscoverage`,
  /** The answer to `CSSCOVERAGE`: the report (`CssCoverageDone`) */
  CSSCOVERAGE_DONE: `${ADDON_ID}/csscoverage-done`,
  /** The manager has dropped the last coverage report: the preview stops watching the page for it */
  CSSCOVERAGE_CLEAR: `${ADDON_ID}/csscoverage-clear`,
  /** The page changed after a coverage report, so what it said may no longer be true (`{ storyId }`) */
  CSSCOVERAGE_STALE: `${ADDON_ID}/csscoverage-stale`,
  /** Asks the preview for the landmarks, headings, Tab order and accessible names of a story (`A11yRequest`; feature `a11yOutline`) */
  A11Y: `${ADDON_ID}/a11y`,
  /** The answer to `A11Y`: the report (`A11yDone`) */
  A11Y_DONE: `${ADDON_ID}/a11y-done`,
  /** Draws another lens of the last check on the canvas (`{ lens }`) */
  A11Y_LENS: `${ADDON_ID}/a11y-lens`,
  /** Takes what a check drew off the canvas */
  A11Y_CLEAR: `${ADDON_ID}/a11y-clear`,
  /** The page changed after an accessibility check, so what it said may no longer be true (`{ storyId }`) */
  A11Y_STALE: `${ADDON_ID}/a11y-stale`,
  /** Asks the preview for the breakpoints its stylesheets switch at (`ViewportsRequest`; feature `viewports`) */
  VIEWPORTS: `${ADDON_ID}/viewports`,
  /** The answer to `VIEWPORTS` (`ViewportsDone`) */
  VIEWPORTS_DONE: `${ADDON_ID}/viewports-done`,
  /** The manager asks the preview for the themes the style sheets define (`ThemesRequest`) */
  THEMES: `${ADDON_ID}/themes`,
  /** The answer to `THEMES` (`ThemesDone`) */
  THEMES_DONE: `${ADDON_ID}/themes-done`,
  REQUEST_TREE: `${ADDON_ID}/request-tree`,
  /** Starts collecting the catalogs that are named (`{ tokens, classes }`) and sends them; sends them again when already started */
  REQUEST_CATALOGS: `${ADDON_ID}/request-catalogs`,
  /** Asks the preview to turn a story of the design system into a node that can be inserted */
  DESIGN_DESCRIBE: `${ADDON_ID}/design-describe`,
  /** Asks the preview what the component of a story takes (its `argTypes`, reduced to what a field can edit) */
  DESIGN_PROPS: `${ADDON_ID}/design-props`,
  /** Asks the preview whether it can load a story now (`StoryReadyRequest`); the answer is `STORY_READY_DONE` */
  STORY_READY: `${ADDON_ID}/story-ready`,
  /** The answer to `STORY_READY` (`StoryReadyDone`) */
  STORY_READY_DONE: `${ADDON_ID}/story-ready-done`,
  /** Asks the preview for the HTML of what a story renders now (without the editor's marks) */
  EXPORT_HTML: `${ADDON_ID}/export-html`,
  /** Asks the preview for a snapshot of what a story renders now: its markup with the styles written on it (feature `htmlSnapshot`) */
  SNAPSHOT: `${ADDON_ID}/snapshot`,
  // preview -> manager
  EDIT_MODE_CHANGED: `${ADDON_ID}/edit-mode-changed`,
  ELEMENT_SELECTED: `${ADDON_ID}/element-selected`,
  OVERRIDES_STATUS: `${ADDON_ID}/overrides-status`,
  /** One action on the canvas (a finished drag, an in-place text edit). Only the manager writes to the draft */
  COMMIT_EDIT: `${ADDON_ID}/commit-edit`,
  /** Key presses while the canvas has focus (undo, delete, etc.) */
  EDIT_COMMAND: `${ADDON_ID}/edit-command`,
  TREE: `${ADDON_ID}/tree`,
  TOKENS: `${ADDON_ID}/tokens`,
  CLASSES: `${ADDON_ID}/classes`,
  /** The answer to `DESIGN_DESCRIBE`: a node to insert, or why there is none */
  DESIGN_DESCRIBED: `${ADDON_ID}/design-described`,
  /** The answer to `DESIGN_PROPS`: the props a field can edit, or why there are none */
  DESIGN_PROPS_DESCRIBED: `${ADDON_ID}/design-props-described`,
  /** The answer to `EXPORT_HTML`: the markup, or why there is none */
  EXPORT_HTML_DONE: `${ADDON_ID}/export-html-done`,
  /** The answer to `SNAPSHOT`: the markup, its size and what it leaves out, or why there is none */
  SNAPSHOT_DONE: `${ADDON_ID}/snapshot-done`,
  /** A node was dragged on the canvas to a new place (ids and a position; the manager decides whether it can be done) */
  DESIGN_MOVE: `${ADDON_ID}/design-move`,
  /**
   * The editor has set up its handlers. The preview announces itself because the manager's first
   * requests (sent when the preview initializes) can arrive before the first story has rendered
   */
  EDITOR_READY: `${ADDON_ID}/editor-ready`,
  // manager -> server
  SERVER_INFO_REQUEST: `${ADDON_ID}/server-info-request`,
  DUPLICATE_REQUEST: `${ADDON_ID}/duplicate-request`,
  SAVE_REQUEST: `${ADDON_ID}/save-request`,
  PASTE_REQUEST: `${ADDON_ID}/paste-request`,
  /** How the story files import the components of the stories a design page uses (read-only) */
  EXPORT_IMPORTS_REQUEST: `${ADDON_ID}/export-imports-request`,
  /** What the tokens file named by the addon options says about tokens (read-only; no path is sent) */
  TOKENS_JSON_REQUEST: `${ADDON_ID}/tokens-json-request`,
  NEW_SCREEN_REQUEST: `${ADDON_ID}/new-screen-request`,
  /** Takes back a file the addon wrote, by the id the server gave when it wrote it */
  UNDO_WRITE_REQUEST: `${ADDON_ID}/undo-write-request`,
  AGENT_RUN: `${ADDON_ID}/agent-run`,
  AGENT_CANCEL: `${ADDON_ID}/agent-cancel`,
  // server -> manager
  RESPONSE: `${ADDON_ID}/response`,
  AGENT_EVENT: `${ADDON_ID}/agent-event`,
} as const;

/** Maximum length of a text override. Longer text is rejected rather than truncated */
export const MAX_TEXT_LENGTH = 2000;

/**
 * length: a bare number is treated as px / number: a bare number is used as is
 * color / keyword: the value is used as is
 */
export type PropertyKind = 'length' | 'color' | 'number' | 'keyword';

export interface StylePropertyDef {
  name: string;
  kind: PropertyKind;
  group: 'layout' | 'size' | 'margin' | 'padding' | 'text' | 'box' | 'effects';
  /** Short name shown in the panel */
  label: string;
  /** Suggestions for the input */
  options?: readonly string[];
  /** Shown in the panel only for flex / grid containers */
  container?: boolean;
}

/** Maximum length of a value */
export const MAX_VALUE_LENGTH = 200;

/**
 * CSS properties that get a dedicated input in the panel. Properties not listed here can still be
 * written with "Add CSS", but input suggestions and unit completion (px for a bare number) apply
 * only to the properties in this table.
 * Do not rename them, or saved stories can no longer be read.
 */
export const STYLE_PROPERTY_DEFS = [
  {
    name: 'display',
    kind: 'keyword',
    group: 'layout',
    label: 'display',
    options: ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid'],
  },
  {
    name: 'flexDirection',
    kind: 'keyword',
    group: 'layout',
    label: 'Direction',
    container: true,
    options: ['row', 'row-reverse', 'column', 'column-reverse'],
  },
  {
    name: 'flexWrap',
    kind: 'keyword',
    group: 'layout',
    label: 'Wrap',
    container: true,
    options: ['nowrap', 'wrap', 'wrap-reverse'],
  },
  {
    name: 'justifyContent',
    kind: 'keyword',
    group: 'layout',
    label: 'Justify',
    container: true,
    options: ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'],
  },
  {
    name: 'alignItems',
    kind: 'keyword',
    group: 'layout',
    label: 'Align items',
    container: true,
    options: ['stretch', 'flex-start', 'center', 'flex-end', 'baseline'],
  },
  { name: 'rowGap', kind: 'length', group: 'layout', label: 'Row gap', container: true },
  { name: 'columnGap', kind: 'length', group: 'layout', label: 'Column gap', container: true },
  {
    name: 'position',
    kind: 'keyword',
    group: 'layout',
    label: 'position',
    options: ['static', 'relative', 'absolute', 'fixed', 'sticky'],
  },
  { name: 'width', kind: 'length', group: 'size', label: 'Width' },
  { name: 'height', kind: 'length', group: 'size', label: 'Height' },
  { name: 'minWidth', kind: 'length', group: 'size', label: 'Min width' },
  { name: 'maxWidth', kind: 'length', group: 'size', label: 'Max width' },
  { name: 'minHeight', kind: 'length', group: 'size', label: 'Min height' },
  { name: 'maxHeight', kind: 'length', group: 'size', label: 'Max height' },
  { name: 'marginTop', kind: 'length', group: 'margin', label: 'Top' },
  { name: 'marginRight', kind: 'length', group: 'margin', label: 'Right' },
  { name: 'marginBottom', kind: 'length', group: 'margin', label: 'Bottom' },
  { name: 'marginLeft', kind: 'length', group: 'margin', label: 'Left' },
  { name: 'paddingTop', kind: 'length', group: 'padding', label: 'Top' },
  { name: 'paddingRight', kind: 'length', group: 'padding', label: 'Right' },
  { name: 'paddingBottom', kind: 'length', group: 'padding', label: 'Bottom' },
  { name: 'paddingLeft', kind: 'length', group: 'padding', label: 'Left' },
  { name: 'color', kind: 'color', group: 'text', label: 'Color' },
  { name: 'fontSize', kind: 'length', group: 'text', label: 'Size' },
  {
    name: 'fontWeight',
    kind: 'number',
    group: 'text',
    label: 'Weight',
    options: ['normal', 'bold', '400', '500', '600', '700'],
  },
  { name: 'lineHeight', kind: 'number', group: 'text', label: 'Line height' },
  { name: 'letterSpacing', kind: 'length', group: 'text', label: 'Letter spacing' },
  {
    name: 'textAlign',
    kind: 'keyword',
    group: 'text',
    label: 'Align',
    options: ['left', 'center', 'right', 'justify'],
  },
  {
    name: 'fontStyle',
    kind: 'keyword',
    group: 'text',
    label: 'Style',
    options: ['normal', 'italic'],
  },
  {
    name: 'textDecoration',
    kind: 'keyword',
    group: 'text',
    label: 'Decoration',
    options: ['none', 'underline', 'line-through'],
  },
  { name: 'fontFamily', kind: 'keyword', group: 'text', label: 'Font' },
  { name: 'backgroundColor', kind: 'color', group: 'box', label: 'Background' },
  { name: 'borderRadius', kind: 'length', group: 'box', label: 'Radius' },
  { name: 'borderWidth', kind: 'length', group: 'box', label: 'Border width' },
  { name: 'borderColor', kind: 'color', group: 'box', label: 'Border color' },
  {
    name: 'borderStyle',
    kind: 'keyword',
    group: 'box',
    label: 'Border style',
    options: ['none', 'solid', 'dashed', 'dotted'],
  },
  { name: 'opacity', kind: 'number', group: 'effects', label: 'Opacity' },
  { name: 'boxShadow', kind: 'keyword', group: 'effects', label: 'Shadow' },
  {
    name: 'overflow',
    kind: 'keyword',
    group: 'effects',
    label: 'overflow',
    options: ['visible', 'hidden', 'auto', 'scroll'],
  },
] as const satisfies readonly StylePropertyDef[];

export type StyleProperty = (typeof STYLE_PROPERTY_DEFS)[number]['name'];

export const STYLE_PROPERTIES: StyleProperty[] = STYLE_PROPERTY_DEFS.map((def) => def.name);

/** The edits for a single element, saved in a story's `parameters.storyEditor.overrides` */
export interface ElementOverride {
  /** Selector relative to the story's root element (`> div:nth-of-type(1)`). Portals use `body > ...` */
  selector: string;
  tag: string;
  label: string;
  /** Where the JSX is written (`src/Card.tsx:12:5`) */
  source?: string;
  hidden?: boolean;
  /** Text override. Replaces the text only of elements that have no child elements */
  text?: string;
  /** The text before `text` replaced it. Used to skip the override when the original text has changed */
  textFrom?: string;
  /** Keys are camelCase CSS property names. Properties not in `STYLE_PROPERTY_DEFS` can be written too */
  style?: Record<string, string>;
  /** Classes added to and removed from the element's own `class` list (names as in `isClassName`) */
  classes?: ClassChanges;
}

export interface ClassChanges {
  add?: string[];
  remove?: string[];
}

/**
 * What one action does to the classes of an element. `forget` drops a name from both lists, which
 * brings the element back to what the component rendered (an undo of the add or the remove)
 */
export interface ClassPatch {
  add?: string[];
  remove?: string[];
  forget?: string[];
}

/** The element being edited. Same fields as the head of an override */
export interface EditTarget {
  selector: string;
  tag: string;
  label: string;
  source?: string;
}

/** What a single action changes. An empty style value removes that property */
export interface EditPatch {
  hidden?: boolean;
  /** `from` is the text before the replacement */
  text?: { value: string; from: string };
  style?: Record<string, string>;
  classes?: ClassPatch;
}

export interface CommitEdit {
  storyId: string;
  target: EditTarget;
  patch: EditPatch;
  /** Consecutive actions with the same value are merged into one undo step */
  coalesce?: string;
}

export type EditCommand = 'undo' | 'redo' | 'delete' | 'copy' | 'paste';

/** One row of the layer tree. In DOM pre-order, with a depth */
export interface TreeNode {
  selector: string;
  tag: string;
  label: string;
  depth: number;
  /** Not displayed, for example because it was removed in the GUI ("Delete") */
  hidden: boolean;
}

export interface TreePayload {
  storyId: string;
  nodes: TreeNode[];
  /** Omitted because the limit was exceeded */
  truncated: boolean;
}

export interface StoryEditorParameters {
  overrides?: ElementOverride[];
  /** The document of a design page. Checked with `sanitizeDesign` before anything uses it */
  design?: unknown;
}

export interface ElementInfo {
  storyId: string;
  selector: string;
  parentSelector?: string;
  tag: string;
  label: string;
  /** JSX locations, nearest first */
  sources: string[];
  html: string;
  display: string;
  /** The original text without GUI overrides. null for elements that cannot be edited (has child elements, no text, too long, etc.) */
  text: string | null;
  computed: Record<StyleProperty, string>;
  /** The React component that renders this element, when it is written in the project and can be copied */
  component?: ComponentClip;
  /** Design tokens that have no value on this element (declared only where it is not rendered) */
  missingTokens?: string[];
  /** The classes the component rendered on this element: the GUI's additions are left out, its removals put back */
  classes: string[];
  /** On a design page, the id of the node this element belongs to (the nearest one above it) */
  node?: string;
  /** The pseudo-class states forced on this element (`pseudoStates`) */
  pseudo?: string[];
}

export interface DesignDescribeRequest {
  requestId: string;
  /** The story of the design system whose component is to be inserted */
  story: string;
  /** Describe the story as it renders (feature `embedStory`), not its component */
  embed?: boolean;
}

/** Where a drag on the canvas dropped a node: next to another node or inside it */
export interface DesignMove {
  storyId: string;
  id: string;
  target: string;
  position: 'before' | 'after' | 'inside';
}

export type DesignDescribed =
  | { requestId: string; ok: true; node: unknown; dropped: string[] }
  | { requestId: string; ok: false; error: string };

export interface DesignPropsRequest {
  requestId: string;
  story: string;
}

export interface StoryReadyRequest {
  requestId: string;
  story: string;
}

export interface StoryReadyDone {
  requestId: string;
  /** The preview loaded the story (its file is one that the preview's import function has) */
  ok: boolean;
}

/** `specs` is checked again where it arrives (`parsePropSpecs`): it comes from the preview */
export type DesignPropsDescribed =
  { requestId: string; ok: true; specs: unknown } | { requestId: string; ok: false; error: string };

export interface OverridesStatus {
  storyId: string;
  /** Selectors of overrides that were not applied because the target element was not found */
  unmatched: string[];
  /** Selectors of overrides whose text override alone was not applied because the original text changed */
  staleText: string[];
}

export interface ServerInfo {
  agent: { enabled: boolean; command?: string; running?: string };
  features: Features;
}

export interface DuplicateRequest {
  storyId: string;
  importPath: string;
  newName: string;
  overrides?: ElementOverride[];
  /** The document of the page being duplicated, when it has unsaved changes to it */
  design?: unknown;
  /** Args to write into the copy's `args`, as in `SaveRequest` */
  args?: unknown;
}

/** What a request that writes a file adds to its answer: the id to take the write back with */
export interface Undoable {
  undoId?: string;
}

export interface DuplicateResult extends Undoable {
  newStoryId: string;
  exportName: string;
}

export interface SaveResult extends Undoable {}

export interface UndoRequest {
  undoId: string;
}

export interface UndoResult {
  /** The file, relative to the project */
  file: string;
  /** The write had created the file, and it is gone */
  removed: boolean;
}

export interface ExportImportsRequest {
  /** The story file of the design page: the code is meant to be put next to it, so imports are relative to it */
  target: string;
  /** The stories a page uses, each with the story file the index says it is in */
  stories: { storyId: string; importPath: string }[];
}

/** How many stories a request for imports names (a page with more is asked for in parts) */
export const MAX_EXPORT_STORIES = 100;

/** The longest HTML the preview sends back: a page that is bigger is refused, not cut */
export const MAX_EXPORT_HTML = 400_000;

export interface ExportHtmlRequest {
  requestId: string;
  storyId: string;
}

export type ExportHtmlDone =
  { requestId: string; ok: true; html: string } | { requestId: string; ok: false; error: string };

export interface SnapshotRequest {
  requestId: string;
  storyId: string;
}

export type SnapshotDone =
  | { requestId: string; ok: true; html: string; width: number; height: number; notes: string[] }
  | { requestId: string; ok: false; error: string };

export interface ContrastRequest {
  requestId: string;
  storyId: string;
  /** `AA` or `AAA` */
  level: string;
  /** The color tokens that may be suggested (`--name`), at most `MAX_CANDIDATES` */
  tokens: string[];
}

export interface TokenLintRequest {
  requestId: string;
  storyId: string;
}

export interface CssCoverageRequest {
  requestId: string;
  storyId: string;
}

export interface CssCoverageDone {
  requestId: string;
  ok: boolean;
  /** A `CssCoverageReport`, which the manager reads again */
  report?: unknown;
  error?: string;
}

export interface TokenLintDone {
  requestId: string;
  ok: boolean;
  /** A `TokenLintReport`, which the manager reads again */
  report?: unknown;
  error?: string;
}

export interface A11yRequest {
  requestId: string;
  storyId: string;
}
export interface A11yDone {
  requestId: string;
  ok: boolean;
  /** An `A11yReport`, which the manager reads again */
  report?: unknown;
  error?: string;
}
export interface ContrastDone {
  requestId: string;
  ok: boolean;
  /** A `ContrastReport`, which the manager reads again */
  report?: unknown;
  error?: string;
}

export interface ThemesRequest {
  requestId: string;
  storyId: string;
}

export interface ThemesDone {
  requestId: string;
  ok: boolean;
  /** A list of themes, which the manager reads again */
  themes?: unknown;
  /** How many rules wait for the system's color scheme (`prefers-color-scheme`) and cannot be shown */
  preferenceRules?: unknown;
  /** How many style sheets could not be read (another origin, no CORS headers) */
  unreadable?: unknown;
  error?: string;
}

export interface ViewportsRequest {
  requestId: string;
  storyId: string;
}

export interface ViewportsDone {
  requestId: string;
  ok: boolean;
  /** A list of breakpoints, which the manager reads again */
  breakpoints?: unknown;
  /** How many style sheets could not be read (another origin, no CORS headers) */
  unreadable?: unknown;
  error?: string;
}

export interface PasteRequest {
  storyId: string;
  importPath: string;
  clip: ComponentClip;
}

export interface PasteResult extends Undoable {
  name: string;
  /** The story the component was added to */
  exportName: string;
  /** Props that were not copied */
  omitted: string[];
}

export interface SaveRequest {
  storyId: string;
  importPath: string;
  overrides: ElementOverride[];
  /** The document of a design page. Left out, what the story file holds stays as it is */
  design?: unknown;
  /** Args to write into the story's `args` (plain values; the file's other args stay as they are) */
  args?: unknown;
}

export interface NewScreenRequest {
  /** A story file next to which the new file is written (and whose project it belongs to) */
  importPath: string;
  /** The component name, as in `Checkout`. It names the file and the title */
  name: string;
}

export interface NewScreenResult extends Undoable {
  storyId: string;
  /** The file that was written, relative to the project */
  file: string;
}

export interface AgentRunRequest {
  jobId: string;
  prompt: string;
}

export interface AgentEvent {
  jobId: string;
  kind: 'log' | 'done' | 'error';
  text: string;
}

export type ResponsePayload<T = unknown> =
  { requestId: string; ok: true; data: T } | { requestId: string; ok: false; error: string };
