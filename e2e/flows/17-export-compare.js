// Export (M6a), part 2: the code of part 1 renders what the design page renders. Run it after
// `17-export.js` and after the exported code is in the example, next to the story that rendered it:
//   examples/react-vite/src/screens/ExportTemp.tsx          the `code` of part 1, as it is
//   examples/react-vite/src/screens/ExportTemp.stories.tsx  `render: () => <Welcome />` (title Temp/ExportTemp)
// and `npm run typecheck` passes with them. Remove both files afterwards. Builds the same page as
// part 1 (a row, and edits that cannot be exported), exports it again, and checks that
//   - the code is the file's (so what compiled is what the panel gives),
//   - the story that renders the code has the page's markup (the exported code puts the row's
//     layout in a `style` attribute where the page has a stylesheet rule, so `style` is set aside)
//     and the row looks the same (computed layout).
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
      const STORY = 'screens-welcome--default';
      const EXPORTED = 'temp-exporttemp--default';
      const base = 'http://127.0.0.1:6006';
      const open = async (id, ready) => {
        await page.goto(`${base}/?path=/story/${id}`, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
      };
      // The markup of the canvas as a page shows it: no marks of the editor, no `style` attributes
      const markup = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const copy = root.cloneNode(true);
          for (const element of copy.querySelectorAll('*')) {
            element.removeAttribute('style');
            for (const name of element.getAttributeNames()) {
              if (name.startsWith('data-se-')) element.removeAttribute(name);
            }
          }
          return copy.innerHTML;
        });
      // What the row (the last element of the page, an empty div) looks like
      const rowLook = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const row = root.lastElementChild;
          const style = row ? getComputedStyle(row) : undefined;
          return (
            style && {
              empty: row.childElementCount === 0 && row.textContent === '',
              display: style.display,
              direction: style.flexDirection,
              rowGap: style.rowGap,
              columnGap: style.columnGap,
            }
          );
        });

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}/?path=/story/${STORY}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await open(STORY, '#storybook-root h2');
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(500);
      await panel.getByRole('button', { name: '+ Row' }).click();
      await page.waitForTimeout(800);
      await page.evaluate((id) => {
        const drafts = JSON.parse(sessionStorage.getItem('story-editor:drafts'));
        drafts[id].overrides.push({
          selector: '[data-se-node="n4"]',
          tag: 'article',
          label: 'ProfileCard',
          style: { opacity: '0.9' },
        });
        sessionStorage.setItem('story-editor:drafts', JSON.stringify(drafts));
      }, STORY);
      await open(STORY, '#storybook-root h2');
      await page.waitForTimeout(500);

      const pageMarkup = await markup();
      const pageRow = await rowLook();
      expect('the page has a row', pageRow?.display === 'flex' && pageRow.empty, pageRow);

      await panel.getByRole('button', { name: 'Copy as component' }).click();
      await panel.getByLabel('Exported text').waitFor({ timeout: 15000 });
      const code = await panel.getByLabel('Exported text').inputValue();

      // The code in the file is the code of the panel (Vite serves a file's text with `?raw`)
      const file = await page.request.get(`${base}/src/screens/ExportTemp.tsx?raw`);
      const fileText = file.ok()
        ? await file.text().then((text) => {
            const match = /^export default (".*");?\s*$/m.exec(text);
            return match ? JSON.parse(match[1]) : undefined;
          })
        : undefined;
      expect('the file holds the exported code', fileText === code, {
        file: fileText?.slice(0, 120),
        code: code.slice(0, 120),
      });

      // The page before and after: the exported component renders the same markup and looks the same
      await page.evaluate(() => sessionStorage.clear());
      await open(EXPORTED, '#storybook-root h2');
      const exportedMarkup = await markup();
      const exportedRow = await rowLook();
      expect('the exported component has the markup of the page', exportedMarkup === pageMarkup, [
        exportedMarkup.slice(0, 300),
        pageMarkup.slice(0, 300),
      ]);
      expect(
        'and the row looks the same',
        JSON.stringify(exportedRow) === JSON.stringify(pageRow),
        [exportedRow, pageRow],
      );
      expect('and is not edited by the page’s edits', !/opacity/.test(await markup()));
      expect('no console errors', errors.length === 0, errors);
      out.pageMarkup = pageMarkup.length;
      out.row = exportedRow;
    })();
  } catch (error) {
    out.crash = String(error).slice(0, 600);
  }
  return out;
}
