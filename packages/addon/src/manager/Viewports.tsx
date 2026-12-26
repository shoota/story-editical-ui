import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'storybook/internal/components';
import { useStorybookState } from 'storybook/manager-api';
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
import {
  Area,
  Box,
  Column,
  DraftNotes,
  Frame,
  GAP,
  HEIGHTS,
  Header,
  LABEL_HEIGHT,
  Label,
  Overlay,
  PADDING,
  SCALES,
  useModal,
  useSize,
} from './modal.tsx';
import { requestViewports, useStore } from './store.ts';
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

type Found =
  | { status: 'loading' }
  | { status: 'done'; breakpoints: Breakpoint[]; unreadable: number }
  | { status: 'error'; error: string };

const describeBreakpoint = (breakpoint: Breakpoint) =>
  `${breakpoint.kind === 'min' ? 'from' : 'up to'} ${breakpoint.width}px · @${breakpoint.source} · ${breakpoint.count} ${breakpoint.count === 1 ? 'rule' : 'rules'}`;

function ViewportsView({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const [widths, setWidths] = useState<number[]>([...DEFAULT_WIDTHS]);
  const [height, setHeight] = useState<number | 'fit'>('fit');
  const [scaleChoice, setScaleChoice] = useState<number | 'fit'>('fit');
  const [custom, setCustom] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [found, setFound] = useState<Found>({ status: 'loading' });
  const { dialog, holdTab, listenInFrame } = useModal(onClose);
  const { area, size } = useSize();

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
        <DraftNotes storyId={storyId} />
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
                onLoad={(event) => listenInFrame(event.currentTarget)}
              />
            </Box>
          </Column>
        ))}
      </Area>
    </Overlay>
  );
}
