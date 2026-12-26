import React from 'react';
import { Button } from 'storybook/internal/components';
import { PSEUDO_STATES, type PseudoState } from '../shared/pseudo.ts';
import type { ElementInfo } from '../shared/protocol.ts';
import { setPseudoStates, useStore } from './store.ts';
import { Note, Row } from './ui.tsx';

/**
 * Forces `:hover`, `:focus`, … on the selected element, so a state can be looked at and styled
 * without the pointer or the keyboard being there. Nothing here is saved: the state lasts while
 * the element stays selected (feature `pseudoStates`).
 */
export function PseudoStates({ selection }: { selection: ElementInfo }) {
  const enabled = useStore((s) => s.features.pseudoStates);
  const editMode = useStore((s) => s.editMode);
  // A state is forced while an element is selected in edit mode, and not after it
  if (!enabled || !editMode) return null;
  // What the preview says is forced is what is shown, so the buttons are never ahead of the page
  const forced = new Set<string>(selection.pseudo ?? []);
  const toggle = (name: PseudoState) => {
    const next = new Set(forced);
    if (!next.delete(name)) next.add(name);
    setPseudoStates(PSEUDO_STATES.filter((state) => next.has(state)));
  };
  return (
    <div>
      <Note>States</Note>
      <Row>
        {PSEUDO_STATES.map((name) => (
          <Button
            key={name}
            size="small"
            ariaLabel={false}
            variant={forced.has(name) ? 'solid' : 'outline'}
            aria-pressed={forced.has(name)}
            title={`Show this element as if it were :${name}`}
            onClick={() => toggle(name)}
          >
            :{name}
          </Button>
        ))}
        {forced.size > 0 && (
          <Button
            size="small"
            variant="ghost"
            ariaLabel={false}
            onClick={() => setPseudoStates([])}
          >
            Clear
          </Button>
        )}
      </Row>
      {forced.size > 0 && (
        <Note>
          Only for this element, and only while it is selected in edit mode. Nothing is saved. Rules
          that need the state to be absent (<code>:not(:hover)</code>) still apply, and the
          browser's own focus ring and disabled look are not shown.
        </Note>
      )}
    </div>
  );
}
