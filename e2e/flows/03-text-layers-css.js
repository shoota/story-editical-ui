async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const drafts = async () => JSON.parse((await page.evaluate(() => sessionStorage.getItem('story-editor:drafts'))) || '{}');
  const name = frame.locator('.card-name');
  const text = () => name.evaluate((e) => e.textContent);
  const display = () => name.evaluate((e) => getComputedStyle(e).display);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  out.panelPosition = await page.evaluate(() => {
    const p = [...document.querySelectorAll('[role=tabpanel]')].find((e) => e.getAttribute('aria-labelledby')?.includes('story-editor') || e.id?.includes('story-editor')) || document.querySelector('[role=tabpanel]');
    const r = p?.getBoundingClientRect();
    return r ? { x: Math.round(r.x), w: Math.round(r.width) } : null;
  });
  await tool.click();
  await page.waitForTimeout(500);

  // (1) Layers: the list shows up, clicking a row selects it, and hovering shows a box on the canvas
  const tree = panel.getByRole('tree', { name: 'Layers' });
  out.layerRows = await tree.getByRole('treeitem').count();
  const row = tree.getByRole('treeitem', { name: /h2\.card-name/ });
  await row.hover();
  await page.waitForTimeout(300);
  out.hoverFromTree = await frame.locator('[data-se-ui] > div').evaluateAll((els) => els.filter((e) => e.style.display !== 'none').map((e) => e.textContent).filter(Boolean));
  await row.click();
  await page.waitForTimeout(500);
  out.selectedFromTree = await row.getAttribute('aria-selected');
  out.propertiesTitle = await panel.locator('strong').first().textContent();

  // (2) Edit text in place: double-click, type, press Enter
  const url0 = page.url();
  const nb = await name.boundingBox();
  await page.mouse.dblclick(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(400);
  const inline = frame.getByRole('textbox', { name: 'Edit text in place' });
  out.inlineValue = await inline.inputValue();
  out.coverTextTransparent = await name.evaluate((e) => getComputedStyle(e).color);
  await inline.fill('');
  await page.keyboard.type('sfda/ new member');   // Contains Storybook shortcut letters
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  out.afterEnter = { text: await text(), color: await name.evaluate((e) => getComputedStyle(e).color), urlSame: page.url() === url0 };
  // A text that is an arg's value (here `name`) is edited through the arg (M5), not as an override
  const d0 = Object.values(await drafts())[0];
  const d1 = d0?.overrides;
  out.draftText = d1?.[0] ? { text: d1[0].text, textFrom: d1[0].textFrom } : { args: d0?.args };
  out.inputsGone = await frame.getByRole('textbox', { name: 'Edit text in place' }).count();

  // (3) Esc cancels; nothing changes
  await page.mouse.dblclick(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(300);
  await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Discarded text');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  out.afterEsc = { text: await text(), editing: await frame.locator('html').evaluate((h) => h.hasAttribute('data-se-editing')) };

  // (4) Clicking another element commits the edit (same as blur)
  await page.mouse.dblclick(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(300);
  await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Committed text');
  const role = await frame.locator('.card-role').boundingBox();
  await page.mouse.click(role.x + 4, role.y + 4);
  await page.waitForTimeout(700);
  out.afterClickAway = { text: await text(), selected: await panel.locator('strong').first().textContent() };

  // (5) Undo restores the original text (one commit is one step)
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  out.undoOnce = await text();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  out.undoTwice = await text();

  // (6) Delete an element; the layers show it as hidden; select it from the tree and undo the delete
  await row.click();
  await page.waitForTimeout(400);
  await panel.getByRole('button', { name: 'Delete element' }).click();
  await page.waitForTimeout(500);
  out.hiddenDisplay = await display();
  out.rowText = await tree.getByRole('treeitem', { name: /h2\.card-name/ }).textContent();
  await tree.getByRole('treeitem', { name: /h2\.card-name/ }).click();
  await page.waitForTimeout(400);
  await panel.getByRole('button', { name: 'Undo delete' }).click();
  await page.waitForTimeout(500);
  out.restoredDisplay = await display();

  // (7) Free-form CSS
  await panel.getByRole('textbox', { name: 'CSS property name to add' }).fill('z-index');
  await panel.getByRole('textbox', { name: 'CSS value to add' }).fill('url(https://example.com/x.png)');
  out.unsafeAddDisabled = await panel.getByRole('button', { name: 'Add CSS' }).isDisabled();
  await panel.getByRole('textbox', { name: 'CSS value to add' }).fill('5');
  out.safeAddDisabled = await panel.getByRole('button', { name: 'Add CSS' }).isDisabled();
  await panel.getByRole('button', { name: 'Add CSS' }).click();
  await page.waitForTimeout(500);
  out.customApplied = await name.evaluate((e) => getComputedStyle(e).zIndex);
  out.customRowValue = await panel.getByRole('textbox', { name: 'z-index', exact: true }).last().inputValue();
  out.customDraft = (Object.values(await drafts())[0]?.overrides ?? []).find((o) => o.style?.zIndex)?.style;
  await panel.getByRole('button', { name: 'Remove z-index' }).click();
  await page.waitForTimeout(400);
  out.customRemoved = await name.evaluate((e) => getComputedStyle(e).zIndex);
  await panel.getByRole('textbox', { name: 'CSS property name to add' }).fill('--brand');
  await panel.getByRole('textbox', { name: 'CSS value to add' }).fill('red');
  out.customPropertyAddDisabled = await panel.getByRole('button', { name: 'Add CSS' }).isDisabled();

  // (8) Only flex / grid containers show inputs such as direction
  const flexFields = () => panel.getByLabel('flex-direction', { exact: true }).count();
  out.flexFieldsOnHeading = await flexFields();
  await tree.getByRole('treeitem', { name: /header\.card-header/ }).click();
  await page.waitForTimeout(500);
  out.flexFieldsOnHeader = await flexFields();

  out.consoleErrors = errors;
  return out;
}
