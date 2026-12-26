// Content stress (M8, `contentStress`), part 4: a story that renders only into a portal, so
// `#storybook-root` stays empty. Runs on the FIRST example (port 6006), which has no wrapper around
// its stories, with the feature switched on for the run:
//   features: { contentStress: true } in the addon options of examples/react-vite/.storybook/main.ts
//   cp e2e/fixtures/ContentPortalTemp.stories.tsx examples/react-vite/src/screens/   (then restart
//   the dev server, since the manager changed, and wait for it)
//   ... run this flow ...
//   rm examples/react-vite/src/screens/ContentPortalTemp.stories.tsx
//   git checkout -- examples/react-vite/.storybook/main.ts   (then restart the dev server)
// A page with nothing in its root is treated as rendered after a few seconds: until then each
// frame says it is loading, and not that it has no text; then the text of the portal, which is not
// in the root, is replaced, and a style in the same portal is not. Writes no file.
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
      const story = 'screens-contentportaltemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6006/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#cp-text').waitFor({ timeout: 60000 });
      const rootChildren = await frame.locator('#storybook-root').evaluate((el) => el.childElementCount);
      expect('the story renders only into a portal: its root is empty', rootChildren === 0, rootChildren);
      await page.waitForTimeout(1500);

      const dialog = page.getByRole('dialog', { name: 'Content' });
      const labelsOf = () =>
        dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      await page.getByRole('button', { name: 'Show the story with stressed text' }).click();
      await dialog.waitFor({ timeout: 10000 });
      // Before the grace period the frames say they are loading
      await page.waitForTimeout(1200);
      const early = await labelsOf();
      out.data.early = early;
      expect(
        'before the page is thought rendered every stressed frame says it is loading, not that it has no text',
        early.length === 6 && early.slice(1).every((t) => t.endsWith(': Loading…')),
        early,
      );
      await page.waitForTimeout(7500);
      const labels = await labelsOf();
      out.data.labels = labels;
      expect('then each frame has replaced the one text with letters', labels.slice(1, 6).every((t, i) => t === `${['Long', 'Empty', 'Pseudo-localized', 'CJK', 'Right-to-left'][i]}: 1 text replaced` || (i === 1 && t === 'Empty: 2 texts replaced')), labels);
      const read = [];
      for (let i = 0; i < 6; i++) {
        read.push(await (await (await dialog.locator('iframe').nth(i).elementHandle()).contentFrame()).evaluate(() => ({
          text: document.getElementById('cp-text').textContent,
          count: document.getElementById('cp-count').textContent,
          style: [...document.querySelectorAll('style')].map((el) => el.textContent).filter((t) => t.includes('#cp-portal')).join(''),
          rootChildren: document.getElementById('storybook-root').childElementCount,
        })));
      }
      expect('Default: as it is', read[0].text === 'A dialog in a portal' && read[0].count === '3', read[0]);
      expect('Long: the text made long, the count as it was', read[1].text.startsWith('A dialog in a portal and then a good deal') && read[1].count === '3', read[1]);
      expect('Empty: both gone', read[2].text === '' && read[2].count === '', read[2]);
      expect('Pseudo-localized', read[3].text === '[\u00c5 \u00f0\u00ee\u00e5\u013c\u00f6\u011d \u00ee\u00f1 \u00e5 \u00fe\u00f6\u0155\u0163\u00e5\u013c ~~~~~~~~]' && read[3].count === '3', read[3]);
      expect('CJK and right-to-left are one character for each letter', [...read[4].text].length === 20 && [...read[5].text].length === 20 && read[4].count === '3' && read[5].count === '3', [read[4].text, read[5].text]);
      expect('the style of the portal is not text to replace, in any frame', read.every((r) => r.style === '#cp-portal { padding: 12px; }'), read.map((r) => r.style));
      expect('the root is still empty in every frame', read.every((r) => r.rootChildren === 0), read.map((r) => r.rootChildren));
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
