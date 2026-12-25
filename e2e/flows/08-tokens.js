// Rewrites story files. After running, restore them with `git checkout -- examples/react-vite/src`
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const base = 'http://127.0.0.1:6006/?path=/story/';
  const css = (sel, prop) =>
    frame.locator(sel).first().evaluate((e, p) => getComputedStyle(e)[p], prop);
  const field = (name) => panel.getByRole('textbox', { name, exact: true });
  const picker = (property) => panel.getByRole('button', { name: `${property}: choose a token` });
  const optionNames = async () =>
    (await page.getByRole('option').locator('.name').allTextContents()).sort();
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
  const selectCard = async () => {
    const b = await frame.locator('.card').boundingBox();
    await page.mouse.click(b.x + 4, b.y + 4);
    await page.waitForTimeout(500);
  };

  await page.setViewportSize({ width: 1440, height: 1000 });
  await open('example-profilecard--default', true);
  await tool.click();
  await page.waitForTimeout(400);
  await selectCard();

  // (1) The picker lists only tokens that fit the field
  await picker('backgroundColor').waitFor({ timeout: 15000 });
  await picker('backgroundColor').click();
  const colors = await optionNames();
  out.colorTokens = {
    count: colors.length,
    hasSemantic: ['--color-primary', '--color-surface', '--color-text'].every((n) => colors.includes(n)),
    hasSpace: colors.some((n) => n.startsWith('--space')),
    hasShadow: colors.includes('--shadow-1'),
  };
  await page.getByRole('textbox', { name: 'Search tokens' }).fill('accent');
  out.searchResult = await optionNames();

  // (2) Choosing a token writes var(--name) and the canvas follows
  await page.getByRole('option', { name: /--color-accent-subtle/ }).click();
  await page.waitForTimeout(500);
  out.pickedValue = await field('background-color').inputValue();
  out.lightBackground = await css('.card', 'backgroundColor');
  out.pickerTitle = await picker('backgroundColor').getAttribute('title');

  // (3) A token fits only its own type: a length token on a color field is flagged
  await field('background-color').fill('var(--space-2)');
  await page.waitForTimeout(400);
  out.mismatchTitle = await picker('backgroundColor').getAttribute('title');
  await field('background-color').fill('var(--color-accent-subtle)');
  await page.waitForTimeout(400);

  // (4) Other field types
  await picker('paddingLeft').click();
  const lengths = await optionNames();
  out.lengthTokens = {
    hasSpace: ['--space-1', '--space-3', '--space-5'].every((n) => lengths.includes(n)),
    hasRadius: lengths.includes('--radius-md'),
    hasPill: lengths.includes('--radius-pill'),
    hasColor: lengths.some((n) => n.startsWith('--color')),
  };
  await page.getByRole('option', { name: /--space-3/ }).click();
  await page.waitForTimeout(500);
  out.paddingLeft = await css('.card', 'paddingLeft');

  await picker('boxShadow').click();
  out.shadowTokens = await optionNames();
  await page.getByRole('option', { name: /--shadow-2/ }).click();
  await page.waitForTimeout(500);
  out.shadowApplied = await css('.card', 'boxShadow');

  await picker('fontFamily').click();
  out.fontTokens = await optionNames();
  await page.keyboard.press('Escape');

  // (5) Tokens follow the theme: the saved value is var(--x), so a dark theme changes what it shows
  await page.getByRole('button', { name: /Color theme/ }).click();
  await page.getByRole('link', { name: 'dark', exact: true }).or(page.getByRole('menuitem', { name: 'dark' })).or(page.getByText('dark', { exact: true })).first().click();
  await page.waitForFunction(
    () => document.querySelector('#storybook-preview-iframe').contentDocument.documentElement.dataset.theme === 'dark',
    null,
    { timeout: 15000 },
  );
  await page.waitForTimeout(1200);
  out.darkBackground = await css('.card', 'backgroundColor');
  await picker('backgroundColor').click();
  await page.getByRole('textbox', { name: 'Search tokens' }).fill('surface');
  out.surfaceInDark = await page.getByRole('option').locator('.value').allTextContents();
  await page.keyboard.press('Escape');

  // (6) Save, reload, still applied
  await panel.getByRole('button', { name: 'Save to this story' }).click();
  await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.afterReload = {
    background: await css('.card', 'backgroundColor'),
    paddingLeft: await css('.card', 'paddingLeft'),
  };

  out.consoleErrors = errors;
  return out;
}
