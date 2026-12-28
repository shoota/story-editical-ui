import React, { useEffect, useMemo, useState } from 'react';
import { styled } from 'storybook/theming/emotion';
import {
  isTokenName,
  parseTokenReference,
  type Token,
  tokenFits,
  tokenReference,
  tokenTypesFor,
} from '../shared/tokens.ts';
import { isSafeCssValue } from '../shared/overrides.ts';
import { describeTokens, type DescribedToken } from '../shared/tokens-json.ts';
import { Item, List, Popover, Search, Swatch, usePopover, Wrap } from './popover.tsx';
import { requestTokensJson, useStore } from './store.ts';

const Toggle = styled.button<{ active: boolean; warn: boolean }>(({ theme, active, warn }) => ({
  height: '100%',
  // Quiet until the field is hovered or focused, so a panel full of fields stays readable
  opacity: active || warn ? 1 : 0.55,
  'label:hover &, label:focus-within &, &:focus-visible, &[aria-expanded="true"]': { opacity: 1 },
  minWidth: 26,
  padding: '0 6px',
  border: `1px solid ${warn ? theme.color.warning : active ? theme.color.secondary : theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: active ? theme.color.secondary : theme.input.background,
  color: active ? theme.color.lightest : warn ? theme.color.warningText : theme.input.color,
  font: 'inherit',
  fontSize: 11,
  cursor: 'pointer',
}));

const MAX_SHOWN = 60;

/**
 * The label of the group a token is listed under: the file's group, "Ungrouped" for a token of the
 * file at its top level, and "Other tokens" for the page's tokens that the file does not describe
 * (only when it describes some, so that the list of a page with no file has no labels)
 */
function groupLabel(token: DescribedToken | undefined, someDescribed: boolean) {
  if (!token) return undefined;
  if (token.group === undefined) return someDescribed ? 'Other tokens' : undefined;
  return token.group.length > 0 ? token.group.join(' / ') : 'Ungrouped';
}

const GroupLabel = styled.div(({ theme }) => ({
  padding: '4px 4px 1px',
  fontSize: 10,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: theme.textMutedColor,
}));

/**
 * Only a plain color is drawn. A value that holds `var()` is not (the browser accepts any `var()` in
 * a color), and neither is anything `isSafeCssValue` refuses (`image-set()`, `src()`, escapes, …),
 * so a stylesheet cannot make the panel fetch an address by way of a swatch.
 */
const isColor = (value: string) =>
  isSafeCssValue(value) && !/var\(|url\(/i.test(value) && CSS.supports('color', value);

/** The color a token resolves to, for the picker button next to a color input */
export const useTokenResolver = () => {
  const tokens = useStore((s) => s.tokens);
  return (value: string) => {
    const name = parseTokenReference(value);
    return (name && tokens?.tokens.find((token) => token.name === name)?.value) || value;
  };
};

/**
 * A button next to a style input that lists the design tokens that fit the property and writes
 * `var(--name)` when one is chosen. Renders nothing when the feature is off or no token fits.
 */
export function TokenPicker(props: {
  property: string;
  value: string;
  onPick: (value: string) => void;
}) {
  const enabled = useStore((s) => s.features.tokens);
  const catalog = useStore((s) => s.tokens);
  const missingHere = useStore((s) => s.selection?.missingTokens);
  const fromFile = useStore((s) => s.features.tokensJson);
  const file = useStore((s) => s.tokensJson);
  const { open, setOpen, place, wrap, search, toggle } = usePopover();
  const [query, setQuery] = useState('');

  // What the tokens file says is read when a picker is drawn and again each time one opens
  useEffect(() => {
    if (enabled && fromFile) void requestTokensJson(30_000);
  }, [enabled, fromFile]);
  useEffect(() => {
    if (open && enabled && fromFile) void requestTokensJson();
  }, [open, enabled, fromFile]);

  // The catalog is the preview's; the file only describes it (see `describeTokens`)
  const described = useMemo(
    () =>
      fromFile && catalog && file?.meta ? describeTokens(catalog.tokens, file.meta) : undefined,
    [fromFile, catalog, file],
  );
  const allTokens: DescribedToken[] = described?.tokens ?? catalog?.tokens ?? [];

  const types = tokenTypesFor(props.property);
  const fitting = useMemo(
    () => allTokens.filter((token) => tokenFits(token, types)),
    [allTokens, props.property],
  );
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      fitting
        .filter(
          (t) =>
            !needle ||
            t.name.toLowerCase().includes(needle) ||
            t.value.toLowerCase().includes(needle) ||
            t.description?.toLowerCase().includes(needle),
        )
        .slice(0, MAX_SHOWN),
    [fitting, needle],
  );

  if (!enabled || (!catalog && !open)) return null;
  if (catalog && fitting.length === 0 && !parseTokenReference(props.value)) return null;

  const currentName = parseTokenReference(props.value);
  const current = currentName ? allTokens.find((token) => token.name === currentName) : undefined;
  // "Not declared" is only certain when every stylesheet was read and nothing was left out
  const completeCatalog = Boolean(catalog && !catalog.truncated && catalog.unreadable === 0);
  const notHere = (name: string) => Boolean(missingHere?.includes(name));
  const mismatch = current && !tokenFits(current, types);
  // The value refers to a token the stylesheets do not declare, or one this element cannot see
  const unresolved = Boolean(currentName && catalog && (!current || notHere(currentName)));
  const title = mismatch
    ? `${current.name} is a ${current.type} token, but this field takes ${types === 'any' ? 'any value' : types.join(' or ')}`
    : unresolved
      ? `${currentName} ${current ? 'has no value on this element (it is declared where this element is not rendered)' : completeCatalog ? 'is not declared in any stylesheet' : 'was not found in the stylesheets that could be read'}, so this property may be unset`
      : currentName
        ? `Token ${currentName}${current ? ` = ${current.value}` : ''}`
        : 'Choose a design token';

  const pick = (token: Token) => {
    if (!isTokenName(token.name)) return;
    props.onPick(tokenReference(token.name));
    setOpen(false);
    setQuery('');
  };

  return (
    <Wrap ref={wrap}>
      <Toggle
        type="button"
        aria-label={`${props.property}: choose a token`}
        aria-expanded={open}
        title={title}
        active={Boolean(currentName) && !mismatch && !unresolved}
        warn={Boolean(mismatch) || unresolved}
        onClick={toggle}
      >
        {mismatch || unresolved ? '⚠' : '◆'}
      </Toggle>
      {open && place && (
        <Popover role="listbox" aria-label="Design tokens" style={place}>
          <Search
            ref={search}
            aria-label="Search tokens"
            placeholder={`Search ${fitting.length} tokens`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
          />
          <List>
            {shown.map((token, index) => {
              const group = groupLabel(token, Boolean(described?.described));
              const heading = group !== undefined && group !== groupLabel(shown[index - 1], true);
              return (
                <React.Fragment key={token.name}>
                  {heading && (
                    <GroupLabel role="presentation" title={token.groupDescription}>
                      {group}
                    </GroupLabel>
                  )}
                  <Item
                    type="button"
                    role="option"
                    aria-selected={token.name === currentName}
                    current={token.name === currentName}
                    data-dim={notHere(token.name) ? '' : undefined}
                    data-note={token.description ? '' : undefined}
                    title={[
                      ...(token.description ? [token.description] : []),
                      ...(token.typeNote ? [token.typeNote] : []),
                      ...(notHere(token.name) ? ['No value on the selected element'] : []),
                      ...token.declarations.map((d) =>
                        `${d.context.join(' ')} ${d.selector} { ${token.name}: ${d.value} }`.trim(),
                      ),
                    ].join('\n')}
                    onClick={() => pick(token)}
                  >
                    {token.type === 'color' && isColor(token.value) && (
                      <Swatch style={{ background: token.value }} />
                    )}
                    <span className="name">{token.name}</span>
                    <span className="value">{token.value}</span>
                    {token.typeNote && <span aria-hidden="true">{'\u26a0'}</span>}
                    {token.description && <span className="note">{token.description}</span>}
                  </Item>
                </React.Fragment>
              );
            })}
            {shown.length === 0 && (
              <Item as="div" current={false}>
                No matching token
              </Item>
            )}
          </List>
          {props.value && (
            <Item
              type="button"
              current={false}
              onClick={() => {
                props.onPick('');
                setOpen(false);
              }}
            >
              <span className="name">Clear value</span>
            </Item>
          )}
          {fromFile && file && (
            <span role="status" style={{ fontSize: 10, opacity: 0.7 }} data-tokens-json="">
              {file.meta
                ? [
                    `${file.meta.file || 'The tokens file'}: ${described?.described ?? 0} of ${file.meta.tokens.length} tokens are declared in the stylesheets`,
                    file.meta.skipped > 0
                      ? `${file.meta.skipped} could not be used as a custom property name`
                      : '',
                    file.meta.extended > 0
                      ? `${file.meta.extended} group(s) use $extends or $ref, which is not read`
                      : '',
                    file.meta.truncated ? 'only part of the file was read' : '',
                  ]
                    .filter(Boolean)
                    .join('; ') + '.'
                : file.error}
            </span>
          )}
          {catalog && (catalog.truncated || catalog.unreadable > 0) && (
            <span style={{ fontSize: 10, opacity: 0.7 }}>
              {catalog.truncated ? 'Some tokens are not listed. ' : ''}
              {catalog.unreadable > 0
                ? `${catalog.unreadable} stylesheet(s) could not be read.`
                : ''}
            </span>
          )}
        </Popover>
      )}
    </Wrap>
  );
}
