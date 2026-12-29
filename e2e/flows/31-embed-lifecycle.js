// embedStory, part 2: an embedded story from the palette to the story file and back. Radix Themes
// example (port 6007, the feature is on there). Needs the fixtures e2e/fixtures/EmbedTemp.stories.tsx
// and EmbedNoComponent.stories.tsx in examples/radix-themes/src/screens/ (deleted after).
// WRITES `examples/radix-themes/src/components/EmbedLife.stories.tsx` (next to the story that is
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
      // Console errors that WebKit gives while story files are added or removed, and Chromium did not in any run (so there
      // nothing is accepted): the story index and the update of the stories module failing to load ("Load failed" is
      // WebKit's text for a request that failed, and Storybook's handler of the update then gets no module), and React's warning that an update of the design page (`DesignRoot`)
      // was not wrapped in act. They are listed in the data (`devNoise`); the flows still end as they should with them
      const DEV_NOISE =
        page.context().browser().browserType().name() === 'chromium'
          ? /(?!)/
          : /^Error loading story index|^TypeError: Load failed|^pageerror TypeError: Load failed|^\[vite\] (TypeError: Importing a module script failed|Failed to reload)|^pageerror TypeError: undefined is not an object \(evaluating 'newModule\.importFn'\)|^An update to %s inside a test was not wrapped in act/;
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const origin = 'http://127.0.0.1:6007';
      const base = `${origin}/?path=/story/`;
      const SCREEN = 'screens-embedlife--default';
      const FILE = 'src/components/EmbedLife.stories.tsx';
      const draft = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const root = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      const editorTab = async () => {
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(400);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const insert = async (filter, name, embed) => {
        await panel.getByRole('textbox', { name: 'Filter components' }).fill(filter);
        const box = panel.getByRole('checkbox', { name: /Embed the story as it renders/ });
        if ((await box.isChecked()) !== embed) await box.click();
        await panel.getByRole('button', { name: `+ ${name}`, exact: true }).click();
        await page.waitForTimeout(900);
      };
      const fileText = async (path) => {
        const res = await page.request.get(`${origin}/${path}?raw`);
        if (!res.ok()) return undefined;
        const match = /^export default (".*");?\s*$/m.exec(await res.text());
        return match ? JSON.parse(match[1]) : undefined;
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}radix-button--solid`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      expect('the screen is not there to begin with', (await fileText(FILE)) === undefined);

      // (1) A new screen, and a story embedded in it from the palette
      await page.goto(`${base}radix-button--solid`, { timeout: 60000 });
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);
      await editorTab();
      await panel.getByRole('textbox', { name: 'Name of the new screen' }).fill('EmbedLife');
      await panel.getByRole('button', { name: 'New screen' }).click();
      await page.waitForFunction((id) => location.search.includes(id), SCREEN, { timeout: 30000 });
      await page.waitForTimeout(2500);
      await editorTab();
      await editMode(true);
      out.checkbox = await panel.getByRole('checkbox', { name: /Embed the story as it renders/ }).count();
      expect('the palette offers to embed (the feature is on)', out.checkbox === 1, out.checkbox);
      await insert('EmbedTemp', 'Compose', true);
      await insert('EmbedTemp', 'Compose', false);
      await insert('EmbedNoComponent', 'Render', true);
      out.built = await frame.locator('#storybook-root').evaluate((e) => ({
        render: [...e.querySelectorAll('.emb-render .emb-title')].map((x) => x.textContent),
        component: [...e.querySelectorAll('.emb-component')].length,
        nocomp: [...e.querySelectorAll('.emb-nocomp')].map((x) => x.textContent),
        stamps: [...e.querySelectorAll('[data-se-node]')].map((x) => `${x.getAttribute('data-se-node')}:${x.localName}`),
      }));
      expect('an embed, a component and an embed of a story with no component are on the page', out.built.render.join() === 'Embedded title' && out.built.component === 1 && out.built.nocomp.join() === 'No component here' && out.built.stamps.length === 3, out.built);
      const before = await root();

      // (2) What the code export and the HTML export say about it
      // What the manager asks the server about: only the stories that are used as components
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
      // The component of the fixture is defined in its story file, so it cannot be imported: its
      // comment says that, and is not the embed's
      out.asked = (await page.evaluate(() => window.__sent))
        .filter(([event]) => /export-imports/.test(event))
        .map(([, request]) => (request?.stories ?? []).map((story) => story.storyId));
      expect('the manager asked the server about the component\'s story only, not about the embeds\' stories', out.asked.length === 1 && out.asked[0].join() === 'screens-embedtemp--compose', out.asked);
      expect('the code has a comment where each embed is, and the component\'s own comment says why it is not exported', (out.tsx.match(/an embedded story is not exported/g) ?? []).length === 2 && /Box is not imported by its story file/.test(out.tsx), out.tsx);
      expect('the code names no story of the fixture as a tag', !/EmbedTemp\b|EmbedNoComponent\b/.test(out.tsx.replace(/\{\/\*.*?\*\/\}/g, '')), out.tsx);
      expect('the notes say why', /an embedded story renders by its own function/.test(out.notes.join('|')), out.notes);
      await panel.getByRole('button', { name: 'Copy as HTML' }).click();
      await page.waitForTimeout(1200);
      out.html = await panel.getByRole('textbox', { name: 'Exported text' }).inputValue();
      expect('the HTML is what the embeds rendered, without the editor\'s marks', /class="emb-render"/.test(out.html) && /class="emb-nocomp"/.test(out.html) && !/data-se-/.test(out.html), out.html.slice(0, 400));

      // (3) Saved: the file holds the embeds; a fresh tab shows the same page
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(2500);
      const saved = await fileText(FILE);
      out.saved = {
        embeds: (saved?.match(/embed: true/g) ?? []).length,
        stories: ['screens-embedtemp--compose', 'screens-embednocomponent--render'].map((id) => saved?.includes(id)),
      };
      expect('the file has two embeds and names both stories', out.saved.embeds === 2 && out.saved.stories.every(Boolean), out.saved);
      const other = await page.context().newPage();
      await other.setViewportSize({ width: 1440, height: 1000 });
      await other.goto(`${base}${SCREEN}`, { timeout: 60000 });
      const otherFrame = other.frameLocator('#storybook-preview-iframe');
      await otherFrame.locator('#storybook-root .emb-render').first().waitFor({ timeout: 60000 });
      await other.waitForTimeout(2000);
      const reloaded = await otherFrame.locator('#storybook-root').evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      await other.close();
      expect('identical in a fresh tab with no draft', reloaded === before, { before: before.slice(0, 300), reloaded: reloaded.slice(0, 300) });

      // (4) Delete an embed, save: the file no longer has it. Undo of the delete brings it back
      await panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem').filter({ hasText: 'embed' }).first().getByRole('button', { name: /^Delete/ }).click();
      await page.waitForTimeout(800);
      out.afterDelete = (await draft())?.[SCREEN].design.nodes.map((n) => `${n.id}:${n.embed ? 'embed' : n.kind}`);
      expect('one embed is gone from the draft', out.afterDelete.join() === 'n2:component,n3:embed', out.afterDelete);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      expect('undo brings the page back as it was', (await root()) === before, (await root()).slice(0, 300));

      // (5) Take the writes back: the save first (the newer), then the file that was created
      out.changesBefore = await panel.getByRole('heading', { name: 'File changes' }).locator('xpath=..').innerText();
      await panel.getByRole('button', { name: /^Take back: Saved edits of/ }).click();
      await page.waitForTimeout(3000);
      out.changesAfter = await panel.getByRole('heading', { name: 'File changes' }).locator('xpath=..').innerText();
      out.afterSaveTakeBack = (await fileText(FILE))?.includes('embed: true');
      expect('the file has no embed again', out.afterSaveTakeBack === false, out.afterSaveTakeBack);
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: /^Take back: Created/ }).click();
      await page.waitForTimeout(3500);
      out.afterCreateTakeBack = { file: await fileText(FILE), url: page.url().split('?')[1] };
      expect('the file is gone', out.afterCreateTakeBack.file === undefined, out.afterCreateTakeBack);
      expect('and the manager is on the story it came from', /radix-button--solid/.test(out.afterCreateTakeBack.url), out.afterCreateTakeBack.url);

      out.devNoise = errors.filter((e) => DEV_NOISE.test(e));
      out.errors = errors.filter((e) => !/Failed to load the Storybook preview file|before initialization|404/.test(e) && !DEV_NOISE.test(e));
      expect('no console errors', out.errors.length === 0, out.errors);
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
