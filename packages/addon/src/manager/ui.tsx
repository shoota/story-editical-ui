import React, { useEffect, useRef, useState } from 'react';
import { styled } from 'storybook/theming/emotion';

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
  input: { width: '100%', boxSizing: 'border-box' },
});

export const Grid = styled.div<{ columns: number }>(({ columns }) => ({
  display: 'grid',
  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
  gap: 6,
}));

/** 入力中は自分の文字列を保ち、外からの変化はフォーカスがないときだけ取り込む */
export function ValueInput(props: {
  label: string;
  /** 画面には短い label を出し、読み上げと操作には正式な名前を使う */
  name: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(props.value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(props.value);
  }, [props.value]);

  return (
    <Field>
      {props.label}
      <Input
        aria-label={props.name}
        title={props.name}
        value={text}
        placeholder={props.placeholder}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setText(props.value);
        }}
        onChange={(event) => {
          setText(event.target.value);
          props.onChange(event.target.value);
        }}
      />
    </Field>
  );
}
