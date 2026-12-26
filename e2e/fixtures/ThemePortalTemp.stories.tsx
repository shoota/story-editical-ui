// A story that renders only into a portal, so that `#storybook-root` stays empty (a dialog or a
// popover that is open from the start): the theme matrix has to treat such a page as rendered.
// Uses the first example's tokens, so it is run in examples/react-vite with
// `features: { themeMatrix: true }` (see e2e/flows/23-themes-portal.js, which copies this file
// into examples/react-vite/src/screens/ and deletes it again).
import { createPortal } from 'react-dom';

export default { title: 'Screens/ThemePortalTemp' };

function Portal() {
  return createPortal(
    <>
      <style>
        {
          '#tm-portal { background: var(--color-surface); color: var(--color-text); padding: 12px; }'
        }
      </style>
      <div id="tm-portal">A dialog in a portal</div>
    </>,
    document.body,
  );
}

export const Default = { render: () => <Portal /> };
