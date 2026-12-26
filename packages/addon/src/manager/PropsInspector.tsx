import React, { useEffect, useState } from 'react';
import { Button } from 'storybook/internal/components';
import { useArgs } from 'storybook/manager-api';
import { MAX_READ_ARGS, sanitizeArgs } from '../shared/args.ts';
import {
  type DesignDoc,
  findNode,
  type Json,
  MAX_PROPS_JSON,
  nodeLabel,
} from '../shared/design.ts';
import type { ElementInfo } from '../shared/protocol.ts';
import { type PropRow, type PropSpec, propRows } from '../shared/props.ts';
import { editProp, requestPropSpecs, unlinkProp, useStore } from './store.ts';
import { Input, Note, Row, TextArea } from './ui.tsx';

/** What a prop shows as text: a long value is clipped */
const show = (value: Json | undefined) => {
  if (value === undefined) return '(default)';
  const text = typeof value === 'string' ? `“${value}”` : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
};

/**
 * The props of the selected component, each with the field its story says it takes (a select for a
 * list of choices, a checkbox, a number, text, JSON for a list or an object). What the story says
 * comes from its `argTypes`, read in the preview; a prop it does not describe is typed by its value.
 * A value goes into the document like any other edit (undo, validation, saving); a prop that
 * follows an arg changes the arg
 */
export function PropsInspector({
  storyId,
  design,
  selection,
}: {
  storyId: string;
  design: DesignDoc;
  selection?: ElementInfo;
}) {
  const enabled = useStore((s) => s.features.design);
  // Until the server has said which features are on, the defaults are not a reason to ask
  const known = useStore((s) => s.featuresKnown);
  const argsOn = useStore((s) => s.features.args);
  const [args] = useArgs();
  const node = selection?.node ? findNode(design, selection.node) : undefined;
  const component = node?.kind === 'component' ? node : undefined;
  const story = component?.story;
  const [described, setDescribed] = useState<{ story: string; specs: PropSpec[] }>();
  const [failure, setFailure] = useState<string>();

  // Asked once per component that is selected, and not at all when design pages are off
  useEffect(() => {
    setFailure(undefined);
    if (!enabled || !known || !story) return;
    let live = true;
    const request = requestPropSpecs(story);
    request.answer.then(
      (specs) => live && setDescribed({ story, specs }),
      (error: Error) => live && setFailure(error.message),
    );
    return () => {
      live = false;
      request.cancel();
    };
  }, [enabled, known, story]);

  if (!enabled || !component || !story) return null;
  // The fields are drawn once the story has said what the component takes (before that a select
  // would be a text field for a moment); when it cannot say, they are typed by their values
  const answered = described?.story === story || failure !== undefined;
  const specs = described?.story === story ? described.specs : [];
  const rows = answered ? propRows(component, specs, sanitizeArgs(args, MAX_READ_ARGS)) : [];

  return (
    <div role="group" aria-label="Props">
      <Note>Props of {nodeLabel(component)}</Note>
      {failure && <Note tone="warning">Could not read what the component takes: {failure}</Note>}
      {!answered && <Note>Reading what the component takes…</Note>}
      {answered && rows.length === 0 && <Note>The component has no props to edit here.</Note>}
      {rows.map((row) => (
        <PropField
          key={`${component.id}:${row.name}`}
          row={row}
          argsOn={argsOn}
          set={(value) => editProp(storyId, component.id, row.name, value)}
          unlink={() => unlinkProp(storyId, component.id, row.name)}
        />
      ))}
    </div>
  );
}

function PropField({
  row,
  argsOn,
  set,
  unlink,
}: {
  row: PropRow;
  argsOn: boolean;
  set: (value: Json | undefined) => string | undefined;
  unlink: () => string | undefined;
}) {
  const { name, kind, value, options } = row;
  const shown =
    value === undefined ? '' : kind === 'json' ? JSON.stringify(value, null, 1) : String(value);
  const [text, setText] = useState(shown);
  const [problem, setProblem] = useState<string>();
  // The field follows the page (an undo, a change in the Controls panel)
  useEffect(() => setText(shown), [shown]);
  useEffect(() => setProblem(undefined), [value]);
  const run = (result: string | undefined) => setProblem(result);

  // What the document would refuse anyway is not parsed or sent: a paste of several megabytes
  // would freeze the panel first
  const tooLong = text.length > MAX_PROPS_JSON;
  const commit = (field?: HTMLInputElement) => {
    if (text === shown) return;
    if (tooLong) return run('That is too long');
    if (kind === 'number') {
      // A number field reports nothing for what is not a number yet ("-", "5e"): leave it be
      if (text.trim() === '' && field?.validity.badInput) return run('That is not a number');
      if (text.trim() === '') return run(set(undefined));
      const number = Number(text);
      return run(Number.isFinite(number) ? set(number) : 'That is not a number');
    }
    return run(set(text));
  };
  const apply = () => {
    if (tooLong) return run('That is too long');
    let parsed: Json;
    try {
      parsed = JSON.parse(text) as Json;
    } catch {
      return setProblem('That is not valid JSON');
    }
    run(set(parsed));
  };
  const label = `Prop ${name}`;

  let field: React.ReactNode;
  if (row.readonly) {
    field = (
      <Input
        aria-label={label}
        readOnly
        value={show(value)}
        style={{ flex: 1, minWidth: 0, opacity: 0.8 }}
      />
    );
  } else if (kind === 'boolean') {
    field = (
      <input
        type="checkbox"
        aria-label={label}
        checked={value === true}
        onChange={(event) => run(set(event.target.checked))}
      />
    );
  } else if (kind === 'select') {
    const choices = options ?? [];
    const index = value === undefined ? -1 : choices.findIndex((option) => option === value);
    field = (
      <select
        aria-label={label}
        value={value === undefined ? '' : index < 0 ? 'other' : String(index)}
        onChange={(event) => {
          const picked = event.target.value;
          if (picked === '') run(set(undefined));
          else if (picked !== 'other') run(set(choices[Number(picked)]));
        }}
        style={{ flex: 1, minWidth: 0 }}
      >
        <option value="">(default)</option>
        {index < 0 && value !== undefined && (
          <option value="other">{`${show(value)} (not listed)`}</option>
        )}
        {choices.map((option, i) => (
          <option key={`${typeof option}:${String(option)}`} value={String(i)}>
            {String(option)}
          </option>
        ))}
      </select>
    );
  } else if (kind === 'json') {
    field = (
      <TextArea
        aria-label={label}
        aria-invalid={problem !== undefined}
        value={text}
        rows={3}
        onChange={(event) => setText(event.target.value)}
        style={{ flex: 1, minWidth: 0 }}
      />
    );
  } else {
    field = (
      <Input
        aria-label={label}
        type={kind === 'number' ? 'number' : 'text'}
        value={text}
        placeholder="(default)"
        onChange={(event) => setText(event.target.value)}
        onBlur={(event) => commit(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit(event.currentTarget);
        }}
        style={{ flex: 1, minWidth: 0 }}
      />
    );
  }

  return (
    <>
      <Row title={row.description}>
        <span style={{ minWidth: 72, opacity: 0.7, fontSize: 11 }}>{name}</span>
        {field}
        {kind === 'json' && !row.readonly && (
          <Button
            size="small"
            ariaLabel={`Apply ${name}`}
            disabled={text === shown}
            onClick={apply}
          >
            Apply
          </Button>
        )}
        {row.set && !row.arg && !row.readonly && (
          <Button size="small" ariaLabel={`Reset ${name}`} onClick={() => run(set(undefined))}>
            Reset
          </Button>
        )}
      </Row>
      {row.arg && (
        <Row>
          <Note>
            Follows arg <code>{row.arg}</code>
            {argsOn ? ': an edit changes the arg' : ', and args are turned off: unlink to edit'}
          </Note>
          {!argsOn && (
            <Button size="small" ariaLabel={`Unlink ${name}`} onClick={() => run(unlink())}>
              Unlink
            </Button>
          )}
        </Row>
      )}
      {row.readonly && <Note>{row.readonly}</Note>}
      {problem && <Note tone="error">{problem}</Note>}
    </>
  );
}
