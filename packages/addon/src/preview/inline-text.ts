import { UI_ATTR } from './overlay.ts';

export interface InlineEditor {
  /** commit が true なら入力した文言を確定する */
  close: (commit: boolean) => void;
}

/**
 * 要素の上に重ねる入力欄で、文言をその場で編集する。
 * React が持っている要素に contenteditable は付けない（再描画で壊れる）。要素自身の文字は
 * `onStart` が透明にし、入力欄が同じ位置・同じ書式で重なる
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
  input.setAttribute('aria-label', '文言をその場で編集');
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
    // Storybook のショートカットや、このアドオンのキー操作に渡さない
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
