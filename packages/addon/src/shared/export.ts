import type { Args } from './args.ts';
import { normalizeClasses } from './classes.ts';
import {
  type ComponentNode,
  customElementTag,
  type DesignDoc,
  type DesignNode,
  type ElementNode,
  isVoidTag,
  type Json,
  nodeSelector,
  propsOf,
  sanitizeDesign,
  textOf,
} from './design.ts';
import { isStyleName, normalizeOverrides, styleEntries } from './overrides.ts';
import type { ElementOverride } from './protocol.ts';

// Export of a design page as source (roadmap M6a): a TSX component that renders what the page shows
// now. The function only prints; nothing is written to disk. Everything it prints is data that came
// from a document or a story file, so every string goes out through `JSON.stringify` unless it
// matches a strict pattern, and what cannot be printed is named in `notes` and not guessed.

/** How a story file imports the component its stories render */
export interface ComponentImport {
  /** The module the story file imports from, as written there (`../components/Button`, `@radix-ui/themes`) */
  source: string;
  /** `default`, `*` for a namespace import, or the exported name */
  imported: string;
  /** The name the story file gives it */
  local: string;
  /** What goes in JSX: `local`, or `local.Member` for a compound component (`Tabs.Root`) */
  tag: string;
}

/**
 * The story's component is a custom element: it is written as its tag, which needs no import (the
 * module that defines it is loaded wherever the code runs)
 */
export interface ElementImport {
  element: string;
}

export type ImportAnswer = ComponentImport | ElementImport | { error: string };

export interface ExportInput {
  doc: unknown;
  /** The values the story's args hold now: what the nodes that follow an arg show */
  args?: Args;
  /** The edits of the page. Those on an element node's own element are exported */
  overrides?: ElementOverride[];
  /** By story id: how the component of that story is imported */
  imports: Record<string, ImportAnswer | undefined>;
  /** The name of the exported function */
  name?: string;
}

export interface ExportResult {
  code: string;
  /** What is not in the code, and why. Shown with it */
  notes: string[];
}

/** A pattern for what is printed as a name; the rest of a document is printed as JSON text */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const TAG_REFERENCE = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const JSX_ATTRIBUTE = /^[A-Za-z_$][\w$]*(?:-[\w$]+)*$/;
const FUNCTION_NAME = /^[A-Z][A-Za-z0-9]*$/;
/**
 * Words with single spaces between them, and nothing JSX or HTML reads: the same text on the page.
 * No control, format (zero-width, bidi) or separator characters either: a compiler may treat some of
 * them as white space (so the text would lose them), and a reader cannot see the others
 */
const PLAIN_TEXT = /^[^\s<>{}&\p{C}\p{Z}]+(?: [^\s<>{}&\p{C}\p{Z}]+)*$/u;
/** An attribute value that can sit in double quotes */
const PLAIN_ATTRIBUTE = /^[^"&{}<>\\\p{C}\p{Zl}\p{Zp}]*$/u;
const MAX_SOURCE = 300;
const MAX_NOTES = 50;

const escapeCode = (code: number) => `\\u${code.toString(16).padStart(4, '0')}`;

/**
 * JSON as a JavaScript expression. Characters that cannot be seen or that a reader could take for
 * something else (controls, zero-width and bidi marks, line and paragraph separators) are written
 * as escapes, so the code shows what it holds
 */
const literal = (value: unknown) =>
  JSON.stringify(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (char) => {
    const code = char.codePointAt(0)!;
    if (code <= 0xffff) return escapeCode(code);
    const offset = code - 0x10000;
    return escapeCode(0xd800 + (offset >> 10)) + escapeCode(0xdc00 + (offset & 0x3ff));
  });

/** A value as one short line (anything that is not text is turned into text first) */
const oneLine = (text: unknown, max = 80) =>
  String(text)
    // Controls, zero-width and bidi marks and separators: a note and a comment are read by a person
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim()
    .slice(0, max);

/** A comment that cannot end early */
const comment = (text: string) => `{/* ${oneLine(text, 160).replace(/\*\//g, '* /')} */}`;

/** The reason an answer gives for not being an import, if it gives one */
const failure = (value: unknown) => {
  const error =
    value && typeof value === 'object' ? (value as { error?: unknown }).error : undefined;
  return typeof error === 'string' ? error : undefined;
};

/** Whether an import answer is something that can be printed. It comes from a story file via the server */
export function isPrintableImport(value: unknown): value is ComponentImport {
  if (!value || typeof value !== 'object') return false;
  const { source, imported, local, tag } = value as Record<string, unknown>;
  return (
    typeof source === 'string' &&
    source.length > 0 &&
    source.length <= MAX_SOURCE &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f\u2028\u2029]/.test(source) &&
    typeof imported === 'string' &&
    (imported === 'default' || imported === '*' || IDENTIFIER.test(imported)) &&
    typeof local === 'string' &&
    IDENTIFIER.test(local) &&
    typeof tag === 'string' &&
    TAG_REFERENCE.test(tag) &&
    (tag === local || tag.startsWith(`${local}.`)) &&
    // JSX reads a lower-case name as an element unless it is a member expression
    (tag.includes('.') || /^[A-Z]/.test(tag))
  );
}

/** Whether an answer names a custom element that can be written as a tag. It comes from a story file via the server */
export function isPrintableElement(value: unknown): value is ElementImport {
  if (!value || typeof value !== 'object') return false;
  return customElementTag((value as { element?: unknown }).element) !== undefined;
}

/** `name="value"` when the value is plain, otherwise `name={"value"}` */
function attribute(name: string, value: string) {
  return PLAIN_ATTRIBUTE.test(value) ? `${name}="${value}"` : `${name}={${literal(value)}}`;
}

function styleObject(entries: [string, string][]) {
  return `{ ${entries.map(([name, value]) => `${name}: ${literal(value)}`).join(', ')} }`;
}

type Printed = string[];

class Printer {
  readonly notes: string[] = [];
  readonly lines: Printed = [];
  readonly imports = new Map<string, ComponentImport>();
  /** The custom elements the code writes as tags, in the order it first uses them */
  readonly elements = new Set<string>();
  /** Which edits were put in the code */
  readonly used = new Set<string>();
  private readonly byLocal = new Map<string, string>();

  private readonly args: Args | undefined;
  private readonly edits: Map<string, ElementOverride>;
  private readonly imported: Record<string, ImportAnswer | undefined>;

  constructor(
    args: Args | undefined,
    edits: Map<string, ElementOverride>,
    imported: Record<string, ImportAnswer | undefined>,
  ) {
    this.args = args;
    this.edits = edits;
    this.imported = imported;
  }

  note(text: string) {
    if (this.notes.length < MAX_NOTES) this.notes.push(oneLine(text, 200));
  }

  private emit(depth: number, text: string) {
    this.lines.push(`${'  '.repeat(depth)}${text}`);
  }

  nodes(nodes: DesignNode[] | undefined, depth: number) {
    const list = nodes ?? [];
    list.forEach((node, index) => {
      const alone = list[index - 1]?.kind !== 'text' && list[index + 1]?.kind !== 'text';
      if (node.kind === 'text') this.text(textOf(node, this.args), depth, alone);
      else if (node.kind === 'element') this.element(node, depth);
      else this.component(node, depth);
    });
  }

  private text(text: string, depth: number, alone: boolean) {
    if (text === '') return;
    // JSX trims a line and joins lines with a space, so only a text that is words with single
    // spaces and has no neighbouring text is written as it is
    this.emit(depth, alone && PLAIN_TEXT.test(text) ? text : `{${literal(text)}}`);
  }

  private element(node: ElementNode, depth: number) {
    const edit = this.edits.get(nodeSelector(node.id));
    if (edit) this.used.add(edit.selector);
    const attributes: string[] = [];
    for (const [name, value] of Object.entries(node.attrs ?? {})) {
      if (JSX_ATTRIBUTE.test(name)) attributes.push(attribute(name, value));
      else this.note(`${node.tag}: attribute "${oneLine(name, 40)}" is not valid in JSX`);
    }

    let children = node.children;
    const entries: [string, string][] = [];
    if (edit) {
      const [normalized] = normalizeOverrides([edit]);
      const classes = normalizeClasses(normalized?.classes)?.add;
      if (classes?.length) attributes.push(attribute('className', classes.join(' ')));
      for (const [name, value] of styleEntries(normalized?.style)) {
        if (isStyleName(name)) entries.push([name, value]);
      }
      if (normalized?.hidden) {
        // The edit that hides an element wins over a display it also sets
        const at = entries.findIndex(([name]) => name === 'display');
        if (at >= 0) entries.splice(at, 1);
        entries.push(['display', 'none']);
      }
      if (normalized?.text) {
        // The page applies a text edit only to an element that holds nothing but text, and only
        // while that text is the one the edit was made from: the same rules decide here
        const own = children ?? [];
        const current = own.every((child) => child.kind === 'text')
          ? own.map((child) => (child.kind === 'text' ? textOf(child, this.args) : '')).join('')
          : undefined;
        if (current === undefined) {
          this.note(`${node.tag}: its text edit was not exported, because it has child elements`);
        } else if (current.trim() === '') {
          this.note(`${node.tag}: its text edit was not exported, because it has no text`);
        } else if (normalized.textFrom !== undefined && normalized.textFrom !== current) {
          this.note(
            `${node.tag}: its text edit was not exported, because the text has changed since`,
          );
        } else {
          children = [{ id: node.id, kind: 'text', text: normalized.text }];
        }
      }
      if (classes === undefined && normalizeClasses(edit.classes)?.remove?.length) {
        this.note(`${node.tag}: removing a class has no effect on an element with no class`);
      }
    }
    if (entries.length > 0) attributes.push(`style={${styleObject(entries)}}`);

    const open = [node.tag, ...attributes].join(' ');
    if (isVoidTag(node.tag) || !children || children.length === 0) {
      this.emit(depth, `<${open} />`);
      return;
    }
    this.emit(depth, `<${open}>`);
    this.nodes(children, depth + 1);
    this.emit(depth, `</${node.tag}>`);
  }

  private component(node: ComponentNode, depth: number) {
    const label = oneLine(node.name ?? node.story, 40);
    const edit = this.edits.get(nodeSelector(node.id));
    if (edit) {
      this.used.add(edit.selector);
      this.note(
        `${label}: edits to the element it renders are not in the code (props cannot carry them)`,
      );
    }
    if (node.embed) {
      // The story's `render` is a function of the story file, not a component with a name to import
      this.note(`${label}: not exported (an embedded story renders by its own function)`);
      this.emit(depth, comment(`${label}: an embedded story is not exported`));
      return;
    }
    const answer = Object.hasOwn(this.imported, node.story) ? this.imported[node.story] : undefined;
    // What the story file says its component is must be what the node says it is
    const printable = node.element ? isPrintableElement(answer) : isPrintableImport(answer);
    if (!printable) {
      const reason = oneLine(
        failure(answer) ??
          (node.element
            ? 'the component of the story is not a custom element'
            : isPrintableElement(answer)
              ? 'the component of the story is a custom element, which the page does not mark'
              : 'unknown'),
        120,
      );
      this.note(`${label}: not exported (${reason})`);
      this.emit(depth, comment(`${label}: not exported (${reason})`));
      return;
    }
    let tag: string;
    if (isPrintableElement(answer)) {
      tag = answer.element;
      this.elements.add(tag);
    } else {
      const imported = answer as ComponentImport;
      const taken = this.byLocal.get(imported.local);
      const key = `${imported.source}\n${imported.imported}`;
      if (taken !== undefined && taken !== key) {
        this.note(`${label}: not exported (the name ${imported.local} is used for another module)`);
        this.emit(depth, comment(`${label}: not exported (name clash)`));
        return;
      }
      this.byLocal.set(imported.local, key);
      this.imports.set(key + `\n${imported.local}`, imported);
      tag = imported.tag;
    }

    const props = propsOf(node, this.args);
    const hasKids = (node.children ?? []).length > 0;
    const attributes: string[] = [];
    let children: string | undefined;
    for (const [name, value] of Object.entries(props)) {
      if (name === 'children') {
        // Child nodes replace the prop, as they do when the page renders
        if (!hasKids) children = this.childrenProp(value);
        continue;
      }
      if (!JSX_ATTRIBUTE.test(name)) {
        this.note(
          `${label}: prop "${oneLine(name, 40)}" was left out (not a valid attribute name)`,
        );
      } else if (value === true) attributes.push(name);
      else if (typeof value === 'string') attributes.push(attribute(name, value));
      else attributes.push(`${name}={${literal(value)}}`);
    }

    const open = [tag, ...attributes].join(' ');
    if (hasKids) {
      this.emit(depth, `<${open}>`);
      this.nodes(node.children, depth + 1);
      this.emit(depth, `</${tag}>`);
    } else if (children !== undefined) {
      this.emit(depth, `<${open}>`);
      this.emit(depth + 1, children);
      this.emit(depth, `</${tag}>`);
    } else {
      this.emit(depth, `<${open} />`);
    }
  }

  private childrenProp(value: Json): string | undefined {
    if (value === '' || value === null) return undefined;
    return typeof value === 'string' && PLAIN_TEXT.test(value) ? value : `{${literal(value)}}`;
  }
}

/** The import lines for what the page uses, in the order it first uses them */
function importLines(imports: Map<string, ComponentImport>) {
  const bySource = new Map<string, { named: string[]; defaults: string[]; namespaces: string[] }>();
  for (const { source, imported, local } of imports.values()) {
    const entry = bySource.get(source) ?? { named: [], defaults: [], namespaces: [] };
    if (imported === 'default') entry.defaults.push(local);
    else if (imported === '*') entry.namespaces.push(local);
    else {
      const name = imported === local ? local : `${imported} as ${local}`;
      if (!entry.named.includes(name)) entry.named.push(name);
    }
    bySource.set(source, entry);
  }
  const lines: string[] = [];
  for (const [source, entry] of bySource) {
    const from = ` from ${literal(source)};`;
    // A module can be imported by more than one name (each story file picks its own), and a
    // statement has room for one default and one namespace
    const [first, ...otherDefaults] = entry.defaults;
    if (first && entry.named.length > 0) {
      lines.push(`import ${first}, { ${entry.named.join(', ')} }${from}`);
    } else if (first) lines.push(`import ${first}${from}`);
    else if (entry.named.length > 0) lines.push(`import { ${entry.named.join(', ')} }${from}`);
    for (const local of otherDefaults) lines.push(`import ${local}${from}`);
    for (const local of entry.namespaces) lines.push(`import * as ${local}${from}`);
  }
  return lines;
}

/** A design page as a TSX component, with what could not be put in it */
export function exportDesign(input: ExportInput): ExportResult {
  const checked = sanitizeDesign(input.doc);
  if (!checked.ok)
    return { code: '', notes: [`The design is not valid: ${oneLine(checked.error, 160)}`] };
  const doc: DesignDoc = checked.doc;

  const edits = new Map<string, ElementOverride>();
  for (const override of input.overrides ?? []) {
    if (override && typeof override.selector === 'string') edits.set(override.selector, override);
  }
  const printer = new Printer(input.args, edits, input.imports ?? {});
  printer.nodes(doc.nodes, 2);

  // Edits inside what a component renders, and on anything else a prop cannot carry
  for (const edit of normalizeOverrides([...edits.values()])) {
    if (!printer.used.has(edit.selector)) {
      printer.note(
        `${oneLine(edit.label ?? 'An element', 40)}: its edits are not in the code (${oneLine(edit.selector, 80)})`,
      );
    }
  }

  // A tag has no import, and a type-checked project does not know it: both are said, per element
  for (const tag of printer.elements) {
    printer.note(
      `${tag} is a custom element, written as a tag: import the module that defines it, and declare it in JSX.IntrinsicElements in a TypeScript project`,
    );
  }

  // The function has a name of its own, and not one that the code imports
  const taken = new Set([...printer.imports.values()].map((item) => item.local));
  const wanted = input.name && FUNCTION_NAME.test(input.name) ? input.name : 'Page';
  let name = wanted;
  for (let n = 1; taken.has(name); n++) name = `${wanted}Screen${n > 1 ? n : ''}`;
  const parts: string[] = [];
  const imports = importLines(printer.imports);
  if (imports.length > 0) parts.push(imports.join('\n'));
  // What `return ( … )` holds is one expression. A single element or component is that, and
  // anything else (text, a comment standing for a component, several roots) goes in a fragment,
  // where it is JSX text or a child and cannot be read as code
  const single = doc.nodes.length === 1 && printer.lines[0]?.trimStart().startsWith('<');
  const body = single ? printer.lines : printer.lines.map((line) => `  ${line}`);
  let render: string;
  if (body.length === 0) render = '  return null;';
  else if (single) render = `  return (\n${body.join('\n')}\n  );`;
  else render = `  return (\n    <>\n${body.join('\n')}\n    </>\n  );`;
  parts.push(`export function ${name}() {\n${render}\n}`);
  return { code: `${parts.join('\n\n')}\n`, notes: printer.notes };
}
