import type { Channel } from 'storybook/internal/channels';
import { toCssRule } from '../shared/overrides.ts';
import {
  type CommitEdit,
  type EditCommand,
  type EditPatch,
  EVENTS,
  type OverridesStatus,
  ROOT_ATTR,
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
import { type InlineEditor, openInlineEditor } from './inline-text.ts';
import { createOverlay, type HandleName, isOwnUi } from './overlay.ts';
import { buildTree } from './tree.ts';

interface Selection {
  storyId: string;
  selector: string;
}

interface Gesture {
  cancel: () => void;
}

/** canvas 上で編集できるのは、通常の story 表示（`#storybook-root`）だけ。docs や比較ペインでは使わない */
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
  let inline: InlineEditor | undefined;
  let lastEmitted = 'null';
  let lastTree = '';
  let treeTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverElement: Element | undefined;

  const mountFor = (storyId: string) => [...mounts.values()].find((m) => m.storyId === storyId);

  const selected = () => {
    const mount = selection && mountFor(selection.storyId);
    const element = mount && findElement(mount.root, selection!.selector);
    return mount && element ? { mount, element } : undefined;
  };

  const placeSelection = () => {
    const target = selected();
    // つまみは編集モード中だけ出す
    overlay.select(target?.element, Boolean(target) && editMode);
    placeHover();
  };

  /** 選択中の要素には、ホバーの枠を重ねない */
  const placeHover = () => {
    const element =
      hoverElement?.isConnected && hoverElement !== selected()?.element ? hoverElement : undefined;
    overlay.hover(element, element ? labelFor(element).split(' "')[0] : '');
  };

  const refresh = () => {
    placeSelection();
    // 操作中は情報を送らない（確定したあとにまとめて送る）
    if (gesture) return;
    const target = selected();
    // HMR 中の一瞬など、要素が見つからないだけなら選択は維持する
    if (selection && !target) return;
    const info = target ? describe(target.element, target.mount) : null;
    const serialized = JSON.stringify(info);
    if (serialized === lastEmitted) return;
    lastEmitted = serialized;
    channel.emit(EVENTS.ELEMENT_SELECTED, info);
  };

  /** レイヤーツリー。変わったときだけ、操作の途中でないときに送る */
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
    selection = next;
    lastEmitted = '';
    refresh();
  };

  const setEditMode = (enabled: boolean) => {
    // 状態が変わらなくても現在の状態を返す。preview だけがリロードされて、
    // manager の表示とずれたときに、次の操作で合わせ直せる
    if (enabled === editMode) {
      channel.emit(EVENTS.EDIT_MODE_CHANGED, { enabled });
      return;
    }
    editMode = enabled;
    editStory = enabled ? [...mounts.values()].find(isCanvas)?.storyId : undefined;
    document.documentElement.toggleAttribute('data-se-editing', enabled);
    inline?.close(false);
    gesture?.cancel();
    if (!enabled) hover(undefined);
    placeSelection();
    channel.emit(EVENTS.EDIT_MODE_CHANGED, { enabled });
  };

  const hover = (element: Element | undefined) => {
    hoverElement = element;
    placeHover();
  };

  /** クリックされた要素が属する story を特定する。root の外（portal）は表示中の story とみなす */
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

  /** 編集モード中は、story 自身のクリックなどを止める。編集用の UI への操作は通す */
  const swallow = (event: Event) => {
    if (!editMode || isOwnUi(event.target)) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  };

  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu']) {
    window.addEventListener(type, swallow, true);
  }
  // ダブルクリックで、文言をその場で編集する（子要素を持たない要素だけ）
  window.addEventListener(
    'dblclick',
    (event) => {
      if (!swallow(event)) return;
      const target = locate(event.target);
      if (target) startInline(target.mount, target.element);
    },
    true,
  );
  // disabled な要素は click が発火しないので pointerup で選択する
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
  // preview の外（パネルなど）にポインターが出たら、ホバーの枠を消す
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
      else if ((event.key === 'Delete' || event.key === 'Backspace') && selection) {
        act(() => command('delete'));
      }
    },
    true,
  );

  window.addEventListener('scroll', placeSelection, true);
  window.addEventListener('resize', placeSelection);

  // ---- 文言のその場編集 --------------------------------------------------------------------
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
      // 要素自身の文字を透明にして、重ねた入力欄の文字だけを見せる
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

  // ---- リサイズ ----------------------------------------------------------------------------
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
    // width / height は content-box のとき内側の大きさなので、padding と border を除く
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
    // インライン要素は width / height が効かないので、inline-block にして確実に大きさを変える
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
        // 下書きが届かなかった場合は live を外すので、選択の枠も合わせる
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
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', cancel);
  };

  for (const [name, handle] of Object.entries(overlay.handles)) {
    handle.addEventListener('pointerdown', (event) => startResize(name as HandleName, event));
  }

  // ---- manager との連携 --------------------------------------------------------------------
  channel.on(EVENTS.SET_EDIT_MODE, ({ enabled }: { enabled: boolean }) => setEditMode(enabled));
  channel.on(EVENTS.SELECT_ELEMENT, (next: Selection | null) => select(next ?? undefined));
  channel.on(EVENTS.REQUEST_TREE, () => emitTree(true));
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

  // 別の story に切り替わったときや、docs 表示になったときは編集モードを抜ける。
  // 同じ story の再描画（HMR など）では抜けない
  onMounted((mount) => {
    inline?.close(false);
    if (editMode && (!isCanvas(mount) || mount.storyId !== editStory)) setEditMode(false);
  });
}
