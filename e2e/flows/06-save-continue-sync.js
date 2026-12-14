// Rewrites story files. After running, restore them with `git checkout -- examples/react-vite/src`
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const editing = () => frame.locator('html').evaluate((h) => h.hasAttribute('data-se-editing'));
  const heading = () => panel.getByRole('heading', { name: /Edits/ }).textContent();
  const nameInfo = () =>
    frame.locator('.card-name').evaluate((e) => ({ text: e.textContent, w: Math.round(e.getBoundingClientRect().width) }));
  const undo = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(500); };

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.getByRole('tab', { name: 'Story Editor' }).click();

  // Duplicate and move to the copy (the story changes, so edit mode turns off)
  await panel.getByRole('button', { name: 'Duplicate and add' }).click();
  await page.waitForFunction(() => location.search.includes('default-copy'), null, { timeout: 30000 });
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.modeAfterDuplicate = await editing();

  // (A) Keep editing after saving, without a reload
  await tool.click();
  await page.waitForTimeout(400);
  const nb = await frame.locator('.card-name').boundingBox();
  await page.mouse.dblclick(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(300);
  await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Name to save');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await panel.getByRole('button', { name: 'Save to this story' }).click();
  await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000); // HMR re-renders the story
  out.afterSave = { heading: await heading(), editing: await editing(), name: await nameInfo() };

  // After saving, resizing still works in edit mode
  const nb2 = await frame.locator('.card-name').boundingBox();
  await page.mouse.click(nb2.x + 5, nb2.y + 5);
  await page.waitForTimeout(500);
  const he = await frame.locator('[data-se-handle="e"]').boundingBox();
  await page.mouse.move(he.x + 4, he.y + 4);
  await page.mouse.down();
  await page.mouse.move(he.x + 34, he.y + 4, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  out.afterResize = { heading: await heading(), name: await nameInfo() };

  // Cmd+Z twice: the first undoes the resize; the second undoes the saved text change (as an unsaved edit)
  await undo();
  out.undo1 = { heading: await heading(), name: await nameInfo() };
  await undo();
  out.undo2 = { heading: await heading(), name: await nameInfo() };
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(500);
  out.redo1 = { heading: await heading(), name: await nameInfo() };
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(500);
  out.redo2 = { heading: await heading(), name: await nameInfo() };

  // (B) "Discard unsaved" can be undone too
  await panel.getByRole('button', { name: 'Discard unsaved' }).click();
  await page.waitForTimeout(500);
  out.afterDiscard = { heading: await heading(), name: await nameInfo() };
  await tool.focus();
  await undo();
  out.undoDiscard = { heading: await heading(), name: await nameInfo() };

  // (C) After opening and closing the comparison, the layers still belong to the current story
  out.treeBefore = await panel.getByRole('tree', { name: 'Layers' }).getByRole('treeitem').count();
  await page.getByRole('button', { name: 'Compare stories side by side' }).click();
  const dialog = page.getByRole('dialog', { name: 'Story comparison' });
  await dialog.getByLabel('Right story').selectOption('example-button--primary');
  await page.waitForTimeout(2500);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(1000);
  out.treeAfterCompare = {
    rows: await panel.getByRole('tree', { name: 'Layers' }).getByRole('treeitem').count(),
    loading: await panel.getByText('Loading…').count(),
    editing: await editing(),
  };

  // (D) If only the preview reloads, the manager's display also returns to its initial state
  out.pressedBeforeReload = await tool.getAttribute('aria-pressed');
  await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentWindow.location.reload());
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  out.afterIframeReload = { editing: await editing(), pressed: await tool.getAttribute('aria-pressed') };
  await tool.click();
  await page.waitForTimeout(600);
  out.click1 = { editing: await editing(), pressed: await tool.getAttribute('aria-pressed') };

  // (E) With edit mode off, the selected element shows no handles. The hover box also disappears when the pointer leaves for the panel
  const handle = frame.locator('[data-se-handle="se"]');
  const nb3 = await frame.locator('.card-name').boundingBox();
  await page.mouse.click(nb3.x + 5, nb3.y + 5);
  await page.waitForTimeout(500);
  out.handleWhenOn = await handle.evaluate((h) => h.offsetWidth);
  await page.mouse.move(nb3.x + 5, nb3.y + 60);
  await page.waitForTimeout(300);
  const hoverShown = () => frame.locator('[data-se-ui] > div').evaluateAll((els) => els.filter((e) => e.style.display !== 'none' && e.style.border.includes('dashed')).length);
  out.hoverBoxOn = await hoverShown();
  await page.mouse.move(1200, 500); // Over the panel
  await page.waitForTimeout(300);
  out.hoverBoxAfterLeave = await hoverShown();
  await tool.click();
  await page.waitForTimeout(500);
  out.handleWhenOff = await handle.evaluate((h) => h.offsetWidth);
  out.consoleErrors = errors;
  return out;
}
