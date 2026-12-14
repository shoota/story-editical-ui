// The component clipboard, shared by the manager, the preview and the server.
// A clip is the plain data needed to write `<Name {...props} />` into another story file.

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface ComponentClip {
  /** Name the component has at runtime. It must also be the name the source file exports */
  name: string;
  /** Source file relative to the project root (`src/components/Button.tsx`) */
  file: string;
  /** Props that are plain data. Anything else is left out and named in `omitted` */
  props: Record<string, JsonValue>;
  /** Names of the props that could not be copied (functions, React elements, ...) */
  omitted: string[];
}

/** Longest JSON text a clip's props may have */
export const MAX_CLIP_JSON = 10_000;
const MAX_DEPTH = 8;
const COMPONENT_NAME = /^[A-Z][\p{ID_Continue}$]*$/u;
const PROP_NAME = /^[A-Za-z_$][\w$-]*$/;
const FILE_PATH = /^[\w@$+.\-/]+\.[cm]?[jt]sx?$/;

const UNSUPPORTED = Symbol('unsupported');

/** Plain data as JSON would keep it. `undefined` means "not there"; UNSUPPORTED means "cannot copy" */
function convert(value: unknown, depth: number): JsonValue | typeof UNSUPPORTED | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : UNSUPPORTED;
  if (typeof value !== 'object' || depth >= MAX_DEPTH) return UNSUPPORTED;

  if (Array.isArray(value)) {
    const items: JsonValue[] = [];
    for (const item of value) {
      const converted = convert(item, depth + 1);
      if (converted === undefined || converted === UNSUPPORTED) return UNSUPPORTED;
      items.push(converted);
    }
    return items;
  }

  // React elements, DOM nodes, class instances, Maps, ... are not plain data
  const proto = Object.getPrototypeOf(value);
  if ((proto !== Object.prototype && proto !== null) || '$$typeof' in value) return UNSUPPORTED;
  const result: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) {
    const converted = convert(item, depth + 1);
    if (converted === UNSUPPORTED) return UNSUPPORTED;
    if (converted !== undefined) result[key] = converted;
  }
  return result;
}

/** Split a props object into the part that can be written as source and the names that cannot */
export function splitProps(props: unknown) {
  const result: Record<string, JsonValue> = {};
  const omitted: string[] = [];
  for (const [key, value] of Object.entries((props ?? {}) as Record<string, unknown>)) {
    if (key === 'key' || key === 'ref') continue;
    const converted = convert(value, 0);
    if (
      converted === UNSUPPORTED ||
      !PROP_NAME.test(key) ||
      JSON.stringify(converted ?? null).length > MAX_CLIP_JSON
    ) {
      omitted.push(key);
    } else if (converted !== undefined) {
      result[key] = converted;
    }
  }
  return { props: result, omitted };
}

/** Check what arrived from a client. Returns the clip as it will be used, or the reason it is not valid */
export function parseClip(input: unknown): ComponentClip | string {
  const { name, file, props, omitted } = (input ?? {}) as Partial<ComponentClip>;
  if (typeof name !== 'string' || !COMPONENT_NAME.test(name)) return 'Invalid component name';
  if (typeof file !== 'string' || !FILE_PATH.test(file) || file.split('/').includes('..')) {
    return 'Invalid component file';
  }
  if (!props || typeof props !== 'object' || Array.isArray(props)) return 'Invalid props';
  const split = splitProps(props);
  if (split.omitted.length > 0)
    return `Props cannot be written as source: ${split.omitted.join(', ')}`;
  if (JSON.stringify(split.props).length > MAX_CLIP_JSON) return 'The props are too large';
  const names = Array.isArray(omitted)
    ? omitted.filter((item): item is string => typeof item === 'string').slice(0, 50)
    : [];
  return { name, file, props: split.props, omitted: names };
}

const SAFE_ATTRIBUTE = /^[^"&{}<>\\\n\r]*$/;
const SAFE_TEXT = /^[^&{}<>\\\n\r]*$/;

/** The JSX that renders a clip. `tag` is the local name the component is imported under */
export function componentToJsx(clip: ComponentClip, tag = clip.name) {
  const attributes: string[] = [];
  let children: string | undefined;

  for (const [key, value] of Object.entries(clip.props)) {
    if (key === 'children') {
      if (value === null || value === '') continue;
      children =
        typeof value === 'string' && SAFE_TEXT.test(value) ? value : `{${JSON.stringify(value)}}`;
    } else if (value === true) {
      attributes.push(key);
    } else if (typeof value === 'string' && SAFE_ATTRIBUTE.test(value)) {
      attributes.push(`${key}="${value}"`);
    } else {
      attributes.push(`${key}={${JSON.stringify(value)}}`);
    }
  }

  const open = [tag, ...attributes].join(' ');
  return children === undefined ? `<${open} />` : `<${open}>${children}</${tag}>`;
}
