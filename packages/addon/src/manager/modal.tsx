import React, { useEffect, useRef, useState } from 'react';
import { styled } from 'storybook/theming/emotion';
import { sameDesign } from '../shared/design.ts';
import { sameOverrides } from '../shared/overrides.ts';
import { argsChanged, savedDraftOf, useStore } from './store.ts';
import { Row } from './ui.tsx';

// What the full-window views of a story in several frames share (the viewports view, the theme
// matrix): the shell, the keys and the focus, the size of the area, the notes about unsaved edits.

export const Overlay = styled.div(({ theme }) => ({
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  display: 'flex',
  flexDirection: 'column',
  background: theme.background.app,
  color: theme.color.defaultText,
  fontSize: 13,
  outline: 'none',
}));

export const Header = styled(Row)(({ theme }) => ({
  padding: 8,
  background: theme.background.bar,
  borderBottom: `1px solid ${theme.appBorderColor}`,
}));

export const Area = styled.div({
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  padding: 12,
});

export const Column = styled.div({
  display: 'flex',
  flexDirection: 'column',
  flex: 'none',
  minWidth: 96,
});

export const Label = styled(Row)(({ theme }) => ({
  height: 28,
  flexWrap: 'nowrap',
  fontWeight: 700,
  color: theme.textMutedColor,
}));

export const Box = styled.div(({ theme }) => ({
  position: 'relative',
  overflow: 'hidden',
  border: `1px solid ${theme.appBorderColor}`,
  background: '#fff',
}));

export const Frame = styled.iframe({
  position: 'absolute',
  top: 0,
  left: 0,
  border: 0,
  background: '#fff',
  transformOrigin: '0 0',
});

export const GAP = 12;
export const PADDING = 12;
export const LABEL_HEIGHT = 28;
export const HEIGHTS: (number | 'fit')[] = ['fit', 600, 800, 1000];
export const SCALES: (number | 'fit')[] = ['fit', 1, 0.75, 0.5, 0.25];

/** The controls of a view that Tab can stop at (a disabled one is not one), in document order */
const focusableIn = (root: HTMLElement) =>
  [
    ...root.querySelectorAll<HTMLElement>('button, input, select, [tabindex]:not([tabindex="-1"])'),
  ].filter(
    (item) => item.getAttribute('aria-disabled') !== 'true' && !item.hasAttribute('disabled'),
  );

/**
 * The keys and the focus of a view that is modal in fact, not only in its markup. Focus moves into
 * it when it opens and goes back to where it was when it closes; Tab and Shift+Tab pressed in its
 * own controls go around inside it; Escape closes it, also when it is pressed inside a frame (a
 * window the manager cannot read has no keys to listen to, and the Close button works)
 */
export function useModal(onClose: () => void) {
  const dialog = useRef<HTMLDivElement>(null);
  // Focus that lands outside the view comes back into it. Tab at the last control is handled by
  // `holdTab`, but that needs the last control to be the one that has the focus: a browser whose Tab
  // skips a button (Safari's default) or enters frames (each one a stop) takes the focus past it, and a
  // key pressed inside a frame does not reach this window at all. The side the focus went to says
  // which end it left by: after the view, it comes back at the first control, before it at the last
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const root = dialog.current;
      const target = event.target;
      if (!root || !(target instanceof Node) || root.contains(target)) return;
      const items = focusableIn(root);
      const forward =
        (root.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      (forward ? items[0] : items[items.length - 1])?.focus();
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);
  useEffect(() => {
    const before = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  const holdTab = (event: React.KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const items = dialog.current ? focusableIn(dialog.current) : [];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onKey = useRef((event: KeyboardEvent) => event.key === 'Escape' && onClose());
  onKey.current = (event) => event.key === 'Escape' && onClose();
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  /** For the `onLoad` of a frame: a key pressed inside it does not reach this window */
  const listenInFrame = (frame: HTMLIFrameElement) => {
    try {
      frame.contentWindow?.addEventListener('keydown', (key) => {
        if (key.key === 'Escape' && !key.defaultPrevented) onKey.current(key);
      });
    } catch {
      // A frame that is not ours to read has no keys to listen to
    }
  };

  return { dialog, holdTab, listenInFrame };
}

/** The size of an element, kept up to date */
export function useSize() {
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { area, size };
}

/**
 * Edits of the markup are kept in the browser and the frames read them; a value changed in
 * Controls lives in the story's own preview only, and the frames start from the story's own values.
 * A draft holds everything that is shown, so it is compared with what is saved to tell an edit of
 * the markup
 */
export function DraftNotes({ storyId }: { storyId: string }) {
  const draft = useStore((s) => s.drafts[storyId]);
  const saved = draft ? savedDraftOf(storyId) : undefined;
  const markup =
    !!draft &&
    !!saved &&
    (!sameOverrides(draft.overrides, saved.overrides) || !sameDesign(draft.design, saved.design));
  const args = argsChanged(storyId);
  return (
    <>
      {markup && <span>● Showing unsaved edits</span>}
      {args && <span>Edited Controls values are not applied in these frames</span>}
    </>
  );
}

/** The width, height and scale of the frames, as the three selects of a view's header */
export function FrameSizes({
  widths,
  width,
  onWidth,
  height,
  onHeight,
  scale,
  onScale,
}: {
  widths: number[];
  width: number;
  onWidth: (width: number) => void;
  height: number | 'fit';
  onHeight: (height: number | 'fit') => void;
  scale: number | 'fit';
  onScale: (scale: number | 'fit') => void;
}) {
  return (
    <>
      <label>
        Width{' '}
        <select value={width} onChange={(event) => onWidth(Number(event.target.value))}>
          {widths.map((value) => (
            <option key={value} value={value}>
              {value}px
            </option>
          ))}
        </select>
      </label>
      <label>
        Height{' '}
        <select
          value={String(height)}
          onChange={(event) =>
            onHeight(event.target.value === 'fit' ? 'fit' : Number(event.target.value))
          }
        >
          {HEIGHTS.map((value) => (
            <option key={value} value={value}>
              {value === 'fit' ? 'Fit' : `${value}px`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Scale{' '}
        <select
          value={String(scale)}
          onChange={(event) =>
            onScale(event.target.value === 'fit' ? 'fit' : Number(event.target.value))
          }
        >
          {SCALES.map((value) => (
            <option key={value} value={value}>
              {value === 'fit' ? 'Fit to window' : `${value * 100}%`}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
