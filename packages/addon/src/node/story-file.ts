import { realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { formatFileContent, getProjectRoot } from 'storybook/internal/common';
import { sanitize, storyNameFromExport, toId } from 'storybook/internal/csf';
import { type CsfFile, printCsf, readCsf, unwrapExpression } from 'storybook/internal/csf-tools';
import { type ArgValue, isCleanArgs, sanitizeArgs } from '../shared/args.ts';
import { MAX_CLASS_CHANGES, normalizeClasses } from '../shared/classes.ts';
import {
  addedEmbeds,
  boundArgs,
  type DesignDoc,
  embedRefusal,
  sanitizeDesign,
} from '../shared/design.ts';
import {
  isOverrideSelector,
  MAX_OVERRIDES,
  MAX_STYLE_KEYS,
  styleEntries,
} from '../shared/overrides.ts';
import {
  type DuplicateRequest,
  type DuplicateResult,
  type ElementOverride,
  MAX_TEXT_LENGTH,
  PARAM_KEY,
  type SaveRequest,
} from '../shared/protocol.ts';

/** An error whose message can be shown to the user as is */
export class StoryEditorError extends Error {}

const STORY_FILE = /\.(stories|story)\.[cm]?[jt]sx?$/;
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;

/** Resolves an importPath received from the client, restricting it to story files inside the project */
export async function resolveStoryFile(
  importPath: unknown,
  cwd = process.cwd(),
  root = getProjectRoot(),
): Promise<string> {
  if (typeof importPath !== 'string' || !STORY_FILE.test(importPath)) {
    throw new StoryEditorError('Only story files (*.stories.*) can be edited');
  }
  const file = await realpath(resolve(cwd, importPath)).catch(() => {
    throw new StoryEditorError(`File not found: ${importPath}`);
  });
  const fromRoot = relative(await realpath(root), file);
  if (isAbsolute(fromRoot) || fromRoot.split(/[\\/]/)[0] === '..' || !STORY_FILE.test(file)) {
    throw new StoryEditorError('Files outside the project cannot be edited');
  }
  return file;
}

/** Text is not truncated. A truncated text would differ from the draft, and the draft could never be cleared */
function checkedText(value: unknown, name: string) {
  if (typeof value !== 'string') throw new StoryEditorError(`${name} must be a string`);
  if (value.length > MAX_TEXT_LENGTH) {
    throw new StoryEditorError(`${name} is too long (max ${MAX_TEXT_LENGTH} characters)`);
  }
  return value;
}

/** Narrows overrides that came from the client down to a form that is safe to save */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function sanitizeOverrides(input: unknown): ElementOverride[] {
  if (!Array.isArray(input)) throw new StoryEditorError('Invalid overrides format');
  if (input.length > MAX_OVERRIDES) {
    throw new StoryEditorError(`Too many edited elements (max ${MAX_OVERRIDES})`);
  }
  const sanitized = input.map((item) => {
    const { selector, tag, label, source, hidden, text, textFrom, style, classes } = (item ??
      {}) as ElementOverride;
    if (
      typeof selector !== 'string' ||
      !isOverrideSelector(selector) ||
      typeof tag !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(tag)
    ) {
      throw new StoryEditorError('Invalid override selector');
    }
    const result: ElementOverride = {
      selector,
      tag,
      // The editor writes at most 200 characters, so this changes nothing a real save contains.
      // One line only: both go into the agent's prompt, where a line break could start a section
      label: oneLine(String(label ?? tag)).slice(0, 300),
    };
    if (typeof source === 'string') result.source = oneLine(source).slice(0, 300);
    if (hidden === true) result.hidden = true;
    if (text !== undefined && checkedText(text, 'text').trim()) {
      result.text = text;
      if (textFrom !== undefined) result.textFrom = checkedText(textFrom, 'textFrom');
    }
    // styleEntries checks the name format and the safety of the value (same criteria as the
    // manager and the preview). Entries that fail the check are not saved
    if (style && typeof style === 'object' && Object.keys(style).length > MAX_STYLE_KEYS) {
      throw new StoryEditorError(
        `Too many style properties on one element (max ${MAX_STYLE_KEYS})`,
      );
    }
    const entries = styleEntries(style && typeof style === 'object' ? style : undefined);
    if (entries.length > 0) result.style = Object.fromEntries(entries);
    if (classes !== undefined) {
      const lists = classes as { add?: unknown; remove?: unknown } | null;
      if (
        !lists ||
        typeof lists !== 'object' ||
        Array.isArray(lists) ||
        [lists.add, lists.remove].some(
          (list) => list !== undefined && (!Array.isArray(list) || list.length > MAX_CLASS_CHANGES),
        )
      ) {
        // Refused rather than cut: a list cut to the limit would drop names without a word
        throw new StoryEditorError(`Invalid classes (at most ${MAX_CLASS_CHANGES} names per list)`);
      }
      // Names that are not class names are dropped, as invalid style entries are
      const normalized = normalizeClasses(lists);
      if (normalized) result.classes = normalized;
    }
    return result;
  });
  // The manager edits the first override of a selector and the preview applies the last, so a
  // file that has two would be shown differently in each: keep the first
  const seen = new Set<string>();
  return sanitized.filter((item) => !seen.has(item.selector) && seen.add(item.selector));
}

export async function parseStoryFile(file: string) {
  return (await readCsf(file, { makeTitle: (title) => title || 'story-editor' })).parse();
}

/** The story of an id in a parsed file */
export function storyOf(csf: CsfFile, storyId: string) {
  const slug = storyId.split('--')[1];
  const story = slug ? csf.stories.find((item) => item.id.endsWith(`--${slug}`)) : undefined;
  if (!story) throw new StoryEditorError(`Story not found: ${storyId}`);
  return story;
}

export async function readStory(file: string, storyId: string) {
  const csf = await parseStoryFile(file);
  return { csf, story: storyOf(csf, storyId) };
}

export function findObject(csf: CsfFile, exportName: string) {
  const found = csf.storyObject(exportName);
  if (!found) throw new StoryEditorError(`${exportName} cannot be edited automatically`);
  if (!found.ok) {
    throw new StoryEditorError(
      `${exportName} cannot be edited automatically: ${found.diagnostic.message}`,
    );
  }
  return found.object;
}

/** The document a request carries, checked. `null` is "no document" and `undefined` is "leave it" */
export function sanitizeDesignInput(input: unknown): DesignDoc | null | undefined {
  if (input === undefined || input === null) return input;
  const result = sanitizeDesign(input);
  if (!result.ok) throw new StoryEditorError(`Invalid design: ${result.error}`);
  return result.doc;
}

/**
 * With `embedStory` or `webComponents` off a document may keep the embedded stories, or the custom
 * elements, the story's file already has, and may not gain or change one (a save of a page that has
 * one must still work). What the file has is read from the file, not from the request
 */
function checkMarks(
  csf: CsfFile,
  exportName: string,
  document: DesignDoc | null | undefined,
  allow: { embed: boolean; element: boolean },
) {
  if (!document || (allow.embed && allow.element)) return;
  const story = findObject(csf, exportName);
  const path = ['parameters', PARAM_KEY, 'design'];
  const saved =
    story.inspect(path).kind === 'value' ? sanitizeDesign(story.getValue(path)) : undefined;
  const before = saved?.ok ? saved.doc : undefined;
  for (const mark of ['embed', 'element'] as const) {
    if (allow[mark]) continue;
    const added = addedEmbeds(before, document, mark);
    if (added.length > 0) throw new StoryEditorError(embedRefusal(added, mark));
  }
}

/**
 * Writes `parameters.storyEditor`: the overrides and, on a design page, the document. With
 * `design` undefined the document the story already has is kept as it is, so saving edits to a
 * page never loses its structure; a document that cannot be read from the file is not replaced.
 */
function writeOverrides(
  csf: CsfFile,
  exportName: string,
  overrides: ElementOverride[],
  design?: DesignDoc | null,
): DesignDoc | undefined {
  const story = findObject(csf, exportName);
  // Setting down to `storyEditor.overrides` would complicate the case where the spread source has
  // no storyEditor, so replace `storyEditor` as a whole
  const path = ['parameters', PARAM_KEY];

  let kept: DesignDoc | undefined;
  if (design === undefined) {
    const existing = story.inspect([...path, 'design']);
    if (existing.kind === 'value') {
      const doc = sanitizeDesign(story.getValue([...path, 'design']));
      if (!doc.ok)
        throw new StoryEditorError(`The design in this story is not valid: ${doc.error}`);
      kept = doc.doc;
    } else if (existing.kind !== 'missing' && story.inspect(path).kind === 'value') {
      // `storyEditor` is written out here but its `design` is not (a variable, say). When the
      // whole of `storyEditor` is unreadable (inherited through a spread) nothing is known, and the
      // caller's own copy of the document is what gets written
      throw new StoryEditorError(
        `${exportName} has a design that cannot be rewritten automatically`,
      );
    }
  }
  const document = design === undefined ? kept : (design ?? undefined);
  const value = (list: ElementOverride[]) =>
    ({
      ...(list.length > 0 || !document ? { overrides: list } : {}),
      ...(document ? { design: document } : {}),
    }) as never;
  const assign = (list: ElementOverride[]) => story.set(path, value(list));

  let result;
  if (overrides.length > 0 || document) {
    result = assign(overrides);
  } else if (story.inspect(path).kind !== 'missing') {
    result = story.remove(path);
    if (!result.ok) {
      // It cannot be removed when inherited from a spread source, so cancel it with an empty array
      result = assign([]);
    } else {
      const value =
        story.inspect(['parameters']).kind === 'value' && story.getValue(['parameters']);
      if (value && typeof value === 'object' && Object.keys(value).length === 0) {
        story.remove(['parameters']);
      }
    }
  }
  if (result && !result.ok) {
    throw new StoryEditorError(`Cannot rewrite parameters: ${result.diagnostic.message}`);
  }
  return document;
}

/**
 * Duplicates a story's definition as is and appends it to the end of the file as a new export.
 * The built-in SAVE_STORY is not used because it empties args when duplicating.
 */
export function duplicateInCsf(
  csf: CsfFile,
  exportName: string,
  newName: string,
  overrides?: ElementOverride[],
  design?: DesignDoc | null,
  args?: unknown,
) {
  if (!IDENTIFIER.test(newName)) {
    throw new StoryEditorError(`Cannot use as an export name: ${newName}`);
  }
  if (csf.editor.scopes.program.bindings.has(newName)) {
    throw new StoryEditorError(`${newName} is already used in this file`);
  }
  const slug = sanitize(storyNameFromExport(newName));
  if (csf.stories.some((item) => item.id.endsWith(`--${slug}`))) {
    throw new StoryEditorError(`${newName} collides with the ID of an existing story`);
  }

  const lookup = csf.storyObject(exportName);
  if (lookup && !lookup.ok && lookup.diagnostic.code === 'aliased-story') {
    throw new StoryEditorError('Cannot duplicate: defined as an alias of another story');
  }
  const target = lookup?.ok ? lookup.object.target : lookup?.diagnostic.target;
  const node: any =
    target?.kind === 'story'
      ? csf.editor.scopes.program.bindings.get(target.localName)?.node
      : undefined;
  if (node?.type !== 'VariableDeclarator' || !node.init) {
    throw new StoryEditorError(
      'Cannot duplicate stories written this way (only const declarations are supported)',
    );
  }
  const isFactory = csf.stories.find((item) => item.exportName === exportName)?.factory;
  const init: any = unwrapExpression(node.init);
  if (!isFactory && ['ArrowFunctionExpression', 'CallExpression'].includes(init.type)) {
    throw new StoryEditorError('Duplicating CSF2 stories is not supported');
  }
  const typeAnnotation = node.id.typeAnnotation ? csf.editor.source(node.id.typeAnnotation) : '';

  let failure: unknown;
  const kept = csf.transaction(() => {
    try {
      csf.appendStatement(
        `export const ${newName}${typeAnnotation} = ${csf.editor.source(node.init)};`,
      );
      csf.editor.commit();
      const copy = findObject(csf, newName);
      if (copy.inspect(['name']).kind !== 'missing') {
        const removed = copy.remove(['name']);
        if (!removed.ok) copy.set(['name'], storyNameFromExport(newName));
      }
      const written = overrides ? writeOverrides(csf, newName, overrides, design) : undefined;
      writeArgs(csf, newName, args, written);
    } catch (error) {
      failure = error;
      return false;
    }
    return true;
  });
  if (failure) throw failure;
  if (!kept) throw new StoryEditorError(`Could not duplicate ${exportName}`);
}

export async function save(file: string, csf: CsfFile) {
  await writeFile(file, await formatFileContent(file, printCsf(csf).code));
}

export async function duplicateStory(
  file: string,
  { storyId, newName, overrides, design, args }: DuplicateRequest,
  allowDesign = true,
  allowArgs = true,
  allowEmbed = true,
  allowElement = true,
): Promise<DuplicateResult> {
  if (design !== undefined && design !== null && !allowDesign) {
    throw new StoryEditorError('Design pages are turned off (addon option "features")');
  }
  if (args !== undefined && !allowArgs) {
    throw new StoryEditorError('Args are turned off (addon option "features")');
  }
  const { csf, story } = await readStory(file, storyId);
  const document = sanitizeDesignInput(design);
  checkMarks(csf, story.exportName!, document, { embed: allowEmbed, element: allowElement });
  duplicateInCsf(
    csf,
    story.exportName!,
    newName,
    overrides && sanitizeOverrides(overrides),
    document,
    args,
  );
  await save(file, csf);
  const componentId = storyId.split('--')[0]!;
  return { newStoryId: toId(componentId, storyNameFromExport(newName)), exportName: newName };
}

/** The controls an arg gets when the page follows it: a text field, a number field or a switch */
const controlFor = (value: ArgValue) =>
  typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text';

/**
 * Sets args in the story's `args` object, one by one, so that the args the file has are kept. A
 * name and a value are checked again here (they come from a request); a request with anything that
 * is not valid is refused whole. An arg that the page follows also gets an `argTypes` entry of a fixed shape if the story has
 * none for it, so the Controls panel shows a field for it
 */
function writeArgs(csf: CsfFile, exportName: string, input: unknown, document?: DesignDoc) {
  if (input === undefined) return;
  // Refused, not cut: a save that quietly leaves an arg out would say "Saved" and not be
  if (!isCleanArgs(input)) {
    throw new StoryEditorError(
      'The args cannot be saved: a name must be a letter or _ followed by letters, digits and _, a value must be text of at most 2000 characters, a number or true/false, and there can be at most 50',
    );
  }
  const args = sanitizeArgs(input);
  const names = Object.keys(args);
  if (names.length === 0) return;
  const story = findObject(csf, exportName);
  const followed = new Set(document ? boundArgs(document) : []);
  for (const name of names) {
    const result = story.set(['args', name], args[name] as never);
    if (!result.ok) {
      throw new StoryEditorError(
        `Cannot write the arg "${name}" (the story's args are not written out in its file): ${result.diagnostic.message}`,
      );
    }
    if (followed.has(name) && story.inspect(['argTypes', name]).kind === 'missing') {
      const typed = story.set(['argTypes', name], { control: controlFor(args[name]!) } as never);
      if (!typed.ok) {
        throw new StoryEditorError(
          `Cannot write the control of the arg "${name}": ${typed.diagnostic.message}`,
        );
      }
    }
  }
}

export async function saveOverrides(
  file: string,
  { storyId, overrides, design, args }: SaveRequest,
  allowDesign = true,
  allowArgs = true,
  allowEmbed = true,
  allowElement = true,
) {
  if (design !== undefined && !allowDesign) {
    throw new StoryEditorError('Design pages are turned off (addon option "features")');
  }
  if (args !== undefined && !allowArgs) {
    throw new StoryEditorError('Args are turned off (addon option "features")');
  }
  const document = sanitizeDesignInput(design);
  const { csf, story } = await readStory(file, storyId);
  checkMarks(csf, story.exportName!, document, { embed: allowEmbed, element: allowElement });
  const written = writeOverrides(csf, story.exportName!, sanitizeOverrides(overrides), document);
  writeArgs(csf, story.exportName!, args, written);
  await save(file, csf);
}
