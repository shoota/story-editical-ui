// A story that renders only into a portal, so that `#storybook-root` stays empty (a dialog or a
// popover that is open from the start): the content stress view has to treat such a page as
// rendered. Run in examples/react-vite with `features: { contentStress: true }` (see
// e2e/flows/24-content-portal.js, which copies this file into examples/react-vite/src/screens/
// and deletes it again).
import { createPortal } from 'react-dom';

export default { title: 'Screens/ContentPortalTemp' };

function Portal() {
  return createPortal(
    <>
      <style>{'#cp-portal { padding: 12px; }'}</style>
      <div id="cp-portal">
        <p id="cp-text">A dialog in a portal</p>
        <p id="cp-count">3</p>
      </div>
    </>,
    document.body,
  );
}

export const Default = { render: () => <Portal /> };
