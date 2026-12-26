// Color-vision simulation (M8, `cvdSimulation`), part 4: a composed Storybook. A story that
// belongs to a Storybook composed in with `refs` is shown in an iframe of its own
// (`#storybook-ref-<id>`) and the preview iframe that the filter is on is hidden. The control
// must not stay on the toolbar saying "Protanopia" for a canvas that is not filtered: it goes
// (and with it the filter and the mode) while a composed story is shown, and is back at normal
// vision when a story of this Storybook is shown again.
// Setup, by hand: `storybook build -o <dir>` of the Radix example, served by a static server that
// answers with `Access-Control-Allow-Origin: *` on port 6030, and, for the run, `refs: { composed:
// { title: 'Composed', url: 'http://127.0.0.1:6030' } }` added to examples/radix-themes/.storybook/
// main.ts (restore it and restart afterwards). Needs e2e/fixtures/CvdTemp.stories.tsx in
// examples/radix-themes/src/screens/. Port 6007 (the Radix example, which has `cvdSimulation` on).
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const frame = page.frameLocator('#storybook-preview-iframe');
      const select = () => page.getByRole('combobox', { name: 'Color vision simulation' });
      const held = () => page.evaluate(() => {
        const visible = [...document.querySelectorAll('iframe')].filter((f) => getComputedStyle(f).display !== 'none');
        return {
          svgs: document.querySelectorAll('svg[data-story-editor="cvd-filter"]').length,
          rules: document.querySelectorAll('style[data-story-editor="cvd-rule"]').length,
          visible: visible.map((f) => [f.id, getComputedStyle(f).filter]),
        };
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-cvdtemp--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#cv-red').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tree = page.locator('#storybook-explorer-tree');
      expect('the composed Storybook is in the sidebar', (await tree.getByText('Composed', { exact: true }).count()) === 1);

      await select().selectOption('protanopia');
      await page.waitForTimeout(500);
      let h = await held();
      expect('on a story of this Storybook the visible frame is filtered', h.svgs === 1 && h.visible.length === 1 && h.visible[0][0] === 'storybook-preview-iframe' && h.visible[0][1].includes('story-editor-cvd-protanopia'), h);

      // The composed Storybook has the same ids; its entries are the last of each
      await tree.locator('[data-item-id="screens-welcome"]').last().click();
      await tree.locator('[data-item-id="screens-welcome--default"]').last().click();
      await page.locator('#storybook-ref-composed').waitFor({ state: 'visible', timeout: 30000 });
      await page.waitForTimeout(1500);
      h = await held();
      out.data.visible = h.visible;
      expect('a composed story is the visible frame', h.visible.length === 1 && h.visible[0][0] === 'storybook-ref-composed', h);
      expect('and it is not filtered', h.visible.length === 1 && h.visible[0][1] === 'none', h);
      expect('the control is not on the toolbar for it', (await select().count()) === 0, await select().count());
      expect('and no filter or rule is left in the manager', h.svgs === 0 && h.rules === 0, h);

      // Back on a story of this Storybook: the control is back, at normal vision, and works
      await tree.locator('[data-item-id="screens-cvdtemp--default"]').first().click();
      await frame.locator('#cv-red').waitFor({ timeout: 60000 });
      await page.waitForTimeout(1500);
      h = await held();
      expect('back on a local story the control is there at normal vision', (await select().count()) === 1 && (await select().inputValue()) === '', await select().count());
      expect('and nothing is filtered', h.svgs === 0 && h.rules === 0 && h.visible.length === 1 && h.visible[0][1] === 'none', h);
      await select().selectOption('tritanopia');
      await page.waitForTimeout(400);
      h = await held();
      expect('and it filters again', h.svgs === 1 && h.visible[0][1].includes('story-editor-cvd-tritanopia'), h);
      await select().selectOption({ value: '' });
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
