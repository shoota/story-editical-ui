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

export const MAX_TOKENS = 1000;
export const MAX_DECLARATIONS = 6;
const MAX_TEXT = 120;

/** A custom property name. Checked before a name is turned into `var(--name)` */
export const isTokenName = (name: string) => /^--[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(name);

export const tokenReference = (name: string) => `var(${name})`;

/** The token name when `value` is exactly one `var(--name)` reference (a fallback is allowed) */
export function parseTokenReference(value: string): string | undefined {
  const match = /^var\(\s*(--[A-Za-z_][A-Za-z0-9_-]{0,79})\s*(?:,[^()]*)?\)$/.exec(value.trim());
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
  if (!value || CSS_WIDE.test(value)) return 'other';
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
    /^(min|max)?(Width|Height)$/.test(property) ||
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
