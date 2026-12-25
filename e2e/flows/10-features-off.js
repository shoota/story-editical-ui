// Needs `features: { tokens: false, classes: false, bogus: true }` in the addon options of examples/react-vite/.storybook/main.ts
// (and a dev server restart). Checks that a feature that is switched off does no work: no picker,
// and the preview never sends a catalog, even while another addon's tab is the one that is open.
// Does not write story files.
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });

  await page.setViewportSize({ width: 1440, height: 1000 });

  // (1) Another addon's tab is open: listen for catalogs, then change the page's stylesheets
  await page.goto(
    'http://127.0.0.1:6006/?path=/story/example-profilecard--default&addonPanel=storybook/controls/panel',
    { timeout: 60000 },
  );
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(3000); // The server's answer (5 s at most) has been waited for below
  await page.evaluate(() => {
    window.__catalogs = 0;
    window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/tokens', () => window.__catalogs++);
    window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/classes', () => window.__catalogs++);
  });
  await page.evaluate(() => {
    const win = document.querySelector('#storybook-preview-iframe').contentWindow;
    const style = win.document.createElement('style');
    style.textContent = ':root { --late-token: 1px; }';
    win.document.head.append(style);
  });
  await page.waitForTimeout(6000);
  out.catalogsWhileOtherTabOpen = await page.evaluate(() => window.__catalogs);

  // (2) The Story Editor tab: no picker next to any field
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  await tool.click();
  await page.waitForTimeout(400);
  const b = await frame.locator('.card').boundingBox();
  await page.mouse.click(b.x + 4, b.y + 4);
  await page.waitForTimeout(800);
  out.fieldsShown = await panel.getByRole('textbox', { name: 'background-color', exact: true }).count();
  out.pickerButtons = await panel.getByRole('button', { name: /choose a token/ }).count();
  out.classEditor = {
    list: await panel.getByRole('list', { name: 'Element classes' }).count(),
    addButton: await panel.getByRole('button', { name: 'Add a class' }).count(),
  };
  await frame.locator('style').first().evaluate((s) => {
    const style = s.ownerDocument.createElement('style');
    style.textContent = ':root { --later-token: 2px; }';
    s.ownerDocument.head.append(style);
  });
  await page.waitForTimeout(1500);
  out.catalogsAfterEditing = await page.evaluate(() => window.__catalogs);
  out.consoleErrors = errors;
  return out;
}
