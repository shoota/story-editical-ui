// Design tokens: CSS custom properties (`--name`) found in the stylesheets the preview has loaded.

export type TokenType = 'color' | 'length' | 'number' | 'shadow' | 'font' | 'duration' | 'other';

/** One place a token is declared */
export interface TokenDeclaration {
  selector: string;
  value: string;
  /** Enclosing at-rules, outermost first, for example `@media (prefers-color-scheme: dark)` */
  context: string[];
}

export interface Token {
  /** `--color-primary` */
  name: string;
  type: TokenType;
  /** The value where the story is rendered, with `var()` references resolved */
  value: string;
  /** The `syntax` of an `@property` registration, when there is one */
  syntax?: string;
  declarations: TokenDeclaration[];
}

export interface TokenCatalog {
  tokens: Token[];
  /** Tokens left out because of the limit */
  truncated: boolean;
  /** Stylesheets the browser did not let us read (cross-origin) */
  unreadable: number;
}

// A design system's scales run long: Radix Themes declares 1,243 (twelve steps of every color, in
// light, dark and alpha). The catalog is sorted by name, so a limit that is too low drops whole
// families (everything after `--shadow-2` there) and not the least useful ones
export const MAX_TOKENS = 3000;
export const MAX_DECLARATIONS = 6;
const MAX_TEXT = 120;

/** A custom property name. Checked before a name is turned into `var(--name)` */
export const isTokenName = (name: string) => /^--[A-Za-z0-9_-]{1,80}$/.test(name);

export const tokenReference = (name: string) => `var(${name})`;

/** The token name when `value` is exactly one `var(--name)` reference (a fallback is allowed) */
export function parseTokenReference(value: string): string | undefined {
  const match = /^var\(\s*(--[A-Za-z0-9_-]{1,80})\s*(?:,[^()]*)?\)$/.exec(value.trim());
  return match?.[1];
}

export const clip = (text: string, max = MAX_TEXT) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const CSS_WIDE = /^(inherit|initial|unset|revert|revert-layer)$/i;
const NUMBER = /^-?(\d+\.?\d*|\.\d+)$/;
const DURATION = /^-?(\d+\.?\d*|\.\d+)(ms|s)$/i;

/** `<length>`-like `@property` syntaxes and the type they give */
function typeFromSyntax(syntax: string): TokenType | undefined {
  const s = syntax.replace(/\s+/g, '');
  if (s === '<color>') return 'color';
  if (/^<(length|length-percentage|percentage)>$/.test(s)) return 'length';
  if (/^<(number|integer)>$/.test(s)) return 'number';
  if (s === '<time>') return 'duration';
  return undefined;
}

/**
 * What kind of value a token holds. The browser decides what is valid (`supports`), so the answer
 * does not depend on how tokens are named. The name is used only to tell a font family from other
 * keywords, which look the same to the browser.
 */
export function classifyValue(
  token: { name: string; value: string; syntax?: string },
  supports: (property: string, value: string) => boolean,
): TokenType {
  const fromSyntax = token.syntax ? typeFromSyntax(token.syntax) : undefined;
  if (fromSyntax) return fromSyntax;
  const value = token.value.trim();
  // A value that still holds `var()` is unresolved here (its type is the type of what it points at)
  if (!value || CSS_WIDE.test(value) || /var\(/i.test(value)) return 'other';
  if (NUMBER.test(value)) return 'number';
  if (DURATION.test(value)) return 'duration';
  if (!/^[\d.]/.test(value) && supports('color', value)) return 'color';
  if (/\d/.test(value) && supports('width', value)) return 'length';
  if (/\d/.test(value) && supports('box-shadow', value)) return 'shadow';
  const looksLikeFonts =
    /[,"']/.test(value) ||
    /^(system-ui|ui-|-apple-system|sans-serif|serif|monospace)/i.test(value) ||
    /font|family/i.test(token.name);
  if (looksLikeFonts && supports('font-family', value)) return 'font';
  return 'other';
}

/** Which token types a style property accepts. `any` is for properties typed by hand ("Add CSS") */
export function tokenTypesFor(property: string): TokenType[] | 'any' {
  if (property === 'boxShadow' || property === 'textShadow') return ['shadow'];
  if (property === 'fontFamily') return ['font'];
  if (/^(transition|animation)(Duration|Delay)$/.test(property)) return ['duration'];
  if (property === 'lineHeight') return ['number', 'length'];
  if (['fontWeight', 'opacity', 'zIndex', 'flexGrow', 'flexShrink', 'order'].includes(property)) {
    return ['number'];
  }
  if (/color$/i.test(property) || property === 'fill' || property === 'stroke') return ['color'];
  if (property === 'background') return ['color'];
  if (
    /^(margin|padding|border(Top|Right|Bottom|Left)?Width|border.*Radius|borderRadius|gap|rowGap|columnGap)/.test(
      property,
    ) ||
    /^(?:(?:min|max)(?:Width|Height)|width|height)$/.test(property) ||
    [
      'top',
      'right',
      'bottom',
      'left',
      'inset',
      'fontSize',
      'letterSpacing',
      'outlineWidth',
      'outlineOffset',
    ].includes(property)
  ) {
    return ['length'];
  }
  return 'any';
}

/** Whether a token can be offered for a field that accepts `types`. A plain `0` fits a length field */
export function tokenFits(token: Pick<Token, 'type' | 'value'>, types: TokenType[] | 'any') {
  if (types === 'any') return true;
  if (types.includes(token.type)) return true;
  return token.type === 'number' && types.includes('length') && Number(token.value) === 0;
}

const TOKEN_TYPES: readonly TokenType[] = [
  'color',
  'length',
  'number',
  'shadow',
  'font',
  'duration',
  'other',
];

const text = (value: unknown, max: number) => (typeof value === 'string' ? clip(value, max) : '');

/**
 * Re-checks a catalog that came over the channel before the panel uses it. The preview builds it
 * within the limits above, but any script in the preview can send an event, so the manager does not
 * rely on that: names, types, lengths and counts are enforced again and bad entries are dropped.
 */
export function parseCatalog(input: unknown): TokenCatalog | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as { tokens?: unknown; truncated?: unknown; unreadable?: unknown };
  if (!Array.isArray(raw.tokens)) return undefined;
  const tokens: Token[] = [];
  const names = new Set<string>();
  for (const item of raw.tokens.slice(0, MAX_TOKENS)) {
    if (!item || typeof item !== 'object') continue;
    const { name, type, value, syntax, declarations } = item as Record<string, unknown>;
    if (typeof name !== 'string' || !isTokenName(name) || names.has(name)) continue;
    if (!TOKEN_TYPES.includes(type as TokenType)) continue;
    names.add(name);
    tokens.push({
      name,
      type: type as TokenType,
      value: text(value, 200),
      ...(typeof syntax === 'string' ? { syntax: clip(syntax, 80) } : {}),
      declarations: (Array.isArray(declarations) ? declarations : [])
        .slice(0, MAX_DECLARATIONS)
        .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
        .map((d) => ({
          selector: text(d.selector, MAX_TEXT),
          value: text(d.value, 200),
          context: (Array.isArray(d.context) ? d.context : [])
            .slice(0, 12)
            .map((c) => text(c, 100)),
        })),
    });
  }
  return {
    tokens,
    truncated: raw.truncated === true || raw.tokens.length > MAX_TOKENS,
    unreadable:
      typeof raw.unreadable === 'number' && raw.unreadable >= 0 ? Math.floor(raw.unreadable) : 0,
  };
}

/**
 * Gives a token whose value is only a `var()` reference to another token (`--a: var(--b)`, declared
 * in a scope that is not active, so the browser could not resolve it) the type and value of the
 * token it points at. Chains are followed a few steps; a loop or a missing target leaves it `other`.
 */
export function resolveAliases(tokens: Token[]): Token[] {
  const byName = new Map(tokens.map((token) => [token.name, token]));
  return tokens.map((token) => {
    let current = token;
    for (let step = 0; step < 6; step++) {
      const target = parseTokenReference(current.value);
      if (!target) break;
      const next = byName.get(target);
      if (!next || next === token) return token;
      current = next;
    }
    return current === token || /var\(/i.test(current.value)
      ? token
      : { ...token, type: current.type, value: current.value };
  });
}
