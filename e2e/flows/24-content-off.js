// Content stress (M8, `contentStress`), part 5: switched off, as it is unless the config says so
// (the first example does not list it). The toolbar has no Content button, however the page is
// used (edit mode, a story switch); no extra frame and no dialog is ever made; no console error.
// The view sends nothing over the channel in any case (it works in its frames only), so there is
// no traffic to count: what is checked is what can be seen. Port 6006.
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
      const contentButton = () => page.getByRole('button', { name: 'Show the story with stressed text' });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/example-button--primary', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      expect('the edit tool is there, so the addon is', (await tool.count()) === 1);
      expect('there is no Content button', (await contentButton().count()) === 0);
      expect('and no Content text in the toolbar', (await page.getByText('Content', { exact: true }).count()) === 0);

      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root button').first().click({ force: true });
      await page.waitForTimeout(600);
      expect('edit mode does not bring the button either', (await contentButton().count()) === 0);
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);
      const secondary = page.locator('[data-item-id="example-button--secondary"]');
      if (!(await secondary.count())) await page.locator('[data-item-id="example-button"]').click();
      await secondary.first().click();
      await page.waitForTimeout(2500);
      expect('nor does a story switch', (await contentButton().count()) === 0);
      expect('no dialog and no extra frame', (await page.getByRole('dialog').count()) === 0 && (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
