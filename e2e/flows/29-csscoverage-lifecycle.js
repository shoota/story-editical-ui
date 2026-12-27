// CSS coverage (M8, `cssCoverage`), part 3: how long it lasts and what it touches. The check only
// reads the page: no mutation record at all in the preview's document during a check (it makes no
// element, no attribute, no style), and the document is the same text before and after. The same page
// gives the same answer twice. The preview watches the page for a change after a check and says so
// once (and the panel marks the result as out of date); after "Clear" it watches no longer, so a
// change then is not reported; a new check starts the watch again. Switching to another story drops
// the result, and so does a reload of the preview. Port 6007; the fixture is copied into
// examples/radix-themes/src/screens/. Writes no file.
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
      const story = 'screens-csscoveragetemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#cc-box').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'CSS coverage' }) });
      const checkButton = section.getByRole('button', { name: /^Check (coverage|again)$/ });
      const check = async () => {
        await checkButton.click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const html = () =>
        frame.locator('html').evaluate((el) => {
          const clone = el.cloneNode(true);
          clone.querySelectorAll('[data-se-ui]').forEach((e) => e.remove());
          const body = clone.querySelector('body');
          if (body) body.className = [...body.classList].sort().join(' ');
          return clone.outerHTML;
        });
      /** The preview's answer, whole (as the channel carries it), and how long it took */
      const ask = () =>
        page.evaluate(
          (storyId) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const requestId = `flow-${Math.random()}`;
              const started = performance.now();
              const on = (message) => {
                if (message.requestId !== requestId) return;
                channel.off('story-editor/csscoverage-done', on);
                resolve({ report: message.report, ms: performance.now() - started });
              };
              channel.on('story-editor/csscoverage-done', on);
              channel.emit('story-editor/csscoverage', { requestId, storyId });
            }),
          story,
        );
      await page.evaluate(() => {
        window.__stale = 0;
        window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/csscoverage-stale', () => window.__stale++);
      });
      const staleCount = () => page.evaluate(() => window.__stale);
      const touch = () => frame.locator('#cc-box').evaluate((el) => el.setAttribute('data-touched', String(Math.random())));

      // ---- 1. A check reads and writes nothing ----
      const before = await html();
      await frame.locator('html').evaluate(() => {
        window.__records = [];
        window.__observer = new MutationObserver((records) => window.__records.push(...records.map((r) => `${r.type}:${r.attributeName ?? ''}:${(r.target.nodeName ?? '').toLowerCase()}`)));
        window.__observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      });
      await check();
      await page.waitForTimeout(500);
      const records = await frame.locator('html').evaluate(() => {
        window.__observer.takeRecords().forEach((r) => window.__records.push(`${r.type}:${r.attributeName ?? ''}:${(r.target.nodeName ?? '').toLowerCase()}`));
        window.__observer.disconnect();
        return window.__records;
      });
      expect('no mutation of the preview document during a check', records.length === 0, records.slice(0, 8));
      expect('the document is the same text after a check', (await html()) === before);
      expect('no element of the check is left in the page', (await frame.locator('se-scratch, [data-se-coverage]').count()) === 0);

      // ---- 2. The same page, the same answer; and not slow ----
      const one = await ask();
      const two = await ask();
      expect('the same page gives the same answer', JSON.stringify(one.report) === JSON.stringify(two.report));
      out.data.ms = [Math.round(one.ms), Math.round(two.ms)];
      expect('an answer takes well under the limit of a scan on this page', one.ms < 1500 && two.ms < 1500, out.data.ms);

      // ---- 3. The watch: once after a check, none after "Clear" ----
      await check();
      expect('no "out of date" yet', (await staleCount()) === 0);
      await touch();
      await page.waitForTimeout(700);
      expect('a change of the page is reported once', (await staleCount()) === 1, await staleCount());
      expect('and the panel marks the result', (await section.getByText('The page changed since this check').count()) === 1);
      await touch();
      await page.waitForTimeout(500);
      expect('a second change is not reported again', (await staleCount()) === 1, await staleCount());
      await check();
      expect('a new check takes the mark off', (await section.getByText('The page changed since this check').count()) === 0);
      await section.getByRole('button', { name: 'Clear' }).click();
      await page.waitForTimeout(300);
      expect('"Clear" drops the result', (await panel.getByLabel('Scope').count()) === 0 && (await checkButton.innerText()) === 'Check coverage');
      await touch();
      await page.waitForTimeout(700);
      expect('after "Clear" the preview watches no more: a change is not reported', (await staleCount()) === 1, await staleCount());
      await check();
      await touch();
      await page.waitForTimeout(700);
      expect('and a new check watches again', (await staleCount()) === 2, await staleCount());

      // ---- 4. What the user writes in this tool is read like a sheet of the page ----
      const unusedNow = async () => new Set((await ask()).report.tokens.unused);
      const unusedBefore = await unusedNow();
      expect('before the edit, --cc-unread is not used', unusedBefore.has('--cc-unread'));
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      await tool.click();
      await page.waitForTimeout(600);
      await panel.getByRole('tree', { name: 'Layers' }).getByRole('treeitem', { name: /div\.cc-box/ }).click();
      await page.waitForTimeout(500);
      await panel.getByRole('textbox', { name: 'CSS property name to add' }).fill('outline-color');
      await panel.getByRole('textbox', { name: 'CSS value to add' }).fill('var(--cc-unread)');
      await panel.getByRole('button', { name: 'Add CSS' }).click();
      await page.waitForTimeout(800);
      const unusedAfter = await unusedNow();
      expect('a token that an edit made in this tool reads is used', !unusedAfter.has('--cc-unread'));
      expect('and nothing else changed sides', unusedAfter.size === unusedBefore.size - 1 && [...unusedAfter].every((name) => unusedBefore.has(name)), { before: unusedBefore.size, after: unusedAfter.size });
      await tool.click();
      await page.waitForTimeout(400);

      // ---- 5. Leaving the story, and a reload of the preview ----
      await check();
      await page.locator('[data-item-id="screens-csscoveragetemp--other"]').first().click().catch(async () => {
        await page.locator('[data-item-id="screens-csscoveragetemp"]').first().click();
        await page.locator('[data-item-id="screens-csscoveragetemp--other"]').first().click();
      });
      await frame.locator('#cc-stage').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('on another story there is no result', (await panel.getByLabel('Scope').count()) === 0 && (await checkButton.innerText()) === 'Check coverage');
      await page.locator('[data-item-id="screens-csscoveragetemp--default"]').first().click();
      await frame.locator('#cc-box').waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('and back on the first one there is none either', (await panel.getByLabel('Scope').count()) === 0);
      await check();
      expect('a check on it works again', (await panel.getByLabel('Scope').count()) === 1);
      await frame.locator('body').evaluate(() => location.reload());
      await frame.locator('#cc-box').waitFor({ timeout: 30000 });
      await page.waitForTimeout(2500);
      expect('after a reload of the preview the result is gone', (await panel.getByLabel('Scope').count()) === 0 && (await checkButton.innerText()) === 'Check coverage');
      await check();
      expect('and a check works after it', (await panel.getByLabel('Scope').count()) === 1);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
