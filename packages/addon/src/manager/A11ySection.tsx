import React, { useEffect } from 'react';
import { Button } from 'storybook/internal/components';
import { addons } from 'storybook/manager-api';
import {
  A11Y_LENSES,
  type A11yLens,
  type A11yReport,
  type Finding,
  findingLens,
  findingSeverity,
  findingText,
} from '../shared/a11y.ts';
import { EVENTS } from '../shared/protocol.ts';
import type { Target } from '../shared/read.ts';
import { clearA11y, runA11y, showA11yLens, useStore } from './store.ts';
import { Note, Row, Section } from './ui.tsx';

const select = (storyId: string, target: Target) =>
  addons.getChannel().emit(EVENTS.SELECT_ELEMENT, { storyId, selector: target.selector });

const LENS_NAMES: Record<A11yLens, string> = {
  landmarks: 'Landmarks',
  headings: 'Headings',
  tabs: 'Tab order',
  names: 'Names',
};

const countOf = (report: A11yReport, lens: A11yLens) =>
  lens === 'landmarks'
    ? report.landmarkCount
    : lens === 'headings'
      ? report.headingCount
      : lens === 'tabs'
        ? report.tabCount
        : report.nameCount;

/** Read by a screen reader and not drawn: what a person who cannot see the panel needs to be told */
const announcement = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  border: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

const LENS_HELP: Record<A11yLens, string> = {
  landmarks:
    'The regions a screen reader lets a person jump between: banner, navigation, main, complementary, contentinfo, and a region, form or search that has a name.',
  headings:
    'The outline a person reads by headings, in the order of the page, with each heading at its level.',
  tabs: 'Where the Tab key goes, in order: a positive tabindex first, then the rest as they come on the page.',
  names:
    'What a screen reader says for each button, link, field, image and dialog. An element with no name is announced as nothing at all.',
};

/**
 * The landmarks, the heading outline, the Tab order and the accessible names of the story (feature
 * `a11yOutline`, off by default). The preview reads the page and draws the lens that is chosen over
 * the canvas; the same lens is listed here, with what is missing or out of order. Nothing is saved
 */
export function A11ySection({ story }: { story: { id: string } }) {
  const current = useStore((s) => s.a11y);
  const mine = current?.storyId === story.id ? current : undefined;

  // Leaving the story takes the labels off the canvas
  useEffect(() => () => clearA11y(), []);

  const done = mine && (mine.status === 'done' || mine.status === 'stale') ? mine : undefined;
  const stale = mine?.status === 'stale';

  return (
    <Section>
      <h3>Accessibility</h3>
      <div role="status" style={announcement}>
        {mine?.status === 'running'
          ? 'Checking'
          : mine?.status === 'error'
            ? 'The check failed'
            : stale
              ? 'The results are out of date'
              : done
                ? 'Check finished'
                : ''}
      </div>
      <Row>
        {/* The visible words are the name of the button, so that "Check again" is what is said */}
        <Button
          size="small"
          ariaLabel={false}
          disabled={mine?.status === 'running'}
          onClick={() => runA11y(story.id)}
        >
          {done ? 'Check again' : 'Check accessibility'}
        </Button>
        {mine && mine.status !== 'running' && (
          <Button size="small" variant="ghost" ariaLabel={false} onClick={() => clearA11y()}>
            Clear
          </Button>
        )}
      </Row>
      {mine?.status === 'running' && <Note>Checking…</Note>}
      {mine?.status === 'error' && (
        <Note tone="error" role="alert">
          {mine.error}
        </Note>
      )}
      {stale && (
        <Note tone="warning">
          The page changed since this check. Check again to see it as it is.
        </Note>
      )}
      {done && <Result storyId={story.id} report={done.report} lens={done.lens} stale={stale} />}
    </Section>
  );
}

function Result({
  storyId,
  report,
  lens,
  stale,
}: {
  storyId: string;
  report: A11yReport;
  lens: A11yLens;
  stale: boolean;
}) {
  const findings = report.findings.filter((finding) => findingLens(finding.kind) === lens);
  const skipped = report.skipped;
  const notLooked = [
    skipped.shadow > 0 && `${skipped.shadow} shadow ${skipped.shadow === 1 ? 'tree' : 'trees'}`,
    skipped.frames > 0 && `${skipped.frames} ${skipped.frames === 1 ? 'frame' : 'frames'}`,
    skipped.media > 0 &&
      `${skipped.media} audio, video or image map ${skipped.media === 1 ? 'control' : 'controls'}`,
    skipped.untold > 0 &&
      `${skipped.untold} ${skipped.untold === 1 ? 'name' : 'names'} that could not be worked out`,
  ].filter((item): item is string => typeof item === 'string');
  return (
    <>
      <Row role="group" aria-label="What to show">
        {A11Y_LENSES.map((name) => (
          <Button
            key={name}
            size="small"
            ariaLabel={false}
            variant={lens === name ? 'solid' : 'outline'}
            aria-pressed={lens === name}
            title={LENS_HELP[name]}
            disabled={stale}
            onClick={() => showA11yLens(name)}
          >
            {LENS_NAMES[name]} {countOf(report, name)}
            {name === 'names' && report.unnamedCount > 0 ? ` · ${report.unnamedCount} missing` : ''}
          </Button>
        ))}
      </Row>
      <Note>
        {report.scanned} {report.scanned === 1 ? 'element' : 'elements'} looked at.
        {report.truncated
          ? ' The check stopped at its limit: some elements or names were not looked at.'
          : ''}
        {notLooked.length > 0 ? ` Not looked into: ${notLooked.join(', ')}.` : ''}
      </Note>
      {findings.length > 0 && (
        <ul aria-label="Findings" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {findings.map((finding, index) => (
            <FindingRow key={index} storyId={storyId} finding={finding} />
          ))}
        </ul>
      )}
      {report.findingCount > report.findings.length && (
        <Note>
          Listed the first {report.findings.length} of {report.findingCount} findings. They are kept
          in the order of the lenses, so the last lens may show none.
        </Note>
      )}
      <Rows storyId={storyId} report={report} lens={lens} />
    </>
  );
}

function FindingRow({ storyId, finding }: { storyId: string; finding: Finding }) {
  const { target } = finding;
  return (
    <li style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 0' }}>
      <Note tone={findingSeverity(finding.kind) === 'warning' ? 'warning' : undefined}>
        {findingText(finding)}
      </Note>
      {target && (
        <div>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => select(storyId, target)}
          >
            {target.label}
          </Button>
        </div>
      )}
    </li>
  );
}

const itemStyle = { display: 'flex', alignItems: 'baseline', gap: 6, padding: '2px 0' } as const;

function Rows({ storyId, report, lens }: { storyId: string; report: A11yReport; lens: A11yLens }) {
  const shown =
    lens === 'landmarks'
      ? report.landmarks.length
      : lens === 'headings'
        ? report.headings.length
        : lens === 'tabs'
          ? report.tabs.length
          : report.names.length;
  const total = countOf(report, lens);
  return (
    <>
      <Note>{LENS_HELP[lens]}</Note>
      {total === 0 && <Note>None in the story.</Note>}
      <ul aria-label={LENS_NAMES[lens]} style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {lens === 'landmarks' &&
          report.landmarks.map((row, index) => (
            <li key={index} style={itemStyle}>
              <b>{row.role}</b>
              <RowButton
                storyId={storyId}
                target={row.target}
                text={row.name || row.target.label}
              />
            </li>
          ))}
        {lens === 'headings' &&
          report.headings.map((row, index) => (
            <li
              key={index}
              style={{ ...itemStyle, paddingLeft: (Math.min(row.level, 6) - 1) * 12 }}
            >
              <b>h{row.level}</b>
              <RowButton
                storyId={storyId}
                target={row.target}
                text={row.name || '(no text)'}
                tone={row.name ? undefined : 'error'}
              />
            </li>
          ))}
        {lens === 'tabs' &&
          report.tabs.map((row, index) => (
            <li key={index} style={itemStyle}>
              <b>{row.order}</b>
              <RowButton
                storyId={storyId}
                target={row.target}
                text={row.name || row.target.label}
              />
              <span style={{ opacity: 0.7 }}>
                {row.role}
                {row.tabindex === undefined ? '' : ` · tabindex ${row.tabindex}`}
              </span>
            </li>
          ))}
        {lens === 'names' &&
          report.names.map((row, index) => (
            <li key={index} style={itemStyle}>
              <b>{row.role}</b>
              <RowButton
                storyId={storyId}
                target={row.target}
                text={row.name || 'no name'}
                tone={row.name ? undefined : 'error'}
              />
            </li>
          ))}
      </ul>
      {total > shown && (
        <Note>
          Listed {shown} of {total}.
        </Note>
      )}
    </>
  );
}

function RowButton({
  storyId,
  target,
  text,
  tone,
}: {
  storyId: string;
  target: Target;
  text: string;
  tone?: 'error';
}) {
  return (
    <Button
      size="small"
      variant="ghost"
      ariaLabel={false}
      title={target.label}
      style={tone === 'error' ? { color: '#e03131' } : undefined}
      onClick={() => select(storyId, target)}
    >
      {text}
    </Button>
  );
}
