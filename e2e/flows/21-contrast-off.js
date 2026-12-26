// Contrast (M8, `contrast`), part 4: switched off, as it is unless the config says so (the first
// example does not list it). There is no Contrast section; the manager never sends a check, in or
// out of edit mode and across a story switch; a forged answer or a forged "stale" message from the
// preview shows nothing; the preview has no outline on the canvas; no console error. Port 6006.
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
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/example-button--primary', {
        timeout: 60000,
      });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(800);

      // Anything the manager sends about contrast is counted in the preview
      await frame.locator('body').evaluate(() => {
        window.__contrastRequests = 0;
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.on('story-editor/contrast', () => window.__contrastRequests++);
        channel.on('story-editor/contrast-clear', () => window.__contrastRequests++);
      });
      expect('the panel is there', (await panel.getByRole('heading', { name: 'Export' }).count()) === 1);
      expect('there is no Contrast section', (await panel.getByRole('heading', { name: 'Contrast' }).count()) === 0);
      expect('and no button to check', (await panel.getByRole('button', { name: /Check contrast/ }).count()) === 0);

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
      const asked = await frame.locator('body').evaluate(() => window.__contrastRequests);
      expect('the manager never asks the preview about contrast', asked === 0, asked);

      // The preview's answers, forged, do not get a section
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.emit('story-editor/contrast-done', {
          requestId: 'x',
          ok: true,
          report: { storyId: 'example-button--secondary', level: 'AA', scanned: 1, passing: 0, exempt: 0, failing: [], failingCount: 1, unknownCount: 0, unknownByReason: [], unknown: [], truncated: false },
        });
        channel.emit('story-editor/contrast-stale', { storyId: 'example-button--secondary' });
      });
      await page.waitForTimeout(500);
      expect('a forged answer shows nothing', (await panel.getByRole('heading', { name: 'Contrast' }).count()) === 0 && (await panel.getByLabel('Summary').count()) === 0);
      const outlines = await frame.locator('body').evaluate(() =>
        [...document.querySelectorAll('[data-se-ui] > div')].filter((box) => box.style.border.includes('224, 49, 49')).length,
      );
      expect('no outline on the canvas', outlines === 0, outlines);
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
