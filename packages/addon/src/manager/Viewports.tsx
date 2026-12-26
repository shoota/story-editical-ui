import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'storybook/internal/components';
import { useStorybookState } from 'storybook/manager-api';
import { styled } from 'storybook/theming/emotion';
import { sameDesign } from '../shared/design.ts';
import { sameOverrides } from '../shared/overrides.ts';
import {
  type Breakpoint,
  clampWidth,
  DEFAULT_WIDTHS,
  MAX_FRAMES,
  MIN_WIDTH,
  MAX_WIDTH,
  PRESETS,
  widthsAround,
} from '../shared/viewports.ts';
import { argsChanged, requestViewports, savedDraftOf, useStore } from './store.ts';
import { Input, Note, Row } from './ui.tsx';

/**
 * Toolbar button for the viewports view (feature `viewports`, off by default): the story shown at
 * several widths side by side, with the widths where the page's `@media` and `@container` rules
 * switch. Nothing is saved, and nothing is written to the story
 */
export function ViewportsTool() {
  const { storyId } = useStorybookState();
  const enabled = useStore((s) => s.featuresKnown && s.features.viewports);
  const [open, setOpen] = useState(false);
  // The view is of the story it was opened on
  useEffect(() => setOpen(false), [storyId]);
  if (!enabled) return null;
  return (
    <>
      <Button
        variant={open ? 'solid' : 'ghost'}
        size="small"
        ariaLabel="Show the story at several widths"
        onClick={() => setOpen(true)}
      >
        Viewports
      </Button>
      {open &&
        createPortal(
          <ViewportsView storyId={storyId} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

const Overlay = styled.div(({ theme }) => ({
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

const Header = styled(Row)(({ theme }) => ({
  padding: 8,
  background: theme.background.bar,
  borderBottom: `1px solid ${theme.appBorderColor}`,
}));

const Area = styled.div({
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  padding: 12,
});

const Column = styled.div({ display: 'flex', flexDirection: 'column', flex: 'none', minWidth: 96 });

const Label = styled(Row)(({ theme }) => ({
  height: 28,
  flexWrap: 'nowrap',
  fontWeight: 700,
  color: theme.textMutedColor,
}));

const Box = styled.div(({ theme }) => ({
  position: 'relative',
  overflow: 'hidden',
  border: `1px solid ${theme.appBorderColor}`,
  background: '#fff',
}));

const Frame = styled.iframe({
  position: 'absolute',
  top: 0,
  left: 0,
  border: 0,
  background: '#fff',
  transformOrigin: '0 0',
});

const GAP = 12;
const PADDING = 12;
const LABEL_HEIGHT = 28;
const HEIGHTS: (number | 'fit')[] = ['fit', 600, 800, 1000];
const SCALES: (number | 'fit')[] = ['fit', 1, 0.75, 0.5, 0.25];

type Found =
  | { status: 'loading' }
  | { status: 'done'; breakpoints: Breakpoint[]; unreadable: number }
  | { status: 'error'; error: string };

const describeBreakpoint = (breakpoint: Breakpoint) =>
  `${breakpoint.kind === 'min' ? 'from' : 'up to'} ${breakpoint.width}px · @${breakpoint.source} · ${breakpoint.count} ${breakpoint.count === 1 ? 'rule' : 'rules'}`;

function ViewportsView({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const draft = useStore((s) => s.drafts[storyId]);
  // Edits of the markup are kept in the browser and the frames read them; a value changed in Controls
  // lives in the story's own preview only, and the frames start from the story's own values. A draft
  // holds everything that is shown, so it is compared with what is saved to tell an edit of the markup
  const saved = draft ? savedDraftOf(storyId) : undefined;
  const draftedMarkup =
    !!draft &&
    !!saved &&
    (!sameOverrides(draft.overrides, saved.overrides) || !sameDesign(draft.design, saved.design));
  const draftedArgs = argsChanged(storyId);
  const [widths, setWidths] = useState<number[]>([...DEFAULT_WIDTHS]);
  const [height, setHeight] = useState<number | 'fit'>('fit');
  const [scaleChoice, setScaleChoice] = useState<number | 'fit'>('fit');
  const [custom, setCustom] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [found, setFound] = useState<Found>({ status: 'loading' });
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const dialog = useRef<HTMLDivElement>(null);
  // Focus moves into the view while it is open and goes back to where it was when it closes
  useEffect(() => {
    const before = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const holdTab = (event: React.KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const items = [
      ...(dialog.current?.querySelectorAll<HTMLElement>(
        'button, input, select, [tabindex]:not([tabindex="-1"])',
      ) ?? []),
    ].filter(
      (item) => item.getAttribute('aria-disabled') !== 'true' && !item.hasAttribute('disabled'),
    );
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

  useEffect(() => {
    let live = true;
    requestViewports(storyId).then(
      (answer) => live && setFound({ status: 'done', ...answer }),
      (error: unknown) =>
        live &&
        setFound({ status: 'error', error: error instanceof Error ? error.message : 'Failed' }),
    );
    return () => {
      live = false;
    };
  }, [storyId]);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggle = (width: number) =>
    setWidths((now) =>
      now.includes(width)
        ? now.filter((w) => w !== width)
        : now.length >= MAX_FRAMES
          ? now
          : [...now, width].sort((a, b) => a - b),
    );
  const full = widths.length >= MAX_FRAMES;

  const addCustom = () => {
    const width = clampWidth(custom);
    setInvalid(width === undefined);
    if (width === undefined) return;
    setWidths((now) =>
      now.includes(width) || now.length >= MAX_FRAMES ? now : [...now, width].sort((a, b) => a - b),
    );
    setCustom('');
  };

  // Everything has to fit side by side unless a scale is chosen
  const total = widths.reduce((sum, width) => sum + width, 0);
  const room = size.width - PADDING * 2 - GAP * Math.max(0, widths.length - 1);
  const fit = total > 0 && room > 0 ? Math.min(1, Math.max(0.2, room / total)) : 1;
  const scale = scaleChoice === 'fit' ? fit : scaleChoice;
  const frameHeight =
    height === 'fit'
      ? Math.max(200, Math.floor((size.height - PADDING * 2 - LABEL_HEIGHT) / scale))
      : height;

  const breakpoints = found.status === 'done' ? found.breakpoints : [];

  return (
    <Overlay
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label="Viewports"
      tabIndex={-1}
      onKeyDown={holdTab}
    >
      <Header>
        <strong>Viewports</strong>
        <Row role="group" aria-label="Widths">
          {PRESETS.map((width) => (
            <Button
              key={width}
              size="small"
              variant={widths.includes(width) ? 'solid' : 'outline'}
              ariaLabel={`Width ${width}px`}
              aria-pressed={widths.includes(width)}
              disabled={full && !widths.includes(width)}
              onClick={() => toggle(width)}
            >
              {width}
            </Button>
          ))}
        </Row>
        <Row>
          <Input
            type="number"
            inputMode="numeric"
            aria-label="Custom width"
            aria-invalid={invalid}
            placeholder={`${MIN_WIDTH}–${MAX_WIDTH}`}
            min={MIN_WIDTH}
            max={MAX_WIDTH}
            value={custom}
            style={{ width: 90 }}
            onChange={(event) => {
              setCustom(event.target.value);
              setInvalid(false);
            }}
            onKeyDown={(event) => event.key === 'Enter' && addCustom()}
          />
          <Button size="small" ariaLabel="Add the custom width" disabled={full} onClick={addCustom}>
            Add
          </Button>
        </Row>
        <label>
          Height{' '}
          <select
            value={String(height)}
            onChange={(event) =>
              setHeight(event.target.value === 'fit' ? 'fit' : Number(event.target.value))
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
            value={String(scaleChoice)}
            onChange={(event) =>
              setScaleChoice(event.target.value === 'fit' ? 'fit' : Number(event.target.value))
            }
          >
            {SCALES.map((value) => (
              <option key={value} value={value}>
                {value === 'fit' ? 'Fit to window' : `${value * 100}%`}
              </option>
            ))}
          </select>
        </label>
        {draftedMarkup && <span>● Showing unsaved edits</span>}
        {draftedArgs && <span>Edited Controls values are not applied in these frames</span>}
        <span style={{ flex: 1 }} />
        <Button size="small" ariaLabel={false} onClick={onClose}>
          Close
        </Button>
      </Header>
      <Header aria-label="Breakpoints">
        {found.status === 'loading' && <Note>Reading the breakpoints…</Note>}
        {found.status === 'error' && (
          <Note tone="warning">The breakpoints could not be read: {found.error}</Note>
        )}
        {found.status === 'done' && breakpoints.length === 0 && (
          <Note>No width conditions (@media or @container) were found in the style sheets.</Note>
        )}
        {breakpoints.map((breakpoint) => (
          <Row
            key={`${breakpoint.source}:${breakpoint.kind}:${breakpoint.width}`}
            role="group"
            aria-label={describeBreakpoint(breakpoint)}
          >
            <span>{describeBreakpoint(breakpoint)}</span>
            {widthsAround(breakpoint).map((width) => (
              <Button
                key={width}
                size="small"
                variant={widths.includes(width) ? 'solid' : 'outline'}
                ariaLabel={`Width ${width}px`}
                aria-pressed={widths.includes(width)}
                disabled={full && !widths.includes(width)}
                onClick={() => toggle(width)}
              >
                {width}
              </Button>
            ))}
          </Row>
        ))}
        {found.status === 'done' && found.unreadable > 0 && (
          <Note tone="warning">
            {found.unreadable} style {found.unreadable === 1 ? 'sheet' : 'sheets'} could not be read
            (another origin without CORS headers), so their breakpoints are not listed.
          </Note>
        )}
        {full && <Note>At most {MAX_FRAMES} widths at once.</Note>}
      </Header>
      <Area ref={area}>
        {widths.length === 0 && <Note>Pick a width above.</Note>}
        {widths.map((width) => (
          <Column key={width} style={{ width: width * scale }}>
            <Label>
              <span>{width}px</span>
              <span style={{ flex: 1 }} />
              <Button
                size="small"
                variant="ghost"
                ariaLabel={`Remove the ${width}px frame`}
                onClick={() => toggle(width)}
              >
                ×
              </Button>
            </Label>
            <Box style={{ width: width * scale, height: frameHeight * scale }}>
              {/* No data-is-storybook, so the manager does not mistake this iframe for the main preview */}
              <Frame
                title={`${storyId} at ${width}px`}
                src={`iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`}
                style={{ width, height: frameHeight, transform: `scale(${scale})` }}
                onLoad={(event) => {
                  // A key pressed inside the frame does not reach this window: Escape still closes
                  try {
                    event.currentTarget.contentWindow?.addEventListener('keydown', (key) => {
                      if (key.key === 'Escape' && !key.defaultPrevented) onKey.current(key);
                    });
                  } catch {
                    // A frame that is not ours to read has no keys to listen to
                  }
                }}
              />
            </Box>
          </Column>
        ))}
      </Area>
    </Overlay>
  );
}
