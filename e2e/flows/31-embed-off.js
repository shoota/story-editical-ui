// embedStory, part 3: the feature is off (the first example, port 6006, does not turn it on). A
// page that already has embedded stories still renders and can be saved, but no embed can be added
// or changed: not from the panel, and not by a forged request to the server. Needs the fixtures
// e2e/fixtures/EmbedTemp.stories.tsx and EmbedNoComponent.stories.tsx copied into
// examples/react-vite/src/screens/ (deleted after). WRITES that copy of EmbedTemp.stories.tsx
// (a save of the Host page); the copy is deleted with the other.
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
      const HOST = 'screens-embedtemp--host';
      const FILE = 'src/screens/EmbedTemp.stories.tsx';
      const drafts = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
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
      const counters = () => frame.locator('#storybook-root .emb-count').allInnerTexts();

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      const original = await fileText(FILE);
      expect('the fixture is there to read', original?.includes('embed: true'));
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await frame.locator('#storybook-root .emb-render').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      await editorTab();

      // (1) A saved page with embeds renders as it does with the feature on
      out.rendered = await counters();
      expect('the embeds of a saved page render with the feature off', out.rendered.join('|') === 'count 5|count 2', out.rendered);
      await editMode(true);

      // (2) The panel does not offer to embed
      await panel.getByRole('textbox', { name: 'Filter components' }).fill('EmbedTemp');
      out.offered = {
        checkbox: await panel.getByRole('checkbox').count(),
        text: await panel.getByText(/Embed the story as it renders/).count(),
        palette: await panel.getByRole('button', { name: '+ Compose', exact: true }).count(),
      };
      expect('no way to embed in the panel, and the palette lists the stories as before', out.offered.checkbox === 0 && out.offered.text === 0 && out.offered.palette === 1, out.offered);

      // (3) What is on the page can be moved, renamed and deleted; nothing new or changed gets in
      await selectLayer('Composed');
      const before = (await drafts())?.[HOST]?.design ?? null;
      await panel.getByRole('button', { name: 'Duplicate Composed' }).click();
      await page.waitForTimeout(800);
      out.duplicate = {
        message: await panel.getByText('Embedding stories is turned off').count(),
        draft: JSON.stringify((await drafts())?.[HOST]?.design ?? null) === JSON.stringify(before),
        counters: (await counters()).length,
      };
      expect('a copy of an embed is refused, with the reason', out.duplicate.message === 1 && out.duplicate.draft && out.duplicate.counters === 2, out.duplicate);
      const title = panel.getByRole('textbox', { name: 'Prop title' });
      await title.waitFor({ timeout: 10000 });
      await title.fill('Other');
      await title.press('Enter');
      await page.waitForTimeout(800);
      out.prop = {
        message: await panel.getByText('Embedding stories is turned off').count(),
        draft: JSON.stringify((await drafts())?.[HOST]?.design ?? null) === JSON.stringify(before),
        titles: await frame.locator('#storybook-root .emb-title').allInnerTexts(),
      };
      expect('a changed prop of an embed is refused, with the reason', out.prop.message >= 1 && out.prop.draft && out.prop.titles[0] === 'On the page', out.prop);
      await panel.getByRole('button', { name: 'Move Composed down' }).click();
      await page.waitForTimeout(800);
      const moved = (await drafts())?.[HOST]?.design.nodes[0].children.map((n) => n.id);
      expect('it can be moved', moved?.join() === 'n2,n6,n3,n4', moved);
      await panel.getByRole('textbox', { name: 'Name of the selected layer' }).fill('Hero');
      await panel.getByRole('textbox', { name: 'Name of the selected layer' }).press('Enter');
      await page.waitForTimeout(800);
      out.renamed = (await drafts())?.[HOST]?.design.nodes[0].children.find((n) => n.id === 'n3')?.name;
      expect('it can be renamed', out.renamed === 'Hero', out.renamed);

      // (3b) An answer to the palette's own request that carries an embed (the preview, or anything
      // that can send the event, could make one): the manager checks it against the feature too
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__forged = 0;
        channel.on('story-editor/design-describe', (request) => {
          window.__forged++;
          channel.emit('story-editor/design-described', {
            requestId: request.requestId,
            ok: true,
            node: { id: 'n1', kind: 'component', story: 'screens-embedtemp--compose', embed: true },
            dropped: [],
          });
        });
      });
      const beforeForged = (await drafts())?.[HOST]?.design ?? null;
      const refusal = panel.getByText(/Embedding stories is turned off \(addon option "features"\): n\d+ is new or changed/);
      // The tools of the page still show what the duplicate and the prop said; the palette's is new
      const shownBefore = await refusal.count();
      await panel.getByRole('button', { name: '+ Compose', exact: true }).click();
      await page.waitForTimeout(2000);
      out.forgedAnswer = {
        asked: await page.evaluate(() => window.__forged),
        message: (await refusal.count()) - shownBefore,
        draft: JSON.stringify((await drafts())?.[HOST]?.design ?? null) === JSON.stringify(beforeForged),
        counters: (await counters()).length,
      };
      expect('an embed in an answer is refused too, naming the node, and the page is as it was', out.forgedAnswer.asked >= 1 && out.forgedAnswer.message === 1 && out.forgedAnswer.draft && out.forgedAnswer.counters === 2, out.forgedAnswer);

      // (4) Saved: the file keeps both embeds (the ones it had), in their new order
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(2500);
      const saved = await fileText(FILE);
      out.saved = { embeds: (saved?.match(/embed: true/g) ?? []).length, hero: saved?.includes("name: 'Hero'") };
      expect('the saved page keeps its two embeds', out.saved.embeds === 2 && out.saved.hero, out.saved);

      // (5) The server, asked for what the panel would not: a new embed, a changed one, a copy of
      // the page with one more. Each is refused and the file stays as it is
      const afterSave = await fileText(FILE);
      out.forged = await frame.locator('body').evaluate(async (_, args) => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = [];
        channel.on('story-editor/response', (r) => answers.push(r));
        const importPath = './src/screens/EmbedTemp.stories.tsx';
        const page = (children) => ({
          version: 1,
          nodes: [{ id: 'n1', kind: 'element', tag: 'div', children }],
        });
        const embed = (id, props) => ({ id, kind: 'component', story: 'screens-embedtemp--compose', embed: true, props });
        const request = (requestId, design) => channel.emit('story-editor/save-request', { requestId, storyId: args.host, importPath, overrides: [], design });
        request('new', page([embed('n9', { title: 'Brand new' })]));
        request('changed', page([embed('n3', { title: 'Changed', start: 5 })]));
        request('copy', page([embed('n3', { title: 'On the page', start: 5 }), embed('n10', { title: 'On the page', start: 5 })]));
        channel.emit('story-editor/duplicate-request', { requestId: 'dup', storyId: args.host, importPath, newName: 'ForgedCopy', design: page([embed('n9', {})]) });
        await new Promise((r) => setTimeout(r, 2500));
        return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
      }, { host: HOST });
      const refusals = out.forged.filter((a) => ['new', 'changed', 'copy', 'dup'].includes(a.id));
      expect('the server refuses a new, a changed and a copied embed, and a copy of the page with a new one', refusals.length === 4 && refusals.every((a) => a.ok === false && /Embedding stories is turned off \(addon option "features"\): n\d+ (is|are) new or changed/.test(a.error ?? '')), out.forged);
      out.untouched = (await fileText(FILE)) === afterSave;
      expect('and the file is as it was', out.untouched);

      // The flow saves the story file, and the dev server tells the preview that the stories changed;
      // when that reaches a preview that is still starting, Storybook itself says it was too early
      // (seen once in three runs). It is Storybook's own state, not the editor's
      out.errors = errors.filter(
        (e) => !/Failed to load resource|404|Preview\.onStoriesChanged\(\) before initialization/.test(e),
      );
      expect('no console errors', out.errors.length === 0, out.errors);
      await page.evaluate(() => sessionStorage.clear());
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
