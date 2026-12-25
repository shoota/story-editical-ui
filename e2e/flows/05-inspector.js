async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const header = frame.locator('.card-header');
  const cs = (prop) => header.evaluate((e, p) => getComputedStyle(e)[p], prop);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  await tool.click();
  await page.waitForTimeout(400);
  await panel.getByRole('tree', { name: 'Layers' }).getByRole('treeitem', { name: /header\.card-header/ }).click();
  await page.waitForTimeout(500);

  // Layout: change flex-direction (an input with suggested values)
  out.before = { dir: await cs('flexDirection'), gap: await cs('columnGap') };
  const dir = panel.getByLabel('flex-direction', { exact: true });
  await dir.fill('column');
  await page.waitForTimeout(500);
  out.afterDirection = await cs('flexDirection');
  out.invalidDirection = await (async () => {
    await dir.fill('colum');
    await page.waitForTimeout(300);
    return { invalid: await dir.getAttribute('aria-invalid'), applied: await cs('flexDirection') };
  })();
  await dir.fill('column');

  // Up/Down arrows change the value (an empty input starts from the current value; Shift is 10x)
  const gap = panel.getByLabel('column-gap', { exact: true });
  await gap.focus();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  out.gapUp = { value: await gap.inputValue(), applied: await cs('columnGap') };
  await page.keyboard.press('Shift+ArrowUp');
  await page.waitForTimeout(300);
  out.gapShiftUp = { value: await gap.inputValue(), applied: await cs('columnGap') };
  const pad = panel.getByLabel('padding-top', { exact: true });
  await pad.focus();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  out.padUp = await cs('paddingTop');

  // Effects: opacity changes in steps of 0.1
  const op = panel.getByLabel('opacity', { exact: true });
  await op.focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  out.opacityDown = { value: await op.inputValue(), applied: await cs('opacity') };

  // Shadow (a value containing a function), and rejection of a value containing url()
  const shadow = panel.getByLabel('box-shadow', { exact: true });
  await shadow.fill('0 2px 8px rgba(0, 0, 0, 0.3)');
  await page.waitForTimeout(400);
  out.shadow = await cs('boxShadow');
  await shadow.fill('0 0 0 url(x)');
  out.badShadow = await shadow.getAttribute('aria-invalid');
  await shadow.blur();

  // The changes are grouped into one override for the element, and Undo reverts input by input
  const draft = JSON.parse(await page.evaluate(() => sessionStorage.getItem('story-editor:drafts')));
  const list = Object.values(draft)[0]?.overrides;
  out.overrides = list.length;
  out.style = list[0].style;
  out.consoleErrors = errors;
  return out;
}
