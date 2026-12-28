// webComponents, part 3: the feature is off (the first example, port 6006, does not turn it on). A
// page that already has custom elements still renders and can be saved, but no custom element can
// be added or changed: not from the panel, and not by a forged request to the server. Needs the
// fixtures e2e/fixtures/Wc*Temp.* copied into examples/react-vite/src/screens/ (deleted after).
// WRITES that copy of WcPageTemp.stories.tsx (a save of the Host page); the copy is deleted with
// the others.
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
      const origin = 'http://127.0.0.1:6006';
      const base = `${origin}/?path=/story/`;
      const HOST = 'screens-wcpage--host';
      const FILE = 'src/screens/WcPageTemp.stories.tsx';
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
      const draftNode = async (id) => find((await drafts())?.[HOST]?.design?.nodes, id);
      const design = async () => JSON.stringify((await drafts())?.[HOST]?.design ?? null);
      const editorTab = async () => {
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(400);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const selectLayer = async (label) => {
        await panel
          .getByRole('tree', { name: 'Page layers' })
          .getByRole('treeitem')
          .filter({ hasText: label })
          .first()
          .getByRole('button')
          .first()
          .click();
        await page.waitForTimeout(700);
      };
      const fileText = async (path) => {
        const res = await page.request.get(`${origin}/${path}?raw`);
        if (!res.ok()) return undefined;
        const match = /^export default (".*");?\s*$/m.exec(await res.text());
        return match ? JSON.parse(match[1]) : undefined;
      };
      const refusal = panel.getByText(/Using custom elements is turned off \(addon option "features"\)/);
      const card = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const c = root.querySelector('se-card');
          return c ? { heading: c.getAttribute('heading'), items: JSON.stringify(c.items), cards: root.querySelectorAll('se-card').length } : null;
        });

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      const original = await fileText(FILE);
      expect('the fixture is there to read', original?.includes('element: true'));
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await frame.locator('#storybook-root se-card').first().waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      await editorTab();

      // (1) A saved page with custom elements renders as it does with the feature on
      out.rendered = await card();
      expect('the elements of a saved page render with the feature off, props and all', out.rendered?.heading === 'Hello' && out.rendered.items === '[1,2,3]' && out.rendered.cards === 1, out.rendered);
      await editMode(true);

      // (2) The palette still lists the stories, and one that is a custom element is not added
      await panel.getByRole('textbox', { name: 'Filter components' }).fill('WcCard');
      expect('the palette lists the stories as before', (await panel.getByRole('button', { name: '+ Default', exact: true }).count()) === 1);
      const noDraft = await design();
      await panel.getByRole('button', { name: '+ Default', exact: true }).click();
      await page.waitForTimeout(1500);
      out.palette = {
        message: await panel.getByText(/turn on the "webComponents" feature/).count(),
        draft: (await design()) === noDraft,
        cards: (await card())?.cards,
      };
      expect('adding a custom element from the palette is refused in the palette\'s words, and nothing changes', out.palette.message === 1 && out.palette.draft && out.palette.cards === 1, out.palette);

      // (3) What is on the page can be moved, renamed and have its children's slots set; nothing new or changed gets in
      await selectLayer('Card');
      const before = await design();
      await panel.getByRole('button', { name: 'Duplicate Card' }).click();
      await page.waitForTimeout(800);
      out.duplicate = { message: await refusal.count(), draft: (await design()) === before, cards: (await card()).cards };
      expect('a copy of a custom element is refused, with the reason', out.duplicate.message === 1 && out.duplicate.draft && out.duplicate.cards === 1, out.duplicate);
      const heading = panel.getByRole('textbox', { name: 'Prop heading' });
      await heading.waitFor({ timeout: 10000 });
      await heading.fill('Other');
      await heading.press('Enter');
      await page.waitForTimeout(800);
      out.prop = { message: await refusal.count(), draft: (await design()) === before, heading: (await card()).heading };
      expect('a changed prop of a custom element is refused, with the reason', out.prop.message >= 1 && out.prop.draft && out.prop.heading === 'Hello', out.prop);
      await panel.getByRole('button', { name: 'Move Card down' }).click();
      await page.waitForTimeout(800);
      const moved = (await drafts())?.[HOST]?.design.nodes[0].children.map((n) => n.id);
      expect('it can be moved', moved?.join() === 'n8,n2', moved);
      await panel.getByRole('textbox', { name: 'Name of the selected layer' }).fill('Hero');
      await panel.getByRole('textbox', { name: 'Name of the selected layer' }).press('Enter');
      await page.waitForTimeout(800);
      out.renamed = (await draftNode('n2'))?.name;
      expect('it can be renamed', out.renamed === 'Hero', out.renamed);
      await selectLayer('span');
      const slot = panel.getByRole('textbox', { name: /^Slot of / });
      await slot.waitFor({ timeout: 10000 });
      await slot.fill('footer');
      await slot.press('Enter');
      await page.waitForTimeout(800);
      expect('an element in a custom element can be given another slot', (await draftNode('n3'))?.attrs?.slot === 'footer', await draftNode('n3'));
      await selectLayer('Badge');
      const afterSpan = await design();
      const shown = await refusal.count();
      await slot.fill('header');
      await slot.press('Enter');
      await page.waitForTimeout(800);
      out.badgeSlot = { message: (await refusal.count()) - shown, draft: (await design()) === afterSpan, slot: (await draftNode('n6'))?.props?.slot };
      expect('a custom element given another slot is a changed one: refused, with the reason', out.badgeSlot.message === 1 && out.badgeSlot.draft && out.badgeSlot.slot === 'footer', out.badgeSlot);
      await panel.getByRole('button', { name: 'Delete Badge' }).click();
      await page.waitForTimeout(800);
      expect('a custom element can be deleted', (await draftNode('n6')) === undefined);
      const shownBeforeUndo = await refusal.count();
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      out.undo = { badge: (await draftNode('n6'))?.element, message: (await refusal.count()) - shownBeforeUndo };
      expect('and an undo brings it back', out.undo.badge === true && out.undo.message === 0, out.undo);

      // (3b) An answer to the palette's own request that carries an element (the preview, or anything
      // that can send the event, could make one): the manager checks it against the feature too
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__forged = 0;
        channel.on('story-editor/design-describe', (request) => {
          window.__forged++;
          channel.emit('story-editor/design-described', {
            requestId: request.requestId,
            ok: true,
            node: { id: 'n1', kind: 'component', story: 'screens-wcbadge--default', element: true },
            dropped: [],
          });
        });
      });
      // The answer is a node that says it is an element, so the palette's own message is what is shown
      const beforeForged = await design();
      await panel.getByRole('button', { name: '+ Default', exact: true }).click();
      await page.waitForTimeout(2000);
      out.forgedAnswer = {
        asked: await page.evaluate(() => window.__forged),
        message: await panel.getByText(/turn on the "webComponents" feature/).count(),
        draft: (await design()) === beforeForged,
      };
      expect('an element in an answer is refused too, and the page is as it was', out.forgedAnswer.asked >= 1 && out.forgedAnswer.message === 1 && out.forgedAnswer.draft, out.forgedAnswer);

      // (4) The export of a page that has elements still works: the tags, and the note
      await panel.getByRole('button', { name: 'Copy as component' }).click();
      await panel.getByRole('textbox', { name: 'Exported text' }).waitFor({ timeout: 20000 });
      out.tsx = await panel.getByRole('textbox', { name: 'Exported text' }).inputValue();
      expect('the code of the page has the tags', /<se-card heading="Hello" items=\{\[1,2,3\]\}>/.test(out.tsx) && /<se-badge tone="info" slot="footer">/.test(out.tsx), out.tsx);

      // (5) Saved: the file keeps both elements (the ones it had), in their new order
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(2500);
      const saved = await fileText(FILE);
      out.saved = {
        elements: (saved?.match(/element: true/g) ?? []).length,
        had: (original?.match(/element: true/g) ?? []).length,
        hero: saved?.includes("name: 'Hero'"),
        slot: saved?.includes("slot: 'footer'"),
      };
      expect('the saved file has as many elements as it had, with the name and the slot of its span', out.saved.elements === out.saved.had && out.saved.had > 2 && out.saved.hero && out.saved.slot, out.saved);

      // (6) The server, asked for what the panel would not: a new element, a changed one, a copy, a
      // copy of the page with one more. Each is refused and the file stays as it is
      const afterSave = await fileText(FILE);
      out.forged = await frame.locator('body').evaluate(async (_, args) => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = [];
        channel.on('story-editor/response', (r) => answers.push(r));
        const importPath = './src/screens/WcPageTemp.stories.tsx';
        const page = (children) => ({ version: 1, nodes: [{ id: 'n1', kind: 'element', tag: 'div', children }] });
        const element = (id, props) => ({ id, kind: 'component', story: 'screens-wccard--default', element: true, props });
        const request = (requestId, design) => channel.emit('story-editor/save-request', { requestId, storyId: args.host, importPath, overrides: [], design });
        request('new', page([element('n9', { heading: 'Brand new' })]));
        request('changed', page([element('n2', { heading: 'Changed', items: [1, 2, 3] })]));
        request('copy', page([element('n2', { heading: 'Hello', items: [1, 2, 3] }), element('n10', { heading: 'Hello', items: [1, 2, 3] })]));
        channel.emit('story-editor/duplicate-request', { requestId: 'dup', storyId: args.host, importPath, newName: 'ForgedCopy', design: page([element('n9', {})]) });
        await new Promise((r) => setTimeout(r, 2500));
        return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
      }, { host: HOST });
      const refusals = out.forged.filter((a) => ['new', 'changed', 'copy', 'dup'].includes(a.id));
      expect('the server refuses a new, a changed and a copied element, and a copy of the page with a new one', refusals.length === 4 && refusals.every((a) => a.ok === false && /Using custom elements is turned off \(addon option "features"\): n\d+ (is|are) new or changed/.test(a.error ?? '')), out.forged);
      out.untouched = (await fileText(FILE)) === afterSave;
      expect('and the file is as it was', out.untouched);

      // The flow saves the story file, and the dev server tells the preview that the stories changed;
      // when that reaches a preview that is still starting, Storybook itself says it was too early
      // (seen once in three runs of the embed flow). It is Storybook's own state, not the editor's
      out.errors = errors.filter(
        (e) => !/Failed to load resource|404|Preview\.onStoriesChanged\(\)`? before initialization/.test(e),
      );
      expect('no console errors', out.errors.length === 0, out.errors);
      await page.evaluate(() => sessionStorage.clear());
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`THREW ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
