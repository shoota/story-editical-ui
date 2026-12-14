import { UI_ATTR } from './overlay.ts';

export interface InlineEditor {
  /** If commit is true, the entered text is committed */
  close: (commit: boolean) => void;
}

/**
 * Edits text in place with an input overlaid on the element.
 * contenteditable is not added to elements React owns (re-rendering would break it). The element's
 * own text is made transparent by `onStart`, and the input is overlaid at the same position with the same formatting
 */
export function openInlineEditor(options: {
  element: Element;
  container: Element;
  value: string;
  onStart: () => void;
  onClose: (value: string | undefined) => void;
}): InlineEditor {
  const { element, container, value } = options;
  const computed = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  const px = (name: string) => computed.getPropertyValue(name);

  const input = document.createElement('textarea');
  input.setAttribute(UI_ATTR, '');
  input.setAttribute('aria-label', 'Edit text in place');
  input.value = value;
  input.rows = 1;
  input.spellcheck = false;
  input.style.cssText = [
    'position:absolute',
    'pointer-events:auto',
    'box-sizing:border-box',
    'margin:0',
    'resize:none',
    'overflow:hidden',
    'background:transparent',
    'outline:2px solid #1c7ed6',
    'outline-offset:0',
    'border:0',
    `top:${rect.top}px`,
    `left:${rect.left}px`,
    `width:${Math.max(rect.width, 80)}px`,
    `min-height:${rect.height}px`,
    `padding:${px('padding-top')} ${px('padding-right')} ${px('padding-bottom')} ${px('padding-left')}`,
    `font:${px('font')}`,
    `letter-spacing:${px('letter-spacing')}`,
    `text-align:${px('text-align')}`,
    `text-transform:${px('text-transform')}`,
    `line-height:${px('line-height')}`,
    `color:${px('color')}`,
    `caret-color:${px('color')}`,
  ].join(';');

  const grow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.max(input.scrollHeight, rect.height)}px`;
  };

  let closed = false;
  const close = (commit: boolean) => {
    if (closed) return;
    closed = true;
    input.remove();
    options.onClose(commit ? input.value : undefined);
  };

  input.addEventListener('input', grow);
  input.addEventListener('keydown', (event) => {
    // Do not pass keys on to Storybook shortcuts or to this addon's key handling
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      close(false);
    } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      close(true);
    }
  });
  input.addEventListener('blur', () => close(true));

  options.onStart();
  container.append(input);
  grow();
  input.focus();
  input.select();
  return { close };
}
