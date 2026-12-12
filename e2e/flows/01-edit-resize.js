async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const base = 'http://127.0.0.1:6006/?path=/story/';
  const drafts = () => page.evaluate(() => sessionStorage.getItem('story-editor:drafts'));
  const size = (sel) =>
    frame.locator(sel).first().evaluate((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
  const editing = () => frame.locator('html').evaluate((h) => h.hasAttribute('data-se-editing'));
  const tool = page.getByRole('button', { name: '編集モード（ツールバー）' });
  const drag = async (handle, dx, dy) => {
    const b = await frame.locator(`[data-se-handle="${handle}"]`).boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(500);
  };

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + 'example-profilecard--default', { timeout: 60000 });
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });

  // (1) 編集モードで story のクリックが止まり、オフに戻すとまた押せる
  await frame.locator('.card button').first().evaluate((b) => {
    window.__clicks = 0;
    b.addEventListener('click', () => window.__clicks++);
  });
  await tool.click();
  await page.waitForTimeout(300);
  out.modeOn = { attr: await editing(), pressed: await tool.getAttribute('aria-pressed') };
  await frame.locator('.card button').first().click({ force: true });
  out.clicksWhileEditing = await frame.locator('html').evaluate(() => window.__clicks);

  // (2) ホバーのラベル（名前と大きさ）
  const name = frame.locator('.card-name');
  const nb = await name.boundingBox();
  await page.mouse.move(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(200);
  out.hoverLabel = await frame.locator('[data-se-ui] > div').evaluateAll((els) =>
    els.map((e) => e.textContent).filter(Boolean),
  );

  // (3) クリックで選択 → パネルに出る
  await page.mouse.click(nb.x + 5, nb.y + 5);
  await page.waitForTimeout(500);
  out.selected = await panel.locator('strong').first().textContent();
  out.handles = await frame.locator('[data-se-handle]').evaluateAll((hs) => hs.map((h) => h.dataset.seHandle));

  // (4) つまみのドラッグでリサイズ（右下）→ 1 回の操作が 1 つの下書き
  out.sizeBefore = await size('.card-name');
  await drag('se', 30, 14);
  out.sizeAfter = await size('.card-name');
  out.draftAfterResize = JSON.parse(await drafts());
  out.liveStyleCleared = await frame.locator('style[data-story-editor-live]').evaluate((s) => s.textContent);
  out.inlineStyleOnElement = await name.evaluate((e) => e.getAttribute('style'));

  // (5) 元に戻す / やり直す（ボタン）— 1 回のドラッグが 1 ステップ
  await panel.getByRole('button', { name: '元に戻す', exact: true }).click();
  await page.waitForTimeout(400);
  out.afterUndo = { size: await size('.card-name'), draft: await drafts() };
  out.undoDisabledNow = await panel.getByRole('button', { name: '元に戻す', exact: true }).isDisabled();
  await panel.getByRole('button', { name: 'やり直す', exact: true }).click();
  await page.waitForTimeout(400);
  out.afterRedo = await size('.card-name');

  // (6) キーボード: フォーカスが manager にあるとき（ツールバーのボタン）
  await tool.focus();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  out.keyUndoManager = await size('.card-name');
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(400);
  out.keyRedoManager = await size('.card-name');

  // (7) キーボード: フォーカスが preview にあるとき
  await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentWindow.focus());
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  out.keyUndoPreview = await size('.card-name');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(400);
  out.keyRedoPreview = await size('.card-name');

  // (8) Delete で選択中の要素を削除、Undo で戻る
  await page.keyboard.press('Delete');
  await page.waitForTimeout(400);
  out.afterDelete = await name.evaluate((e) => getComputedStyle(e).display);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  out.afterDeleteUndo = await name.evaluate((e) => getComputedStyle(e).display);

  // (9) パネルの入力欄では、その入力欄の Undo を優先し、キーで story を壊さない
  const widthInput = panel.getByRole('textbox', { name: 'width', exact: true });
  await widthInput.fill('200');
  await widthInput.press('Delete');
  await page.waitForTimeout(300);
  out.inputKeepsEditing = await editing();

  // (10) Esc: 選択解除 → もう一度で編集モード終了
  await page.evaluate(() => document.activeElement?.blur());
  await tool.focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  out.escOne = { editing: await editing(), selectedNote: await panel.getByText('編集モードで preview 上の要素').count() };
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  out.escTwo = await editing();
  out.clicksAfterOff = await (async () => {
    await frame.locator('.card button').first().click();
    return frame.locator('html').evaluate(() => window.__clicks);
  })();

  // (11) インライン要素（NEW バッジ）でも大きさが変わる。story を変えると編集モードは切れる
  await tool.click();
  await page.goto(base + 'example-profilecard--new-member', { timeout: 60000 });
  await frame.locator('.badge').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1200);
  out.modeAfterStoryChange = await editing();
  await tool.click();
  await page.waitForTimeout(300);
  const bb = await frame.locator('.badge').boundingBox();
  await page.mouse.click(bb.x + 3, bb.y + 3);
  await page.waitForTimeout(500);
  out.badgeDisplayBefore = await frame.locator('.badge').evaluate((e) => getComputedStyle(e).display);
  out.badgeBefore = await size('.badge');
  await drag('se', 30, 12);
  out.badgeAfter = await size('.badge');
  out.badgeDisplayAfter = await frame.locator('.badge').evaluate((e) => getComputedStyle(e).display);

  out.consoleErrors = errors;
  return out;
}
