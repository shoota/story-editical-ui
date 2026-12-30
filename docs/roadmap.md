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

Why the document is data rather than JSX that the addon edits in place: structure operations (wrap, reorder, insert at a position) on hand-written JSX need a reliable mapping from a canvas element to a JSX node. Component instances carry no source stamp, and `.map`, conditionals and helpers make the mapping ambiguous. A document has stable node ids, so every operation is a plain tree edit that is easy to undo and easy to validate. Hand-written JSX stays editable through overrides and component paste (`docs/design.md` §3.9), and a design can be exported as JSX (M6a), so the two meet in code.

## 4. Design pages

Decisions made at M3, after checking the Storybook runtime (the spike is recorded in §4.7). They replace what this section said before.

### 4.1 Document

```ts
interface DesignDoc {
  version: 1;
  nodes: DesignNode[]; // the root level; rendered in order
}

type DesignNode = {
  id: string; // stable within the document: "n" and digits, e.g. "n7"
  name?: string; // label in the layers panel
} & (
  | { kind: 'component'; story: string; props?: Props; children?: DesignNode[] }
  | { kind: 'element'; tag: AllowedTag; attrs?: Attrs; children?: DesignNode[] }
  | { kind: 'text'; text: string }
);

type Props = Record<string, Json>; // plain data only
```

- **Structure only.** A node has no `style` or `className`. Visual edits (style, classes, text, hidden) are overrides, exactly as on any story, and they are anchored to the node (§4.2). One mechanism, one validation path, and the M1 and M2 editors work unchanged.
- **`story`, not a component id.** A component node names a story of the design system (for example `example-button--primary`). The index holds only story entries, so a component id would be a derived prefix, and a meta without `component` could not be resolved. The renderer loads that story, takes its `component` and `initialArgs`, and merges the node's `props` over them. Palette entries are stories, so a story is also a preset.
- `element` covers layout wrappers and plain HTML (the allowlist is in §10). Text is a node of its own, so a container can hold text and components in any order.
- A text or a prop that follows a story arg is recorded on the node (`arg` on a text, `bind` on a component), not as a value that looks like data: see §4.4.

### 4.2 Rendering

A global preview decorator replaces the story's output when the story has a document (the saved `parameters.storyEditor.design` or a draft). A story without a document is returned untouched and costs nothing. Resolution of stories is asynchronous, so the decorator is synchronous and reads a cache in one adapter module that holds the only reference to the story store. The addon's `loaders` fill the cache for the story that is being rendered (loaders run again on every render, including after an args update); the editor fills it before an insert is committed; a node whose story is not in the cache yet, or cannot be loaded, renders a visible placeholder, never an exception, and the renderer asks again when the cache changes. The project's global decorators still wrap the result.

**No wrapper elements.** A wrapper around a component would change `>`, `:first-child` and `nth-of-type` in the design system's CSS, which contradicts "what is designed is what ships". Each node is rendered inside a marker component that renders no DOM. After layout, the marker stamps `data-se-node="<id>"` on the first element its output contains (an `element` node carries it as an attribute directly). The canvas maps a click to a node with `closest('[data-se-node]')`, and a node to its element with a query. A component that renders several root elements, or none, is selected through its first element or not at all.

**Overrides on a design page are anchored to a node id**, not to a position, because deleting a node shifts every `nth-of-type` after it and the override would land on the wrong sibling without any check noticing. The selector of an element is `[data-se-node="n3"]` for the node's own element, and `[data-se-node="n3"] > span:nth-of-type(1) > …` for an element inside a component (the path is relative to the node's element, so it does not depend on the document's structure). The server's strict selector shape, the preview's `findElement`, the selector builder and the layers tree all accept this form.

Nothing in the document is evaluated as code: text is rendered as text, props are plain data. React only: the decorator is added only when the framework is React.

### 4.3 Palette (using the design system's own stories)

The palette lists every story in the Storybook index, grouped by title. Inserting "Button / Primary" creates a `component` node with that story's `initialArgs` as `props`. Args that are not plain JSON (functions, elements, class instances) are dropped, as component paste does. A string `children` becomes a `text` child node, so it can be edited as text. Layout presets (container, heading, paragraph, link, divider) insert `element` nodes; row, column and image come with the layout work of M4. An insert goes into the selected node when that is an `element` that can hold children (what is put into a component is passed as its `children`, and a component that does not render them would show nothing), else at the end of the page. The content of an insert originates in the preview (only the preview can load a story's args), so the manager treats it as untrusted and runs `sanitizeDesign` on it.

### 4.4 Text, props and Controls

Roadmap M5a. A text edit on the canvas (the inline editor, `patch.text`) has a home that is better than an override of the element, when the home is clear. The manager decides where it goes (`routeText` and `routeArg` in `shared/design-args.ts`, run from the `COMMIT_EDIT` receiver); anything else stays an override, as before:

1. **A design page, the element of a node that is made of one text**: the text node's `text` (a text that follows an arg: the arg, and the text keeps the new value as its fallback).
2. **A design page, text that is a string prop of the component that draws it**, when exactly one prop has that value: the prop in the document (a prop that follows an arg: the arg, and the prop keeps the value). Two props with the same value are not told apart, so it stays an override.
3. **A story that is not a design page**: the one string arg whose value is the text and that takes free text (not `options`, `mapping` or a control other than `text`). Two args with the text, or none, stay an override.

**Following an arg.** `TextNode.arg` and `ComponentNode.bind` (prop name → arg name) are fields of their own, so no value in `props` can imitate a link. The node keeps its own `text` or prop value as a fallback; `textOf` and `propsOf` (`shared/design.ts`) give what is rendered. The renderer gets the story's args from the decorator (`values`), reduces them to plain values (`sanitizeArgs`: names that are identifiers and not prototype names, text up to 2000 characters, finite numbers, booleans, at most 50), and for a prop checks the value again as a document's own prop value is checked (a string a browser would take for a script URL or a document is not used; so is a prop named like an event handler or `dangerouslySetInnerHTML`). An arg that fails the check shows the fallback. Anything in the preview can set args, which is why the check is at the place the value is used.

**Where the args live.** The args the editor sets are `Draft.args`, part of the draft and the undo history. The manager pushes them to Storybook (`UPDATE_STORY_ARGS`, and `RESET_STORY_ARGS` when an undo takes one away) and puts them back when the story is drawn again (a reload); it follows an edit made in the Controls panel for the names the draft holds (`STORY_ARGS_UPDATED`), so a save or a reload does not bring back an older value. Saving writes `args` with the values the story shows, one name at a time (the args the file has stay), and, for an arg that a page follows and the story has no `argTypes` entry for, `argTypes[name] = { control: 'text' | 'number' | 'boolean' }`: a shape of its own, never text from a request. A draft whose args the story file now holds is dropped, as one whose overrides are saved is. Controls shows no field for an arg that is in neither `args` nor `argTypes`, so a link made on a page gets its field with the first save.

Not done: removing an arg from the story file when a link is removed (it stays in `args`), linking an object or array prop, a link to an arg that a story shares through a variable (the write is refused with a message), and a text that Storybook's channel carries as another value (an ISO date in UTC, or one that begins with `_date_`, `_bigint_` and the like) is never an arg (design.md §3.14).

### 4.4b Props inspector

Roadmap M5b. A component node's props are edited from what its story says it takes. The story's `argTypes` are read **in the preview** (only it can load a story) and reduced there to a fixed plain shape (`shared/props.ts`: `name`, one of `text`, `number`, `boolean`, `select`, `json`, the choices of a select, a one-line description, a reason when the field cannot be edited); the manager reduces the answer again, because it comes from the preview. The reduction only chooses a field and its labels: every value that is written goes through `changeDocument` and `sanitizeDesign` like any other edit, so the inspector adds no way to put something into a document that did not exist.

- **Which fields.** `control` first (`select`/`radio`/`inline-radio` with `options` is a select, `boolean`, `number`/`range`, `text`/`color`, `object` and the list controls are JSON), then `type`. A prop the story hides (`control: false`, which Storybook stores as `{ disable: true }`, or `table.disable`), `children` (the node's children are layers), handlers and every name the document refuses are not shown. A name that starts with "on" is kept when the field takes no text (a switch, a number, a list, a choice of numbers): the document refuses a text under such a name, so a text field for one would never write. A mapped arg (`mapping`) is shown and not edited: a design page passes props straight to the component and Storybook's mapping is not applied.
- **Props the story does not describe** (a story with no `argTypes`, which is also what docgen-less projects have) are listed after the described ones, typed by their value, so the inspector works with no `argTypes` at all.
- **Writing.** Text, number and JSON commit on Enter or blur (JSON on "Apply"): one undo step each, like the name field. A checkbox and a select commit at once. An empty number or "(default)" takes the prop off; "Reset" does too. A prop that follows an arg writes the arg and keeps the value as its fallback, as a canvas edit does (`writeProp`, shared with the text routing); it is not taken off until it is unlinked.
- **No new flag.** The inspector is part of design pages (`features.design`): with them off the group is not drawn and nothing is asked.

Not done: number ranges (`min`/`max`/`step` are not read), conditional args (`if`), a default value hint for an unset prop, editing the props of a plain element's attributes, docgen enum values given as objects (the prop falls back to a field typed by its value).

### 4.4c Export

Roadmap M6a. A design page can be copied as a TSX component, and any story as the HTML it renders. **Nothing is written to disk**: the code and the markup are shown in a read-only text area and put on the clipboard, so "the addon writes only to `*.stories.*` files inside the project" (§10) stays true.

- **Component (TSX).** `shared/export.ts` prints the document as JSX: elements, components, texts. The components are imported the way the story file of their story imports them (the server reads the story file's `meta.component` and its import: named, default, aliased or a namespace member such as `Tabs.Root`; a relative path is made relative to the story file of the page, a package or an alias is kept as written). A component the server cannot import (declared in the story file itself, no `component`, an expression) is left in the code as a comment and named in the notes. Props are printed with the args applied, as the page shows them. Child nodes replace a `children` prop. The edits of the page are put in the code where JSX can hold them: on an element, its layout and look become `style` and its classes `className`, and a text edit replaces the element's text. An edit on a component (or inside what a component renders) cannot become a prop, so it is **not in the code and is listed in the notes**, never dropped silently.
- **HTML.** "Copy as HTML" is a one-off copy of the current canvas: the preview clones `#storybook-root`, drops the editor's own elements and `data-se-*` marks, and sends the markup back (at most 400,000 characters; a larger page is refused, not cut). It is the DOM and not its look: the page's stylesheets are not included. It differs from the optional `htmlSnapshot` feature (§9, design.md §3.33), which adds the computed styles that matter and a PNG option, and is off by default.
- **Acceptance.** `17-export.js` exports a page that has a row and edits that cannot be exported, and `17-export-compare.js` renders the exported code (put in the example, next to a story that renders it, with `npm run typecheck` passing) and compares its markup and the row's computed layout with the page's; a changed text in the code and a wrong prop type each make the check fail.

### 4.5 History and saving

The document is part of the same per-story draft and undo history as the overrides (a snapshot holds both), so undo order across the two is exact. The draft in `sessionStorage` is read in both the old shape (an array of overrides) and a new one (`{ overrides, design }`). The same `sanitizeDesign` runs in the preview before it renders, in the manager when it receives a document, and on the server, where it throws; unique ids are part of it. Saving writes the document with the story's other parameters through the story-file writer. File writes are kept by the server so that a saved change, a paste, a copy of a story or a new screen can be taken back as long as the file has not changed since (§4.5b).

### 4.5b Taking a file write back

Roadmap M6b. Every file the addon writes (a save, a paste, a copy of a story, a new screen) goes through one function on the server (`node/journal.ts`, `record`), which keeps what the file held before (or that there was no file) and a hash of what it holds right after. The answer to the request carries an `undoId` that the server issued; the manager sends only that id to take the write back (`UNDO_WRITE_REQUEST`), never a path or content.

- **When it is refused.** `undo` puts the file back only while it still holds exactly what the write left (same hash): a file that an editor, the agent or a later save has changed is not touched, and the message says so. The path is checked again as for every write (inside the project, `*.stories.*`, and the same real path as when it was written, so a link that now points elsewhere is not followed). A file that a write created is deleted only if it is still what was written. Writes to one file are taken back from the last one.
- **Limits.** In memory: the last 20 writes, a file of at most 1 MB is kept for undo (a bigger one is written and cannot be undone), 8 MB in all; a restart of the dev server forgets them; what the agent writes is not in it. The manager's list of file changes starts empty in a new page, so a take-back is offered only in the session that made the write.
- **What comes back with it.** The edits a save took in are the story's draft again (they were dropped from the draft because the file held them). The manager keeps its view of a story until the story is drawn again, and that view still holds the saved edits, so the draft would match it and be dropped as saved. A guard on the story keeps the draft until the manager has seen the story file change and come back to what it was before the save (or ten seconds of the story being shown), whichever story the manager is on when the save is taken back. A take-back of a save is refused while the story has edits made since (they would be written over), and edits made while the file is put back are kept. A copy of a story and a new screen are left first (the manager moves to the story it came from) so that it is not on a story whose file goes, and the manager moves back if the server refuses; the edits that moved to the copy go back to the story they came from. A copy or a screen is listed once the manager is on it, so that it cannot be taken back before it is opened.

### 4.6 Creating a screen

"New screen" asks for a title and writes `<dir>/<Name>.stories.tsx` (the directory is that of the story that is open: the manager knows its file, and the server never has to guess from the `stories` globs; the file is always `.tsx`, and a name whose story id exists already is refused by the manager) containing one story with an empty document. The file has no imports of types, so it does not depend on the framework package. The file name and title are validated; an existing file is never overwritten (`wx`).

### 4.7 What was checked about the Storybook runtime

In the preview iframe `window.__STORYBOOK_STORY_STORE__` (and `__STORYBOOK_PREVIEW__.storyStoreValue`) exists, and `loadStory({ storyId })` for a story of another component returns its `component`, `initialArgs` and `argTypes`. Preview annotations exported by the addon (`loaders`) run, and run again on an args update and on a remount. `index.json` has story entries only (`title`, `importPath`, `componentPath`). The static build is checked by the example screen that is committed with M3.

## 5. Tokens

A token is a CSS custom property (`--name`) declared in a stylesheet the preview has loaded.

- **Discovery (preview).** Walk `document.styleSheets`, including `@layer`, `@media` and `@supports` blocks and `@property` registrations; skip sheets the browser will not let us read. Keep the name, every declaration (selector and context), and the value. Resolve the value on the selected element with `getComputedStyle`, so theme switches and aliases (`--a: var(--b)`) are respected.
- **Type.** Decide what a token is (color, length, shadow, font, duration, number) by asking the browser whether the value is valid for a probe property, not by name conventions. A registered `@property` syntax wins.
- **Use.** In the inspector, color, spacing, radius, shadow, font and size fields show a token picker next to the value input. Choosing a token saves `var(--name)`. A value that is already `var(--name)` is shown as the token name with its resolved value and swatch.
- **Not in scope.** Editing a token's own definition (it would change every story). Guessing a token from a raw value (ambiguous when two tokens share a value) is an optional lint (§9).
- **Other sources.** A DTCG `tokens.json` adds descriptions and groups through the optional feature `tokensJson` (done, §9).

## 6. Classes

Implemented in M2; the details and the checks are in [design.md §3.11](design.md#311-classes).

- **Discovery (preview).** Walk the same stylesheets as tokens; for every selector, collect the class names that appear in it (`.btn`, `.btn--primary`, `.u-flex`). Keep up to three example rules per class and group by prefix (`btn`, `u-`). A class has a role: `own` (it styles an element by itself), `container` (it only appears on an ancestor, like a theme class) or `dependent` (it needs another class or a state, like `.btn:hover`).
- **Use on existing stories.** The selected element's classes are listed; adding or removing one is stored in the element's override (`classes: { add, remove }`) and applied to the live element through `classList`, re-applied when the framework re-renders it. Undo restores the exact original `class` attribute. A search box lists classes with the declarations they bring.
- **Use on design pages.** A node has no `className`: classes on a design page are overrides anchored to the node, so this editor works on a page as it is (M3, §4.1).
- **Safety.** A class name must match `^[A-Za-z0-9_!#%*+,./:=@()[\]-]{1,80}$` and hold a letter, a digit or an underscore (widened in M7 from `^[A-Za-z_][A-Za-z0-9_-]{0,79}$`, so that `md:flex` and `w-1/2` are names), checked in the manager, the preview and the server. Names are never put into a selector or a style sheet.
- **Escaped names (done in M7).** Radix Themes' responsive classes (`xs:rt-r-size-1`) are written with an escape in its stylesheet. The scanner decodes escapes and the name rule above admits them; the strict pattern was not kept for files, because a name is only ever written as a string literal: by Storybook's CSF writer into a story file, and as a JSON literal in the exported code (design.md §3.18).

## 7. Structure operations (design pages)

Roadmap M4. Move, reorder, duplicate, wrap, unwrap and rename nodes of a design page; drag in the layers panel and on the canvas; layout presets (Row, Column) and auto-layout buttons on a container. What is built is in [design.md §3.13](design.md#313-structure-operations). The decisions:

1. **Targets are ids, never positions.** An operation says "put node `n5` before `n2`" or "inside `n7`" (`{ parent?, before? }`). The preview, which only knows the DOM, sends ids and one of `before`, `after`, `inside`; it never sends an index, so a page that changed between the pointer and the drop cannot put a node in the wrong place.
2. **One legality rule, inside each operation (`shared/design-ops.ts`).** A parent is the page root or an `element` node that is not void; it is never the node itself or one of its descendants; `component`, `text` and void nodes are never targets of a move from elsewhere (what is put into a component is `children`, which the component may not render; the children a component already has can be put in another order in place, and can be moved out); `before` must be a child of the parent. A caller (panel, drag, a forged event) cannot skip the rule because it is not the caller's.
3. **Every result goes through `sanitizeDesign`,** and the checked copy is what is committed, so the limits (2000 nodes, depth 40, size) hold for a wrap or a duplicate as for an insert.
4. **The feature flag is applied once.** Every document change goes through one function in the store (`changeDocument`), which refuses when `features.design` is off. No operation checks the flag on its own.
5. **Edits follow the node.** Ids do not change on a move, so overrides anchored to a node stay on it. A duplicate copies the node's overrides (and those under it) to the new ids; an unwrap and a delete drop the overrides of what they remove. A node and its overrides change in one commit, so one undo takes both back.
6. **One operation, one history step.**
7. **Auto-layout is overrides.** The container's `display`, `flex-direction` and gaps are overrides on its element (the same path as any style edit), so the token pickers of the inspector work for gap and padding and the document gains no new field.
8. **The canvas draws, the manager decides.** A drag on the canvas only draws a line in the overlay and, on release, sends `DESIGN_MOVE` (ids and a position). The manager validates it like any event from the preview and runs the same operation as the layers panel. The story's DOM is never moved by hand.

Not done: dragging from the palette onto the canvas (items are added by click, into the selected container), snap and alignment guides, multi-select (a wrap takes one node), moving a node into a component's children (what a component was given can be reordered and moved out), `position`-based placement, and "make a variant" (duplicating the story is in the panel already).

## 8. Milestones

Each milestone is one pull request, written, accepted and merged before the next starts. "Acceptance" means the browser flows in `e2e/flows/` pass (new flows are added per milestone), unit tests pass, and the security review in §10 has no open finding.

| # | Milestone | Acceptance (in addition to the shared checks) |
| --- | --- | --- |
| M0 | This plan | Reviewed and merged |
| M1 (done) | **Tokens and feature flags.** Discovery, picker in the inspector, `features` option plumbing (server → manager → preview), token-based example CSS | Tokens from `:root`, themes, `@layer` and `@property` are listed with types and resolved values; choosing a token saves `var(--x)`; switching the theme attribute changes the resolved swatch; a token-typed field rejects values of another type with a hint, not silently |
| M2 (done) | **Classes.** Discovery, add/remove on existing stories, search, preview of declarations | Add and remove survive re-render and reload after saving; invalid names are rejected; undo restores |
| M3 (done) | **Design pages core.** Document, renderer (no wrapper elements, node-anchored overrides), palette from the index, New screen, append-insert, delete, select, save; one history with overrides | A screen is built from three components, saved, reloaded and identical; the document file passes the schema check; hostile documents are rejected |
| M4 (done) | **Structure and layout.** Move, reorder, duplicate, wrap, unwrap, canvas drag and drop, auto-layout controls | Wrap and unwrap are inverse; dragging into a different parent works; undo and redo over every operation |
| M5a (done) | **Text and Controls.** Text routing (document, prop, arg), text and props that follow an arg, `args` and `argTypes` in the saved story | A bound text edited on the canvas changes the Controls panel and the reverse; the saved story file has `args` and `argTypes` |
| M5b (done) | **Props inspector.** Props of a component node edited from its story's `argTypes` | A prop edited in the panel changes the page; undo restores; the value is checked like any document value |
| M6a | **Export.** A design page as a TSX component (nothing is written to disk), copy as HTML | Exported code compiles (`tsc`) and renders the same DOM as the design page; what cannot be exported is listed |
| M6b (done) | **File undo.** Server-side snapshot undo for file writes | Undo of a file write is refused when the file changed; a save taken back leaves the canvas, the Controls panel and the draft in agreement |
| M7 | **OSS design system example.** A second example on a real design system with React components, CSS variables and classes | The whole flow (tokens, classes, compose, export) runs on it; gaps found are fixed or documented |
| M8+ | Optional features (§9), one pull request each | Off by default, on through config, documented |
| M9 (done) | **Sample site.** A third example on shadcn/ui and Tailwind CSS v4, and its static build published on GitHub Pages | The editor's flows run on it (tokens in oklch, the classes that Tailwind writes, props, three design pages, themes, contrast, forced states, viewports); the site opens under a sub-path with every request on one origin; nothing of the build machine is in it; gaps found are fixed or documented |

### Status

Milestones are ticked when they are merged. Each optional feature in §9 is one pull request and is ticked when it is merged, off by default, and documented.

| Item | Status |
| --- | --- |
| M0 plan | done |
| M1 tokens and feature flags | done |
| M2 classes | done |
| M3 design pages core | done: document and renderer without wrapper elements, node-anchored overrides, palette from the index, New screen, insert and delete with one history, save; React only (design.md §3.12) |
| M4 structure and layout | done: move, reorder, duplicate, wrap, unwrap, rename, drag in the layers and on the canvas, Row and Column presets, auto-layout buttons; undo over every operation (design.md §3.13) |
| M5a text and Controls | done: text routing, text and props that follow an arg, args and argTypes in the saved story, `args` feature flag (design.md §3.14) |
| M5b props inspector | done: a field per prop from the story's `argTypes` (select, checkbox, number, text, JSON), props the story does not describe typed by their value, reset, props that follow an arg change the arg (design.md §3.15) |
| M6a export | done: a design page as a TSX component with imports from the story files, edits as `style`, `className` and text, the rest in the notes; copy as HTML (§4.4c, design.md §3.16) |
| M6b file undo | done: the server keeps what each write replaced and takes it back only while the file is as the write left it; a list of file changes in the panel; the draft comes back (§4.5b, design.md §3.17) |
| M7 OSS design system example | done: `examples/radix-themes` (Radix Themes 3.3.0); tokens (3,000, read where the theme wrapper declares them), class names with escapes, props from the story's args, flow 19; portals, component nodes as drop targets and other design systems left (design.md §3.18) |
| M8 `pseudoStates` | done: a States group (`:hover`, `:focus`, `:focus-visible`, `:active`, `:disabled`) forces a state on the selected element by copying the rules that carry it, each right after the original; nothing is saved; flow 20 compares it with the real state on Radix Themes (design.md §3.19) |
| M8 `contrast` | done: a Contrast section checks every text of the story at AA or AAA from computed styles, outlines the ones that fail on the canvas and suggests color tokens that pass; a text it cannot judge (an image or gradient behind it, opacity, a filter or blend mode, a clipped background, something painted over or under it) is counted with its reason and given no ratio; nothing is saved; flow 21 compares the backgrounds it reports with the pixels on Radix Themes (design.md §3.20) |
| M8 `viewports` | done: a toolbar button opens a view that shows the story in up to eight frames of chosen widths side by side, with the `@media` and `@container` width breakpoints read from the style sheets offered as the two widths either side of each switch (fractions and strict comparisons handled, counts of rules shown); nothing is saved; flow 22 checks the list against the style sheets' own text, and that the page really switches at the widths it offers (design.md §3.21) |
| M8 `themeMatrix` | done: a toolbar button opens a view that shows the story as it loads and in each theme the style sheets define (a lone `[data-theme="…"]`-like attribute value or a class such as `.dark` on a rule that sets `color-scheme` or a palette of custom properties), side by side; the theme is put on the frame's page once the story has rendered and kept there, and each frame says whether it differs from the page's own look; rules that wait for the system's color scheme are counted, not shown; nothing is saved; flows 23 (design.md §3.22) |
| M8 `contentStress` | done: a toolbar button opens a view that shows the story as it loads and in five frames whose text is replaced: long, empty, pseudo-localized, CJK, right-to-left; the manager writes only the `data` of the frames' text nodes (no markup, no node added, nothing asked of the preview) and follows the page; nothing is saved and the main preview is never touched; the shell and the frame-holding code are shared with the Themes view; flows 24 (design.md §3.23) |
| M8 `a11yOutline` | done: an Accessibility section reads the story's page once (the story's root, portals in the body, an open modal dialog on its own) and gives four lenses: landmarks, the heading outline, the Tab order and the accessible names (by `dom-accessibility-api`, loaded on the first check); the chosen lens is drawn as labels over the canvas and listed in the panel with findings, and a row selects its element; shadow roots, frames, media controls and image maps are counted and not entered; nothing is saved and the result goes stale when the page changes; flows 25 compare it with Chromium's accessibility tree and with real Tab presses (design.md §3.24) |
| M8 `cvdSimulation` | done: a toolbar control sets protanopia, deuteranopia, tritanopia or achromatopsia and the canvas is shown through a color-matrix filter (the severity 1.0 matrices of Machado et al. 2009, applied to linear light, the color space written on the filter) that the manager puts on the preview's iframe element, so the story's document is not touched and a portal or a fixed element is covered; the pixels of flat swatches are held to worked-out colors, and the contrast section says that it reads the real colors; flows 26 (design.md §3.25); not on a composed Storybook's stories |
| M8 `redlines` | done: a switch in the panel (edit mode, an element selected) draws the distance in CSS px between the selected element and the one under the pointer: the gap of a row, a column or a diagonal (with dashed guides), or the four insets when one is inside the other; boxes that cross draw nothing; the geometry is a pure module, drawn in the overlay outside the story's document, and held to the numbers of a fixture and to the browser's own boxes; flows 27 (design.md §3.26) |
| M8 `tokenLint` | done: a Token lint section reads the rules that apply to the story, its `style` attributes and the override sheet and says per group how many declarations use a token and how many are written out, then lists the written-out values that are the computed value of a token, with the properties, counts and example elements; values are compared as the browser computes them (a scratch element in a shadow root, so no page observer sees its style changes), rules are matched with pseudo-elements and dynamic states taken off, at-rules are judged and the rest counted as not judged, each phase has a time budget and the report is rebuilt field by field in the manager; flows 28 (design.md §3.27) |
| M8 `cssCoverage` | done: a CSS coverage section reads which classes and which tokens of the page's style sheets the screen uses (the whole page: `<html>`, `<body>`, portals; not the editor's own elements) and lists the ones it does not by family, with a percentage per kind; a class is used when an element has it, a token when a rule that applies, a `style` attribute, an SVG presentation attribute, the override sheet, a container or `@supports` condition or `style()` in `if()` reads it, or the value of a used token does (aliases are followed, so an alias nothing reads does not make its target used); everything it cannot ask about (a selector the browser does not take, keyframes, `@page`, `@scope`) counts as in use, and what it cannot read (open shadow roots, a shorthand with `var()` next to a longhand, a sheet from another origin or not loaded, any limit) is counted and makes the report "not complete"; the report is rebuilt field by field in the manager; flows 29, and an independent review that found cases of a used name listed as not used with the report saying it was complete (shorthand with a longhand, shadow roots, escaped names, `@scope`, SVG attributes, `@page`, `@supports`, `if()`, a sheet not loaded yet), all fixed and covered by their own flow (design.md §3.28) |
| M8 `mediaEmulation` | done: a Media section answers the media queries of the page's style sheets that ask `prefers-color-scheme`, `prefers-reduced-motion` or `forced-colors` as chosen, by rewriting the text of each list in the CSSOM (each test of an emulated feature becomes an always-true or always-false test, the browser evaluates the rest); the page's own text is kept, so the readers of the page's queries never see a constant, and is put back on Clear; caps (20,000 lists, 2,000 characters), a text the browser would not take is put back and counted; checks that describe the page (contrast, accessibility, token lint, CSS coverage) are marked out of date when the emulation changes; compared against the browser's own emulation in Chromium; not emulated: script that calls `matchMedia`, `light-dark()`, system colors, form controls, the forced colors palette, shadow roots and other documents; an independent review that found a lost choice on two quick clicks, a sheet switched off by property, stale marks on a no-op ask, a watcher that was never stopped and stale constants at the limit, all fixed and covered (design.md §3.29) |
| M8 `embedStory` | done: a component node can carry `embed: true`, which renders the story's own `render` (at the story's initial args, mapping and `if` conditions applied, with the node's props laid over them) instead of its `component`; a boundary and a key per story keep a failure and the hooks in their node, and the args are one object while nothing changes; not run: the story's decorators, loaders, `play`, `beforeEach` and Storybook's hooks; a new or changed embed is refused with the option off, by the manager and by the server (compared with the file's own document); not written by Copy as component; a story edited in its file is not seen until the preview reloads; an independent review of my own work that found a state that outlived a node id, a new args object on every render, an unnamed refusal and weak assertions, all fixed and covered (design.md §3.30) |
| M8 `webComponents` | done: a story whose meta `component` is a custom element tag (React Storybook only) is a palette component; its node is `{ kind: 'component', story, element: true }`, the document never names a tag, and the page renders the tag with the node's props (a list or an object as a property, `className` as `class`); the element is a container for children and slots (a Slot field, `data-se-holds` for a drop on the canvas); a prop that is a handler under any case, or a member of every element, is refused (by the document and by the preview); an element defined late is waited for 2 s and then made again; "Copy as component" writes the tag and a note; the flag is one rule for two marks, enforced by the manager and by the server (compared with the file's own document); an independent review of my own work found a handler that ran code under another case, props that took the story down, a canvas drop that never went inside, and weak tests; each that could be reproduced was reproduced in a browser before it was fixed (design.md §3.31) |
| M8 `tokensJson` | done: with `features: { tokensJson: true }` the dev server reads a Design Tokens Community Group file (Format Module 2025.10; `tokens.json`, or the file the addon option `tokensFile` names, with `tokensPrefix` in front of the names) at each request, and the token picker shows, for the tokens the page declares, the description, the group (as headings in the order of the file, "Ungrouped" and "Other tokens" for the rest) and the type (a disagreement with the stylesheet's value is a note; the browser's value stays the one that is used); a name is `--` + the path joined with `-`, checked against five files of a published design system; `$value`, `$extensions` and `$deprecated` are not read and `$extends` and a group's `$ref` are counted and not resolved, so it is not the whole format; the read is confined to the project and bounded (an opened handle, no link at the end, at most 2 MB and 6,000 tokens), and an answer that the preview forges is checked again by the manager; an independent review of my own work found headings that misled, tokens written with `$ref` that vanished, a read open to a swapped folder and flow checks that could not fail, and all but four of the fixes are held by a test or a flow check that fails without them (the four are named in design.md §3.32) |
| M8 `htmlSnapshot` | done: with `features: { htmlSnapshot: true }` the Export section gets "Copy as styled HTML" and "Copy as PNG". The preview builds the copy from nothing in a document with no browsing context, writing on each element the computed style of 201 properties that the same tag would not have anyway (sizes as styled), with `::before` and `::after` of string content as spans, form values from the live state, canvases as images, frames and media as empty boxes, and no script, style, link, handler, class or `data-*` attribute; an address is `http(s)`, `mailto`, `tel`, `#` or an image's data URL, and a CSS value that could fetch or run is dropped. The manager checks the answer (`parseSnapshot`), draws the PNG from the text in an image that is an SVG and puts it on the clipboard from inside the click. Nothing is written to disk; a page over 4,000 elements, 1,000,000 characters, 200 levels or 4 s is refused; notes say what was left out (design.md §3.33) |
| M9 sample site | done: `examples/shadcn-ui` (shadcn/ui, Tailwind CSS 4.3.5, 16 components, 52 stories, three design pages, all 15 optional features, a tokens file; flows 35-shadcn-ui, 35-shadcn-snapshot, 35-shadcn-snapshot-reset, 36-shadcn-portals, 37-shadcn-features, 38-shadcn-embed-wc) with little change needed in the editor; the example found two bugs in the styled HTML copy (a border of no width, tags that reset what they inherit), fixed in `preview/snapshot.ts`, and its portals (dialog, popover, select, tooltip, dropdown menu) found two in the contrast check (the texts of a portal were not scanned, and a dialog's scrim made every text of the dialog "cannot be told"), fixed in `preview/contrast.ts`; running the optional features on it found three more in token lint (a lone `::file-selector-button` and the parts of date and number fields in Tailwind's reset were read against the first element, a pseudo-element named `constructor` made the helper write a function into a selector, and what a portal draws was not read), fixed in `shared/rules.ts` and `preview/tokenlint.ts`; its static build is published on GitHub Pages by `scripts/deploy-pages.sh` (flow 35-shadcn-static; docs/pages.md). Running the whole set of flows in WebKit as well as Chromium, and the static site on a phone-sized screen, found five more: a story opened right after "New screen" could fail with `importers[path] is not a function` (the manager listed the file before the preview had it; it now waits, design.md §3.12), the contrast check judged a text on the wrong background when the page and its frame shared a color scheme (§3.20), the open views of the manager lost keyboard focus to the page behind them in WebKit (§3.21), WebKit left a style sheet whose `@import` was still loading out of `document.styleSheets`, so the walk of the page's rules missed it (§3.28), and the PNG of a snapshot had the page in the top left quarter of an image of twice the size in WebKit (§3.33). Adding `radix-ui` moved 53 versions in the lockfile that the Radix example uses (design.md §3.34). Not done: the optional features and saving in a static build (the manager reads the feature list from the dev server), a filter for Tailwind's `--tw-*` tokens, Layers for the content of a portal, publishing from CI (docs/pages.md has a sketch that has not run: the token that pushed to this repository has no `workflow` scope, so a workflow file cannot be pushed) |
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
      features: { tokens: true, pseudoStates: true, contrast: true, viewports: true, themeMatrix: true, contentStress: true, a11yOutline: true, cvdSimulation: true, redlines: true, tokenLint: true, cssCoverage: true, mediaEmulation: true, embedStory: true, webComponents: true, tokensJson: true, htmlSnapshot: true },
    },
  },
];
```

The server resolves and validates the option (unknown names are warned about, not ignored silently) and sends the result to the manager in `ServerInfo`. The manager gates its own UI on it and asks the preview to start a feature's work only when that feature is on (the token and class catalogs are collected on the manager's first request), so code of a feature that is off does nothing.

Optional features that are specific to HTML being what Storybook renders. None of them changes what is saved unless said so:

| Feature | What it does |
| --- | --- |
| `pseudoStates` (done) | Force `:hover`, `:focus`, `:focus-visible`, `:active`, `:disabled` on the selected element, by cloning the matching CSSOM rules under a forcing attribute (each clone sits right after its original, so the cascade is the one a real state has) |
| `viewports` (done) | Show a screen at several widths side by side, with the container-query and media-query breakpoints found in the stylesheets as the widths either side of each switch; at most eight frames, each a full preview; breakpoints read once when the view opens |
| `themeMatrix` (done) | Render a screen in every theme the stylesheets define (`[data-theme="…"]`, `.dark`, `color-scheme`) side by side; at most eight frames, each a full preview; a theme found only under `prefers-color-scheme` is counted and not shown |
| `contrast` (done) | WCAG contrast of every text and background pair from computed styles, with the failing elements outlined and color tokens suggested that make the pair pass (one side changed at a time); a text whose background is not a plain color is reported as "cannot be told", never given a guessed ratio |
| `contentStress` (done) | Replace the text of a screen with long, empty, pseudo-localized, CJK or right-to-left strings in frames of their own, without changing the design or the main preview; only text nodes, at most 50,000 in a frame |
| `a11yOutline` (done) | Landmarks, heading outline, Tab order and accessible names, drawn as labels over the canvas and listed with what is missing or out of order; compared with Chromium's accessibility tree and real Tab presses; shadow roots, frames, media controls and image maps are counted and not entered |
| `cvdSimulation` (done) | Color-vision-deficiency filters on the canvas: protanopia, deuteranopia, tritanopia and achromatopsia through a color-matrix filter on the preview's iframe element, in linear light, held to worked-out colors by flat swatches; the story's document is not touched, the other views show true colors |
| `redlines` (done) | Distances in px between the selected element and the hovered one (a gap, or the four insets of a box inside another), drawn on the canvas; opt-in switch in the panel, geometry unit-tested and drawing held to a fixture's numbers and the browser's boxes |
| `tokenLint` (done) | Written-out values in a screen that equal a token's value, and token coverage per screen; opt-in section in the panel, values compared as computed, rules read with their at-rule conditions, a time budget per phase |
| `cssCoverage` (done) | Which classes and tokens of the design system a screen uses and which it never does; opt-in section in the panel, a name is listed as not used only when everything that could use it was read, what cannot be read is counted and the report says it is not complete |
| `mediaEmulation` (done) | Emulate `prefers-reduced-motion`, `prefers-color-scheme` and `forced-colors` by rewriting the text of the matching media queries in the CSSOM; opt-in section in the panel, the page's own text is kept and put back |
| `embedStory` (done) | Embed an existing story (with its own `render`) as a block in a design page |
| `webComponents` (done) | A story whose `component` is a custom element tag is a palette component, with its props, its slots and an export that writes the tag; custom elements in a React Storybook only |
| `tokensJson` (done) | Read a DTCG `tokens.json` to add descriptions, types and groups to the discovered tokens; opt-in, the dev server reads one file inside the project and the picker shows what it says, the browser's values stay the ones used |
| `htmlSnapshot` (done) | Copy the canvas as static HTML with the computed styles that matter, or as a PNG; opt-in, nothing is written to disk, the copy is built from a list in an inert document, and what could run or load is left out and counted |
| `agent` | The AI agent that exists today (already opt-in) |

Order of work for these is by usefulness to a design-system user: `pseudoStates` (done), `contrast` (done), `viewports` (done), `themeMatrix` (done), `contentStress` (done), `a11yOutline` (done), `cvdSimulation` (done), `redlines` (done), `tokenLint` (done), `cssCoverage` (done), `mediaEmulation` (done), `embedStory` (done), `webComponents` (done), `tokensJson` (done), `htmlSnapshot` (done).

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

- `tag` is from an allowlist of 29 layout and text-level tags (`div`, `section`, `article`, `header`, `footer`, `main`, `nav`, `aside`, `ul`, `ol`, `li`, `p`, `span`, `h1`–`h6`, `a`, `img`, `hr`, `br`, `strong`, `em`, `small`, `figure`, `figcaption`, `blockquote`). No `script`, `style`, `link`, `iframe`, `object`, `embed`, `base`, `form`, `meta`, `svg`, or custom elements.
- Attributes: `href` (on `a`), `src` and `alt` (on `img`), `title`, `role`, `aria-label`, at most 500 characters and no control characters; no `on*`, no `style`, no `class`. `href` and `src` must be `http(s)://`, `#…`, or a path with no scheme (and no `//`, no backslash). More attributes arrive with the milestone that needs them, one at a time.
- Component props are plain data (as in component paste). Props named `dangerouslySetInnerHTML`, `srcDoc`, `__proto__`, `constructor`, `prototype`, `data-se-…`, an event handler (`on` and a capital letter, or any string under a name starting with `on`) are rejected at any depth, and `ref`, `key` and `style` in the props object itself (inside data they are data), and a string that a browser would read as a `javascript:`, `vbscript:` or non-image `data:` URL (tabs and line breaks dropped, leading controls trimmed) is rejected in any prop. Depth is at most 8 and the JSON at most 10,000 characters.
- Text is always rendered as text. `dangerouslySetInnerHTML` is never used by the addon.
- A node has no `style` or `className`. Visual edits are overrides, whose values go through `styleEntries` (no `url()`, no `@`, no `{}`) and whose class names match the pattern in §6; an override on a design page is anchored to a node id, and an id that matches no node matches nothing.
- `story` must be a story id (`^[a-z0-9][a-z0-9-]*--[a-z0-9][a-z0-9-]*$`, 200 characters at most). A story that is not in the index shows a placeholder; the index is not consulted on the server (it has no access to it), so the check there is the shape.

**Acceptance review.** At the end of each milestone, a security pass checks every new event, file write, parser and renderer against the lists above, with hostile inputs run against the server handlers directly (not only through the GUI). Findings are fixed before the merge or recorded in the pull request with a reason.

## 11. Working agreement

- One branch and one pull request per milestone. The pull request description states what was checked and what was not.
- There is no CI in the repository, so checks are run locally and listed in the pull request: `npm run typecheck`, `npm test`, `npx prettier --check`, `npm run build-storybook -w example-react-vite`, the browser flows in `e2e/flows/`, and the Japanese-character scan (the repository is English only).
- No force pushes. The real AI agent is never run during verification.
- A change to a core behaviour updates `docs/design.md` (what exists) in the same pull request.
