import { writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { toId } from 'storybook/internal/csf';
import { formatFileContent } from 'storybook/internal/common';
import type { NewScreenRequest, NewScreenResult } from '../shared/protocol.ts';
import { StoryEditorError } from './story-file.ts';

const NAME = /^[A-Z][A-Za-z0-9]{0,39}$/;
/** Names the Windows file system reserves: a file called `Con.stories.tsx` cannot be opened there */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

/** The text of a story file that holds one empty design page */
export function screenSource(name: string) {
  return `// A design page: the story renders the document in \`design\` instead of a component
export default {
  title: 'Screens/${name}',
};

export const Default = {
  parameters: {
    storyEditor: { design: { version: 1, nodes: [] } },
  },
};
`;
}

/** The file a new screen is written to, or why the name cannot be one */
export function screenFile(neighbor: string, name: unknown) {
  if (typeof name !== 'string' || !NAME.test(name) || RESERVED.test(name)) {
    throw new StoryEditorError(
      'The name must start with a capital letter and use only letters and digits (at most 40)',
    );
  }
  return join(dirname(neighbor), `${name}.stories.tsx`);
}

/**
 * Writes `<Name>.stories.tsx` next to `neighbor` (a story file of the project that the caller has
 * already checked). A file that exists is never touched, and the name is held to what can be both a
 * file name and an export, so a request cannot reach another directory or write anything else.
 */
export async function createScreen(
  neighbor: string,
  { name }: Pick<NewScreenRequest, 'name'>,
  cwd = process.cwd(),
): Promise<NewScreenResult> {
  const file = screenFile(neighbor, name);
  const content = await formatFileContent(file, screenSource(name));
  try {
    await writeFile(file, content, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new StoryEditorError(`${relative(cwd, file)} already exists`);
    }
    throw error;
  }
  return { storyId: toId(`Screens/${name}`, 'Default'), file: relative(cwd, file) };
}
