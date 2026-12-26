import { type Args, type ArgValue, MAX_ARGS } from './args.ts';
import {
  type DesignDoc,
  type DesignNode,
  findNode,
  isBoundValue,
  type Json,
  nodeSelector,
  propsOf,
  selectorNode,
  textOf,
} from './design.ts';
import { setProp } from './design-ops.ts';

// Where an edit of text on the canvas goes (roadmap M5). The editor used to keep every text edit as
// an override of the element. A text that is the value of something has a better home: the
// document's text, the prop the text is, or the arg that holds it, so the Controls panel and the
// story file follow. Only an unambiguous match is routed; anything else stays an override.

export type TextRoute =
  /** The text of a text node of the document */
  | { to: 'text'; id: string }
  /** A string prop of a component node of the document */
  | { to: 'prop'; id: string; prop: string }
  /** An arg that a text (`id`) or a prop of a component (`id` and `prop`) follows */
  | { to: 'arg'; name: string; id: string; prop?: string };

/**
 * The home of the text `from`, shown by the element at `selector` of a design page. `args` are the
 * values of the story's args as they are now: what a node that follows an arg shows
 */
/** Whether a text with this wording is anywhere in the node's own children (at any depth) */
const hasText = (node: DesignNode, text: string, args: Args | undefined): boolean =>
  node.kind === 'text'
    ? textOf(node, args) === text
    : (node.children ?? []).some((child) => hasText(child, text, args));

export function routeText(
  doc: DesignDoc,
  selector: string,
  from: string,
  args: Args | undefined,
): TextRoute | undefined {
  const id = selectorNode(selector);
  const node = id ? findNode(doc, id) : undefined;
  if (!id || !node || node.kind === 'text') return undefined;

  // A component that has a prop with the same text as well as a text of its own children: the
  // text on screen could be either, so it is not routed
  const props =
    node.kind === 'component'
      ? Object.entries(propsOf(node, args)).filter(([, value]) => value === from)
      : [];

  // The element of the node is made of one text: that text is what is on screen
  if (selector === nodeSelector(id) && node.children?.length === 1) {
    const [only] = node.children;
    if (only?.kind === 'text' && textOf(only, args) === from) {
      if (props.length > 0) return undefined;
      return only.arg ? { to: 'arg', name: only.arg, id: only.id } : { to: 'text', id: only.id };
    }
  }

  // Otherwise the text is a prop of the component that draws it, when exactly one prop is it
  if (node.kind === 'component') {
    if (props.length !== 1) return undefined;
    // An element inside the component's output could show a child of the node as well as the prop
    if (hasText(node, from, args)) return undefined;
    const [prop] = props[0]!;
    // An own entry only: a prop called `toString` is not linked because every object has one
    const name = node.bind && Object.hasOwn(node.bind, prop) ? node.bind[prop] : undefined;
    return name ? { to: 'arg', name, id, prop } : { to: 'prop', id, prop };
  }
  return undefined;
}

/**
 * Whether an arg can be edited as free text: it is not one of a set of choices (`options`,
 * `mapping`) or a control other than a text field. `argType` comes from Storybook's story data and
 * is read as data
 */
export function takesText(argType: unknown): boolean {
  if (!argType || typeof argType !== 'object') return true;
  const { options, mapping, control } = argType as Record<string, unknown>;
  if (options !== undefined || mapping !== undefined) return false;
  if (control === undefined) return true;
  if (control === 'text') return true;
  return (
    typeof control === 'object' &&
    control !== null &&
    (control as { type?: unknown }).type === 'text'
  );
}

/**
 * The arg that holds the text `from` on a story that is not a design page, when exactly one string
 * arg does and it takes free text. A text that two args hold, or none, is not routed
 */
export function routeArg(
  args: Args | undefined,
  from: string,
  argTypes?: Record<string, unknown>,
): string | undefined {
  const names = Object.entries(args ?? {})
    .filter(([name, value]) => value === from && takesText(argTypes?.[name]))
    .map(([name]) => name);
  return names.length === 1 ? names[0] : undefined;
}

/**
 * Writes `value` into a prop of a component node (`undefined` takes the prop off). A prop that
 * follows an arg writes the arg too, and keeps the value as its own fallback, so the page reads
 * right where the arg is missing; such a prop is not taken off (it is unlinked first). `current` is
 * the draft's args, and the result carries them with the arg set when there is one. With `argsOn`
 * false a prop that follows an arg cannot be edited
 */
export function writeProp(
  doc: DesignDoc,
  id: string,
  prop: string,
  value: Json | undefined,
  current: Args | undefined,
  argsOn = true,
): { doc: DesignDoc; args?: Args } | { error: string } {
  const node = findNode(doc, id);
  if (node?.kind !== 'component') return { error: 'That is not a component' };
  // An own entry only: a prop called `toString` is not linked because every object has one
  const arg = node.bind && Object.hasOwn(node.bind, prop) ? node.bind[prop] : undefined;
  if (arg === undefined) {
    const changed = setProp(doc, id, prop, value);
    return 'error' in changed ? changed : { doc: changed.doc };
  }
  // With args off nothing sets an arg, and the arg's value would still win on the page
  if (!argsOn) return { error: 'Args are turned off: unlink the prop to edit it' };
  if (value === undefined) return { error: 'The prop follows an arg: unlink it first' };
  if (!isBoundValue(prop, value)) {
    return { error: 'Only a text, a number or a yes/no value can follow an arg' };
  }
  const args = { ...current, [arg]: value as ArgValue };
  if (Object.keys(args).length > MAX_ARGS) {
    return { error: `A story can have at most ${MAX_ARGS} args set here` };
  }
  const changed = setProp(doc, id, prop, value);
  return 'error' in changed ? changed : { doc: changed.doc, args };
}
