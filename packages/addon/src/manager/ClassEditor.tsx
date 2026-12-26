import React, { useMemo, useState } from 'react';
import { styled } from 'storybook/theming/emotion';
import {
  type ClassEntry,
  classGroup,
  isClassName,
  MAX_CLASS_CHANGES,
  normalizeClasses,
} from '../shared/classes.ts';
import type { ClassPatch, ElementInfo, ElementOverride } from '../shared/protocol.ts';
import { Item, List, Popover, Search, usePopover, Wrap } from './popover.tsx';
import { useStore } from './store.ts';
import { Note, Row } from './ui.tsx';

const Chips = styled.div({ display: 'flex', flexWrap: 'wrap', gap: 4 });

type ChipKind = 'original' | 'added' | 'removed' | 'fixed';

const Chip = styled.span<{ kind: ChipKind }>(({ theme, kind }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  maxWidth: '100%',
  padding: '1px 4px 1px 6px',
  border: `1px solid ${kind === 'added' ? theme.color.secondary : theme.appBorderColor}`,
  borderRadius: 10,
  background: kind === 'added' ? theme.background.hoverable : 'none',
  color: kind === 'fixed' ? theme.textMutedColor : theme.color.defaultText,
  fontFamily: theme.typography.fonts.mono,
  fontSize: 11,
  textDecoration: kind === 'removed' ? 'line-through' : 'none',
  opacity: kind === 'removed' ? 0.7 : 1,
  '.name': { minWidth: 0, wordBreak: 'break-all' },
  button: {
    padding: '0 3px',
    border: 0,
    background: 'none',
    color: 'inherit',
    font: 'inherit',
    cursor: 'pointer',
    textDecoration: 'none',
    '&:hover, &:focus-visible': { color: theme.color.secondary },
  },
}));

const ClassItem = styled(Item)(({ theme }) => ({
  flexWrap: 'wrap',
  '.css': {
    flexBasis: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: theme.textMutedColor,
    fontFamily: theme.typography.fonts.mono,
    fontSize: 10,
  },
}));

const Group = styled.div(({ theme }) => ({
  padding: '4px 4px 1px',
  fontSize: 10,
  fontWeight: 700,
  color: theme.textMutedColor,
}));

const MAX_SHOWN = 60;
/** A group heading only helps when the list is long */
const GROUP_HEADINGS_FROM = 15;

/** What the entry is good for, when it is not simply "styles an element on its own" */
const roleNote = (entry: ClassEntry) =>
  entry.roles.includes('own')
    ? ''
    : entry.roles.includes('container')
      ? 'container'
      : 'needs context';

const tooltip = (entry: ClassEntry) =>
  entry.examples
    .map((e) => `${e.context.join(' ')} ${e.selector} { ${e.css} }`.trim())
    .join('\n') || entry.name;

const NONE: string[] = [];

/**
 * The classes of the selected element: what the component rendered (each can be removed), what the
 * GUI added (each can be taken away), and a list of the classes the page's stylesheets define to
 * add from. The choice is the element's `classes` override, so it is undone and saved like any other.
 */
export function ClassEditor(props: {
  selection: ElementInfo;
  current?: ElementOverride;
  onPatch: (patch: ClassPatch) => void;
}) {
  const enabled = useStore((s) => s.features.classes);
  const catalog = useStore((s) => s.classes);
  const { open, setOpen, place, wrap, search, toggle } = usePopover();
  const [query, setQuery] = useState('');

  // Both come from outside the panel (a draft, a saved file, the preview), so they are checked here
  const changes = useMemo(() => normalizeClasses(props.current?.classes), [props.current]);
  const added = changes?.add ?? NONE;
  const removed = changes?.remove ?? NONE;
  const original = Array.isArray(props.selection.classes) ? props.selection.classes : NONE;
  const effective = useMemo(
    () => new Set([...original.filter((name) => !removed.includes(name)), ...added]),
    [original, added, removed],
  );

  const needle = query.trim().toLowerCase();
  const matching = useMemo(
    () =>
      (catalog?.classes ?? [])
        .filter((entry) => !effective.has(entry.name))
        .filter((entry) => !needle || entry.name.toLowerCase().includes(needle)),
    [catalog, effective, needle],
  );
  const shown = matching.slice(0, MAX_SHOWN);
  if (!enabled) return null;

  const typed = query.trim();
  const canAddTyped =
    isClassName(typed) && !effective.has(typed) && !shown.some((entry) => entry.name === typed);

  const atLimit = added.length >= MAX_CLASS_CHANGES;
  const add = (name: string) => {
    if (!isClassName(name) || atLimit) return;
    // A class the component renders itself, taken away earlier, is put back rather than "added"
    props.onPatch(original.includes(name) ? { forget: [name] } : { add: [name] });
    setOpen(false);
    setQuery('');
  };

  const headings = shown.length >= GROUP_HEADINGS_FROM;
  let lastGroup = '';

  return (
    <div>
      <Note>Classes</Note>
      <Chips role="list" aria-label="Element classes">
        {original.map((name) => {
          const isRemoved = removed.includes(name);
          if (!isClassName(name)) {
            return (
              <Chip
                key={name}
                kind="fixed"
                role="listitem"
                title="This class name cannot be changed here"
              >
                <span className="name">{name}</span>
              </Chip>
            );
          }
          return (
            <Chip key={name} kind={isRemoved ? 'removed' : 'original'} role="listitem">
              <span className="name">{name}</span>
              <button
                type="button"
                aria-label={`${isRemoved ? 'Restore' : 'Remove'} class ${name}`}
                title={isRemoved ? 'Put this class back' : 'Remove this class from the element'}
                onClick={() => props.onPatch(isRemoved ? { forget: [name] } : { remove: [name] })}
              >
                {isRemoved ? '↺' : '×'}
              </button>
            </Chip>
          );
        })}
        {added
          .filter((name) => !original.includes(name))
          .map((name) => (
            <Chip key={name} kind="added" role="listitem" title="Added in the GUI">
              <span className="name">+{name}</span>
              <button
                type="button"
                aria-label={`Take away added class ${name}`}
                title="Take this class away again"
                onClick={() => props.onPatch({ forget: [name] })}
              >
                ×
              </button>
            </Chip>
          ))}
        {original.length === 0 && added.length === 0 && <Note>No classes</Note>}
      </Chips>
      {(atLimit || removed.length >= MAX_CLASS_CHANGES) && (
        <Note>
          At most {MAX_CLASS_CHANGES} added and {MAX_CLASS_CHANGES} removed classes per element
        </Note>
      )}
      <Row style={{ marginTop: 4 }}>
        <Wrap ref={wrap}>
          <button
            type="button"
            aria-label="Add a class"
            aria-expanded={open}
            disabled={atLimit}
            onClick={toggle}
            style={{ font: 'inherit', fontSize: 11, cursor: 'pointer' }}
          >
            + Add class
          </button>
          {open && place && (
            <Popover role="listbox" aria-label="Classes" style={place}>
              <Search
                ref={search}
                aria-label="Search classes"
                placeholder={
                  catalog ? `Search ${catalog.classes.length} classes` : 'Type a class name'
                }
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setOpen(false);
                  else if (event.key === 'Enter') {
                    const first = shown.find((entry) => entry.name === typed) ?? shown[0];
                    if (canAddTyped) add(typed);
                    else if (first) add(first.name);
                  }
                }}
              />
              <List>
                {canAddTyped && (
                  <ClassItem type="button" role="option" current={false} onClick={() => add(typed)}>
                    <span className="name">Add “{typed}”</span>
                    <span className="value">not in a stylesheet</span>
                  </ClassItem>
                )}
                {shown.map((entry) => {
                  const group = classGroup(entry.name);
                  const heading = headings && group !== lastGroup;
                  lastGroup = group;
                  return (
                    <React.Fragment key={entry.name}>
                      {heading && <Group>{group}</Group>}
                      <ClassItem
                        type="button"
                        role="option"
                        current={false}
                        title={tooltip(entry)}
                        onClick={() => add(entry.name)}
                      >
                        <span className="name">{entry.name}</span>
                        <span className="value">{roleNote(entry)}</span>
                        {entry.examples[0] && <span className="css">{entry.examples[0].css}</span>}
                      </ClassItem>
                    </React.Fragment>
                  );
                })}
                {shown.length === 0 && !canAddTyped && (
                  <Item as="div" current={false}>
                    No matching class
                  </Item>
                )}
              </List>
              {matching.length > shown.length && (
                <span style={{ fontSize: 10, opacity: 0.7 }}>
                  Showing {shown.length} of {matching.length}. Type to narrow the list.
                </span>
              )}
              {catalog && (catalog.truncated || catalog.unreadable > 0 || catalog.skipped > 0) && (
                <span style={{ fontSize: 10, opacity: 0.7 }}>
                  {catalog.truncated ? 'Some classes are not listed. ' : ''}
                  {catalog.unreadable > 0
                    ? `${catalog.unreadable} stylesheet(s) could not be read. `
                    : ''}
                  {catalog.skipped > 0
                    ? `${catalog.skipped} class name(s) have characters that cannot be used here.`
                    : ''}
                </span>
              )}
            </Popover>
          )}
        </Wrap>
      </Row>
    </div>
  );
}
