import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface AgentConfig {
  command: string;
  /** The prompt is passed through stdin, not as an argument */
  args: string[];
  timeoutMs: number;
}

export type AgentOption = boolean | Partial<AgentConfig> | undefined;

/** Defaults for running Claude Code headless. Only file reading, writing and searching are allowed */
const DEFAULT_CONFIG: AgentConfig = {
  command: 'claude',
  args: [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--tools',
    'Read,Edit,Write,Glob,Grep',
    '--strict-mcp-config',
    '--permission-mode',
    'acceptEdits',
    '--permission-prompts',
    'none',
  ],
  timeoutMs: 10 * 60 * 1000,
};

/** Returns a config only when the agent is explicitly enabled */
export function resolveAgentConfig(option: AgentOption): AgentConfig | undefined {
  if (!option) return undefined;
  if (option === true) return DEFAULT_CONFIG;
  const command = option.command ?? DEFAULT_CONFIG.command;
  const args = option.args ?? (command === DEFAULT_CONFIG.command ? DEFAULT_CONFIG.args : []);
  return { command, args, timeoutMs: option.timeoutMs ?? DEFAULT_CONFIG.timeoutMs };
}

export type AgentOutput = (kind: 'log' | 'done' | 'error', text: string) => void;

export function runAgent(config: AgentConfig, prompt: string, cwd: string, emit: AgentOutput) {
  const child = spawn(config.command, config.args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  let reason: string | undefined;
  let failedResult = false;
  let finished = false;

  const stop = (message: string) => {
    reason = message;
    child.kill('SIGTERM');
  };
  const timer = setTimeout(() => stop('Timed out'), config.timeoutMs);
  const finish = (kind: 'done' | 'error', text: string) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    emit(kind, text);
  };

  createInterface({ input: child.stdout }).on('line', (line) => {
    const parsed = formatLine(line);
    failedResult ||= parsed.failed;
    if (parsed.text) emit('log', parsed.text);
  });
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-2000);
  });
  child.on('error', (error) =>
    finish('error', `Could not start ${config.command}: ${error.message}`),
  );
  child.on('close', (code) => {
    if (reason) finish('error', reason);
    else if (code === 0 && !failedResult) finish('done', 'Done');
    else finish('error', stderr.trim() || `The agent failed (exit code ${code})`);
  });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);

  return { cancel: () => stop('Cancelled') };
}

/** Summarizes Claude Code's stream-json and shows any other output as is */
export function formatLine(line: string): { text: string; failed: boolean } {
  let event: any;
  try {
    event = JSON.parse(line);
  } catch {
    return { text: line, failed: false };
  }
  if (event?.type === 'assistant') {
    const text = (event.message?.content ?? [])
      .map((block: any) => {
        if (block.type === 'text') return block.text;
        if (block.type !== 'tool_use') return '';
        return `▸ ${block.name} ${block.input?.file_path ?? block.input?.pattern ?? ''}`;
      })
      .filter(Boolean)
      .join('\n');
    return { text, failed: false };
  }
  if (event?.type === 'result') {
    const failed = Boolean(event.is_error);
    return { text: failed ? String(event.result ?? event.subtype) : '', failed };
  }
  return { text: '', failed: false };
}
