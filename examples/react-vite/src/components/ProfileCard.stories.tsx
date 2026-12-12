import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProfileCard } from './ProfileCard';

const meta = {
  title: 'Example/ProfileCard',
  component: ProfileCard,
} satisfies Meta<typeof ProfileCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    name: '山田 花子',
    role: 'フロントエンドエンジニア',
    bio: 'デザインシステムと Storybook の運用を担当しています。',
    tags: ['React', 'TypeScript', 'Storybook'],
  },
};

export const NewMember: Story = {
  name: '新メンバー',
  args: {
    ...Default.args,
    name: '佐藤 次郎',
    isNew: true,
  },
};
