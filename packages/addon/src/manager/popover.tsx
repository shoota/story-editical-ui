import { useEffect, useRef, useState } from 'react';
import { styled } from 'storybook/theming/emotion';

// The small floating list the token picker and the class picker share: a button, a list placed
// with `position: fixed` so the panel's scroll area cannot cut it off, a search box, and rows.

export const POPOVER_WIDTH = 260;

export const Wrap = styled.div({ position: 'relative', flex: 'none' });

export const Popover = styled.div(({ theme }) => ({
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

export const Search = styled.input(({ theme }) => ({
  padding: '4px 6px',
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: theme.input.background,
  color: theme.input.color,
  font: 'inherit',
}));

export const List = styled.div({
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'auto',
});

export const Item = styled.button<{ current: boolean }>(({ theme, current }) => ({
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
  // A row with a line of its own under the name (the description of a token)
  '&[data-note]': { flexWrap: 'wrap' },
  '.note': {
    flex: '1 0 100%',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 10,
    color: theme.textMutedColor,
  },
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

export const Swatch = styled.span({
  flex: 'none',
  width: 14,
  height: 14,
  border: '1px solid rgba(128,128,128,.5)',
  borderRadius: 3,
});

export interface Place {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/** Beside the button, inside the window: below it when there is room, otherwise above */
export function placeBelow(button: DOMRect): Place {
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
 * Open / closed state and placement of a popover. It closes on a press outside, when the window is
 * resized, and when its button has actually moved (the list does not follow it).
 */
export function usePopover() {
  const [open, setOpen] = useState(false);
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
    // A scroll that leaves the button where it is (such as the one from focusing) does not count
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

  const toggle = () => {
    if (!open && wrap.current) setPlace(placeBelow(wrap.current.getBoundingClientRect()));
    setOpen(!open);
  };

  return { open, setOpen, place, wrap, search, toggle };
}
