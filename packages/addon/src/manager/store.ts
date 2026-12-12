import { useSyncExternalStore } from 'react';
import type { Channel } from 'storybook/internal/channels';
import { addons } from 'storybook/manager-api';
import { DRAFT_KEY, type Drafts, parseDrafts } from '../shared/overrides.ts';
import {
  type AgentEvent,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  type OverridesStatus,
  type ResponsePayload,
} from '../shared/protocol.ts';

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
  picking: boolean;
  selection?: ElementInfo;
  unmatched: Record<string, string[]>;
  drafts: Drafts;
  agent: AgentState;
  lastCopy?: { source: string; copy: string };
  compare?: { left: string; right: string };
}

let state: State = {
  picking: false,
  unmatched: {},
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

export function connect(channel: Channel) {
  // 「要素を選択」を押した直後はフォーカスが manager にあるので、こちらでも Esc を受ける
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !state.picking) return;
      event.preventDefault();
      event.stopPropagation();
      channel.emit(EVENTS.SET_PICKING, { enabled: false });
    },
    true,
  );
  channel.on(EVENTS.PICKING_CHANGED, ({ enabled }: { enabled: boolean }) =>
    setState({ picking: enabled }),
  );
  channel.on(EVENTS.ELEMENT_SELECTED, (info: ElementInfo | null) =>
    setState({ selection: info ?? undefined }),
  );
  channel.on(EVENTS.OVERRIDES_STATUS, ({ storyId, unmatched }: OverridesStatus) =>
    setState({ unmatched: { ...state.unmatched, [storyId]: unmatched } }),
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
