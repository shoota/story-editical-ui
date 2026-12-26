import React from 'react';
import { Button } from 'storybook/internal/components';
import { undoWrite, useStore } from './store.ts';
import { Note, Row, Section } from './ui.tsx';

/**
 * The files the addon wrote in this session (a save, a pasted component, a copy of a story, a new
 * screen), the last first. "Take back" asks the server to put the file back, which it does only
 * while the file still holds what the write left. The list is the manager's: it starts empty, and
 * the server forgets its side when it restarts. What a take-back said is in the store, because the
 * panel is drawn again when it moves the manager to another story
 */
export function FileChangesSection() {
  const writes = useStore((s) => s.fileWrites);
  const status = useStore((s) => s.fileStatus);
  const busy = useStore((s) => s.undoing);
  if (writes.length === 0 && !status) return null;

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
            onClick={() => undoWrite(write.undoId)}
          >
            Take back
          </Button>
        </Row>
      ))}
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </Section>
  );
}
