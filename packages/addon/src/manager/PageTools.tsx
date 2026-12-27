import React, { useEffect, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { type DesignDoc, type DesignNode, findNode, nodeLabel } from '../shared/design.ts';
import { isContainer, where } from '../shared/design-ops.ts';
import type { ElementInfo } from '../shared/protocol.ts';
import {
  duplicateDesignNode,
  editElement,
  renameDesignNode,
  reorderDesignNode,
  setDesignNodeSlot,
  selectionTarget,
  unwrapDesignNode,
  wrapDesignNode,
} from './store.ts';
import { Input, Note, Row } from './ui.tsx';

type Status = { text: string; tone?: 'error' } | undefined;

/** What can be done to the layer that is selected on a design page, and the auto layout of the element */
export function PageTools({
  storyId,
  design,
  selection,
}: {
  storyId: string;
  design: DesignDoc;
  selection?: ElementInfo;
}) {
  const node = selection?.node ? findNode(design, selection.node) : undefined;
  const spot = node ? where(design, node.id) : undefined;
  const [status, setStatus] = useState<Status>();
  const [name, setName] = useState('');
  const shownName = node?.name ?? '';
  // The field follows the selection (and an undo of the name)
  useEffect(() => setName(shownName), [node?.id, shownName]);
  useEffect(() => setStatus(undefined), [node?.id]);

  if (!node || !spot || !selection) {
    return <Note>Select a layer to move, duplicate or wrap it.</Note>;
  }
  const label = nodeLabel(node);
  const run = (problem: string | undefined) =>
    setStatus(problem ? { text: problem, tone: 'error' } : undefined);
  const commitName = () => {
    if (name.trim() !== shownName) run(renameDesignNode(storyId, node.id, name));
  };
  const canUnwrap = node.kind === 'element' && Boolean(node.children?.length);
  // A node inside a custom element can be put into one of its named slots
  const parentNode = spot.parent ? findNode(design, spot.parent) : undefined;
  const inElement = parentNode?.kind === 'component' && parentNode.element === true;

  return (
    <>
      <Row>
        <Input
          aria-label="Name of the selected layer"
          placeholder={label}
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitName();
          }}
          style={{ flex: 1 }}
        />
      </Row>
      <Row>
        <Button
          size="small"
          ariaLabel={`Move ${label} up`}
          disabled={spot.index === 0}
          onClick={() => run(reorderDesignNode(storyId, node.id, -1))}
        >
          Up
        </Button>
        <Button
          size="small"
          ariaLabel={`Move ${label} down`}
          disabled={spot.index >= spot.count - 1}
          onClick={() => run(reorderDesignNode(storyId, node.id, 1))}
        >
          Down
        </Button>
        <Button
          size="small"
          ariaLabel={`Duplicate ${label}`}
          onClick={() => run(duplicateDesignNode(storyId, node.id))}
        >
          Duplicate
        </Button>
        <Button
          size="small"
          ariaLabel={`Wrap ${label} in a container`}
          onClick={() => run(wrapDesignNode(storyId, node.id))}
        >
          Wrap
        </Button>
        <Button
          size="small"
          ariaLabel={`Unwrap ${label}`}
          disabled={!canUnwrap}
          onClick={() => run(unwrapDesignNode(storyId, node.id))}
        >
          Unwrap
        </Button>
      </Row>
      {inElement && node.kind !== 'text' && !(node.kind === 'component' && node.embed) && (
        <SlotField storyId={storyId} node={node} parentLabel={nodeLabel(parentNode)} run={run} />
      )}
      {isContainer(node) && <AutoLayout storyId={storyId} selection={selection} />}
      {status && <Note tone={status.tone}>{status.text}</Note>}
    </>
  );
}

/** The slot of its parent (a custom element) that the selected node fills; empty is the default slot */
function SlotField({
  storyId,
  node,
  parentLabel,
  run,
}: {
  storyId: string;
  node: DesignNode;
  parentLabel: string;
  run: (problem: string | undefined) => void;
}) {
  const current =
    node.kind === 'element'
      ? (node.attrs?.slot ?? '')
      : node.kind === 'component' && typeof node.props?.slot === 'string'
        ? node.props.slot
        : '';
  const [slot, setSlot] = useState(current);
  useEffect(() => setSlot(current), [node.id, current]);
  const commit = () => {
    if (slot.trim() !== current) run(setDesignNodeSlot(storyId, node.id, slot));
  };
  return (
    <Row>
      <Input
        aria-label={`Slot of ${nodeLabel(node)} in ${parentLabel}`}
        placeholder="slot (empty: the default slot)"
        value={slot}
        maxLength={40}
        onChange={(event) => setSlot(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
        }}
        style={{ flex: 1 }}
      />
    </Row>
  );
}

const GAP = '8px';

/**
 * Row, column or neither, on the element that is selected. The values are overrides like any
 * other (so they can be undone, saved, and changed in the fields below, which take tokens)
 */
function AutoLayout({ storyId, selection }: { storyId: string; selection: ElementInfo }) {
  const flex = selection.display === 'flex' || selection.display === 'inline-flex';
  const direction = selection.computed.flexDirection;
  const apply = (style: Record<string, string>) =>
    editElement(storyId, selectionTarget(selection), { style });
  const gapUnset = [selection.computed.rowGap, selection.computed.columnGap].every(
    (value) => !value || value === 'normal' || value === '0px',
  );
  const lay = (flexDirection: 'row' | 'column') =>
    apply({
      display: 'flex',
      flexDirection,
      ...(gapUnset ? { rowGap: GAP, columnGap: GAP } : {}),
    });
  return (
    <Row role="group" aria-label="Auto layout">
      <span style={{ opacity: 0.7, fontSize: 11 }}>Auto layout</span>
      <Button
        size="small"
        ariaLabel="Lay out in a row"
        variant={flex && direction.startsWith('row') ? 'solid' : 'outline'}
        onClick={() => lay('row')}
      >
        Row
      </Button>
      <Button
        size="small"
        ariaLabel="Lay out in a column"
        variant={flex && direction.startsWith('column') ? 'solid' : 'outline'}
        onClick={() => lay('column')}
      >
        Column
      </Button>
    </Row>
  );
}
