// Content stress (M8, `contentStress`), part 3: the view as a window of its own, and unsaved
// edits. Needs the fixture story in the Radix example (see 24-content-radix.js; port 6007). The
// view is modal in fact: focus moves into it when it opens and goes back when it closes, Tab goes
// around inside it, a key that edit mode would take goes nowhere, Escape closes it also from inside
// a frame, a switch of story closes it. A frame is never in edit mode, so a double click in one
// opens no editor, and the stressed text can never be taken for the text to edit. An unsaved edit
// is in every frame, replaced like the rest, while the draft in the browser holds the text as it
// was typed. Writes no file (the edit is a draft in the browser, dropped at the end).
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
      const story = 'screens-contenttemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#ct-late').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      const dialog = page.getByRole('dialog', { name: 'Content' });
      const toolButton = page.getByRole('button', { name: 'Show the story with stressed text' });
      const editButton = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const openView = async () => {
        await toolButton.click();
        await dialog.waitFor({ timeout: 10000 });
        await page.waitForTimeout(600);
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
      expect('six frames', (await dialog.locator('iframe').count()) === 6, await dialog.locator('iframe').count());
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
      await inside.locator('#ct-title').waitFor({ timeout: 30000 });
      await inside.locator('#ct-title').click();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('Escape closes the view, also when a frame has the focus', (await dialog.count()) === 0);
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      expect('focus is back on the toolbar button', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Show the story with stressed text'));
      expect('the frames go', (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());

      // ---- Edit mode: the frames are not in it, and its keys do not reach the element behind -------------------------------
      await editButton.click();
      await page.waitForTimeout(500);
      await frame.locator('#ct-lead').click();
      await page.waitForTimeout(500);
      await openView();
      await page.waitForTimeout(3000);
      const third = await frameAt(3);
      await third.locator('#ct-title').waitFor({ timeout: 30000 });
      const shown = await third.locator('#ct-title').textContent();
      await third.locator('#ct-title').dblclick({ force: true });
      await page.waitForTimeout(600);
      const inEdit = await third.evaluate(() => ({
        textbox: document.querySelectorAll('[aria-label="Edit text in place"]').length,
        editable: document.querySelectorAll('[contenteditable]').length,
        text: document.getElementById('ct-title').textContent,
      }));
      expect('a double click in a frame opens no text editor', inEdit.textbox === 0 && inEdit.editable === 0, inEdit);
      expect('and the text is as it was', inEdit.text === shown && shown.startsWith('['), [inEdit.text, shown]);
      await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
      await page.keyboard.press('Delete');
      // Playwright's WebKit takes Backspace on a page as "go back" and leaves the page, whatever has the focus,
      // so it is pressed only where it is a key to the page (Chromium); Delete is the same command in the editor
      if (page.context().browser().browserType().name() === 'chromium') await page.keyboard.press('Backspace');
      await page.waitForTimeout(500);
      expect('Delete in the view does not touch the element behind it', (await frame.locator('#ct-lead').count()) === 1 && (await frame.locator('#ct-lead').isVisible()));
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
      await frame.locator('#ct-late').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);

      // ---- Unsaved edits are in every frame, replaced like the rest, with a note -----------------------------------------------
      await openView();
      expect('there is no note while nothing is edited', (await dialog.getByText('Showing unsaved edits').count()) === 0);
      await closeView();
      await editButton.click();
      await page.waitForTimeout(500);
      const box = await frame.locator('#ct-title').boundingBox();
      await page.mouse.dblclick(box.x + 5, box.y + 5);
      await page.waitForTimeout(300);
      await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Edited by hand');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(800);
      expect('the edit is on the canvas', (await frame.locator('#ct-title').innerText()) === 'Edited by hand');
      await editButton.click();
      await openView();
      expect('the view says the edits are not saved', (await dialog.getByText('Showing unsaved edits').count()) === 1);
      await page.waitForTimeout(7000);
      const texts = [];
      for (let i = 0; i < 6; i++) texts.push(await (await frameAt(i)).evaluate(() => document.getElementById('ct-title')?.textContent));
      out.data.edited = texts;
      expect('the default frame shows the edit as it was typed', texts[0] === 'Edited by hand', texts[0]);
      expect('Long: the edit, made long', texts[1].startsWith('Edited by hand and then a good deal') && texts[1].length === 60, texts[1]);
      expect('Empty: nothing', texts[2] === '', texts[2]);
      expect('Pseudo-localized: the edit, accented and in brackets', texts[3].startsWith('[\u00c9\u00f0\u00ee\u0163\u00e9\u00f0 \u0180\u00fd \u0125\u00e5\u00f1\u00f0 ') && texts[3].endsWith('~~~~~~]'), texts[3]);
      expect('CJK and right-to-left: one character for each letter', [...texts[4]].length === 'Edited by hand'.length && [...texts[5]].length === 'Edited by hand'.length && texts[4] !== texts[5], [texts[4], texts[5]]);
      // The draft in the browser holds what was typed, never what a frame shows
      const drafts = await page.evaluate(() => sessionStorage.getItem('story-editor:drafts') ?? '');
      expect('the draft holds the typed text', drafts.includes('Edited by hand'), drafts.slice(0, 120));
      expect('and nothing a frame shows', !drafts.includes('and then a good deal') && !drafts.includes('~~') && !/[\u3041-\u3093\u4e00-\u56cf\u0627-\u0648]/u.test(drafts), drafts.slice(0, 160));
      await closeView();
      expect('the main preview keeps what was typed', (await frame.locator('#ct-title').innerText()) === 'Edited by hand');

      // ---- A text override with no `textFrom`: the preview puts it back whenever it changes -----------------------------------
      // The preview applies such an override unconditionally and watches its text, so a frame that
      // replaced it would be answered with the override again, for ever. The view leaves that text
      // as the preview has it after a few rounds and says so; the rest of the page is stressed
      await page.evaluate(() => {
        const drafts = JSON.parse(sessionStorage.getItem('story-editor:drafts'));
        for (const id of Object.keys(drafts)) for (const override of drafts[id].overrides ?? []) delete override.textFrom;
        sessionStorage.setItem('story-editor:drafts', JSON.stringify(drafts));
      });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#ct-title').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      expect('the main preview shows the override', (await frame.locator('#ct-title').innerText()) === 'Edited by hand');
      await openView();
      await page.waitForTimeout(8000);
      const held = await dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      out.data.held = held;
      expect(
        'Long, Pseudo-localized, CJK and right-to-left count their 14 other texts and say that they left one alone',
        [1, 3, 4, 5].every((i) => /: 14 texts replaced \(1 left alone: the page rewrites it too often\)$/.test(held[i])),
        held,
      );
      const heldTitles = [];
      const heldOthers = [];
      for (let i = 0; i < 6; i++) {
        const read = await (await frameAt(i)).evaluate(() => [document.getElementById('ct-title').textContent, document.getElementById('ct-lead').textContent]);
        heldTitles.push(read[0]);
        heldOthers.push(read[1]);
      }
      expect('the override is as the preview has it in every frame that left it alone', [0, 1, 3, 4, 5].every((i) => heldTitles[i] === 'Edited by hand'), heldTitles);
      expect('Empty empties it', heldTitles[2] === '', heldTitles);
      expect('and the rest of the page is stressed as before', heldOthers[0] === 'Update your profile and notification options.' && [1, 3, 4, 5].every((i) => heldOthers[i] !== heldOthers[0] && heldOthers[i].length > 0) && heldOthers[2] === '', heldOthers);
      const writesPerSecond = [];
      for (const i of [1, 3, 4, 5]) {
        writesPerSecond.push(await (await frameAt(i)).evaluate(() => new Promise((resolve) => {
          let n = 0;
          const observer = new MutationObserver((records) => { n += records.length; });
          observer.observe(document.getElementById('ct-title'), { subtree: true, characterData: true, childList: true });
          setTimeout(() => { observer.disconnect(); resolve(n); }, 1000);
        })));
      }
      out.data.heldWrites = writesPerSecond;
      expect('and nobody writes to it any more', writesPerSecond.every((n) => n === 0), writesPerSecond);
      await closeView();

      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#ct-title').waitFor({ timeout: 60000 });
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
