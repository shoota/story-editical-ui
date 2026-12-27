import React, { useEffect } from 'react';
import { Button } from 'storybook/internal/components';
import {
  isEmptyMedia,
  MEDIA_KEYS,
  type MediaEmulation,
  type MediaKey,
  MEDIA_VALUES,
} from '../shared/media.ts';
import { setMedia, useStore } from './store.ts';
import { Note, Row, Section } from './ui.tsx';

const ROWS: Record<MediaKey, { label: string; query: string; choices: Record<string, string> }> = {
  scheme: {
    label: 'Color scheme',
    query: 'prefers-color-scheme',
    choices: { light: 'Light', dark: 'Dark' },
  },
  motion: {
    label: 'Motion',
    query: 'prefers-reduced-motion',
    choices: { 'no-preference': 'No preference', reduce: 'Reduce' },
  },
  forced: {
    label: 'Forced colors',
    query: 'forced-colors',
    choices: { none: 'None', active: 'Active' },
  },
};

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/**
 * Media preferences (feature `mediaEmulation`, off by default). The preview answers the media
 * queries that ask about the user's preferences as chosen here, by rewriting their text, so the
 * canvas shows the screen as that user would see it. Nothing is saved or written to a file, and
 * it ends when the preview reloads. What it cannot reach is said below, not left to be found.
 */
export function MediaSection() {
  const report = useStore((s) => s.media);
  const wanted = useStore((s) => s.mediaWanted);

  // The preview starts with the browser's own preferences and says what the page asks about
  const known = report !== undefined;
  useEffect(() => {
    if (!known) setMedia({});
  }, [known]);

  // What is in force, as the preview says
  const emulation: MediaEmulation = report?.emulation ?? {};
  const choose = (key: MediaKey, value: string | undefined) => {
    // A choice builds on what was asked for last, not on an answer that may still be on its way
    const asked: MediaEmulation = wanted ?? emulation;
    const next: Record<string, string> = {};
    for (const other of MEDIA_KEYS) {
      const kept = other === key ? value : asked[other];
      if (kept !== undefined) next[other] = kept;
    }
    setMedia(next as MediaEmulation);
  };

  return (
    <Section>
      <h3>Media</h3>
      <Note>
        Answers the media queries that ask about the user&apos;s preferences, on the canvas only.
        Nothing is saved. It ends when the preview reloads.
      </Note>
      {MEDIA_KEYS.map((key) => {
        const row = ROWS[key];
        const chosen = emulation[key];
        const named = report?.named[key];
        return (
          <div key={key}>
            <Row role="group" aria-label={row.label}>
              <span style={{ minWidth: 96 }}>{row.label}</span>
              <Button
                size="small"
                ariaLabel={false}
                variant={chosen === undefined ? 'solid' : 'outline'}
                aria-pressed={chosen === undefined}
                title={`What the browser has: ${report ? report.real[key] : 'not known yet'}`}
                onClick={() => choose(key, undefined)}
              >
                Browser{report ? ` (${report.real[key]})` : ''}
              </Button>
              {MEDIA_VALUES[key].map((value) => (
                <Button
                  key={value}
                  size="small"
                  ariaLabel={false}
                  variant={chosen === value ? 'solid' : 'outline'}
                  aria-pressed={chosen === value}
                  title={`Answer (${row.query}: ${value}) as true`}
                  onClick={() => choose(key, value)}
                >
                  {row.choices[value]}
                </Button>
              ))}
            </Row>
            {named !== undefined && (
              <Note>
                {named === 0
                  ? `Nothing in the page's style sheets asks about ${row.query}, so this changes nothing there.`
                  : `${named} media ${plural(named, 'query', 'queries')} in the page's style sheets ${plural(named, 'asks', 'ask')} about ${row.query}.`}
              </Note>
            )}
          </div>
        );
      })}
      {report && !isEmptyMedia(emulation) && (
        <>
          <Row>
            <Button size="small" variant="ghost" ariaLabel={false} onClick={() => setMedia({})}>
              Clear
            </Button>
          </Row>
          <Note role="status" aria-label="Emulated">
            Changed {report.changed} media {plural(report.changed, 'query', 'queries')}.
          </Note>
          {report.skipped > 0 && (
            <Note tone="warning" role="status" aria-label="Skipped">
              {report.skipped} media {plural(report.skipped, 'query', 'queries')} could not be
              changed (too long, past the limit, or the browser would not take the new text) and{' '}
              {plural(report.skipped, 'stays', 'stay')} as the page wrote{' '}
              {plural(report.skipped, 'it', 'them')}.
            </Note>
          )}
          {report.unreadable > 0 && (
            <Note tone="warning" role="status" aria-label="Unreadable">
              {report.unreadable} style {plural(report.unreadable, 'sheet')} could not be read (from
              another origin, or not loaded), so the media queries inside{' '}
              {plural(report.unreadable, 'it', 'them')} are not changed.
            </Note>
          )}
          {report.tooDeep > 0 && (
            <Note tone="warning" role="status" aria-label="Too deep">
              Rules nested deeper than the walk follows were not read.
            </Note>
          )}
          <Note>
            Not emulated: script that calls <code>matchMedia</code>, <code>light-dark()</code> and{' '}
            <code>color-scheme: light dark</code> (they follow the browser), the colors that forced
            colors makes the browser use (only the page&apos;s own forced-colors rules apply), a{' '}
            <code>&lt;picture&gt;</code>&apos;s <code>media</code>, and the side-by-side views.
          </Note>
        </>
      )}
    </Section>
  );
}
