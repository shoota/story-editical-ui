import {
  type A11yLens,
  type A11yReport,
  type Finding,
  findingLens,
  type HeadingRow,
  headingFindings,
  headingLevel,
  isLandmarkRole,
  type LandmarkRow,
  landmarkFindings,
  landmarkRole,
  MAX_FINDINGS,
  MAX_NAMED,
  MAX_ROWS,
  MAX_WALKED,
  type NameRow,
  nameFindings,
  orderStops,
  parseInteger,
  pickRadioStops,
  roleToken,
  type TabRow,
  tabFindings,
  tidyName,
} from '../shared/a11y.ts';
import type { Mount } from './apply.ts';
import { isOverrideSelector } from '../shared/overrides.ts';
import { targetFor } from './describe.ts';
import { type Note, type NoteTone, UI_ATTR } from './overlay.ts';

// The landmarks, the heading outline, the Tab order and the accessible names of a story (feature
// `a11yOutline`), from what the page is and what the browser computes for it.
//
// The names are worked out by `dom-accessibility-api` (loaded on the first check, so that a page that
// never asks pays nothing for it), which follows the W3C's accessible name
// computation; everything else is decided here and in `shared/a11y.ts`, by the rules Chromium's own
// accessibility tree was seen to follow. What the scan does not go into (shadow trees, frames, the
// controls of audio and video, image maps) is counted, so that the panel can say it

/** The scan gives up after this long, and says so */
const TIME_BUDGET_MS = 1500;
const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'head',
  'title',
  'meta',
  'link',
]);
const SECTIONING = new Set(['article', 'aside', 'main', 'nav', 'section']);
/** A written role that makes `header` and `footer` inside it no banner and no contentinfo, as the tags do */
const SECTIONING_ROLES = new Set(['article', 'complementary', 'main', 'navigation', 'region']);
/** Tags that are a landmark by what they are, with or without a name */
const LANDMARK_TAGS = new Set([
  'main',
  'nav',
  'aside',
  'search',
  'header',
  'footer',
  'section',
  'form',
]);
const XLINK = 'http://www.w3.org/1999/xlink';

/** What the preview itself puts on the body of the page, which is no part of the story */
const isPageFurniture = (element: Element) =>
  element.classList.contains('sb-wrapper') ||
  element.id === 'storybook-docs' ||
  element.id === 'storybook-highlights-root';

/**
 * Where to look: the story's root, and what a portal put on the body beside it (a dialog, a popover
 * and a tooltip are drawn there). An open modal dialog makes the rest of the page inert, so it is
 * all there is
 */
function rootsOf(mount: Mount): Element[] {
  try {
    const modal = document.querySelector('dialog:modal');
    if (modal && !modal.closest(`[${UI_ATTR}]`)) return [modal];
  } catch {
    // A browser without `:modal`
  }
  const roots: Element[] = [];
  for (const child of document.body.children) {
    if (child.contains(mount.root)) roots.push(mount.root);
    else if (
      !child.hasAttribute(UI_ATTR) &&
      !SKIP_TAGS.has(child.localName) &&
      !isPageFurniture(child)
    ) {
      roots.push(child);
    }
  }
  return roots.length > 0 ? roots : [mount.root];
}

/** The role of an element that has a name to be given, or none. The roles and tags are the ones a name is asked of */
const NAMED_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'img',
  'dialog',
  'alertdialog',
]);

const TEXT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);

function implicitControlRole(element: Element, tag: string): string | undefined {
  switch (tag) {
    case 'a':
      return element.hasAttribute('href') || element.hasAttributeNS(XLINK, 'href')
        ? 'link'
        : undefined;
    case 'button':
      return 'button';
    case 'textarea':
      return 'textbox';
    case 'dialog':
      return 'dialog';
    case 'iframe':
      return 'iframe';
    case 'img':
      // An empty alt says that the image is decoration
      return element.getAttribute('alt') === '' ? undefined : 'img';
    case 'select': {
      const select = element as HTMLSelectElement;
      return select.multiple || select.size > 1 ? 'listbox' : 'combobox';
    }
    case 'input': {
      const type = ((element as HTMLInputElement).type || 'text').toLowerCase();
      switch (type) {
        case 'button':
        case 'submit':
        case 'reset':
        case 'image':
          return 'button';
        case 'checkbox':
        case 'radio':
          return type;
        case 'range':
          return 'slider';
        case 'number':
          return 'spinbutton';
        case 'search':
          return element.hasAttribute('list') ? 'combobox' : 'searchbox';
        case 'hidden':
        case 'file':
        case 'color':
        case 'date':
        case 'datetime-local':
        case 'month':
        case 'time':
        case 'week':
          return undefined;
        default:
          return element.hasAttribute('list') ? 'combobox' : 'textbox';
      }
    }
  }
  return undefined;
}

const isPresentational = (written: string | undefined) =>
  written === 'presentation' || written === 'none';

/** The role of an element that is asked for a name, or none. A role that is written wins */
function controlRole(element: Element, tag: string): string | undefined {
  const written = roleToken(element.getAttribute('role'));
  if (written !== undefined) return NAMED_ROLES.has(written) ? written : undefined;
  return implicitControlRole(element, tag);
}

/** Whether Tab stops on an element that is rendered, not inert and not disabled */
function isTabStop(element: Element, tag: string, tabindex: number | undefined): boolean {
  if (tabindex !== undefined) return tabindex >= 0;
  switch (tag) {
    case 'a':
      return element.hasAttribute('href') || element.hasAttributeNS(XLINK, 'href');
    case 'button':
    case 'select':
    case 'textarea':
    case 'iframe':
      return true;
    case 'input':
      return (element as HTMLInputElement).type !== 'hidden';
    case 'summary': {
      // Only the first summary of a details is its toggle
      const parent = element.parentElement;
      return (
        parent?.localName === 'details' && parent.querySelector(':scope > summary') === element
      );
    }
    default: {
      const host = element as HTMLElement;
      return host.isContentEditable === true && host.parentElement?.isContentEditable !== true;
    }
  }
}

function isDisabled(element: Element) {
  try {
    return element.matches(':disabled');
  } catch {
    return false;
  }
}

interface Stop {
  element: Element;
  tag: string;
  tabindex?: number;
  hidden: boolean;
  radio?: { group: string; checked: boolean };
}

export interface A11yScan {
  report: A11yReport;
  /** What is drawn on the canvas, for each lens */
  notes: Record<A11yLens, Note[]>;
}

const text = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

/** The accessible name library, loaded once when the first check asks for it */
export type Names = typeof import('dom-accessibility-api');
let library: Promise<Names> | undefined;
export const loadNames = (): Promise<Names> => {
  library ??= import('dom-accessibility-api').catch((error: unknown) => {
    // Another check may try again
    library = undefined;
    throw error;
  });
  return library;
};

/** Walks the story and what its portals put on the page, once, and says what it found */
export function scanA11y(
  storyId: string,
  mount: Mount,
  { computeAccessibleName }: Names,
): A11yScan {
  const started = performance.now();
  let truncated = false;
  let walked = 0;
  const skipped = { shadow: 0, frames: 0, media: 0, untold: 0 };

  // ---- Names, the one slow thing: each is worked out at most once, and only so many ------------
  const names = new Map<Element, string | null>();
  let named = 0;
  const nameOf = (element: Element, reserve = 0): string | undefined => {
    const known = names.get(element);
    if (known !== undefined) return known ?? undefined;
    if (named >= MAX_NAMED + reserve) {
      truncated = true;
      return undefined;
    }
    named++;
    try {
      let name = tidyName(
        computeAccessibleName(element, { computedStyleSupportsPseudoElements: true }),
      );
      // A text field with no other name is named by its placeholder, as browsers do (the library does not)
      if (name === '' && TEXT_ROLES.has(implicitControlRole(element, element.localName) ?? '')) {
        name = tidyName(element.getAttribute('placeholder') ?? '');
      }
      names.set(element, name);
      return name;
    } catch {
      // A page too deep or too strange for the algorithm: no answer is better than a wrong one
      skipped.untold++;
      names.set(element, null);
      return undefined;
    }
  };

  // Forms are numbered as they are met, not looked for in the document for each radio button
  const forms = new Map<HTMLFormElement, number>();
  const formIndex = (form: HTMLFormElement) => {
    let at = forms.get(form);
    if (at === undefined) {
      at = forms.size;
      forms.set(form, at);
    }
    return at;
  };

  const landmarks: LandmarkRow<Element>[] = [];
  const headings: HeadingRow<Element>[] = [];
  const controls: NameRow<Element>[] = [];
  const stops: Stop[] = [];

  interface Frame {
    element: Element;
    ariaHidden: boolean;
    inert: boolean;
    sectioning: boolean;
  }
  const stack: Frame[] = rootsOf(mount)
    .reverse()
    .map((element) => ({ element, ariaHidden: false, inert: false, sectioning: false }));

  while (stack.length > 0) {
    if (
      walked >= MAX_WALKED ||
      ((walked & 63) === 0 && performance.now() - started > TIME_BUDGET_MS)
    ) {
      truncated = true;
      break;
    }
    const { element, ariaHidden, inert, sectioning } = stack.pop()!;
    walked++;
    const tag = element.localName;
    if (SKIP_TAGS.has(tag) || element.hasAttribute(UI_ATTR)) continue;
    // An image map's areas are not drawn (they have no box of their own): counted, not listed
    if (tag === 'area') {
      if (element.hasAttribute('href')) skipped.media++;
      continue;
    }
    const style = getComputedStyle(element);
    // `display: none` takes the element and all that is in it out of the page, the accessibility tree and the Tab order
    if (style.display === 'none') continue;
    const rendered = style.visibility === 'visible';
    // The value is read in any case, as Chromium reads it
    const hiddenFromAt =
      ariaHidden || (element.getAttribute('aria-hidden') ?? '').toLowerCase() === 'true';
    const isInert = inert || element.hasAttribute('inert');

    if (element.shadowRoot) skipped.shadow++;
    if (tag === 'iframe' || tag === 'frame') skipped.frames++;
    if ((tag === 'audio' || tag === 'video') && element.hasAttribute('controls')) skipped.media++;

    // What the browser's accessibility tree has: not hidden, not inert, not `visibility: hidden`
    if (rendered && !hiddenFromAt && !isInert) {
      const roleAttribute = element.getAttribute('role');
      const written = roleToken(roleAttribute);
      const maybeLandmark =
        written === undefined ? LANDMARK_TAGS.has(tag) : isLandmarkRole(written);
      if (maybeLandmark) {
        const name = nameOf(element);
        if (name !== undefined) {
          const role = landmarkRole({
            tag,
            role: roleAttribute,
            inSectioning: sectioning,
            named: name !== '',
          });
          if (role) landmarks.push({ target: element, role, name });
        }
      }
      const level = headingLevel(tag, roleAttribute, element.getAttribute('aria-level'));
      if (level !== undefined) {
        const name = nameOf(element);
        if (name !== undefined) headings.push({ target: element, level, name });
      }
      const role = controlRole(element, tag);
      // ARIA ignores `presentation` and `none` on an element that takes focus, and a browser names
      // it as the control it is. The library does not, and a name made some other way would be a
      // guess: the element is left out of the names and said so, not called unnamed
      if (
        role === undefined &&
        isPresentational(written) &&
        implicitControlRole(element, tag) !== undefined &&
        !isDisabled(element) &&
        // Focusable: it has a `tabindex`, or it is one of those that take focus without one
        (parseInteger(element.getAttribute('tabindex')) !== undefined ||
          isTabStop(element, tag, undefined))
      ) {
        skipped.untold++;
      }
      if (role) {
        const name = nameOf(element);
        if (name !== undefined) controls.push({ target: element, role, name });
      }
    }

    // What Tab stops on: rendered, not inert, not disabled. `aria-hidden` does not take it out
    if (rendered && !isInert && !isDisabled(element)) {
      const tabindex = parseInteger(element.getAttribute('tabindex'));
      if (isTabStop(element, tag, tabindex)) {
        const input = tag === 'input' ? (element as HTMLInputElement) : undefined;
        stops.push({
          element,
          tag,
          hidden: hiddenFromAt,
          ...(tabindex === undefined ? {} : { tabindex }),
          ...(input?.type === 'radio'
            ? {
                radio: {
                  // A radio without a name is a group of one
                  group: input.name
                    ? `${input.form ? formIndex(input.form) : -1}\u0000${input.name}`
                    : `\u0001${walked}`,
                  checked: input.checked,
                },
              }
            : {}),
        });
      }
    }

    // What is inside. A closed details shows only its summary
    let children = [...element.children];
    if (element.localName === 'details' && !(element as HTMLDetailsElement).open) {
      children = children.filter((child) => child.localName === 'summary').slice(0, 1);
    }
    const inside = {
      ariaHidden: hiddenFromAt,
      inert: isInert,
      sectioning:
        sectioning ||
        SECTIONING.has(tag) ||
        SECTIONING_ROLES.has(roleToken(element.getAttribute('role')) ?? ''),
    };
    for (let index = children.length - 1; index >= 0; index--) {
      stack.push({ element: children[index]!, ...inside });
    }
  }

  // ---- Tab order -------------------------------------------------------------------------------
  const radios = stops.filter((stop) => stop.radio);
  const keep = new Set(
    pickRadioStops(radios.map((stop) => stop.radio!))
      .map((kept, index) => (kept ? radios[index]! : undefined))
      .filter((stop): stop is Stop => stop !== undefined),
  );
  const ordered = orderStops(stops.filter((stop) => !stop.radio || keep.has(stop)));

  // ---- Targets only for what is listed, or named by a finding ----------------------------------
  // A path longer than the editor ever writes (an element a thousand levels down) cannot be
  // selected, and the manager would not take it: such an element has no target, so no row (it is
  // still counted, and outlined on the canvas), and the message stays small
  type OneTarget = ReturnType<typeof targetFor>;
  const targets = new Map<Element, OneTarget | null>();
  const targetOf = (element: Element): OneTarget | undefined => {
    let target = targets.get(element);
    if (target === undefined) {
      const found = targetFor(element, mount);
      target = isOverrideSelector(found.selector) ? found : null;
      targets.set(element, target);
    }
    return target ?? undefined;
  };
  /** The rows that have a target, from the first `MAX_ROWS` candidates */
  const listed = <R extends { target: Element }>(rows: readonly R[]) => {
    const result: (Omit<R, 'target'> & { target: OneTarget })[] = [];
    for (const row of rows.slice(0, MAX_ROWS)) {
      const target = targetOf(row.target);
      if (target) result.push({ ...row, target });
    }
    return result;
  };

  const found: Finding<Element>[] = [
    ...landmarkFindings(landmarks),
    ...headingFindings(headings),
    ...tabFindings(
      ordered.map((stop) => ({
        target: stop.element,
        tabindex: stop.tabindex,
        hidden: stop.hidden,
      })),
    ),
    ...nameFindings(controls),
  ];
  const findings: Finding[] = found.slice(0, MAX_FINDINGS).map(({ target, ...rest }) => {
    const one = target ? targetOf(target) : undefined;
    return one ? { ...rest, target: one } : rest;
  });

  const landmarkRows: LandmarkRow[] = listed(landmarks);
  const headingRows: HeadingRow[] = listed(headings);
  const tabRows: TabRow[] = listed(
    ordered.slice(0, MAX_ROWS).map((stop, index) => ({
      target: stop.element,
      order: index + 1,
      ...(stop.tabindex === undefined ? {} : { tabindex: stop.tabindex }),
      role: controlRole(stop.element, stop.tag) ?? stop.tag,
      name: nameOf(stop.element, MAX_ROWS) ?? '',
      hidden: stop.hidden,
    })),
  );
  const nameRows: NameRow[] = listed(controls);

  // ---- What is drawn on the canvas: the elements with a word each ------------------------------
  const flagged = (lens: A11yLens) =>
    new Set(
      found
        .filter((item) => item.target && findingLens(item.kind) === lens)
        .map((item) => item.target!),
    );
  const tone = (set: Set<Element>, element: Element, bad = false): NoteTone =>
    bad ? 'bad' : set.has(element) ? 'warn' : 'ok';
  const landmarkFlags = flagged('landmarks');
  const headingFlags = flagged('headings');
  const tabFlags = flagged('tabs');
  const notes: Record<A11yLens, Note[]> = {
    landmarks: landmarks.slice(0, MAX_ROWS).map((row) => ({
      element: row.target,
      text: text(`${row.role}${row.name ? ` · ${row.name}` : ''}`, 60),
      tone: tone(landmarkFlags, row.target),
    })),
    headings: headings.slice(0, MAX_ROWS).map((row) => ({
      element: row.target,
      text: text(`h${row.level}${row.name ? ` · ${row.name}` : ''}`, 60),
      tone: tone(headingFlags, row.target, row.name === ''),
    })),
    tabs: ordered.slice(0, MAX_ROWS).map((stop, index) => ({
      element: stop.element,
      text: String(index + 1),
      tone: tone(tabFlags, stop.element),
    })),
    names: controls.slice(0, MAX_ROWS).map((row) => ({
      element: row.target,
      text: text(row.name ? `${row.role} · ${row.name}` : `${row.role} · no name`, 60),
      tone: row.name ? 'ok' : 'bad',
    })),
  };

  return {
    report: {
      storyId,
      scanned: walked,
      landmarks: landmarkRows,
      landmarkCount: landmarks.length,
      headings: headingRows,
      headingCount: headings.length,
      tabs: tabRows,
      tabCount: ordered.length,
      names: nameRows,
      nameCount: controls.length,
      unnamedCount: controls.filter((row) => row.name === '').length,
      findings,
      findingCount: found.length,
      skipped,
      truncated,
    },
    notes,
  };
}
