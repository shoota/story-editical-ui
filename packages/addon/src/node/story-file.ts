import { realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { formatFileContent, getProjectRoot } from 'storybook/internal/common';
import { sanitize, storyNameFromExport, toId } from 'storybook/internal/csf';
import { type CsfFile, printCsf, readCsf, unwrapExpression } from 'storybook/internal/csf-tools';
import { styleEntries } from '../shared/overrides.ts';
import {
  type DuplicateRequest,
  type DuplicateResult,
  type ElementOverride,
  MAX_TEXT_LENGTH,
  PARAM_KEY,
  type SaveRequest,
} from '../shared/protocol.ts';

/** ユーザーにそのまま表示してよいエラー */
export class StoryEditorError extends Error {}

const STORY_FILE = /\.(stories|story)\.[cm]?[jt]sx?$/;
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;

/** client から受け取った importPath を、プロジェクト内の Story ファイルに限定して解決する */
export async function resolveStoryFile(
  importPath: unknown,
  cwd = process.cwd(),
  root = getProjectRoot(),
): Promise<string> {
  if (typeof importPath !== 'string' || !STORY_FILE.test(importPath)) {
    throw new StoryEditorError('Story ファイル（*.stories.*）以外は編集できません');
  }
  const file = await realpath(resolve(cwd, importPath)).catch(() => {
    throw new StoryEditorError(`ファイルが見つかりません: ${importPath}`);
  });
  const fromRoot = relative(await realpath(root), file);
  if (isAbsolute(fromRoot) || fromRoot.split(/[\\/]/)[0] === '..' || !STORY_FILE.test(file)) {
    throw new StoryEditorError('プロジェクト外のファイルは編集できません');
  }
  return file;
}

/** 文言は切り詰めない。切り詰めると、下書きと保存した内容が一致せず下書きが消えなくなる */
function checkedText(value: unknown, name: string) {
  if (typeof value !== 'string') throw new StoryEditorError(`${name} は文字列にしてください`);
  if (value.length > MAX_TEXT_LENGTH) {
    throw new StoryEditorError(`${name} が長すぎます（${MAX_TEXT_LENGTH} 文字まで）`);
  }
  return value;
}

/** client 由来の override を、保存してよい形に絞り込む */
export function sanitizeOverrides(input: unknown): ElementOverride[] {
  if (!Array.isArray(input)) throw new StoryEditorError('overrides の形式が不正です');
  return input.map((item) => {
    const { selector, tag, label, source, hidden, text, textFrom, style } = (item ??
      {}) as ElementOverride;
    if (typeof selector !== 'string' || typeof tag !== 'string' || /[{}]/.test(selector)) {
      throw new StoryEditorError('override の selector が不正です');
    }
    const result: ElementOverride = { selector, tag, label: String(label ?? tag) };
    if (typeof source === 'string') result.source = source;
    if (hidden === true) result.hidden = true;
    if (text !== undefined && checkedText(text, 'text').trim()) {
      result.text = text;
      if (textFrom !== undefined) result.textFrom = checkedText(textFrom, 'textFrom');
    }
    // 名前の形式・値の安全性の検査は styleEntries が行う（manager・preview と同じ基準）。
    // 検査を通らない項目は保存しない
    const entries = styleEntries(style && typeof style === 'object' ? style : undefined);
    if (entries.length > 0) result.style = Object.fromEntries(entries);
    return result;
  });
}

async function readStory(file: string, storyId: string) {
  const csf = (await readCsf(file, { makeTitle: (title) => title || 'story-editor' })).parse();
  const slug = storyId.split('--')[1];
  const story = slug ? csf.stories.find((item) => item.id.endsWith(`--${slug}`)) : undefined;
  if (!story) throw new StoryEditorError(`Story が見つかりません: ${storyId}`);
  return { csf, story };
}

function findObject(csf: CsfFile, exportName: string) {
  const found = csf.storyObject(exportName);
  if (!found) throw new StoryEditorError(`${exportName} は自動編集できません`);
  if (!found.ok) {
    throw new StoryEditorError(`${exportName} は自動編集できません: ${found.diagnostic.message}`);
  }
  return found.object;
}

function writeOverrides(csf: CsfFile, exportName: string, overrides: ElementOverride[]) {
  const story = findObject(csf, exportName);
  // `storyEditor.overrides` まで掘って set すると、spread 元に storyEditor が無い場合の
  // コードが複雑になるので、`storyEditor` を丸ごと置き換える
  const path = ['parameters', PARAM_KEY];
  const assign = (list: ElementOverride[]) => story.set(path, { overrides: list } as never);

  let result;
  if (overrides.length > 0) {
    result = assign(overrides);
  } else if (story.inspect(path).kind !== 'missing') {
    result = story.remove(path);
    if (!result.ok) {
      // spread 元から引き継いでいる場合は削除できないので、空配列で打ち消す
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
    throw new StoryEditorError(`parameters を書き換えられません: ${result.diagnostic.message}`);
  }
}

/**
 * Story の定義をそのまま複製して、新しい export としてファイル末尾に追加する。
 * 組み込みの SAVE_STORY は複製時に args を空にするため使わない。
 */
export function duplicateInCsf(
  csf: CsfFile,
  exportName: string,
  newName: string,
  overrides?: ElementOverride[],
) {
  if (!IDENTIFIER.test(newName)) {
    throw new StoryEditorError(`export 名として使えません: ${newName}`);
  }
  if (csf.editor.scopes.program.bindings.has(newName)) {
    throw new StoryEditorError(`${newName} はこのファイルで使用済みです`);
  }
  const slug = sanitize(storyNameFromExport(newName));
  if (csf.stories.some((item) => item.id.endsWith(`--${slug}`))) {
    throw new StoryEditorError(`${newName} は既存の Story と ID が衝突します`);
  }

  const lookup = csf.storyObject(exportName);
  if (lookup && !lookup.ok && lookup.diagnostic.code === 'aliased-story') {
    throw new StoryEditorError('別の Story の別名として定義されているため複製できません');
  }
  const target = lookup?.ok ? lookup.object.target : lookup?.diagnostic.target;
  const node: any =
    target?.kind === 'story'
      ? csf.editor.scopes.program.bindings.get(target.localName)?.node
      : undefined;
  if (node?.type !== 'VariableDeclarator' || !node.init) {
    throw new StoryEditorError('この書き方の Story は複製できません（const 定義のみ対応）');
  }
  const isFactory = csf.stories.find((item) => item.exportName === exportName)?.factory;
  const init: any = unwrapExpression(node.init);
  if (!isFactory && ['ArrowFunctionExpression', 'CallExpression'].includes(init.type)) {
    throw new StoryEditorError('CSF2 形式の Story の複製は未対応です');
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
      if (overrides) writeOverrides(csf, newName, overrides);
    } catch (error) {
      failure = error;
      return false;
    }
    return true;
  });
  if (failure) throw failure;
  if (!kept) throw new StoryEditorError(`${exportName} を複製できませんでした`);
}

async function save(file: string, csf: CsfFile) {
  await writeFile(file, await formatFileContent(file, printCsf(csf).code));
}

export async function duplicateStory(
  file: string,
  { storyId, newName, overrides }: DuplicateRequest,
): Promise<DuplicateResult> {
  const { csf, story } = await readStory(file, storyId);
  duplicateInCsf(csf, story.exportName!, newName, overrides && sanitizeOverrides(overrides));
  await save(file, csf);
  const componentId = storyId.split('--')[0]!;
  return { newStoryId: toId(componentId, storyNameFromExport(newName)), exportName: newName };
}

export async function saveOverrides(file: string, { storyId, overrides }: SaveRequest) {
  const { csf, story } = await readStory(file, storyId);
  writeOverrides(csf, story.exportName!, sanitizeOverrides(overrides));
  await save(file, csf);
}
