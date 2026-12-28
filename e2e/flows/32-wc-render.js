// webComponents, part 1: what a custom element shows on a design page, and what can be done to it.
// Radix Themes example (port 6007, the feature is on there). Needs the fixtures
// e2e/fixtures/Wc*Temp.* copied into examples/radix-themes/src/screens/ (and deleted after).
// Writes nothing: edits stay drafts.
//
// The elements are hand-written (e2e/fixtures/WcElementsTemp.tsx): a card with a shadow root, three
// slots and a property, a badge, one that is defined late and one that never is. No Web Components
// library is used, so nothing here says how a real design system's elements behave.
async (page) => {
  const out = { failed: [] };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const HOST = 'screens-wcpage--host';
      const drafts = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const find = (list, id) => {
        for (const n of list ?? []) {
          if (n.id === id) return n;
          const inside = find(n.children, id);
          if (inside) return inside;
        }
        return undefined;
      };
      const draftNode = async (story, id) => find((await drafts())?.[story]?.design?.nodes, id);
      const editorTab = async () => {
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(400);
      };
      const open = async (story, ready) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2000);
        await editorTab();
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const layer = (label) =>
        panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem').filter({ hasText: label });
      const selectLayer = async (label) => {
        await layer(label).first().getByRole('button').first().click();
        await page.waitForTimeout(700);
      };
      const selectedLayers = () =>
        panel
          .getByRole('tree', { name: 'Page layers' })
          .getByRole('treeitem')
          .evaluateAll((items) =>
            items
              .filter((i) => i.getAttribute('aria-selected') === 'true')
              .map((i) => i.innerText.split('\n')[0].replace(/\s+(element|embed|div|p|span|text)$/, '').trim()),
          );
      const insert = async (filter, name) => {
        await panel.getByRole('textbox', { name: 'Filter components' }).fill(filter);
        await panel.getByRole('button', { name: `+ ${name}`, exact: true }).click();
        await page.waitForTimeout(900);
      };
      const slotField = () => panel.getByRole('textbox', { name: /^Slot of / });
      const snapshot = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const cards = [...root.querySelectorAll('se-card')];
          const first = cards[0];
          return {
            stamps: [...root.querySelectorAll('[data-se-node]')].map(
              (e) => `${e.getAttribute('data-se-node')}:${e.localName}`,
            ),
            cards: cards.length,
            heading: first?.getAttribute('heading') ?? null,
            items: first ? JSON.stringify(first.items) : null,
            shadowItems: first?.shadowRoot.querySelector('.items').textContent ?? null,
            shadowHeading: first?.shadowRoot.querySelector('.heading').textContent ?? null,
            padding: first ? getComputedStyle(first.shadowRoot.querySelector('.inner')).paddingTop : null,
            slots: first
              ? [...first.children].map((c) => `${c.localName}:${c.assignedSlot ? c.assignedSlot.name : '-'}`)
              : [],
            textSlots: first
              ? [...first.childNodes].filter((n) => n.nodeType === 3).map((n) => n.assignedSlot?.name ?? '-')
              : [],
            placeholders: [...root.querySelectorAll('[data-se-placeholder]')].map((e) => e.textContent),
          };
        });

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());

      // (1) The saved page: the elements are defined, their props are on them, their children fill the slots
      await open(HOST, '#storybook-root se-card[data-se-node]');
      out.first = await snapshot();
      expect(
        'each node has its stamp, a custom element on the element itself',
        out.first.stamps.join() === 'n1:div,n2:se-card,n3:span,n6:se-badge,n8:p',
        out.first.stamps,
      );
      expect(
        'a prop that is an attribute of the element is one, and a prop that is a property is set as one',
        out.first.heading === 'Hello' && out.first.items === '[1,2,3]',
        out.first,
      );
      expect(
        'the element ran its own code on them (inside its shadow root)',
        out.first.shadowHeading === 'Hello' && out.first.shadowItems === 'items:[1,2,3]',
        out.first,
      );
      expect(
        'the children fill the slots they name: header, footer (a component given a slot prop) and the default one',
        out.first.slots.join() === 'span:header,se-badge:footer' && JSON.stringify(out.first.textSlots) === '[""]',
        out.first,
      );
      expect('a token of the page reaches into the shadow root', out.first.padding === '16px', out.first.padding);
      expect('no placeholder', out.first.placeholders.length === 0, out.first.placeholders);
      // Each element was made once: a page that remade an element that was already defined would show here
      out.made = await frame.locator('#storybook-root').evaluate(() => window.__made);
      expect('each custom element was made once', out.made?.['se-card'] === 1 && out.made?.['se-badge'] === 1, out.made);
      out.badge = await frame.locator('se-badge').evaluate((e) => ({
        tone: e.getAttribute('tone'),
        reflected: e.classList.contains('se-tone'),
        slot: e.getAttribute('slot'),
        text: e.textContent,
      }));
      expect(
        'a custom element inside a custom element is one, and its text is its own default slot',
        out.badge.tone === 'info' && out.badge.reflected && out.badge.slot === 'footer' && out.badge.text === 'New',
        out.badge,
      );

      // (2) The layers say which nodes are custom elements; one is a container
      await editMode(true);
      out.layers = await panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem').allInnerTexts();
      expect(
        'the layers say which nodes are custom elements',
        out.layers.some((t) => /^Card\s+element/.test(t)) && out.layers.some((t) => /^Badge\s+element/.test(t)),
        out.layers,
      );

      // (3) A click on the element, or inside its shadow root, selects the element
      await frame.locator('p[data-se-node="n8"]').click();
      await page.waitForTimeout(700);
      expect('a paragraph is selected first', (await selectedLayers()).join() === 'p', await selectedLayers());
      await frame.locator('se-card').click({ position: { x: 1, y: 1 } });
      await page.waitForTimeout(800);
      out.selectedOnHost = await selectedLayers();
      expect('a click on the element selects its node', out.selectedOnHost.join() === 'Card', out.selectedOnHost);
      await frame.locator('p[data-se-node="n8"]').click();
      await page.waitForTimeout(700);
      // The point that is clicked is inside the shadow root, on the element's own part
      out.shadowHit = await frame.locator('se-card').evaluate((host) => {
        const box = host.shadowRoot.querySelector('.items').getBoundingClientRect();
        return host.shadowRoot.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.className ?? null;
      });
      expect('the shadow root is what is under the point that is clicked', out.shadowHit === 'items', out.shadowHit);
      await frame.locator('se-card .items').click();
      await page.waitForTimeout(800);
      out.selectedInShadow = await selectedLayers();
      expect('a click inside its shadow root selects the same node', out.selectedInShadow.join() === 'Card', out.selectedInShadow);
      expect('and no slot field is offered for a node that is not inside a custom element', (await slotField().count()) === 0);

      // (4) An edit on the element is an override on it, anchored to its node; a token works
      await panel.getByRole('button', { name: 'marginLeft: choose a token', exact: true }).click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('--space-3');
      await page.getByRole('option', { name: /--space-3/ }).click();
      await page.waitForTimeout(700);
      let draft = (await drafts())?.[HOST];
      out.override = draft.overrides.map((o) => ({ selector: o.selector, style: o.style }));
      expect(
        'the edit is anchored to the node of the element',
        out.override.length === 1 && out.override[0].selector === '[data-se-node="n2"]' && /var\(--space-3\)/.test(JSON.stringify(out.override[0].style)),
        out.override,
      );
      out.margin = await frame.locator('se-card').evaluate((e) => getComputedStyle(e).marginLeft);
      expect('and applied to the host', out.margin === '12px', out.margin);

      // (5) The props inspector: a prop set in the panel is a prop of the element
      const heading = panel.getByRole('textbox', { name: 'Prop heading' });
      await heading.waitFor({ timeout: 10000 });
      expect('the field holds the node\'s prop', (await heading.inputValue()) === 'Hello');
      await heading.fill('Changed heading');
      await heading.press('Enter');
      await page.waitForTimeout(800);
      out.afterHeading = await snapshot();
      expect(
        'a prop set in the panel reaches the element (the attribute, and what the element did with it)',
        out.afterHeading.heading === 'Changed heading' && out.afterHeading.shadowHeading === 'Changed heading',
        out.afterHeading,
      );
      expect('the node in the draft is still a custom element', (await draftNode(HOST, 'n2')).element === true);

      // (6) The slot of a node inside a custom element
      await selectLayer('span');
      const field = slotField();
      await field.waitFor({ timeout: 10000 });
      out.slotNow = await field.inputValue();
      expect('the field shows the slot an element is in', out.slotNow === 'header', out.slotNow);
      await field.fill('footer');
      await field.press('Enter');
      await page.waitForTimeout(800);
      out.afterSlot = await snapshot();
      expect('a slot set in the panel moves the child there', out.afterSlot.slots.join() === 'span:footer,se-badge:footer', out.afterSlot.slots);
      expect('and is the element\'s own attribute in the draft', (await draftNode(HOST, 'n3')).attrs.slot === 'footer');
      // Committing the value it already has changes nothing and adds nothing to the history: one undo takes the change back
      await field.press('Enter');
      await page.waitForTimeout(500);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      out.afterOneUndo = await snapshot();
      expect('committing the same slot again added no step: one undo takes the change back', out.afterOneUndo.slots.join() === 'span:header,se-badge:footer', out.afterOneUndo.slots);
      await field.fill('footer');
      await field.press('Enter');
      await page.waitForTimeout(800);
      await field.fill('');
      await field.press('Enter');
      await page.waitForTimeout(800);
      out.afterClear = await snapshot();
      expect('an empty slot is the default one, and leaves no attribute', out.afterClear.slots.join() === 'span:,se-badge:footer', out.afterClear.slots);
      expect('no attrs left in the draft', (await draftNode(HOST, 'n3')).attrs === undefined);
      await field.fill('a b');
      await field.press('Enter');
      await page.waitForTimeout(600);
      out.badName = await panel.getByText(/A slot name is letters, digits/).count();
      expect('a bad name is refused with a message, and the draft is as it was', out.badName >= 1 && (await draftNode(HOST, 'n3')).attrs === undefined, out.badName);
      // A component keeps it as a prop
      await selectLayer('Badge');
      out.badgeSlot = await slotField().inputValue();
      expect('a component node in a custom element has the field too, from its slot prop', out.badgeSlot === 'footer', out.badgeSlot);
      await slotField().fill('header');
      await slotField().press('Enter');
      await page.waitForTimeout(800);
      const badge = await draftNode(HOST, 'n6');
      expect('the slot of a component is its prop, next to the others', badge.props.slot === 'header' && badge.props.tone === 'info', badge.props);
      out.afterBadge = await snapshot();
      expect('and moves the element', out.afterBadge.slots.join() === 'span:,se-badge:header', out.afterBadge.slots);

      // (7) The palette: a story whose component is a tag is added as a custom element, into the selected one
      await selectLayer('Card');
      expect(
        'a custom element is a container: new items go into it',
        (await panel.getByText('New items go into Card').count()) === 1,
      );
      await insert('WcBadge', 'Default');
      draft = (await drafts())?.[HOST];
      const added = draft.design.nodes[0].children[0].children.at(-1);
      out.added = { story: added.story, element: added.element, props: added.props, children: added.children?.map((c) => c.text) };
      expect(
        'the story\'s args are the props and its text child is a text node, and the node is marked',
        added.story === 'screens-wcbadge--default' && added.element === true && added.props?.tone === 'info' && out.added.children?.join() === 'New',
        out.added,
      );
      await selectLayer('Card');
      await insert('WcCard', 'With Items');
      out.afterNested = await frame.locator('#storybook-root').evaluate((root) => {
        const outer = root.querySelector('[data-se-node="n2"]');
        const inner = outer.querySelector('se-card');
        return { inside: Boolean(inner), items: inner && JSON.stringify(inner.items), heading: inner?.getAttribute('heading') };
      });
      expect('a second card goes into the first, with its args (a list as a property)', out.afterNested.inside && out.afterNested.items === '[1,2,3]' && out.afterNested.heading === 'With items', out.afterNested);

      // (8) A layer dragged onto a custom element goes inside it, as onto an element; then the
      // page is put back with an undo
      await layer(/^p element/).first().dragTo(layer(/^Card element/).first());
      await page.waitForTimeout(1200);
      draft = (await drafts())?.[HOST];
      out.dragged = {
        inCard: find(draft.design.nodes, 'n2').children.map((c) => c.id).includes('n8'),
        inDom: await frame.locator('#storybook-root').evaluate((root) => root.querySelectorAll('se-card[data-se-node="n2"] > p[data-se-node="n8"]').length),
      };
      expect('dragging a layer onto a custom element puts it inside', out.dragged.inCard && out.dragged.inDom === 1, out.dragged);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      expect('an undo puts it back', (await frame.locator('#storybook-root se-card[data-se-node="n2"] > p').count()) === 0);

      // A drag on the canvas: over the middle of a custom element, in the padding of its shadow root
      // (no slotted child there), the line says "inside" and the node goes into it
      await editMode(true);
      const from = await frame.locator('#storybook-root p[data-se-node="n8"]').boundingBox();
      const cardBox = await frame.locator('#storybook-root se-card[data-se-node="n2"]').boundingBox();
      const over = { x: cardBox.x + 8, y: cardBox.y + cardBox.height * 0.4 };
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 - 12, { steps: 3 });
      await page.mouse.move(over.x, over.y, { steps: 8 });
      const line = await frame.locator('html > [data-se-drop]').evaluate((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })).catch(() => null);
      await page.mouse.up();
      await page.waitForTimeout(1200);
      draft = (await drafts())?.[HOST];
      out.canvasDrop = { line, inCard: find(draft.design.nodes, 'n2').children.map((c) => c.id).includes('n8'), holds: await frame.locator('#storybook-root se-card[data-se-node="n2"]').getAttribute('data-se-holds') };
      expect('the element of a custom element is marked as one that holds nodes', out.canvasDrop.holds === '', out.canvasDrop);
      expect('a drag on the canvas over the middle of a custom element puts the node inside it', out.canvasDrop.line !== null && out.canvasDrop.inCard, out.canvasDrop);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);

      // Duplicate, wrap, move and delete work on the element and keep what it is
      await selectLayer('Card');
      await panel.getByRole('button', { name: 'Move Card down' }).click();
      await page.waitForTimeout(700);
      await panel.getByRole('button', { name: 'Duplicate Card' }).click();
      await page.waitForTimeout(900);
      out.afterDuplicate = await frame.locator('#storybook-root').evaluate((root) => [...root.querySelectorAll('se-card')].filter((c) => c.parentElement.closest('se-card') === null).length);
      expect('a copy of the card is another card', out.afterDuplicate === 2, out.afterDuplicate);
      draft = (await drafts())?.[HOST];
      const topCards = draft.design.nodes[0].children.filter((n) => n.story === 'screens-wccard--default');
      expect('both nodes are custom elements, with ids of their own', topCards.length === 2 && topCards.every((n) => n.element === true) && new Set(topCards.map((n) => n.id)).size === 2, topCards.map((n) => n.id));
      await panel.getByRole('button', { name: /^Wrap .* in a container$/ }).click();
      await page.waitForTimeout(800);
      out.wrapped = await frame.locator('#storybook-root').evaluate((root) => {
        const mine = [...root.querySelectorAll('se-card')].filter((c) => c.parentElement.closest('se-card') === null);
        return mine.map((c) => c.parentElement.getAttribute('data-se-node'));
      });
      expect('wrapped: one of the two cards is in a new div, in the page\'s div', out.wrapped.length === 2 && out.wrapped.includes('n1') && new Set(out.wrapped).size === 2, out.wrapped);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      out.afterUndo = await frame.locator('#storybook-root').evaluate((root) => [...root.querySelectorAll('se-card')].filter((c) => c.parentElement.closest('se-card') === null).length);
      expect('two undos take the wrap and the copy back', out.afterUndo === 1, out.afterUndo);
      await panel.getByRole('button', { name: 'Delete Card' }).first().click();
      await page.waitForTimeout(800);
      out.afterDelete = await frame.locator('#storybook-root').evaluate((root) => root.querySelectorAll('se-card').length);
      expect('a card is deleted with what is in it', out.afterDelete === 0, out.afterDelete);

      // (9) A story whose component is not a custom element, and a node whose marker and story disagree
      await page.evaluate(() => sessionStorage.clear());
      await open('screens-wcpage--mismatch', '#storybook-root [data-se-placeholder]');
      out.mismatch = await snapshot();
      expect('four placeholders, and the paragraph is still there', out.mismatch.placeholders.length === 4 && out.mismatch.stamps.join() === 'n1:div,n2:div,n3:div,n4:div,n5:p', out.mismatch);
      expect('a custom element\'s story used as a component says so', /screens-wccard--default: The component of this story is a custom element/.test(out.mismatch.placeholders[0]), out.mismatch.placeholders[0]);
      expect('a component\'s story marked as a custom element says so', /radix-button--solid: The component of this story is not a custom element/.test(out.mismatch.placeholders[1]), out.mismatch.placeholders[1]);
      expect('a story of a plain tag, and one of a reserved name, belong to no component', /does not belong to a component/.test(out.mismatch.placeholders[2]) && /does not belong to a component/.test(out.mismatch.placeholders[3]), out.mismatch.placeholders);
      expect('no custom element was made of them', out.mismatch.cards === 0);
      await editMode(true);
      for (const name of ['WcPlainTag', 'WcReserved']) {
        const before = (await drafts())?.['screens-wcpage--mismatch']?.design.nodes.length ?? 5;
        await insert(name, 'Default');
        const status = await panel.getByText('This story does not belong to a component').count();
        const after = (await drafts())?.['screens-wcpage--mismatch']?.design.nodes.length ?? 5;
        expect(`${name} cannot be added: ${status} message, ${before} -> ${after} nodes`, status >= 1 && before === after);
      }

      // (10) An element that is defined a little late is waited for; one that never is is shown as it is
      // (when the late one is defined and when it first comes into the page is noted from the start of
      // the document, by polling: an observer of the document can be on the one an iframe had before)
      await page.addInitScript(() => {
        const seen = (window.__seen = {});
        customElements.whenDefined('se-late').then(() => { seen.defined = performance.now(); });
        const timer = setInterval(() => {
          if (document.querySelector('se-late')) {
            seen.shown = performance.now();
            clearInterval(timer);
          }
        }, 10);
      });
      await open('screens-wcpage--late', '#storybook-root se-never');
      await page.waitForTimeout(1500);
      out.late = await frame.locator('#storybook-root').evaluate((root) => ({
        late: root.querySelector('se-late')?.getAttribute('data-got') ?? null,
        never: root.querySelector('se-never')?.getAttribute('items') ?? null,
        stamps: [...root.querySelectorAll('[data-se-node]')].map((e) => `${e.getAttribute('data-se-node')}:${e.localName}`),
        placeholders: root.querySelectorAll('[data-se-placeholder]').length,
      }));
      expect('the late element had its property set (the page waited for the definition)', out.late.late === '[1,2]', out.late);
      out.lateMade = await frame.locator('#storybook-root').evaluate(() => window.__made?.['se-late']);
      expect('it was made once, after it was defined (the page did not show it first and make it again)', out.lateMade === 1, out.lateMade);
      // Alone, the page shows it as soon as it is defined, not when the time that is waited at most is over
      await open('screens-wcpage--late-only', '#storybook-root se-late');
      out.lateOnly = await frame.locator('#storybook-root').evaluate(() => ({ ...window.__seen, got: document.querySelector('se-late')?.getAttribute('data-got') }));
      expect('alone, the late element is shown soon after it is defined, and has its property', out.lateOnly.got === '[5]' && out.lateOnly.shown - out.lateOnly.defined < 600, out.lateOnly);
      expect('the one that is never defined is in the page with its attribute, and nothing is blocked', out.late.never === '3' && out.late.stamps.join() === 'n1:se-late,n2:se-never,n3:p' && out.late.placeholders === 0, out.late);

      // (10b) Only a custom element is marked as one that holds nodes: a component that is not one is not
      await open('screens-wcpage--plain', '#storybook-root button');
      out.holds = await frame.locator('#storybook-root').evaluate((root) =>
        ['n1', 'n2', 'n5'].map((id) => {
          const e = root.querySelector(`[data-se-node="${id}"]`);
          return `${id}:${e?.localName}:${e?.hasAttribute('data-se-holds')}`;
        }),
      );
      expect('the host of a custom element is marked as holding nodes, and the host of another component, or of an embedded story, is not', out.holds.join() === 'n1:button:false,n2:se-card:true,n5:button:false', out.holds);
      // A drag on the canvas over the middle of a component that is not a custom element does not put the node inside it
      // (what is put into a component is passed to it as `children`, which it may not render)
      await editMode(true);
      const spanBox = await frame.locator('#storybook-root [data-se-node="n5"]').boundingBox();
      const buttonBox = await frame.locator('#storybook-root button[data-se-node="n1"]').boundingBox();
      const rootIds = (draft) => (draft?.design.nodes ?? []).map((n) => n.id);
      await page.mouse.move(spanBox.x + spanBox.width / 2, spanBox.y + spanBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(spanBox.x + spanBox.width / 2 + 12, spanBox.y + spanBox.height / 2 - 12, { steps: 3 });
      await page.mouse.move(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2, { steps: 8 });
      const plainLine = await frame.locator('html > [data-se-drop]').evaluate((e) => e.getBoundingClientRect().width).catch(() => null);
      await page.mouse.up();
      await page.waitForTimeout(1200);
      const plainDraft = (await drafts())?.['screens-wcpage--plain'];
      out.plainDrop = {
        line: plainLine !== null,
        inButton: (find(plainDraft?.design.nodes, 'n1')?.children ?? []).map((c) => c.id).includes('n5'),
        inCard: (find(plainDraft?.design.nodes, 'n2')?.children ?? []).map((c) => c.id).includes('n5'),
        roots: rootIds(plainDraft).join(),
      };
      expect('a drag over the middle of a component that is not a custom element moves the node next to it (at the root), and not into it', out.plainDrop.line && !out.plainDrop.inButton && !out.plainDrop.inCard && out.plainDrop.roots.split(',').includes('n5'), out.plainDrop);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      out.plainUndo = await frame.locator('#storybook-root se-card[data-se-node="n2"] > button[data-se-node="n5"]').count();
      expect('an undo puts the embedded story back in the card, where the checks below expect it', out.plainUndo === 1, out.plainUndo);
      // The Slot field is for what is in a custom element, and not for an embedded story, nor for what is in another component
      await selectLayer('In button');
      out.slotInButton = await slotField().count();
      await selectLayer('In card');
      out.slotInCard = await slotField().count();
      await selectLayer('Embedded');
      out.slotOnEmbed = await slotField().count();
      expect('a slot field for a node in a custom element, and none for one in another component or for an embedded story', out.slotInCard === 1 && out.slotInButton === 0 && out.slotOnEmbed === 0, { inButton: out.slotInButton, inCard: out.slotInCard, onEmbed: out.slotOnEmbed });

      // (11) An element that is defined after the page stopped waiting is made again once it is
      // Not through `open`: its waits are longer than the time the element has before it is defined
      await page.goto(`${base}screens-wcpage--slow`, { timeout: 60000 });
      await frame.locator('#storybook-root se-slow').first().waitFor({ state: 'attached', timeout: 60000 });
      out.slowFirst = await frame.locator('#storybook-root').evaluate((root) => {
        const slow = root.querySelector('se-slow');
        slow.__first = true;
        return { got: slow.getAttribute('data-got'), items: slow.getAttribute('items') };
      });
      expect('until it is defined the element has only its attribute', out.slowFirst.got === null && out.slowFirst.items === '7,8', out.slowFirst);
      await frame.locator('#storybook-root se-slow[data-got]').waitFor({ state: 'attached', timeout: 15000 });
      out.slowLater = await frame.locator('#storybook-root').evaluate((root) => {
        const all = [...root.querySelectorAll('se-slow')];
        return { n: all.length, got: all[0]?.getAttribute('data-got') ?? null, first: all[0]?.__first ?? false, stamps: [...root.querySelectorAll('[data-se-node]')].map((e) => `${e.getAttribute('data-se-node')}:${e.localName}`) };
      });
      expect('once defined it is a new element that has its property, in the same node', out.slowLater.n === 1 && out.slowLater.got === '[7,8]' && out.slowLater.first === false && out.slowLater.stamps.join() === 'n1:se-slow,n2:p', out.slowLater);

      out.errors = errors.filter((e) => !/404/.test(e));
      expect('no console error', out.errors.length === 0, out.errors);
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`THREW ${String(error.message ?? error).slice(0, 400)}`);
  }
  return out;
}
