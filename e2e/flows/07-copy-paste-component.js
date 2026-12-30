// Rewrites story files. After running, restore them with `git checkout -- examples/react-vite/src`
// Run it on a dev server that no flow has read the story files of with `?raw` (flows 18, 19-radix-compose, 31-embed-lifecycle,
// 32-wc-lifecycle and 39 do): a request for a story file with `?raw` gives that module a node of its own in Vite's graph that nothing imports, so every later change of the file reloads the preview (edit mode is off after it) until the dev server is restarted.
// The paste then fails at the step that waits for the pasted component, with the preview loaded again and edit mode off
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const base = 'http://127.0.0.1:6006/?path=/story/';
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const editing = () => frame.locator('html').evaluate((h) => h.hasAttribute('data-se-editing'));
  const clickCenter = async (locator) => {
    const b = await locator.boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(500);
  };
  const open = async (id, clear) => {
    await page.goto(base + id, { timeout: 60000 });
    if (clear) {
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
    }
    await frame.locator('#storybook-root > *').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    const tab = page.getByRole('tab', { name: 'Story Editor' });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    await page.waitForTimeout(300);
  };
  const clipboard = () => panel.locator('pre').first().textContent().catch(() => null);
  // In WebKit the dev server sometimes leaves the preview with an empty root after a story file changes (a Storybook with
  // no addon does it too: 9 of 32 edits from outside); the frame has to be loaded again. `out.healed` counts the reloads
  const engine = page.context().browser().browserType().name();
  out.healed = 0;
  const untilCount = async (selector, n) => {
    const reached = () =>
      page.waitForFunction(
        ([sel, want]) => document.querySelector('#storybook-preview-iframe').contentDocument.querySelectorAll(sel).length === want,
        [selector, n],
        { timeout: engine === 'chromium' ? 30000 : 8000 },
      );
    try {
      await reached();
    } catch (error) {
      if (engine === 'chromium') throw error;
      out.healed += 1;
      await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentWindow.location.reload());
      await frame.locator('#storybook-root > *').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(1500);
      if (!(await editing())) await tool.click();
      await page.waitForTimeout(400);
      await page.waitForFunction(
        ([sel, want]) => document.querySelector('#storybook-preview-iframe').contentDocument.querySelectorAll(sel).length === want,
        [selector, n],
        { timeout: 30000 },
      );
    }
  };

  await page.setViewportSize({ width: 1440, height: 1000 });

  // (1) Nothing is copied yet
  await open('example-profilecard--default', true);
  out.emptyHint = await panel.getByText('select an element and use "Copy component"').count();

  // (2) Select the "Follow" button in edit mode: the panel names the component that renders it
  await tool.click();
  await page.waitForTimeout(400);
  await clickCenter(frame.locator('.card .button-primary'));
  out.componentRow = await panel.getByText('Component: Button').count();
  await panel.getByRole('button', { name: 'Copy component' }).click();
  await page.waitForTimeout(300);
  out.clip1 = await clipboard();

  // (3) Switch to another story in the sidebar (no page reload), then paste with the button
  const link = page.locator('[data-item-id="example-button--secondary"]');
  if (!(await link.isVisible().catch(() => false))) {
    await page.locator('[data-item-id="example-button"]').click();
  }
  await link.click();
  await page.waitForFunction(() => location.search.includes('example-button--secondary'));
  await frame.locator('.button').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  out.clipKeptAcrossStories = await clipboard();
  out.buttonsBefore = await frame.locator('.button').count();
  out.editModeAfterStoryChange = await editing(); // Switching stories turns edit mode off
  await tool.click();
  await page.waitForTimeout(400);
  // An override made before pasting must still apply afterwards: give the first button a width
  await clickCenter(frame.locator('.button').first());
  await panel.getByRole('textbox', { name: 'width', exact: true }).fill('200');
  await page.waitForTimeout(500);
  const widths = () =>
    frame.locator('.button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  out.widthsBeforePaste = await widths();
  await panel.getByRole('button', { name: 'Paste into this story' }).click();
  await panel.getByText('Pasted <Button> into Secondary').waitFor({ timeout: 20000 });
  await untilCount('.button', 2);
  await page.waitForTimeout(1000);
  out.afterButtonPaste = {
    buttons: await frame.locator('.button').count(),
    texts: await frame.locator('.button').allTextContents(),
    classes: await frame.locator('.button').evaluateAll((els) => els.map((e) => e.className)),
    editModeSurvivesHmr: await editing(),
    widths: await widths(),
  };

  // (4) Paste again with the keyboard while the preview has focus (edit mode is still on)
  await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentWindow.focus());
  await page.keyboard.press('Control+v');
  await untilCount('.button', 3);
  await page.waitForTimeout(800);
  out.afterKeyboardPaste = await frame.locator('.button').count();

  // (5) Copy a whole component: any element inside ProfileCard but outside its Buttons
  await open('example-profilecard--new-member', false);
  await tool.click();
  await page.waitForTimeout(400);
  await clickCenter(frame.locator('.card-name'));
  out.cardRow = await panel.getByText('Component: ProfileCard').count();
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(300);
  out.clip2 = await clipboard();

  // (5b) Ctrl/Cmd+C keeps the browser's own copy while text is selected in the panel
  await clickCenter(frame.locator('.card .button-primary'));
  await panel.getByText('Component: Button').first().click({ clickCount: 3 });
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(300);
  out.clipKeptWhileTextSelected = (await clipboard()).startsWith('<ProfileCard');
  // With no text selected, the same key copies the Button; then copy the ProfileCard again
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await clickCenter(frame.locator('.card .button-primary'));
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(300);
  out.clipAfterPlainCopy = (await clipboard()).startsWith('<Button');
  await clickCenter(frame.locator('.card-name'));
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(300);
  out.clipRestored = (await clipboard()).startsWith('<ProfileCard');

  // (6) Paste it into the Button story (it already has pasted buttons, so its render is a fragment)
  await open('example-button--secondary', false);
  await tool.click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+v');
  await untilCount('.card', 1);
  await page.waitForTimeout(800);
  out.afterCardPaste = {
    cards: await frame.locator('.card').count(),
    buttons: await frame.locator('.button').count(),
    name: await frame.locator('.card-name').textContent(),
    badge: await frame.locator('.badge').count(),
    tags: await frame.locator('.tag').count(),
  };

  // (7) The pasted content is editable like anything else (edit mode is still on after the file changed)
  out.editModeAfterPaste = await editing();
  await clickCenter(frame.locator('.card-name'));
  out.selectedInPasted = await panel.locator('strong').first().textContent();

  // (8) The story it was copied from is untouched; clipboard can be cleared
  await open('example-profilecard--new-member', false);
  out.sourceStoryCards = await frame.locator('.card').count();
  await panel.getByRole('button', { name: 'Clear clipboard' }).click();
  await page.waitForTimeout(300);
  out.clearedHint = await panel.getByText('select an element and use "Copy component"').count();

  out.consoleErrors = errors;
  return out;
}
