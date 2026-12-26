import React, { useEffect, useRef, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { useStorybookApi } from 'storybook/manager-api';
import { exportPage, requestHtml, useStore } from './store.ts';
import { Note, Row, Section, TextArea } from './ui.tsx';

interface Result {
  /** What the text is (it names the field) */
  what: string;
  text: string;
  notes: string[];
}

/** `Screens/Welcome` as `Welcome`: a name the exported function can have */
const functionName = (title: string) => {
  const last = title.split('/').pop() ?? '';
  const name = last.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
    (next ?? '').toUpperCase(),
  );
  return /^[A-Z][A-Za-z0-9]*$/.test(name) ? name : name ? `Page${name}` : 'Page';
};

/** The clipboard is not there when the page is not a secure context: the text stays selectable */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Code and markup out of the page (roadmap M6a). A design page can be copied as a TSX component that
 * renders what the page renders now; any story can be copied as the HTML it renders now. Both are
 * shown as text and copied: nothing is written to a file
 */
export function ExportSection({
  story,
  isDesignPage,
  serverAvailable,
}: {
  story: { id: string; title: string };
  isDesignPage: boolean;
  /** The imports are read by the dev server: a static build has none */
  serverAvailable: boolean;
}) {
  const api = useStorybookApi();
  const designOn = useStore((s) => s.features.design);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();
  const [status, setStatus] = useState<{ text: string; tone?: 'error' }>();

  // The panel is drawn again for each story: an answer that comes after the story was left is not
  // shown and is not put on the clipboard
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = async (make: () => Promise<Result>) => {
    setBusy(true);
    setStatus(undefined);
    setResult(undefined);
    try {
      const made = await make();
      if (!alive.current) return;
      setResult(made);
      setStatus({
        text: (await copy(made.text))
          ? `Copied ${made.what}`
          : `Select the text below and copy it (the browser did not allow copying)`,
      });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : 'Failed', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const importPathOf = (id: string) => {
    const entry = api.getData(id) as { importPath?: unknown } | undefined;
    return typeof entry?.importPath === 'string' ? entry.importPath : undefined;
  };

  return (
    <Section>
      <h3>Export</h3>
      <Row>
        {isDesignPage && designOn && serverAvailable && (
          <Button
            size="small"
            ariaLabel="Copy as component"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { code, notes } = await exportPage(
                  story.id,
                  functionName(story.title),
                  importPathOf,
                );
                if (!code) throw new Error(notes[0] ?? 'Nothing to export');
                return { what: 'the component', text: code, notes };
              })
            }
          >
            Copy as component (TSX)
          </Button>
        )}
        <Button
          size="small"
          ariaLabel="Copy as HTML"
          disabled={busy}
          onClick={() =>
            run(async () => ({ what: 'the HTML', text: await requestHtml(story.id), notes: [] }))
          }
        >
          Copy as HTML
        </Button>
      </Row>
      {status && <Note tone={status.tone}>{status.text}</Note>}
      {result && (
        <>
          <TextArea
            readOnly
            aria-label="Exported text"
            rows={10}
            value={result.text}
            onFocus={(event) => event.currentTarget.select()}
            style={{ fontFamily: 'monospace', fontSize: 11 }}
          />
          {result.notes.length > 0 && (
            <ul aria-label="Not exported" style={{ margin: 0, paddingLeft: 16 }}>
              {result.notes.map((note, index) => (
                <li key={index}>
                  <Note tone="warning">{note}</Note>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}
