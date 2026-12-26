// Viewports (M8, `viewports`), part 3: switched off, as it is unless the config says so (the first
// example does not list it). The toolbar has no Viewports button; the manager never asks the
// preview for breakpoints, across edit mode and a story switch; a forged answer from the preview
// opens nothing and shows nothing; no extra frame is ever made; no console error. Port 6006.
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
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/example-button--primary', {
        timeout: 60000,
      });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      // Anything the manager sends about viewports is counted in the preview
      await frame.locator('body').evaluate(() => {
        window.__viewportRequests = 0;
        window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/viewports', () => window.__viewportRequests++);
      });
      expect('the edit tool is there, so the addon is', (await tool.count()) === 1);
      expect('there is no Viewports button', (await page.getByRole('button', { name: 'Show the story at several widths' }).count()) === 0);
      expect('and no Viewports text in the toolbar', (await page.getByText('Viewports', { exact: true }).count()) === 0);

      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root button').first().click({ force: true });
      await page.waitForTimeout(600);
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);
      const secondary = page.locator('[data-item-id="example-button--secondary"]');
      if (!(await secondary.count())) await page.locator('[data-item-id="example-button"]').click();
      await secondary.first().click();
      await page.waitForTimeout(2500);
      const asked = await frame.locator('body').evaluate(() => window.__viewportRequests);
      expect('the manager never asks the preview about viewports', asked === 0, asked);

      // The preview's answer, forged, opens nothing
      await frame.locator('body').evaluate(() => {
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/viewports-done', {
          requestId: 'x',
          ok: true,
          breakpoints: [{ width: 768, kind: 'min', source: 'media', count: 1 }],
        });
      });
      await page.waitForTimeout(500);
      expect('a forged answer opens no dialog', (await page.getByRole('dialog', { name: 'Viewports' }).count()) === 0);
      expect('and no frame is made', (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
