import { type Args, isArgName } from './args.ts';
import { type ComponentNode, isPropName, type Json, propsOf } from './design.ts';

// The props inspector (roadmap M5b): the props of a component node, with a field for each that
// fits what the component says it takes. What a component takes is read from the `argTypes` of the
// story the node names (Storybook's own description of its args), which only the preview can load.
// `argTypes` is reduced there to the small plain shape below, and reduced again where it arrives:
// it is data from the preview, so it only ever chooses a kind of field and a few labels. A value
// that is written goes through the document's own checks like any other.

export type Primitive = string | number | boolean;
export type PropKind = 'text' | 'number' | 'boolean' | 'select' | 'json';

export interface PropSpec {
  name: string;
  kind: PropKind;
  /** The choices of a `select`: plain values, in the order the component lists them */
  options?: Primitive[];
  description?: string;
  /** Why the field cannot be edited here (the prop is shown, not changed) */
  readonly?: string;
}

export const MAX_SPECS = 100;
export const MAX_OPTIONS = 50;
export const MAX_OPTION_TEXT = 100;
export const MAX_DESCRIPTION = 200;

const KINDS: readonly PropKind[] = ['text', 'number', 'boolean', 'select', 'json'];
/** What the manager shows when the component says nothing more: a prop it has no `argTypes` for */
export const MAPPED = 'Storybook maps this arg to another value, which a design page does not do';

const isRecord = (value: unknown): value is Record<string, unknown> => {
  try {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false; // `Array.isArray` throws on a revoked proxy
  }
};

/** Reads a field of data that may be anything (a getter that throws, a proxy) without throwing */
const read = (value: unknown, key: string): unknown => {
  try {
    return isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  } catch {
    return undefined;
  }
};

const isPrimitive = (value: unknown): value is Primitive =>
  (typeof value === 'string' && value.length <= MAX_OPTION_TEXT) ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  typeof value === 'boolean';

/**
 * The prop names the inspector may write: what a node's props can carry for the value its field
 * gives, and never the children (they are layers). A name that starts with "on" can only be a switch,
 * a number or an object: a text or a list under it is refused by the document, so it would never be
 * written
 */
const isSpecName = (name: unknown, kind: PropKind, options?: Primitive[]): name is string => {
  if (!isArgName(name) || name === 'children') return false;
  const sample =
    kind === 'boolean'
      ? true
      : kind === 'number'
        ? 0
        : kind === 'json'
          ? {}
          : kind === 'select' && options?.every((option) => typeof option !== 'string')
            ? 0
            : '';
  return isPropName(name, sample);
};

const oneLine = (text: string, max: number) =>
  // eslint-disable-next-line no-control-regex
  text
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, max);

function cleanOptions(value: unknown): Primitive[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_OPTIONS) return undefined;
  const options: Primitive[] = [];
  for (const item of value) {
    if (!isPrimitive(item)) return undefined;
    if (!options.includes(item)) options.push(item);
  }
  return options;
}

/** One entry of the reduced shape, checked: anything off and the entry is not there */
function cleanSpec(input: unknown): PropSpec | undefined {
  if (!isRecord(input)) return undefined;
  const name = read(input, 'name');
  const kind = read(input, 'kind');
  if (typeof kind !== 'string' || !KINDS.includes(kind as PropKind)) return undefined;
  const options = kind === 'select' ? cleanOptions(read(input, 'options')) : undefined;
  if (kind === 'select' && !options) return undefined;
  if (!isSpecName(name, kind as PropKind, options)) return undefined;
  const spec: PropSpec = { name, kind: kind as PropKind };
  if (options) spec.options = options;
  const description = read(input, 'description');
  if (typeof description === 'string' && oneLine(description, MAX_DESCRIPTION)) {
    spec.description = oneLine(description, MAX_DESCRIPTION);
  }
  const readonly = read(input, 'readonly');
  if (typeof readonly === 'string' && oneLine(readonly, MAX_DESCRIPTION)) {
    spec.readonly = oneLine(readonly, MAX_DESCRIPTION);
  }
  return spec;
}

/** The specs of an answer from the preview: only well-formed entries, once per name, at most `MAX_SPECS` */
export function parsePropSpecs(input: unknown): PropSpec[] {
  const specs = new Map<string, PropSpec>();
  try {
    if (!Array.isArray(input)) return [];
    for (const item of input.slice(0, MAX_SPECS * 2)) {
      let spec: PropSpec | undefined;
      try {
        spec = cleanSpec(item);
      } catch {
        // an entry that cannot be read (a revoked proxy) is left out
      }
      if (spec && !specs.has(spec.name)) specs.set(spec.name, spec);
      if (specs.size >= MAX_SPECS) break;
    }
  } catch {
    // a list that cannot be read at all has no specs
  }
  return [...specs.values()];
}

const SELECT_CONTROLS = new Set(['select', 'radio', 'inline-radio']);
const LIST_CONTROLS = new Set(['multi-select', 'check', 'inline-check']);

/** The spec of one `argTypes` entry, or nothing when the prop is not one a field can edit */
function specOf(name: string, argType: unknown): PropSpec | undefined {
  if (!isArgName(name) || !isRecord(argType)) return undefined;
  const table = read(argType, 'table');
  const rawControl = read(argType, 'control');
  // Storybook turns `control: false` into `{ disable: true }`
  if (
    rawControl === false ||
    read(rawControl, 'disable') === true ||
    read(table, 'disable') === true
  ) {
    return undefined;
  }

  const control = typeof rawControl === 'string' ? rawControl : read(rawControl, 'type');
  const rawType = read(argType, 'type');
  const type = typeof rawType === 'string' ? rawType : read(rawType, 'name');
  const choices =
    cleanOptions(read(argType, 'options')) ??
    (type === 'enum' ? cleanOptions(read(rawType, 'value')) : undefined);
  const mapping = read(argType, 'mapping');
  const mapped = isRecord(mapping) && Object.keys(mapping).length > 0;

  let kind: PropKind | undefined;
  let options: Primitive[] | undefined;
  if (typeof control === 'string' && LIST_CONTROLS.has(control)) kind = 'json';
  else if (choices && (control === undefined || SELECT_CONTROLS.has(control as string))) {
    kind = 'select';
    options = choices;
  } else if (control === 'boolean' || (control === undefined && type === 'boolean')) {
    kind = 'boolean';
  } else if (
    control === 'number' ||
    control === 'range' ||
    (control === undefined && type === 'number')
  ) {
    kind = 'number';
  } else if (
    control === 'text' ||
    control === 'color' ||
    (control === undefined && type === 'string')
  ) {
    kind = 'text';
  } else if (
    control === 'object' ||
    (control === undefined && (type === 'array' || type === 'object'))
  ) {
    kind = 'json';
  }
  if (!kind) return undefined;

  const description = read(argType, 'description');
  return (
    cleanSpec({
      name,
      kind,
      options,
      description,
      readonly: mapped ? MAPPED : undefined,
    }) ?? undefined
  );
}

/**
 * What the preview sends for a story: its `argTypes` reduced to the props that a field can edit.
 * `argTypes` may be anything (it comes from the project's stories and from docgen), so nothing in
 * it is trusted to be there, and a getter that throws costs only its entry.
 *
 * A component that comes from a compiled package has no docgen, and Storybook does not make
 * `argTypes` out of `args` here, so its stories describe nothing. The args a story gives are then
 * the props the author thought worth showing: each one `argTypes` does not describe becomes a field
 * typed by its value (what Storybook's own Controls do in a project that has docgen).
 */
export function propSpecsOf(argTypes: unknown, initialArgs?: unknown): PropSpec[] {
  const specs: PropSpec[] = [];
  const described = new Set<string>();
  if (isRecord(argTypes)) {
    let names: string[] = [];
    try {
      names = Object.keys(argTypes).slice(0, MAX_SPECS * 4);
    } catch {
      // an object that cannot list its keys describes nothing
    }
    for (const name of names) {
      described.add(name);
      try {
        const spec = specOf(name, argTypes[name]);
        if (spec) specs.push(spec);
      } catch {
        // an entry that cannot be read is left out
      }
      if (specs.length >= MAX_SPECS) break;
    }
  }
  if (isRecord(initialArgs) && specs.length < MAX_SPECS) {
    let names: string[] = [];
    try {
      names = Object.keys(initialArgs).slice(0, MAX_SPECS * 4);
    } catch {
      // as above
    }
    for (const name of names) {
      if (described.has(name) || name === 'children') continue;
      try {
        const kind = kindOfArg(initialArgs[name]);
        // A name that would be refused later must not take one of the places
        if (kind && isSpecName(name, kind)) specs.push({ name, kind });
      } catch {
        // a getter that throws costs its entry
      }
      if (specs.length >= MAX_SPECS) break;
    }
  }
  return parsePropSpecs(specs);
}

/** The field for an arg of a story, by its value; nothing for what a field cannot hold (a function, an element) */
function kindOfArg(value: unknown): PropKind | undefined {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : undefined;
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) return 'json';
  if (isRecord(value)) {
    const prototype = Object.getPrototypeOf(value);
    // A plain object, and not a React element (`$$typeof`), a class instance or a proxy of one
    if (
      (prototype === Object.prototype || prototype === null) &&
      read(value, '$$typeof') === undefined
    ) {
      return 'json';
    }
  }
  return undefined;
}

// ---- Rows --------------------------------------------------------------------------------------

export interface PropRow {
  name: string;
  kind: PropKind;
  /** What the component is given now: the node's own value, or what the arg it follows holds */
  value: Json | undefined;
  /** Whether the node sets it (otherwise the component's own default applies) */
  set: boolean;
  options?: Primitive[];
  description?: string;
  /** The arg the prop follows: an edit goes to the arg, and the prop keeps the value */
  arg?: string;
  readonly?: string;
}

/** The kind of field for a value the component has no description for */
export function kindOfValue(value: Json | undefined): PropKind {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'text';
  return 'json';
}

/**
 * The props of a component node to show: the ones its story describes, then the ones the node has
 * that the story does not describe (typed by their value), `children` left out (the node's children
 * are layers)
 */
export function propRows(node: ComponentNode, specs: PropSpec[], args?: Args): PropRow[] {
  const values = propsOf(node, args);
  const own = (name: string) => node.props !== undefined && Object.hasOwn(node.props, name);
  const bound = (name: string) =>
    node.bind !== undefined && Object.hasOwn(node.bind, name) ? node.bind[name] : undefined;
  const rows = new Map<string, PropRow>();

  for (const spec of specs) {
    const arg = bound(spec.name);
    const row: PropRow = {
      name: spec.name,
      kind: spec.kind,
      value: Object.hasOwn(values, spec.name) ? values[spec.name] : undefined,
      set: own(spec.name) || arg !== undefined,
    };
    if (spec.options) row.options = spec.options;
    if (spec.description) row.description = spec.description;
    if (spec.readonly) row.readonly = spec.readonly;
    if (arg !== undefined) row.arg = arg;
    rows.set(spec.name, row);
  }
  for (const name of Object.keys(values)) {
    if (rows.has(name) || name === 'children') continue;
    const arg = bound(name);
    rows.set(name, {
      name,
      kind: kindOfValue(values[name]),
      value: values[name],
      set: true,
      ...(arg !== undefined ? { arg } : {}),
    });
  }
  return [...rows.values()];
}
