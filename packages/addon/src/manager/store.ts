import { useSyncExternalStore } from 'react';
import type { Channel } from 'storybook/internal/channels';
import { PREVIEW_INITIALIZED } from 'storybook/internal/core-events';
import { addons, type useStorybookApi } from 'storybook/manager-api';
import {
  DRAFT_KEY,
  type Drafts,
  parseDrafts,
  sameOverrides,
  updateOverrides,
} from '../shared/overrides.ts';
import {
  type AgentEvent,
  type CommitEdit,
  type EditCommand,
  type EditPatch,
  type EditTarget,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  type OverridesStatus,
  PARAM_KEY,
  type ResponsePayload,
  type StoryEditorParameters,
  type TreePayload,
} from '../shared/protocol.ts';

type StorybookApi = ReturnType<typeof useStorybookApi>;

interface AgentState {
  jobId?: string;
  running: boolean;
  lines: { kind: AgentEvent['kind']; text: string }[];
  /** 「ソースに反映」が成功したら下書きを破棄する story */
  discardOnDone?: string;
  /** 破棄した下書き。agent が反映しきれていない場合に戻せるようにする */
  discarded?: { storyId: string; overrides: ElementOverride[] };
}

interface State {
  /** canvas 上で直接編集するモード。preview が持つ状態を写している */
  editMode: boolean;
  selection?: ElementInfo;
  /** story ごとのレイヤーツリー。比較ペインなど別の preview から届いても、表示中の story の分を上書きしない */
  trees: Record<string, TreePayload>;
  /** story ごとの、元に戻せる回数ややり直せる回数 */
  history: Record<string, { undo: number; redo: number }>;
  unmatched: Record<string, string[]>;
  staleText: Record<string, string[]>;
  drafts: Drafts;
  agent: AgentState;
  lastCopy?: { source: string; copy: string };
  compare?: { left: string; right: string };
}

let state: State = {
  editMode: false,
  trees: {},
  history: {},
  unmatched: {},
  staleText: {},
  drafts: parseDrafts(sessionStorage.getItem(DRAFT_KEY)),
  agent: { running: false, lines: [] },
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

export function writeDraft(storyId: string, overrides: ElementOverride[] | null) {
  const drafts = { ...state.drafts };
  if (overrides) drafts[storyId] = overrides;
  else delete drafts[storyId];
  // preview iframe 側は storage イベントで反映する
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  setState({ drafts });
}

// ---- 編集と、元に戻す・やり直す --------------------------------------------------------------
// 下書きを書くのは manager だけ。パネルの入力も canvas 上の操作も、ここを通して履歴に積む

let api: StorybookApi | undefined;

const savedOf = (storyId: string) =>
  (api?.getParameters(storyId, PARAM_KEY) as StoryEditorParameters | undefined)?.overrides ?? [];

/** 画面に出ている編集内容。下書きがなければ Story に保存済みの内容 */
const effective = (storyId: string) => state.drafts[storyId] ?? savedOf(storyId);

interface History {
  past: ElementOverride[][];
  future: ElementOverride[][];
  key?: string;
  at: number;
}
const histories = new Map<string, History>();
const MAX_HISTORY = 100;
/** 同じ項目の入力が、この間隔以内に続くあいだは 1 ステップにまとめる */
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

/** 保存済みと同じ内容になったら、下書きは持たない */
function setEffective(storyId: string, list: ElementOverride[]) {
  writeDraft(storyId, sameOverrides(list, savedOf(storyId)) ? null : list);
}

export function commitList(storyId: string, next: ElementOverride[], coalesce?: string) {
  const before = effective(storyId);
  if (sameOverrides(before, next)) return;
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
  commitList(storyId, updateOverrides(effective(storyId), target, patch), coalesce);
}

export function removeOverride(storyId: string, selector: string) {
  commitList(
    storyId,
    effective(storyId).filter((override) => override.selector !== selector),
  );
}

/** 未保存の編集を破棄する。元に戻せるよう、履歴に積む */
export function discardDraft(storyId: string) {
  if (state.drafts[storyId]) commitList(storyId, savedOf(storyId));
}

/** 編集内容を別の Story に移したときなど、この Story の履歴が意味を失ったとき */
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
  else if (state.selection?.storyId === storyId) {
    editElement(storyId, selectionTarget(state.selection), { hidden: true });
  }
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (/^(input|textarea|select)$/i.test(target.localName) || target.isContentEditable);

export const setEditMode = (enabled: boolean) =>
  addons.getChannel().emit(EVENTS.SET_EDIT_MODE, { enabled });

export function connect(channel: Channel, storybookApi: StorybookApi) {
  api = storybookApi;
  // 編集モード中に manager 側へフォーカスがあるときのキー操作。入力欄の中では、その入力欄の操作を優先する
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
      else if ((event.key === 'Delete' || event.key === 'Backspace') && state.selection) {
        act(() => runCommand('delete'));
      }
    },
    true,
  );
  channel.on(EVENTS.EDIT_MODE_CHANGED, ({ enabled }: { enabled: boolean }) =>
    setState({ editMode: enabled }),
  );
  // preview がリロードされたら、編集モードも選択も初期状態に戻っている
  channel.on(PREVIEW_INITIALIZED, () => setState({ editMode: false, selection: undefined }));
  channel.on(EVENTS.COMMIT_EDIT, ({ storyId, target, patch, coalesce }: CommitEdit) =>
    editElement(storyId, target, patch, coalesce),
  );
  channel.on(EVENTS.EDIT_COMMAND, runCommand);
  channel.on(EVENTS.TREE, (tree: TreePayload) =>
    setState({ trees: { ...state.trees, [tree.storyId]: tree } }),
  );
  channel.on(EVENTS.ELEMENT_SELECTED, (info: ElementInfo | null) =>
    setState({ selection: info ?? undefined }),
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
      const overrides = state.drafts[target];
      if (overrides) {
        discarded = { storyId: target, overrides };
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

/** dev server に処理を依頼して応答を待つ */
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
      reject(new Error('dev server から応答がありません'));
    }, timeoutMs);
    channel.on(EVENTS.RESPONSE, onResponse);
    channel.emit(event, { ...payload, requestId });
  });
}

export const createId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
