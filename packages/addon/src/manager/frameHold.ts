import { useCallback, useEffect, useRef } from 'react';

// What the views that show the story in several frames (themes, content) share: when a frame's
// page counts as rendered, and how a frame is taken hold of.

/** A story that renders only into a portal leaves `#storybook-root` empty: this long after the page began, it counts as rendered */
export const GRACE_MS = 4000;

/** Whether the story has rendered: something is in its root, or a portal-only story has had its time */
export function isRendered(win: Window): boolean {
  const doc = win.document;
  const root = doc.getElementById('storybook-root');
  if (root && root.childElementCount > 0) return true;
  let age = 0;
  try {
    age = win.performance.now();
  } catch {
    // A window that cannot say how old it is is old enough
    age = GRACE_MS;
  }
  return doc.readyState === 'complete' && age >= GRACE_MS;
}

/** How old the page of a window is, in ms (0 when it cannot say) */
export function ageOf(win: Window): number {
  try {
    return win.performance.now();
  } catch {
    return 0;
  }
}

/**
 * Takes hold of a frame's page once it has one, and again whenever it gets a new one. It is tried
 * on a timer as well as on `load`, because `load` waits for every image and a story that has one
 * that never comes would be left alone (and its Escape key would not work) until it does.
 * `onAttach` is called once for each page of the frame; `onElement` when the frame is set or
 * unset. Both read the latest props, whenever the timer or the event fires
 */
export function useFrameAttach(
  onAttach: (frame: HTMLIFrameElement, win: Window) => void,
  onElement?: (frame: HTMLIFrameElement | null) => void,
) {
  const element = useRef<HTMLIFrameElement | null>(null);
  const attached = useRef<Document | null>(null);
  const latest = useRef({ onAttach, onElement });
  latest.current = { onAttach, onElement };

  const attach = useCallback(() => {
    const frame = element.current;
    if (!frame) return;
    try {
      const win = frame.contentWindow;
      const doc = win?.document;
      if (!win || !doc || doc === attached.current || doc.location.href === 'about:blank') return;
      attached.current = doc;
      latest.current.onAttach(frame, win);
    } catch {
      // A frame that is not ours to read or write to keeps its own look
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(attach, 250);
    // After a minute `load` is what is left, which a page that reloads itself still fires
    const stop = setTimeout(() => clearInterval(timer), 60_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [attach]);

  const setElement = useCallback((frame: HTMLIFrameElement | null) => {
    element.current = frame;
    latest.current.onElement?.(frame);
  }, []);

  return { setElement, attach };
}
