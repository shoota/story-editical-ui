// Landmarks, the heading outline, the tab order and the accessible names of a story (feature
// `a11yOutline`).
//
// What the page says about itself is collected by `preview/a11y.ts`; what that adds up to (which
// landmark is one, which heading skips a level, in which order Tab goes, what is missing a name) is
// decided here, as plain data, so that a test can give it any page. The rules are the ones Chromium's
// accessibility tree was seen to follow (the flows compare them with it); where the HTML and ARIA
// specs leave room, the browser's answer is the one taken.

import { count, isObject, readTarget, type Target, text } from './read.ts';

export const A11Y_LENSES = ['landmarks', 'headings', 'tabs', 'names'] as const;
export type A11yLens = (typeof A11Y_LENSES)[number];

export const isLens = (value: unknown): value is A11yLens =>
  (A11Y_LENSES as readonly unknown[]).includes(value);

/** Rows kept for each lens (the counts are the true ones) */
export const MAX_ROWS = 300;
export const MAX_FINDINGS = 100;
/** Elements looked at in one scan, and names worked out in one scan */
export const MAX_WALKED = 20_000;
export const MAX_NAMED = 1_500;
/** Characters of a name that are kept */
export const MAX_NAME = 120;
/** The deepest `aria-level` that is taken as it is */
export const MAX_LEVEL = 9;

// ---- Roles --------------------------------------------------------------------------------------

export const LANDMARK_ROLES = [
  'banner',
  'complementary',
  'contentinfo',
  'form',
  'main',
  'navigation',
  'region',
  'search',
] as const;
export type LandmarkRole = (typeof LANDMARK_ROLES)[number];

export const isLandmarkRole = (value: unknown): value is LandmarkRole =>
  (LANDMARK_ROLES as readonly unknown[]).includes(value);

/** The roles ARIA 1.2 defines that an author can write (the abstract ones are left out) */
const ROLES = new Set(
  (
    'alert alertdialog application article banner blockquote button caption cell checkbox code ' +
    'columnheader combobox complementary contentinfo definition deletion dialog directory document ' +
    'emphasis feed figure form generic grid gridcell group heading img insertion link list listbox ' +
    'listitem log main marquee math meter menu menubar menuitem menuitemcheckbox menuitemradio ' +
    'navigation none note option paragraph presentation progressbar radio radiogroup region row ' +
    'rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong ' +
    'subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar ' +
    'tooltip tree treegrid treeitem'
  ).split(' '),
);

/**
 * The role an author wrote: the first word of the `role` attribute that is a role. A word that is
 * not one (`role="foo main"`) is passed over, as the browser does
 */
export function roleToken(attribute: string | null | undefined): string | undefined {
  if (typeof attribute !== 'string') return undefined;
  for (const word of attribute.trim().toLowerCase().split(/\s+/).slice(0, 8)) {
    if (ROLES.has(word) || /^(?:doc|graphics)-[a-z]+$/.test(word)) return word;
  }
  return undefined;
}

export interface LandmarkContext {
  /** The element's local name, in lower case */
  tag: string;
  /** The `role` attribute as it is written, or null */
  role: string | null;
  /** An `article`, `aside`, `main`, `nav` or `section` element is above it */
  inSectioning: boolean;
  /** It has an accessible name */
  named: boolean;
}

/**
 * The landmark an element is, or none. A `header` or `footer` is the page's banner or footer only
 * outside a sectioning element; a `section` or a `form` is a landmark only when it has a name; a
 * `nav`, `main`, `aside` and `search` always are
 */
export function landmarkRole({
  tag,
  role,
  inSectioning,
  named,
}: LandmarkContext): LandmarkRole | undefined {
  const written = roleToken(role);
  let resolved: string | undefined = written;
  if (written === undefined) {
    switch (tag) {
      case 'main':
        resolved = 'main';
        break;
      case 'nav':
        resolved = 'navigation';
        break;
      case 'aside':
        resolved = 'complementary';
        break;
      case 'search':
        resolved = 'search';
        break;
      case 'header':
        resolved = inSectioning ? undefined : 'banner';
        break;
      case 'footer':
        resolved = inSectioning ? undefined : 'contentinfo';
        break;
      case 'section':
        resolved = 'region';
        break;
      case 'form':
        resolved = 'form';
        break;
    }
  }
  if (!isLandmarkRole(resolved)) return undefined;
  // A form or a region with no name is not announced as a landmark
  if ((resolved === 'form' || resolved === 'region') && !named) return undefined;
  return resolved;
}

/**
 * The level of a heading, or undefined when the element is not one. `h1` to `h6` have their number
 * (an `aria-level` overrides it); `role="heading"` has its `aria-level`, and 2 without one, as the
 * browser reports
 */
export function headingLevel(
  tag: string,
  role: string | null,
  ariaLevel: string | null,
): number | undefined {
  const written = roleToken(role);
  const native = /^h([1-6])$/.exec(tag);
  if (written !== undefined ? written !== 'heading' : !native) return undefined;
  const level = ariaLevel === null ? undefined : parseInteger(ariaLevel);
  if (level !== undefined && level >= 1 && level <= MAX_LEVEL) return level;
  return native ? Number(native[1]) : 2;
}

/**
 * The HTML rules for parsing an integer: white space, a sign, digits, and whatever comes after is
 * ignored. A number that does not fit in 32 bits is no value, as the browser takes it (a `tabindex`
 * of 2147483648 is as good as none)
 */
export function parseInteger(value: string | null): number | undefined {
  if (value === null) return undefined;
  const match = /^[\t\n\f\r ]*([+-]?)(\d+)/.exec(value);
  if (!match) return undefined;
  const number = Number(`${match[1]}${match[2]}`);
  if (!Number.isFinite(number) || number > 2147483647 || number < -2147483648) return undefined;
  return number === 0 ? 0 : number;
}

/**
 * The Tab order of the elements given in document order: those with a positive `tabindex` first, by
 * their number, then the others as they come. The order inside a group is the order given
 */
export function orderStops<T extends { tabindex?: number }>(stops: readonly T[]): T[] {
  const positive = stops.filter((stop) => (stop.tabindex ?? 0) > 0);
  positive.sort((a, b) => a.tabindex! - b.tabindex!);
  return [...positive, ...stops.filter((stop) => !((stop.tabindex ?? 0) > 0))];
}

/**
 * Which of the radio buttons given in document order are a Tab stop. A group of radio buttons is one
 * stop: the checked one, or the first when none is. A group is a name inside a form
 */
export function pickRadioStops(radios: readonly { group: string; checked: boolean }[]): boolean[] {
  const chosen = new Map<string, number>();
  radios.forEach((radio, index) => {
    const at = chosen.get(radio.group);
    if (at === undefined || (radio.checked && !radios[at]!.checked)) chosen.set(radio.group, index);
  });
  const stops = new Set(chosen.values());
  return radios.map((_, index) => stops.has(index));
}

/** A name as it is shown: white space collapsed, and cut to `MAX_NAME` characters */
export function tidyName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  return name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name;
}

// ---- Rows and findings --------------------------------------------------------------------------

/** The rows are generic in what names the element: the preview works with elements, the panel with targets */
export interface LandmarkRow<T = Target> {
  target: T;
  role: LandmarkRole;
  name: string;
}

export interface HeadingRow<T = Target> {
  target: T;
  level: number;
  name: string;
}

export interface TabRow<T = Target> {
  target: T;
  /** Where it comes in the order, from 1 */
  order: number;
  /** The `tabindex` as written, when it is a number */
  tabindex?: number;
  /** The role the element has, or its tag */
  role: string;
  name: string;
  /** It, or something above it, is `aria-hidden="true"`, yet Tab stops on it */
  hidden: boolean;
}

export interface NameRow<T = Target> {
  target: T;
  role: string;
  /** Empty: the element has no accessible name */
  name: string;
}

export const FINDING_KINDS = [
  'no-main',
  'many-main',
  'many-banner',
  'many-contentinfo',
  'same-name-landmarks',
  'no-h1',
  'many-h1',
  'skipped-level',
  'empty-heading',
  'positive-tabindex',
  'hidden-focusable',
  'no-name',
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

const KIND_LENS: Record<FindingKind, A11yLens> = {
  'no-main': 'landmarks',
  'many-main': 'landmarks',
  'many-banner': 'landmarks',
  'many-contentinfo': 'landmarks',
  'same-name-landmarks': 'landmarks',
  'no-h1': 'headings',
  'many-h1': 'headings',
  'skipped-level': 'headings',
  'empty-heading': 'headings',
  'positive-tabindex': 'tabs',
  'hidden-focusable': 'tabs',
  'no-name': 'names',
};

/** What is only worth a look is a note; what is wrong whatever the story is, a warning */
const NOTES = new Set<FindingKind>(['no-main', 'no-h1', 'many-h1']);

export const findingLens = (kind: FindingKind) => KIND_LENS[kind];
export const findingSeverity = (kind: FindingKind): 'note' | 'warning' =>
  NOTES.has(kind) ? 'note' : 'warning';

export interface Finding<T = Target> {
  kind: FindingKind;
  /** The element it is about, when it is about one */
  target?: T;
  /** The landmark role, for `same-name-landmarks` */
  role?: LandmarkRole;
  /** `skipped-level`: the level before and the one after; `same-name-landmarks` and the `many-…`: how many */
  from?: number;
  to?: number;
  count?: number;
}

export function findingText(finding: Finding): string {
  switch (finding.kind) {
    case 'no-main':
      return 'The story has landmarks but no main landmark.';
    case 'many-main':
      return `There are ${finding.count ?? 'several'} main landmarks; a page has one.`;
    case 'many-banner':
      return `There are ${finding.count ?? 'several'} banner landmarks (a header outside any section); a page has one.`;
    case 'many-contentinfo':
      return `There are ${finding.count ?? 'several'} contentinfo landmarks (a footer outside any section); a page has one.`;
    case 'same-name-landmarks':
      return `${finding.count ?? 'Several'} ${finding.role ?? ''} landmarks have no name or the same name, so they cannot be told apart.`;
    case 'no-h1':
      return 'The story has headings but no h1.';
    case 'many-h1':
      return `There are ${finding.count ?? 'several'} h1 headings.`;
    case 'skipped-level':
      return `The outline goes from level ${finding.from ?? '?'} to level ${finding.to ?? '?'}: a level is skipped.`;
    case 'empty-heading':
      return 'A heading has no text.';
    case 'positive-tabindex':
      return `A positive tabindex (${finding.from ?? '?'}) puts this element ahead of the page's natural order.`;
    case 'hidden-focusable':
      return 'Tab stops on this element, but it is hidden from assistive technology (aria-hidden).';
    case 'no-name':
      return 'This element has no accessible name.';
  }
}

/** Landmarks that would confuse a person who moves between them */
export function landmarkFindings<T>(rows: readonly LandmarkRow<T>[]): Finding<T>[] {
  const found: Finding<T>[] = [];
  const byRole = new Map<LandmarkRole, LandmarkRow<T>[]>();
  for (const row of rows) byRole.set(row.role, [...(byRole.get(row.role) ?? []), row]);
  const many: Record<string, FindingKind> = {
    main: 'many-main',
    banner: 'many-banner',
    contentinfo: 'many-contentinfo',
  };
  // A story that has landmarks but not the main one is a page that is not finished
  if (rows.length > 0 && !byRole.has('main')) found.push({ kind: 'no-main' });
  for (const [role, group] of byRole) {
    if (group.length < 2) continue;
    const kind = many[role];
    if (kind) {
      found.push({ kind, target: group[1]!.target, count: group.length });
    } else if (new Set(group.map((row) => row.name)).size < group.length) {
      found.push({
        kind: 'same-name-landmarks',
        role,
        target: group[0]!.target,
        count: group.length,
      });
    }
  }
  return found;
}

export function headingFindings<T>(rows: readonly HeadingRow<T>[]): Finding<T>[] {
  const found: Finding<T>[] = [];
  if (rows.length === 0) return found;
  const h1 = rows.filter((row) => row.level === 1);
  if (h1.length === 0) found.push({ kind: 'no-h1' });
  else if (h1.length > 1) found.push({ kind: 'many-h1', target: h1[1]!.target, count: h1.length });
  let previous = 0;
  for (const row of rows) {
    if (row.name === '') found.push({ kind: 'empty-heading', target: row.target });
    // The first heading may be at any level; after it a level goes down by one at a time
    if (previous > 0 && row.level > previous + 1) {
      found.push({ kind: 'skipped-level', target: row.target, from: previous, to: row.level });
    }
    previous = row.level;
  }
  return found;
}

export function tabFindings<T>(
  rows: readonly Pick<TabRow<T>, 'target' | 'tabindex' | 'hidden'>[],
): Finding<T>[] {
  const found: Finding<T>[] = [];
  for (const row of rows) {
    if (row.tabindex !== undefined && row.tabindex > 0) {
      found.push({ kind: 'positive-tabindex', target: row.target, from: row.tabindex });
    }
    if (row.hidden) found.push({ kind: 'hidden-focusable', target: row.target });
  }
  return found;
}

export function nameFindings<T>(rows: readonly NameRow<T>[]): Finding<T>[] {
  return rows
    .filter((row) => row.name === '')
    .map((row) => ({ kind: 'no-name', target: row.target }));
}

// ---- The report ---------------------------------------------------------------------------------

export interface A11yReport {
  storyId: string;
  /** Elements walked */
  scanned: number;
  landmarks: LandmarkRow[];
  landmarkCount: number;
  headings: HeadingRow[];
  headingCount: number;
  tabs: TabRow[];
  tabCount: number;
  names: NameRow[];
  nameCount: number;
  /** Elements in `names` that have no name */
  unnamedCount: number;
  findings: Finding[];
  findingCount: number;
  /** What the scan does not go into, counted so that it can be said */
  skipped: { shadow: number; frames: number; media: number; untold: number };
  /** The scan stopped at its limit of elements, names or time */
  truncated: boolean;
}

// ---- Reading what the preview says: the page's code can send anything ---------------------------

const readRole = (value: unknown) =>
  typeof value === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(value) ? value : undefined;

const readName = (value: unknown) => text(value, MAX_NAME);

function readLandmark(input: unknown): LandmarkRow | undefined {
  if (!isObject(input)) return undefined;
  const target = readTarget(input.target);
  const name = readName(input.name);
  if (!target || name === undefined || !isLandmarkRole(input.role)) return undefined;
  return { target, role: input.role, name };
}

function readHeading(input: unknown): HeadingRow | undefined {
  if (!isObject(input)) return undefined;
  const target = readTarget(input.target);
  const name = readName(input.name);
  const level = count(input.level, MAX_LEVEL);
  if (!target || name === undefined || level === undefined || level < 1) return undefined;
  return { target, level, name };
}

function readTab(input: unknown): TabRow | undefined {
  if (!isObject(input)) return undefined;
  const target = readTarget(input.target);
  const name = readName(input.name);
  const order = count(input.order, 1_000_000);
  const role = readRole(input.role);
  if (!target || name === undefined || !order || !role || typeof input.hidden !== 'boolean') {
    return undefined;
  }
  const tabindex =
    typeof input.tabindex === 'number' &&
    Number.isInteger(input.tabindex) &&
    Math.abs(input.tabindex) <= 2147483647
      ? input.tabindex
      : undefined;
  return {
    target,
    order,
    role,
    name,
    hidden: input.hidden,
    ...(tabindex === undefined ? {} : { tabindex }),
  };
}

function readNameRow(input: unknown): NameRow | undefined {
  if (!isObject(input)) return undefined;
  const target = readTarget(input.target);
  const name = readName(input.name);
  const role = readRole(input.role);
  if (!target || name === undefined || !role) return undefined;
  return { target, role, name };
}

function readFinding(input: unknown): Finding | undefined {
  if (!isObject(input)) return undefined;
  const kind = (FINDING_KINDS as readonly unknown[]).includes(input.kind)
    ? (input.kind as FindingKind)
    : undefined;
  if (!kind) return undefined;
  const target = input.target === undefined ? undefined : readTarget(input.target);
  if (input.target !== undefined && !target) return undefined;
  const role =
    input.role === undefined ? undefined : isLandmarkRole(input.role) ? input.role : null;
  if (role === null) return undefined;
  const from = input.from === undefined ? undefined : count(input.from, 2147483647);
  const to = input.to === undefined ? undefined : count(input.to, 2147483647);
  const total = input.count === undefined ? undefined : count(input.count);
  if (
    (input.from !== undefined && from === undefined) ||
    (input.to !== undefined && to === undefined) ||
    (input.count !== undefined && total === undefined)
  ) {
    return undefined;
  }
  return {
    kind,
    ...(target ? { target } : {}),
    ...(role ? { role } : {}),
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(total === undefined ? {} : { count: total }),
  };
}

function readRows<T>(input: unknown, read: (item: unknown) => T | undefined, max: number): T[] {
  return (Array.isArray(input) ? input : [])
    .slice(0, max)
    .map(read)
    .filter((row): row is T => row !== undefined);
}

/**
 * The answer of the preview, reduced to the shape the panel draws. Rows that are not what they
 * should be are dropped one by one; a report that is not an object at all, or that is about another
 * story, is refused
 */
export function parseA11yReport(input: unknown, storyId: string): A11yReport | undefined {
  try {
    if (!isObject(input) || input.storyId !== storyId) return undefined;
    const scanned = count(input.scanned);
    const landmarkCount = count(input.landmarkCount);
    const headingCount = count(input.headingCount);
    const tabCount = count(input.tabCount);
    const nameCount = count(input.nameCount);
    const unnamedCount = count(input.unnamedCount);
    const findingCount = count(input.findingCount);
    const skipped = isObject(input.skipped) ? input.skipped : undefined;
    const shadow = count(skipped?.shadow);
    const frames = count(skipped?.frames);
    const media = count(skipped?.media);
    const untold = count(skipped?.untold);
    if (
      scanned === undefined ||
      landmarkCount === undefined ||
      headingCount === undefined ||
      tabCount === undefined ||
      nameCount === undefined ||
      unnamedCount === undefined ||
      findingCount === undefined ||
      shadow === undefined ||
      frames === undefined ||
      media === undefined ||
      untold === undefined
    ) {
      return undefined;
    }
    return {
      storyId,
      scanned,
      landmarks: readRows(input.landmarks, readLandmark, MAX_ROWS),
      landmarkCount,
      headings: readRows(input.headings, readHeading, MAX_ROWS),
      headingCount,
      tabs: readRows(input.tabs, readTab, MAX_ROWS),
      tabCount,
      names: readRows(input.names, readNameRow, MAX_ROWS),
      nameCount,
      unnamedCount,
      findings: readRows(input.findings, readFinding, MAX_FINDINGS),
      findingCount,
      skipped: { shadow, frames, media, untold },
      truncated: input.truncated === true,
    };
  } catch {
    return undefined;
  }
}
