# Roadmap: Storybook as a UI design tool

This document is the plan for turning the addon from "tweak one story" into "design new screens from an existing design system, inside the local Storybook". It holds the goal, the decisions behind it, the specification of the new parts, and the order of the work. `docs/design.md` describes what is already built; this file describes what comes next. Each milestone below ends in one pull request, and a milestone is done only when its acceptance criteria and the security review (§10) have passed.

## 1. Goal

Make a local Storybook usable like Figma for people who already have a design system:

- Assemble new UI and whole screens out of the design system's real components, CSS classes and tokens (CSS variables).
- Try layouts and structures quickly: insert, group, wrap, reorder, resize, apply classes, switch tokens.
- Edit text on the canvas; when the text is a prop, edit it through the story's Controls value.
- Keep the result as code-shaped output (a story file, exportable JSX), so a design can become an implementation.

What this is not: a drawing tool. The canvas always shows the design system's own rendering, so what is designed is what ships.

## 2. Principles

1. **Real components, real CSS.** No re-implementation of components. The canvas is the preview iframe.
2. **Tokens and classes before raw values.** The design system's vocabulary is discovered from the live stylesheets and offered first; free-form CSS stays available.
3. **Non-destructive until saved.** Every GUI action goes through one history and can be undone. Saving writes a story file.
4. **Output is code-shaped.** Story files are the source of truth. Anything designed can be exported as JSX.
5. **Safe by construction.** The addon runs on the dev server and writes project files. Every write path validates its input (§10).
6. **Foundation on, extras opt-in.** The core of the design tool is on by default. Features that only some teams want are off until the config turns them on (§9).

## 3. Two edit models

| | Overrides (built) | Design pages (new) |
| --- | --- | --- |
| Target | An existing story, edited in place | A new screen: a story whose content is a document |
| Stored in | `parameters.storyEditor.overrides` | `parameters.storyEditor.design` |
| Edits | Style, text and (new) classes of elements the story already renders | Structure: insert, move, wrap, delete, plus everything above |
| Rendered by | The story's own `render` | The addon, from the document |
| Why | Non-destructive tweaks to a story that someone wrote | Free composition, where the GUI has to understand the structure |

Why the document is data rather than JSX that the addon edits in place: structure operations (wrap, reorder, insert at a position) on hand-written JSX need a reliable mapping from a canvas element to a JSX node. Component instances carry no source stamp, and `.map`, conditionals and helpers make the mapping ambiguous. A document has stable node ids, so every operation is a plain tree edit that is easy to undo and easy to validate. Hand-written JSX stays editable through overrides and component paste (`docs/design.md` §3.9), and a design can be exported as JSX (M6), so the two meet in code.

## 4. Design pages

### 4.1 Document

```ts
interface DesignDoc {
  version: 1;
  nodes: DesignNode[]; // the root level; rendered in order
}

type DesignNode = {
  id: string; // stable within the document, e.g. "n7"
  name?: string; // label in the layers panel
  className?: string[]; // existing classes, applied as is
  style?: Record<string, string>; // same validation as overrides (`styleEntries`)
} & (
  | { kind: 'component'; component: string; props?: Props; children?: DesignNode[] }
  | { kind: 'element'; tag: AllowedTag; attrs?: Attrs; children?: DesignNode[] }
  | { kind: 'text'; text: string | { arg: string } }
);

type Props = Record<string, Json | { arg: string }>; // a prop bound to a story arg uses { arg }
```

- `component` is the id of a Storybook component entry (the CSF `meta.id`, for example `example-button`). The design system's own stories are the palette (§4.3).
- `element` covers layout wrappers and plain HTML (`div`, `section`, `ul`, `p`, `h1`–`h6`, `img`, and so on; the allowlist is in §10).
- A prop or text that is `{ arg: 'label' }` reads its value from the story's args, so it shows up in Controls (§4.4).

### 4.2 Rendering

A global preview decorator replaces the story's output when `parameters.storyEditor.design` is present. The decorator runs inside the normal story pipeline, so the project's global decorators (theme providers, CSS imports) still wrap the result. Components are resolved at render time from the component entries of the Storybook index. Nothing in the document is evaluated as code: text is rendered as text, props are plain data, and styles are applied through the same validated path as overrides.

Each rendered node gets `data-se-node="<id>"`, which is how the canvas maps a click to a node and a node to the layers panel.

### 4.3 Palette (using the design system's own stories)

The palette lists every component entry in the Storybook index, grouped by the title hierarchy. A component's stories are its presets: inserting "Button / Primary" creates a `component` node with that story's args as props. Props that the GUI offers for editing come from `argTypes` (docgen and Controls inference), so a design system with good stories needs no extra configuration. Components whose stories use a custom `render` for compound structures (for example tabs with children) can still be inserted as the story itself in a later step ("embed story", an idea tracked in §9).

### 4.4 Text, props and Controls

- Editing text in place edits the node's literal text.
- A bound text or prop (`{ arg }`) writes to the story's args instead: live through Storybook's `UPDATE_STORY_ARGS`, saved with the story's `args` and `argTypes`. The Controls panel shows the same value, and changing either updates the other.
- "Bind to a control" on a prop or text creates the arg with the current value, so the screen becomes parameterized without writing code.
- For existing (non-design) stories: when an edited text equals exactly one string arg, the panel offers to write the arg instead of a text override.

### 4.5 History and saving

The manager owns one history for the document (the same model as overrides: draft in the manager, pushed to the preview, undo and redo over snapshots). Saving writes the document with the story's other parameters through the existing story-file writer. File writes themselves get a server-side snapshot stack so that a saved change, a paste or a new screen can be undone as long as the file has not changed since (M6).

### 4.6 Creating a screen

"New screen" asks for a title and writes `src/<dir>/<Name>.stories.tsx` (the directory comes from the Storybook `stories` globs) containing one story with an empty document. The file name and title are validated; an existing file is never overwritten.

## 5. Tokens

A token is a CSS custom property (`--name`) declared in a stylesheet the preview has loaded.

- **Discovery (preview).** Walk `document.styleSheets`, including `@layer`, `@media` and `@supports` blocks and `@property` registrations; skip sheets the browser will not let us read. Keep the name, every declaration (selector and context), and the value. Resolve the value on the selected element with `getComputedStyle`, so theme switches and aliases (`--a: var(--b)`) are respected.
- **Type.** Decide what a token is (color, length, shadow, font, duration, number) by asking the browser whether the value is valid for a probe property, not by name conventions. A registered `@property` syntax wins.
- **Use.** In the inspector, color, spacing, radius, shadow, font and size fields show a token picker next to the value input. Choosing a token saves `var(--name)`. A value that is already `var(--name)` is shown as the token name with its resolved value and swatch.
- **Not in scope.** Editing a token's own definition (it would change every story). Guessing a token from a raw value (ambiguous when two tokens share a value) is an optional lint (§9).
- **Other sources.** A DTCG `tokens.json` can add descriptions and groups later (optional, §9).

## 6. Classes

Implemented in M2; the details and the checks are in [design.md §3.11](design.md#311-classes).

- **Discovery (preview).** Walk the same stylesheets as tokens; for every selector, collect the class names that appear in it (`.btn`, `.btn--primary`, `.u-flex`). Keep up to three example rules per class and group by prefix (`btn`, `u-`). A class has a role: `own` (it styles an element by itself), `container` (it only appears on an ancestor, like a theme class) or `dependent` (it needs another class or a state, like `.btn:hover`).
- **Use on existing stories.** The selected element's classes are listed; adding or removing one is stored in the element's override (`classes: { add, remove }`) and applied to the live element through `classList`, re-applied when the framework re-renders it. Undo restores the exact original `class` attribute. A search box lists classes with the declarations they bring.
- **Use on design pages.** `className` is part of the node (M3).
- **Safety.** A class name must match `^[A-Za-z_][A-Za-z0-9_-]{0,79}$`, checked in the manager, the preview and the server. Names are never put into a selector or a style sheet.
- **Left for later.** Names that need CSS escapes (Tailwind's `md:flex`, `w-1/2`) are counted but not offered. This matters for M7 if the chosen design system uses them; the fix is to accept any name that `CSS.escape` can round-trip, and to keep the strict pattern only where a name is written to a file.

## 7. Structure operations (design pages)

Insert from the palette (click or drag), delete, duplicate, move (drag on the canvas and in the layers panel), reorder, wrap selection in a container, unwrap, group with a name, and "make a variant" (duplicate the story). The container inspector offers auto-layout controls (direction, gap, padding, alignment, wrap) with tokens for gap and padding, and a snap/guide layer while dragging.

## 8. Milestones

Each milestone is one pull request, written, accepted and merged before the next starts. "Acceptance" means the browser flows in `e2e/flows/` pass (new flows are added per milestone), unit tests pass, and the security review in §10 has no open finding.

| # | Milestone | Acceptance (in addition to the shared checks) |
| --- | --- | --- |
| M0 | This plan | Reviewed and merged |
| M1 (done) | **Tokens and feature flags.** Discovery, picker in the inspector, `features` option plumbing (server → manager → preview), token-based example CSS | Tokens from `:root`, themes, `@layer` and `@property` are listed with types and resolved values; choosing a token saves `var(--x)`; switching the theme attribute changes the resolved swatch; a token-typed field rejects values of another type with a hint, not silently |
| M2 (done) | **Classes.** Discovery, add/remove on existing stories, search, preview of declarations | Add and remove survive re-render and reload after saving; invalid names are rejected; undo restores |
| M3 | **Design pages core.** Document, renderer, palette from the index, New screen, insert, delete, select, save | A screen is built from three components, saved, reloaded and identical; the document file passes the schema check; hostile documents are rejected |
| M4 | **Structure and layout.** Move, reorder, duplicate, wrap, unwrap, canvas drag and drop, auto-layout controls | Wrap and unwrap are inverse; dragging into a different parent works; undo and redo over every operation |
| M5 | **Text, props and Controls.** Props editing from `argTypes`, bind to control, text linking | A bound text edited on the canvas changes the Controls panel and the reverse; the saved story file has `args` and `argTypes` |
| M6 | **Export and file undo.** Export as JSX/TSX component, copy as HTML, server-side snapshot undo for file writes | Exported code compiles (`tsc`) and renders the same DOM as the design page; undo of a file write is refused when the file changed |
| M7 | **OSS design system example.** A second example on a real design system with React components, CSS variables and classes | The whole flow (tokens, classes, compose, export) runs on it; gaps found are fixed or documented |
| M8+ | Optional features (§9), one pull request each | Off by default, on through config, documented |

### Status

Milestones are ticked when they are merged. Each optional feature in §9 is one pull request and is ticked when it is merged, off by default, and documented.

| Item | Status |
| --- | --- |
| M0 plan | done |
| M1 tokens and feature flags | done |
| M2 classes | done |
| M3 design pages core | not started |
| M4 structure and layout | not started |
| M5 text, props and Controls | not started |
| M6 export and file undo | not started |
| M7 OSS design system example | not started |
| `pseudoStates` | not started |
| `contrast` | not started |
| `viewports` | not started |
| `themeMatrix` | not started |
| `contentStress` | not started |
| `a11yOutline` | not started |
| `cvdSimulation` | not started |
| `redlines` | not started |
| `tokenLint` | not started |
| `cssCoverage` | not started |
| `mediaEmulation` | not started |
| `embedStory` | not started |
| `webComponents` | not started |
| `tokensJson` | not started |
| `htmlSnapshot` | not started |
| `agent` | done (exists since the first version, opt-in) |

## 9. Configuration and optional features

```ts
// .storybook/main.ts
addons: [
  {
    name: 'storybook-addon-story-editor',
    options: {
      // Core features are on by default and can be switched off.
      // Optional features are off by default.
      features: { tokens: true, pseudoStates: true },
    },
  },
];
```

The server resolves and validates the option (unknown names are warned about, not ignored silently) and sends the result to the manager in `ServerInfo`. The manager gates its own UI on it and asks the preview to start a feature's work only when that feature is on (the token and class catalogs are collected on the manager's first request), so code of a feature that is off does nothing.

Optional features that are specific to HTML being what Storybook renders. None of them changes what is saved unless said so:

| Feature | What it does |
| --- | --- |
| `pseudoStates` | Force `:hover`, `:focus`, `:focus-visible`, `:active`, `:disabled` on the selected element, by cloning the matching CSSOM rules under a forcing attribute |
| `viewports` | Show a screen at several widths side by side, with the container-query and media-query breakpoints found in the stylesheets |
| `themeMatrix` | Render a screen in every theme the stylesheets define (`[data-theme="…"]`, `.dark`, `color-scheme`) in one grid |
| `contrast` | WCAG contrast of every text and background pair from computed styles, with the failing elements outlined and a token pair suggested |
| `contentStress` | Replace text with long, empty, right-to-left, CJK or pseudo-localized strings, without changing the design |
| `a11yOutline` | Landmarks, heading outline, tab order and computed accessible names drawn over the canvas |
| `cvdSimulation` | Color-vision-deficiency filters on the canvas |
| `redlines` | Distances between the selected element and the hovered one, as in Figma's alt-hover |
| `tokenLint` | Raw values in a screen that equal a token's value, and token coverage per screen |
| `cssCoverage` | Which classes and tokens of the design system a screen uses and which it never does |
| `mediaEmulation` | Emulate `prefers-reduced-motion`, `prefers-color-scheme` and `forced-colors` by rewriting the matching `@media` rules |
| `embedStory` | Embed an existing story (with its own `render`) as a block in a design page |
| `webComponents` | Custom elements as palette components (design systems built on Web Components) |
| `tokensJson` | Read a DTCG `tokens.json` to add descriptions, types and groups to the discovered tokens |
| `htmlSnapshot` | Copy the canvas as static HTML with the computed styles that matter, or as a PNG |
| `agent` | The AI agent that exists today (already opt-in) |

Order of work for these is by usefulness to a design-system user: `pseudoStates`, `contrast`, `viewports`, `themeMatrix`, `contentStress`, then the rest.

## 10. Security

The addon reads and writes project files and runs in a dev server. The rules below apply to every write path, and a milestone is not merged while one is violated.

**Trust boundaries**

- Storybook's server channel verifies the `Origin` host and a per-session token on connect, so a web page from another origin cannot drive it. This is lost when `core.allowedHosts` is `true` or validation is skipped; the README says so.
- Anything that runs in the preview iframe (story code, third-party components) can send channel events. The server therefore treats every request as untrusted input, whichever window it came from.
- The AI agent runs a local command and stays opt-in and off by default.

**Write-path rules**

1. Client strings reach a file only as string or JSON literals, or as identifiers that matched a strict pattern. Never as expression text.
2. File paths are resolved with `realpath`, must stay inside the project root, must not be inside `node_modules`, and must have an expected extension. New files are created with `wx` (never overwrite).
3. An import is added only for a name that the target file exports (checked by parsing it).
4. Size limits on every list and string: document (2000 nodes, depth 40), text (2000 characters), prop JSON (10,000 characters), class names (80 characters), values (200 characters).
5. The server re-validates what the manager validated.

**Design document rules**

- `tag` is from an allowlist: layout and text-level HTML only. No `script`, `style`, `link`, `iframe`, `object`, `embed`, `base`, `form`, `meta`, `svg` (initially), or custom elements.
- Attributes: an allowlist (`id`, `title`, `role`, `aria-*`, `alt`, `src`, `href`, `target`, `rel`, `type`, `placeholder`, `value`, `name`, `for`, `tabindex`, `lang`, `dir`) and no `on*`, no `style` attribute (use `style` through the validated path). `href` and `src` must be relative, `#…`, or `http(s):`. No `javascript:`, `data:` (except image `data:` in `src` of `img`) or `vbscript:`.
- Component props are plain data (as in component paste). Props named `dangerouslySetInnerHTML`, `ref`, `key`, or starting with `on` followed by an upper-case letter are rejected, and string props that begin with `javascript:` are rejected.
- Text is always rendered as text. `dangerouslySetInnerHTML` is never used by the addon.
- `style` values go through `styleEntries` (no `url()`, no `@`, no `{}`).
- `component` must be the id of an entry in the Storybook index.
- Class names match the pattern in §6.

**Acceptance review.** At the end of each milestone, a security pass checks every new event, file write, parser and renderer against the lists above, with hostile inputs run against the server handlers directly (not only through the GUI). Findings are fixed before the merge or recorded in the pull request with a reason.

## 11. Working agreement

- One branch and one pull request per milestone. The pull request description states what was checked and what was not.
- There is no CI in the repository, so checks are run locally and listed in the pull request: `npm run typecheck`, `npm test`, `npx prettier --check`, `npm run build-storybook -w example-react-vite`, the browser flows in `e2e/flows/`, and the Japanese-character scan (the repository is English only).
- No force pushes. The real AI agent is never run during verification.
- A change to a core behaviour updates `docs/design.md` (what exists) in the same pull request.
