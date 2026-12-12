import React, { useEffect, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { styled } from 'storybook/theming/emotion';
import { addons, useParameter, useStorybookApi, useStorybookState } from 'storybook/manager-api';
import {
  isSafeCssValue,
  isStyleName,
  normalizeOverrides,
  normalizeValue,
  sameOverrides,
  toCamelCase,
  toKebabCase,
} from '../shared/overrides.ts';
import {
  type DuplicateResult,
  type EditPatch,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  MAX_TEXT_LENGTH,
  PARAM_KEY,
  type ServerInfo,
  STYLE_PROPERTIES,
  STYLE_PROPERTY_DEFS,
  type StoryEditorParameters,
  type StylePropertyDef,
} from '../shared/protocol.ts';
import { APPLY_INSTRUCTION, buildPrompt, describeOverride } from '../shared/prompt.ts';
import { openCompare } from './Compare.tsx';
import {
  createId,
  discardDraft,
  editElement,
  getState,
  redo,
  removeOverride,
  request,
  resetHistory,
  selectionTarget,
  setEditMode,
  setState,
  undo,
  useStore,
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
  if (entry?.type !== 'story') return <Note style={{ padding: 12 }}>Story を選択してください</Note>;
  return <Editor key={entry.id} story={entry} />;
}

function Editor({ story }: { story: Story }) {
  const saved = useParameter<StoryEditorParameters>(PARAM_KEY, {})?.overrides ?? [];
  const draft = useStore((s) => s.drafts[story.id]);
  const selection = useStore((s) => (s.selection?.storyId === story.id ? s.selection : undefined));
  const overrides = draft ?? saved;
  const [server, setServer] = useState<ServerInfo | null>();

  // 保存した内容が parameters に届いたら下書きは役目を終える
  useEffect(() => {
    if (draft && story.prepared && sameOverrides(draft, saved)) writeDraft(story.id, null);
  }, [draft, saved, story.prepared]);

  useEffect(() => {
    request<ServerInfo>(EVENTS.SERVER_INFO_REQUEST, {}, 5000).then(
      (info) => {
        setServer(info);
        // manager をリロードしても実行中の agent は中止できるようにする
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
          ファイルへの保存と AI Agent は storybook dev でのみ使えます
        </Note>
      )}
      <Columns>
        <PartsSection story={story} saved={saved} overrides={overrides} selection={selection} />
        <ChangesSection story={story} draft={draft} overrides={overrides} />
        <StorySection story={story} draft={draft} />
        <AgentSection story={story} overrides={overrides} selection={selection} server={server} />
      </Columns>
    </>
  );
}

/** 同じコンポーネントで未使用の `〜Copy` を提案する */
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

function StorySection({ story, draft }: { story: Story; draft?: ElementOverride[] }) {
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
      const overrides = draft && carry ? normalizeOverrides(draft) : undefined;
      const { newStoryId } = await request<DuplicateResult>(EVENTS.DUPLICATE_REQUEST, {
        storyId: story.id,
        importPath: story.importPath,
        newName: name.trim(),
        overrides,
      });
      if (overrides) {
        writeDraft(story.id, null);
        resetHistory(story.id);
      }
      setState({ lastCopy: { source: story.id, copy: newStoryId } });
      await waitUntil(() => Boolean(api.getData(newStoryId)));
      api.selectStory(newStoryId);
    } catch (error) {
      setStatus({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <h3>Story を複製</h3>
      <Note>{story.importPath}</Note>
      <Row>
        <Input
          aria-label="新しい Story の export 名"
          value={name}
          onChange={(event) => setName(event.target.value)}
          style={{ flex: 1 }}
        />
        <Button size="small" ariaLabel={false} disabled={busy || !name.trim()} onClick={duplicate}>
          複製して追加
        </Button>
      </Row>
      {draft && (
        <label>
          <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
          未保存の編集は複製先に移す
        </label>
      )}
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          onClick={() => openCompare(story.id, Object.values(api.getIndex()?.entries ?? {}))}
        >
          左右比較を開く
        </Button>
      </Row>
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </Section>
  );
}

async function waitUntil(condition: () => boolean, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error('ファイルは更新しましたが、Story の一覧に反映されません');
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

const GROUPS: { title: string; group: StylePropertyDef['group']; columns: number }[] = [
  { title: 'レイアウト', group: 'layout', columns: 2 },
  { title: 'サイズ', group: 'size', columns: 2 },
  { title: 'margin', group: 'margin', columns: 4 },
  { title: 'padding', group: 'padding', columns: 4 },
  { title: '文字', group: 'text', columns: 2 },
  { title: '背景・枠', group: 'box', columns: 2 },
  { title: '効果', group: 'effects', columns: 2 },
];

/** ↑↓キーで増減する幅。length は 1px、数値は項目ごと。色・キーワードは増減しない */
const STEPS: Record<string, number> = { opacity: 0.1, lineHeight: 0.1, fontWeight: 100 };
const stepOf = (def: StylePropertyDef) =>
  def.kind === 'length' ? 1 : def.kind === 'number' ? (STEPS[def.name] ?? 1) : undefined;

/**
 * 入力途中の値（`#c9` など）を下書きや Story ファイルに入れないよう、ブラウザで解釈できて、
 * 保存してよい値だけを通す
 */
const isValidStyle = (property: string) => (value: string) =>
  value.trim() === '' ||
  (isSafeCssValue(normalizeValue(property, value)) &&
    CSS.supports(toKebabCase(property), normalizeValue(property, value)));

/** 表にないプロパティを書く。DevTools の「プロパティを追加」にあたる */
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
      <Note>追加した CSS</Note>
      <Grid columns={1}>
        {custom.map((key) => (
          <Row key={`${props.selector} ${key}`}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <ValueInput
                label={toKebabCase(key)}
                name={toKebabCase(key)}
                value={props.style?.[key] ?? ''}
                placeholder=""
                validate={isValidStyle(key)}
                onChange={(next) => props.onChange(key, next)}
              />
            </div>
            <Button
              size="small"
              variant="ghost"
              ariaLabel={`${toKebabCase(key)} を削除`}
              onClick={() => props.onChange(key, '')}
            >
              ✕
            </Button>
          </Row>
        ))}
        <Row>
          <Input
            aria-label="追加する CSS のプロパティ名"
            aria-invalid={(name !== '' && !nameValid) || undefined}
            placeholder="例: gap"
            value={name}
            onChange={(event) => setName(event.target.value)}
            style={{ flex: 1 }}
          />
          <Input
            aria-label="追加する CSS の値"
            aria-invalid={(value !== '' && !valueValid) || undefined}
            placeholder="例: 8px"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && add()}
            style={{ flex: 1 }}
          />
          <Button
            size="small"
            ariaLabel="CSS を追加"
            disabled={!nameValid || !valueValid}
            onClick={add}
          >
            追加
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
  // 元の文言が変わって適用されていない上書きは、入力欄には出さない
  const textActive =
    current?.text !== undefined &&
    (current.textFrom === undefined || current.textFrom === selection?.text);
  const textValue = textActive ? current!.text! : (selection?.text ?? '');
  const emit = (event: string, payload: unknown) => addons.getChannel().emit(event, payload);

  /** 入力の続く間は、元に戻す 1 ステップにまとめる */
  const edit = (patch: EditPatch, field: string) => {
    if (selection) {
      editElement(story.id, selectionTarget(selection), patch, `${selection.selector} ${field}`);
    }
  };

  return (
    <>
      <Section>
        <h3>編集</h3>
        <Row>
          <Button
            size="small"
            ariaLabel={false}
            variant={editMode ? 'solid' : 'outline'}
            aria-pressed={editMode}
            onClick={() => setEditMode(!editMode)}
          >
            {editMode ? '編集モード：オン（Esc で終了）' : '編集モード'}
          </Button>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            disabled={!history?.undo}
            onClick={() => undo(story.id)}
          >
            元に戻す
          </Button>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            disabled={!history?.redo}
            onClick={() => redo(story.id)}
          >
            やり直す
          </Button>
          {selection && (
            <Button
              size="small"
              variant="ghost"
              ariaLabel={false}
              onClick={() => emit(EVENTS.SELECT_ELEMENT, null)}
            >
              選択解除
            </Button>
          )}
        </Row>
        {!selection && (
          <Note>
            編集モードで preview
            上の要素をクリックすると選択できます。つまみのドラッグで大きさを変え、文言・文字・背景・余白の変更と削除ができます
          </Note>
        )}
      </Section>
      <LayersSection story={story} selection={selection} />
      {selection && (
        <Section>
          <h3>プロパティ</h3>
          <strong>{selection.label}</strong>
          {selection.sources.slice(0, 3).map((source) => (
            <Code key={source} title="エディタで開く" onClick={() => openSource(api, source)}>
              {source}
            </Code>
          ))}
          <Row>
            <Button
              size="small"
              ariaLabel={false}
              onClick={() => edit({ hidden: !current?.hidden }, 'hidden')}
            >
              {current?.hidden ? '削除を取り消す' : '要素を削除'}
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
              親要素を選択
            </Button>
          </Row>
          <div>
            <Note>文言</Note>
            {selection.text === null ? (
              <Note>
                文言は、子要素を持たない要素（p・span・button
                など）で編集できます。内側の要素を選択してください
              </Note>
            ) : (
              <ValueInput
                multiline
                label=""
                name="文言"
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
                    step={stepOf(def)}
                    validate={isValidStyle(def.name)}
                    onChange={(value) => edit({ style: { [def.name]: value } }, def.name)}
                  />
                ))}
              </Grid>
            </Details>
          ))}
          <Details open>
            <summary>CSS を追加</summary>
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

/** 要素のツリー。canvas で選びにくい要素や、非表示にした要素もここから選べる */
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
      <h3>レイヤー</h3>
      {!tree && <Note>読み込み中…</Note>}
      {tree && (
        <div
          role="tree"
          aria-label="レイヤー"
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
              {node.hidden ? '（非表示）' : ''}
            </LayerRow>
          ))}
          {tree.truncated && <Note>要素が多いため、一部を省略しています</Note>}
        </div>
      )}
    </Section>
  );
}

function openSource(api: ReturnType<typeof useStorybookApi>, source: string) {
  const [, file, line, column] = /^(.*):(\d+):(\d+)$/.exec(source) ?? [];
  if (file) api.openInEditor({ file, line: Number(line), column: Number(column) });
}

function ChangesSection(props: {
  story: Story;
  draft?: ElementOverride[];
  overrides: ElementOverride[];
}) {
  const { story, draft, overrides } = props;
  const unmatched = useStore((s) => s.unmatched[story.id]) ?? [];
  const staleText = useStore((s) => s.staleText[story.id]) ?? [];
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>();

  const save = async () => {
    setBusy(true);
    setStatus(undefined);
    try {
      await request(EVENTS.SAVE_REQUEST, {
        storyId: story.id,
        importPath: story.importPath,
        overrides: normalizeOverrides(overrides),
      });
      setStatus({ text: 'Story ファイルに保存しました' });
    } catch (error) {
      setStatus({ text: (error as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <h3>
        編集内容（{overrides.length}）{draft ? ' ● 未保存' : ''}
      </h3>
      <Note>Story 単位のプレビュー上の上書きです。コンポーネントのソースは変わりません。</Note>
      {overrides.map((override) => (
        <Row key={override.selector}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>{override.label}</div>
            <Note>{describeOverride(override)}</Note>
            {unmatched.includes(override.selector) && (
              <Note tone="warning">対象の要素が見つからないため適用していません</Note>
            )}
            {staleText.includes(override.selector) && (
              <Note tone="warning">元の文言が変わっているため、文言の変更は適用していません</Note>
            )}
          </div>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => removeOverride(story.id, override.selector)}
          >
            取り消す
          </Button>
        </Row>
      ))}
      <Row>
        <Button size="small" ariaLabel={false} disabled={!draft || busy} onClick={save}>
          この Story に保存
        </Button>
        <Button
          size="small"
          ariaLabel={false}
          disabled={!draft}
          onClick={() => discardDraft(story.id)}
        >
          未保存分を破棄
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
      setStatus({ text: 'プロンプトをコピーしました' });
    } catch {
      setStatus({ text: 'クリップボードに書き込めませんでした', tone: 'error' });
    }
  };

  return (
    <Section>
      <h3>AI Agent への指示</h3>
      <Note>{selection ? `対象: ${selection.label}` : '対象: Story 全体'}</Note>
      <TextArea
        aria-label="AI Agent への指示"
        placeholder="例: このボタンを横幅いっぱいにして、縦に並べて"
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
          実行
        </Button>
        <Button
          size="small"
          ariaLabel={false}
          disabled={!enabled || agent.running || overrides.length === 0}
          onClick={() => run(APPLY_INSTRUCTION, story.id)}
        >
          編集内容をソースに反映
        </Button>
        <Button size="small" variant="ghost" ariaLabel={false} onClick={copy}>
          プロンプトをコピー
        </Button>
        {agent.running && (
          <Button
            size="small"
            ariaLabel={false}
            onClick={() => addons.getChannel().emit(EVENTS.AGENT_CANCEL, { jobId: agent.jobId })}
          >
            中止
          </Button>
        )}
      </Row>
      {server && !enabled && (
        <Note>実行するには .storybook/main.ts の addon options で agent を有効にしてください</Note>
      )}
      {status && <Note tone={status.tone}>{status.text}</Note>}
      {agent.discarded?.storyId === story.id && (
        <Row>
          <Note>反映済みとして下書きを破棄しました</Note>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => {
              writeDraft(story.id, agent.discarded!.overrides);
              setState({ agent: { ...agent, discarded: undefined } });
            }}
          >
            下書きを復元
          </Button>
        </Row>
      )}
      {(agent.running || agent.lines.length > 0) && (
        <Log aria-live="polite">
          {agent.lines
            .map((line) => (line.kind === 'error' ? `✖ ${line.text}` : line.text))
            .join('\n')}
          {agent.running ? '\n…実行中' : ''}
        </Log>
      )}
    </Section>
  );
}
