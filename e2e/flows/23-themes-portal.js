// Themes (M8, `themeMatrix`), part 6: a story that renders only into a portal, so `#storybook-root`
// stays empty. Runs on the FIRST example (port 6006), which has no wrapper around its stories, with
// the feature switched on for the run:
//   features: { themeMatrix: true } in the addon options of examples/react-vite/.storybook/main.ts
//   cp e2e/fixtures/ThemePortalTemp.stories.tsx examples/react-vite/src/screens/   (then wait ~10 s)
//   ... run this flow ...
//   rm examples/react-vite/src/screens/ThemePortalTemp.stories.tsx
//   git checkout -- examples/react-vite/.storybook/main.ts   (then restart the dev server)
// A page with nothing in its root is treated as rendered after a few seconds: the theme is put on
// the page, the frame is labelled by what it shows (not left at "Loading…"), and the portal's own
// content, which is not in the root, is what is compared. Writes no file.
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
      const story = 'screens-themeportaltemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6006/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tm-portal').waitFor({ timeout: 60000 });
      const rootChildren = await frame.locator('#storybook-root').evaluate((el) => el.childElementCount);
      expect('the story renders only into a portal: its root is empty', rootChildren === 0, rootChildren);
      await page.waitForTimeout(1500);

      const dialog = page.getByRole('dialog', { name: 'Themes' });
      await page.getByRole('button', { name: 'Show the story in every theme' }).click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForFunction(() => !document.body.innerText.includes('Reading the themes'), null, { timeout: 15000 });
      // Before the grace period the frames say they are loading
      await page.waitForTimeout(1500);
      const early = await dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      out.data.early = early;
      expect(
        'before the page is thought rendered the theme\'s frame says it is loading, not that nothing changed',
        early.some((t) => t.startsWith('[data-theme="dark"]: Loading')) && !early.some((t) => /No visible change|Differs/.test(t)),
        early,
      );
      await page.waitForTimeout(7500);
      const titles = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      expect('a frame for the page\'s own look and for the theme', titles.length === 2, titles);
      const statuses = await dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      out.data.statuses = statuses;
      expect('the theme\'s frame says it differs from the default', statuses.some((t) => t.startsWith('[data-theme="dark"]: Differs from the default')), statuses);
      const handle = await dialog.locator('iframe').nth(1).elementHandle();
      const themed = await (await handle.contentFrame()).evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.getElementById('tm-portal')).backgroundColor,
        rootChildren: document.getElementById('storybook-root').childElementCount,
      }));
      expect('the theme is on the page, and colors the portal', themed.theme === 'dark' && themed.bg === 'rgb(27, 31, 39)' && themed.rootChildren === 0, themed);
      const plain = await (await (await dialog.locator('iframe').first().elementHandle()).contentFrame()).evaluate(() => getComputedStyle(document.getElementById('tm-portal')).backgroundColor);
      expect('the page\'s own frame is not', plain !== 'rgb(27, 31, 39)', plain);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
