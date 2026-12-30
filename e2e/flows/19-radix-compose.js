// Radix Themes example (M7), part 2: build a screen from Radix components, with a token and a class
// on it, save it, open the saved screen in a second tab, and take the writes back. WRITES
// `examples/radix-themes/src/components/RadixTemp.stories.tsx` (next to the story that is open) and
// takes it back at the end (the flow checks that the file is gone). If it stops half way, remove
// that file by hand. The dev server of `examples/radix-themes` must be running
// on port 6007.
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
      const SCREEN = 'screens-radixtemp--default';
      const draft = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const root = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      const stamps = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) => [...e.querySelectorAll('[data-se-node]')].map((x) => x.localName));
      const editorTab = async () => {
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(400);
      };
      const open = async (story, ready) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2000);
        await editorTab();
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const palette = async (filter, name) => {
        await panel.getByRole('textbox', { name: 'Filter components' }).fill(filter);
        await panel.getByRole('button', { name: `+ ${name}`, exact: true }).click();
        await page.waitForTimeout(700);
      };
      const fileText = async (path) => {
        const res = await page.request.get(`${origin}/${path}?raw`);
        if (!res.ok()) return undefined;
        const match = /^export default (".*");?\s*$/m.exec(await res.text());
        return match ? JSON.parse(match[1]) : undefined;
      };
      const settle = async (ms) => page.waitForTimeout(ms);

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}radix-button--solid`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      // A control for the way files are read: a story that is there can be read
      expect('files can be read', (await fileText('src/components/Button.stories.tsx'))?.includes('Radix/Button'));
      expect('the screen is not there to begin with', (await fileText('src/components/RadixTemp.stories.tsx')) === undefined);

      // (1) A new screen next to the story that is open; it starts empty
      await open('radix-button--solid', '#storybook-root button');
      await panel.getByRole('textbox', { name: 'Name of the new screen' }).fill('RadixTemp');
      await panel.getByRole('button', { name: 'New screen' }).click();
      await page.waitForFunction((id) => location.search.includes(id), SCREEN, { timeout: 30000 });
      await settle(2500);
      await editorTab();
      out.empty = await root();
      expect('it starts empty', out.empty === '' || /^<div[^>]*radix-themes[^>]*><\/div>$/.test(out.empty), out.empty);
      await editMode(true);

      // (2) Components of the design system go in from the palette. Radix's own layout is kept
      await palette('Radix/Heading', 'Default');
      await palette('Callout/Root', 'Default');
      await palette('Radix/Button', 'Solid');
      await palette('Radix/Badge', 'Default');
      out.built = {
        stamps: await stamps(),
        classes: await frame.locator('#storybook-root').evaluate((e) => [...e.querySelectorAll('[data-se-node]')].map((x) => x.className)),
      };
      expect('four nodes, rendered by Radix', out.built.stamps.join() === 'h2,div,button,span' && /rt-Heading/.test(out.built.classes[0]) && /rt-CalloutRoot/.test(out.built.classes[1]) && /rt-Button/.test(out.built.classes[2]) && /rt-Badge/.test(out.built.classes[3]), out.built);
      expect('no element of the editor’s own between the theme and the nodes', (await frame.locator('#storybook-root > .radix-themes > [data-se-node]').count()) === 4);

      // (3) A token on the badge and a class on the button, both on nodes of the page
      await frame.locator('#storybook-root span[data-se-node]').click({ position: { x: 3, y: 3 } });
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: 'marginLeft: choose a token', exact: true }).click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('--space-3');
      await page.getByRole('option', { name: /--space-3/ }).click();
      await page.waitForTimeout(600);
      out.badgeMargin = await frame.locator('#storybook-root span[data-se-node]').evaluate((e) => getComputedStyle(e).marginLeft);
      expect('the badge has the margin of --space-3', out.badgeMargin === '12px', out.badgeMargin);
      await frame.locator('#storybook-root button[data-se-node]').click({ position: { x: 3, y: 3 } });
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await page.getByRole('textbox', { name: 'Search classes' }).fill('xs:rt-r-size-3');
      await page.getByRole('option', { name: /^xs:rt-r-size-3\b/ }).first().click();
      await page.waitForTimeout(700);
      out.buttonHeight = await frame.locator('#storybook-root button[data-se-node]').evaluate((e) => getComputedStyle(e).height);
      expect('the button has the size of xs:rt-r-size-3 (40px)', out.buttonHeight === '40px', out.buttonHeight);
      const built = await root();

      // (4) Save: the file holds the page, and the page comes back the same after a reload
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await settle(2500);
      expect('no draft after saving', Object.keys((await draft()) ?? {}).length === 0, await draft());
      const saved = await fileText('src/components/RadixTemp.stories.tsx');
      out.saved = {
        stories: ['radix-heading--default', 'radix-callout-root--default', 'radix-button--solid', 'radix-badge--default'].map((id) => saved?.includes(id)),
        token: saved?.includes('var(--space-3)'),
        className: saved?.includes('xs:rt-r-size-3'),
      };
      expect('the file names the four stories', out.saved.stories.every(Boolean), out.saved);
      expect('and keeps the token and the class', out.saved.token && out.saved.className, out.saved);
      // The saved screen in a second tab (a reload here would forget the list of file changes)
      const other = await page.context().newPage();
      await other.setViewportSize({ width: 1440, height: 1000 });
      await other.goto(`${base}${SCREEN}`, { timeout: 60000 });
      const otherFrame = other.frameLocator('#storybook-preview-iframe');
      await otherFrame.locator('#storybook-root [data-se-node]').first().waitFor({ timeout: 60000 });
      await other.waitForTimeout(2000);
      const reloaded = await otherFrame
        .locator('#storybook-root')
        .evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      await other.close();
      expect('identical in a fresh tab with no draft', reloaded === built, { built: built.slice(0, 300), reloaded: reloaded.slice(0, 300) });

      // (5) Take the writes back: the save first (the newer), then the file that was created
      await panel.getByRole('button', { name: /^Take back: Saved edits of/ }).click();
      await settle(3000);
      out.afterSaveTakeBack = {
        file: (await fileText('src/components/RadixTemp.stories.tsx'))?.includes('radix-badge--default'),
        draft: Object.keys((await draft()) ?? {}).length,
      };
      expect('the page is empty in the file again', out.afterSaveTakeBack.file === false, out.afterSaveTakeBack);
      expect('and the edits are the draft', out.afterSaveTakeBack.draft === 1, out.afterSaveTakeBack);
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: /^Take back: Created/ }).click();
      await settle(3500);
      out.afterCreateTakeBack = {
        file: await fileText('src/components/RadixTemp.stories.tsx'),
        url: page.url().split('?')[1],
      };
      expect('the file is gone', out.afterCreateTakeBack.file === undefined, out.afterCreateTakeBack);
      expect('and the manager is on the story it came from', /radix-button--solid/.test(out.afterCreateTakeBack.url), out.afterCreateTakeBack.url);

      out.devNoise = errors.filter((e) => DEV_NOISE.test(e));
      out.errors = errors.filter((e) => !/Failed to load the Storybook preview file|before initialization|404/.test(e) && !DEV_NOISE.test(e));
      expect('no console errors', out.errors.length === 0, out.errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
