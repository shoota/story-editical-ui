import React, { useState } from 'react';
import { Button } from 'storybook/internal/components';
import { undoWrite, useStore } from './store.ts';
import { Note, Row, Section } from './ui.tsx';

/**
 * The files the addon wrote in this session (a save, a pasted component, a copy of a story, a new
 * screen), the last first. "Take back" asks the server to put the file back, which it does only while the
 * file still holds what the write left. The list is the manager's: it starts empty, and the server
 * forgets its side when it restarts
 */
export function FileChangesSection() {
  const writes = useStore((s) => s.fileWrites);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; tone?: 'error' }>();
  if (writes.length === 0 && !status) return null;

  const undo = async (undoId: string) => {
    setBusy(true);
    setStatus(undefined);
    try {
      setStatus({ text: await undoWrite(undoId) });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : 'Failed', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <h3>File changes</h3>
      {writes.map((write) => (
        <Row key={write.undoId}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>{write.label}</div>
            <Note>{write.file}</Note>
          </div>
          <Button
            size="small"
            variant="ghost"
            ariaLabel={`Take back: ${write.label}`}
            disabled={busy}
            onClick={() => undo(write.undoId)}
          >
            Take back
          </Button>
        </Row>
      ))}
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </Section>
  );
}
