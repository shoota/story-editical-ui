import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'storybook/internal/components';
import { useStorybookState } from 'storybook/manager-api';
import { MAX_NODES, STRESS_MODES, type StressMode } from '../shared/stress.ts';
import { isRendered, useFrameAttach } from './frameHold.ts';
import {
  Area,
  Box,
  Column,
  DraftNotes,
  Frame,
  FrameSizes,
  GAP,
  Header,
  LABEL_HEIGHT,
  Label,
  Overlay,
  PADDING,
  useModal,
  useSize,
} from './modal.tsx';
import { useStore } from './store.ts';
import { type Stress, stressFrame } from './stressPin.ts';
import { Note } from './ui.tsx';

/**
 * Toolbar button for the content stress view (feature `contentStress`, off by default): the story
 * shown side by side as it loads and with its text made long, empty, pseudo-localized, CJK and
 * right-to-left. Only the frames' own text changes: nothing is saved, and the story's own preview
 * is not touched, so a stressed text can never reach an edit, a draft, an export or a file
 */
export function StressTool() {
  const { storyId } = useStorybookState();
  const enabled = useStore((s) => s.featuresKnown && s.features.contentStress);
  const [open, setOpen] = useState(false);
  // The view is of the story it was opened on
  useEffect(() => setOpen(false), [storyId]);
  if (!enabled) return null;
  return (
    <>
      <Button
        variant={open ? 'solid' : 'ghost'}
        size="small"
        ariaLabel="Show the story with stressed text"
        onClick={() => setOpen(true)}
      >
        Content
      </Button>
      {open &&
        createPortal(
          <StressView storyId={storyId} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

const WIDTHS = [240, 320, 375, 480, 768, 1024];
/** Frames in a row when they are scaled to fit */
const COLUMNS = 3;
/** How often a frame is looked at, and for how long (a story that is slow to render is waited for) */
const LOOK_EVERY_MS = 700;
const LOOK_TICKS = 40;

interface Cell {
  id: string;
  label: string;
  note: string;
  mode?: StressMode;
}

const CELLS: Cell[] = [
  { id: 'default', label: 'Default', note: 'The page as it loads' },
  ...STRESS_MODES.map((mode) => ({
    id: mode.id,
    label: mode.label,
    note: mode.note,
    mode: mode.id,
  })),
];

type Reads = Record<
  string,
  { ready: boolean; replaced: number; stopped: boolean; limited: boolean; held: number }
>;

const sameReads = (a: Reads, b: Reads) => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        b[key]?.ready === a[key]?.ready &&
        b[key]?.replaced === a[key]?.replaced &&
        b[key]?.stopped === a[key]?.stopped &&
        b[key]?.limited === a[key]?.limited &&
        b[key]?.held === a[key]?.held,
    )
  );
};

function StressFrame({
  storyId,
  cell,
  width,
  height,
  scale,
  listenInFrame,
  register,
  onStress,
  onLoaded,
}: {
  storyId: string;
  cell: Cell;
  width: number;
  height: number;
  scale: number;
  listenInFrame: (frame: HTMLIFrameElement) => void;
  register: (id: string, frame: HTMLIFrameElement | null) => void;
  onStress: (id: string, stress: Stress | undefined) => void;
  onLoaded: () => void;
}) {
  const stress = useRef<Stress | undefined>(undefined);
  // The timer and the load event read the latest props, whenever they fire
  const latest = useRef({ cell, listenInFrame, register, onStress });
  latest.current = { cell, listenInFrame, register, onStress };

  // The key listener and the replacement go on once the frame has a page of its own
  const { setElement, attach } = useFrameAttach(
    (frame, win) => {
      const now = latest.current;
      now.listenInFrame(frame);
      stress.current?.stop();
      stress.current = now.cell.mode ? stressFrame(win, now.cell.mode) : undefined;
      now.onStress(now.cell.id, stress.current);
    },
    (frame) => latest.current.register(latest.current.cell.id, frame),
  );
  useEffect(
    () => () => {
      stress.current?.stop();
      stress.current = undefined;
      latest.current.onStress(latest.current.cell.id, undefined);
    },
    [],
  );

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

function StressView({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const { dialog, holdTab, listenInFrame } = useModal(onClose);
  const { area, size } = useSize();
  const [width, setWidth] = useState(320);
  const [height, setHeight] = useState<number | 'fit'>('fit');
  const [scaleChoice, setScaleChoice] = useState<number | 'fit'>('fit');
  const [reads, setReads] = useState<Reads>({});
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const stresses = useRef(new Map<string, Stress>());
  // Counts the loads of frames: each one starts the reading again
  const [loads, setLoads] = useState(0);

  // How much text was replaced in each frame, once its story has rendered
  useEffect(() => {
    let ticks = 0;
    const read = () => {
      const next: Reads = {};
      for (const [id, frame] of frames.current) {
        const stress = stresses.current.get(id);
        if (!stress) continue;
        try {
          const win = frame.contentWindow;
          next[id] = {
            ready: Boolean(win && isRendered(win) && stress.applied()),
            replaced: stress.replaced(),
            stopped: stress.stopped(),
            limited: stress.limited(),
            held: stress.held(),
          };
        } catch {
          // A frame that is not ours to read has nothing to say
        }
      }
      // The same numbers are not a new state: nothing is drawn again
      setReads((now) => (sameReads(now, next) ? now : next));
      if (++ticks >= LOOK_TICKS) clearInterval(timer);
    };
    const timer = setInterval(read, LOOK_EVERY_MS);
    return () => clearInterval(timer);
    // A new width or a frame that loaded again can change the text: read again, for the same time
  }, [width, loads]);

  const cols = Math.min(CELLS.length, COLUMNS);
  const rows = Math.ceil(CELLS.length / cols);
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

  return (
    <Overlay
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label="Content"
      tabIndex={-1}
      onKeyDown={holdTab}
    >
      <Header>
        <strong>Content</strong>
        <FrameSizes
          widths={WIDTHS}
          width={width}
          onWidth={setWidth}
          height={height}
          onHeight={setHeight}
          scale={scaleChoice}
          onScale={setScaleChoice}
        />
        <DraftNotes storyId={storyId} />
        <span style={{ flex: 1 }} />
        <Button size="small" ariaLabel={false} onClick={onClose}>
          Close
        </Button>
      </Header>
      <Header aria-label="About the stress">
        <Note>
          The text of the story is replaced in each frame:{' '}
          {STRESS_MODES.map((mode) => `${mode.label} (${mode.note})`).join('; ')}. Only the text on
          the page changes, not its markup or styles, and nothing is saved. Placeholders, alt text,
          text in a shadow root and text drawn by CSS are not replaced.
        </Note>
      </Header>
      <Area ref={area} style={{ flexWrap: 'wrap', alignContent: 'flex-start' }}>
        {CELLS.map((cell) => {
          const mine = reads[cell.id];
          const status = !cell.mode
            ? cell.note
            : !mine?.ready
              ? 'Loading…'
              : mine.stopped
                ? 'Stopped: the page changes its text too fast'
                : `${
                    mine.replaced === 0
                      ? 'No text to replace'
                      : `${mine.replaced} ${mine.replaced === 1 ? 'text' : 'texts'} replaced`
                  }${
                    mine.limited
                      ? ` (the first ${MAX_NODES.toLocaleString('en-US')} text nodes only)`
                      : ''
                  }${
                    mine.held > 0
                      ? ` (${mine.held} left alone: the page rewrites ${mine.held === 1 ? 'it' : 'them'} too often)`
                      : ''
                  }`;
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
                <StressFrame
                  storyId={storyId}
                  cell={cell}
                  width={width}
                  height={frameHeight}
                  scale={scale}
                  listenInFrame={listenInFrame}
                  register={(id, frame) => {
                    if (frame) frames.current.set(id, frame);
                    else frames.current.delete(id);
                  }}
                  onStress={(id, stress) => {
                    if (stress) stresses.current.set(id, stress);
                    else stresses.current.delete(id);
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
