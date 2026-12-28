import type { Channel } from 'storybook/internal/channels';
import { STORY_RENDERED } from 'storybook/internal/core-events';
import { type A11yLens, isLens } from '../shared/a11y.ts';
import { isLevel, MAX_CANDIDATES } from '../shared/contrast.ts';
import { toCssRule } from '../shared/overrides.ts';
import { type Box, measure } from '../shared/redlines.ts';
import {
  type CommitEdit,
  type A11yDone,
  type A11yRequest,
  type ContrastDone,
  type ContrastRequest,
  type EditCommand,
  type EditPatch,
  EVENTS,
  type ExportHtmlDone,
  type ExportHtmlRequest,
  type SnapshotDone,
  type SnapshotRequest,
  type OverridesStatus,
  ROOT_ATTR,
  type ThemesDone,
  type ThemesRequest,
  type CssCoverageDone,
  type CssCoverageRequest,
  type TokenLintDone,
  type TokenLintRequest,
  type ViewportsDone,
  type ViewportsRequest,
} from '../shared/protocol.ts';
import {
  findElement,
  leafTextNodes,
  type Mount,
  mounts,
  onApplied,
  onMounted,
  originalText,
  releaseLive,
  setLive,
} from './apply.ts';
import { describe, labelFor, selectorFor, targetFor } from './describe.ts';
import { htmlOf } from './export-html.ts';
import { snapshotOf } from './snapshot.ts';
import { type InlineEditor, openInlineEditor } from './inline-text.ts';
import { createOverlay, type HandleName, isOwnUi } from './overlay.ts';
import { watchClasses } from './classes.ts';
import { missingTokens, watchTokens } from './tokens.ts';
import { setupMove } from './design/move.ts';
import { normalizeStates, type PseudoState } from '../shared/pseudo.ts';
import { createPseudoForcer } from './pseudo.ts';
import { isEmptyMedia, type MediaEmulation, mediaKey, normalizeMedia } from '../shared/media.ts';
import { createMediaEmulator } from './media.ts';
import { onStylesChanged } from './stylesheets.ts';
import { type A11yScan, loadNames, scanA11y } from './a11y.ts';
import { scanContrast, watchStale } from './contrast.ts';
import { scanCssCoverage } from './csscoverage.ts';
import { scanTokenLint } from './tokenlint.ts';
import { collectThemes } from './themes.ts';
import { collectBreakpoints } from './viewports.ts';
import { buildTree } from './tree.ts';

interface Selection {
  storyId: string;
  selector: string;
}

interface Gesture {
  cancel: () => void;
}

/** Editing on the canvas works only in the regular story view (`#storybook-root`), not in docs or the compare pane */
const isCanvas = (mount: Mount) => mount.root.id === 'storybook-root';

const px = (value: string) => Number.parseFloat(value) || 0;

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (/^(input|textarea|select)$/i.test(target.localName) || target.isContentEditable);

export function setupEditor(channel: Channel) {
  const overlay = createOverlay();
  const cursor = document.createElement('style');
  cursor.textContent =
    'html[data-se-editing] :not([data-se-ui], [data-se-ui] *) { cursor: default !important; }';
  document.head.append(cursor);

  let editMode = false;
  let editStory: string | undefined;
  let selection: Selection | undefined;
  let gesture: Gesture | undefined;
  /** Whether the gesture is a node being dragged (a drag can start while nothing else is going on) */
  let moving = false;
  let inline: InlineEditor | undefined;
  let lastEmitted = 'null';
  /** Whether the selected element has a component that can be copied (so the key is not taken otherwise) */
  let canCopy = false;
  let lastTree = '';
  let treeTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverElement: Element | undefined;
  /** Whether the distances between the selected and the hovered element are drawn (feature `redlines`; the manager turns it on) */
  let redlinesOn = false;
  /** The pseudo-class states forced on the selected element (feature `pseudoStates`); they last as long as it stays selected */
  let forcedStates: PseudoState[] = [];
  const forcer = createPseudoForcer();
  /** The media preferences that the page's media queries answer (feature `mediaEmulation`); the page's own until the manager asks */
  const mediaEmulator = createMediaEmulator();
  let mediaWanted: MediaEmulation = {};
  /** Whether the manager has asked at all (its section is open): until then the page's queries are not even counted */
  let mediaAsked = false;
  /** Looks at the page's style sheets for as long as something is emulated, so that a sheet that comes in is answered */
  let mediaWatch: (() => void) | undefined;
  /** The last report sent, so that a watch that finds nothing new says nothing */
  let mediaSent = '';
  /** The texts that failed the last contrast check (feature `contrast`), outlined on the canvas until the page changes */
  let contrast: { storyId: string; elements: Element[]; stop: () => void } | undefined;
  /** The last token lint (feature `tokenLint`): watched, so that the manager is told when the page has changed since */
  let tokenLint: { storyId: string; stop: () => void } | undefined;
  /** The last coverage report (feature `cssCoverage`): watched in the same way */
  let cssCoverage: { storyId: string; stop: () => void } | undefined;
  /** The last accessibility check (feature `a11yOutline`): what each lens draws, and the one on the canvas, until the page changes */
  let a11y:
    { storyId: string; lens: A11yLens; notes: A11yScan['notes']; stop: () => void } | undefined;

  const mountFor = (storyId: string) => [...mounts.values()].find((m) => m.storyId === storyId);

  const selected = () => {
    const mount = selection && mountFor(selection.storyId);
    const element = mount && findElement(mount.root, selection!.selector);
    return mount && element ? { mount, element } : undefined;
  };

  const placeSelection = () => {
    overlay.marks(contrast?.elements ?? []);
    overlay.notes(a11y ? a11y.notes[a11y.lens] : []);
    const target = selected();
    // Handles are shown only in edit mode
    overlay.select(target?.element, Boolean(target) && editMode);
    placeHover();
  };

  /** The box of an element in the viewport, or nothing when it has none */
  const boxOf = (element: Element): Box | undefined => {
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
    return width > 0 || height > 0 ? { left, top, right, bottom } : undefined;
  };

  /** Do not overlay the hover frame on the selected element */
  const placeHover = () => {
    const target = selected();
    const element =
      hoverElement?.isConnected && hoverElement !== target?.element ? hoverElement : undefined;
    // Distances only in edit mode, with something selected and another element hovered, and not
    // while a resize, a drag or an in-place edit is going on (each of them is a `gesture`)
    const from = redlinesOn && editMode && !gesture && target ? boxOf(target.element) : undefined;
    const to = from && element ? boxOf(element) : undefined;
    // The distances first: when there are any, the hover label is not drawn
    overlay.redlines(from && to ? measure(from, to) : []);
    overlay.hover(element, element ? labelFor(element).split(' "')[0] : '');
  };

  /** Puts the forced states on the selected element, and takes them off anything else (also after a render replaced it) */
  const syncPseudo = () => forcer.force(selected()?.element, forcedStates);

  const refresh = () => {
    syncPseudo();
    placeSelection();
    // Do not send info while an action is in progress (send it all at once after it is committed)
    if (gesture) return;
    const target = selected();
    // If the element is merely not found, such as for a moment during HMR, keep the selection
    if (selection && !target) return;
    const info = target
      ? {
          ...describe(target.element, target.mount),
          missingTokens: missingTokens(target.element),
          ...(forcedStates.length > 0 ? { pseudo: [...forcedStates] } : {}),
        }
      : null;
    canCopy = Boolean(info?.component);
    const serialized = JSON.stringify(info);
    if (serialized === lastEmitted) return;
    lastEmitted = serialized;
    channel.emit(EVENTS.ELEMENT_SELECTED, info);
  };

  /** The layer tree. Sent only when it has changed and no action is in progress */
  const emitTree = (immediate = false) => {
    clearTimeout(treeTimer);
    treeTimer = setTimeout(
      () => {
        const mount = [...mounts.values()].find(isCanvas);
        if (!mount || gesture) return;
        const payload = buildTree(mount);
        const serialized = JSON.stringify(payload);
        if (serialized === lastTree && !immediate) return;
        lastTree = serialized;
        channel.emit(EVENTS.TREE, payload);
      },
      immediate ? 0 : 200,
    );
  };

  const select = (next: Selection | undefined) => {
    inline?.close(true);
    // A state is forced on one element: another one starts without
    if (next?.storyId !== selection?.storyId || next?.selector !== selection?.selector) {
      forcedStates = [];
    }
    selection = next;
    lastEmitted = '';
    refresh();
  };

  /** Takes the outlines off. With `stale`, the manager is told that its result no longer holds */
  const clearContrast = (stale: boolean) => {
    if (!contrast) return;
    const { storyId } = contrast;
    contrast.stop();
    contrast = undefined;
    overlay.marks([]);
    if (stale) channel.emit(EVENTS.CONTRAST_STALE, { storyId });
  };

  /** Stops watching the page for the last token lint. With `stale`, the manager is told that its result no longer holds */
  const clearTokenLint = (stale: boolean) => {
    if (!tokenLint) return;
    const { storyId } = tokenLint;
    tokenLint.stop();
    tokenLint = undefined;
    if (stale) channel.emit(EVENTS.TOKENLINT_STALE, { storyId });
  };

  /** Stops watching the page for the last coverage report. With `stale`, the manager is told that its result no longer holds */
  const clearCssCoverage = (stale: boolean) => {
    if (!cssCoverage) return;
    const { storyId } = cssCoverage;
    cssCoverage.stop();
    cssCoverage = undefined;
    if (stale) channel.emit(EVENTS.CSSCOVERAGE_STALE, { storyId });
  };

  /** Counts the times the manager has taken the labels back: a check that began before one is dropped */
  let a11yEpoch = 0;
  /** Takes the labels off. With `stale`, the manager is told that its result no longer holds */
  const clearA11y = (stale: boolean) => {
    if (!a11y) return;
    const { storyId } = a11y;
    a11y.stop();
    a11y = undefined;
    overlay.notes([]);
    if (stale) channel.emit(EVENTS.A11Y_STALE, { storyId });
  };

  const setEditMode = (enabled: boolean) => {
    // Report the current state even when it has not changed. If only the preview was reloaded and
    // is out of sync with the manager, the next action can bring them back in line
    if (enabled === editMode) {
      channel.emit(EVENTS.EDIT_MODE_CHANGED, { enabled });
      return;
    }
    editMode = enabled;
    editStory = enabled ? [...mounts.values()].find(isCanvas)?.storyId : undefined;
    document.documentElement.toggleAttribute('data-se-editing', enabled);
    inline?.close(false);
    gesture?.cancel();
    if (!enabled) {
      hover(undefined);
      // The manager is told too, or it would still show the state as forced when edit mode is back
      if (forcedStates.length > 0) {
        forcedStates = [];
        lastEmitted = '';
        refresh();
      }
    }
    placeSelection();
    channel.emit(EVENTS.EDIT_MODE_CHANGED, { enabled });
  };

  const hover = (element: Element | undefined) => {
    hoverElement = element;
    placeHover();
  };

  /** Finds the story the clicked element belongs to. Anything outside the root (a portal) is treated as part of the displayed story */
  const locate = (target: EventTarget | null) => {
    if (!(target instanceof Element) || isOwnUi(target)) return undefined;
    const root = target.closest<HTMLElement>(`[${ROOT_ATTR}]`);
    if (root === target) return undefined;
    if (root) {
      const mount = mounts.get(root);
      return mount && isCanvas(mount) ? { mount, element: target } : undefined;
    }
    const mount = [...mounts.values()].find(isCanvas);
    if (!mount || target === document.body || !document.body.contains(target)) return undefined;
    return { mount, element: target };
  };

  /** In edit mode, blocks clicks and the like on the story itself. Interactions with the editing UI pass through */
  const swallow = (event: Event) => {
    if (!editMode || isOwnUi(event.target)) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  };

  // Dragging a node of a design page. It is set up first: it has to see a press before `swallow`
  // stops it, and the release that ends a drag must not reach the selection below
  setupMove({
    channel,
    isEditing: () => editMode,
    canvas: () => {
      const mount = [...mounts.values()].find(isCanvas);
      return mount && { storyId: mount.storyId, root: mount.root };
    },
    busy: () => Boolean(inline) || (gesture !== undefined && !moving),
    setGesture: (cancel) => {
      moving = cancel !== undefined;
      gesture = cancel && { cancel };
      if (cancel) hover(undefined);
    },
  });

  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu']) {
    window.addEventListener(type, swallow, true);
  }
  // Double-click edits the text in place (only for elements without child elements)
  window.addEventListener(
    'dblclick',
    (event) => {
      if (!swallow(event)) return;
      const target = locate(event.target);
      if (target) startInline(target.mount, target.element);
    },
    true,
  );
  // Disabled elements do not fire click, so select on pointerup
  window.addEventListener(
    'pointerup',
    (event) => {
      if (!swallow(event)) return;
      const target = locate(event.target);
      if (!target) return;
      select({
        storyId: target.mount.storyId,
        selector: selectorFor(target.element, target.mount.root),
      });
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (event) => {
      if (editMode && !gesture && !isOwnUi(event.target)) hover(locate(event.target)?.element);
    },
    true,
  );
  // When the pointer leaves the preview (for the panel, etc.), remove the hover frame
  document.documentElement.addEventListener('mouseleave', () => hover(undefined));

  const command = (name: EditCommand) => channel.emit(EVENTS.EDIT_COMMAND, name);
  window.addEventListener(
    'keydown',
    (event) => {
      if (!editMode || isTextField(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const act = (run: () => void) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        run();
      };
      if (event.key === 'Escape') {
        act(() => {
          if (gesture) gesture.cancel();
          else if (selection) select(undefined);
          else setEditMode(false);
        });
      } else if (mod && key === 'z') act(() => command(event.shiftKey ? 'redo' : 'undo'));
      else if (mod && key === 'y') act(() => command('redo'));
      else if (mod && key === 'c' && canCopy && !window.getSelection()?.toString()) {
        act(() => command('copy'));
      } else if (mod && key === 'v') act(() => command('paste'));
      else if ((event.key === 'Delete' || event.key === 'Backspace') && selection) {
        act(() => command('delete'));
      }
    },
    true,
  );

  window.addEventListener('scroll', placeSelection, true);
  window.addEventListener('resize', placeSelection);

  // ---- In-place text editing ---------------------------------------------------------------
  const startInline = (mount: Mount, element: Element) => {
    const nodes = leafTextNodes(element, mount);
    if (!nodes) return;
    select({ storyId: mount.storyId, selector: selectorFor(element, mount.root) });
    const original = originalText(mount, nodes);
    const shown = nodes.map((node) => node.data).join('');
    const info = targetFor(element, mount);
    mount.gesture = true;
    const editor: InlineEditor = openInlineEditor({
      element,
      container: overlay.container,
      value: shown,
      // Make the element's own text transparent so only the overlaid input's text shows
      onStart: () =>
        setLive(
          mount,
          toCssRule(
            mount.storyId,
            { ...info, style: { color: 'transparent' } },
            (property, value) => CSS.supports(property, value),
          ),
        ),
      onClose: (value) => {
        if (inline === editor) inline = undefined;
        gesture = undefined;
        if (value !== undefined && value !== shown) {
          commit(mount, element, { text: { value, from: original } });
          releaseLive(mount);
          setTimeout(refresh, 1600);
        } else {
          mount.gesture = false;
          setLive(mount, '');
        }
        refresh();
      },
    });
    inline = editor;
    gesture = { cancel: () => editor.close(false) };
  };

  // ---- Resize ------------------------------------------------------------------------------
  const commit = (mount: Mount, element: Element, patch: EditPatch) =>
    channel.emit(EVENTS.COMMIT_EDIT, {
      storyId: mount.storyId,
      target: targetFor(element, mount),
      patch,
    } satisfies CommitEdit);

  const startResize = (name: HandleName, event: PointerEvent) => {
    const target = selected();
    if (!editMode || !target || event.button !== 0) return;
    event.preventDefault();
    const { mount, element } = target;
    const handle = event.currentTarget as HTMLElement;
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    // width / height is the inner size under content-box, so exclude padding and border
    const border = computed.boxSizing === 'border-box';
    const extraWidth = border
      ? 0
      : px(computed.paddingLeft) +
        px(computed.paddingRight) +
        px(computed.borderLeftWidth) +
        px(computed.borderRightWidth);
    const extraHeight = border
      ? 0
      : px(computed.paddingTop) +
        px(computed.paddingBottom) +
        px(computed.borderTopWidth) +
        px(computed.borderBottomWidth);
    const start = {
      x: event.clientX,
      y: event.clientY,
      width: rect.width - extraWidth,
      height: rect.height - extraHeight,
    };
    // width / height have no effect on inline elements, so switch to inline-block to make sure the size changes
    const inline = computed.display === 'inline';
    const info = targetFor(element, mount);
    let style: Record<string, string> = {};

    handle.setPointerCapture(event.pointerId);
    mount.gesture = true;

    const finish = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', cancel);
      gesture = undefined;
    };
    const move = (e: PointerEvent) => {
      style = {};
      if (name.includes('e'))
        style.width = `${Math.max(0, Math.round(start.width + e.clientX - start.x))}px`;
      if (name.includes('s'))
        style.height = `${Math.max(0, Math.round(start.height + e.clientY - start.y))}px`;
      if (inline) style.display = 'inline-block';
      setLive(
        mount,
        toCssRule(mount.storyId, { ...info, style }, (p, v) => CSS.supports(p, v)),
      );
      placeSelection();
    };
    const up = () => {
      const changed = Object.keys(style).some((key) => key !== 'display');
      finish();
      if (changed) {
        commit(mount, element, { style });
        releaseLive(mount);
        // If the draft never arrives, live is removed, so bring the selection frame back in line too
        setTimeout(refresh, 1600);
      } else {
        mount.gesture = false;
        setLive(mount, '');
      }
      refresh();
    };
    const cancel = () => {
      finish();
      mount.gesture = false;
      setLive(mount, '');
      refresh();
    };
    gesture = { cancel };
    // The pointer is on the handle now: nothing is hovered, so no distance stays drawn (a drag does the same)
    hover(undefined);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', cancel);
  };

  for (const [name, handle] of Object.entries(overlay.handles)) {
    handle.addEventListener('pointerdown', (event) => startResize(name as HandleName, event));
  }

  // ---- Integration with the manager --------------------------------------------------------
  // Escape is pressed in the manager when the canvas does not have focus, and clears the selection:
  // that also stops a node that is being dragged (leaving edit mode does, in `setEditMode`)
  channel.on(EVENTS.SET_EDIT_MODE, ({ enabled }: { enabled: boolean }) => setEditMode(enabled));
  channel.on(EVENTS.SELECT_ELEMENT, (next: Selection | null) => {
    if (!next && moving) gesture?.cancel();
    select(next ?? undefined);
  });
  channel.on(EVENTS.SET_REDLINES, (request: { enabled?: unknown } | null) => {
    // Anything but `true` is off. Drawing touches nothing of the page, so no check goes stale
    redlinesOn = request?.enabled === true;
    placeHover();
  });
  channel.on(EVENTS.SET_PSEUDO, (request: { states?: unknown } | null) => {
    // Only the names the plan has, and only while something is selected in edit mode
    forcedStates = selection && editMode ? normalizeStates(request?.states) : [];
    lastEmitted = '';
    // The colors a forced state brings are not those a check saw, and a state can show or hide
    // what a check listed
    clearContrast(true);
    clearA11y(true);
    refresh();
  });
  /** Answers the page's media queries and tells the manager, unless it has been told the same; true when something changed */
  const answerMedia = (force: boolean) => {
    const report = mediaEmulator.apply(mediaWanted);
    const sent = JSON.stringify(report);
    const changed = force || sent !== mediaSent;
    if (changed) channel.emit(EVENTS.MEDIA_APPLIED, report);
    mediaSent = sent;
    return changed;
  };
  /** A sheet or a story that came in after the last answer is answered too (and counted, for the section) */
  const catchUpMedia = () => {
    try {
      if (!answerMedia(false) || isEmptyMedia(mediaWanted)) return;
      // The copies of a forced state hold the text of the queries as it was
      forcer.invalidate();
      syncPseudo();
    } catch {
      // A page whose style sheets cannot be walked is left as it was: nothing else waits on this
    }
  };
  channel.on(EVENTS.SET_MEDIA, (request: unknown) => {
    const before = mediaKey(mediaWanted);
    mediaWanted = normalizeMedia(request);
    mediaAsked = true;
    // Only while something is emulated is the page watched: nothing is written otherwise
    if (isEmptyMedia(mediaWanted)) {
      mediaWatch?.();
      mediaWatch = undefined;
    } else {
      mediaWatch ??= onStylesChanged(catchUpMedia);
    }
    try {
      answerMedia(true);
    } catch {
      return;
    }
    // The same ask again changes nothing on the page, so no check is told that it did
    if (mediaKey(mediaWanted) === before) return;
    // What a check saw was for other preferences: colors, motion and what a rule applies to may differ
    forcer.invalidate();
    clearContrast(true);
    clearA11y(true);
    clearTokenLint(true);
    clearCssCoverage(true);
    refresh();
  });
  // A story has its own style sheets, and they are in the page only once it has rendered
  channel.on(STORY_RENDERED, () => {
    if (mediaAsked) catchUpMedia();
  });
  channel.on(EVENTS.A11Y_CLEAR, () => {
    // A check that is waiting for the library to come in is cancelled too
    a11yEpoch++;
    clearA11y(false);
  });
  channel.on(EVENTS.A11Y_LENS, (request: { lens?: unknown } | null) => {
    if (!a11y || !isLens(request?.lens)) return;
    a11y.lens = request.lens;
    overlay.notes(a11y.notes[a11y.lens]);
  });
  channel.on(EVENTS.A11Y, async (request: A11yRequest | null) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!request || !requestId) return;
    const storyId = typeof request.storyId === 'string' ? request.storyId : undefined;
    const mount = storyId ? mountFor(storyId) : undefined;
    const answer = (done: A11yDone) => channel.emit(EVENTS.A11Y_DONE, done);
    const notOnThePage = { requestId, ok: false, error: 'That story is not on the page' };
    if (!storyId || !mount) return answer(notOnThePage);
    // The library that works out names comes in on the first check
    const epoch = a11yEpoch;
    const names = await loadNames().catch(() => undefined);
    if (!names) {
      return answer({
        requestId,
        ok: false,
        error: 'The library that works out names could not be loaded',
      });
    }
    // The story can change, and the manager can take the labels back, while the library comes in
    if (mountFor(storyId) !== mount) return answer(notOnThePage);
    if (epoch !== a11yEpoch)
      return answer({ requestId, ok: false, error: 'The check was cancelled' });
    try {
      // What the last check drew is replaced by this one
      clearA11y(false);
      const { report, notes } = scanA11y(mount.storyId, mount, names);
      a11y = {
        storyId: mount.storyId,
        lens: 'landmarks',
        notes,
        stop: watchStale(() => clearA11y(true)),
      };
      overlay.notes(notes.landmarks);
      answer({ requestId, ok: true, report });
    } catch {
      // The manager waits for an answer: a page that cannot be read is an answer too
      answer({ requestId, ok: false, error: 'The page could not be read' });
    }
  });
  channel.on(EVENTS.TOKENLINT_CLEAR, () => clearTokenLint(false));
  channel.on(EVENTS.TOKENLINT, (request: TokenLintRequest | null) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!request || !requestId) return;
    clearTokenLint(false);
    const mount = typeof request.storyId === 'string' ? mountFor(request.storyId) : undefined;
    let done: TokenLintDone;
    try {
      if (!mount) done = { requestId, ok: false, error: 'That story is not on the page' };
      else {
        const report = scanTokenLint(mount.storyId, mount, overlay.container);
        tokenLint = { storyId: mount.storyId, stop: watchStale(() => clearTokenLint(true)) };
        done = { requestId, ok: true, report };
      }
    } catch {
      // The manager waits for an answer: a page that cannot be read is an answer too
      done = { requestId, ok: false, error: 'The page could not be read' };
    }
    channel.emit(EVENTS.TOKENLINT_DONE, done);
  });
  channel.on(EVENTS.CSSCOVERAGE_CLEAR, () => clearCssCoverage(false));
  channel.on(EVENTS.CSSCOVERAGE, (request: CssCoverageRequest | null) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!request || !requestId) return;
    clearCssCoverage(false);
    const mount = typeof request.storyId === 'string' ? mountFor(request.storyId) : undefined;
    let done: CssCoverageDone;
    try {
      if (!mount) done = { requestId, ok: false, error: 'That story is not on the page' };
      else {
        const report = scanCssCoverage(mount.storyId);
        cssCoverage = { storyId: mount.storyId, stop: watchStale(() => clearCssCoverage(true)) };
        done = { requestId, ok: true, report };
      }
    } catch {
      // The manager waits for an answer: a page that cannot be read is an answer too
      done = { requestId, ok: false, error: 'The page could not be read' };
    }
    channel.emit(EVENTS.CSSCOVERAGE_DONE, done);
  });
  channel.on(EVENTS.CONTRAST_CLEAR, () => clearContrast(false));
  channel.on(EVENTS.CONTRAST, (request: ContrastRequest | null) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!request || !requestId) return;
    clearContrast(false);
    const mount = typeof request.storyId === 'string' ? mountFor(request.storyId) : undefined;
    let done: ContrastDone;
    try {
      if (!mount) done = { requestId, ok: false, error: 'That story is not on the page' };
      else if (!isLevel(request.level)) done = { requestId, ok: false, error: 'Unknown level' };
      else {
        const tokens = (Array.isArray(request.tokens) ? request.tokens : [])
          .filter((name): name is string => typeof name === 'string')
          .slice(0, MAX_CANDIDATES);
        const { report, flagged } = scanContrast(mount.storyId, mount, {
          level: request.level,
          tokens,
          host: overlay.container,
        });
        contrast = {
          storyId: mount.storyId,
          elements: flagged,
          stop: watchStale(() => clearContrast(true)),
        };
        overlay.marks(flagged);
        done = { requestId, ok: true, report };
      }
    } catch {
      // The manager waits for an answer: a page that cannot be read is an answer too
      done = { requestId, ok: false, error: 'The page could not be read' };
    }
    channel.emit(EVENTS.CONTRAST_DONE, done);
  });
  channel.on(EVENTS.VIEWPORTS, (request: ViewportsRequest | null) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!request || !requestId) return;
    let done: ViewportsDone;
    try {
      if (typeof request.storyId !== 'string' || !mountFor(request.storyId)) {
        done = { requestId, ok: false, error: 'That story is not on the page' };
      } else {
        const { breakpoints, unreadable } = collectBreakpoints();
        done = { requestId, ok: true, breakpoints, unreadable };
      }
    } catch {
      done = { requestId, ok: false, error: 'The style sheets could not be read' };
    }
    channel.emit(EVENTS.VIEWPORTS_DONE, done);
  });
  channel.on(EVENTS.THEMES, (request: ThemesRequest | null) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!request || !requestId) return;
    let done: ThemesDone;
    try {
      if (typeof request.storyId !== 'string' || !mountFor(request.storyId)) {
        done = { requestId, ok: false, error: 'That story is not on the page' };
      } else {
        const { themes, preferenceRules, unreadable } = collectThemes();
        done = { requestId, ok: true, themes, preferenceRules, unreadable };
      }
    } catch {
      done = { requestId, ok: false, error: 'The style sheets could not be read' };
    }
    channel.emit(EVENTS.THEMES_DONE, done);
  });
  channel.on(EVENTS.REQUEST_TREE, () => emitTree(true));
  channel.on(EVENTS.EXPORT_HTML, (request: ExportHtmlRequest) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!requestId) return;
    const mount = typeof request.storyId === 'string' ? mountFor(request.storyId) : undefined;
    let result: ReturnType<typeof htmlOf>;
    try {
      result = mount ? htmlOf(mount.root) : { error: 'That story is not on the page' };
    } catch {
      // The manager waits for an answer: a page that cannot be read is an answer too
      result = { error: 'The page could not be read' };
    }
    channel.emit(
      EVENTS.EXPORT_HTML_DONE,
      ('html' in result
        ? { requestId, ok: true, html: result.html }
        : { requestId, ok: false, error: result.error }) satisfies ExportHtmlDone,
    );
  });
  // The markup of the story with its styles written on it: read when asked, and nothing is kept
  channel.on(EVENTS.SNAPSHOT, (request: SnapshotRequest) => {
    const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 80) : '';
    if (!requestId) return;
    const mount = typeof request.storyId === 'string' ? mountFor(request.storyId) : undefined;
    let result: ReturnType<typeof snapshotOf>;
    try {
      result = mount ? snapshotOf(mount.root) : { error: 'That story is not on the page' };
    } catch {
      result = { error: 'The page could not be read' };
    }
    channel.emit(
      EVENTS.SNAPSHOT_DONE,
      ('html' in result
        ? { requestId, ok: true, ...result }
        : { requestId, ok: false, error: result.error }) satisfies SnapshotDone,
    );
  });
  // Reading the stylesheets starts the first time the manager asks for a catalog, and only for the
  // catalogs it names, so a page where a feature is off pays nothing for it
  const catalogs: Partial<Record<'tokens' | 'classes', (force?: boolean) => void>> = {};
  channel.on(EVENTS.REQUEST_CATALOGS, (want: { tokens?: boolean; classes?: boolean } | null) => {
    if (want?.tokens === true) {
      if (catalogs.tokens) catalogs.tokens();
      else {
        catalogs.tokens = watchTokens((catalog) => {
          channel.emit(EVENTS.TOKENS, catalog);
          // Which tokens the selected element lacks depends on the catalog
          requestAnimationFrame(refresh);
        });
      }
    }
    if (want?.classes === true) {
      if (catalogs.classes) catalogs.classes();
      else catalogs.classes = watchClasses((catalog) => channel.emit(EVENTS.CLASSES, catalog));
    }
  });
  channel.on(EVENTS.HOVER_ELEMENT, (next: Selection | null) => {
    const mount = next && mountFor(next.storyId);
    hover(mount ? (findElement(mount.root, next.selector) ?? undefined) : undefined);
  });

  onApplied((mount, status) => {
    if (status) {
      channel.emit(EVENTS.OVERRIDES_STATUS, {
        storyId: mount.storyId,
        ...status,
      } satisfies OverridesStatus);
    }
    if (selection && !mountFor(selection.storyId)) select(undefined);
    else if (selection) requestAnimationFrame(refresh);
    emitTree();
  });

  // Leave edit mode when switching to a different story or to the docs view.
  // Re-rendering the same story (HMR, etc.) does not leave it
  onMounted((mount) => {
    // A new render is a new page: what a check said about the last one does not carry over
    clearContrast(true);
    clearA11y(true);
    clearTokenLint(true);
    clearCssCoverage(true);
    // The theme or the root a token is read from can differ for a new story
    for (const reread of Object.values(catalogs)) reread(false);
    inline?.close(false);
    if (editMode && (!isCanvas(mount) || mount.storyId !== editStory)) setEditMode(false);
  });

  channel.emit(EVENTS.EDITOR_READY);
}
