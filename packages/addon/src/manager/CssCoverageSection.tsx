import React, { useEffect, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { classGroup } from '../shared/classes.ts';
import {
  type CoverageGroup,
  type CoverageKind,
  coveragePercent,
  type CssCoverageReport,
  groupNames,
  isComplete,
  tokenGroup,
} from '../shared/csscoverage.ts';
import { clearCssCoverage, runCssCoverage, useStore } from './store.ts';
import { Details, Note, Row, Section } from './ui.tsx';

/** Families shown before "Show all", and names shown for a family */
const FIRST_GROUPS = 30;
const NAMES_PER_LIST = 60;

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/**
 * CSS coverage (feature `cssCoverage`, off by default). The preview reads which classes and which
 * tokens (custom properties) of the page's stylesheets the screen uses, and this lists the ones it
 * does not, by family. It reports only; nothing is changed, saved or drawn on the canvas.
 *
 * "Not used" means not used by the screen as it is now. When the preview could not read
 * everything, the lists say so instead of stating the names as unused.
 */
export function CssCoverageSection({ story }: { story: { id: string } }) {
  const current = useStore((s) => s.cssCoverage);
  const mine = current?.storyId === story.id ? current : undefined;
  const report =
    mine && (mine.status === 'done' || mine.status === 'stale') ? mine.report : undefined;
  const stale = mine?.status === 'stale';

  // Leaving the story drops the result and the preview's watch on the page
  useEffect(() => () => clearCssCoverage(), []);

  return (
    <Section>
      <h3>CSS coverage</h3>
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          disabled={mine?.status === 'running'}
          onClick={() => runCssCoverage(story.id)}
        >
          {report ? 'Check again' : 'Check coverage'}
        </Button>
        {mine && mine.status !== 'running' && (
          <Button size="small" variant="ghost" ariaLabel={false} onClick={() => clearCssCoverage()}>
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
          <Scope report={report} />
          <KindList
            label="Classes"
            kind={report.classes}
            groupOf={classGroup}
            complete={isComplete(report)}
          />
          <KindList
            label="Tokens"
            kind={report.tokens}
            groupOf={tokenGroup}
            complete={isComplete(report)}
          />
        </>
      )}
    </Section>
  );
}

function Scope({ report }: { report: CssCoverageReport }) {
  const gaps: string[] = [];
  if (report.unreadable > 0) {
    gaps.push(
      `${report.unreadable} style ${plural(report.unreadable, 'sheet')} could not be read (from another origin, or not loaded)`,
    );
  }
  if (report.shadowRoots > 0) {
    gaps.push(
      `${report.shadowRoots} shadow ${plural(report.shadowRoots, 'root')} ${report.shadowRoots === 1 ? 'was' : 'were'} not entered, so what ${report.shadowRoots === 1 ? 'its' : 'their'} styles use is not counted`,
    );
  }
  if (report.lost > 0) {
    gaps.push(
      `${report.lost} ${plural(report.lost, 'declaration')} could not be read for the tokens ${report.lost === 1 ? 'it uses' : 'they use'} (a shorthand with var() next to one of its longhands)`,
    );
  }
  if (report.classesTruncated) gaps.push('the list of classes stopped at its limit');
  if (report.tokensTruncated) gaps.push('the list of tokens stopped at its limit');
  if (report.truncated)
    gaps.push('the check stopped at its limit and part of the page was not read');
  return (
    <>
      <Note aria-label="Scope">
        Read {report.elements} {plural(report.elements, 'element')} and {report.rules} style{' '}
        {plural(report.rules, 'rule')} that read a token. Not used means not used by the page as it
        is now: a rule for another theme, a state that is off or something not on the page yet is
        not counted.
        {report.assumed > 0
          ? ` ${report.assumed} ${plural(report.assumed, 'rule')} could not be matched to the page (keyframes, a state, a selector the browser did not take) and ${report.assumed === 1 ? 'counts' : 'count'} as in use.`
          : ''}
        {report.skipped > 0
          ? ` ${report.skipped} class ${plural(report.skipped, 'name')} in selectors cannot be listed.`
          : ''}
      </Note>
      {gaps.length > 0 && (
        <Note tone="warning" aria-label="Incomplete">
          Not complete: {gaps.join('; ')}. A name listed as not used may be used.
        </Note>
      )}
    </>
  );
}

function KindList({
  label,
  kind,
  groupOf,
  complete,
}: {
  label: string;
  kind: CoverageKind;
  groupOf: (name: string) => string;
  complete: boolean;
}) {
  const [all, setAll] = useState(false);
  const total = kind.used.length + kind.unused.length;
  const groups = groupNames(kind, groupOf);
  const shown = all ? groups : groups.slice(0, FIRST_GROUPS);
  const percent = coveragePercent(kind.used.length, total);
  return (
    <div
      aria-label={label}
      role="group"
      style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      <Note>
        {label}: {total === 0 ? 'none found' : `${percent}% used (${kind.used.length} of ${total})`}
        {!complete && total > 0 ? '; more may be in use' : ''}
      </Note>
      {total > 0 && (
        <div
          aria-hidden
          style={{
            height: 4,
            borderRadius: 2,
            background: 'rgba(128,128,128,.25)',
            overflow: 'hidden',
          }}
        >
          <div style={{ width: `${percent}%`, height: '100%', background: '#2f9e44' }} />
        </div>
      )}
      {shown.map((group) => (
        <GroupRow key={group.name} group={group} />
      ))}
      {!all && groups.length > FIRST_GROUPS && (
        <Row>
          <Button size="small" variant="ghost" ariaLabel={false} onClick={() => setAll(true)}>
            Show all {groups.length} families
          </Button>
        </Row>
      )}
    </div>
  );
}

function Names({ names }: { names: string[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? names : names.slice(0, NAMES_PER_LIST);
  return (
    <>
      <Note>
        <code>{shown.join(' ')}</code>
        {!all && names.length > NAMES_PER_LIST
          ? ` … and ${names.length - NAMES_PER_LIST} more`
          : ''}
      </Note>
      {!all && names.length > NAMES_PER_LIST && (
        <Row>
          <Button size="small" variant="ghost" ariaLabel={false} onClick={() => setAll(true)}>
            Show all {names.length} names
          </Button>
        </Row>
      )}
    </>
  );
}

function GroupRow({ group }: { group: CoverageGroup }) {
  const total = group.used.length + group.unused.length;
  return (
    <Details>
      <summary>
        {group.name}: {group.used.length} of {total} used
      </summary>
      {group.unused.length > 0 && (
        <>
          <Note>Not used:</Note>
          <Names names={group.unused} />
        </>
      )}
      {group.used.length > 0 && (
        <>
          <Note>Used:</Note>
          <Names names={group.used} />
        </>
      )}
    </Details>
  );
}
