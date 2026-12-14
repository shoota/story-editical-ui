import React from 'react';
import { Button } from 'storybook/internal/components';
import { setEditMode, useStore } from './store.ts';

/** Toolbar toggle for edit mode. Lets users edit on the canvas without opening the panel. */
export function EditModeTool() {
  const editMode = useStore((s) => s.editMode);
  return (
    <Button
      size="small"
      variant={editMode ? 'solid' : 'ghost'}
      ariaLabel="Edit mode (toolbar)"
      aria-pressed={editMode}
      onClick={() => setEditMode(!editMode)}
    >
      ✎ Edit
    </Button>
  );
}
