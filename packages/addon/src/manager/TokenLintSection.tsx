import React, { useEffect } from 'react';
import { Button } from 'storybook/internal/components';
import { addons } from 'storybook/manager-api';
import { EVENTS } from '../shared/protocol.ts';
import type { Target } from '../shared/read.ts';
import {
  type Coverage,
  coveragePercent,
  GROUPS,
  type Group,
  isSwatchColor,
  type TokenLintFinding,
} from '../shared/tokenlint.ts';
import { Swatch } from './popover.tsx';
import { clearTokenLint, runTokenLint, useStore } from './store.ts';
import { Note, Row, Section } from './ui.tsx';

const GROUP_LABEL: Record<Group, string> = {
  sheets: 'Stylesheets',
  inline: 'Inline styles',
  edits: 'Your edits',
};

const select = (storyId: string, target: Target) =>
  addons.getChannel().emit(EVENTS.SELECT_ELEMENT, { storyId, selector: target.selector });

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/**
 * Token lint (feature `tokenLint`, off by default). The preview reads the style rules that apply
 * to the story and the elements' `style` attributes: how many declarations use a token and how
 * many are written out, and which written-out values are the very value of a token. It reports
 * only; nothing is changed, saved or drawn on the canvas, and a row's elements are there to be
 * picked, so that the value can be given a token like any other edit
 */
export function TokenLintSection({ story }: { story: { id: string } }) {
  const current = useStore((s) => s.tokenLint);
  const mine = current?.storyId === story.id ? current : undefined;
  const report =
    mine && (mine.status === 'done' || mine.status === 'stale') ? mine.report : undefined;
  const stale = mine?.status === 'stale';

  // Leaving the story drops the result and the preview's watch on the page
  useEffect(() => () => clearTokenLint(), []);

  return (
    <Section>
      <h3>Token lint</h3>
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          disabled={mine?.status === 'running'}
          onClick={() => runTokenLint(story.id)}
        >
          {report ? 'Check again' : 'Check tokens'}
        </Button>
        {mine && mine.status !== 'running' && (
          <Button size="small" variant="ghost" ariaLabel={false} onClick={() => clearTokenLint()}>
            Clear
          </Button>
        )}
      </Row>
      {mine?.status === 'running' && <Note>Checking…</Note>}
      {mine?.status === 'error' && <Note tone="error">{mine.error}</Note>}
      {stale && (
        <Note tone="warning">
          The page changed since this check. Check again to see it as it is.
        </Note>
      )}
      {report && (
        <>
          <ul aria-label="Coverage" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {GROUPS.map((group) => (
              <CoverageRow key={group} label={GROUP_LABEL[group]} coverage={report[group]} />
            ))}
          </ul>
          <Note aria-label="Scope">
            {report.rules} style {plural(report.rules, 'rule')} apply to this story and its{' '}
            <code>style</code> attributes were read; {report.tokens}{' '}
            {plural(report.tokens, 'token')} compared
            {report.tokensSkipped > 0
              ? `, ${report.tokensSkipped} left out because their value depends on where it is used`
              : ''}
            .
            {report.notEvaluated > 0
              ? ` ${report.notEvaluated} ${plural(report.notEvaluated, 'rule')} could not be judged (inside @container or @scope, or with a selector the browser did not take).`
              : ''}
            {report.unreadable > 0
              ? ` ${report.unreadable} style ${plural(report.unreadable, 'sheet')} from another origin could not be read and ${report.unreadable === 1 ? 'is' : 'are'} not counted.`
              : ''}
            {report.truncated
              ? ' The check stopped at its limit: some of the page was not read.'
              : ''}
          </Note>
          {report.findingCount > 0 ? (
            <>
              <Note aria-label="Summary">
                {report.findingCount} written-out {plural(report.findingCount, 'value')} equal
                {report.findingCount === 1 ? 's' : ''} a token:
              </Note>
              <ul
                aria-label="Values that equal a token"
                style={{ margin: 0, padding: 0, listStyle: 'none' }}
              >
                {report.findings.map((finding, index) => (
                  <FindingRow key={index} storyId={story.id} finding={finding} />
                ))}
              </ul>
              {report.findingCount > report.findings.length && (
                <Note>
                  Showing the first {report.findings.length} of {report.findingCount}.
                </Note>
              )}
            </>
          ) : (
            <Note aria-label="Summary">No written-out value is the value of a token.</Note>
          )}
        </>
      )}
    </Section>
  );
}

function CoverageRow({ label, coverage }: { label: string; coverage: Coverage }) {
  const total = coverage.tokens + coverage.raw;
  const percent = coveragePercent(coverage);
  return (
    <li style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 0' }}>
      <Note>
        {label}:{' '}
        {percent === undefined
          ? 'nothing to count'
          : `${percent}% (${coverage.tokens} of ${total} ${plural(total, 'declaration')} use a token)`}
      </Note>
      <div
        aria-hidden
        style={{
          height: 4,
          borderRadius: 2,
          background: 'rgba(128,128,128,.25)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${percent ?? 0}%`,
            height: '100%',
            background: '#2f9e44',
          }}
        />
      </div>
    </li>
  );
}

function FindingRow({ storyId, finding }: { storyId: string; finding: TokenLintFinding }) {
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
        {finding.type === 'color' && isSwatchColor(finding.value) && (
          <Swatch aria-hidden style={{ backgroundColor: finding.value }} />
        )}
        <code style={{ wordBreak: 'break-all' }}>{finding.value}</code>
        <Note as="span">= {finding.tokens.join(', ')}</Note>
      </Row>
      <Note>
        {finding.count} {plural(finding.count, 'declaration')}
        {finding.edits > 0 ? `, ${finding.edits} in your edits` : ''}
        {finding.properties.length > 0 ? ` · ${finding.properties.join(', ')}` : ''}
      </Note>
      {finding.examples.length > 0 && (
        <Row>
          {finding.examples.map((target, index) => (
            <Button
              key={index}
              size="small"
              variant="ghost"
              ariaLabel={false}
              title={`Select ${target.label}`}
              onClick={() => select(storyId, target)}
            >
              {target.label}
            </Button>
          ))}
        </Row>
      )}
    </li>
  );
}
