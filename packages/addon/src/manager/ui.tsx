import React, { useEffect, useId, useRef, useState } from 'react';
import { styled } from 'storybook/theming/emotion';
import { colorToHex } from '../shared/overrides.ts';

export const Columns = styled.div({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
});

export const Section = styled.section(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 12,
  minWidth: 0,
  borderRight: `1px solid ${theme.appBorderColor}`,
  borderBottom: `1px solid ${theme.appBorderColor}`,
  h3: { margin: 0, fontSize: 12, fontWeight: 700 },
}));

export const Details = styled.details(({ theme }) => ({
  '> summary': {
    cursor: 'pointer',
    fontSize: 11,
    fontWeight: 700,
    color: theme.textMutedColor,
    marginBottom: 4,
  },
}));

export const Row = styled.div({ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' });

export const Note = styled.p<{ tone?: 'error' | 'warning' }>(({ theme, tone }) => ({
  margin: 0,
  wordBreak: 'break-all',
  color:
    tone === 'error'
      ? theme.color.negativeText
      : tone === 'warning'
        ? theme.color.warningText
        : theme.textMutedColor,
}));

export const Input = styled.input(({ theme }) => ({
  minWidth: 0,
  padding: '5px 8px',
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: theme.input.background,
  color: theme.input.color,
  font: 'inherit',
  '&[aria-invalid="true"]': { borderColor: theme.color.negative },
}));

export const TextArea = styled.textarea(({ theme }) => ({
  minHeight: 72,
  resize: 'vertical',
  padding: 8,
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: theme.input.background,
  color: theme.input.color,
  font: 'inherit',
  '&[aria-invalid="true"]': { borderColor: theme.color.negative },
}));

export const Code = styled.button(({ theme }) => ({
  padding: 0,
  border: 0,
  background: 'none',
  color: theme.color.secondary,
  fontFamily: theme.typography.fonts.mono,
  fontSize: 11,
  textAlign: 'left',
  wordBreak: 'break-all',
  cursor: 'pointer',
}));

export const Log = styled.pre(({ theme }) => ({
  margin: 0,
  maxHeight: 180,
  overflow: 'auto',
  padding: 8,
  background: theme.background.app,
  fontFamily: theme.typography.fonts.mono,
  fontSize: 11,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
}));

const Field = styled.label({
  display: 'grid',
  gridTemplateColumns: '1fr',
  gap: 2,
  fontSize: 11,
  'input, textarea': { width: '100%', boxSizing: 'border-box' },
});

const Controls = styled.div({ display: 'flex', gap: 4, minWidth: 0 });

export const Grid = styled.div<{ columns: number }>(({ columns }) => ({
  display: 'grid',
  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
  gap: 6,
}));

/** Keeps its own text while typing; external changes are picked up only when it is not focused. */
export function ValueInput(props: {
  label: string;
  /** The screen shows the short label; screen readers and automation use the full name. */
  name: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  /** A value for which this returns false is not passed to onChange and the input is marked invalid (partial input is never saved). */
  validate?: (value: string) => boolean;
  multiline?: boolean;
  /** Suggested values for the input. */
  options?: readonly string[];
  /** Adds a color picker button to a color input. */
  swatch?: boolean;
  /** Turns what is typed into a plain value for the color picker, for example a `var(--x)` into the color it resolves to. */
  resolve?: (value: string) => string;
  /** Extra controls after the input, such as the token picker. */
  trailing?: React.ReactNode;
  /** Step for the Up/Down arrow keys in a numeric input. Shift multiplies by 10, Alt divides by 10. */
  step?: number;
}) {
  const [text, setText] = useState(props.value);
  const [invalid, setInvalid] = useState(false);
  const focused = useRef(false);
  const listId = useId();
  useEffect(() => {
    if (!focused.current) setText(props.value);
  }, [props.value]);

  const change = (value: string) => {
    setText(value);
    const valid = props.validate?.(value) ?? true;
    setInvalid(!valid);
    if (valid) props.onChange(value);
  };
  /** Up/Down arrows change the leading number (the unit is kept). An empty input starts from the current value. */
  const stepByKey = (event: React.KeyboardEvent) => {
    if (!props.step || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    const match = /^(-?\d*\.?\d+)(.*)$/.exec((text.trim() || props.placeholder).trim());
    if (!match) return;
    event.preventDefault();
    const unit = event.shiftKey ? 10 : event.altKey ? 0.1 : 1;
    const delta = props.step * unit * (event.key === 'ArrowUp' ? 1 : -1);
    change(`${Math.round((Number(match[1]) + delta) * 100) / 100}${match[2]}`);
  };
  const common = {
    'aria-label': props.name,
    'aria-invalid': invalid || undefined,
    title: props.name,
    value: text,
    placeholder: props.placeholder,
    onFocus: () => (focused.current = true),
    onBlur: () => {
      focused.current = false;
      setInvalid(false);
      setText(props.value);
    },
  };

  return (
    <Field>
      {props.label}
      {props.multiline ? (
        <TextArea
          {...common}
          rows={3}
          style={{ minHeight: 56 }}
          onChange={(event) => change(event.target.value)}
        />
      ) : (
        <Controls>
          {props.swatch && (
            <input
              type="color"
              aria-label={`${props.name} (pick a color)`}
              value={
                colorToHex(props.resolve?.(text) ?? text) ??
                colorToHex(props.placeholder) ??
                '#000000'
              }
              style={{ flex: 'none', width: 28, padding: 0 }}
              onChange={(event) => change(event.target.value)}
            />
          )}
          <Input
            {...common}
            list={props.options ? listId : undefined}
            style={{ flex: 1 }}
            onKeyDown={stepByKey}
            onChange={(event) => change(event.target.value)}
          />
          {props.options && (
            <datalist id={listId}>
              {props.options.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          )}
          {props.trailing}
        </Controls>
      )}
    </Field>
  );
}
