import type { StorybookConfig } from '@storybook/react-vite';

// 別の AI agent CLI に差し替える場合は STORY_EDITOR_AGENT_COMMAND を指定する
const agentCommand = process.env.STORY_EDITOR_AGENT_COMMAND;

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: [
    {
      name: 'storybook-addon-story-editor',
      // アドオンの既定は無効だが、このサンプルでは有効にしている。パネルの「実行」を押すと
      // `claude` がファイル編集を確認なしで許可する設定（acceptEdits）で起動する。止めるには false
      options: { agent: agentCommand ? { command: agentCommand, args: [] } : true },
    },
  ],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
};

export default config;
