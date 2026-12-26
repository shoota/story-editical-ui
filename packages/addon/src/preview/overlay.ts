/** Markers shown while editing (hover, selection, resize handles). Placed outside body so the story's DOM is left untouched */

import type { Redline } from '../shared/redlines.ts';

export const UI_ATTR = 'data-se-ui';

export type HandleName = 'e' | 's' | 'se';

const HANDLES: Record<HandleName, { cursor: string; css: string }> = {
  e: { cursor: 'ew-resize', css: 'right:-5px;top:50%;margin-top:-4px;' },
  s: { cursor: 'ns-resize', css: 'bottom:-5px;left:50%;margin-left:-4px;' },
  se: { cursor: 'nwse-resize', css: 'right:-5px;bottom:-5px;' },
};

const BLUE = '#1c7ed6';
const ORANGE = '#f76707';
const RED = '#e03131';
const PURPLE = '#7048e8';
/** The distances (feature `redlines`): not red, which is what a failing text is outlined in */
const TEAL = '#0b7285';

/** What a note on the canvas says about its element: fine, worth a look, or wrong */
export type NoteTone = 'ok' | 'warn' | 'bad';
export interface Note {
  element: Element;
  /** Shown as text, never as markup */
  text: string;
  tone: NoteTone;
}

const NOTE_COLORS: Record<NoteTone, string> = { ok: PURPLE, warn: ORANGE, bad: RED };

function create(css: string, parent: Element) {
  const element = document.createElement('div');
  element.style.cssText = css;
  parent.append(element);
  return element;
}

function pill(background: string) {
  return `position:absolute;display:none;padding:1px 6px;border-radius:3px;background:${background};color:#fff;font:11px/16px system-ui,sans-serif;white-space:nowrap;`;
}

export function createOverlay() {
  const container = document.createElement('div');
  container.setAttribute(UI_ATTR, '');
  container.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  // The handles live inside this container too, so they are exempt from the cursor rule on `html[data-se-editing]`
  document.documentElement.append(container);

  const box = (border: string, background: string) =>
    create(
      `position:absolute;display:none;box-sizing:border-box;pointer-events:none;border:${border};background:${background};`,
      container,
    );
  const hoverBox = box(`2px dashed ${ORANGE}`, 'rgba(247, 103, 7, 0.08)');
  const hoverLabel = create(pill(ORANGE), container);
  const selectBox = box(`2px solid ${BLUE}`, 'transparent');
  const sizeLabel = create(pill(BLUE), container);

  /** The outlines of the texts whose contrast fails (feature `contrast`), made as they are needed */
  const markBoxes: HTMLElement[] = [];
  /** The labelled outlines of the accessibility lens (feature `a11yOutline`), made as they are needed */
  const noteBoxes: { box: HTMLElement; label: HTMLElement }[] = [];

  /** The distances between two elements (feature `redlines`), made as they are needed */
  const redlineSlots: {
    line: HTMLElement;
    caps: HTMLElement[];
    guides: HTMLElement[];
    label: HTMLElement;
  }[] = [];
  /**
   * Whether distances are on the canvas. The size label of the selection and the name label of the
   * hovered element are not drawn then: they sit where a distance runs and would hide it
   */
  let quiet = false;

  const handles = {} as Record<HandleName, HTMLElement>;
  for (const name of Object.keys(HANDLES) as HandleName[]) {
    const { cursor, css } = HANDLES[name];
    handles[name] = create(
      `position:absolute;box-sizing:border-box;width:8px;height:8px;border:1px solid ${BLUE};background:#fff;pointer-events:auto;touch-action:none;cursor:${cursor};${css}`,
      selectBox,
    );
    handles[name].dataset.seHandle = name;
  }

  const rectOf = (element: Element | undefined) => {
    const rect = element?.getBoundingClientRect();
    return rect && (rect.width > 0 || rect.height > 0) ? rect : undefined;
  };
  const size = (rect: DOMRect) => `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
  const put = (target: HTMLElement, rect: DOMRect) =>
    Object.assign(target.style, {
      display: 'block',
      top: `${rect.top}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });

  /** A thin line between two points, horizontal or vertical (the guides are dashed) */
  const stroke = (
    target: HTMLElement,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    dashed = false,
  ) => {
    const horizontal = y1 === y2;
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const length = horizontal ? Math.abs(x2 - x1) : Math.abs(y2 - y1);
    Object.assign(target.style, {
      display: 'block',
      // The thin side sits on a whole pixel, so that the line is not smeared over two rows
      left: `${horizontal ? left : Math.round(left)}px`,
      top: `${horizontal ? Math.round(top) : top}px`,
      width: horizontal ? `${length}px` : '1px',
      height: horizontal ? '1px' : `${length}px`,
      background: dashed ? 'transparent' : TEAL,
      borderTop: dashed && horizontal ? `1px dashed ${TEAL}` : '0',
      borderLeft: dashed && !horizontal ? `1px dashed ${TEAL}` : '0',
    });
  };

  return {
    container,
    handles,
    /** Outlines these elements, and no others. Elements that are gone or have no box are skipped */
    marks(elements: readonly Element[]) {
      let used = 0;
      for (const element of elements) {
        const rect = element.isConnected ? rectOf(element) : undefined;
        if (!rect) continue;
        markBoxes[used] ??= box(`2px dashed ${RED}`, 'rgba(224, 49, 49, 0.08)');
        put(markBoxes[used]!, rect);
        used++;
      }
      for (const unused of markBoxes.slice(used)) unused.style.display = 'none';
    },
    /** Outlines these elements, each with a label, and no others. Elements that are gone or have no box are skipped */
    notes(items: readonly Note[]) {
      let used = 0;
      for (const item of items) {
        const rect = item.element.isConnected ? rectOf(item.element) : undefined;
        if (!rect) continue;
        const color = NOTE_COLORS[item.tone];
        if (!noteBoxes[used]) {
          const made = {
            box: box(`2px solid ${color}`, 'transparent'),
            label: create(pill(color), container),
          };
          // What is drawn is for the person editing, not for the page: a screen reader is told nothing of it.
          // Each piece is hidden, not the container: the text box of the in-place editor lives in the
          // container too, and has to stay reachable
          made.box.setAttribute('aria-hidden', 'true');
          made.label.setAttribute('aria-hidden', 'true');
          noteBoxes[used] = made;
        }
        const { box: outline, label } = noteBoxes[used]!;
        outline.style.border = `2px solid ${color}`;
        put(outline, rect);
        label.style.background = color;
        label.textContent = item.text;
        Object.assign(label.style, {
          display: 'block',
          maxWidth: '260px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          left: `${rect.left}px`,
          top: `${rect.top >= 18 ? rect.top - 18 : rect.top + 2}px`,
        });
        used++;
      }
      for (const unused of noteBoxes.slice(used)) {
        unused.box.style.display = 'none';
        unused.label.style.display = 'none';
      }
    },
    /**
     * The distances between the selected element and the hovered one (feature `redlines`): each is a
     * line with a tick at both ends, dashed guides where it is measured to a box it does not touch,
     * and the number beside it. Draws these and no others. The number is written as text, and it is
     * all that is written: nothing of the page goes into a label
     */
    redlines(lines: readonly Redline[]) {
      let used = 0;
      for (const item of lines.slice(0, 4)) {
        if (!redlineSlots[used]) {
          const mark = (kind: string) => {
            const element = create(
              'position:absolute;display:none;box-sizing:border-box;pointer-events:none;',
              container,
            );
            element.dataset.seRedline = kind;
            element.setAttribute('aria-hidden', 'true');
            return element;
          };
          const label = create(pill(TEAL), container);
          label.dataset.seRedline = 'label';
          label.setAttribute('aria-hidden', 'true');
          redlineSlots[used] = {
            line: mark('line'),
            caps: [mark('cap'), mark('cap')],
            guides: [mark('guide')],
            label,
          };
        }
        const slot = redlineSlots[used]!;
        const horizontal = item.axis === 'x';
        stroke(slot.line, item.x1, item.y1, item.x2, item.y2);
        // A tick across each end, so that a segment of no length can still be seen
        const ends: [number, number][] = [
          [item.x1, item.y1],
          [item.x2, item.y2],
        ];
        slot.caps.forEach((cap, index) => {
          const [x, y] = ends[index]!;
          if (horizontal) stroke(cap, x, y - 4, x, y + 4);
          else stroke(cap, x - 4, y, x + 4, y);
        });
        slot.guides.forEach((guide, index) => {
          const segment = item.guides[index];
          if (segment) stroke(guide, segment.x1, segment.y1, segment.x2, segment.y2, true);
          else guide.style.display = 'none';
        });
        slot.label.textContent = item.label;
        Object.assign(slot.label.style, { display: 'block' });
        const width = slot.label.offsetWidth;
        const midX = (item.x1 + item.x2) / 2;
        const midY = (item.y1 + item.y2) / 2;
        // Beside the segment: above a horizontal one, to the right of a vertical one
        Object.assign(slot.label.style, {
          left: `${horizontal ? midX - width / 2 : midX + 6}px`,
          top: `${horizontal ? (midY >= 22 ? midY - 22 : midY + 6) : midY - 9}px`,
        });
        used++;
      }
      for (const unused of redlineSlots.slice(used)) {
        unused.line.style.display = 'none';
        unused.label.style.display = 'none';
        for (const element of [...unused.caps, ...unused.guides]) element.style.display = 'none';
      }
      quiet = used > 0;
      if (selectBox.style.display !== 'none') sizeLabel.style.display = quiet ? 'none' : 'block';
    },
    /** The hovered element. Gets a label with its name and size */
    hover(element: Element | undefined, name = '') {
      const rect = rectOf(element);
      if (!rect) {
        hoverBox.style.display = 'none';
        hoverLabel.style.display = 'none';
        return;
      }
      put(hoverBox, rect);
      hoverLabel.textContent = `${name}  ${size(rect)}`;
      Object.assign(hoverLabel.style, {
        display: quiet ? 'none' : 'block',
        left: `${rect.left}px`,
        top: `${rect.top >= 20 ? rect.top - 20 : rect.top + 2}px`,
      });
    },
    /** The selected element. Handles are shown only when `resizable` */
    select(element: Element | undefined, resizable = true) {
      const rect = rectOf(element);
      if (!rect) {
        selectBox.style.display = 'none';
        sizeLabel.style.display = 'none';
        return;
      }
      put(selectBox, rect);
      for (const handle of Object.values(handles)) {
        handle.style.display = resizable ? 'block' : 'none';
      }
      sizeLabel.textContent = size(rect);
      // Shown while it is measured: a label that is not displayed has no width, and would be put off centre
      sizeLabel.style.display = 'block';
      Object.assign(sizeLabel.style, {
        left: `${rect.left + rect.width / 2 - sizeLabel.offsetWidth / 2}px`,
        top: `${rect.bottom + 8}px`,
      });
      if (quiet) sizeLabel.style.display = 'none';
    },
  };
}

export type Overlay = ReturnType<typeof createOverlay>;

export const isOwnUi = (target: EventTarget | null) =>
  target instanceof Element && target.closest(`[${UI_ATTR}]`) !== null;
