import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { describe, test } from 'node:test';
import { type AgentConfig, formatLine, resolveAgentConfig, runAgent } from '../src/node/agent.ts';

const node = (script: string, timeoutMs = 5000): AgentConfig => ({
  command: process.execPath,
  args: ['-e', script],
  timeoutMs,
});

const run = (config: AgentConfig, prompt = 'p', act?: (cancel: () => void) => void) =>
  new Promise<{ kind: string; text: string }[]>((resolve) => {
    const events: { kind: string; text: string }[] = [];
    const job = runAgent(config, prompt, tmpdir(), (kind, text) => {
      events.push({ kind, text });
      if (kind !== 'log') resolve(events);
    });
    act?.(job.cancel);
  });

describe('agent', () => {
  test('is disabled unless explicitly enabled, and by default passes no command-running tools', () => {
    assert.equal(resolveAgentConfig(undefined), undefined);
    assert.equal(resolveAgentConfig(false), undefined);
    const { args } = resolveAgentConfig(true)!;
    assert.equal(args[args.indexOf('--tools') + 1], 'Read,Edit,Write,Glob,Grep');
    assert.deepEqual(resolveAgentConfig({ command: 'other' })!.args, []);
  });

  test('passes the prompt through stdin', async () => {
    const events = await run(node('process.stdin.pipe(process.stdout)'), '--version; rm -rf x');
    assert.deepEqual(events, [
      { kind: 'log', text: '--version; rm -rf x' },
      { kind: 'done', text: 'Done' },
    ]);
  });

  test('an abnormal exit, a result error and a failed start all become error', async () => {
    for (const config of [
      node('process.exit(2)'),
      node('console.log(JSON.stringify({type:"result",is_error:true,result:"NG"}))'),
      { command: 'story-editor-no-such-command', args: [], timeoutMs: 5000 },
    ]) {
      const events = await run(config);
      assert.equal(events.at(-1)!.kind, 'error');
      assert.equal(events.filter((e) => e.kind !== 'log').length, 1);
    }
  });

  test('stops on cancel and on timeout', async () => {
    const forever = 'setInterval(() => {}, 1000)';
    const cancelled = await run(node(forever), 'p', (cancel) => setTimeout(cancel, 100));
    assert.deepEqual(cancelled.at(-1), { kind: 'error', text: 'Cancelled' });
    const timedOut = await run(node(forever, 100));
    assert.deepEqual(timedOut.at(-1), { kind: 'error', text: 'Timed out' });
  });

  test('stream-json shows only text and tool use', () => {
    const line = JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } }] },
    });
    assert.equal(formatLine(line).text, '▸ Read a.ts');
    assert.equal(formatLine(JSON.stringify({ type: 'system' })).text, '');
    assert.equal(formatLine('plain').text, 'plain');
  });
});
