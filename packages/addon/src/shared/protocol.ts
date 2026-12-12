// manager / preview / server の 3 者で共有する定義

export const ADDON_ID = 'story-editor';
export const PANEL_ID = `${ADDON_ID}/panel`;
export const TOOL_ID = `${ADDON_ID}/compare`;
export const EDIT_TOOL_ID = `${ADDON_ID}/edit-mode`;
export const PARAM_KEY = 'storyEditor';
export const SOURCE_ATTR = 'data-se-loc';
export const ROOT_ATTR = 'data-se-root';

export const EVENTS = {
  // manager -> preview
  SET_EDIT_MODE: `${ADDON_ID}/set-edit-mode`,
  SELECT_ELEMENT: `${ADDON_ID}/select-element`,
  HOVER_ELEMENT: `${ADDON_ID}/hover-element`,
  REQUEST_TREE: `${ADDON_ID}/request-tree`,
  // preview -> manager
  EDIT_MODE_CHANGED: `${ADDON_ID}/edit-mode-changed`,
  ELEMENT_SELECTED: `${ADDON_ID}/element-selected`,
  OVERRIDES_STATUS: `${ADDON_ID}/overrides-status`,
  /** canvas 上の操作 1 回分（ドラッグの完了、文言のその場編集）。下書きへの書き込みは manager だけが行う */
  COMMIT_EDIT: `${ADDON_ID}/commit-edit`,
  /** canvas にフォーカスがあるときのキー操作（元に戻す、削除など） */
  EDIT_COMMAND: `${ADDON_ID}/edit-command`,
  TREE: `${ADDON_ID}/tree`,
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

/** 文言の上書きに使える長さの上限。超える場合は切り詰めずに拒否する */
export const MAX_TEXT_LENGTH = 2000;

/**
 * length: 単位のない数値を px とみなす / number: 単位のない数値をそのまま使う
 * color / keyword: 値をそのまま使う
 */
export type PropertyKind = 'length' | 'color' | 'number' | 'keyword';

export interface StylePropertyDef {
  name: string;
  kind: PropertyKind;
  group: 'layout' | 'size' | 'margin' | 'padding' | 'text' | 'box' | 'effects';
  /** パネルに出す短い名前 */
  label: string;
  /** 入力の候補 */
  options?: readonly string[];
  /** flex / grid のコンテナのときだけパネルに出す */
  container?: boolean;
}

/** 値の長さの上限 */
export const MAX_VALUE_LENGTH = 200;

/**
 * パネルに専用の入力欄を出す CSS プロパティ。ここにないプロパティも「CSS を追加」で書けるが、
 * 入力欄の候補や単位の補完（数値だけなら px）は、この表にあるものだけが受ける。
 * 保存済みの Story が読めなくなるので、名前は変えない。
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
    label: '向き',
    container: true,
    options: ['row', 'row-reverse', 'column', 'column-reverse'],
  },
  {
    name: 'flexWrap',
    kind: 'keyword',
    group: 'layout',
    label: '折り返し',
    container: true,
    options: ['nowrap', 'wrap', 'wrap-reverse'],
  },
  {
    name: 'justifyContent',
    kind: 'keyword',
    group: 'layout',
    label: '主軸の揃え',
    container: true,
    options: ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'],
  },
  {
    name: 'alignItems',
    kind: 'keyword',
    group: 'layout',
    label: '交差軸の揃え',
    container: true,
    options: ['stretch', 'flex-start', 'center', 'flex-end', 'baseline'],
  },
  { name: 'rowGap', kind: 'length', group: 'layout', label: '行の gap', container: true },
  { name: 'columnGap', kind: 'length', group: 'layout', label: '列の gap', container: true },
  {
    name: 'position',
    kind: 'keyword',
    group: 'layout',
    label: 'position',
    options: ['static', 'relative', 'absolute', 'fixed', 'sticky'],
  },
  { name: 'width', kind: 'length', group: 'size', label: '幅' },
  { name: 'height', kind: 'length', group: 'size', label: '高さ' },
  { name: 'minWidth', kind: 'length', group: 'size', label: '最小幅' },
  { name: 'maxWidth', kind: 'length', group: 'size', label: '最大幅' },
  { name: 'minHeight', kind: 'length', group: 'size', label: '最小高さ' },
  { name: 'maxHeight', kind: 'length', group: 'size', label: '最大高さ' },
  { name: 'marginTop', kind: 'length', group: 'margin', label: '上' },
  { name: 'marginRight', kind: 'length', group: 'margin', label: '右' },
  { name: 'marginBottom', kind: 'length', group: 'margin', label: '下' },
  { name: 'marginLeft', kind: 'length', group: 'margin', label: '左' },
  { name: 'paddingTop', kind: 'length', group: 'padding', label: '上' },
  { name: 'paddingRight', kind: 'length', group: 'padding', label: '右' },
  { name: 'paddingBottom', kind: 'length', group: 'padding', label: '下' },
  { name: 'paddingLeft', kind: 'length', group: 'padding', label: '左' },
  { name: 'color', kind: 'color', group: 'text', label: '文字色' },
  { name: 'fontSize', kind: 'length', group: 'text', label: 'サイズ' },
  {
    name: 'fontWeight',
    kind: 'number',
    group: 'text',
    label: '太さ',
    options: ['normal', 'bold', '400', '500', '600', '700'],
  },
  { name: 'lineHeight', kind: 'number', group: 'text', label: '行間' },
  { name: 'letterSpacing', kind: 'length', group: 'text', label: '字間' },
  {
    name: 'textAlign',
    kind: 'keyword',
    group: 'text',
    label: '揃え',
    options: ['left', 'center', 'right', 'justify'],
  },
  {
    name: 'fontStyle',
    kind: 'keyword',
    group: 'text',
    label: '斜体',
    options: ['normal', 'italic'],
  },
  {
    name: 'textDecoration',
    kind: 'keyword',
    group: 'text',
    label: '線',
    options: ['none', 'underline', 'line-through'],
  },
  { name: 'fontFamily', kind: 'keyword', group: 'text', label: 'フォント' },
  { name: 'backgroundColor', kind: 'color', group: 'box', label: '背景色' },
  { name: 'borderRadius', kind: 'length', group: 'box', label: '角丸' },
  { name: 'borderWidth', kind: 'length', group: 'box', label: '枠の太さ' },
  { name: 'borderColor', kind: 'color', group: 'box', label: '枠の色' },
  {
    name: 'borderStyle',
    kind: 'keyword',
    group: 'box',
    label: '枠線',
    options: ['none', 'solid', 'dashed', 'dotted'],
  },
  { name: 'opacity', kind: 'number', group: 'effects', label: '不透明度' },
  { name: 'boxShadow', kind: 'keyword', group: 'effects', label: '影' },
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

/** Story の `parameters.storyEditor.overrides` に保存する、要素 1 つ分の編集内容 */
export interface ElementOverride {
  /** story のルート要素からの相対セレクタ（`> div:nth-of-type(1)`）。portal は `body > ...` */
  selector: string;
  tag: string;
  label: string;
  /** JSX が書かれている位置（`src/Card.tsx:12:5`） */
  source?: string;
  hidden?: boolean;
  /** 文言の上書き。子要素を持たない要素の文字列だけを置き換える */
  text?: string;
  /** `text` で置き換える前の文言。元の文言が変わったときに適用しないための照合に使う */
  textFrom?: string;
  /** キーは camelCase の CSS プロパティ名。`STYLE_PROPERTY_DEFS` にないプロパティも書ける */
  style?: Record<string, string>;
}

/** 編集対象の要素。override の先頭と同じ項目 */
export interface EditTarget {
  selector: string;
  tag: string;
  label: string;
  source?: string;
}

/** 1 回の操作で変わる内容。style の値が空文字ならそのプロパティを取り除く */
export interface EditPatch {
  hidden?: boolean;
  /** `from` は置き換える前の文言 */
  text?: { value: string; from: string };
  style?: Record<string, string>;
}

export interface CommitEdit {
  storyId: string;
  target: EditTarget;
  patch: EditPatch;
  /** 同じ値の操作が続く間は、元に戻す 1 ステップにまとめる */
  coalesce?: string;
}

export type EditCommand = 'undo' | 'redo' | 'delete';

/** レイヤーツリーの 1 行。DOM の先行順で、深さを持つ */
export interface TreeNode {
  selector: string;
  tag: string;
  label: string;
  depth: number;
  /** GUI の「削除」などで表示されていない */
  hidden: boolean;
}

export interface TreePayload {
  storyId: string;
  nodes: TreeNode[];
  /** 上限を超えて省略した */
  truncated: boolean;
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
  /** GUI の上書きを除いた元の文言。子要素を持つ・文言がない・長すぎるなど、編集できない要素は null */
  text: string | null;
  computed: Record<StyleProperty, string>;
}

export interface OverridesStatus {
  storyId: string;
  /** 対象の要素が見つからず適用していない override の selector */
  unmatched: string[];
  /** 元の文言が変わったため、文言の上書きだけ適用していない override の selector */
  staleText: string[];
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
