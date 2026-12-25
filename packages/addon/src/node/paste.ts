import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { parseSync } from 'oxc-parser';
import { getProjectRoot } from 'storybook/internal/common';
import {
  type CsfFile,
  collectImportBindings,
  createStoryReferenceResolver,
  metaObject,
  parseExpression,
  propertyValue,
  type ReferenceContext,
  resolveEffectiveRender,
  returnedExpression,
  unwrapExpression,
} from 'storybook/internal/csf-tools';
import { componentToJsx, type ComponentClip, parseClip } from '../shared/component.ts';
import { PARAM_KEY, type PasteRequest, type PasteResult } from '../shared/protocol.ts';
import { findObject, readStory, save, StoryEditorError } from './story-file.ts';

const openStoryReferences = createStoryReferenceResolver();
const JSX_FILE = /\.[jt]sx$/;
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const COMPONENT_REFERENCE = /^[\p{ID_Start}$_][\p{ID_Continue}$.]*$/u;

export type ExportKind = 'named' | 'default';

/** How a source file exports `name`, or undefined when it does not. Static `export` forms only */
export function exportKind(code: string, filename: string, name: string): ExportKind | undefined {
  const { program, errors } = parseSync(filename, code);
  if (errors.length > 0) return undefined;
  let result: ExportKind | undefined;
  for (const node of program.body as any[]) {
    if (node.type === 'ExportNamedDeclaration') {
      const declaration = node.declaration;
      if (declaration?.id?.name === name) return 'named';
      if (declaration?.declarations?.some((item: any) => item.id?.name === name)) return 'named';
      if (
        node.specifiers?.some((item: any) => (item.exported?.name ?? item.exported?.value) === name)
      ) {
        return 'named';
      }
    } else if (node.type === 'ExportDefaultDeclaration') {
      const declaration = node.declaration;
      if (declaration?.id?.name === name || declaration?.name === name) result = 'default';
    }
  }
  return result;
}

/** Resolve a component file from a clip. It must be a source file inside the project */
async function resolveComponentFile(file: string, cwd: string, root: string) {
  const resolved = await realpath(resolve(cwd, file)).catch(() => {
    throw new StoryEditorError(`File not found: ${file}`);
  });
  const fromRoot = relative(await realpath(root), resolved);
  if (
    isAbsolute(fromRoot) ||
    fromRoot.split(/[\\/]/).includes('..') ||
    fromRoot.split(/[\\/]/).includes('node_modules') ||
    !SOURCE_FILE.test(resolved)
  ) {
    throw new StoryEditorError('Only source files inside the project can be pasted');
  }
  return resolved;
}

/** The module specifier a story file uses to import a component file: relative, without extension */
export function importSpecifier(storyFile: string, componentFile: string) {
  const path = relative(dirname(storyFile), componentFile).split(sep).join('/');
  const withoutExtension = path.replace(/\.[cm]?[jt]sx?$/, '');
  return withoutExtension.startsWith('.') ? withoutExtension : `./${withoutExtension}`;
}

const stripExtension = (id: string) => id.replace(/\.[cm]?[jt]sx?$/, '');

/** The name a component is imported under in this story file, adding the import when needed */
function ensureImport(csf: CsfFile, clip: ComponentClip, specifier: string, kind: ExportKind) {
  const wanted = kind === 'default' ? 'default' : clip.name;
  for (const [local, binding] of collectImportBindings(csf.editor.program)) {
    if (stripExtension(binding.importId) === specifier && binding.importName === wanted)
      return local;
  }

  const taken = csf.editor.scopes.program.bindings;
  let local = clip.name;
  for (let n = 2; taken.has(local); n++) local = `${clip.name}${n}`;

  const result = csf.setImport(
    kind === 'default' ? local : [local === clip.name ? local : `${clip.name} as ${local}`],
    specifier,
  );
  if (!result.ok) throw new StoryEditorError(`Cannot add the import: ${result.diagnostic.message}`);
  return local;
}

/** `render` function text with `jsx` added after what it returns */
function renderWith(csf: CsfFile, fn: any, jsx: string) {
  const returned = fn.type === 'FunctionDeclaration' ? undefined : returnedExpression(fn);
  const body = returnedExpression(fn) ?? returned;
  if (!body || fn.async || fn.generator) {
    throw new StoryEditorError(
      'Cannot paste: the story render function must be a single expression or a single return',
    );
  }

  const text = csf.editor.source(fn);
  // `render() {}` written as a method has no `function` keyword of its own
  const prefix = text.startsWith('(') && fn.type === 'FunctionExpression' ? 'function ' : '';
  const start = body.start - fn.start;
  const end = body.end - fn.start;

  const inner: any = unwrapExpression(body);
  const innerText = csf.editor.source(inner);
  let replacement: string;
  if (inner.type === 'JSXFragment' && innerText.endsWith('</>')) {
    replacement = `${innerText.slice(0, -3)}${jsx}</>`;
  } else if (inner.type === 'JSXElement' || inner.type === 'JSXFragment') {
    replacement = `<>${innerText}${jsx}</>`;
  } else {
    replacement = `<>{${csf.editor.source(body)}}${jsx}</>`;
  }
  return `${prefix}${text.slice(0, start)}${replacement}${text.slice(end)}`;
}

/**
 * Add a component to the end of what a story renders: the story gets its own `render` that returns
 * what it rendered before, followed by the component.
 */
export function pasteInCsf(
  csf: CsfFile,
  exportName: string,
  clip: ComponentClip,
  specifier: string,
  kind: ExportKind,
  /** Lets `{ ...OtherStory }` be followed to the render function it brings along */
  references?: ReferenceContext,
) {
  let failure: unknown;
  const kept = csf.transaction(() => {
    try {
      const local = ensureImport(csf, clip, specifier, kind);
      const jsx = componentToJsx(clip, local);
      const story = findObject(csf, exportName);
      const render = resolveEffectiveRender(csf, exportName, references);

      let text: string;
      if (render.kind === 'missing') {
        const component = propertyValue(metaObject(csf), 'component');
        const main = component && csf.editor.source(component);
        if (!main || !COMPONENT_REFERENCE.test(main)) {
          throw new StoryEditorError(
            'Cannot paste: the story has no render function and the meta has no component to render',
          );
        }
        text = `(args) => <><${main} {...args} />${jsx}</>`;
      } else if (render.kind === 'resolved') {
        text = renderWith(csf, render.node, jsx);
      } else {
        throw new StoryEditorError(
          'Cannot paste: the render function of this story cannot be read',
        );
      }

      const result = story.set(['render'], parseExpression(text) as never);
      if (!result.ok) {
        throw new StoryEditorError(`Cannot write render: ${result.diagnostic.message}`);
      }
    } catch (error) {
      failure = error;
      return false;
    }
    return true;
  });
  if (failure) throw failure;
  if (!kept) throw new StoryEditorError(`Could not paste into ${exportName}`);
}

export async function pasteComponent(
  storyFile: string,
  { storyId, clip: input }: PasteRequest,
  cwd = process.cwd(),
  root = getProjectRoot(),
): Promise<PasteResult> {
  if (!JSX_FILE.test(storyFile)) {
    throw new StoryEditorError('Components can be pasted only into .tsx or .jsx story files');
  }
  const clip = parseClip(input);
  if (typeof clip === 'string') throw new StoryEditorError(clip);

  const componentFile = await resolveComponentFile(clip.file, cwd, root);
  const kind = exportKind(await readFile(componentFile, 'utf8'), componentFile, clip.name);
  if (!kind) {
    throw new StoryEditorError(
      `${clip.name} is not exported from ${clip.file}, so it cannot be imported`,
    );
  }

  const { csf, story } = await readStory(storyFile, storyId);
  // A design page renders its document and never calls `render`, so a paste would be written and never shown.
  // Only a document that is there to read counts: a story built from a spread or a call is not refused
  const found = csf.storyObject(story.exportName!);
  if (found?.ok && found.object.inspect(['parameters', PARAM_KEY, 'design']).kind === 'value') {
    throw new StoryEditorError(
      'A design page cannot take a pasted component. Add one from the palette instead',
    );
  }
  // Both paths must be real paths, or the relative import can climb through a symlink
  const specifier = importSpecifier(await realpath(storyFile), componentFile);
  pasteInCsf(csf, story.exportName!, clip, specifier, kind, {
    editor: csf.editor,
    filePath: storyFile,
    ...openStoryReferences(),
  });
  await save(storyFile, csf);
  return { name: clip.name, exportName: story.exportName!, omitted: clip.omitted };
}
