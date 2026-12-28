// What a custom element's props may be called. React sets a prop on a custom element as a property
// when the element has one of that name (`name in element`), and the element is an HTMLElement, so
// a prop named like one of its own members (`hasAttribute`, `closest`, `remove`, `attributes`,
// `outerText`) replaces a method of that element or writes to something that is not for writing,
// and the code of the editor that calls the method (the stamp of the node, the selection) throws:
// measured with `hasAttribute`, which took the whole page down ("Error rendering story"). A name
// the browser's elements use themselves is therefore refused here, with the names that are meant
// to be set on any element let through. An event handler is refused under any case (`Onclick`).

/** Members of every element that are meant to be set: reflected attributes and a few switches */
const SETTABLE = new Set([
  'id',
  'className',
  'title',
  'lang',
  'dir',
  'hidden',
  'inert',
  'slot',
  'part',
  'role',
  'tabIndex',
  'draggable',
  'contentEditable',
  'spellcheck',
  'translate',
  'autocapitalize',
  'accessKey',
  'inputMode',
  'enterKeyHint',
  'popover',
]);

/**
 * The first of `names` that is a member of `proto` (an element's prototype chain) and is not meant
 * to be set, or undefined. `aria-label` is not a member (`ariaLabel` is, and React says to write
 * the other), so it is let through. `proto` is a parameter so that the rule can be tested without a
 * browser; the page passes none
 */
export function refusedHostProp(
  names: Iterable<string>,
  proto: object = HTMLElement.prototype,
): string | undefined {
  for (const name of names) {
    if (SETTABLE.has(name)) continue;
    // An event handler is a member under its lower-case name, and a browser lower-cases the name of
    // an attribute: `Onclick` is written as the attribute `onclick`, which is an inline handler
    if (name in proto || (/^on/i.test(name) && name.toLowerCase() in proto)) return name;
  }
  return undefined;
}

/**
 * Whether this React version writes the props of a custom element the way the page needs:
 * React 19 sets a property when the element has one, React 18 and before write every prop as an
 * attribute (a list becomes `1,2,3`, an object `[object Object]`, `className` is not `class`).
 * A version that does not read as a number (an experimental build is `0.0.0-experimental-…`) is
 * taken as new enough
 */
export const reactWritesProperties = (version: string) => {
  const major = Number.parseInt(version, 10);
  return !(major >= 1 && major <= 18);
};
