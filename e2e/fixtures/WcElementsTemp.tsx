// Hand-written custom elements for the webComponents flows (no library is needed to test the
// feature). Used by e2e/flows/32-wc-*.js through the stories next to it: they are copied into
// examples/radix-themes/src/screens/ (or examples/react-vite/src/screens/) for a run and deleted.
//
//   se-card    a shadow root with a heading part, a `header` slot, a default slot and a `footer`
//              slot. `items` is a property (any value) that shows as text inside the shadow root,
//              `heading` is an attribute that shows there too, and `tone` is reflected to another
//              attribute. Its padding is a Radix token, so a token reaching through the boundary can
//              be seen
//   se-badge   an inline element with a default slot, and a `tone` attribute it reflects to a class
//   se-late    defined 700 ms after its module is loaded (a property set before that is lost)
//   se-slow    defined 6 s after its module is loaded: later than a page waits (2 s), so it is
//              shown first with attributes only and made again once it is defined
//   (se-never  is never defined)

// A module (not a script), so that the copies in two examples do not share a scope
export {};

// How many elements of each name were made (a page that makes an element twice, or after it was
// defined late, shows in it): `window.__made = { 'se-card': 2, ... }`
const made = (element: HTMLElement) => {
  const counts = ((window as unknown as { __made?: Record<string, number> }).__made ??= {});
  counts[element.localName] = (counts[element.localName] ?? 0) + 1;
};

const define = (name: string, element: CustomElementConstructor) => {
  if (!customElements.get(name)) customElements.define(name, element);
};

class SeCard extends HTMLElement {
  static observedAttributes = ['heading', 'tone'];
  private own: unknown = [];

  constructor() {
    super();
    made(this);
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host { display: block; border: 2px solid rgb(1, 2, 3); }
      .inner { padding: var(--space-4, 3px); }
      .heading { font-weight: bold; }
      .items { color: rgb(90, 90, 90); }
    </style>
    <div class="inner">
      <header><span class="heading" part="heading"></span> <slot name="header"></slot></header>
      <div class="items"></div>
      <slot></slot>
      <footer><slot name="footer"></slot></footer>
    </div>`;
  }

  get items() {
    return this.own;
  }

  set items(value: unknown) {
    this.own = value;
    this.shadowRoot!.querySelector('.items')!.textContent = `items:${JSON.stringify(value)}`;
  }

  attributeChangedCallback(name: string, _before: string | null, value: string | null) {
    if (name === 'heading') this.shadowRoot!.querySelector('.heading')!.textContent = value ?? '';
    if (name === 'tone') this.setAttribute('data-tone-seen', value ?? '');
  }
}

class SeBadge extends HTMLElement {
  static observedAttributes = ['tone'];

  constructor() {
    super();
    made(this);
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host { display: inline-block; padding: 0 6px; background: rgb(220, 230, 250); }
    </style><slot></slot>`;
  }

  attributeChangedCallback(_name: string, _before: string | null, value: string | null) {
    this.classList.toggle('se-tone', Boolean(value));
  }
}

class SeLate extends HTMLElement {
  constructor() {
    super();
    made(this);
  }

  set items(value: unknown) {
    this.setAttribute('data-got', JSON.stringify(value));
  }
}

class SeSlow extends SeLate {}

define('se-card', SeCard);
define('se-badge', SeBadge);
setTimeout(() => define('se-late', SeLate), 700);
setTimeout(() => define('se-slow', SeSlow), 6000);
