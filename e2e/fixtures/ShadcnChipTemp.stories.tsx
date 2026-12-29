// A hand-written custom element for the shadcn/ui flow of embedStory and webComponents (no library
// is needed). Used by e2e/flows/38-shadcn-embed-wc.js: it is copied, with ShadcnPageTemp.stories.tsx,
// into examples/shadcn-ui/src/screens/ for the run and deleted after.
//
// `se-chip` has a shadow root whose style reads the theme's own custom properties (`--primary`,
// `--primary-foreground`, `--radius`): custom properties cross a shadow boundary, Tailwind's
// classes do not, so the chip is the way to see that a theme reaches an element that is not
// styled by the classes of the page.
export {};

class SeChip extends HTMLElement {
  static observedAttributes = ['label'];

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host { display: inline-block; }
      .chip {
        display: inline-block;
        padding: 4px 12px;
        border-radius: var(--radius);
        background: var(--primary);
        color: var(--primary-foreground);
        font: 500 14px/20px var(--font-sans);
      }
    </style>
    <span class="chip" part="chip"><span class="label"></span> <slot></slot></span>`;
  }

  attributeChangedCallback(name: string, _before: string | null, value: string | null) {
    if (name === 'label') this.shadowRoot!.querySelector('.label')!.textContent = value ?? '';
  }
}

if (!customElements.get('se-chip')) customElements.define('se-chip', SeChip);

export default { title: 'Screens/ShadcnChipTemp', component: 'se-chip' };

export const Default = { args: { label: 'Chip' } };
