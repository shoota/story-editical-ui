// manager / preview / server の 3 者で共有する定義

export const ADDON_ID = 'story-editor';
export const PANEL_ID = `${ADDON_ID}/panel`;
export const TOOL_ID = `${ADDON_ID}/compare`;
export const PARAM_KEY = 'storyEditor';
export const SOURCE_ATTR = 'data-se-loc';
export const ROOT_ATTR = 'data-se-root';

export const EVENTS = {
  // manager -> preview
  SET_PICKING: `${ADDON_ID}/set-picking`,
  SELECT_ELEMENT: `${ADDON_ID}/select-element`,
  // preview -> manager
  PICKING_CHANGED: `${ADDON_ID}/picking-changed`,
  ELEMENT_SELECTED: `${ADDON_ID}/element-selected`,
  OVERRIDES_STATUS: `${ADDON_ID}/overrides-status`,
  // manager -> server
  SERVER_INFO_REQUEST: `${ADDON_ID}/server-info-request`,
  DUPLICATE_REQUEST: `${ADDON_ID}/duplicate-request`,
  SAVE_REQUEST: `${ADDON_ID}/save-request`,
  AGENT_RUN: `${ADDON_ID}/agent-run`,
  AGENT_CANCEL: `${ADDON_ID}/agent-cancel`,
  // server -> manager
  RESPONSE: `${ADDON_ID}/response`,
  AGENT_EVENT: `${ADDON_ID}/agent-event`,
} as const;

export const SPACING_PROPERTIES = [
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'rowGap',
  'columnGap',
] as const;

export type SpacingProperty = (typeof SPACING_PROPERTIES)[number];

/** Story の `parameters.storyEditor.overrides` に保存する、要素 1 つ分の編集内容 */
export interface ElementOverride {
  /** story のルート要素からの相対セレクタ（`> div:nth-of-type(1)`）。portal は `body > ...` */
  selector: string;
  tag: string;
  label: string;
  /** JSX が書かれている位置（`src/Card.tsx:12:5`） */
  source?: string;
  hidden?: boolean;
  style?: Partial<Record<SpacingProperty, string>>;
}

export interface StoryEditorParameters {
  overrides?: ElementOverride[];
}

export interface ElementInfo {
  storyId: string;
  selector: string;
  parentSelector?: string;
  tag: string;
  label: string;
  /** 近い順の JSX 位置 */
  sources: string[];
  html: string;
  display: string;
  computed: Record<SpacingProperty, string>;
}

export interface OverridesStatus {
  storyId: string;
  /** 対象の要素が見つからず適用していない override の selector */
  unmatched: string[];
}

export interface ServerInfo {
  agent: { enabled: boolean; command?: string; running?: string };
}

export interface DuplicateRequest {
  storyId: string;
  importPath: string;
  newName: string;
  overrides?: ElementOverride[];
}

export interface DuplicateResult {
  newStoryId: string;
  exportName: string;
}

export interface SaveRequest {
  storyId: string;
  importPath: string;
  overrides: ElementOverride[];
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
