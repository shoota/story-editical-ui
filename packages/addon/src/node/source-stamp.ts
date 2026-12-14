import MagicString from 'magic-string';
import { parseSync } from 'oxc-parser';
import { relative, sep } from 'node:path';
import type { Plugin } from 'vite';
import { SOURCE_ATTR } from '../shared/protocol.ts';

/**
 * Adds `data-se-loc="file:line:column"` to JSX DOM elements (lowercase tags).
 * It is used to find where the JSX was written from a DOM element selected in the preview.
 */
export function stampSource(code: string, filename: string, displayPath: string) {
  const { program, errors } = parseSync(filename, code);
  if (errors.length > 0) return null;

  const lineStarts = [0];
  for (let i = 0; i < code.length; i++) if (code[i] === '\n') lineStarts.push(i + 1);
  const locate = (offset: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (lineStarts[mid]! <= offset) low = mid;
      else high = mid - 1;
    }
    return `${low + 1}:${offset - lineStarts[low]! + 1}`;
  };

  const output = new MagicString(code);
  let count = 0;

  walk(program, (node) => {
    if (node.type !== 'JSXOpeningElement') return;
    if (node.name.type !== 'JSXIdentifier' || !/^[a-z]/.test(node.name.name)) return;
    const stamped = node.attributes.some(
      (attr: any) => attr.type === 'JSXAttribute' && attr.name.name === SOURCE_ATTR,
    );
    if (stamped) return;
    const value = `${displayPath}:${locate(node.start)}`.replaceAll('"', '&quot;');
    output.appendLeft(node.name.end, ` ${SOURCE_ATTR}="${value}"`);
    count++;
  });

  if (count === 0) return null;
  return {
    code: output.toString(),
    map: output.generateMap({ source: filename, includeContent: true, hires: true }),
  };
}

function walk(node: unknown, visit: (node: any) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (typeof (node as { type?: unknown }).type === 'string') visit(node);
  for (const child of Object.values(node)) {
    if (child && typeof child === 'object') walk(child, visit);
  }
}

export function sourceStampPlugin(projectDir: string): Plugin {
  return {
    name: 'story-editor:source-stamp',
    enforce: 'pre',
    apply: 'serve',
    transform(code, id) {
      const [file] = id.split('?');
      if (!file || !/\.[jt]sx$/.test(file) || file.includes('/node_modules/')) return null;
      if (file.startsWith('\0')) return null;
      return stampSource(code, file, relative(projectDir, file).split(sep).join('/'));
    },
  };
}
