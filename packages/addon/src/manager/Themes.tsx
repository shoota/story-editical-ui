import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'storybook/internal/components';
import { useStorybookState } from 'storybook/manager-api';
import { describeTheme, MAX_CELLS, type Theme, themeKey } from '../shared/themes.ts';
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
import { requestThemes, useStore } from './store.ts';
import { lookOf, type Pin, pinTheme } from './themePin.ts';
import { Note, Row } from './ui.tsx';

/**
 * Toolbar button for the theme matrix (feature `themeMatrix`, off by default): the story shown
 * side by side in the page's own look and in each theme the style sheets define (a `data-theme`
 * value, a class such as `.dark`). Nothing is saved, and nothing is written to the story
 */
export function ThemesTool() {
  const { storyId } = useStorybookState();
  const enabled = useStore((s) => s.featuresKnown && s.features.themeMatrix);
  const [open, setOpen] = useState(false);
  // The view is of the story it was opened on
  useEffect(() => setOpen(false), [storyId]);
  if (!enabled) return null;
  return (
    <>
      <Button
        variant={open ? 'solid' : 'ghost'}
        size="small"
        ariaLabel="Show the story in every theme"
        onClick={() => setOpen(true)}
      >
        Themes
      </Button>
      {open &&
        createPortal(
          <ThemesView storyId={storyId} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

const WIDTHS = [320, 375, 480, 768, 1024, 1280];
/** Frames in a row when they are scaled to fit */
const COLUMNS = 4;
/** How often a frame is looked at, and for how long (a story that is slow to render is waited for) */
const LOOK_EVERY_MS = 700;
const LOOK_TICKS = 40;

interface Cell {
  id: string;
  label: string;
  theme?: Theme;
}

type Found =
  | { status: 'loading' }
  | { status: 'done'; themes: Theme[]; preferenceRules: number; unreadable: number }
  | { status: 'error'; error: string };

const DEFAULT_CELL: Cell = { id: 'default', label: 'Default' };

type Looks = Record<string, { ready: boolean; look: string }>;

const sameLooks = (a: Looks, b: Looks) => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => b[key]?.ready === a[key]?.ready && b[key]?.look === a[key]?.look)
  );
};

function ThemeFrame({
  storyId,
  cell,
  family,
  width,
  height,
  scale,
  listenInFrame,
  register,
  onPin,
  onLoaded,
}: {
  storyId: string;
  cell: Cell;
  family: Theme[];
  width: number;
  height: number;
  scale: number;
  listenInFrame: (frame: HTMLIFrameElement) => void;
  register: (id: string, frame: HTMLIFrameElement | null) => void;
  onPin: (id: string, pin: Pin | undefined) => void;
  onLoaded: () => void;
}) {
  const element = useRef<HTMLIFrameElement | null>(null);
  const attached = useRef<Document | null>(null);
  const pin = useRef<Pin | undefined>(undefined);
  // The timer and the load event read the latest props, whenever they fire
  const latest = useRef({ cell, family, listenInFrame, register, onPin });
  latest.current = { cell, family, listenInFrame, register, onPin };

  /**
   * Takes hold of the frame's page once it has one: the key listener and the theme. It is tried on
   * a timer as well as on `load`, because `load` waits for every image and a story that has one
   * that never comes would be shown unthemed (and its Escape key would not work) until it does
   */
  const attach = () => {
    const frame = element.current;
    if (!frame) return;
    try {
      const win = frame.contentWindow;
      const doc = win?.document;
      if (!win || !doc || doc === attached.current || doc.location.href === 'about:blank') return;
      attached.current = doc;
      const now = latest.current;
      now.listenInFrame(frame);
      pin.current?.stop();
      pin.current = now.cell.theme ? pinTheme(win, now.cell.theme, now.family) : undefined;
      now.onPin(now.cell.id, pin.current);
    } catch {
      // A frame that is not ours to read or write to keeps its own look
    }
  };
  useEffect(() => {
    const timer = setInterval(attach, 250);
    // After a minute `load` is what is left, which a page that reloads itself still fires
    const stop = setTimeout(() => clearInterval(timer), 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
      pin.current?.stop();
      pin.current = undefined;
      latest.current.onPin(latest.current.cell.id, undefined);
    };
  }, []);
  const setElement = useCallback((frame: HTMLIFrameElement | null) => {
    element.current = frame;
    latest.current.register(latest.current.cell.id, frame);
  }, []);

  return (
    // No data-is-storybook, so the manager does not mistake this iframe for the main preview
    <Frame
      ref={setElement}
      title={`${storyId} in ${cell.label}`}
      src={`iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`}
      style={{ width, height, transform: `scale(${scale})` }}
      onLoad={() => {
        attach();
        onLoaded();
      }}
    />
  );
}

function ThemesView({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const { dialog, holdTab, listenInFrame } = useModal(onClose);
  const { area, size } = useSize();
  const [width, setWidth] = useState(480);
  const [height, setHeight] = useState<number | 'fit'>('fit');
  const [scaleChoice, setScaleChoice] = useState<number | 'fit'>('fit');
  const [found, setFound] = useState<Found>({ status: 'loading' });
  const [picked, setPicked] = useState<string[]>([]);
  const [looks, setLooks] = useState<Looks>({});
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const pins = useRef(new Map<string, Pin>());
  // Counts the loads of frames: each one starts the reading of the looks again
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    let live = true;
    requestThemes(storyId).then(
      (answer) => {
        if (!live) return;
        setFound({ status: 'done', ...answer });
        setPicked(answer.themes.slice(0, MAX_CELLS - 1).map(themeKey));
      },
      (error: unknown) =>
        live &&
        setFound({ status: 'error', error: error instanceof Error ? error.message : 'Failed' }),
    );
    return () => {
      live = false;
    };
  }, [storyId]);

  const themes = found.status === 'done' ? found.themes : [];
  const cells: Cell[] = [
    DEFAULT_CELL,
    ...themes
      .filter((theme) => picked.includes(themeKey(theme)))
      .map((theme) => ({ id: themeKey(theme), label: describeTheme(theme), theme })),
  ];
  const full = cells.length >= MAX_CELLS;
  const toggle = (theme: Theme) =>
    setPicked((now) =>
      now.includes(themeKey(theme))
        ? now.filter((key) => key !== themeKey(theme))
        : now.length + 1 >= MAX_CELLS
          ? now
          : [...now, themeKey(theme)],
    );

  // Does a theme change anything? Each frame is compared with the page's own look, once its story
  // has rendered, so a theme that takes no effect says so instead of passing for one
  const ids = cells.map((cell) => cell.id).join('\n');
  useEffect(() => {
    let ticks = 0;
    const read = () => {
      const next: Record<string, { ready: boolean; look: string }> = {};
      for (const [id, frame] of frames.current) {
        try {
          if (!frame.contentWindow) continue;
          const state = lookOf(frame.contentWindow);
          // A theme that has not been put on the page yet says nothing about the theme
          const themed = id !== DEFAULT_CELL.id;
          next[id] = {
            ...state,
            ready: state.ready && (!themed || pins.current.get(id)?.applied() === true),
          };
        } catch {
          // A frame that is not ours to read has no look to compare
        }
      }
      // The same looks are not a new state: nothing is drawn again
      setLooks((now) => (sameLooks(now, next) ? now : next));
      if (++ticks >= LOOK_TICKS) clearInterval(timer);
    };
    const timer = setInterval(read, LOOK_EVERY_MS);
    return () => clearInterval(timer);
    // A new width or a frame that loaded again can change a look: read again, for the same time
  }, [ids, width, loads]);

  const cols = Math.min(cells.length, COLUMNS);
  const rows = Math.ceil(cells.length / cols);
  const room = size.width - PADDING * 2 - GAP * Math.max(0, cols - 1);
  const fit = room > 0 ? Math.min(1, Math.max(0.2, room / (cols * width))) : 1;
  const scale = scaleChoice === 'fit' ? fit : scaleChoice;
  const frameHeight =
    height === 'fit'
      ? Math.max(
          200,
          Math.floor(
            (size.height - PADDING * 2 - GAP * (rows - 1) - rows * LABEL_HEIGHT) / rows / scale,
          ),
        )
      : height;
  const base = looks.default;

  return (
    <Overlay
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label="Themes"
      tabIndex={-1}
      onKeyDown={holdTab}
    >
      <Header>
        <strong>Themes</strong>
        <label>
          Width{' '}
          <select value={width} onChange={(event) => setWidth(Number(event.target.value))}>
            {WIDTHS.map((value) => (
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
      <Header aria-label="Style sheet themes">
        {found.status === 'loading' && <Note>Reading the themes…</Note>}
        {found.status === 'error' && (
          <Note tone="warning">The themes could not be read: {found.error}</Note>
        )}
        {found.status === 'done' && themes.length === 0 && (
          <Note>
            No theme was found in the style sheets: a rule on a class such as <code>.dark</code> or
            on a value of <code>data-theme</code> that sets <code>color-scheme</code> or a palette
            of custom properties.
          </Note>
        )}
        <Row role="group" aria-label="Themes found">
          {themes.map((theme) => {
            const on = picked.includes(themeKey(theme));
            return (
              <Button
                key={themeKey(theme)}
                size="small"
                variant={on ? 'solid' : 'outline'}
                ariaLabel={`Theme ${describeTheme(theme)}`}
                aria-pressed={on}
                disabled={!on && full}
                onClick={() => toggle(theme)}
              >
                {describeTheme(theme)} · {theme.count} {theme.count === 1 ? 'rule' : 'rules'}
              </Button>
            );
          })}
        </Row>
        {found.status === 'done' && found.preferenceRules > 0 && (
          <Note>
            {found.preferenceRules} {found.preferenceRules === 1 ? 'rule waits' : 'rules wait'} for
            the system's color scheme (prefers-color-scheme) and cannot be shown in a frame.
          </Note>
        )}
        {found.status === 'done' && found.unreadable > 0 && (
          <Note tone="warning">
            {found.unreadable} style {found.unreadable === 1 ? 'sheet' : 'sheets'} could not be read
            (another origin without CORS headers), so their themes are not listed.
          </Note>
        )}
        {full && <Note>At most {MAX_CELLS} frames at once, the default among them.</Note>}
      </Header>
      <Area ref={area} style={{ flexWrap: 'wrap', alignContent: 'flex-start' }}>
        {cells.map((cell) => {
          const mine = looks[cell.id];
          const status =
            cell.id === 'default'
              ? 'The page as it loads'
              : !mine?.ready || !base?.ready
                ? 'Loading…'
                : mine.look === base.look
                  ? 'No visible change from the default'
                  : 'Differs from the default';
          return (
            <Column key={cell.id} style={{ width: width * scale }}>
              <Label title={`${cell.label}: ${status}`}>
                <span>{cell.label}</span>
                <span
                  style={{
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontWeight: 400,
                  }}
                >
                  {status}
                </span>
              </Label>
              <Box style={{ width: width * scale, height: frameHeight * scale }}>
                <ThemeFrame
                  storyId={storyId}
                  cell={cell}
                  family={themes}
                  width={width}
                  height={frameHeight}
                  scale={scale}
                  listenInFrame={listenInFrame}
                  register={(id, frame) => {
                    if (frame) frames.current.set(id, frame);
                    else frames.current.delete(id);
                  }}
                  onPin={(id, pin) => {
                    if (pin) pins.current.set(id, pin);
                    else pins.current.delete(id);
                  }}
                  onLoaded={() => setLoads((n) => n + 1)}
                />
              </Box>
            </Column>
          );
        })}
      </Area>
    </Overlay>
  );
}
