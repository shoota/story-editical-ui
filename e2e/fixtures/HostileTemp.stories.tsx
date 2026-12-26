// Design pages that a story file could hold if someone wrote it by hand (or a pull request
// changed it). Every one of them must be refused by the preview, which shows why instead of
// rendering anything. Used by e2e/flows/12-design-pages.js, which copies this file into
// examples/react-vite/src/screens/ and deletes it again.
export default { title: 'Screens/HostileTemp' };

const page = (...nodes: object[]) => ({
  parameters: { storyEditor: { design: { version: 1, nodes } } },
});

declare const window: { __pwned?: number };
const pwn = 'window.__pwned = 1';

export const ScriptTag = page({ id: 'n1', kind: 'element', tag: 'script', children: [] });
export const ImageHandler = page({
  id: 'n1',
  kind: 'element',
  tag: 'img',
  attrs: { src: 'x', onerror: pwn },
});
export const JavascriptLink = page({
  id: 'n1',
  kind: 'element',
  tag: 'a',
  attrs: { href: 'javascript:window.__pwned = 1' },
  children: [{ id: 'n2', kind: 'text', text: 'click me' }],
});
export const HandlerProp = page({
  id: 'n1',
  kind: 'component',
  story: 'example-button--primary',
  props: { onClick: pwn, children: 'x' },
});
export const HtmlProp = page({
  id: 'n1',
  kind: 'component',
  story: 'example-button--primary',
  props: { dangerouslySetInnerHTML: { __html: '<img src=x onerror="window.__pwned = 1">' } },
});
export const StyleField = page({
  id: 'n1',
  kind: 'element',
  tag: 'div',
  style: { background: 'url(javascript:window.__pwned=1)' },
});
export const PrototypeKey = page({
  id: 'n1',
  kind: 'component',
  story: 'example-button--primary',
  props: JSON.parse('{"__proto__": {"polluted": true}}'),
});
export const SameIdTwice = page(
  { id: 'n1', kind: 'text', text: 'a' },
  { id: 'n1', kind: 'text', text: 'b' },
);
export const NotADocument = { parameters: { storyEditor: { design: 'nodes' } } };
export const ArgNamePrototype = page({
  id: 'n1',
  kind: 'text',
  text: 'x',
  arg: '__proto__',
});
export const BindHandler = page({
  id: 'n1',
  kind: 'component',
  story: 'example-button--primary',
  bind: { onClick: 'handler' },
});
export const BindHtml = page({
  id: 'n1',
  kind: 'component',
  story: 'example-button--primary',
  bind: { dangerouslySetInnerHTML: 'html' },
});
export const BindPrototype = page({
  id: 'n1',
  kind: 'component',
  story: 'example-button--primary',
  bind: JSON.parse('{"__proto__": "x"}'),
});
