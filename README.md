# story-editical-ui

A PoC of `storybook-addon-story-editor`, an addon for editing Storybook stories from a GUI.
See [docs/design.md](docs/design.md) for the design and verification results, and [docs/roadmap.md](docs/roadmap.md) for where the project is going (a design tool built from a design system's components, classes and tokens).

## Running it

```sh
npm install
npm run storybook         # http://127.0.0.1:6006 (a small hand-written design system)
npm run storybook:radix   # http://127.0.0.1:6007 (Radix Themes, a design system from npm)
npm test
npm run typecheck
```

Tested with Node.js 26.14.0 and npm 11.21.3.

## Usage

Open the **Story Editor** panel (the example puts it on the right).

| Goal | How |
| --- | --- |
| Duplicate a story | In "Duplicate story", confirm the export name and click "Duplicate and add" |
| Edit on screen | Enter edit mode with "✎ Edit" in the toolbar and click an element in the preview to select it (Esc deselects; Esc again exits) |
| Resize | Drag the handles on the right, bottom, and bottom-right of the selected element |
| Change text | Double-click the element to edit it in place (Enter commits, Esc cancels). The panel's text field also works (only for elements without child elements) |
| Select a hard-to-pick element | Pick it from "Layers" in the panel. Hidden elements can also be selected there and restored |
| Delete an element | Select it and press the Delete key, or use "Delete element" in the panel |
| Undo / redo | The "Undo" / "Redo" buttons in the panel, or Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z |
| Change layout, color, size, spacing | Enter values in "Properties" in the panel (a length given as just a number is px, colors can also be picked with the color button, ↑↓ keys increment). For properties not listed, use "Add CSS" |
| Use a design token | Next to a color, spacing, radius, shadow or font field, click the ◆ button and pick a token. It saves `var(--name)`, so the value follows theme changes. Only tokens of the right type are listed (see [Tokens](docs/design.md#310-design-tokens)) |
| Add or remove CSS classes | Select an element and use "Classes" in the panel: click × on a class to take it away (↺ restores it), or "+ Add class" to search the classes found in the page's stylesheets (or type a name; names such as `md:flex`, `w-1/2` and `sm:rt-r-size-2` work, escapes in the stylesheet are read as the name in the `class` attribute). The canvas follows, undo restores the exact original `class` attribute, and saving writes `classes: { add, remove }` (see [Classes](docs/design.md#311-classes)) |
| Build a screen from the design system | Use "New screen" in the panel to start a design page next to the open story, then add stories of your design system ("+ Primary") and elements into the page, select and delete them, and save. The page is a document in `parameters.storyEditor.design`; every component keeps its own markup (see [Design pages](docs/design.md#312-design-pages)) |
| Arrange a page | On a design page, select a layer: Up and Down, Duplicate, Wrap in a container, Unwrap and a name are in the panel; "Row" and "Column" lay a container out (gaps and padding take tokens). Drag layers in the panel, or drag a node on the canvas in edit mode: a line shows where it lands (Escape cancels). Every step can be undone, and a node keeps its edits when it moves or is duplicated (see [Structure operations](docs/design.md#313-structure-operations)) |
| Edit text through the story's args | In edit mode, double-click a text that is an arg's value (a button's `children`, a card's `name`): the edit goes to the arg, so the Controls panel shows it, and "Save to this story" writes it to the story's `args`. On a design page, select a layer and use "Controls links" to make its text or a string, number or boolean prop follow an arg (a field appears in Controls after a save, with a control written to `argTypes`). Turn off with `features: { args: false }` |
| Take a file write back | The "File changes" section lists the files the addon wrote in this session (a save, a pasted component, a copy of a story, a new screen). "Take back" puts the file as it was, as long as it still holds what the write left; the edits of a saved story come back as its draft, and a copy or a new screen is deleted. The server forgets them when it restarts, and what the agent writes is not covered; after a copy that took edits along was taken back, a later paste in the same dev-server session was seen to reload the preview (restart the dev server to clear it) (see [Taking a write back](docs/design.md#317-taking-a-file-write-back)) |
| Export | On a design page, "Copy as component (TSX)" gives a React component that renders what the page renders: elements, components (imported the way their story files import them) with the props the page shows, and the layout and class edits of its elements. Edits it cannot put in code are listed next to it. "Copy as HTML" gives the markup of any story's canvas without the editor's marks. Nothing is written to a file (see [Export](docs/design.md#316-export)) |
| Edit a component's props | On a design page, select a component: the "Props" group has a field for each prop its story describes in `argTypes` (a select for a list of choices, a checkbox, a number, text, JSON for a list or an object), and for the props the node has that the story does not describe, and for the args the story gives when it has no `argTypes` (a component from a package has none), typed by their value. "Reset" takes a prop off, so the component's own default applies. A prop that follows an arg changes the arg (see [Props inspector](docs/design.md#315-props-inspector)) |
| See a state without the pointer or the keyboard (optional) | Turn on `features: { pseudoStates: true }` (the Radix example does). Select an element and use "States" in the panel: `:hover`, `:focus`, `:focus-visible`, `:active` and `:disabled` are forced on it, so its look in that state can be seen and checked while it stays selected in edit mode. Nothing is saved or exported. What it cannot show: [docs/design.md §3.19](docs/design.md#319-forcing-pseudo-class-states-pseudostates) |
| See the story at several widths (optional) | Turn on `features: { viewports: true }` (the Radix example does). The "Viewports" button in the toolbar opens a view with the story in up to eight frames of chosen widths side by side (presets, a width of your own, scaled to fit). The `@media` and `@container` width breakpoints found in the style sheets are listed, each as the two widths either side of the switch, so the layout can be seen on both sides of it. Nothing is saved. Each frame is a full preview of the story, and values changed in Controls are not applied in the frames. [docs/design.md §3.21](docs/design.md#321-the-story-at-several-widths-viewports) |
| See the distances between two elements (optional) | Turn on `features: { redlines: true }` (the Radix example does). In edit mode, with an element selected, the panel has a "Show distances" switch; with it on, pointing at another element (or at its row in the Layers list) draws the gap in px between the two: across a row, down a column, or both across and down for a diagonal (dashed guides show what the line is measured to), or the four insets when one is inside the other. Two boxes that cross, or one that sticks out of the other, show nothing. It is drawn over the canvas and never in the story's document, not saved, and off after a reload; the size and name labels are hidden while it is drawn. The numbers are the page's CSS px (a transform counts as it looks). Drawn for the pointer only: no keyboard use. [docs/design.md §3.26](docs/design.md#326-the-distances-between-the-selected-element-and-the-one-under-the-pointer-redlines) |
| See which values are tokens and which are written out (optional) | Turn on `features: { tokenLint: true }` (the Radix example does). The "Token lint" section has a "Check tokens" button. It reads the style rules that apply to the story, its `style` attributes and the overrides made with this tool, and says per group how many declarations use a token (`var(--x)`) and how many are written out, then lists the written-out values that are the very value of a token (`#12ab34` = `--green-9`, `13px` = `--space-3`) with the properties, how many declarations and up to three elements to select. Values are compared as the browser computes them, so two spellings of one value are one value. It is a reading: nothing is saved, and the result goes stale when the page changes. What it does not count (relative lengths, keywords, rules of `:root` and `body`, `@container`) and its limits: [docs/design.md §3.27](docs/design.md#327-which-values-are-tokens-and-which-are-written-out-tokenlint) |
| See which classes and tokens a screen uses (optional) | Turn on `features: { cssCoverage: true }` (the Radix example does). The "CSS coverage" section has a "Check coverage" button. It reads which classes and which tokens (custom properties) of the page's style sheets the screen uses, the whole page including `<html>`, `<body>` and portals, and lists the ones it does not use by family ("rt: 6 of 612 used"), with a percentage for each kind. A class is used when an element has it; a token is used when a rule that applies, a `style` attribute, an SVG attribute or the override sheet reads it with `var()`, or when the value of a token that is used reads it (an alias nothing reads does not make its target used). It is a reading of the page as it is now: a rule for another theme, a closed dialog or a state that is off is not counted, so check again after changing the story. A shadow root, a style sheet that is not loaded or from another origin, and a shorthand with `var()` next to one of its longhands cannot be read: the section counts them and says "Not complete" instead of listing names that may be in use. Nothing is saved, and the result goes stale when the page changes. Its limits: [docs/design.md §3.28](docs/design.md#328-which-classes-and-tokens-a-screen-uses-csscoverage) |
| See the screen as a user with other preferences would (optional) | Turn on `features: { mediaEmulation: true }` (the Radix example does). The "Media" section has three rows: color scheme (Light, Dark), motion (No preference, Reduce) and forced colors (None, Active), each with "Browser" for what the browser has. A choice answers the media queries of the page's style sheets that ask `prefers-color-scheme`, `prefers-reduced-motion` or `forced-colors` as chosen, so the canvas shows the screen as that user would see it, and the section says how many queries of the page ask about each. It rewrites the text of the media queries in the browser's own model of the style sheets (no node or attribute is added), keeps the text the page wrote, and puts it back on "Clear". A script that calls `matchMedia`, `light-dark()`, system colors, form controls and the forced colors palette are not changed, and a style sheet that cannot be read is counted. Nothing is saved, and it ends when the preview reloads. Its limits: [docs/design.md §3.29](docs/design.md#329-the-screen-with-another-preference-mediaemulation) |
| See the canvas with a color-vision deficiency (optional) | Turn on `features: { cvdSimulation: true }` (the Radix example does). The toolbar gets a "Color vision simulation" select: Normal vision, Protanopia, Deuteranopia, Tritanopia or Achromatopsia. The canvas is shown through a color-matrix filter that the manager puts on the preview's iframe, so the story itself is not touched and nothing simulated reaches an edit, a draft or an export. The side by side, widths, themes and content views, and the contrast check, use the true colors. It is a view: not saved, and it ends on a reload or when the toolbar leaves the story view. It models three dichromacies and no color at all, not the milder forms, and DevTools' own emulation gives other colors for saturated hues. A color picked from the canvas with the browser's eyedropper is the simulated one, and a story of a composed Storybook has no control. [docs/design.md §3.25](docs/design.md#325-the-canvas-as-a-person-with-a-color-vision-deficiency-would-see-it-cvdsimulation) |
| Check landmarks, headings, Tab order and names (optional) | Turn on `features: { a11yOutline: true }` (the Radix example does). The "Accessibility" section reads the story's page once and gives four lenses: landmarks, the heading outline, the Tab order and the accessible names. The lens you choose is drawn over the canvas (a label on each element) and listed in the panel with what is missing or out of order (no `main`, a skipped heading level, a positive `tabindex`, a control with no name); a row selects its element. Nothing is saved, and the result goes stale when the page changes. Shadow roots, frames, media controls and image maps are counted and not entered, and names are worked out by the `dom-accessibility-api` library, loaded on the first check. A list of what looks wrong by the rules of HTML-AAM and ARIA, not an audit. [docs/design.md §3.24](docs/design.md#324-landmarks-headings-tab-order-and-names-a11youtline) |
| See the story with long, empty or foreign text (optional) | Turn on `features: { contentStress: true }` (the Radix example does). The "Content" button in the toolbar opens a view with the story as it loads and in five frames whose text is replaced: long, empty, pseudo-localized, CJK and right-to-left. Only the text of the frames changes (nothing is saved, and the story's own preview is not touched), so a title that wraps, a button that has no label or a layout that cannot take a longer word can be seen. Text only: a placeholder, an attribute or a text in a shadow root is not replaced, and right-to-left is Arabic letters, not a mirrored layout. [docs/design.md §3.23](docs/design.md#323-the-story-with-stressed-text-contentstress) |
| See the story in every theme (optional) | Turn on `features: { themeMatrix: true }` (the Radix example does). The "Themes" button in the toolbar opens a view with the story as it loads and in each theme the style sheets define (a value of an attribute such as `data-theme`, or a class such as `.dark`), side by side. The theme is put on the page of each frame once the story has rendered, and each frame says whether it differs from the page's own look. Rules that wait for the system's color scheme (`prefers-color-scheme`) are counted and cannot be shown. Nothing is saved. [docs/design.md §3.22](docs/design.md#322-the-story-in-every-theme-themematrix) |
| Check the contrast of the texts (optional) | Turn on `features: { contrast: true }` (the Radix example does). The "Contrast" section checks every text of the story at WCAG AA or AAA from the computed colors: the ones that fail are outlined on the canvas and listed with their ratio, and a color token that would pass can be applied with one click (an ordinary edit, saved only when you save). A text over an image or gradient, under an opacity, a filter or a blend mode, or with something painted over or under it is counted as "cannot be told" with the reason, never given a guessed ratio. [docs/design.md §3.20](docs/design.md#320-contrast-of-the-storys-texts-contrast) |
| Try it on a design system from npm | `npm run storybook:radix` starts a second example that uses [Radix Themes](https://www.radix-ui.com/themes) as it comes from the package: its 1,200 tokens, its classes (the breakpoint ones too), and its components on a design page, with `Callout.Root` and `Callout.Text` as parts of one component. What it showed and what it still cannot do: [docs/design.md §3.18](docs/design.md#318-a-second-example-on-a-design-system-from-npm-radix-themes) |
| Copy a component to another story | In edit mode, select an element, click "Copy component" (or press Cmd/Ctrl+C), open another story, and click "Paste into this story" (or press Cmd/Ctrl+V). The component is added after what that story renders, and the story file is rewritten (dev server only) |
| Save edits | "Save to this story" (writes to `parameters.storyEditor` in the story file) |
| Ask the AI | Write an instruction and click "Run". If an element is selected, its location is passed too |
| Apply edits to the source | "Apply edits to source" |
| Compare two stories | "Compare" in the toolbar |

Changes to deletion, text, style, spacing, and size are per-story overrides on the preview, and the component source does not change.
Reflecting them into args, Props, or the component source is planned as a separate feature (section 8 of [docs/design.md](docs/design.md)).
A text override stops being applied when the original text changes (details in section 3.7 of [docs/design.md](docs/design.md)).

## Configuration

```ts
// .storybook/main.ts
addons: [
  {
    name: 'storybook-addon-story-editor',
    options: {
      // Disabled by default. true uses Claude Code (the `claude` command)
      agent: true,
      // To use another CLI: { command: 'my-agent', args: [], timeoutMs: 600000 }
      // To stop embedding JSX locations
      // sourceStamp: false,
      // Core features (tokens, classes, design, args) are on by default and can be switched off. Optional
      // features are off until listed here (pseudoStates: force :hover, :focus, … on the selected element;
      // contrast: WCAG contrast of the story's texts; viewports: the story at several widths side by side; themeMatrix: the story in every theme; contentStress: the story with long, empty, pseudo-localized, CJK or right-to-left text; a11yOutline: landmarks, headings, Tab order and names of the page; cvdSimulation: the canvas as a person with a color-vision deficiency would see it; redlines: the distances between the selected element and the hovered one; tokenLint: which values are tokens and which are written out; cssCoverage: which classes and tokens of the page's stylesheets a screen uses; mediaEmulation: the screen as a user with dark mode, reduced motion or forced colors sees it).
      // features: { tokens: false, classes: false, design: false, args: false, pseudoStates: true, contrast: true, viewports: true, themeMatrix: true, contentStress: true, a11yOutline: true, cvdSimulation: true, redlines: true, tokenLint: true, cssCoverage: true, mediaEmulation: true },
    },
  },
],
```

> **Note**: Storybook checks the `Origin` and a per-session token when the manager connects to the dev server, which is what stops other web pages from using this addon's file writes.
> Do not set `core.allowedHosts: true`, which turns that check off.

> **Note**: When `agent` is enabled, anyone who can open the dev server's page can run an agent that rewrites files.
> Start it with `storybook dev --host 127.0.0.1`. The example is disabled by default and is enabled
> only when an environment variable is set, as in `STORY_EDITOR_AGENT=claude npm run storybook`.
> When enabled, "Run" in the panel starts `claude` with file edits allowed without confirmation.

## Structure

```
packages/addon/      The addon itself (manager / preview / preset) and tests
examples/react-vite/ A Storybook for manual verification (a small hand-written design system)
examples/radix-themes/ A second Storybook on a real design system from npm (Radix Themes)
docs/design.md       Investigation, design, and verification results
docs/roadmap.md      Plan, specification of the next features, security rules
e2e/flows/           Browser interaction scripts for verification (for Playwright MCP's `browser_run_code_unsafe`)
```
