// Taking back the saves of the addon (M6b). A save is taken back and the edits it held are the
// story's draft again, with the canvas and the Controls panel agreeing, also when the manager is on
// another story when it is taken back (in the same file and in another) and for a design page; a
// take-back is refused while the file holds something else (a later save) or the story has newer
// edits. WRITES to the example's story files: run `git checkout -- examples/react-vite/src`
// afterwards. The copy, the new screen, the paste and the forged requests are in
// 18-file-undo-created.js
async (page) => {
  const out = { failed: [] };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      // Console errors that WebKit gives while a story file is rewritten and put back by the take-back: the story index and
      // the update of the stories module failing to load ("Load failed" is WebKit's text for a request that failed). Chromium did
      // not give one in any run, so there nothing is accepted. They are counted in the data (`devNoise`); every other check of
      // the flow (the file's text, the canvas) still holds with them
      const DEV_NOISE =
        page.context().browser().browserType().name() === 'chromium'
          ? /(?!)/
          : /^Error loading story index|^TypeError: (Load failed|Importing a module script failed\.)|^pageerror TypeError: Load failed|^\[vite\] (TypeError: Importing a module script failed|Failed to reload)|^pageerror TypeError: undefined is not an object \(evaluating 'newModule\.importFn'\)|^An update to %s inside a test was not wrapped in act/;
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const origin = 'http://127.0.0.1:6006';
      const BUTTON = 'example-button--primary';
      const CARD = 'example-profilecard--default';
      const WELCOME = 'screens-welcome--default';
      const BUTTON_FILE = '/src/components/Button.stories.tsx';
      const draftOf = (id) =>
        page.evaluate(
          (story) =>
            JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null')?.[story] ?? null,
          id,
        );
      // The text of a story file as the dev server serves it (Vite's `?raw`), or null. Reading a file this way has a cost: a request for a story file with `?raw` gives that module a node of its own in Vite's graph that nothing imports, so every later change of the file reloads the preview (edit mode is off after it) until the dev server is restarted
      const source = async (path) => {
        const response = await page.request.get(`${origin}${path}?raw&t=${Date.now()}`);
        if (!response.ok()) return null;
        const match = /^export default (".*");?\s*$/m.exec(await response.text());
        return match ? JSON.parse(match[1]) : null;
      };
      const controls = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('#storybook-panel-root table tbody tr')].map((row) => {
            const input = row.querySelector('input,textarea');
            return `${row.innerText.replace(/\s+/g, ' ').trim().split(' ')[0]}=${input ? input.value : ''}`;
          }),
        );
      const open = async (story, ready) => {
        await page.goto(`${origin}/?path=/story/${story}&addonPanel=storybook/controls/panel`, {
          timeout: 60000,
        });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2000);
      };
      const editorTab = () => page.getByRole('tab', { name: 'Story Editor' }).click();
      const controlsTab = async () => {
        await page.getByRole('tab', { name: 'Controls' }).click();
        await page.waitForTimeout(700);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const typeInto = async (locator, text) => {
        await locator.dblclick();
        await page.waitForTimeout(500);
        await page.keyboard.press('Meta+a');
        await page.keyboard.type(text);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1500);
      };
      const takeBack = (label) => panel.getByRole('button', { name: `Take back: ${label}` });
      const settle = (ms = 3500) => page.waitForTimeout(ms);
      // Sent from the preview's own channel, as story code could
      const frameChannel = (requests) =>
        frame.locator('body').evaluate(async (_, list) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          const answers = [];
          channel.on('story-editor/response', (r) => answers.push(r));
          for (const [event, payload] of list) channel.emit(event, payload);
          await new Promise((r) => setTimeout(r, 1500));
          return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
        }, requests);

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${origin}/?path=/story/${BUTTON}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      const original = await source(BUTTON_FILE);
      expect('the story file can be read', typeof original === 'string' && original.length > 100);

      // (1) A save is taken back, and what it held is the draft again
      await open(BUTTON, '#storybook-root button');
      const button = frame.locator('#storybook-root button');
      await editorTab();
      await editMode(true);
      await typeInto(button, 'Buy now');
      expect('the edit is an arg', (await draftOf(BUTTON))?.args?.children === 'Buy now');
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await settle();
      const saved = await source(BUTTON_FILE);
      expect('the file holds the arg', saved !== original && /Buy now/.test(saved ?? ''), saved?.length);
      expect('the draft is gone once the file holds it', (await draftOf(BUTTON)) === null);
      expect(
        'the save is in the list of file changes',
        (await takeBack('Saved edits of Primary').count()) === 1,
      );
      await takeBack('Saved edits of Primary').click();
      await settle(4500);
      const reverted = await source(BUTTON_FILE);
      expect('the file is as it was, byte for byte', reverted === original);
      const restored = await draftOf(BUTTON);
      expect(
        'the edits are the draft again, with the arg',
        restored?.args?.children === 'Buy now',
        restored,
      );
      expect('the canvas shows them', (await button.innerText()) === 'Buy now');
      await controlsTab();
      expect(
        'the Controls panel agrees',
        (await controls()).includes('children*=Buy now'),
        await controls(),
      );
      await editorTab();
      expect(
        'the edits are unsaved and can be saved again',
        (await panel.getByText(/Unsaved/).count()) === 1 &&
          (await panel.getByRole('button', { name: 'Save to this story' }).isEnabled()),
      );
      expect('the entry is used up', (await takeBack('Saved edits of Primary').count()) === 0);

      // (2) A take-back is refused while the file holds something else
      await panel.getByRole('button', { name: 'Save to this story' }).click(); // A: 'Buy now'
      await settle();
      const afterA = await source(BUTTON_FILE);
      // A save that changes the story file ends edit mode (the story is drawn again)
      await editMode(true);
      await typeInto(button, 'Buy twice');
      await panel.getByRole('button', { name: 'Save to this story' }).click(); // B: 'Buy twice'
      await settle();
      const afterB = await source(BUTTON_FILE);
      expect('two saves, two files', afterA !== afterB && /Buy twice/.test(afterB ?? ''));
      const rows = await panel.getByRole('button', { name: /^Take back: Saved edits of/ }).count();
      expect('both are listed', rows === 2, rows);
      await takeBack('Saved edits of Primary').nth(1).click(); // the older one (A)
      await page.waitForTimeout(1500);
      expect(
        'the older one is refused, and says why',
        (await panel.getByText(/has changed since it was written/).count()) === 1,
      );
      expect('the file is untouched', (await source(BUTTON_FILE)) === afterB);
      await takeBack('Saved edits of Primary').nth(0).click(); // B
      await settle(4500);
      expect('the last one is taken back', (await source(BUTTON_FILE)) === afterA);
      expect(
        'and its edits are the draft',
        (await draftOf(BUTTON))?.args?.children === 'Buy twice',
        await draftOf(BUTTON),
      );
      // A's edits would be written over by the draft that came back
      await takeBack('Saved edits of Primary').click();
      await page.waitForTimeout(1000);
      expect(
        'an older save is not taken back over the edits made since',
        (await panel.getByText(/Save or discard the edits made since/).count()) === 1 &&
          (await source(BUTTON_FILE)) === afterA,
      );
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(1500);
      await takeBack('Saved edits of Primary').click();
      await settle(4500);
      expect('then it is', (await source(BUTTON_FILE)) === original);
      expect(
        'and its edits are the draft',
        (await draftOf(BUTTON))?.args?.children === 'Buy now',
        await draftOf(BUTTON),
      );
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(1000);
      expect(
        'nothing is left to take back',
        (await panel.getByRole('button', { name: /^Take back:/ }).count()) === 0,
      );

      // (2b) A take-back made while the manager is on another story: the draft is there when the
      // story is opened again, whether the other story is in the same file or in another
      const goTo = async (storyId) => {
        const link = page.locator(`[data-item-id="${storyId}"]`);
        if (!(await link.isVisible().catch(() => false))) {
          await page.locator(`[data-item-id="${storyId.split('--')[0]}"]`).click();
        }
        await link.click();
        await page.waitForFunction((id) => location.search.includes(id), storyId);
        await page.waitForTimeout(2000);
      };
      for (const [other, where] of [
        ['example-button--secondary', 'same file'],
        ['example-profilecard--default', 'other file'],
      ]) {
        await open(BUTTON, '#storybook-root button');
        await editorTab();
        await editMode(true);
        await typeInto(button, 'Buy now');
        await panel.getByRole('button', { name: 'Save to this story' }).click();
        await settle();
        await goTo(other);
        await takeBack('Saved edits of Primary').click();
        await settle(4500);
        expect(`${where}: the file is as it was`, (await source(BUTTON_FILE)) === original);
        await goTo(BUTTON);
        await settle(3000);
        const back = await draftOf(BUTTON);
        expect(
          `${where}: the draft is there when the story is opened again`,
          back?.args?.children === 'Buy now',
          back,
        );
        expect(`${where}: the canvas shows it`, (await button.innerText()) === 'Buy now');
        await controlsTab();
        expect(
          `${where}: the Controls panel agrees`,
          (await controls()).includes('children*=Buy now'),
          await controls(),
        );
        await editorTab();
        expect(`${where}: it is unsaved`, (await panel.getByText(/Unsaved/).count()) === 1);
        await panel.getByRole('button', { name: 'Discard unsaved' }).click();
        await page.waitForTimeout(1000);
      }

      // (2c) A design page: a save of the document is taken back and the document is the draft again
      const WELCOME_FILE = '/src/screens/Welcome.stories.tsx';
      await open(WELCOME, '#storybook-root h2');
      const welcomeOriginal = await source(WELCOME_FILE);
      await editorTab();
      await editMode(true);
      await typeInto(frame.locator('#storybook-root h2').first(), 'Hello again');
      expect('the page has the edit', Boolean((await draftOf(WELCOME))?.design));
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await settle();
      expect('the file holds the text', /Hello again/.test((await source(WELCOME_FILE)) ?? ''));
      await takeBack('Saved edits of Default').click();
      await settle(4500);
      expect('the page file is as it was', (await source(WELCOME_FILE)) === welcomeOriginal);
      const welcomeDraft = await draftOf(WELCOME);
      expect('the document is the draft again', Boolean(welcomeDraft?.design), welcomeDraft);
      expect(
        'the canvas shows it',
        (await frame.locator('#storybook-root h2').first().innerText()) === 'Hello again',
      );
      expect('and it is unsaved', (await panel.getByText(/Unsaved/).count()) === 1);
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(1000);

      const unexpected = errors.filter((e) => !DEV_NOISE.test(e));
      out.devNoise = errors.length - unexpected.length;
      expect('no console errors', unexpected.length === 0, unexpected);
      out.consoleErrors = unexpected;
      await page.evaluate(() => sessionStorage.clear());
    })();
  } catch (error) {
    out.crash = String(error).slice(0, 600);
  }
  return out;
}
