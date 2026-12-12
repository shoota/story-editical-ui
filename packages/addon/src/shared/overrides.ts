import {
  type EditPatch,
  type EditTarget,
  type ElementOverride,
  MAX_VALUE_LENGTH,
  ROOT_ATTR,
  STYLE_PROPERTIES,
  STYLE_PROPERTY_DEFS,
} from './protocol.ts';

// 未保存の編集は sessionStorage に置く。同じタブ内の preview iframe（比較ペインを含む）が
// `storage` イベントで追従でき、リロードしても残る
export const DRAFT_KEY = 'story-editor:drafts';

export type Drafts = Record<string, ElementOverride[]>;

export function parseDrafts(raw: string | null): Drafts {
  try {
    return JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
}

const KINDS = new Map<string, string>(STYLE_PROPERTY_DEFS.map((def) => [def.name, def.kind]));
const ORDER = new Map<string, number>(STYLE_PROPERTIES.map((name, index) => [name, index]));

/** length の単位のない数値は px とみなす（opacity や font-weight などはそのまま） */
export function normalizeValue(property: string, value: string) {
  const trimmed = value.trim();
  const bare = /^-?(\d+|\d*\.\d+)$/.test(trimmed);
  return bare && KINDS.get(property) === 'length' && Number(trimmed) !== 0
    ? `${trimmed}px`
    : trimmed;
}

/** camelCase の英字だけ。`--custom` や `-webkit-` で始まる名前は受け付けない */
export const isStyleName = (name: string) => /^[a-z][a-zA-Z]*$/.test(name) && name.length <= 60;

/** `font-size` のようなケバブケースの入力を、保存する camelCase にする */
export const toCamelCase = (name: string) =>
  name.trim().replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());

export const toKebabCase = (property: string) =>
  property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);

// 値の中で呼んでよい CSS 関数。`url()` のように外部を読み込むものは入れない
const ALLOWED_FUNCTIONS = new Set(
  (
    'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark ' +
    'calc min max clamp var abs sign round mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp ' +
    'linear-gradient radial-gradient conic-gradient repeating-linear-gradient ' +
    'repeating-radial-gradient repeating-conic-gradient ' +
    'translate translatex translatey translatez translate3d scale scalex scaley scalez scale3d ' +
    'rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix matrix3d perspective ' +
    'cubic-bezier steps blur brightness contrast drop-shadow grayscale hue-rotate invert saturate ' +
    'sepia opacity minmax repeat fit-content'
  ).split(' '),
);

/**
 * 保存してよい CSS の値か。ブロックを閉じる文字・コメント・エスケープ・`@` を含まず、
 * 許可リストにない関数（`url()` `image-set()` `expression()` など）を呼ばない
 */
export function isSafeCssValue(value: string) {
  if (value.length > MAX_VALUE_LENGTH || /[;{}<>\\@]|\/\*|\*\//.test(value)) return false;
  for (const [, name] of value.matchAll(/([a-z][a-z0-9-]*)\s*\(/gi)) {
    if (!ALLOWED_FUNCTIONS.has(name!.toLowerCase())) return false;
  }
  return true;
}

/** 有効な (プロパティ名, 値) の組。表にあるものを表の順に、続けて表にないものを名前順に並べる */
export function styleEntries(style: Record<string, string> | undefined): [string, string][] {
  return Object.entries(style ?? {})
    .flatMap(([name, raw]): [string, string][] => {
      const value = typeof raw === 'string' ? normalizeValue(name, raw) : '';
      return value && isStyleName(name) && isSafeCssValue(value) ? [[name, value]] : [];
    })
    .sort(
      ([a], [b]) => (ORDER.get(a) ?? Infinity) - (ORDER.get(b) ?? Infinity) || a.localeCompare(b),
    );
}

/** 空の編集、空白だけの文言、元の文言と同じ文言への変更は取り除く */
export function normalizeOverrides(overrides: ElementOverride[]): ElementOverride[] {
  return overrides.flatMap(({ style, hidden, text, textFrom, ...rest }) => {
    const entries = styleEntries(style);
    const changed = typeof text === 'string' && text.trim() !== '' && text !== textFrom;
    if (!hidden && !changed && entries.length === 0) return [];
    return [
      {
        ...rest,
        ...(hidden ? { hidden } : {}),
        ...(changed ? { text, ...(typeof textFrom === 'string' ? { textFrom } : {}) } : {}),
        ...(entries.length > 0 ? { style: Object.fromEntries(entries) } : {}),
      },
    ];
  });
}

/** 要素 1 つ分の編集内容に、1 回の操作を反映する */
export function applyPatch(current: ElementOverride, patch: EditPatch): ElementOverride {
  const { hidden, text, textFrom, ...rest } = current;
  const next: ElementOverride = { ...rest };
  const nextHidden = patch.hidden ?? hidden;
  if (nextHidden) next.hidden = true;
  if (patch.text) {
    const { value, from } = patch.text;
    if (value.trim() && value !== from) {
      next.text = value;
      next.textFrom = from;
    }
  } else if (text !== undefined) {
    next.text = text;
    if (textFrom !== undefined) next.textFrom = textFrom;
  }
  if (patch.style || current.style) next.style = { ...current.style, ...patch.style };
  return next;
}

/** 編集内容の一覧に、1 回の操作を反映する。何も変わらない編集になった要素は一覧から外す */
export function updateOverrides(
  base: ElementOverride[],
  target: EditTarget,
  patch: EditPatch,
): ElementOverride[] {
  const index = base.findIndex((override) => override.selector === target.selector);
  const next = applyPatch(base[index] ?? { ...target }, patch);
  const empty = normalizeOverrides([next]).length === 0;
  const list = [...base];
  if (index < 0) {
    if (!empty) list.push(next);
  } else if (empty) list.splice(index, 1);
  else list[index] = next;
  return list;
}

/** キーの順序に依存せず、2 つの編集内容が同じかを調べる */
export function sameOverrides(a: ElementOverride[], b: ElementOverride[]) {
  const canonical = (list: ElementOverride[]) =>
    JSON.stringify(normalizeOverrides(list), (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => x.localeCompare(y)))
        : value,
    );
  return canonical(a) === canonical(b);
}

export function toCssRule(
  storyId: string,
  override: ElementOverride,
  isValid: (property: string, value: string) => boolean,
) {
  const declarations = styleEntries(override.style).flatMap(([property, value]) => {
    const name = toKebabCase(property);
    return isValid(name, value) ? [`${name}: ${value} !important;`] : [];
  });
  if (override.hidden) declarations.push('display: none !important;');
  if (declarations.length === 0) return '';
  const target = override.selector.startsWith('body')
    ? override.selector
    : `[${ROOT_ATTR}="${storyId.replace(/["\\]/g, '\\$&')}"] ${override.selector}`;
  return `${target} { ${declarations.join(' ')} }`;
}

/** `<input type="color">` に渡せる `#rrggbb` に変換する。読み取れない色は undefined */
export function colorToHex(color: string): string | undefined {
  const value = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex;
    return `#${full}`;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(value);
  if (!rgb) return undefined;
  const channels = rgb.slice(1, 4).map(Number);
  if (channels.some((channel) => channel > 255)) return undefined;
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
