// Pseudo-class states (M8, `pseudoStates`), part 3: the feature is off until it is listed. The first
// example does not list it: the panel has no States group, and the page's sheets and elements are
// left as they were while an element is selected and edit mode is on. This checks the interface;
// it does not call the manager's `setPseudoStates` (whose gate is the other half), so deleting that
// gate would not fail it. Writes no file. The dev server of `examples/react-vite` must be running
// on port 6006.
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
      await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('.card').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await tool.click();
      await page.waitForTimeout(500);
      await frame.locator('.card').click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(900);

      expect('the panel works (the check is not vacuous)', (await panel.getByText('Classes', { exact: false }).count()) > 0);
      expect('there is no States group', (await panel.getByText('States', { exact: true }).count()) === 0);
      expect('and no state button', (await panel.getByRole('button', { name: /^:(hover|focus|focus-visible|active|disabled)$/ }).count()) === 0);

      const rules = () =>
        frame.locator('body').evaluate(() => {
          let n = 0;
          const walk = (list) => {
            for (const rule of list) {
              n++;
              if (rule.cssRules) walk(rule.cssRules);
            }
          };
          for (const sheet of document.styleSheets) {
            try {
              walk(sheet.cssRules);
            } catch {
              // unreadable
            }
          }
          return n;
        });
      const before = await rules();
      // Selecting around and hovering with the pointer: nothing is marked and no rule is added
      await frame.locator('.card').hover();
      await page.waitForTimeout(500);
      const after = await rules();
      expect('no rule was added', before === after, { before, after });
      expect('no element is marked', (await frame.locator('[data-se-force]').count()) === 0);
      expect('the selection does not report a state', (await page.evaluate(() => document.querySelectorAll('[aria-pressed][title*="as if it were"]').length)) === 0);

      await tool.click();
      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
