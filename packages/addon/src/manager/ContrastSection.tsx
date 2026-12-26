import React, { useEffect } from 'react';
import { Button } from 'storybook/internal/components';
import { addons } from 'storybook/manager-api';
import {
  type ContrastRow,
  type ContrastTarget,
  formatRatio,
  LEVELS,
  type Level,
  type TokenSuggestion,
  type UnknownReason,
} from '../shared/contrast.ts';
import { EVENTS } from '../shared/protocol.ts';
import { tokenReference } from '../shared/tokens.ts';
import { Swatch } from './popover.tsx';
import { clearContrast, editElement, runContrast, useStore } from './store.ts';
import { Note, Row, Section } from './ui.tsx';

const REASONS: Record<UnknownReason, string> = {
  'background-image': 'an image or a gradient is behind the text',
  opacity: 'the text or what is behind it is translucent (opacity)',
  'blend-or-filter': 'a blend mode or a filter changes its color',
  'text-clip': 'the text is a clipped background',
  'text-fill': 'its fill color is not its color',
  covered:
    'something else is drawn over or under it, or the text takes no pointer so it cannot be placed',
  shadow: 'it is in a shadow tree or slotted into one, whose styles are not followed',
  outside: 'it lies outside the box that gives it its background',
  svg: 'it is in an SVG, where the fill sets the color',
  color: 'a color could not be read',
};

const select = (storyId: string, target: ContrastTarget) =>
  addons.getChannel().emit(EVENTS.SELECT_ELEMENT, { storyId, selector: target.selector });

/**
 * WCAG contrast of the texts of the story (feature `contrast`, off by default). The preview reads the
 * computed colors; the texts that fail are outlined on the canvas and listed here, with color tokens
 * that would pass. A text is given a ratio only when what is behind it is known: the others are
 * counted with the reason. Nothing is saved by checking; a suggestion is an edit like any other
 */
export function ContrastSection({ story }: { story: { id: string } }) {
  const current = useStore((s) => s.contrast);
  const simulating = useStore((s) => s.cvdMode !== null);
  const [level, setLevel] = React.useState<Level>('AA');
  const mine = current?.storyId === story.id ? current : undefined;

  // Leaving the story takes the outlines off the canvas
  useEffect(() => () => clearContrast(), []);

  const report =
    mine && (mine.status === 'done' || mine.status === 'stale') ? mine.report : undefined;
  const stale = mine?.status === 'stale';

  return (
    <Section>
      <h3>Contrast</h3>
      <Row role="group" aria-label="Level">
        {LEVELS.map((name) => (
          <Button
            key={name}
            size="small"
            ariaLabel={false}
            variant={level === name ? 'solid' : 'outline'}
            aria-pressed={level === name}
            title={
              name === 'AA'
                ? 'WCAG AA: 4.5:1 for text, 3:1 for large text'
                : 'WCAG AAA: 7:1 for text, 4.5:1 for large text'
            }
            onClick={() => setLevel(name)}
          >
            {name}
          </Button>
        ))}
        <Button
          size="small"
          ariaLabel="Check contrast"
          disabled={mine?.status === 'running'}
          onClick={() => runContrast(story.id, level)}
        >
          {report ? 'Check again' : 'Check contrast'}
        </Button>
        {mine && mine.status !== 'running' && (
          <Button size="small" variant="ghost" ariaLabel={false} onClick={() => clearContrast()}>
            Clear
          </Button>
        )}
      </Row>
      {simulating && (
        <Note>
          The color-vision simulation is on. A check reads the colors the page really has, not the
          simulated ones.
        </Note>
      )}
      {mine?.status === 'running' && <Note>Checking…</Note>}
      {mine?.status === 'error' && <Note tone="error">{mine.error}</Note>}
      {stale && (
        <Note tone="warning">
          The page changed since this check. Check again to see it as it is.
        </Note>
      )}
      {report && (
        <>
          <Note aria-label="Summary">
            {report.scanned} {report.scanned === 1 ? 'text' : 'texts'} at {report.level}:{' '}
            {report.passing} pass, {report.failingCount} fail
            {report.unknownCount > 0 ? `, ${report.unknownCount} cannot be told` : ''}
            {report.exempt > 0 ? `, ${report.exempt} disabled (not checked)` : ''}.
            {report.truncated
              ? ' The check stopped at its limit: some texts were not looked at.'
              : ''}
          </Note>
          {report.onCanvas > 0 && (
            <Note aria-label="On the canvas">
              {report.onCanvas} {report.onCanvas === 1 ? 'text is' : 'texts are'} measured against
              the browser's canvas color (white, or dark under a dark color-scheme) because no
              element behind {report.onCanvas === 1 ? 'it paints' : 'them paint'} a background. A
              page that shows through the preview is not known.
            </Note>
          )}
          {report.offscreen > 0 && (
            <Note aria-label="Off screen">
              {report.offscreen} {report.offscreen === 1 ? 'text is' : 'texts are'} outside the
              visible part of the preview: whether something is drawn over or under{' '}
              {report.offscreen === 1 ? 'it' : 'them'} was not checked.
            </Note>
          )}
          {report.failing.length > 0 && (
            <ul aria-label="Failing texts" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {report.failing.map((row, index) => (
                <FailingRow key={index} storyId={story.id} row={row} stale={stale} />
              ))}
            </ul>
          )}
          {report.failingCount > report.failing.length && (
            <Note>
              Showing the first {report.failing.length} of {report.failingCount}.
            </Note>
          )}
          {report.unknownCount > 0 && (
            <details>
              <summary>Not checked ({report.unknownCount})</summary>
              <ul aria-label="Cannot be told" style={{ margin: 0, paddingLeft: 16 }}>
                {report.unknownByReason.map((item) => (
                  <li key={item.reason}>
                    <Note>
                      {item.count} × {REASONS[item.reason]}
                    </Note>
                  </li>
                ))}
              </ul>
              {report.unknown.length > 0 && (
                <ul aria-label="Texts not checked" style={{ margin: 0, paddingLeft: 16 }}>
                  {report.unknown.map((item, index) => (
                    <li key={index}>
                      <Button
                        size="small"
                        variant="ghost"
                        ariaLabel={false}
                        onClick={() => select(story.id, item.target)}
                      >
                        {item.target.label}
                      </Button>
                      <Note>{REASONS[item.reason]}</Note>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}
        </>
      )}
    </Section>
  );
}

function FailingRow({
  storyId,
  row,
  stale,
}: {
  storyId: string;
  row: ContrastRow;
  stale: boolean;
}) {
  const apply = (suggestion: TokenSuggestion) => {
    const onBackground = suggestion.side === 'background';
    const target = onBackground ? row.bgTarget : row.target;
    if (!target) return;
    editElement(
      storyId,
      target,
      { style: { [onBackground ? 'backgroundColor' : 'color']: tokenReference(suggestion.name) } },
      `${target.selector} contrast`,
    );
  };
  // A background can be given a token only where one element paints it
  const suggestions = row.suggestions.filter((item) => item.side === 'text' || row.bgTarget);
  return (
    <li
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: '6px 0',
        borderBottom: '1px solid rgba(128,128,128,.25)',
      }}
    >
      <Row>
        <Swatch aria-hidden style={{ background: row.bg }} />
        <Swatch aria-hidden style={{ background: row.fg }} />
        <Button
          size="small"
          variant="ghost"
          ariaLabel={false}
          onClick={() => select(storyId, row.target)}
        >
          {row.target.label}
        </Button>
      </Row>
      <Note tone="error">
        {formatRatio(row.ratio)}:1, needs {row.required}:1 ({row.large ? 'large text' : 'text'}{' '}
        {Math.round(row.size * 10) / 10}px / {row.weight}) · text {row.fg} on {row.bg}
      </Note>
      {suggestions.length > 0 && (
        <Row>
          {suggestions.map((suggestion) => (
            <Button
              key={`${suggestion.side}${suggestion.name}`}
              size="small"
              ariaLabel={false}
              disabled={stale}
              title={
                suggestion.side === 'text'
                  ? `Set the text color to ${tokenReference(suggestion.name)}`
                  : `Set the background of ${row.bgTarget?.label ?? 'its element'} to ${tokenReference(suggestion.name)}`
              }
              onClick={() => apply(suggestion)}
            >
              <Swatch aria-hidden style={{ background: suggestion.color, marginRight: 4 }} />
              {suggestion.side === 'text' ? 'Text' : 'Background'} {suggestion.name} ·{' '}
              {formatRatio(suggestion.ratio)}:1
            </Button>
          ))}
        </Row>
      )}
    </li>
  );
}
