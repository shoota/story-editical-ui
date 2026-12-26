import React from 'react';
import { Button } from 'storybook/internal/components';
import { setRedlines, useStore } from './store.ts';
import { Note, Row } from './ui.tsx';

/**
 * A switch for the distances between the selected element and the one under the pointer, drawn on
 * the canvas (feature `redlines`). Nothing here is saved, and nothing is written to the page.
 */
export function Redlines() {
  const enabled = useStore((s) => s.featuresKnown && s.features.redlines);
  const editMode = useStore((s) => s.editMode);
  const on = useStore((s) => s.redlines);
  // Distances are drawn while an element is selected in edit mode, and not after it
  if (!enabled || !editMode) return null;
  return (
    <div>
      <Note>Distances</Note>
      <Row>
        <Button
          size="small"
          ariaLabel={false}
          variant={on ? 'solid' : 'outline'}
          aria-pressed={on}
          title="Show the distance in px to the element under the pointer"
          onClick={() => setRedlines(!on)}
        >
          Show distances
        </Button>
      </Row>
      {on && (
        <Note>
          Point at another element to see how far it is from this one: the gap between two elements,
          or the four insets of one inside the other. Boxes that cross show nothing, and the size
          labels are hidden while the distances are shown. Drawn with the pointer only.
        </Note>
      )}
    </div>
  );
}
