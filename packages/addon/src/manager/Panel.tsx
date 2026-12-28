import React, { useEffect, useMemo, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { styled } from 'storybook/theming/emotion';
import { addons, useParameter, useStorybookApi, useStorybookState } from 'storybook/manager-api';
import { componentToJsx } from '../shared/component.ts';
import { parseDesign } from '../shared/design.ts';
import {
  type Draft,
  isSafeCssValue,
  isStyleName,
  normalizeOverrides,
  normalizeValue,
  sameDraft,
  toCamelCase,
  toKebabCase,
  withoutStrayDesign,
} from '../shared/overrides.ts';
import {
  type DuplicateResult,
  type EditPatch,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  MAX_TEXT_LENGTH,
  PARAM_KEY,
  type SaveResult,
  type ServerInfo,
  STYLE_PROPERTIES,
  STYLE_PROPERTY_DEFS,
  type StoryEditorParameters,
  type StylePropertyDef,
} from '../shared/protocol.ts';
import { APPLY_INSTRUCTION, buildPrompt, describeOverride } from '../shared/prompt.ts';
import { ClassEditor } from './ClassEditor.tsx';
import { PseudoStates } from './PseudoStates.tsx';
import { Redlines } from './Redlines.tsx';
import { openCompare } from './Compare.tsx';
import { DesignSection } from './DesignSection.tsx';
import { A11ySection } from './A11ySection.tsx';
import { ContrastSection } from './ContrastSection.tsx';
import { CssCoverageSection } from './CssCoverageSection.tsx';
import { MediaSection } from './MediaSection.tsx';
import { TokenLintSection } from './TokenLintSection.tsx';
import { ExportSection } from './ExportSection.tsx';
import { FileChangesSection } from './FileChangesSection.tsx';
import { TokenPicker, useTokenResolver } from './TokenPicker.tsx';
import {
  argsSavedIn,
  argsOf,
  argsToSave,
  checkRestoreGuard,
  clearClip,
  copyComponent,
  createId,
  discardDraft,
  editElement,
  fileFingerprint,
  getState,
  initialArgsOf,
  pasteClip,
  redo,
  rememberWrite,
  removeDraftArg,
  releaseRestoreGuard,
  removeOverride,
  request,
  RESTORE_GUARD_MS,
  resetHistory,
  selectionTarget,
  setEditMode,
  setState,
  undo,
  useStore,
  waitUntil,
  writeDraft,
} from './store.ts';
import {
  Code,
  Columns,
  Details,
  Grid,
  Input,
  Log,
  Note,
  Row,
  Section,
  TextArea,
  ValueInput,
} from './ui.tsx';

interface Story {
  id: string;
  title: string;
  name: string;
  importPath: string;
  prepared?: boolean;
}

type Status = { text: string; tone?: 'error' } | undefined;

export function Panel() {
  const api = useStorybookApi();
  const { storyId } = useStorybookState();
  const entry = api.getData(storyId) as (Story & { type: string }) | undefined;
  if (entry?.type !== 'story') return <Note style={{ padding: 12 }}>Select a story</Note>;
  return <Editor key={entry.id} story={entry} />;
}

function Editor({ story }: { story: Story }) {
  const parameters = useParameter<StoryEditorParameters>(PARAM_KEY, {});
  const saved = parameters?.overrides ?? [];
  const savedDesign = useMemo(() => parseDesign(parameters?.design), [parameters?.design]);
  const storedDraft = useStore((s) => s.drafts[story.id]);
  const draft = useMemo(
    () => withoutStrayDesign(storedDraft, savedDesign),
    [storedDraft, savedDesign],
  );
  const selection = useStore((s) => (s.selection?.storyId === story.id ? s.selection : undefined));
  const overrides = draft?.overrides ?? saved;
  const [server, setServer] = useState<ServerInfo | null>();

  // Once the saved edits reach the story's parameters (and its args), the draft has done its job
  // (the args as plain values: the raw ones can hold what JSON cannot write)
  const storyArgs = JSON.stringify([initialArgsOf(story.id), argsOf(story.id)]);
  const argsOn = useStore((s) => s.features.args);
  const contrastOn = useStore((s) => s.featuresKnown && s.features.contrast);
  const a11yOn = useStore((s) => s.featuresKnown && s.features.a11yOutline);
  const tokenLintOn = useStore((s) => s.featuresKnown && s.features.tokenLint);
  const cssCoverageOn = useStore((s) => s.featuresKnown && s.features.cssCoverage);
  const mediaOn = useStore((s) => s.featuresKnown && s.features.mediaEmulation);
  // A draft that came back with a take-back is kept while the manager still sees the file as it
  // was written: it would match it, and be dropped as saved. The guard goes once the manager has
  // read the old file, or after a while
  const guard = useStore((s) => s.restoreGuards[story.id]);
  const fingerprint = fileFingerprint(story.id);
  useEffect(() => {
    if (!guard) return;
    checkRestoreGuard(story.id, fingerprint);
    const timer = setTimeout(() => releaseRestoreGuard(story.id), RESTORE_GUARD_MS);
    return () => clearTimeout(timer);
  }, [guard, fingerprint]);
  useEffect(() => {
    if (!draft || !story.prepared || guard) return;
    const stored: Draft = { overrides: saved, design: savedDesign };
    if (
      sameDraft(draft, {
        ...stored,
        ...(draft.args
          ? {
              args: argsSavedIn(initialArgsOf(story.id), argsOf(story.id), draft.args, argsOn),
            }
          : {}),
      })
    ) {
      writeDraft(story.id, null);
    }
  }, [draft, saved, savedDesign, story.prepared, storyArgs, argsOn, guard]);

  useEffect(() => {
    request<ServerInfo>(EVENTS.SERVER_INFO_REQUEST, {}, 5000).then(
      (info) => {
        setServer(info);
        // Keep a running agent cancellable even after the manager is reloaded
        const { agent } = getState();
        if (info.agent.running && agent.jobId !== info.agent.running) {
          setState({ agent: { jobId: info.agent.running, running: true, lines: [] } });
        }
      },
      () => setServer(null),
    );
  }, []);

  return (
    <>
      {server === null && (
        <Note tone="warning" style={{ padding: 12 }}>
          Saving to files and the AI agent are available only with storybook dev
        </Note>
      )}
      <Columns>
        <PartsSection story={story} saved={saved} overrides={overrides} selection={selection} />
        <ClipboardSection server={server} />
        <DesignSection
          story={story}
          design={draft?.design ?? savedDesign}
          selection={selection}
          serverAvailable={server !== null}
        />
        <ExportSection
          key={story.id}
          story={story}
          isDesignPage={(draft?.design ?? savedDesign) !== undefined}
          serverAvailable={server !== null}
        />
        {contrastOn && <ContrastSection story={story} />}
        {tokenLintOn && <TokenLintSection story={story} />}
        {cssCoverageOn && <CssCoverageSection story={story} />}
        {mediaOn && <MediaSection />}
        {a11yOn && <A11ySection story={story} />}
        <ChangesSection story={story} draft={draft} overrides={overrides} />
        <FileChangesSection />
        <StorySection story={story} draft={draft} />
        <AgentSection story={story} overrides={overrides} selection={selection} server={server} />
      </Columns>
    </>
  );
}

/** Suggests an unused `...Copy` name for the same component. */
function suggestName(storyId: string, existingIds: string[]) {
  const [component, slug = 'story'] = storyId.split('--');
  const pascal = slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  const flatten = (value: string) => value.replaceAll('-', '').toLowerCase();
  const taken = new Set(
    existingIds
      .filter((id) => id.split('--')[0] === component)
      .map((id) => flatten(id.split('--')[1] ?? '')),
  );
  let name = `${pascal}Copy`;
  for (let n = 2; taken.has(flatten(name)); n++) name = `${pascal}Copy${n}`;
  return name;
}

function StorySection({ story, draft }: { story: Story; draft?: Draft }) {
  const api = useStorybookApi();
  const [name, setName] = useState(() =>
    suggestName(story.id, Object.keys(api.getIndex()?.entries ?? {})),
  );
  const [carry, setCarry] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>();

  const duplicate = async () => {
    setBusy(true);
    setStatus(undefined);
    try {
      const overrides = draft && carry ? normalizeOverrides(draft.overrides) : undefined;
      const { newStoryId, undoId } = await request<DuplicateResult>(EVENTS.DUPLICATE_REQUEST, {
        storyId: story.id,
        importPath: story.importPath,
        newName: name.trim(),
        overrides,
        design: draft && carry ? draft.design : undefined,
        args: draft && carry ? argsToSave(story.id, draft) : undefined,
      });
      if (overrides) {
        writeDraft(story.id, null);
        resetHistory(story.id);
      }
      setState({ lastCopy: { source: story.id, copy: newStoryId } });
      try {
        await waitUntil(() => Boolean(api.getData(newStoryId)));
        api.selectStory(newStoryId);
      } finally {
        // Listed once the manager is on the copy (or has failed to get there): a take-back in
        // between would remove a story that the manager is about to open
        rememberWrite({
          undoId,
          label: `Added the story ${name.trim()}`,
          file: story.importPath,
          // The edits that moved to the copy are this story's again if the copy goes
          ...(draft && overrides ? { restore: { storyId: story.id, draft } } : {}),
          created: { storyId: newStoryId, returnTo: story.id },
        });
      }
    } catch (error) {
      setStatus({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <h3>Duplicate story</h3>
      <Note>{story.importPath}</Note>
      <Row>
        <Input
          aria-label="Export name of the new story"
          value={name}
          onChange={(event) => setName(event.target.value)}
          style={{ flex: 1 }}
        />
        <Button size="small" ariaLabel={false} disabled={busy || !name.trim()} onClick={duplicate}>
          Duplicate and add
        </Button>
      </Row>
      {draft && (
        <label>
          <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
          Move unsaved edits to the copy
        </label>
      )}
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          onClick={() => openCompare(story.id, Object.values(api.getIndex()?.entries ?? {}))}
        >
          Open side-by-side comparison
        </Button>
      </Row>
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </Section>
  );
}

/** Components copied from one story and pasted into another. */
function ClipboardSection({ server }: { server?: ServerInfo | null }) {
  const clip = useStore((s) => s.clip);
  const paste = useStore((s) => s.paste);

  return (
    <Section>
      <h3>Component clipboard</h3>
      {clip ? (
        <>
          <Log>{componentToJsx(clip)}</Log>
          <Note>{clip.file}</Note>
          {clip.omitted.length > 0 && (
            <Note tone="warning">
              Not copied (cannot be written as source): {clip.omitted.join(', ')}
            </Note>
          )}
          <Row>
            <Button
              size="small"
              ariaLabel={false}
              disabled={!server || paste.running}
              onClick={() => void pasteClip()}
            >
              Paste into this story
            </Button>
            <Button size="small" ariaLabel={false} variant="outline" onClick={clearClip}>
              Clear clipboard
            </Button>
          </Row>
          <Note>
            The component is added after what this story renders, and the story file is rewritten
            (the story gets its own render function). Ctrl/Cmd+V does the same in edit mode.
          </Note>
        </>
      ) : (
        <Note>
          In edit mode, select an element and use "Copy component" (or Ctrl/Cmd+C) to copy the React
          component that renders it. Then open another story and paste it there.
        </Note>
      )}
      {server === null && <Note tone="warning">Pasting requires storybook dev</Note>}
      {paste.status && <Note tone={paste.status.tone}>{paste.status.text}</Note>}
    </Section>
  );
}

const GROUPS: { title: string; group: StylePropertyDef['group']; columns: number }[] = [
  { title: 'Layout', group: 'layout', columns: 2 },
  { title: 'Size', group: 'size', columns: 2 },
  { title: 'Margin', group: 'margin', columns: 4 },
  { title: 'Padding', group: 'padding', columns: 4 },
  { title: 'Text', group: 'text', columns: 2 },
  { title: 'Background & border', group: 'box', columns: 2 },
  { title: 'Effects', group: 'effects', columns: 2 },
];

/** Step for the Up/Down arrow keys: 1px for lengths, per-property for numbers. Colors and keywords have no step. */
const STEPS: Record<string, number> = { opacity: 0.1, lineHeight: 0.1, fontWeight: 100 };
const stepOf = (def: StylePropertyDef) =>
  def.kind === 'length' ? 1 : def.kind === 'number' ? (STEPS[def.name] ?? 1) : undefined;

/**
 * Lets through only values the browser can parse and that are safe to save, so partial input
 * (such as `#c9`) never ends up in a draft or the story file.
 */
const isValidStyle = (property: string) => (value: string) =>
  value.trim() === '' ||
  (isSafeCssValue(normalizeValue(property, value)) &&
    CSS.supports(toKebabCase(property), normalizeValue(property, value)));

/** Write properties that are not in the table, like "Add property" in DevTools. */
function CustomCss(props: {
  style: Record<string, string> | undefined;
  selector: string;
  onChange: (property: string, value: string) => void;
}) {
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const property = toCamelCase(name);
  const nameValid = isStyleName(property) && CSS.supports(toKebabCase(property), 'initial');
  const valueValid = value.trim() !== '' && isValidStyle(property)(value);
  const custom = Object.keys(props.style ?? {}).filter(
    (key) => !(STYLE_PROPERTIES as string[]).includes(key),
  );
  const add = () => {
    if (!nameValid || !valueValid) return;
    props.onChange(property, value);
    setName('');
    setValue('');
  };

  return (
    <div>
      <Note>Added CSS</Note>
      <Grid columns={1}>
        {custom.map((key) => (
          <Row key={`${props.selector} ${key}`}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <ValueInput
                label={toKebabCase(key)}
                name={toKebabCase(key)}
                value={props.style?.[key] ?? ''}
                placeholder=""
                trailing={
                  <TokenPicker
                    property={key}
                    value={props.style?.[key] ?? ''}
                    onPick={(next) => props.onChange(key, next)}
                  />
                }
                validate={isValidStyle(key)}
                onChange={(next) => props.onChange(key, next)}
              />
            </div>
            <Button
              size="small"
              variant="ghost"
              ariaLabel={`Remove ${toKebabCase(key)}`}
              onClick={() => props.onChange(key, '')}
            >
              ✕
            </Button>
          </Row>
        ))}
        <Row>
          <Input
            aria-label="CSS property name to add"
            aria-invalid={(name !== '' && !nameValid) || undefined}
            placeholder="e.g. gap"
            value={name}
            onChange={(event) => setName(event.target.value)}
            style={{ flex: 1 }}
          />
          <Input
            aria-label="CSS value to add"
            aria-invalid={(value !== '' && !valueValid) || undefined}
            placeholder="e.g. 8px"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && add()}
            style={{ flex: 1 }}
          />
          <TokenPicker
            property={nameValid ? property : ''}
            value={value}
            onPick={(next) => isValidStyle(property)(next) && setValue(next)}
          />
          <Button
            size="small"
            ariaLabel="Add CSS"
            disabled={!nameValid || !valueValid}
            onClick={add}
          >
            Add
          </Button>
        </Row>
      </Grid>
    </div>
  );
}

function PartsSection(props: {
  story: Story;
  saved: ElementOverride[];
  overrides: ElementOverride[];
  selection?: ElementInfo;
}) {
  const api = useStorybookApi();
  const editMode = useStore((s) => s.editMode);
  const history = useStore((s) => s.history[props.story.id]);
  const { selection, overrides, story } = props;
  const current = overrides.find((o) => o.selector === selection?.selector);
  // An override that is not applied because the original text changed is not shown in the input
  const textActive =
    current?.text !== undefined &&
    (current.textFrom === undefined || current.textFrom === selection?.text);
  const textValue = textActive ? current!.text! : (selection?.text ?? '');
  const emit = (event: string, payload: unknown) => addons.getChannel().emit(event, payload);
  const resolveToken = useTokenResolver();

  /** Continuous input to the same field is merged into a single undo step. */
  const edit = (patch: EditPatch, field: string) => {
    if (selection) {
      editElement(story.id, selectionTarget(selection), patch, `${selection.selector} ${field}`);
    }
  };

  return (
    <>
      <Section>
        <h3>Edit</h3>
        <Row>
          <Button
            size="small"
            ariaLabel={false}
            variant={editMode ? 'solid' : 'outline'}
            aria-pressed={editMode}
            onClick={() => setEditMode(!editMode)}
          >
            {editMode ? 'Edit mode: on (Esc to exit)' : 'Edit mode'}
          </Button>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            disabled={!history?.undo}
            onClick={() => undo(story.id)}
          >
            Undo
          </Button>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            disabled={!history?.redo}
            onClick={() => redo(story.id)}
          >
            Redo
          </Button>
          {selection && (
            <Button
              size="small"
              variant="ghost"
              ariaLabel={false}
              onClick={() => emit(EVENTS.SELECT_ELEMENT, null)}
            >
              Deselect
            </Button>
          )}
        </Row>
        {!selection && (
          <Note>
            In edit mode, click an element in the preview to select it. Drag the handles to resize
            it, and change its text, typography, background and spacing, or delete it.
          </Note>
        )}
      </Section>
      <LayersSection story={story} selection={selection} />
      {selection && (
        <Section>
          <h3>Properties</h3>
          <strong>{selection.label}</strong>
          {selection.sources.slice(0, 3).map((source) => (
            <Code key={source} title="Open in editor" onClick={() => openSource(api, source)}>
              {source}
            </Code>
          ))}
          {selection.component && (
            <Row>
              <Note title={selection.component.file}>
                Component: <strong>{selection.component.name}</strong>
              </Note>
              <Button size="small" ariaLabel={false} onClick={() => copyComponent(selection)}>
                Copy component
              </Button>
            </Row>
          )}
          <Row>
            <Button
              size="small"
              ariaLabel={false}
              onClick={() => edit({ hidden: !current?.hidden }, 'hidden')}
            >
              {current?.hidden ? 'Undo delete' : 'Delete element'}
            </Button>
            <Button
              size="small"
              ariaLabel={false}
              disabled={!selection.parentSelector}
              onClick={() =>
                emit(EVENTS.SELECT_ELEMENT, {
                  storyId: story.id,
                  selector: selection.parentSelector,
                })
              }
            >
              Select parent
            </Button>
          </Row>
          <ClassEditor
            selection={selection}
            current={current}
            onPatch={(classes) => editElement(story.id, selectionTarget(selection), { classes })}
          />
          <PseudoStates selection={selection} />
          <Redlines />
          <div>
            <Note>Text content</Note>
            {selection.text === null ? (
              <Note>
                Text can be edited on elements without children (p, span, button, ...). Select an
                inner element.
              </Note>
            ) : (
              <ValueInput
                multiline
                label=""
                name="Text content"
                value={textValue}
                placeholder={selection.text}
                validate={(value) => value.length <= MAX_TEXT_LENGTH}
                onChange={(value) => edit({ text: { value, from: selection.text! } }, 'text')}
              />
            )}
          </div>
          {GROUPS.map((group) => (
            <Details key={group.title} open>
              <summary>{group.title}</summary>
              <Grid columns={group.columns}>
                {STYLE_PROPERTY_DEFS.filter(
                  (def) =>
                    def.group === group.group &&
                    (!(def as StylePropertyDef).container || /flex|grid/.test(selection.display)),
                ).map((def) => (
                  <ValueInput
                    key={`${selection.selector} ${def.name}`}
                    label={def.label}
                    name={toKebabCase(def.name)}
                    value={current?.style?.[def.name] ?? ''}
                    placeholder={selection.computed[def.name]}
                    options={(def as StylePropertyDef).options}
                    swatch={def.kind === 'color'}
                    resolve={resolveToken}
                    trailing={
                      <TokenPicker
                        property={def.name}
                        value={current?.style?.[def.name] ?? ''}
                        onPick={(value) => edit({ style: { [def.name]: value } }, def.name)}
                      />
                    }
                    step={stepOf(def)}
                    validate={isValidStyle(def.name)}
                    onChange={(value) => edit({ style: { [def.name]: value } }, def.name)}
                  />
                ))}
              </Grid>
            </Details>
          ))}
          <Details open>
            <summary>Add CSS</summary>
            <CustomCss
              style={current?.style}
              selector={selection.selector}
              onChange={(property, value) => edit({ style: { [property]: value } }, property)}
            />
          </Details>
        </Section>
      )}
    </>
  );
}

const LayerRow = styled.button<{ depth: number; active: boolean; dim: boolean }>(
  ({ theme, depth, active, dim }) => ({
    display: 'block',
    width: '100%',
    padding: `2px 6px 2px ${6 + depth * 12}px`,
    border: 0,
    borderRadius: 3,
    background: active ? theme.color.secondary : 'transparent',
    color: active ? theme.color.lightest : theme.color.defaultText,
    opacity: dim ? 0.5 : 1,
    font: 'inherit',
    fontSize: 11,
    textAlign: 'left',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    cursor: 'pointer',
    '&:hover': { background: active ? theme.color.secondary : theme.background.hoverable },
  }),
);

/** Element tree. Elements that are hard to pick on the canvas, or that are hidden, can be selected here. */
function LayersSection({ story, selection }: { story: Story; selection?: ElementInfo }) {
  const tree = useStore((s) => s.trees[story.id]);
  const channel = addons.getChannel();
  useEffect(() => {
    channel.emit(EVENTS.REQUEST_TREE);
  }, [story.id]);
  const hover = (selector: string | null) =>
    channel.emit(EVENTS.HOVER_ELEMENT, selector === null ? null : { storyId: story.id, selector });

  return (
    <Section>
      <h3>Layers</h3>
      {!tree && <Note>Loading…</Note>}
      {tree && (
        <div
          role="tree"
          aria-label="Layers"
          style={{ maxHeight: 220, overflow: 'auto' }}
          onMouseLeave={() => hover(null)}
        >
          {tree.nodes.map((node) => (
            <LayerRow
              key={node.selector}
              role="treeitem"
              aria-selected={selection?.selector === node.selector}
              depth={node.depth}
              active={selection?.selector === node.selector}
              dim={node.hidden}
              title={node.label}
              onMouseEnter={() => hover(node.selector)}
              onClick={() =>
                channel.emit(EVENTS.SELECT_ELEMENT, { storyId: story.id, selector: node.selector })
              }
            >
              {node.label}
              {node.hidden ? ' (hidden)' : ''}
            </LayerRow>
          ))}
          {tree.truncated && <Note>Some elements are omitted because there are many</Note>}
        </div>
      )}
    </Section>
  );
}

/** What an arg edit says, in a line */
const describeArg = (value: string | number | boolean) =>
  typeof value === 'string'
    ? `“${value.length > 60 ? `${value.slice(0, 60)}…` : value}”`
    : String(value);

function openSource(api: ReturnType<typeof useStorybookApi>, source: string) {
  const [, file, line, column] = /^(.*):(\d+):(\d+)$/.exec(source) ?? [];
  if (file) api.openInEditor({ file, line: Number(line), column: Number(column) });
}

function ChangesSection(props: { story: Story; draft?: Draft; overrides: ElementOverride[] }) {
  const { story, draft, overrides } = props;
  const unmatched = useStore((s) => s.unmatched[story.id]) ?? [];
  const staleText = useStore((s) => s.staleText[story.id]) ?? [];
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>();

  const save = async () => {
    setBusy(true);
    setStatus(undefined);
    try {
      // How the manager sees the story's file now: it is how it will see it again once the save is taken back
      const fileBefore = fileFingerprint(story.id);
      const { undoId } = await request<SaveResult>(EVENTS.SAVE_REQUEST, {
        storyId: story.id,
        importPath: story.importPath,
        overrides: normalizeOverrides(overrides),
        // Left out when there is no document or the feature is off: the file keeps what it has
        design: getState().features.design ? draft?.design : undefined,
        args: argsToSave(story.id, draft),
      });
      if (draft) {
        rememberWrite({
          undoId,
          label: `Saved edits of ${story.name}`,
          file: story.importPath,
          restore: { storyId: story.id, draft, fileBefore },
        });
      }
      // The draft just saved is no longer one that came back with a take-back
      releaseRestoreGuard(story.id);
      setStatus({ text: 'Saved to the story file' });
    } catch (error) {
      setStatus({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <h3>
        Edits ({overrides.length}){draft ? ' ● Unsaved' : ''}
      </h3>
      <Note>
        Story-scoped overrides applied to the preview. The component source is not changed.
      </Note>
      {Object.entries(draft?.args ?? {}).map(([name, value]) => (
        <Row key={`arg:${name}`}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>Arg {name}</div>
            <Note>{describeArg(value)}</Note>
          </div>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => removeDraftArg(story.id, name)}
          >
            Revert
          </Button>
        </Row>
      ))}
      {overrides.map((override) => (
        <Row key={override.selector}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>{override.label}</div>
            <Note>{describeOverride(override)}</Note>
            {unmatched.includes(override.selector) && (
              <Note tone="warning">Not applied because the target element was not found</Note>
            )}
            {staleText.includes(override.selector) && (
              <Note tone="warning">
                Text change not applied because the original text has changed
              </Note>
            )}
          </div>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => removeOverride(story.id, override.selector)}
          >
            Revert
          </Button>
        </Row>
      ))}
      <Row>
        <Button size="small" ariaLabel={false} disabled={!draft || busy} onClick={save}>
          Save to this story
        </Button>
        <Button
          size="small"
          ariaLabel={false}
          disabled={!draft}
          onClick={() => discardDraft(story.id)}
        >
          Discard unsaved
        </Button>
      </Row>
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </Section>
  );
}

function AgentSection(props: {
  story: Story;
  overrides: ElementOverride[];
  selection?: ElementInfo;
  server?: ServerInfo | null;
}) {
  const { story, overrides, selection, server } = props;
  const agent = useStore((s) => s.agent);
  const [instruction, setInstruction] = useState('');
  const [status, setStatus] = useState<Status>();
  const enabled = server?.agent.enabled ?? false;

  const prompt = (text: string) =>
    buildPrompt({
      storyId: story.id,
      storyTitle: `${story.title} / ${story.name}`,
      importPath: story.importPath,
      instruction: text,
      selection,
      overrides,
    });

  const run = async (text: string, discardOnDone?: string) => {
    const jobId = createId();
    setStatus(undefined);
    setState({ agent: { jobId, running: true, lines: [], discardOnDone } });
    try {
      await request(EVENTS.AGENT_RUN, { jobId, prompt: prompt(text) });
    } catch (error) {
      setState({ agent: { running: false, lines: [] } });
      setStatus({ text: (error as Error).message, tone: 'error' });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt(instruction || APPLY_INSTRUCTION));
      setStatus({ text: 'Prompt copied' });
    } catch {
      setStatus({ text: 'Could not write to the clipboard', tone: 'error' });
    }
  };

  return (
    <Section>
      <h3>Instructions for the AI agent</h3>
      <Note>{selection ? `Target: ${selection.label}` : 'Target: whole story'}</Note>
      <TextArea
        aria-label="Instructions for the AI agent"
        placeholder="e.g. Make this button full width and stack them vertically"
        value={instruction}
        onChange={(event) => setInstruction(event.target.value)}
      />
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          disabled={!enabled || agent.running || !instruction.trim()}
          onClick={() => run(instruction)}
        >
          Run
        </Button>
        <Button
          size="small"
          ariaLabel={false}
          disabled={!enabled || agent.running || overrides.length === 0}
          onClick={() => run(APPLY_INSTRUCTION, story.id)}
        >
          Apply edits to source
        </Button>
        <Button size="small" variant="ghost" ariaLabel={false} onClick={copy}>
          Copy prompt
        </Button>
        {agent.running && (
          <Button
            size="small"
            ariaLabel={false}
            onClick={() => addons.getChannel().emit(EVENTS.AGENT_CANCEL, { jobId: agent.jobId })}
          >
            Stop
          </Button>
        )}
      </Row>
      {server && !enabled && (
        <Note>To run it, enable the agent in the addon options of .storybook/main.ts</Note>
      )}
      {status && <Note tone={status.tone}>{status.text}</Note>}
      {agent.discarded?.storyId === story.id && (
        <Row>
          <Note>Draft discarded as applied</Note>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => {
              writeDraft(story.id, agent.discarded!.draft);
              setState({ agent: { ...agent, discarded: undefined } });
            }}
          >
            Restore draft
          </Button>
        </Row>
      )}
      {(agent.running || agent.lines.length > 0) && (
        <Log aria-live="polite">
          {agent.lines
            .map((line) => (line.kind === 'error' ? `✖ ${line.text}` : line.text))
            .join('\n')}
          {agent.running ? '\n…running' : ''}
        </Log>
      )}
    </Section>
  );
}
