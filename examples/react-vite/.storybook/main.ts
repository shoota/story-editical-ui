import type { StorybookConfig } from '@storybook/react-vite';

// AI agent は既定で無効。パネルの「実行」でファイルを書き換える agent が起動するため、
// 使うときだけ環境変数で有効にする
//   STORY_EDITOR_AGENT=claude        … Claude Code（`claude` コマンド）を使う
//   STORY_EDITOR_AGENT_COMMAND=<cmd> … 別の AI agent CLI を使う（プロンプトは stdin で渡す）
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
