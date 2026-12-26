import React, { useEffect, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { useArgs } from 'storybook/manager-api';
import { isArgName, MAX_READ_ARGS, sanitizeArgs } from '../shared/args.ts';
import { type DesignDoc, findNode, isBoundValue, propsOf, textOf } from '../shared/design.ts';
import type { ElementInfo } from '../shared/protocol.ts';
import { linkPropToArg, linkTextToArg, unlinkProp, unlinkText, useStore } from './store.ts';
import { Input, Note, Row } from './ui.tsx';

/** One line of what a link shows: the value, clipped */
const show = (value: unknown) => {
  const text = typeof value === 'string' ? `“${value}”` : String(value);
  return text.length > 48 ? `${text.slice(0, 48)}…` : text;
};

/**
 * The text and the props of the selected layer that can follow a story arg, so the Controls panel
 * edits them. A text or a prop that follows one shows what the arg holds; "Unlink" keeps that value
 */
export function ArgLinks({
  storyId,
  design,
  selection,
}: {
  storyId: string;
  design: DesignDoc;
  selection?: ElementInfo;
}) {
  const enabled = useStore((s) => s.features.args);
  const [args] = useArgs();
  const node = selection?.node ? findNode(design, selection.node) : undefined;
  if (!enabled || !node || node.kind === 'text') return null;
  const live = sanitizeArgs(args, MAX_READ_ARGS);

  // The text of an element or a component that is made of one text
  const only = node.children?.length === 1 ? node.children[0] : undefined;
  const text = only?.kind === 'text' ? only : undefined;
  const props =
    node.kind === 'component'
      ? Object.entries(propsOf(node, live)).filter(([prop, value]) => isBoundValue(prop, value))
      : [];
  if (!text && props.length === 0) return null;

  return (
    <div role="group" aria-label="Controls links">
      <Note>Link a text or a prop to an arg to edit it in the Controls panel.</Note>
      {text && (
        <LinkRow
          key={text.id}
          label="Text"
          value={textOf(text, live)}
          arg={text.arg}
          suggestion={`text${text.id.slice(1)}`}
          link={(name) => linkTextToArg(storyId, text.id, name)}
          unlink={() => unlinkText(storyId, text.id)}
        />
      )}
      {props.map(([prop, value]) => (
        <LinkRow
          key={`${node.id}:${prop}`}
          label={prop}
          value={value}
          arg={
            node.kind === 'component' && node.bind && Object.hasOwn(node.bind, prop)
              ? node.bind[prop]
              : undefined
          }
          suggestion={prop}
          link={(name) => linkPropToArg(storyId, node.id, prop, name)}
          unlink={() => unlinkProp(storyId, node.id, prop)}
        />
      ))}
    </div>
  );
}

function LinkRow(props: {
  label: string;
  value: unknown;
  arg?: string;
  suggestion: string;
  link: (name: string) => string | undefined;
  unlink: () => string | undefined;
}) {
  const { label, value, arg, suggestion, link, unlink } = props;
  const [name, setName] = useState(suggestion);
  const [problem, setProblem] = useState<string>();
  useEffect(() => setName(suggestion), [suggestion]);
  useEffect(() => setProblem(undefined), [arg]);
  const run = (result: string | undefined) => setProblem(result);

  return (
    <>
      <Row>
        <span style={{ minWidth: 56, opacity: 0.7, fontSize: 11 }}>{label}</span>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {show(value)}
        </span>
      </Row>
      <Row>
        {arg ? (
          <>
            <span style={{ flex: 1 }}>
              Follows arg <code>{arg}</code>
            </span>
            <Button
              size="small"
              ariaLabel={`Unlink ${label} from ${arg}`}
              onClick={() => run(unlink())}
            >
              Unlink
            </Button>
          </>
        ) : (
          <>
            <Input
              aria-label={`Arg name for ${label}`}
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && isArgName(name)) run(link(name));
              }}
              style={{ flex: 1 }}
            />
            <Button
              size="small"
              ariaLabel={`Link ${label} to the arg ${name}`}
              disabled={!isArgName(name)}
              onClick={() => run(link(name))}
            >
              Link
            </Button>
          </>
        )}
      </Row>
      {problem && <Note tone="error">{problem}</Note>}
    </>
  );
}
