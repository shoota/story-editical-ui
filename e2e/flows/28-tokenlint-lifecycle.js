// Token lint (M8, `tokenLint`), part 2: what the check leaves alone and how long its answer lasts.
// The check changes nothing in the story: no mutation outside the editor's own container, the
// same document before and after, no scratch element left behind, no draft written. A change in
// the page afterwards (a changed attribute, an edit made in this tool) makes the answer "out of
// date" but keeps it on screen until "Check again"; an edit the user made counts as a group of its
// own ("Your edits") and a row says how many of its declarations are edits; "Clear", leaving the
// story and a reload of the preview all drop the answer, and the preview stops watching the page
// (it sends nothing more). A page that is slow to read is stopped at its time limit, well under
// what reading it all would take, and says so. Port 6007; the fixture is copied into
// examples/radix-themes/src/screens/ for the run. Writes no file.
async (page) => {
  const out = { failed: [], data: {} };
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
      await page.setViewportSize({ width: 1440, height: 1000 });

      const open = async (story, ready = '#tl-stage', wait = 60000) => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(ready).waitFor({ timeout: wait });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        // The wait that the page itself was given, not Playwright's 30 s: this step timed out at 30 s once in four WebKit runs, right
        // after the story of the slow page had appeared, and passed in the other three (the cause was not found)
        if ((await tab.getAttribute('aria-selected', { timeout: wait })) !== 'true') await tab.click({ timeout: wait });
        await page.waitForTimeout(500);
        // What the preview tells the manager about the page changing, counted here
        await page.evaluate(() => {
          window.__stale = 0;
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/tokenlint-stale', () => window.__stale++);
        });
      };
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      const check = async () => {
        await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const stale = () => section.getByText('The page changed since this check').count();
      const coverage = async () =>
        (await panel.getByLabel('Coverage').locator('li').allInnerTexts().catch(() => [])).map((row) => {
          const m = /\((\d+) of (\d+) declarations? use a token\)/.exec(row);
          return m ? { tokens: Number(m[1]), raw: Number(m[2]) - Number(m[1]) } : { tokens: 0, raw: 0 };
        });
      const staleCount = () => page.evaluate(() => window.__stale);
      const touch = () => frame.locator('#tl-r').evaluate((e) => e.setAttribute('data-touched', String(Date.now())));
      const drafts = () => page.evaluate(() => sessionStorage.getItem('story-editor:drafts'));

      // ---- the check changes nothing ----------------------------------------------------------------------
      await open('default');
      const ownHtml = () =>
        frame.locator('html').evaluate((html) => {
          const clone = html.cloneNode(true);
          clone.querySelectorAll('[data-se-ui]').forEach((e) => e.remove());
          return clone.outerHTML;
        });
      const own = () => frame.locator('[data-se-ui]').first().evaluate((e) => e.children.length).catch(() => -1);
      const htmlBefore = await ownHtml();
      const draftsBefore = await drafts();
      const ownBefore = await own();
      const sheetsBefore = await frame.locator('html').evaluate(() => document.styleSheets.length);
      await frame.locator('html').evaluate(() => {
        window.__changes = [];
        window.__watch = new MutationObserver((records) => {
          for (const r of records) {
            if (!(r.target instanceof Element ? r.target : r.target.parentElement)?.closest('[data-se-ui]')) {
              window.__changes.push(`${r.type} ${r.attributeName ?? ''} ${r.target.nodeName}`);
            }
          }
        });
        window.__watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      });
      await check();
      const changes = await frame.locator('html').evaluate(() => {
        window.__watch.takeRecords().forEach((r) => {
          if (!(r.target instanceof Element ? r.target : r.target.parentElement)?.closest('[data-se-ui]')) window.__changes.push(`${r.type} ${r.attributeName ?? ''} ${r.target.nodeName}`);
        });
        window.__watch.disconnect();
        return window.__changes;
      });
      out.data.changes = changes;
      expect('nothing outside the editor\'s own container was touched while the check ran', changes.length === 0, changes);
      expect('the document is the same text after the check', (await ownHtml()) === htmlBefore);
      expect('no scratch element is left, and the container has what it had', (await frame.locator('se-scratch').count()) === 0 && (await own()) === ownBefore, { own: await own(), ownBefore });
      expect('no style sheet was added', (await frame.locator('html').evaluate(() => document.styleSheets.length)) === sheetsBefore);
      expect('no draft was written', (await drafts()) === draftsBefore, { before: draftsBefore, after: await drafts() });
      expect('the check is not out of date just after it', (await stale()) === 0 && (await staleCount()) === 0);

      // ---- the other checks and this one leave each other's answers alone ------------------------------------------
      // (the check changes a scratch element's style once for every token: an observer of the page
      // must not take that for the page changing)
      const contrast = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Contrast', exact: true }) });
      await contrast.getByRole('button', { name: /^Check/ }).first().click();
      await contrast.getByText(/texts at A+/).waitFor({ timeout: 20000 });
      await check();
      await page.waitForTimeout(800);
      expect('a contrast check made before is not out of date after this check', (await contrast.getByText('The page changed since this check').count()) === 0);
      await contrast.getByRole('button', { name: /^Check/ }).first().click();
      await contrast.getByText(/texts at A+/).waitFor({ timeout: 20000 });
      await page.waitForTimeout(800);
      expect('and this check is not out of date after a contrast check', (await stale()) === 0 && (await staleCount()) === 0, await staleCount());

      // ---- a change in the page afterwards: out of date, answer kept ------------------------------------------
      const first = await coverage();
      await touch();
      await page.waitForTimeout(500);
      expect('after the page changes the note says so', (await stale()) === 1);
      expect('and the preview said it once', (await staleCount()) === 1, await staleCount());
      expect('the numbers are still on screen', JSON.stringify(await coverage()) === JSON.stringify(first), { first, now: await coverage() });
      await touch();
      await page.waitForTimeout(300);
      expect('a second change says nothing more (it has already been told)', (await staleCount()) === 1, await staleCount());
      await check();
      expect('"Check again" takes the note off', (await stale()) === 0);
      expect('and the numbers are the same, the page has not changed in what it writes', JSON.stringify(await coverage()) === JSON.stringify(first), { first, now: await coverage() });
      expect('the check began watching again: one more change, one more message', await (async () => { await touch(); await page.waitForTimeout(400); return (await staleCount()) === 2; })(), await staleCount());

      // ---- the user's own edits are a group of their own -------------------------------------------------------
      await check();
      await tool.click();
      await page.waitForTimeout(600);
      const tree = panel.getByRole('tree', { name: 'Layers' });
      await tree.getByRole('treeitem', { name: /div\.tl-e/ }).click();
      await page.waitForTimeout(500);
      const add = async (property, value) => {
        await panel.getByRole('textbox', { name: 'CSS property name to add' }).fill(property);
        await panel.getByRole('textbox', { name: 'CSS value to add' }).fill(value);
        await panel.getByRole('button', { name: 'Add CSS' }).click();
        await page.waitForTimeout(600);
      };
      const rows = () =>
        panel.getByLabel('Values that equal a token').locator('li').evaluateAll((items) =>
          items.map((item) => {
            const meta = item.querySelector('p')?.textContent ?? '';
            return {
              value: item.querySelector('code')?.textContent ?? '',
              count: Number(/^(\d+) declaration/.exec(meta)?.[1] ?? NaN),
              inEdits: Number(/(\d+) in your edits/.exec(meta)?.[1] ?? 0),
              properties: (meta.split(' · ')[1] ?? '').split(', ').filter(Boolean),
            };
          }),
        );
      expect('before the edit, the check says nothing is edited', JSON.stringify((await coverage())[2]) === '{"tokens":0,"raw":0}');
      await add('margin-bottom', '13px');
      expect('the edit made the answer out of date', (await stale()) === 1);
      await check();
      let edits = (await coverage())[2];
      out.data.afterRaw = { edits, rows: await rows() };
      expect('a written-out value typed in this tool is one declaration in "Your edits"', JSON.stringify(edits) === '{"tokens":0,"raw":1}', edits);
      const thirteen = (await rows()).find((row) => row.value === '13px');
      expect('and it is counted with the 13px rows: 8 declarations now, 1 in the edits, margin-bottom among the properties', thirteen && thirteen.count === 8 && thirteen.inEdits === 1 && thirteen.properties.includes('margin-bottom'), thirteen);
      expect('the style sheets and the inline styles are as before', JSON.stringify((await coverage()).slice(0, 2)) === JSON.stringify(first.slice(0, 2)), { first, now: await coverage() });
      await add('margin-top', 'var(--tl-space)');
      await check();
      edits = (await coverage())[2];
      expect('a value typed with var() is a use of a token in "Your edits"', JSON.stringify(edits) === '{"tokens":1,"raw":1}', edits);
      expect('and the 13px row has the same count (a declaration with a var() is not a value)', (await rows()).find((row) => row.value === '13px')?.count === 8);
      await tool.click();
      await page.waitForTimeout(400);

      // ---- "Clear": the answer goes, the preview stops watching -----------------------------------------------------
      const before = await staleCount();
      await section.getByRole('button', { name: 'Clear' }).click();
      await page.waitForTimeout(400);
      expect('Clear takes the numbers away', (await panel.getByLabel('Coverage').count()) === 0 && (await section.getByRole('button', { name: 'Check tokens' }).count()) === 1);
      await touch();
      await page.waitForTimeout(500);
      expect('and the preview, told so, does not send anything when the page changes', (await staleCount()) === before, { before, now: await staleCount() });

      // ---- leaving the story ---------------------------------------------------------------------------------------------
      await check();
      const beforeSwitch = await staleCount();
      await page.locator('[data-item-id="screens-tokenlinttemp--plain"]').first().click().catch(async () => {
        await page.locator('[data-item-id="screens-tokenlinttemp"]').first().click();
        await page.locator('[data-item-id="screens-tokenlinttemp--plain"]').first().click();
      });
      await frame.locator('#tl-stage').waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      expect('another story starts without an answer', (await panel.getByLabel('Coverage').count()) === 0 && (await section.getByRole('button', { name: 'Check tokens' }).count()) === 1);
      await touch().catch(() => undefined);
      await page.waitForTimeout(500);
      expect('and the old story\'s watch is gone', (await staleCount()) === beforeSwitch, { beforeSwitch, now: await staleCount() });
      await check();
      expect('a check of the new story is its own (no declarations of the other one)', JSON.stringify((await coverage())[0]) === '{"tokens":6,"raw":0}', await coverage());

      // ---- a reload of the preview ------------------------------------------------------------------------------------------
      await frame.locator('html').evaluate(() => location.reload()).catch(() => undefined);
      await frame.locator('#tl-stage').waitFor({ timeout: 30000 });
      await page.waitForTimeout(2500);
      expect('a reload of the preview drops the answer', (await panel.getByLabel('Coverage').count()) === 0 && (await section.getByRole('button', { name: 'Check tokens' }).count()) === 1);
      await check();
      expect('and the next check works', (await panel.getByLabel('Coverage').count()) === 1);

      // ---- a page that is slow to read -------------------------------------------------------------------------------------------
      // The page itself takes 19 s to show in Chromium and 92 s in WebKit (30,000 rules with :has() on 3,000 elements)
      await open('slow', '#tl-stress', 240000);
      const t0 = Date.now();
      await check();
      const ms = Date.now() - t0;
      const scope = await panel.getByLabel('Scope').innerText();
      out.data.slow = { ms, scope };
      expect('the check of a page with 30,000 rules is stopped at its limit and says so', /stopped at its limit/.test(scope), scope);
      expect('and it took under 3 seconds (the whole is several times that)', ms < 3000, ms);
      expect('what was read before the limit is kept: the first rule counted', JSON.stringify((await coverage())[0]) === '{"tokens":6,"raw":1}', await coverage());

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
