import { fileURLToPath } from 'node:url';
import type { Channel } from 'storybook/internal/channels';
import { logger } from 'storybook/internal/node-logger';
import type { Options } from 'storybook/internal/types';
import type { InlineConfig } from 'vite';
import { type AgentOption, resolveAgentConfig, runAgent } from './node/agent.ts';
import { sourceStampPlugin } from './node/source-stamp.ts';
import { resolveExportImports } from './node/export.ts';
import { createJournal } from './node/journal.ts';
import { readTokensJson } from './node/tokens-json.ts';
import { pasteComponent } from './node/paste.ts';
import { createScreen, screenFile } from './node/screen.ts';
import { resolveFeatures } from './shared/features.ts';
import { resolveTokensOptions } from './shared/tokens-json.ts';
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
  type ExportImportsRequest,
  type NewScreenRequest,
  type PasteRequest,
  type ResponsePayload,
  type SaveRequest,
  type SaveResult,
  type ServerInfo,
  type UndoRequest,
} from './shared/protocol.ts';

interface AddonOptions {
  agent?: AgentOption;
  /** Core features can be switched off and optional ones switched on: `{ tokens: false }` */
  features?: Record<string, boolean>;
  /** Set to false to disable embedding `data-se-loc` */
  sourceStamp?: boolean;
  /** With the feature `tokensJson`: the Design Tokens Community Group file to read (default `tokens.json`) */
  tokensFile?: string;
  /** With the feature `tokensJson`: put before the names of the file's tokens (`ds` gives `--ds-color-primary`) */
  tokensPrefix?: string;
}

export const viteFinal = async (config: InlineConfig, options: Options & AddonOptions) => {
  if (options.configType !== 'DEVELOPMENT' || options.sourceStamp === false) return config;
  return { ...config, plugins: [sourceStampPlugin(process.cwd()), ...(config.plugins ?? [])] };
};

/**
 * The part of the preview that renders design pages needs React (it is a decorator that builds
 * elements), so it is added only for a React framework. The rest of the addon does not depend on it
 */
/**
 * `@storybook/react-vite`, `@storybook/nextjs`, `storybook-react-rsbuild`: the package's own name,
 * whether the framework is configured by name or by the absolute path of its package (not
 * `preact-vite`, and not a directory called "react" somewhere above the package)
 */
export const isReactFramework = (name: string) =>
  /(?:^|[\\/])(?:@storybook[\\/]|storybook-)?(?:react|nextjs)(?:-[a-z0-9]+)*$/.test(
    name.replace(/[\\/]+$/, ''),
  );

export const previewAnnotations = async (entry: string[] = [], options: Options) => {
  const framework = await options.presets.apply<unknown>('framework');
  const name = typeof framework === 'string' ? framework : (framework as { name?: string })?.name;
  if (typeof name !== 'string' || !isReactFramework(name)) return entry;
  return [...entry, fileURLToPath(new URL('./preview-react.ts', import.meta.url))];
};

export const experimental_serverChannel = async (
  channel: Channel,
  options: Options & AddonOptions,
) => {
  const agent = resolveAgentConfig(options.agent);
  const { features, warnings } = resolveFeatures(options.features);
  for (const warning of warnings) logger.warn(`[story-editor] ${warning}`);
  const tokensOptions = resolveTokensOptions(options);
  if (features.tokensJson) {
    for (const warning of tokensOptions.warnings) logger.warn(`[story-editor] ${warning}`);
  }
  let job: { id: string; cancel: () => void } | undefined;

  if (agent && !['localhost', '127.0.0.1', '::1'].includes(options.host ?? '')) {
    logger.warn(
      '[story-editor] The AI agent is enabled. Anyone who can reach the dev server can run it, so `--host 127.0.0.1` is recommended.',
    );
  }

  // `expected` is for a handler whose own refusals are not news (it says them once itself): only
  // what it did not expect is logged here
  const handle = <T>(event: string, run: (request: T) => Promise<unknown>, expected = false) => {
    channel.on(event, async (request: T & { requestId: string }) => {
      const requestId = request?.requestId;
      let response: ResponsePayload;
      try {
        response = { requestId, ok: true, data: await run(request) };
      } catch (error) {
        if (!(expected && error instanceof StoryEditorError)) {
          logger.error(`[story-editor] ${error instanceof Error ? error.stack : String(error)}`);
        }
        response = {
          requestId,
          ok: false,
          error:
            error instanceof StoryEditorError ? error.message : 'Failed. Check the terminal log',
        };
      }
      channel.emit(EVENTS.RESPONSE, response);
    });
  };

  // Serialize requests so that reads and writes of the same file do not interleave
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(task: () => Promise<T>) => {
    const next = queue.then(task, task);
    queue = next;
    return next;
  };

  // What the addon writes can be taken back (see `node/journal.ts`)
  const journal = createJournal();

  handle(EVENTS.SERVER_INFO_REQUEST, async (): Promise<ServerInfo> => ({
    agent: { enabled: Boolean(agent), command: agent?.command, running: job?.id },
    features,
  }));

  // Read at each request, so a change of the file shows the next time the token picker opens. The
  // request carries no path: the file is the one the addon option names
  // (the one that is in flight is shared, so that requests that come in a crowd read it once, and a
  // failure is told once per message, since the picker asks each time it opens)
  let tokensRead: Promise<unknown> | undefined;
  const tokensFailures = new Set<string>();
  handle(
    EVENTS.TOKENS_JSON_REQUEST,
    async () => {
      if (!features.tokensJson) {
        throw new StoryEditorError('Reading a tokens file is turned off (addon option "features")');
      }
      tokensRead ??= readTokensJson(tokensOptions.file, tokensOptions.prefix).finally(() => {
        tokensRead = undefined;
      });
      try {
        const meta = await tokensRead;
        tokensFailures.clear();
        return meta;
      } catch (error) {
        if (error instanceof StoryEditorError && !tokensFailures.has(error.message)) {
          tokensFailures.add(error.message);
          logger.warn(`[story-editor] ${error.message}`);
        }
        throw error;
      }
    },
    true,
  );

  handle<DuplicateRequest>(EVENTS.DUPLICATE_REQUEST, (request) =>
    serialize(async () => {
      const file = await resolveStoryFile(request.importPath);
      const { result, undoId } = await journal.record(file, () =>
        duplicateStory(
          file,
          request,
          features.design,
          features.args,
          features.embedStory,
          features.webComponents,
        ),
      );
      return { ...result, undoId };
    }),
  );

  handle<PasteRequest>(EVENTS.PASTE_REQUEST, (request) =>
    serialize(async () => {
      const file = await resolveStoryFile(request.importPath);
      const { result, undoId } = await journal.record(file, () => pasteComponent(file, request));
      return { ...result, undoId };
    }),
  );

  handle<ExportImportsRequest>(EVENTS.EXPORT_IMPORTS_REQUEST, (request) =>
    serialize(async () => {
      if (!features.design) {
        throw new StoryEditorError('Design pages are turned off (addon option "features")');
      }
      return resolveExportImports(request);
    }),
  );

  handle<SaveRequest>(EVENTS.SAVE_REQUEST, (request) =>
    serialize(async (): Promise<SaveResult> => {
      const file = await resolveStoryFile(request.importPath);
      const { undoId } = await journal.record(file, () =>
        saveOverrides(
          file,
          request,
          features.design,
          features.args,
          features.embedStory,
          features.webComponents,
        ),
      );
      return { undoId };
    }),
  );

  handle<NewScreenRequest>(EVENTS.NEW_SCREEN_REQUEST, (request) =>
    serialize(async () => {
      if (!features.design) {
        throw new StoryEditorError('Design pages are turned off (addon option "features")');
      }
      const neighbor = await resolveStoryFile(request.importPath);
      const { result, undoId } = await journal.record(screenFile(neighbor, request.name), () =>
        createScreen(neighbor, request),
      );
      return { ...result, undoId };
    }),
  );

  handle<UndoRequest>(EVENTS.UNDO_WRITE_REQUEST, (request) =>
    serialize(() => journal.undo(request?.undoId)),
  );

  handle<AgentRunRequest>(EVENTS.AGENT_RUN, async ({ jobId, prompt }) => {
    if (!agent) throw new StoryEditorError('The agent is disabled (addon option "agent")');
    if (job) throw new StoryEditorError('Another agent is running');
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new StoryEditorError('The instruction is empty');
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
