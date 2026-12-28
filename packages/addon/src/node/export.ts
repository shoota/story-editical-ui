import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { getProjectRoot } from 'storybook/internal/common';
import {
  type CsfFile,
  collectImportBindings,
  metaObject,
  propertyValue,
} from 'storybook/internal/csf-tools';
import { isStoryId } from '../shared/design.ts';
import {
  type ComponentImport,
  type ImportAnswer,
  isPrintableElement,
  isPrintableImport,
} from '../shared/export.ts';
import { type ExportImportsRequest, MAX_EXPORT_STORIES } from '../shared/protocol.ts';
import { parseStoryFile, resolveStoryFile, StoryEditorError, storyOf } from './story-file.ts';

// Which component each story of a design page renders, and how its story file imports it, so
// that exported code can import it the same way. Read-only: nothing here writes a file.

const TAG_REFERENCE =
  /^[\p{ID_Start}$_][\p{ID_Continue}$]*(?:\.[\p{ID_Start}$_][\p{ID_Continue}$]*)*$/u;

/** How a story file imports the component its stories render, or why it cannot be said */
export function componentImportOf(csf: CsfFile): ImportAnswer {
  const component = propertyValue(metaObject(csf), 'component');
  const text = component ? csf.editor.source(component) : undefined;
  if (!text) return { error: 'The stories of this component declare no `component`' };
  // `component: 'my-button'`: a custom element is written as its tag, with nothing to import
  const literal = component as { type?: string; value?: unknown } | undefined;
  if (
    (literal?.type === 'Literal' || literal?.type === 'StringLiteral') &&
    typeof literal.value === 'string'
  ) {
    const answer = { element: literal.value };
    return isPrintableElement(answer)
      ? answer
      : { error: 'The component is a string that is not the name of a custom element' };
  }
  if (!TAG_REFERENCE.test(text)) {
    return { error: 'The component is not a name, or a member of one, that JSX can use' };
  }
  const local = text.split('.')[0]!;
  const binding = collectImportBindings(csf.editor.program).get(local);
  if (!binding) {
    return { error: `${local} is not imported by its story file (it is defined there)` };
  }
  const answer = {
    source: binding.importId,
    imported: binding.importName,
    local,
    tag: text,
  };
  return isPrintableImport(answer)
    ? answer
    : { error: `The import of ${local.slice(0, 40)} cannot be written as code` };
}

/**
 * The import as it reads from `target`: a relative module is relative to the story file that
 * imports it, so it is made relative to the file the code goes next to. A package or an alias is
 * the same wherever the file is
 */
function rebased(answer: ComponentImport, from: string, target: string): ImportAnswer {
  const { source } = answer;
  const relativeModule =
    source === '.' || source === '..' || source.startsWith('./') || source.startsWith('../');
  if (!relativeModule) return answer;
  const path = relative(dirname(target), resolve(dirname(from), source));
  // Another drive: there is no way to write the module relative to the page
  if (isAbsolute(path)) return { error: 'The import cannot be written relative to the page' };
  const posix = path.split(sep).join('/');
  // A folder name that starts with a dot (`.storybook`) is a name, not a way up
  const moved = {
    ...answer,
    source: posix === '' ? '.' : posix === '..' || posix.startsWith('../') ? posix : `./${posix}`,
  };
  return isPrintableImport(moved) ? moved : { error: 'The import cannot be written as code' };
}

/**
 * The imports of the components of the stories in `request`, by story id. A story whose file is not
 * a story file of the project, or has no component to import, gets a reason and does not fail the
 * rest. The paths and ids come from the client, so each is checked here.
 */
export async function resolveExportImports(
  request: ExportImportsRequest,
  cwd = process.cwd(),
  root = getProjectRoot(),
): Promise<Record<string, ImportAnswer>> {
  const stories = request?.stories;
  if (!Array.isArray(stories) || stories.length > MAX_EXPORT_STORIES) {
    throw new StoryEditorError(`Export takes at most ${MAX_EXPORT_STORIES} stories at a time`);
  }
  const target = await resolveStoryFile(request.target, cwd, root);
  const answers = new Map<string, ImportAnswer>();
  // The stories of a component share one file: it is parsed once for all of them
  const parsed = new Map<string, Promise<CsfFile>>();
  for (const item of stories) {
    const storyId: unknown = item?.storyId;
    if (!isStoryId(storyId) || answers.has(storyId)) continue;
    try {
      const file = await resolveStoryFile(item.importPath, cwd, root);
      if (!parsed.has(file)) parsed.set(file, parseStoryFile(file));
      const csf = await parsed.get(file)!;
      storyOf(csf, storyId);
      const answer = componentImportOf(csf);
      answers.set(
        storyId,
        'error' in answer || 'element' in answer ? answer : rebased(answer, file, target),
      );
    } catch (error) {
      answers.set(storyId, {
        error: error instanceof StoryEditorError ? error.message : 'The story could not be read',
      });
    }
  }
  return Object.fromEntries(answers);
}
