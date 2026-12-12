import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from 'storybook/internal/components';
import { useStorybookApi, useStorybookState } from 'storybook/manager-api';
import { styled } from 'storybook/theming/emotion';
import { getState, setState, useStore } from './store.ts';
import { Row } from './ui.tsx';

interface StoryItem {
  id: string;
  title: string;
  name: string;
}

function useStories(): StoryItem[] {
  const { index } = useStorybookState();
  return Object.values(index ?? {}).filter((entry) => entry.type === 'story') as StoryItem[];
}

/** 直前に複製した組があればそれを、なければ同じコンポーネントの別 Story を並べる */
export function openCompare(current: string, stories: { id: string }[]) {
  const { lastCopy } = getState();
  if (lastCopy && (current === lastCopy.source || current === lastCopy.copy)) {
    setState({ compare: { left: lastCopy.source, right: lastCopy.copy } });
    return;
  }
  const component = current.split('--')[0];
  const sibling = stories.find((s) => s.id !== current && s.id.split('--')[0] === component);
  setState({ compare: { left: current, right: sibling?.id ?? current } });
}

export function CompareTool() {
  const { storyId } = useStorybookState();
  const stories = useStories();
  const open = useStore((s) => Boolean(s.compare));

  return (
    <>
      <Button
        variant="ghost"
        size="small"
        ariaLabel="Story を左右で比較"
        onClick={() => openCompare(storyId, stories)}
      >
        左右比較
      </Button>
      {open && createPortal(<CompareView />, document.body)}
    </>
  );
}

const Overlay = styled.div(({ theme }) => ({
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  display: 'flex',
  flexDirection: 'column',
  background: theme.background.app,
  color: theme.color.defaultText,
  fontSize: 13,
}));

const Header = styled(Row)(({ theme }) => ({
  padding: 8,
  background: theme.background.bar,
  borderBottom: `1px solid ${theme.appBorderColor}`,
}));

const Panes = styled.div({
  flex: 1,
  minHeight: 0,
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
});

const Pane = styled.div(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  borderRight: `1px solid ${theme.appBorderColor}`,
}));

const Viewport = styled.div({ flex: 1, overflow: 'auto', display: 'flex' });

const Frame = styled.iframe({ border: 0, background: '#fff', height: '100%', margin: '0 auto' });

const WIDTHS = [
  { label: 'ペインに合わせる', value: '100%' },
  { label: '375px', value: '375px' },
  { label: '768px', value: '768px' },
  { label: '1280px', value: '1280px' },
];

function CompareView() {
  const api = useStorybookApi();
  const stories = useStories();
  const { left, right } = useStore((s) => s.compare)!;
  const drafts = useStore((s) => s.drafts);
  const [width, setWidth] = useState('100%');
  const [sync, setSync] = useState(true);
  const frames = useRef<(HTMLIFrameElement | null)[]>([null, null]);
  const [loaded, setLoaded] = useState(0);
  const close = () => setState({ compare: undefined });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!sync) return;
    const windows = frames.current.map((frame) => frame?.contentWindow);
    const removers = windows.map((source, i) => {
      const target = windows[1 - i];
      if (!source || !target) return () => {};
      const onScroll = () => {
        // 追従した側の scroll イベントは、位置が一致するのでそこで止まる
        if (Math.abs(target.scrollY - source.scrollY) < 1 && target.scrollX === source.scrollX) {
          return;
        }
        target.scrollTo(source.scrollX, source.scrollY);
      };
      source.addEventListener('scroll', onScroll);
      return () => source.removeEventListener('scroll', onScroll);
    });
    return () => removers.forEach((remove) => remove());
  }, [sync, loaded, left, right]);

  const titles = [...new Set(stories.map((s) => s.title))];
  const picker = (side: 'left' | 'right', value: string) => (
    <select
      aria-label={side === 'left' ? '左の Story' : '右の Story'}
      value={value}
      onChange={(event) => setState({ compare: { left, right, [side]: event.target.value } })}
    >
      {titles.map((title) => (
        <optgroup key={title} label={title}>
          {stories
            .filter((s) => s.title === title)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );

  return (
    <Overlay role="dialog" aria-label="Story の左右比較">
      <Header>
        <strong>左右比較</strong>
        <Button
          size="small"
          ariaLabel={false}
          onClick={() => setState({ compare: { left: right, right: left } })}
        >
          左右を入れ替え
        </Button>
        <label>
          幅{' '}
          <select value={width} onChange={(event) => setWidth(event.target.value)}>
            {WIDTHS.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
          スクロール同期
        </label>
        <span style={{ flex: 1 }} />
        <Button size="small" ariaLabel={false} onClick={close}>
          閉じる
        </Button>
      </Header>
      <Panes>
        {(['left', 'right'] as const).map((side, i) => {
          const id = side === 'left' ? left : right;
          return (
            <Pane key={side}>
              <Header>
                {picker(side, id)}
                {drafts[id] && <span>● 未保存の編集を反映中</span>}
                <span style={{ flex: 1 }} />
                <Button
                  size="small"
                  variant="ghost"
                  ariaLabel={false}
                  onClick={() => {
                    close();
                    api.selectStory(id);
                  }}
                >
                  この Story を開く
                </Button>
              </Header>
              <Viewport>
                {/* data-is-storybook を付けない: manager がこの iframe を本体の preview と混同しないため */}
                <Frame
                  key={id}
                  ref={(frame) => {
                    frames.current[i] = frame;
                  }}
                  title={`${side}: ${id}`}
                  src={`iframe.html?id=${encodeURIComponent(id)}&viewMode=story`}
                  style={{ width, flex: width === '100%' ? 1 : 'none' }}
                  onLoad={() => setLoaded((n) => n + 1)}
                />
              </Viewport>
            </Pane>
          );
        })}
      </Panes>
    </Overlay>
  );
}
