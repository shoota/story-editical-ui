// Accessibility outline (M8, `a11yOutline`), part 7: switched off, as it is unless the config says
// so (the first example does not list it). The Story Editor panel has no Accessibility section and
// no Check button, however the page is used (edit mode, a selected element, a story switch); the
// manager never asks the preview for a check and the preview never draws a label (no message of the
// feature goes over the channel in either direction, and no label is on the canvas); nothing about
// it is kept in the session storage; no console error. Port 6006.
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
      await page.goto('http://127.0.0.1:6006/?path=/story/example-button--primary', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      // Every message of the feature that is seen on the manager's side of the channel
      await page.evaluate(() => {
        window.__seen = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        for (const name of ['a11y', 'a11y-done', 'a11y-lens', 'a11y-clear', 'a11y-stale']) {
          channel.on(`story-editor/${name}`, () => window.__seen.push(name));
        }
      });
      const section = () => panel.getByRole('heading', { name: 'Accessibility' }).count();
      const labels = () =>
        frame.locator('body').evaluate(() =>
          [...document.querySelectorAll('[data-se-ui] > div')].filter((d) => d.style.display === 'block' && d.textContent && !d.style.background.includes('28, 126, 214')).length,
        );

      expect('the Story Editor panel is there, so the addon is', (await panel.getByRole('heading', { name: 'Edit', exact: true }).count()) === 1);
      expect('there is no Accessibility section', (await section()) === 0);
      expect('and no Check accessibility button', (await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).count()) === 0);

      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root button').first().click({ force: true });
      await page.waitForTimeout(600);
      expect('edit mode does not bring the section', (await section()) === 0);
      expect('and a selected element does not either', (await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).count()) === 0);
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);

      const secondary = page.locator('[data-item-id="example-button--secondary"]');
      if (!(await secondary.count())) await page.locator('[data-item-id="example-button"]').click();
      await secondary.first().click();
      await page.waitForTimeout(2500);
      const tab2 = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab2.getAttribute('aria-selected')) !== 'true') await tab2.click();
      await page.waitForTimeout(500);
      expect('nor does a story switch', (await section()) === 0 && (await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).count()) === 0);
      expect('no label is on the canvas', (await labels()) === 0);
      const seen = await page.evaluate(() => window.__seen);
      expect('no message of the feature went over the channel', seen.length === 0, seen);
      const stored = await page.evaluate(() => JSON.stringify(Object.entries(sessionStorage)));
      expect('nothing about it is kept', !/a11y/i.test(stored), stored.slice(0, 200));
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
