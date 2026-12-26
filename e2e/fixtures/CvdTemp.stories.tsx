// Flat color swatches for the color-vision simulation (`cvdSimulation`): each swatch is one solid
// color with an id, so a flow can read back a pixel of a screenshot and compare it with what the
// simulation should give. The story also holds the things a filter can disturb: a `position:
// fixed` swatch (a filtered ancestor can become the containing block of a fixed element), a
// swatch in a portal in <body>, a button that counts its clicks (a filter must not change what is
// under the pointer), a text field, and a text in colors whose contrast changes a lot under a
// simulation (so that a contrast check that read simulated colors would give another answer).
// Used by e2e/flows/26-cvd-*.js: copy this file into examples/radix-themes/src/screens/ before a
// run and delete it afterwards.
import { useState } from 'react';
import { createPortal } from 'react-dom';

export default { title: 'Screens/CvdTemp' };

const SWATCHES: Record<string, string> = {
  red: 'rgb(255, 0, 0)',
  green: 'rgb(0, 255, 0)',
  blue: 'rgb(0, 0, 255)',
  yellow: 'rgb(255, 255, 0)',
  cyan: 'rgb(0, 255, 255)',
  magenta: 'rgb(255, 0, 255)',
  white: 'rgb(255, 255, 255)',
  black: 'rgb(0, 0, 0)',
  gray: 'rgb(128, 128, 128)',
  orange: 'rgb(255, 128, 0)',
  brand: 'rgb(0, 102, 204)',
  olive: 'rgb(110, 140, 40)',
};

function Screen() {
  const [clicks, setClicks] = useState(0);
  return (
    <div style={{ padding: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, width: 420 }}>
        {Object.entries(SWATCHES).map(([name, color]) => (
          <div
            key={name}
            id={`cv-${name}`}
            style={{ width: 48, height: 48, background: color, flex: 'none' }}
          />
        ))}
      </div>
      <p style={{ margin: '12px 0 4px' }}>
        <button type="button" id="cv-button" onClick={() => setClicks((n) => n + 1)}>
          Count
        </button>{' '}
        <span id="cv-clicks">{clicks}</span>
      </p>
      <p style={{ margin: 0 }}>
        <input id="cv-input" aria-label="Type here" defaultValue="" />
      </p>
      <p
        id="cv-text"
        style={{
          margin: '8px 0 0',
          padding: 4,
          width: 'fit-content',
          color: 'rgb(200, 60, 60)',
          background: 'rgb(60, 150, 60)',
        }}
      >
        Chromatic text
      </p>
      <div
        id="cv-fixed"
        style={{
          position: 'fixed',
          right: 8,
          bottom: 8,
          width: 48,
          height: 48,
          background: SWATCHES.red,
        }}
      />
      {createPortal(
        <div
          id="cv-portal"
          style={{
            position: 'absolute',
            top: 200,
            left: 8,
            width: 48,
            height: 48,
            background: SWATCHES.green,
          }}
        />,
        document.body,
      )}
    </div>
  );
}

export const Default = { render: () => <Screen /> };
