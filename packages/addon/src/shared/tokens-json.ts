// Design tokens from a file in the Design Tokens Community Group format (Format Module 2025.10):
// the description, the type and the group of the tokens that the page's stylesheets declare. The
// file never says what a token is worth here (the browser does), it only describes it.

import { clip, isTokenName, type Token, type TokenType } from './tokens.ts';

/** How much of a file is read: the tokens it holds, the objects it nests, how deep, its groups */
export const MAX_JSON_TOKENS = 6000;
export const MAX_JSON_NODES = 60_000;
export const MAX_JSON_DEPTH = 16;
export const MAX_JSON_GROUPS = 1000;
const MAX_DESCRIPTION = 300;
const MAX_SEGMENT = 80;

/** What a token of the file says about the token of the page that has its name */
export interface TokenMeta {
  /** `--color-primary`, from the path `color.primary` */
  name: string;
  /** The groups the token is in, outermost first (`['color']`) */
  group: string[];
  description?: string;
  /** The `$type` as the file writes it (`color`, `dimension`, ...), after the groups' and aliases */
  dtcgType?: string;
}

export interface GroupMeta {
  path: string[];
  description: string;
}

export interface TokensJsonMeta {
  /** The file as the addon option names it (relative to the project) */
  file: string;
  tokens: TokenMeta[];
  groups: GroupMeta[];
  /** Tokens left out: a name that is not a custom property name, a second one with the same name */
  skipped: number;
  /** The file is bigger than what is read (see the limits above) */
  truncated: boolean;
  /** Groups that use `$extends`, whose inherited tokens are not read */
  extended: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether an object has an object of its own that is not a property of the format */
const holds = (node: Record<string, unknown>) =>
  Object.entries(node).some(([key, child]) => !key.startsWith('$') && isObject(child));

// A name of the file that can be part of the name of a custom property
const SEGMENT = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_SEGMENT}}$`);
const DTCG_TYPE = /^[A-Za-z][A-Za-z0-9-]{0,39}$/;
const PREFIX = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,39}$/;

// Controls, the characters that move text (direction marks, embeddings, isolates), the ones that are
// not drawn or are drawn blank (soft hyphen, joiners, fillers, the blank braille cell, tags) and the
// separators of lines. The variation selectors stay: an emoji needs them
const HIDDEN =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2069\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e007f}]+/gu;

/** `clip`, but a pair of UTF-16 units that make one character is not cut in the middle */
function cut(text: string, max: number) {
  if (text.length <= max) return text;
  let end = max - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return `${text.slice(0, end)}\u2026`;
}

/** A text of the file as one line, without the characters that move or hide text on a screen */
export function plainText(value: unknown, max = MAX_DESCRIPTION): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim();
  return text ? cut(text, max) : undefined;
}

/** The types of the format that a token of the page can have, as the addon names them */
// `fontWeight` is not here: a weight can be a word (`bold`), and the page's own reading says which
const TYPES: Record<string, TokenType> = {
  color: 'color',
  dimension: 'length',
  number: 'number',
  duration: 'duration',
  fontFamily: 'font',
  shadow: 'shadow',
};

/** The addon's type for a `$type` of the file; the others (`fontWeight`, `cubicBezier`, `border`, ...) are `other` */
export const tokenTypeOf = (dtcgType: string): TokenType =>
  Object.hasOwn(TYPES, dtcgType) ? TYPES[dtcgType] : 'other';

interface RawToken {
  path: string[];
  value: unknown;
  /** A token written as `{ "$ref": "#/colors/blue/$value" }`, in place of a `$value` */
  ref?: string;
  type?: string;
  groupType?: string;
  description?: string;
}

/** `{color.primary}`: the whole value is a reference to another token */
const aliasTarget = (value: unknown) =>
  typeof value === 'string' ? /^\{([^{}]+)\}$/.exec(value)?.[1] : undefined;

/** `#/colors/blue/$value` (a JSON Pointer) is the token at `colors.blue`; a pointer that is not one is none */
function pointerTarget(ref: string | undefined) {
  if (!ref?.startsWith('#/')) return undefined;
  const parts: string[] = [];
  for (const part of ref.slice(2).split('/')) {
    if (part === '$value') break;
    parts.push(part.replace(/~1/g, '/').replace(/~0/g, '~'));
  }
  return parts.length > 0 ? parts.join('.') : undefined;
}

/**
 * The type of a token, in the order the format gives: its own `$type`, the type of the token it
 * refers to, then the closest group that has one. A reference to nothing, or in a loop, falls back
 * to the group's
 */
function typeOf(
  token: RawToken,
  byPath: Map<string, RawToken>,
  seen = new Set<RawToken>(),
): string | undefined {
  if (token.type !== undefined) return token.type;
  const target = aliasTarget(token.value) ?? pointerTarget(token.ref);
  if (target !== undefined && !seen.has(token) && seen.size < 16) {
    seen.add(token);
    const next = byPath.get(target);
    const found = next && typeOf(next, byPath, seen);
    if (found !== undefined) return found;
  }
  return token.groupType;
}

/** The `--prefix` of the names that a file's tokens are given, or none when it is not one */
export const isTokensPrefix = (prefix: unknown): prefix is string =>
  typeof prefix === 'string' && PREFIX.test(prefix);

/**
 * Reads what the file says about tokens: every object with a `$value` is a token, and the groups
 * around it are its group. The name of the custom property is `--` and the path joined with `-`
 * (with `prefix` first, when there is one): `color.brand.primary` is `--color-brand-primary`.
 * A path that cannot be a custom property name is counted and left out. Nothing here runs the
 * file's text: it is data, read with `JSON.parse` and walked within limits.
 */
export function parseDtcg(json: unknown, prefix = '', file = ''): TokensJsonMeta {
  const raw: RawToken[] = [];
  const groups: GroupMeta[] = [];
  let visited = 0;
  let truncated = false;
  let extended = 0;

  const walk = (node: Record<string, unknown>, path: string[], inherited: string | undefined) => {
    if (++visited > MAX_JSON_NODES || path.length > MAX_JSON_DEPTH) {
      truncated = true;
      return;
    }
    const groupType = typeof node.$type === 'string' ? node.$type : inherited;
    const description = plainText(node.$description);
    if (
      description &&
      path.length > 0 &&
      groups.length < MAX_JSON_GROUPS &&
      path.every((s) => SEGMENT.test(s))
    ) {
      groups.push({ path, description });
    }
    // What a group takes from another one (`$extends`, or `$ref` beside its own tokens) is not read
    if (Object.hasOwn(node, '$extends') || typeof node.$ref === 'string') extended++;
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') && key !== '$root') continue;
      if (!isObject(child)) continue;
      // A token has a `$value`, or a `$ref` and no tokens of its own (which would make it a group)
      if (Object.hasOwn(child, '$value') || (typeof child.$ref === 'string' && !holds(child))) {
        if (raw.length >= MAX_JSON_TOKENS) {
          truncated = true;
          continue;
        }
        raw.push({
          path: [...path, key],
          value: child.$value,
          ref: typeof child.$ref === 'string' ? child.$ref : undefined,
          type: typeof child.$type === 'string' ? child.$type : undefined,
          groupType,
          description: plainText(child.$description),
        });
        visited++;
      } else if (key !== '$root') {
        walk(child, [...path, key], groupType);
      }
    }
  };
  if (isObject(json)) walk(json, [], undefined);

  const byPath = new Map(raw.map((token) => [token.path.join('.'), token]));
  const head = isTokensPrefix(prefix) ? [prefix] : [];
  const tokens: TokenMeta[] = [];
  const names = new Set<string>();
  let skipped = 0;
  for (const token of raw) {
    // `$root` is the token of the group itself: the name has the group's path, and it is in that group
    const isRoot = token.path.at(-1) === '$root';
    const segments = isRoot ? token.path.slice(0, -1) : token.path;
    const name = `--${[...head, ...segments].join('-')}`;
    if (segments.length === 0 || !segments.every((s) => SEGMENT.test(s)) || !isTokenName(name)) {
      skipped++;
      continue;
    }
    if (names.has(name)) {
      skipped++;
      continue;
    }
    names.add(name);
    const type = typeOf(token, byPath);
    tokens.push({
      name,
      group: isRoot ? segments : segments.slice(0, -1),
      ...(token.description ? { description: token.description } : {}),
      ...(type !== undefined && DTCG_TYPE.test(type) ? { dtcgType: type } : {}),
    });
  }
  return { file: clip(file, 200), tokens, groups, skipped, truncated, extended };
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), 1_000_000)
    : 0;

const segments = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value) || value.length > MAX_JSON_DEPTH) return undefined;
  return value.every((s) => typeof s === 'string' && SEGMENT.test(s))
    ? (value as string[])
    : undefined;
};

/**
 * Checks an answer again where it is used: any script in the preview can send a response event,
 * so what the panel shows is bounded here (names, counts, lengths and the type, which is derived
 * from the `$type` and not taken from the answer) and an entry that is not valid is dropped
 */
export function parseTokensJson(input: unknown): TokensJsonMeta | undefined {
  if (!isObject(input) || !Array.isArray(input.tokens)) return undefined;
  const tokens: TokenMeta[] = [];
  const names = new Set<string>();
  for (const item of input.tokens.slice(0, MAX_JSON_TOKENS)) {
    if (!isObject(item)) continue;
    const { name, group, description, dtcgType } = item;
    const path = segments(group);
    if (typeof name !== 'string' || !isTokenName(name) || names.has(name) || !path) continue;
    names.add(name);
    const text = plainText(description);
    tokens.push({
      name,
      group: path,
      ...(text ? { description: text } : {}),
      ...(typeof dtcgType === 'string' && DTCG_TYPE.test(dtcgType) ? { dtcgType } : {}),
    });
  }
  const groups: GroupMeta[] = [];
  for (const item of Array.isArray(input.groups) ? input.groups.slice(0, MAX_JSON_GROUPS) : []) {
    if (!isObject(item)) continue;
    const path = segments(item.path);
    const description = plainText(item.description);
    if (path && path.length > 0 && description) groups.push({ path, description });
  }
  return {
    file: plainText(input.file, 200) ?? '',
    tokens,
    groups,
    skipped: count(input.skipped),
    truncated: input.truncated === true || input.tokens.length > MAX_JSON_TOKENS,
    extended: count(input.extended),
  };
}

/** A token of the page, with what the file says about it */
/**
 * The label of the group a token is listed under: the file's group (a path is written with " / "),
 * "Ungrouped" for a token of the file at its top level, and "Other tokens" for the page's tokens
 * that the file does not describe (only when it describes some, so that the list of a page with no
 * file has no labels)
 */
export function groupLabel(token: { group?: string[] } | undefined, someDescribed: boolean) {
  if (!token) return undefined;
  if (token.group === undefined) return someDescribed ? 'Other tokens' : undefined;
  return token.group.length > 0 ? token.group.join(' / ') : 'Ungrouped';
}

/** The heading that goes above `token` in a list: its label, when it is not the one of the token before it */
export function headingAbove(
  token: { group?: string[] },
  previous: { group?: string[] } | undefined,
  someDescribed: boolean,
) {
  const label = groupLabel(token, someDescribed);
  return label !== undefined && label !== groupLabel(previous, true) ? label : undefined;
}

export interface DescribedToken extends Token {
  description?: string;
  /** The groups of the file the token is in */
  group?: string[];
  groupDescription?: string;
  /** The `$type` of the file */
  dtcgType?: string;
  /** Where the file and the stylesheet disagree about the kind of value */
  typeNote?: string;
}

export interface Described {
  tokens: DescribedToken[];
  /** Tokens of the page that the file describes: the others of the file are not declared in the stylesheets that were read */
  described: number;
}

/**
 * Puts the file's description, group and type on the tokens of the page. The kind of value stays
 * the browser's (it is what decides which field a token fits), except for a token whose value the
 * browser could not classify (`other`): there the file's type is used. A token for which the two
 * disagree gets a note, and keeps the browser's type. The tokens that the file describes come
 * first, in the file's order (so a group is together and its steps are in order), then the others
 * as they were: a page declares many more tokens than a file describes, and these are the ones the
 * file's author means to be used
 */
export function describeTokens(tokens: Token[], meta: TokensJsonMeta): Described {
  const byName = new Map(meta.tokens.map((entry, index) => [entry.name, { entry, index }]));
  const groupText = new Map(meta.groups.map((g) => [g.path.join('/'), g.description]));
  const described: { token: DescribedToken; index: number }[] = [];
  const rest: Token[] = [];
  for (const token of tokens) {
    const found = byName.get(token.name);
    if (!found) {
      rest.push(token);
      continue;
    }
    const { entry } = found;
    const fileType = entry.dtcgType ? tokenTypeOf(entry.dtcgType) : undefined;
    const known = fileType !== undefined && fileType !== 'other';
    const zeroLength =
      fileType === 'length' && token.type === 'number' && Number(token.value) === 0;
    const disagree = known && token.type !== 'other' && token.type !== fileType && !zeroLength;
    const groupDescription = groupText.get(entry.group.join('/'));
    described.push({
      index: found.index,
      token: {
        ...token,
        type: known && token.type === 'other' ? fileType : token.type,
        ...(entry.description ? { description: entry.description } : {}),
        group: entry.group,
        ...(groupDescription ? { groupDescription } : {}),
        ...(entry.dtcgType ? { dtcgType: entry.dtcgType } : {}),
        ...(disagree
          ? {
              typeNote: `The file says ${entry.dtcgType}, the stylesheet's value is a ${token.type}`,
            }
          : {}),
      },
    });
  }
  return {
    tokens: [...described.sort((a, b) => a.index - b.index).map((d) => d.token), ...rest],
    described: described.length,
  };
}

const TOKENS_FILE_DEFAULT = 'tokens.json';

/**
 * Turns the addon options `tokensFile` and `tokensPrefix` into what the server reads. A value that
 * is not usable is reported in `warnings` and the default is used, as for `features`. The file is
 * named relative to the folder Storybook runs in, with the extension the format recommends (`.json`
 * or `.tokens`); a path with ".." is fine here, since the server reads only a file that is inside
 * the project once links are followed (`node/tokens-json.ts`)
 */
export function resolveTokensOptions(options: { tokensFile?: unknown; tokensPrefix?: unknown }) {
  const warnings: string[] = [];
  let file = TOKENS_FILE_DEFAULT;
  const { tokensFile, tokensPrefix } = options;
  if (tokensFile !== undefined) {
    const ok =
      typeof tokensFile === 'string' &&
      tokensFile.length <= 200 &&
      /\.(json|tokens)$/i.test(tokensFile) &&
      !/[\u0000-\u001f]/.test(tokensFile) &&
      !/^([\\/]|[A-Za-z]:)/.test(tokensFile);
    if (ok) file = tokensFile;
    else {
      warnings.push(
        `The "tokensFile" option must be the path of a .json or .tokens file, relative to the folder Storybook runs in (not absolute); "${TOKENS_FILE_DEFAULT}" is used`,
      );
    }
  }
  let prefix = '';
  if (tokensPrefix !== undefined) {
    if (isTokensPrefix(tokensPrefix)) prefix = tokensPrefix;
    else {
      warnings.push(
        'The "tokensPrefix" option must be letters, digits, "_" and "-" (up to 40), without the leading "--"; no prefix is used',
      );
    }
  }
  return { file, prefix, warnings };
}
