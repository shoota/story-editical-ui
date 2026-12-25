import { MAX_ELEMENT_CLASSES } from '../shared/classes.ts';
import { isNodeId, NODE_ATTR, nodeSelector } from '../shared/design.ts';
import { toKebabCase } from '../shared/overrides.ts';
import {
  type EditTarget,
  type ElementInfo,
  MAX_TEXT_LENGTH,
  SOURCE_ATTR,
  STYLE_PROPERTIES,
} from '../shared/protocol.ts';
import { describeComponent } from './component.ts';
import { leafTextNodes, type Mount, originalClasses, originalText } from './apply.ts';

/** What the inspector shows of an element's class list */
const MAX_CLASS_NAME = 80;

export const isBoundary = (mount: Mount, node: Element | null) =>
  !node || node === mount.root || node === document.body;

/**
 * The design page node an element belongs to: the element itself or the nearest one above it that
 * a node stands for
 */
export function nodeOf(element: Element, root: Element) {
  for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
    const id = node.getAttribute(NODE_ATTR);
    if (isNodeId(id)) return id;
  }
  return undefined;
}

/**
 * Selector relative to the story's root. Portals (outside the root) use `body > ...`. On a design
 * page the selector starts at the element of the nearest node (`[data-se-node="n3"] > p:nth-of-type(1)`),
 * so it keeps pointing at the same element when another node is added or removed before it
 */
export function selectorFor(element: Element, root: Element) {
  const parts: string[] = [];
  let node: Element | null = element;
  while (node && node !== root && node !== document.body) {
    const id = node.getAttribute(NODE_ATTR);
    if (isNodeId(id)) return [nodeSelector(id), ...parts].join(' > ');
    const { localName, parentElement }: Element = node;
    const sameType = [...(parentElement?.children ?? [])].filter((c) => c.localName === localName);
    parts.unshift(`${localName}:nth-of-type(${sameType.indexOf(node) + 1})`);
    node = parentElement;
  }
  return `${node === root ? '' : 'body '}> ${parts.join(' > ')}`;
}

/** JSX locations, nearest first */
function sourcesOf(element: Element, mount: Mount) {
  const sources: string[] = [];
  for (let node: Element | null = element; !isBoundary(mount, node); node = node!.parentElement) {
    const source = node!.getAttribute(SOURCE_ATTR);
    if (source && !sources.includes(source)) sources.push(source);
  }
  return sources;
}

/** The name shown in the panel and lists (`h2.card-name "Jane Smith"`) */
export function labelFor(element: Element) {
  const classes = [...element.classList].slice(0, 2).map((name) => `.${name}`);
  const text = element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const excerpt = text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : '';
  // Clipped, because the label is saved with the override and the server limits its length
  return `${element.localName}${classes.join('')}${excerpt}`.slice(0, 200);
}

export function targetFor(element: Element, mount: Mount): EditTarget {
  return {
    selector: selectorFor(element, mount.root),
    tag: element.localName,
    label: labelFor(element),
    source: sourcesOf(element, mount)[0],
  };
}

export function describe(element: Element, mount: Mount): ElementInfo {
  const style = getComputedStyle(element);
  const nodes = leafTextNodes(element, mount);
  const original = nodes ? originalText(mount, nodes) : null;

  return {
    storyId: mount.storyId,
    selector: selectorFor(element, mount.root),
    parentSelector: isBoundary(mount, element.parentElement)
      ? undefined
      : selectorFor(element.parentElement!, mount.root),
    tag: element.localName,
    label: labelFor(element),
    sources: sourcesOf(element, mount),
    html: element.outerHTML.slice(0, 2000),
    display: style.display,
    text: original !== null && original.length <= MAX_TEXT_LENGTH ? original : null,
    computed: Object.fromEntries(
      STYLE_PROPERTIES.map((p) => [p, style.getPropertyValue(toKebabCase(p))]),
    ) as ElementInfo['computed'],
    component: describeComponent(element),
    classes: originalClasses(mount, element)
      .filter((name) => name.length <= MAX_CLASS_NAME)
      .slice(0, MAX_ELEMENT_CLASSES),
    node: nodeOf(element, mount.root),
  };
}
