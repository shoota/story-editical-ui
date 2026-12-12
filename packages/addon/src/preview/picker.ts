import type { Channel } from 'storybook/internal/channels';
import { toKebabCase } from '../shared/overrides.ts';
import {
  type ElementInfo,
  EVENTS,
  type OverridesStatus,
  ROOT_ATTR,
  SOURCE_ATTR,
  SPACING_PROPERTIES,
} from '../shared/protocol.ts';
import { findElement, type Mount, mounts, onApplied } from './apply.ts';

interface Selection {
  storyId: string;
  selector: string;
}

export function setupPicker(channel: Channel) {
  let picking = false;
  let selection: Selection | undefined;
  let lastEmitted = 'null';
  const hoverBox = createBox('2px dashed #f76707', 'rgba(247, 103, 7, 0.08)');
  const selectBox = createBox('2px solid #1c7ed6', 'transparent');

  const mountFor = (storyId: string) => [...mounts.values()].find((m) => m.storyId === storyId);

  const selected = () => {
    const mount = selection && mountFor(selection.storyId);
    const element = mount && findElement(mount.root, selection!.selector);
    return mount && element ? { mount, element } : undefined;
  };

  const refresh = () => {
    const target = selected();
    place(selectBox, target?.element);
    // HMR 中の一瞬など、要素が見つからないだけなら選択は維持する
    if (selection && !target) return;
    const info = target ? describe(target.element, target.mount) : null;
    const serialized = JSON.stringify(info);
    if (serialized === lastEmitted) return;
    lastEmitted = serialized;
    channel.emit(EVENTS.ELEMENT_SELECTED, info);
  };

  const select = (next: Selection | undefined) => {
    selection = next;
    lastEmitted = '';
    refresh();
  };

  const setPicking = (enabled: boolean) => {
    picking = enabled;
    document.documentElement.style.cursor = enabled ? 'crosshair' : '';
    place(hoverBox, undefined);
    channel.emit(EVENTS.PICKING_CHANGED, { enabled });
  };

  /** クリックされた要素が属する story を特定する。root の外（portal）は表示中の story とみなす */
  const locate = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return undefined;
    const root = target.closest<HTMLElement>(`[${ROOT_ATTR}]`);
    if (root === target) return undefined;
    if (root) {
      const mount = mounts.get(root);
      return mount && { mount, element: target };
    }
    const mount = mounts.values().next().value;
    if (!mount || target === document.body || !document.body.contains(target)) return undefined;
    return { mount, element: target };
  };

  const swallow = (event: Event) => {
    if (!picking) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  };

  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick']) {
    window.addEventListener(type, swallow, true);
  }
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
      // 直後の click まで抑止してから選択モードを抜ける
      setTimeout(() => setPicking(false));
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (event) => {
      if (picking) place(hoverBox, locate(event.target)?.element);
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && swallow(event)) setPicking(false);
    },
    true,
  );
  window.addEventListener('scroll', () => place(selectBox, selected()?.element), true);
  window.addEventListener('resize', () => place(selectBox, selected()?.element));

  channel.on(EVENTS.SET_PICKING, ({ enabled }: { enabled: boolean }) => setPicking(enabled));
  channel.on(EVENTS.SELECT_ELEMENT, (next: Selection | null) => select(next ?? undefined));

  onApplied((mount, unmatched) => {
    if (unmatched) {
      channel.emit(EVENTS.OVERRIDES_STATUS, {
        storyId: mount.storyId,
        unmatched,
      } satisfies OverridesStatus);
    }
    if (!selection) return;
    if (!mountFor(selection.storyId)) select(undefined);
    else requestAnimationFrame(refresh);
  });
}

export function selectorFor(element: Element, root: Element) {
  const parts: string[] = [];
  let node: Element | null = element;
  while (node && node !== root && node !== document.body) {
    const { localName, parentElement }: Element = node;
    const sameType = [...(parentElement?.children ?? [])].filter((c) => c.localName === localName);
    parts.unshift(`${localName}:nth-of-type(${sameType.indexOf(node) + 1})`);
    node = parentElement;
  }
  return `${node === root ? '' : 'body '}> ${parts.join(' > ')}`;
}

function describe(element: Element, mount: Mount): ElementInfo {
  const isBoundary = (node: Element | null) =>
    !node || node === mount.root || node === document.body;

  const sources: string[] = [];
  for (let node: Element | null = element; !isBoundary(node); node = node!.parentElement) {
    const source = node!.getAttribute(SOURCE_ATTR);
    if (source && !sources.includes(source)) sources.push(source);
  }

  const classes = [...element.classList].slice(0, 2).map((name) => `.${name}`);
  const text = element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const excerpt = text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : '';
  const style = getComputedStyle(element);

  return {
    storyId: mount.storyId,
    selector: selectorFor(element, mount.root),
    parentSelector: isBoundary(element.parentElement)
      ? undefined
      : selectorFor(element.parentElement!, mount.root),
    tag: element.localName,
    label: `${element.localName}${classes.join('')}${excerpt}`,
    sources,
    html: element.outerHTML.slice(0, 2000),
    display: style.display,
    computed: Object.fromEntries(
      SPACING_PROPERTIES.map((p) => [p, style.getPropertyValue(toKebabCase(p))]),
    ) as ElementInfo['computed'],
  };
}

// body の外に置くことで、MutationObserver や `body > ...` のセレクタに影響しないようにする
function createBox(border: string, background: string) {
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;display:none;pointer-events:none;box-sizing:border-box;z-index:2147483647;border:${border};background:${background};`;
  document.documentElement.append(box);
  return box;
}

function place(box: HTMLElement, element: Element | undefined) {
  const rect = element?.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    box.style.display = 'none';
    return;
  }
  Object.assign(box.style, {
    display: 'block',
    top: `${rect.top}px`,
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
}
