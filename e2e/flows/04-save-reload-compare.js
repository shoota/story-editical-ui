// Story ファイルを書き換える。実行後は `git checkout -- examples/react-vite/src` で戻す
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: '編集モード（ツールバー）' });
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const base = 'http://127.0.0.1:6006/?path=/story/';
  const heading = () => panel.getByRole('heading', { name: /編集内容/ }).textContent();
  const inlineEdit = async (sel, value) => {
    const b = await frame.locator(sel).boundingBox();
    await page.mouse.dblclick(b.x + 5, b.y + 5);
    await page.waitForTimeout(300);
    await frame.getByRole('textbox', { name: '文言をその場で編集' }).fill(value);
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

  // 未保存の編集（canvas 上の操作）を作り、複製先に移す
  await inlineEdit('.card-role', '編集した役職');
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

  await panel.getByRole('button', { name: '複製して追加' }).click();
  await page.waitForFunction(() => location.search.includes('default-copy'), null, { timeout: 30000 });
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.copyUrl = page.url().split('path=')[1];
  out.copyShows = {
    role: await frame.locator('.card-role').evaluate((e) => e.textContent),
    nameWidth: await frame.locator('.card-name').evaluate((e) => Math.round(e.getBoundingClientRect().width)),
  };
  out.copyHeading = await heading();

  // コピーでさらに編集して保存
  await page.getByRole('tab', { name: 'Story Editor' }).click().catch(() => {});
  await tool.click();
  await page.waitForTimeout(400);
  await inlineEdit('.card-name', '保存した名前');
  out.beforeSave = await heading();
  await panel.getByRole('button', { name: 'この Story に保存' }).click();
  await panel.getByText('Story ファイルに保存しました').waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  out.afterSave = await heading();

  // リロード（下書きなし）しても、保存した内容が残る。履歴はリセットされる
  await open('example-profilecard--default-copy', true);
  out.reloaded = {
    name: await frame.locator('.card-name').evaluate((e) => e.textContent),
    role: await frame.locator('.card-role').evaluate((e) => e.textContent),
    heading: await heading(),
    undoDisabled: await panel.getByRole('button', { name: '元に戻す', exact: true }).isDisabled(),
  };

  // 元の Story は変わらない
  await open('example-profilecard--default', false);
  out.original = {
    name: await frame.locator('.card-name').evaluate((e) => e.textContent),
    role: await frame.locator('.card-role').evaluate((e) => e.textContent),
  };

  // 左右比較
  await page.getByRole('button', { name: '左右比較' }).click();
  const dialog = page.getByRole('dialog', { name: 'Story の左右比較' });
  await dialog.getByLabel('右の Story').selectOption('example-profilecard--default-copy');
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
