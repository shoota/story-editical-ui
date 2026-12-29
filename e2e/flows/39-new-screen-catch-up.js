// A new screen opens only when the preview can load it. Storybook's manager lists a story file that was just
// written before the preview's import function has the file, and a story that is opened in that gap fails
// ("importers[path] is not a function") and stays failed until the preview is loaded again. Without a
// wait this happened in 3 of 8 tries in Chromium and 2 of 8 in WebKit when a story file was created from outside
// the addon, and in 1 of 8 and 2 of 6 when the addon made it ("New screen").
// The flow makes the gap long and certain by holding back the request that gives the preview its new import
// function (the update of Storybook's `storybook-stories.js` module), in the two ways it can go wrong:
//   held   the request comes 3 s late: the screen opens after it, and the preview was not loaded again
//   never  the request never comes: the screen opens after a wait of its own, and the preview was loaded again
// and then checks that the screen renders (the editor's palette is there). Radix Themes example, port 6007.
// WRITES `examples/radix-themes/src/components/GateHeld<stamp>.stories.tsx` and `GateNever<stamp>.stories.tsx` (next to the
// story that is open) and takes each back after its part (the flow checks that the files are gone). If it stops
// half way, remove them by hand.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      // Console errors that WebKit gives while story files are added or removed (as in flows 31 and 32), and Chromium did not in any run (so there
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
      const HMR = '**/storybook-stories.js?t=*';
      const fileOf = (name) => `src/components/${name}.stories.tsx`;
      // New names each run: the dev server treats a file that it saw deleted and is made again as a reason to load the
      // preview again, which is not what is under test
      const stamp = Date.now().toString(36).replace(/[0-9]/g, (d) => 'abcdefghij'[d]);
      const HELD = `GateHeld${stamp}`;
      const NEVER = `GateNever${stamp}`;
      const idOf = (name) => `screens-${name.toLowerCase()}--default`;
      const exists = async (name) => (await page.request.get(`${origin}/${fileOf(name)}?raw`)).ok();

      await page.setViewportSize({ width: 1440, height: 1000 });

      /** The story the screens are made from, with a mark on the preview that a load of the preview would erase */
      const start = async () => {
        await page.goto(`${base}radix-button--solid`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
        await frame.locator('body').evaluate(() => {
          window.__kept = 'yes';
        });
      };

      /** Makes the screen from the panel and reports how it went */
      const make = async (name, id) => {
        await panel.getByRole('textbox', { name: 'Name of the new screen' }).fill(name);
        const began = Date.now();
        await panel.getByRole('button', { name: 'New screen' }).click();
        await page.waitForFunction((want) => location.search.includes(want), id, { timeout: 60000 });
        const took = Date.now() - began;
        await page.waitForTimeout(3000);
        const kept = await frame.locator('body').evaluate(() => window.__kept ?? null).catch(() => 'unreadable');
        const text = await frame.locator('body').innerText().catch(() => '');
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
        await page.waitForTimeout(800);
        const palette = await panel.getByRole('textbox', { name: 'Filter components' }).count();
        return { took, kept, failedText: /importers\[path\]|is not a function/.test(text), palette, url: page.url().split('?')[1] };
      };

      // The list of writes is in memory, so a screen is taken back before the page is loaded again
      const takeBack = async (name) => {
        await panel.getByRole('button', { name: /^Take back: Created/ }).first().click();
        await page.waitForTimeout(3500);
        expect(`${name} is taken back and its file is gone`, !(await exists(name)), await exists(name));
      };

      expect('neither screen is there to begin with', !(await exists(HELD)) && !(await exists(NEVER)));

      // ---- held: the preview learns of the file 3 s late ------------------------------------------------------
      let held = 0;
      await page.route(HMR, async (route) => {
        held++;
        await new Promise((resolve) => setTimeout(resolve, 3000));
        await route.continue().catch(() => undefined);
      });
      await start();
      const a = await make(HELD, idOf(HELD));
      await page.unroute(HMR);
      out.data.held = { ...a, requests: held };
      expect('held: the update of the stories module was asked for (and held back)', held >= 1, held);
      expect('held: the screen opened', a.url?.includes(idOf(HELD)), a.url);
      expect('held: it opened after the preview had the file (not at once)', a.took >= 2500, a.took);
      expect('held: the preview was not loaded again', a.kept === 'yes', a.kept);
      expect('held: the screen renders (no error in the preview, the editor has its palette)', !a.failedText && a.palette === 1, a);
      await takeBack(HELD);

      // ---- never: the preview does not learn of the file ------------------------------------------------------
      let refused = 0;
      await page.route(HMR, (route) => {
        refused++;
        return route.abort();
      });
      const before = errors.length;
      await start();
      const b = await make(NEVER, idOf(NEVER));
      await page.unroute(HMR);
      out.data.never = { ...b, requests: refused };
      expect('never: the update of the stories module was asked for (and refused)', refused >= 1, refused);
      expect('never: the screen opened', b.url?.includes(idOf(NEVER)), b.url);
      expect('never: the preview was loaded again (the mark is gone)', b.kept === null, b.kept);
      expect('never: the screen renders (no error in the preview, the editor has its palette)', !b.failedText && b.palette === 1, b);

      await takeBack(NEVER);

      // What follows from the request that was refused on purpose is the only thing that may be in the console, and only
      // from then on: the failed import, and Storybook's handler of the update, which is called without the new module
      // (it reads 'importFn' of undefined). An importers error is the failure that the wait is for, and is never accepted
      out.data.devNoise = errors.filter((e) => DEV_NOISE.test(e));
      out.errors = errors.filter((e, index) => !DEV_NOISE.test(e) && !(index >= before && /Failed to fetch dynamically imported module|Failed to load resource|Load failed|storybook-stories|Importing a module script failed|reading 'importFn'|newModule\.importFn/.test(e)));
      expect('no console errors (but the refused requests)', out.errors.length === 0, out.errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
