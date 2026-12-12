// Story ファイルを書き換える。実行後は `git checkout -- examples/react-vite/src` で戻す
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: '編集モード（ツールバー）' });
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const editing = () => frame.locator('html').evaluate((h) => h.hasAttribute('data-se-editing'));
  const heading = () => panel.getByRole('heading', { name: /編集内容/ }).textContent();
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

  // 複製してコピーに移る（Story が変わるので編集モードは切れる）
  await panel.getByRole('button', { name: '複製して追加' }).click();
  await page.waitForFunction(() => location.search.includes('default-copy'), null, { timeout: 30000 });
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.modeAfterDuplicate = await editing();

  // (A) 保存してもリロードせずに編集を続ける
  await tool.click();
  await page.waitForTimeout(400);
  const nb = await frame.locator('.card-name').boundingBox();
  await page.mouse.dblclick(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(300);
  await frame.getByRole('textbox', { name: '文言をその場で編集' }).fill('保存する名前');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await panel.getByRole('button', { name: 'この Story に保存' }).click();
  await panel.getByText('Story ファイルに保存しました').waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000); // HMR で Story が描画し直される
  out.afterSave = { heading: await heading(), editing: await editing(), name: await nameInfo() };

  // 保存後も、編集モードのままリサイズできる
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

  // Cmd+Z を 2 回: 1 回目でリサイズが戻り、2 回目は保存済みの文言の変更が（未保存の編集として）戻る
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

  // (B) 「未保存分を破棄」も元に戻せる
  await panel.getByRole('button', { name: '未保存分を破棄' }).click();
  await page.waitForTimeout(500);
  out.afterDiscard = { heading: await heading(), name: await nameInfo() };
  await tool.focus();
  await undo();
  out.undoDiscard = { heading: await heading(), name: await nameInfo() };

  // (C) 左右比較を開いて閉じても、レイヤーは今の Story のまま
  out.treeBefore = await panel.getByRole('tree', { name: 'レイヤー' }).getByRole('treeitem').count();
  await page.getByRole('button', { name: '左右比較' }).click();
  const dialog = page.getByRole('dialog', { name: 'Story の左右比較' });
  await dialog.getByLabel('右の Story').selectOption('example-button--primary');
  await page.waitForTimeout(2500);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.waitForTimeout(1000);
  out.treeAfterCompare = {
    rows: await panel.getByRole('tree', { name: 'レイヤー' }).getByRole('treeitem').count(),
    loading: await panel.getByText('読み込み中…').count(),
    editing: await editing(),
  };

  // (D) preview だけがリロードされたら、manager の表示も初期状態に戻る
  out.pressedBeforeReload = await tool.getAttribute('aria-pressed');
  await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentWindow.location.reload());
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  out.afterIframeReload = { editing: await editing(), pressed: await tool.getAttribute('aria-pressed') };
  await tool.click();
  await page.waitForTimeout(600);
  out.click1 = { editing: await editing(), pressed: await tool.getAttribute('aria-pressed') };

  // (E) 編集モードを切ると、選択中の要素のつまみは出ない。ポインターがパネルへ出たらホバー枠も消える
  const handle = frame.locator('[data-se-handle="se"]');
  const nb3 = await frame.locator('.card-name').boundingBox();
  await page.mouse.click(nb3.x + 5, nb3.y + 5);
  await page.waitForTimeout(500);
  out.handleWhenOn = await handle.evaluate((h) => h.offsetWidth);
  await page.mouse.move(nb3.x + 5, nb3.y + 60);
  await page.waitForTimeout(300);
  const hoverShown = () => frame.locator('[data-se-ui] > div').evaluateAll((els) => els.filter((e) => e.style.display !== 'none' && e.style.border.includes('dashed')).length);
  out.hoverBoxOn = await hoverShown();
  await page.mouse.move(1200, 500); // パネルの上
  await page.waitForTimeout(300);
  out.hoverBoxAfterLeave = await hoverShown();
  await tool.click();
  await page.waitForTimeout(500);
  out.handleWhenOff = await handle.evaluate((h) => h.offsetWidth);
  out.consoleErrors = errors;
  return out;
}
