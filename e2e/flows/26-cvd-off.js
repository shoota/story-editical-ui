// Color-vision simulation (M8, `cvdSimulation`), part 3: switched off, as it is unless the config
// says so (the first example does not list it). The toolbar has no color-vision control, however
// the page is used (edit mode, a story switch); the manager holds no filter and no rule, and the
// preview iframe is not filtered; no console error. The simulation sends nothing over the channel
// in any case, so what is checked is what can be seen. Port 6006.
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
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const control = () => page.getByRole('combobox', { name: 'Color vision simulation' });
      const held = () => page.evaluate(() => ({
        svgs: document.querySelectorAll('svg[data-story-editor="cvd-filter"]').length,
        rules: document.querySelectorAll('style[data-story-editor="cvd-rule"]').length,
        iframeFilter: getComputedStyle(document.getElementById('storybook-preview-iframe')).filter,
      }));
      const clean = (h) => h.svgs === 0 && h.rules === 0 && h.iframeFilter === 'none';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/example-button--primary', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      expect('the edit tool is there, so the addon is', (await tool.count()) === 1);
      expect('there is no color-vision control', (await control().count()) === 0);
      expect('and no element of it by its label', (await page.getByLabel('Color vision simulation').count()) === 0);
      expect('nothing in the manager', clean(await held()), await held());

      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root button').first().click({ force: true });
      await page.waitForTimeout(600);
      expect('edit mode does not bring the control either', (await control().count()) === 0 && clean(await held()), await held());
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);
      const secondary = page.locator('[data-item-id="example-button--secondary"]');
      if (!(await secondary.count())) await page.locator('[data-item-id="example-button"]').click();
      await secondary.first().click();
      await page.waitForTimeout(2500);
      expect('nor does a story switch', (await control().count()) === 0 && clean(await held()), await held());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
