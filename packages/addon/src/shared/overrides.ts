import { type ElementOverride, ROOT_ATTR, SPACING_PROPERTIES } from './protocol.ts';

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

/** 単位のない数値は px とみなす */
export function normalizeValue(value: string) {
  const trimmed = value.trim();
  return /^-?(\d+|\d*\.\d+)$/.test(trimmed) && Number(trimmed) !== 0 ? `${trimmed}px` : trimmed;
}

export function normalizeOverrides(overrides: ElementOverride[]): ElementOverride[] {
  return overrides.flatMap(({ style, hidden, ...rest }) => {
    const entries = SPACING_PROPERTIES.flatMap((property) => {
      const value = normalizeValue(style?.[property] ?? '');
      return value ? [[property, value] as const] : [];
    });
    if (!hidden && entries.length === 0) return [];
    return [
      {
        ...rest,
        ...(hidden ? { hidden } : {}),
        ...(entries.length > 0 ? { style: Object.fromEntries(entries) } : {}),
      },
    ];
  });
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

export const toKebabCase = (property: string) =>
  property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);

export function toCssRule(
  storyId: string,
  override: ElementOverride,
  isValid: (property: string, value: string) => boolean,
) {
  const declarations = SPACING_PROPERTIES.flatMap((property) => {
    const value = normalizeValue(override.style?.[property] ?? '');
    const name = toKebabCase(property);
    return value && isValid(name, value) ? [`${name}: ${value} !important;`] : [];
  });
  if (override.hidden) declarations.push('display: none !important;');
  if (declarations.length === 0) return '';
  const target = override.selector.startsWith('body')
    ? override.selector
    : `[${ROOT_ATTR}="${storyId.replace(/["\\]/g, '\\$&')}"] ${override.selector}`;
  return `${target} { ${declarations.join(' ')} }`;
}
