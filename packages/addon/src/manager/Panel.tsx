import React, { useEffect, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { addons, useParameter, useStorybookApi, useStorybookState } from 'storybook/manager-api';
import { normalizeOverrides, sameOverrides, toKebabCase } from '../shared/overrides.ts';
import {
  type DuplicateResult,
  type ElementInfo,
  type ElementOverride,
  EVENTS,
  PARAM_KEY,
  type ServerInfo,
  SPACING_PROPERTIES,
  type SpacingProperty,
  type StoryEditorParameters,
} from '../shared/protocol.ts';
import { APPLY_INSTRUCTION, buildPrompt, describeOverride } from '../shared/prompt.ts';
import { openCompare } from './Compare.tsx';
import { createId, getState, request, setState, useStore, writeDraft } from './store.ts';
import {
  Code,
  Columns,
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
        <StorySection story={story} draft={draft} />
        <PartsSection story={story} saved={saved} overrides={overrides} selection={selection} />
        <ChangesSection story={story} draft={draft} overrides={overrides} />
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
      if (overrides) writeDraft(story.id, null);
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

const SIDES = ['上', '右', '下', '左'];

const SPACING_GROUPS: {
  title: string;
  labels: string[];
  properties: SpacingProperty[];
  flexOnly?: boolean;
}[] = [
  { title: 'margin', labels: SIDES, properties: SPACING_PROPERTIES.slice(0, 4) },
  { title: 'padding', labels: SIDES, properties: SPACING_PROPERTIES.slice(4, 8) },
  { title: 'gap', labels: ['行', '列'], properties: SPACING_PROPERTIES.slice(8), flexOnly: true },
];

function PartsSection(props: {
  story: Story;
  saved: ElementOverride[];
  overrides: ElementOverride[];
  selection?: ElementInfo;
}) {
  const api = useStorybookApi();
  const picking = useStore((s) => s.picking);
  const { selection, overrides, story } = props;
  const current = overrides.find((o) => o.selector === selection?.selector);
  const emit = (event: string, payload: unknown) => addons.getChannel().emit(event, payload);

  const edit = (change: (override: ElementOverride) => ElementOverride) => {
    if (!selection) return;
    const base = getState().drafts[story.id] ?? props.saved;
    const index = base.findIndex((o) => o.selector === selection.selector);
    const next = change(
      base[index] ?? {
        selector: selection.selector,
        tag: selection.tag,
        label: selection.label,
        source: selection.sources[0],
      },
    );
    const empty = !next.hidden && !Object.values(next.style ?? {}).some(Boolean);
    const list = [...base];
    if (index < 0) {
      if (!empty) list.push(next);
    } else if (empty) list.splice(index, 1);
    else list[index] = next;
    writeDraft(story.id, list);
  };

  return (
    <Section>
      <h3>パーツ編集</h3>
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          variant={picking ? 'solid' : 'outline'}
          onClick={() => emit(EVENTS.SET_PICKING, { enabled: !picking })}
        >
          {picking ? '要素をクリック（Esc で中止）' : '要素を選択'}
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
      {!selection && <Note>preview 上の要素を選択すると、削除と余白の変更ができます</Note>}
      {selection && (
        <>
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
              onClick={() => edit((o) => ({ ...o, hidden: !o.hidden }))}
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
          {SPACING_GROUPS.filter((g) => !g.flexOnly || /flex|grid/.test(selection.display)).map(
            (group) => (
              <div key={group.title}>
                <Note>{group.title}</Note>
                <Grid columns={group.properties.length}>
                  {group.properties.map((property, i) => (
                    <ValueInput
                      key={`${selection.selector} ${property}`}
                      label={group.labels[i]!}
                      name={toKebabCase(property)}
                      value={current?.style?.[property] ?? ''}
                      placeholder={selection.computed[property]}
                      onChange={(value) =>
                        edit((o) => ({ ...o, style: { ...o.style, [property]: value } }))
                      }
                    />
                  ))}
                </Grid>
              </div>
            ),
          )}
        </>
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
          </div>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() =>
              writeDraft(
                story.id,
                overrides.filter((o) => o.selector !== override.selector),
              )
            }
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
          onClick={() => writeDraft(story.id, null)}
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
