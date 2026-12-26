// Text of every kind the content stress view meets: a title and a paragraph with letters, a count
// and a price with none, two elements with a `{' '}` between them, a list, two textareas (one has
// its text as a child node) and a `<style>`, none of which is shown text, a placeholder, a portal
// in the body, a text that comes in
// late (1.5 s), a text that the story rewrites (three ticks, 0.7 s apart; one of them is a word
// that changes) and a button that makes the story render again. The other stories are the hostile
// pages: a story that is one portal in the body, 20,000 spans (60,000 text nodes), 22,000 texts that
// are there at once, 800 texts of 12,000 letters, a page that puts its own text back, texts that are
// huge, markup written as text, a page that rewrites 5,000 texts every 100 ms, and a `play`
// function that looks for its own text. Used by e2e/flows/24-content-*.js, which copy this file
// into examples/radix-themes/src/screens/ and delete it again.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export default { title: 'Screens/ContentTemp' };

function Page() {
  const [tick, setTick] = useState(0);
  const [late, setLate] = useState(false);
  const [renders, setRenders] = useState(0);
  useEffect(() => {
    const timers = [setTimeout(() => setLate(true), 1500)];
    const interval = setInterval(() => setTick((n) => (n < 3 ? n + 1 : n)), 700);
    return () => {
      for (const timer of timers) clearTimeout(timer);
      clearInterval(interval);
    };
  }, []);
  return (
    <div id="ct-page" style={{ width: 300, fontFamily: 'sans-serif' }}>
      <h1 id="ct-title" style={{ fontSize: 20 }}>
        Account settings
      </h1>
      <p id="ct-lead">Update your profile and notification options.</p>
      <p id="ct-pair">
        <span id="ct-a">Hello</span> <span id="ct-b">world</span>
      </p>
      <p id="ct-count">42</p>
      <p id="ct-price">$9.99</p>
      <ul id="ct-list">
        <li>First item</li>
        <li>Second item</li>
        <li>Third item</li>
      </ul>
      <input id="ct-input" placeholder="Search the settings" aria-label="Search" />
      <textarea id="ct-area" defaultValue="Typed text that stays" />
      {/* A textarea whose text is a child node, as plain HTML has it (React sets the value instead) */}
      <div
        dangerouslySetInnerHTML={{
          __html: '<textarea id="ct-plain">Child text that stays</textarea>',
        }}
      />
      <style id="ct-style">{'#ct-page { color: rgb(1, 2, 3); } /* style text stays */'}</style>
      <button id="ct-save" type="button">
        Save changes
      </button>{' '}
      <button id="ct-render" type="button" onClick={() => setRenders((n) => n + 1)}>
        Render again
      </button>
      <p id="ct-tick">Tick {tick}</p>
      <p id="ct-word">{['One', 'Two', 'Three', 'Four'][tick]}</p>
      <p id="ct-renders">Rendered {renders} times</p>
      {late && <p id="ct-late">Late arrival</p>}
      {createPortal(<div id="ct-portal">Portal text</div>, document.body)}
    </div>
  );
}

export const Default = { render: () => <Page /> };

/** The story is one portal, in the body, next to what the project's own decorator puts in the root */
function OnlyPortal() {
  return createPortal(<div id="ct-in-portal">Only in a portal</div>, document.body);
}
export const InPortal = { render: () => <OnlyPortal /> };

/** More text nodes than the view handles (three for each span: 60,000, against 50,000) */
export const Many = {
  render: () => (
    <div id="ct-many">
      {Array.from({ length: 20_000 }, (_, i) => (
        <span key={i}>Item {i} </span>
      ))}
    </div>
  ),
};

/**
 * 22,000 texts that are in the page at once, as markup (so the page is ready at once): the first
 * pass of the view writes more than a burst of a page that rewrites its text would
 */
const FAST = Array.from({ length: 22_000 }, (_, i) => `<span>Item ${i}</span>`).join('');
export const Fast = {
  render: () => <div id="ct-fast" dangerouslySetInnerHTML={{ __html: FAST }} />,
};

/**
 * 800 texts of 12,000 letters each, in a box that is not shown (laying out 800 words of 12,000
 * letters is the browser's work and takes half a minute): the work of one pass is seconds, if it is
 * done in one go
 */
const HEAVY = Array.from(
  { length: 800 },
  (_, i) => `<p>${String.fromCharCode(97 + (i % 26)).repeat(12_000)}</p>`,
).join('');
export const Heavy = {
  render: () => (
    <div id="ct-heavy" style={{ display: 'none' }} dangerouslySetInnerHTML={{ __html: HEAVY }} />
  ),
};

/** A page that puts its own text back whenever it changes, as an observer of its own does */
function Restorer() {
  useEffect(() => {
    const element = document.getElementById('ct-restore') as HTMLElement;
    const node = element.firstChild as Text;
    const own = node.data;
    const observer = new MutationObserver(() => {
      if (node.data !== own) node.data = own;
    });
    observer.observe(element, { subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return (
    <div>
      <p id="ct-restore">The page keeps its own text</p>
      <p id="ct-other">Other text is stressed as usual</p>
    </div>
  );
}
export const Restore = { render: () => <Restorer /> };

/** Texts that are huge, and text that is written like markup */
export const Huge = {
  render: () => (
    <div id="ct-huge-page" style={{ width: 300 }}>
      <p id="ct-huge">{'a'.repeat(100_000)}</p>
      <p id="ct-unbroken" style={{ overflowWrap: 'anywhere' }}>
        {'b'.repeat(15_000)}
      </p>
      <p id="ct-markup">{'<img src=x onerror="window.__pwned=1"> and <b>bold</b>'}</p>
      <p id="ct-emoji">{'Party \u{1f389} time'}</p>
      <p id="ct-combining">{'cafe\u0301'}</p>
    </div>
  ),
};

/** A page that rewrites 5,000 texts every 100 ms, straight in the DOM */
function Churner() {
  useEffect(() => {
    const nodes = [...document.querySelectorAll('#ct-churn span')].map(
      (span) => span.firstChild as Text,
    );
    let n = 0;
    const interval = setInterval(() => {
      n++;
      for (const node of nodes) node.data = `Row ${n}`;
    }, 100);
    return () => clearInterval(interval);
  }, []);
  return (
    <div id="ct-churn">
      {Array.from({ length: 5000 }, (_, i) => (
        <span key={i}>Row 0</span>
      ))}
    </div>
  );
}
export const Churn = { render: () => <Churner /> };

/** A `play` function that looks for the story's own text */
export const Play = {
  render: () => <p id="ct-play">Needs this text</p>,
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (!canvasElement.textContent?.includes('Needs this text')) {
      throw new Error('The play function did not find its text');
    }
  },
};
