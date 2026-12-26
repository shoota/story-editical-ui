import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { styled } from 'storybook/theming/emotion';
import {
  CVD_COLOR_SPACE,
  CVD_INFO,
  CVD_MODES,
  type CvdMode,
  cvdFilterId,
  cvdFilterValues,
  cvdRule,
  isCvdMode,
} from '../shared/cvd.ts';
import { setCvdMode, useStore } from './store.ts';

/**
 * Toolbar control for the color-vision simulation (feature `cvdSimulation`, off by default): the
 * canvas seen as a person with protanopia, deuteranopia, tritanopia or achromatopsia would.
 *
 * The filter lives in the manager, not in the story: one `<style>` rule puts an SVG color-matrix
 * filter on the preview's iframe element. The story's document is not changed in any way, so no
 * simulated color can reach an edit, a draft, an export or a prompt, and a portal in <body> or an
 * element with `position: fixed` is covered the same as the rest. It is a view and nothing else:
 * it is not saved, and the other views (side by side, widths, themes, content) show true colors
 */
export function CvdTool() {
  const enabled = useStore((s) => s.featuresKnown && s.features.cvdSimulation);
  if (!enabled) return null;
  return <CvdControl />;
}

const Select = styled.select<{ on: boolean }>(({ theme, on }) => ({
  height: 28,
  maxWidth: 190,
  margin: '0 4px',
  padding: '0 6px',
  border: `1px solid ${on ? theme.color.secondary : theme.appBorderColor}`,
  borderRadius: theme.input.borderRadius,
  background: theme.input.background,
  color: theme.input.color,
  font: 'inherit',
  fontSize: theme.typography.size.s1,
  cursor: 'pointer',
}));

function CvdControl() {
  const mode = useStore((s) => s.cvdMode);
  // The simulation lasts as long as this control is on the toolbar. When the toolbar leaves the
  // story view (the Docs page) or is hidden, the canvas goes back to its own colors, so it cannot
  // stay filtered with no way to turn it off
  useEffect(() => () => setCvdMode(null), []);
  return (
    <>
      <Select
        on={mode !== null}
        aria-label="Color vision simulation"
        title={
          mode
            ? CVD_INFO[mode].summary
            : 'See the canvas as a person with a color-vision deficiency would'
        }
        value={mode ?? ''}
        onChange={(event) => {
          const next = event.target.value;
          setCvdMode(isCvdMode(next) ? next : null);
        }}
      >
        <option value="">Normal vision</option>
        {CVD_MODES.map((name) => (
          <option key={name} value={name}>
            {CVD_INFO[name].label}
          </option>
        ))}
      </Select>
      {mode && createPortal(<CvdFilter mode={mode} />, document.body)}
    </>
  );
}

/**
 * The filter and the rule that applies it. They are in <body> and not in the toolbar so that no
 * wrapper that hides or clips the toolbar can take the filter's definition with it
 */
function CvdFilter({ mode }: { mode: CvdMode }) {
  return (
    <>
      <svg
        data-story-editor="cvd-filter"
        aria-hidden="true"
        focusable="false"
        width="0"
        height="0"
        style={{ position: 'absolute' }}
      >
        <filter id={cvdFilterId(mode)} colorInterpolationFilters={CVD_COLOR_SPACE}>
          <feColorMatrix type="matrix" values={cvdFilterValues(mode)} />
        </filter>
      </svg>
      <style data-story-editor="cvd-rule">{cvdRule(mode)}</style>
    </>
  );
}
