// webComponents, part 4: documents and requests that are not what the panel would make. Radix
// Themes example (port 6007, the feature is on there). Needs the fixtures e2e/fixtures/Wc*Temp.* in
// examples/radix-themes/src/screens/ (deleted after). Writes nothing: the documents are drafts in
// sessionStorage.
async (page) => {
  const out = { failed: [] };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const HOST = 'screens-wcpage--host';
      const CARD = 'screens-wccard--default';
      const BADGE = 'screens-wcbadge--default';
      const KEY = 'story-editor:drafts';
      const el = (id, extra = {}, story = CARD) => ({ id, kind: 'component', story, element: true, ...extra });
      const show = async (nodes, ready) => {
        await page.goto(`${base}${HOST}`, { timeout: 60000 });
        await page.evaluate(
          ([key, id, nodes]) =>
            sessionStorage.setItem(key, JSON.stringify({ [id]: { overrides: [], design: { version: 1, nodes } } })),
          [KEY, HOST, nodes],
        );
        await page.goto(`${base}${HOST}`, { timeout: 60000 });
        await frame.locator(ready ?? '#storybook-root').first().waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
        return frame.locator('#storybook-root').evaluate((root) => {
          const cards = [...root.querySelectorAll('se-card')];
          return {
            cards: cards.length,
            badges: root.querySelectorAll('se-badge').length,
            items: cards[0] ? JSON.stringify(cards[0].items) : null,
            attrs: cards[0] ? [...cards[0].attributes].map((a) => `${a.name}=${a.value}`).filter((a) => !a.startsWith('data-se')) : null,
            text: cards[0]?.textContent ?? null,
            placeholders: [...root.querySelectorAll('[data-se-placeholder]')].map((e) => e.textContent),
            alert: [...root.querySelectorAll('[role="alert"]:not([data-se-placeholder])')].map((e) => e.textContent),
            images: root.querySelectorAll('img').length,
            paragraphs: root.querySelectorAll('p').length,
            // An inline handler is an attribute whose name starts with "on", in any case
            handlerAttrs: [...root.querySelectorAll('*')].flatMap((e) => e.getAttributeNames().filter((n) => /^on/i.test(n)).map((n) => `${e.localName}[${n}]`)),
            deepest: cards.reduce((n, c) => Math.max(n, (function depth(e) { let d = 0; for (let p = e.parentElement; p; p = p.parentElement) if (p.localName === 'se-card') d++; return d; })(c)), 0),
          };
        });
      };
      const pwned = () => frame.locator('body').evaluate(() => window.__pwn ?? null);

      // (1) Documents that are not valid never reach the renderer: the draft is dropped and the saved page shows
      const hostile = '<img src=x onerror="window.__pwn=1">';
      const span = (attrs) => ({ id: 'n2', kind: 'element', tag: 'span', attrs });
      for (const [name, node] of [
        ['element: "yes"', el('n1', { element: 'yes' })],
        ['element: false', el('n1', { element: false })],
        ['element: 1', el('n1', { element: 1 })],
        ['an embed that is also an element', el('n1', { embed: true })],
        ['a prop innerHTML', el('n1', { props: { heading: 'x', innerHTML: hostile } })],
        ['a prop outerHTML', el('n1', { props: { outerHTML: hostile } })],
        ['a prop in another case', el('n1', { props: { INNERhtml: hostile } })],
        ['a prop deep in a value', el('n1', { props: { items: [{ a: { outerHTML: hostile } }] } })],
        ['a prop dangerouslySetInnerHTML', el('n1', { props: { dangerouslySetInnerHTML: { __html: hostile } } })],
        ['a prop that is a handler (text)', el('n1', { props: { onclick: 'window.__pwn=1' } })],
        ['a handler in another case holding a list', el('n1', { props: { heading: 'a', Onclick: ['window.__pwn=1'] } })],
        ['a handler in capitals holding a list', el('n1', { props: { heading: 'a', ONCLICK: ['window.__pwn=1', 'x'] } })],
        ['a focus handler with autofocus', el('n1', { props: { heading: 'a', tabIndex: 0, autofocus: true, Onfocus: ['window.__pwn=1'] } })],
        ['a handler in a mixed case holding a list in a list', el('n1', { props: { oNclick: [['window.__pwn=1']] } })],
        ['a handler in another case deep in a value', el('n1', { props: { items: [{ Onclick: ['window.__pwn=1'] }] } })],
        ['a prop style', el('n1', { props: { style: 'background:red' } })],
        ['a slot with a quote', el('n1', { children: [span({ slot: 'a" onmouseover="window.__pwn=1' })] })],
        ['a slot that is empty', el('n1', { children: [span({ slot: '' })] })],
        ['a slot with markup', el('n1', { children: [span({ slot: '<b>' })] })],
        ['an attribute that is not allowed on a span', el('n1', { children: [span({ onclick: 'window.__pwn=1' })] })],
      ]) {
        const shown = await show([node]);
        out[`invalid ${name}`] = { cards: shown.cards, items: shown.items };
        expect(
          `${name}: the draft is dropped and the saved page shows`,
          shown.cards === 1 && shown.items === '[1,2,3]' && shown.placeholders.length === 0 && shown.images === 0,
          shown,
        );
        expect(`${name}: nothing ran`, (await pwned()) === null);
        // What would have run on a click, a focus or a hover is not on the page either
        await frame.locator('#storybook-root se-card').first().click({ force: true, timeout: 3000 });
        await frame.locator('#storybook-root se-card').first().focus();
        await page.waitForTimeout(200);
        expect(`${name}: no inline handler is on the page, and nothing ran after a click and a focus`, shown.handlerAttrs.length === 0 && (await pwned()) === null, shown.handlerAttrs);
      }

      // (2) A valid document that asks for things an element does not do, or that is not there
      const odd = await show([
        el('n1', { props: { heading: 'ordinary', id: 'mine', className: 'a b', title: 't', tabIndex: 3, part: 'p' } }),
        el('n2', { props: { shadowRoot: 'x' } }),
        el('n3', {}, 'radix-button--solid'),
        el('n4', { props: { items: [4] } }, 'screens-nothing--here'),
        { id: 'n5', kind: 'element', tag: 'p', children: [{ id: 'n6', kind: 'text', text: 'still here' }] },
      ]);
      out.odd = odd;
      expect(
        'ordinary DOM props go onto the element, as attributes or properties',
        ['heading=ordinary', 'id=mine', 'class=a b', 'title=t', 'tabindex=3', 'part=p'].every((a) => odd.attrs?.includes(a)),
        odd.attrs,
      );
      expect(
        'a prop the element has only a getter for is a failure that stays in its node: a placeholder, and the rest is there',
        odd.placeholders.some((t) => /shadowRoot/.test(t)) && odd.paragraphs === 1,
        odd.placeholders,
      );
      expect(
        'a component story marked as an element, and a story that is not there, say so',
        odd.placeholders.some((t) => /radix-button--solid: The component of this story is not a custom element/.test(t)) && odd.placeholders.some((t) => /screens-nothing--here/.test(t)),
        odd.placeholders,
      );
      expect('one card was made from the four, the one that was given only ordinary props', odd.cards === 1, odd.cards);
      expect('nothing ran', (await pwned()) === null);

      // (2b) A prop named like a member of every element: React would set it as a property on the
      // element, replacing a method that the editor calls (`hasAttribute` took the whole story down)
      const after = { id: 'n9', kind: 'element', tag: 'p', children: [{ id: 'n10', kind: 'text', text: 'after' }] };
      out.hostProps = {};
      for (const name of ['hasAttribute', 'getAttribute', 'setAttribute', 'closest', 'remove', 'attributes', 'outerText', 'innerText', 'textContent', 'nodeValue', 'dataset', 'toString', 'classList', 'onclick', 'Onclick', 'ONFOCUS']) {
        const mark = errors.length;
        const shown = await show([el('n1', { props: { heading: 'a', [name]: 1 } }), after]);
        out.hostProps[name] = { cards: shown.cards, paragraphs: shown.paragraphs, placeholders: shown.placeholders.map((t) => t.slice(0, 140)) };
        expect(
          `a prop ${name} is a placeholder that names it, and the paragraph after it renders`,
          shown.cards === 0 && shown.paragraphs === 1 && shown.placeholders.length === 1 && shown.placeholders[0].includes(`"${name}"`),
          out.hostProps[name],
        );
        expect(`a prop ${name}: no error was thrown`, errors.length === mark, errors.slice(mark, mark + 2));
      }
      const settable = await show([el('n1', { props: { heading: 'b', id: 'i', className: 'c', title: 't', hidden: true, tabIndex: 2, slot: 's', part: 'p', role: 'note', 'aria-label': 'l', lang: 'en', dir: 'ltr' } })]);
      out.settable = settable;
      expect(
        'the names that every element is meant to be given are still set',
        settable.cards === 1 && settable.placeholders.length === 0 && ['heading=b', 'id=i', 'class=c', 'title=t', 'hidden=', 'tabindex=2', 'slot=s', 'part=p', 'role=note', 'aria-label=l', 'lang=en', 'dir=ltr'].every((a) => settable.attrs.includes(a)),
        settable.attrs,
      );

      // (3) Many elements, and elements in elements to the depth the document allows
      const many = Array.from({ length: 300 }, (_, i) => el(`n${i + 1}`, { props: { tone: `t${i}` }, children: [] }, BADGE));
      const started = Date.now();
      const crowded = await show(many, '#storybook-root se-badge');
      out.many = { badges: crowded.badges, placeholders: crowded.placeholders.length, ms: Date.now() - started };
      expect('300 custom elements all render', crowded.badges === 300 && crowded.placeholders.length === 0, out.many);
      // The document allows 40 levels: a text is the 40th under 38 cards and a paragraph
      let nest = { id: 'n39', kind: 'element', tag: 'p', children: [{ id: 'n40', kind: 'text', text: 'deep' }] };
      for (let i = 38; i >= 1; i--) nest = el(`n${i}`, { children: [nest] });
      const deep = await show([nest], '#storybook-root se-card');
      out.deep = { cards: deep.cards, deepest: deep.deepest, placeholders: deep.placeholders.length, paragraphs: deep.paragraphs };
      expect('38 cards in each other and a paragraph at the bottom: all of it renders', deep.cards === 38 && deep.deepest === 37 && deep.paragraphs === 1 && deep.placeholders.length === 0, out.deep);
      let tooDeep = { id: 'n200', kind: 'element', tag: 'p', children: [{ id: 'n201', kind: 'text', text: 'deep' }] };
      for (let i = 39; i >= 1; i--) tooDeep = el(`n${i}`, { children: [tooDeep] });
      const refused = await show([tooDeep]);
      expect('one level more than the document allows is not a page: the saved page shows', refused.cards === 1 && refused.items === '[1,2,3]', refused);

      // (4) Asking the preview to describe a story: the marker is the story's, not the request's
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await frame.locator('#storybook-root se-card').first().waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2000);
      out.described = await page.evaluate(async (ids) => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = new Map();
        channel.on('story-editor/design-described', (a) => answers.set(a.requestId, a));
        const ask = (id, request) => channel.emit('story-editor/design-describe', { requestId: id, ...request });
        ask('card', { story: ids.card });
        ask('card-false', { story: ids.card, element: false });
        ask('card-embed', { story: ids.card, embed: true });
        ask('badge', { story: ids.badge });
        ask('button', { story: 'radix-button--solid', element: true });
        ask('plain', { story: ids.plain });
        ask('reserved', { story: ids.reserved });
        ask('never', { story: ids.never });
        await new Promise((r) => setTimeout(r, 3500));
        return Object.fromEntries(
          [...answers].map(([id, a]) => [
            id,
            { ok: a.ok, error: a.error, element: a.node?.element ?? null, embed: a.node?.embed ?? null, props: a.node?.props ?? null, children: a.node?.children?.map((c) => c.text) ?? null },
          ]),
        );
      }, { card: CARD, badge: BADGE, plain: 'screens-wcplaintag--default', reserved: 'screens-wcreserved--default', never: 'screens-wcnever--default' });
      const d = out.described;
      expect('a story of a custom element describes as one, with its args as props', d.card?.ok === true && d.card.element === true && d.card.embed === null && d.card.props?.heading === 'Card heading', d.card);
      expect('what the request says about element changes nothing', d['card-false']?.element === true && d.button?.ok === true && d.button.element === null, { cardFalse: d['card-false'], button: d.button });
      expect('embedding a custom element\'s story is an embed, not an element', d['card-embed']?.ok === true && d['card-embed'].embed === true && d['card-embed'].element === null, d['card-embed']);
      expect('a text child arg is a text node', d.badge?.children?.join() === 'New' && d.badge.element === true, d.badge);
      expect('a plain tag and a reserved name belong to no component', d.plain?.ok === false && /does not belong to a component/.test(d.plain.error) && d.reserved?.ok === false && /does not belong to a component/.test(d.reserved.error), { plain: d.plain, reserved: d.reserved });
      expect('an element that is never defined is described after the wait, and as an element', d.never?.ok === true && d.never.element === true, d.never);

      // (5) A story whose component is not what the store is supposed to give: the check is on the name
      await frame.locator('body').evaluate(async () => {
        const store = window.__STORYBOOK_PREVIEW__.storyStoreValue;
        const real = window.__real = [];
        const patch = async (id, component) => {
          const story = await store.loadStory({ storyId: id });
          real.push([story, story.component]);
          story.component = component;
        };
        await patch('screens-wccard--odd-1', 'se-card"><img src=x onerror="window.__pwn=1">');
        await patch('screens-wccard--odd-2', `x-${'a'.repeat(100)}`);
        await patch('screens-wccard--odd-3', 'Se-Card');
        await patch('screens-wccard--odd-4', Symbol('x-y'));
        await patch('screens-wccard--odd-5', { toString: () => 'x-y' });
        await patch('screens-wccard--odd-6', ['x-y']);
      });
      out.hostileNames = await page.evaluate(async () => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = new Map();
        channel.on('story-editor/design-described', (a) => answers.set(a.requestId, a));
        const ids = [1, 2, 3, 4, 5, 6].map((n) => `screens-wccard--odd-${n}`);
        for (const id of ids) channel.emit('story-editor/design-describe', { requestId: id, story: id });
        await new Promise((r) => setTimeout(r, 2500));
        return Object.fromEntries([...answers].filter(([id]) => ids.includes(id)).map(([id, a]) => [id, { ok: a.ok, error: a.error }]));
      });
      await frame.locator('body').evaluate(() => {
        for (const [story, component] of window.__real) story.component = component;
      });
      expect(
        'none of six odd components is used: not markup, not a long name, not a capital, not a symbol, not an object, not a list',
        Object.keys(out.hostileNames).length === 6 && Object.values(out.hostileNames).every((a) => a.ok === false && /does not belong to a component/.test(a.error)),
        out.hostileNames,
      );
      expect('nothing ran', (await pwned()) === null);

      // (6) A forged answer to the panel's own request: the manager checks what it gets again
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await frame.locator('#storybook-root se-card').first().waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      await page.getByRole('tab', { name: 'Story Editor' }).click();
      await page.waitForTimeout(500);
      await panel.getByRole('textbox', { name: 'Filter components' }).fill('WcCard');
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__forged = 0;
        window.__forgeNode = null;
        channel.on('story-editor/design-describe', (request) => {
          window.__forged++;
          channel.emit('story-editor/design-described', { requestId: request.requestId, ok: true, node: window.__forgeNode, dropped: [] });
        });
      });
      const forgeries = [
        ['an element that is also an embed', { id: 'n1', kind: 'component', story: CARD, element: true, embed: true }, /not both/],
        ['an element marked "yes"', { id: 'n1', kind: 'component', story: CARD, element: 'yes' }, /element must be true/],
        ['a prop innerHTML', { id: 'n1', kind: 'component', story: CARD, element: true, props: { innerHTML: hostile } }, /innerHTML/i],
      ];
      out.forged = {};
      for (const [name, node, message] of forgeries) {
        await page.evaluate((node) => { window.__forgeNode = node; }, node);
        await panel.getByRole('button', { name: '+ Default', exact: true }).click();
        await page.waitForTimeout(1500);
        out.forged[name] = {
          draft: await page.evaluate((key) => sessionStorage.getItem(key), KEY),
          status: await panel.getByText(message).count(),
          cards: await frame.locator('#storybook-root se-card').count(),
        };
        expect(`a forged answer with ${name} is refused with a message, and the page is as it was`, out.forged[name].draft === null && out.forged[name].status >= 1 && out.forged[name].cards === 1, out.forged[name]);
      }
      // A forged answer that is a valid document is added (the manager cannot know the story), and the preview says what is wrong with it
      await page.evaluate(() => { window.__forgeNode = { id: 'n1', kind: 'component', story: 'radix-button--solid', element: true }; });
      await panel.getByRole('button', { name: '+ Default', exact: true }).click();
      await page.waitForTimeout(1800);
      out.forgedValid = await frame.locator('#storybook-root').evaluate((root) => ({
        placeholders: [...root.querySelectorAll('[data-se-placeholder]')].map((e) => e.textContent),
        cards: root.querySelectorAll('se-card').length,
      }));
      expect('a forged node that is a valid document shows the preview\'s reason, and the rest of the page is there', out.forgedValid.placeholders.length === 1 && /not a custom element/.test(out.forgedValid.placeholders[0]) && out.forgedValid.cards === 1, out.forgedValid);
      expect('nothing ran', (await pwned()) === null);

      const unexpected = errors.filter((e) => !/screens-nothing--here|shadowRoot|404|Failed to load resource/.test(e));
      expect('no console error but the ones about the story that is not there and the property with no setter', unexpected.length === 0, unexpected);
      await page.evaluate(() => sessionStorage.clear());
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`THREW ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
