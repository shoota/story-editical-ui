import type { StorybookConfig } from '@storybook/react-vite';

// The AI agent is disabled by default. "Run" in the panel starts an agent that rewrites files,
// so enable it with an environment variable only when you want it:
//   STORY_EDITOR_AGENT=claude        ... use Claude Code (the `claude` command)
//   STORY_EDITOR_AGENT_COMMAND=<cmd> ... use another AI agent CLI (the prompt is passed on stdin)
const agentCommand = process.env.STORY_EDITOR_AGENT_COMMAND;
const useClaude = process.env.STORY_EDITOR_AGENT === 'claude';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: [
    {
      name: 'storybook-addon-story-editor',
      options: { agent: agentCommand ? { command: agentCommand, args: [] } : useClaude },
    },
  ],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
};

export default config;
