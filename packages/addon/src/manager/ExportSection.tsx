import React, { useEffect, useRef, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { useStorybookApi } from 'storybook/manager-api';
import { PNG_NOTE } from '../shared/snapshot.ts';
import { renderPng } from './snapshot-png.ts';
import { exportPage, requestHtml, requestSnapshot, useStore } from './store.ts';
import { Note, Row, Section, TextArea } from './ui.tsx';

interface Result {
  /** What the text is (it names the field) */
  what: string;
  text: string;
  notes: string[];
  /** A PNG that was made (an address of the browser's, for as long as the section shows it) */
  png?: { url: string; width: number; height: number };
}

/** `Screens/Welcome` as `Welcome`: a name the exported function can have */
/** How long the picture waits for the clipboard once it is made (a browser may ask first, and not answer) */
const CLIPBOARD_WAIT_MS = 3_000;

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
  const snapshotOn = useStore((s) => s.featuresKnown && s.features.htmlSnapshot);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();
  const [status, setStatus] = useState<{ text: string; tone?: 'error' }>();

  // The panel is drawn again for each story (what the section shows is gone when the story
  // changes): an answer that comes after the story was left is not shown and is not put on the clipboard
  const alive = useRef(true);
  const pngUrl = useRef<string | undefined>(undefined);
  const forgetPng = () => {
    if (pngUrl.current) URL.revokeObjectURL(pngUrl.current);
    pngUrl.current = undefined;
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      forgetPng();
    };
  }, []);

  const run = async (make: () => Promise<Result>) => {
    setBusy(true);
    setStatus(undefined);
    setResult(undefined);
    forgetPng();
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

  /**
   * The canvas as a PNG, put on the clipboard and shown. The clipboard is given the image while it
   * is still being made (a click is what allows writing to it, and making it takes a while), so the
   * write is started in the click and not after the answer
   */
  const copyPng = async () => {
    setBusy(true);
    setStatus(undefined);
    setResult(undefined);
    forgetPng();
    try {
      const made = requestSnapshot(story.id).then(async (snapshot) => ({
        snapshot,
        blob: await renderPng(snapshot),
      }));
      const written =
        typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write
          ? navigator.clipboard
              .write([
                new ClipboardItem({
                  'image/png': made.then((m) => {
                    // Not the picture of a story that is no longer shown
                    if (!alive.current) throw new Error('The story is no longer shown');
                    return m.blob;
                  }),
                }),
              ])
              .then(
                () => true,
                () => false,
              )
          : Promise.resolve(false);
      const { snapshot, blob } = await made;
      // A browser that asks before it lets the clipboard be written may never answer: the picture is shown
      let timer: ReturnType<typeof setTimeout> | undefined;
      const copied = await Promise.race([
        written,
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), CLIPBOARD_WAIT_MS);
        }),
      ]);
      clearTimeout(timer);
      if (!alive.current) return;
      pngUrl.current = URL.createObjectURL(blob);
      setResult({
        what: 'the PNG',
        text: '',
        notes: [...snapshot.notes, PNG_NOTE],
        png: { url: pngUrl.current, width: snapshot.width, height: snapshot.height },
      });
      setStatus({
        text: copied
          ? `Copied the PNG (${snapshot.width} x ${snapshot.height} px)`
          : 'Copy the image below (the browser did not allow copying it)',
      });
    } catch (error) {
      if (alive.current) {
        setStatus({ text: error instanceof Error ? error.message : 'Failed', tone: 'error' });
      }
    } finally {
      if (alive.current) setBusy(false);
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
        {snapshotOn && (
          <>
            <Button
              size="small"
              ariaLabel="Copy as styled HTML"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const snapshot = await requestSnapshot(story.id);
                  return { what: 'the styled HTML', text: snapshot.html, notes: snapshot.notes };
                })
              }
            >
              Copy as styled HTML
            </Button>
            <Button size="small" ariaLabel="Copy as PNG" disabled={busy} onClick={copyPng}>
              Copy as PNG
            </Button>
          </>
        )}
      </Row>
      {status && <Note tone={status.tone}>{status.text}</Note>}
      {result && (
        <>
          {result.png ? (
            <img
              src={result.png.url}
              alt="The PNG of the canvas"
              width={result.png.width}
              height={result.png.height}
              style={{
                maxWidth: '100%',
                height: 'auto',
                border: '1px solid rgba(128,128,128,0.4)',
              }}
            />
          ) : (
            <TextArea
              readOnly
              aria-label="Exported text"
              rows={10}
              value={result.text}
              onFocus={(event) => event.currentTarget.select()}
              style={{ fontFamily: 'monospace', fontSize: 11 }}
            />
          )}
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
