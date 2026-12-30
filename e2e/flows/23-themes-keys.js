// Themes (M8, `themeMatrix`), part 2: the view as a window of its own. Needs the fixture story in
// the Radix example (see 23-themes-radix.js). The view is modal in fact: focus moves into it when
// it opens and goes back when it closes, Tab goes around inside it, a key that edit mode would
// take goes nowhere, Escape closes it also from inside a frame, a switch of story closes it. A
// frame is never in edit mode. Unsaved edits are shown in every frame, with a note. Writes no file
// (the edit is a draft in the browser, dropped at the end). Port 6007.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const story = 'screens-themetemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tm-attr').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      const dialog = page.getByRole('dialog', { name: 'Themes' });
      const toolButton = page.getByRole('button', { name: 'Show the story in every theme' });
      const editButton = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const openView = async () => {
        await toolButton.click();
        await dialog.waitFor({ timeout: 10000 });
        await page.waitForFunction(() => !document.body.innerText.includes('Reading the themes'), null, {
          timeout: 15000,
        });
        await page.waitForTimeout(400);
      };
      const closeView = async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
      };
      const frameAt = async (index) => (await (await dialog.locator('iframe').nth(index).elementHandle()).contentFrame());
      const inDialog = () => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null);

      // ---- The dialog -------------------------------------------------------------------------------------
      await toolButton.focus();
      await openView();
      expect('it is a modal dialog with a name', (await dialog.getAttribute('aria-modal')) === 'true');
      expect('focus is in the view when it opens', await inDialog());
      // A press of Tab or Shift+Tab may leave the focus nowhere (on the page's body) in a browser that passes it through
      // its own window between two stops, which Chromium does not do. That is allowed once, only if the next press brings
      // the focus back into the view: what is not allowed is the focus on a control outside the view
      let escaped = 0;
      let onBody = 0;
      let lost = 0;
      let wasBody = false;
      for (const [key, times] of [['Tab', 40], ['Shift+Tab', 12]]) {
        for (let i = 0; i < times; i++) {
          await page.keyboard.press(key);
          const state = await page.evaluate(() => ({ inside: document.activeElement?.closest('[role="dialog"]') != null, body: document.activeElement === document.body }));
          if (!state.inside) {
            if (state.body) onBody++;
            else escaped++;
            if (wasBody) lost++;
          }
          wasBody = !state.inside && state.body;
        }
      }
      const chromium = page.context().browser().browserType().name() === 'chromium';
      expect('Tab never leaves the view', escaped === 0 && lost === 0 && (!chromium || onBody === 0), { escaped, lost, onBody });
      // Escape from inside a frame
      const inside = await frameAt(1);
      await inside.locator('#tm-attr').waitFor({ timeout: 30000 });
      await inside.locator('#tm-attr').click();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('Escape closes the view, also when a frame has the focus', (await dialog.count()) === 0);
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      expect('focus is back on the toolbar button', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Show the story in every theme'));
      expect('the frames go', (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());

      // ---- Edit mode: the frames are not in it, and its keys do not reach the element behind -------------------------------
      await editButton.click();
      await page.waitForTimeout(500);
      await frame.locator('#tm-class').click();
      await page.waitForTimeout(500);
      await openView();
      const third = await frameAt(2);
      await third.locator('#tm-attr').waitFor({ timeout: 30000 });
      await third.locator('#tm-attr').dblclick({ force: true });
      await page.waitForTimeout(600);
      const inEdit = await third.evaluate(() => ({
        textbox: document.querySelectorAll('[aria-label="Edit text in place"]').length,
        editable: document.querySelectorAll('[contenteditable]').length,
        text: document.getElementById('tm-attr').textContent,
      }));
      expect('a double click in a frame opens no text editor', inEdit.textbox === 0 && inEdit.editable === 0, inEdit);
      expect('and the text is as it was', inEdit.text === 'Themed by an attribute', inEdit);
      await dialog.getByRole('button', { name: 'Theme .dark', exact: true }).focus();
      await page.keyboard.press('Delete');
      // Playwright's WebKit takes Backspace on a page as "go back" and leaves the page, whatever has the focus,
      // so it is pressed only where it is a key to the page (Chromium); Delete is the same command in the editor
      if (page.context().browser().browserType().name() === 'chromium') await page.keyboard.press('Backspace');
      await page.waitForTimeout(500);
      expect('Delete in the view does not touch the element behind it', (await frame.locator('#tm-class').count()) === 1 && (await frame.locator('#tm-class').isVisible()));
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('the first Escape closes the view', (await dialog.count()) === 0);
      expect('edit mode is still on', (await editButton.getAttribute('aria-pressed')) === 'true');
      await editButton.click();
      await page.waitForTimeout(400);

      // ---- A switch of story closes the view ------------------------------------------------------------------------------
      await openView();
      await page.keyboard.press('Alt+ArrowLeft');
      await dialog.waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      expect('a story switch closes the view', (await dialog.count()) === 0);
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#tm-attr').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);

      // ---- Unsaved edits are in every frame, with a note --------------------------------------------------------------------------
      await openView();
      expect('there is no note while nothing is edited', (await dialog.getByText('Showing unsaved edits').count()) === 0);
      await closeView();
      await editButton.click();
      await page.waitForTimeout(500);
      const box = await frame.locator('#tm-attr').boundingBox();
      await page.mouse.dblclick(box.x + 5, box.y + 5);
      await page.waitForTimeout(300);
      await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Edited by hand');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(800);
      expect('the edit is on the canvas', (await frame.locator('#tm-attr').innerText()) === 'Edited by hand');
      await editButton.click();
      await openView();
      expect('the view says the edits are not saved', (await dialog.getByText('Showing unsaved edits').count()) === 1);
      await page.waitForTimeout(3000);
      const texts = [];
      for (let i = 0; i < (await dialog.locator('iframe').count()); i++) {
        texts.push(await (await frameAt(i)).evaluate(() => document.getElementById('tm-attr')?.textContent));
      }
      expect('every frame shows them', texts.length === 8 && texts.every((t) => t === 'Edited by hand'), texts);
      await closeView();
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#tm-attr').waitFor({ timeout: 60000 });
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
