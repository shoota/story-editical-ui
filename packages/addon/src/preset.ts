import type { Channel } from 'storybook/internal/channels';
import { logger } from 'storybook/internal/node-logger';
import type { Options } from 'storybook/internal/types';
import type { InlineConfig } from 'vite';
import { type AgentOption, resolveAgentConfig, runAgent } from './node/agent.ts';
import { sourceStampPlugin } from './node/source-stamp.ts';
import {
  duplicateStory,
  resolveStoryFile,
  saveOverrides,
  StoryEditorError,
} from './node/story-file.ts';
import {
  type AgentEvent,
  type AgentRunRequest,
  type DuplicateRequest,
  EVENTS,
  type ResponsePayload,
  type SaveRequest,
  type ServerInfo,
} from './shared/protocol.ts';

interface AddonOptions {
  agent?: AgentOption;
  /** `data-se-loc` の埋め込みを無効にする場合は false */
  sourceStamp?: boolean;
}

export const viteFinal = async (config: InlineConfig, options: Options & AddonOptions) => {
  if (options.configType !== 'DEVELOPMENT' || options.sourceStamp === false) return config;
  return { ...config, plugins: [sourceStampPlugin(process.cwd()), ...(config.plugins ?? [])] };
};

export const experimental_serverChannel = async (
  channel: Channel,
  options: Options & AddonOptions,
) => {
  const agent = resolveAgentConfig(options.agent);
  let job: { id: string; cancel: () => void } | undefined;

  if (agent && !['localhost', '127.0.0.1', '::1'].includes(options.host ?? '')) {
    logger.warn(
      '[story-editor] AI agent が有効です。dev server にアクセスできる人は agent を実行できるため、`--host 127.0.0.1` の指定を推奨します。',
    );
  }

  const handle = <T>(event: string, run: (request: T) => Promise<unknown>) => {
    channel.on(event, async (request: T & { requestId: string }) => {
      const requestId = request?.requestId;
      let response: ResponsePayload;
      try {
        response = { requestId, ok: true, data: await run(request) };
      } catch (error) {
        logger.error(`[story-editor] ${error instanceof Error ? error.stack : String(error)}`);
        response = {
          requestId,
          ok: false,
          error:
            error instanceof StoryEditorError
              ? error.message
              : '失敗しました。ターミナルのログを確認してください',
        };
      }
      channel.emit(EVENTS.RESPONSE, response);
    });
  };

  // 同じファイルへの読み込みと書き込みが交差しないように直列化する
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(task: () => Promise<T>) => {
    const next = queue.then(task, task);
    queue = next;
    return next;
  };

  handle(EVENTS.SERVER_INFO_REQUEST, async (): Promise<ServerInfo> => ({
    agent: { enabled: Boolean(agent), command: agent?.command, running: job?.id },
  }));

  handle<DuplicateRequest>(EVENTS.DUPLICATE_REQUEST, (request) =>
    serialize(async () => duplicateStory(await resolveStoryFile(request.importPath), request)),
  );

  handle<SaveRequest>(EVENTS.SAVE_REQUEST, (request) =>
    serialize(async () => saveOverrides(await resolveStoryFile(request.importPath), request)),
  );

  handle<AgentRunRequest>(EVENTS.AGENT_RUN, async ({ jobId, prompt }) => {
    if (!agent) throw new StoryEditorError('AI agent は無効です（addon の options.agent）');
    if (job) throw new StoryEditorError('別の agent が実行中です');
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new StoryEditorError('指示が空です');
    }
    const run = runAgent(agent, prompt, process.cwd(), (kind, text) => {
      if (kind !== 'log') job = undefined;
      channel.emit(EVENTS.AGENT_EVENT, { jobId, kind, text } satisfies AgentEvent);
    });
    job = { id: jobId, cancel: run.cancel };
  });

  channel.on(EVENTS.AGENT_CANCEL, ({ jobId }: { jobId: string }) => {
    if (job?.id === jobId) job.cancel();
  });

  return channel;
};
