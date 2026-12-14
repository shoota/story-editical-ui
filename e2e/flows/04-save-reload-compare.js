// Rewrites story files. After running, restore them with `git checkout -- examples/react-vite/src`
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const base = 'http://127.0.0.1:6006/?path=/story/';
  const heading = () => panel.getByRole('heading', { name: /Edits/ }).textContent();
  const inlineEdit = async (sel, value) => {
    const b = await frame.locator(sel).boundingBox();
    await page.mouse.dblclick(b.x + 5, b.y + 5);
    await page.waitForTimeout(300);
    await frame.getByRole('textbox', { name: 'Edit text in place' }).fill(value);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(600);
  };
  const open = async (id, clear) => {
    await page.goto(base + id, { timeout: 60000 });
    if (clear) {
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
    }
    await frame.locator('.card').waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    const tab = page.getByRole('tab', { name: 'Story Editor' });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    await page.waitForTimeout(300);
  };

  await page.setViewportSize({ width: 1440, height: 1000 });
  await open('example-profilecard--default', true);
  await tool.click();
  await page.waitForTimeout(400);

  // Create unsaved edits (actions on the canvas) and move them to the copy
  await inlineEdit('.card-role', 'Edited role');
  const h = await frame.locator('[data-se-handle="e"]').boundingBox().catch(() => null);
  const name = await frame.locator('.card-name').boundingBox();
  await page.mouse.click(name.x + 5, name.y + 5);
  await page.waitForTimeout(400);
  const he = await frame.locator('[data-se-handle="e"]').boundingBox();
  await page.mouse.move(he.x + 4, he.y + 4);
  await page.mouse.down();
  await page.mouse.move(he.x + 44, he.y + 4, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  out.unsavedHeading = await heading();

  await panel.getByRole('button', { name: 'Duplicate and add' }).click();
  await page.waitForFunction(() => location.search.includes('default-copy'), null, { timeout: 30000 });
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.copyUrl = page.url().split('path=')[1];
  out.copyShows = {
    role: await frame.locator('.card-role').evaluate((e) => e.textContent),
    nameWidth: await frame.locator('.card-name').evaluate((e) => Math.round(e.getBoundingClientRect().width)),
  };
  out.copyHeading = await heading();

  // Edit the copy further and save it
  await page.getByRole('tab', { name: 'Story Editor' }).click().catch(() => {});
  await tool.click();
  await page.waitForTimeout(400);
  await inlineEdit('.card-name', 'Saved name');
  out.beforeSave = await heading();
  await panel.getByRole('button', { name: 'Save to this story' }).click();
  await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  out.afterSave = await heading();

  // After a reload (no draft), the saved content remains. The history is reset
  await open('example-profilecard--default-copy', true);
  out.reloaded = {
    name: await frame.locator('.card-name').evaluate((e) => e.textContent),
    role: await frame.locator('.card-role').evaluate((e) => e.textContent),
    heading: await heading(),
    undoDisabled: await panel.getByRole('button', { name: 'Undo', exact: true }).isDisabled(),
  };

  // The original story is unchanged
  await open('example-profilecard--default', false);
  out.original = {
    name: await frame.locator('.card-name').evaluate((e) => e.textContent),
    role: await frame.locator('.card-role').evaluate((e) => e.textContent),
  };

  // Side-by-side comparison
  await page.getByRole('button', { name: 'Compare stories side by side' }).click();
  const dialog = page.getByRole('dialog', { name: 'Story comparison' });
  await dialog.getByLabel('Right story').selectOption('example-profilecard--default-copy');
  await page.waitForTimeout(2500);
  const left = page.frameLocator('iframe[title^="left"]');
  const right = page.frameLocator('iframe[title^="right"]');
  out.compare = {
    left: await left.locator('.card-name').evaluate((e) => e.textContent),
    right: await right.locator('.card-name').evaluate((e) => e.textContent),
    rightRole: await right.locator('.card-role').evaluate((e) => e.textContent),
    editingUiInPane: await right.locator('html').evaluate((h) => h.hasAttribute('data-se-editing')),
  };
  out.consoleErrors = errors;
  return out;
}
