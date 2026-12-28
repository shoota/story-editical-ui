// webComponents, part 2: a custom element from the palette to the story file and back. Radix Themes
// example (port 6007, the feature is on there). Needs the fixtures e2e/fixtures/Wc*Temp.* in
// examples/radix-themes/src/screens/ (deleted after).
// WRITES `examples/radix-themes/src/components/WcLife.stories.tsx` (next to the story that is
// open) and takes it back at the end (the flow checks that the file is gone). If it stops half way,
// remove that file by hand.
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
      const origin = 'http://127.0.0.1:6007';
      const base = `${origin}/?path=/story/`;
      const SCREEN = 'screens-wclife--default';
      const FILE = 'src/components/WcLife.stories.tsx';
      const draft = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const root = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      const inside = (target) =>
        target.locator('#storybook-root').evaluate((e) => {
          const card = e.querySelector('se-card');
          return {
            items: card ? JSON.stringify(card.items) : null,
            shadow: card ? card.shadowRoot.querySelector('.items').textContent : null,
            heading: card ? card.shadowRoot.querySelector('.heading').textContent : null,
            badges: [...e.querySelectorAll('se-card > se-badge')].length,
          };
        });
      const editorTab = async () => {
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(400);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const layer = (label) =>
        panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem').filter({ hasText: label });
      const insert = async (filter, name) => {
        await panel.getByRole('textbox', { name: 'Filter components' }).fill(filter);
        await panel.getByRole('button', { name: `+ ${name}`, exact: true }).click();
        await page.waitForTimeout(900);
      };
      const fileText = async (path) => {
        const res = await page.request.get(`${origin}/${path}?raw`);
        if (!res.ok()) return undefined;
        const match = /^export default (".*");?\s*$/m.exec(await res.text());
        return match ? JSON.parse(match[1]) : undefined;
      };

      // Storybook's own error right after a story file is created or written ("importers[path] is not
      // a function": the story is asked for before its index has it). The file is there, so a reload
      // of the preview shows the story. Only the preview is reloaded: the manager's list of what was
      // written starts empty again when the manager is reloaded, and the take-backs below need it
      const heal = async () => {
        for (let attempt = 0; attempt < 3 && (await frame.getByText('importers[path] is not a function').count()) > 0; attempt++) {
          out.reloads = (out.reloads ?? 0) + 1;
          await page.evaluate(() => document.querySelector('#storybook-preview-iframe')?.contentWindow?.location.reload());
          await page.waitForTimeout(3500);
        }
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}radix-button--solid`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      expect('the screen is not there to begin with', (await fileText(FILE)) === undefined);

      // (1) A new screen, and custom elements put in from the palette: the second goes into the first
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);
      await editorTab();
      await panel.getByRole('textbox', { name: 'Name of the new screen' }).fill('WcLife');
      await panel.getByRole('button', { name: 'New screen' }).click();
      await page.waitForFunction((id) => location.search.includes(id), SCREEN, { timeout: 30000 });
      await page.waitForTimeout(2500);
      await heal();
      await editorTab();
      await editMode(true);
      await insert('WcCard', 'With Items');
      await layer('WcCard').first().getByRole('button').first().click();
      await page.waitForTimeout(700);
      out.selectedBeforeBadge = {
        layer: await layer('WcCard').first().getAttribute('aria-selected'),
        hint: await panel.getByText(/New items go into/).first().innerText().catch(() => 'no hint'),
      };
      await insert('WcBadge', 'Default');
      out.built = await inside(frame);
      expect(
        'the card has its list as a property, its heading, and the badge in it',
        out.built.items === '[1,2,3]' && out.built.shadow === 'items:[1,2,3]' && out.built.heading === 'With items' && out.built.badges === 1,
        out.built,
      );
      const before = await root();
      out.draftNodes = (await draft())?.[SCREEN].design.nodes.map((n) => ({
        id: n.id,
        element: n.element,
        story: n.story,
        children: n.children?.map((c) => `${c.id}:${c.element ? 'element' : c.kind}`),
      }));
      expect(
        'the draft has the card, marked, with the badge, marked, in it',
        out.draftNodes.length === 1 && out.draftNodes[0].element === true && out.draftNodes[0].children.join() === 'n2:element',
        out.draftNodes,
      );

      // (2) What the code export and the HTML export say about it
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const emit = channel.emit.bind(channel);
        window.__sent = [];
        channel.emit = (event, ...args) => {
          window.__sent.push([event, args[0]]);
          return emit(event, ...args);
        };
      });
      await panel.getByRole('button', { name: 'Copy as component' }).click();
      await panel.getByRole('textbox', { name: 'Exported text' }).waitFor({ timeout: 20000 });
      out.tsx = await panel.getByRole('textbox', { name: 'Exported text' }).inputValue();
      out.notes = await panel.getByRole('list', { name: 'Not exported' }).allInnerTexts();
      out.asked = (await page.evaluate(() => window.__sent))
        .filter(([event]) => /export-imports/.test(event))
        .map(([, request]) => (request?.stories ?? []).map((story) => story.storyId).sort());
      expect(
        'the manager asked the server about both stories (the server says what their component is)',
        out.asked.length === 1 && out.asked[0].join() === 'screens-wcbadge--default,screens-wccard--with-items',
        out.asked,
      );
      expect(
        'the code writes the tags, with the props (a list as an expression) and the badge in the card',
        /<se-card heading="With items" items=\{\[1,2,3\]\}>/.test(out.tsx) && /<se-badge tone="info">/.test(out.tsx) && /<\/se-card>/.test(out.tsx),
        out.tsx,
      );
      expect('and imports nothing', !/^import /m.test(out.tsx), out.tsx);
      expect(
        'a note for each element says what the code still needs',
        out.notes.join('|').includes('se-card is a custom element, written as a tag') && out.notes.join('|').includes('se-badge is a custom element, written as a tag'),
        out.notes,
      );
      await panel.getByRole('button', { name: 'Copy as HTML' }).click();
      await page.waitForTimeout(1200);
      out.html = await panel.getByRole('textbox', { name: 'Exported text' }).inputValue();
      expect(
        'the HTML has the tags and their attributes, and not the editor\'s marks (properties and shadow roots are not in it)',
        /<se-card heading="With items"/.test(out.html) && /<se-badge tone="info"/.test(out.html) && !/data-se-/.test(out.html) && !/items:/.test(out.html),
        out.html.slice(0, 400),
      );

      // (3) Saved: the file holds the elements; a fresh tab shows the same page
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(2500);
      const saved = await fileText(FILE);
      out.saved = {
        elements: (saved?.match(/element: true/g) ?? []).length,
        stories: ['screens-wccard--with-items', 'screens-wcbadge--default'].map((id) => saved?.includes(id)),
        tagInFile: /se-card|se-badge/.test(saved ?? ''),
      };
      expect('the file has two elements and names both stories', out.saved.elements === 2 && out.saved.stories.every(Boolean), out.saved);
      expect('and no tag: the document names stories, the stories name the tags', out.saved.tagInFile === false, out.saved);
      const other = await page.context().newPage();
      await other.setViewportSize({ width: 1440, height: 1000 });
      await other.goto(`${base}${SCREEN}`, { timeout: 60000 });
      const otherFrame = other.frameLocator('#storybook-preview-iframe');
      await otherFrame.locator('#storybook-root se-card').first().waitFor({ state: 'attached', timeout: 60000 });
      await other.waitForTimeout(2000);
      const reloaded = await otherFrame.locator('#storybook-root').evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      out.reloaded = await inside(otherFrame);
      await other.close();
      expect('identical in a fresh tab with no draft', reloaded === before, { before: before.slice(0, 300), reloaded: reloaded.slice(0, 300) });
      expect('and the element has what its code made of the props there too', JSON.stringify(out.reloaded) === JSON.stringify(out.built), out.reloaded);

      // (4) Delete the badge, undo; the card is deleted and the page is empty, undo
      await layer('WcBadge').last().getByRole('button', { name: /^Delete/ }).click();
      await page.waitForTimeout(800);
      out.afterDelete = await inside(frame);
      expect('deleting the badge leaves the card', out.afterDelete.badges === 0 && out.afterDelete.items === '[1,2,3]', out.afterDelete);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      expect('undo brings the page back as it was', (await root()) === before, (await root()).slice(0, 300));

      // (5) Take the writes back: the save first (the newer), then the file that was created
      out.changesBefore = await panel.getByRole('heading', { name: 'File changes' }).locator('xpath=..').innerText();
      await panel.getByRole('button', { name: /^Take back: Saved edits of/ }).click();
      await page.waitForTimeout(3000);
      out.afterSaveTakeBack = (await fileText(FILE))?.includes('element: true');
      expect('the file has no element again', out.afterSaveTakeBack === false, out.afterSaveTakeBack);
      // Whether anything is left unsaved depends on how the take-back and the preview's reload ran
      // (the take-back of a save has the same two outcomes in flow 19-radix-compose.js, on `main` too)
      const discard = panel.getByRole('button', { name: 'Discard unsaved' });
      out.discardEnabled = (await discard.getAttribute('aria-disabled')) !== 'true';
      if (out.discardEnabled) {
        await discard.click();
        await page.waitForTimeout(800);
      }
      await panel.getByRole('button', { name: /^Take back: Created/ }).click();
      await page.waitForTimeout(3500);
      out.afterCreateTakeBack = { file: await fileText(FILE), url: page.url().split('?')[1] };
      expect('the file is gone', out.afterCreateTakeBack.file === undefined, out.afterCreateTakeBack);
      expect('and the manager is on the story it came from', /radix-button--solid/.test(out.afterCreateTakeBack.url), out.afterCreateTakeBack.url);

      out.errors = errors.filter((e) => !/importers\[path\] is not a function|Failed to load the Storybook preview file|before initialization|404/.test(e));
      expect('no console errors', out.errors.length === 0, out.errors);
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`THREW ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
