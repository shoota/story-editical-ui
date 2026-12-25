import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { useStore } from './store.ts';

const Wrap = styled.div({ position: 'relative', flex: 'none' });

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

// Fixed, so the list is not cut off by the panel's own scroll area
const Popover = styled.div(({ theme }) => ({
  position: 'fixed',
  zIndex: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  width: POPOVER_WIDTH,
  padding: 6,
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: theme.background.content,
  boxShadow: '0 4px 14px rgba(0,0,0,.2)',
}));

const Search = styled.input(({ theme }) => ({
  padding: '4px 6px',
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: theme.input.background,
  color: theme.input.color,
  font: 'inherit',
}));

const List = styled.div({
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'auto',
});

const Item = styled.button<{ current: boolean }>(({ theme, current }) => ({
  display: 'flex',
  gap: 6,
  alignItems: 'center',
  padding: '3px 4px',
  border: 0,
  borderRadius: 3,
  background: current ? theme.background.hoverable : 'none',
  color: theme.color.defaultText,
  font: 'inherit',
  fontSize: 11,
  textAlign: 'left',
  cursor: 'pointer',
  '&:hover, &:focus-visible': { background: theme.background.hoverable },
  '&[data-dim]': { opacity: 0.6 },
  '.name': {
    flex: 1,
    minWidth: 0,
    wordBreak: 'break-all',
    fontFamily: theme.typography.fonts.mono,
  },
  '.value': {
    flex: 'none',
    maxWidth: 110,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: theme.textMutedColor,
  },
}));

const Swatch = styled.span({
  flex: 'none',
  width: 14,
  height: 14,
  border: '1px solid rgba(128,128,128,.5)',
  borderRadius: 3,
});

const MAX_SHOWN = 60;
const POPOVER_WIDTH = 260;

interface Place {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/** Beside the button, inside the window: below it when there is room, otherwise above */
function placeBelow(button: DOMRect): Place {
  const left = Math.min(
    Math.max(8, button.right - POPOVER_WIDTH),
    window.innerWidth - POPOVER_WIDTH - 8,
  );
  const room = { below: window.innerHeight - button.bottom - 12, above: button.top - 12 };
  const below = room.below >= 200 || room.below >= room.above;
  const maxHeight = Math.max(140, Math.min(320, below ? room.below : room.above));
  return below
    ? { left, top: button.bottom + 4, maxHeight }
    : { left, bottom: window.innerHeight - button.top + 4, maxHeight };
}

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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState<Place>();
  const wrap = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    // Focusing the search box must not scroll the panel, or the scroll below would close the list
    search.current?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', close, true);
    // The list does not follow its button, so it closes once the button has actually moved
    // (a scroll that leaves the button where it is, such as the one from focusing, does not count)
    const anchor = wrap.current?.getBoundingClientRect();
    const moved = () => {
      const now = wrap.current?.getBoundingClientRect();
      if (
        anchor &&
        now &&
        (Math.abs(now.top - anchor.top) > 4 || Math.abs(now.left - anchor.left) > 4)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('scroll', moved, true);
    const shut = () => setOpen(false);
    window.addEventListener('resize', shut);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', shut);
    };
  }, [open]);

  const types = tokenTypesFor(props.property);
  const fitting = useMemo(
    () => (catalog?.tokens ?? []).filter((token) => tokenFits(token, types)),
    [catalog, props.property],
  );
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      fitting
        .filter(
          (t) =>
            !needle ||
            t.name.toLowerCase().includes(needle) ||
            t.value.toLowerCase().includes(needle),
        )
        .slice(0, MAX_SHOWN),
    [fitting, needle],
  );

  if (!enabled || (!catalog && !open)) return null;
  if (catalog && fitting.length === 0 && !parseTokenReference(props.value)) return null;

  const currentName = parseTokenReference(props.value);
  const current = currentName
    ? catalog?.tokens.find((token) => token.name === currentName)
    : undefined;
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
        onClick={() => {
          if (!open && wrap.current) setPlace(placeBelow(wrap.current.getBoundingClientRect()));
          setOpen(!open);
        }}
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
            {shown.map((token) => (
              <Item
                key={token.name}
                type="button"
                role="option"
                aria-selected={token.name === currentName}
                current={token.name === currentName}
                data-dim={notHere(token.name) ? '' : undefined}
                title={[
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
              </Item>
            ))}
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
