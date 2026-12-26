// Themes (M8, `themeMatrix`), part 5: a page whose `load` event does not come. Needs the fixture
// story in the Radix example (see 23-themes-radix.js). The flow adds an image to the preview's
// document that never arrives (it rewrites the response for iframe.html and holds the image's
// request), so the frame's `load` event does not fire while the story still renders; the view must
// still put the theme on the page, label the frame by what it shows, and let Escape close the view
// from inside the frame. Without the held image the page loads as usual and this is not a check of
// anything, so the flow checks that the page really was still loading. Writes no file. Port 6007.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      // A document that the flow rewrites is blocked from opening the dev server's WebSocket by
      // Chrome's local network access check (net::ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS), which
      // is the flow's doing and not the addon's: those errors, and only those, are not counted
      const harness = /WebSocket|\[vite\]|Failed to send error to Vite/;
      page.on('console', (m) => m.type() === 'error' && !harness.test(m.text()) && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => !harness.test(e.message) && errors.push(`pageerror ${e.message.slice(0, 200)}`));
      let held = 0;
      await page.route('**/tm-hang.png', () => {
        held++;
      });
      await page.route('**/iframe.html*', async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace('<body>', '<body><img alt="" src="/tm-hang.png" width="1" height="1">');
        await route.fulfill({ response, body });
      });
      const frame = page.frameLocator('#storybook-preview-iframe');
      const story = 'screens-themetemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tm-attr').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      const dialog = page.getByRole('dialog', { name: 'Themes' });
      await page.getByRole('button', { name: 'Show the story in every theme' }).click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForFunction(() => !document.body.innerText.includes('Reading the themes'), null, { timeout: 15000 });
      await page.waitForTimeout(6000);

      const titles = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      const at = (label) => titles.indexOf(`${story} in ${label}`);
      const inFrame = async (label, fn) => {
        const handle = await dialog.locator('iframe').nth(at(label)).elementHandle();
        return (await handle.contentFrame()).evaluate(fn);
      };
      expect('the frames are there', titles.length === 8, titles);
      const loading = await inFrame('Default', () => document.readyState);
      expect('the page in a frame is still loading, its image held', loading !== 'complete' && held >= 1, { state: loading, held });

      const night = await inFrame('html[data-theme="night"]', () => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.getElementById('tm-attr')).backgroundColor,
      }));
      expect('the theme is on the page although `load` has not come', night.theme === 'night' && night.bg === 'rgb(10, 10, 40)', night);
      const ink = await inFrame('.theme-ink', () => getComputedStyle(document.getElementById('tm-class')).backgroundColor);
      expect('and so is a class theme', ink === 'rgb(5, 5, 5)', ink);
      const statuses = await dialog.locator('[title]').evaluateAll((els) =>
        Object.fromEntries(els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')).map((t) => [t.slice(0, t.lastIndexOf(': ')), t.slice(t.lastIndexOf(': ') + 2)])),
      );
      out.data.statuses = statuses;
      expect('a frame that differs says so, and is not left at Loading', statuses['html[data-theme="night"]'] === 'Differs from the default' && statuses['.theme-ink'] === 'Differs from the default', statuses);
      expect('a frame that does not differ says so', statuses['.theme-paper'] === 'No visible change from the default', statuses['.theme-paper']);

      // Escape from inside a frame closes the view, whose `load` has not fired either
      const handle = await dialog.locator('iframe').nth(at('.dark')).elementHandle();
      const inside = await handle.contentFrame();
      await inside.locator('#tm-attr').click();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('Escape closes the view from a frame whose page is still loading', (await dialog.count()) === 0);
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();

      await page.unroute('**/iframe.html*');
      await page.unroute('**/tm-hang.png');
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
