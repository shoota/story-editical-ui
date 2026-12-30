// Taking back the files the addon created or pasted into (M6b): a copy of a story (with the edits
// it took along) and a new screen are taken back and the manager leaves them first, a pasted
// component is taken back, and forged requests are refused. WRITES to the example's story files and
// creates `Screens/UndoTemp`: run `git checkout -- examples/react-vite/src` afterwards (the file of
// the new screen is taken back by the flow itself). The saves are in 18-file-undo.js
async (page) => {
  const out = { failed: [] };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      // Storybook's own errors while a story file is added, removed or changed at the moment a page
      // loads (the preview's list of story files is a step behind its index): they come from its
      // dev server and preview, not from the addon, and are counted apart. A 404 counts only when
      // it is for a story file or the preview's own files
      const SETTLING =
        /importers\[path\] is not a function|Failed to load the Storybook preview file|onStoriesChanged\(\)`? before initialization/;
      const STORY_FILE = /\.stories\.|virtual:|vite-app/;
      const errors = [];
      // Console errors that WebKit gives while story files are added or removed, and Chromium did not in any run (so there
      // nothing is accepted): the story index and the update of the stories module failing to load ("Load failed" is
      // WebKit's text for a request that failed, and Storybook's handler of the update then gets no module), and React's warning that an update of the design page (`DesignRoot`)
      // was not wrapped in act. They are counted in the data (`devNoise`); the flow still ends as it should with them
      const DEV_NOISE =
        page.context().browser().browserType().name() === 'chromium'
          ? /(?!)/
          : /^Error loading story index|^TypeError: (Load failed|Importing a module script failed\.)|^pageerror TypeError: Load failed|^\[vite\] (TypeError: Importing a module script failed|Failed to reload)|^pageerror TypeError: undefined is not an object \(evaluating 'newModule\.importFn'\)|^An update to %s inside a test was not wrapped in act/;
      const settling = [];
      const note = (text, url = '') =>
        (SETTLING.test(text) || (/status of 404/.test(text) && STORY_FILE.test(url))
          ? settling
          : errors
        ).push(text.slice(0, 200));
      page.on('console', (m) => m.type() === 'error' && note(m.text(), m.location().url));
      page.on('pageerror', (e) => note(`pageerror ${e.message}`));
      // Where the console errors came from: how many there were when each stage started
      const marks = [];
      const mark = (stage) => marks.push(`${stage}:${errors.length}`);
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

      mark('3');
      // (3) A copy of a story and a new screen are taken back, and the manager leaves them first
      await open(CARD, '#storybook-root h2');
      await editorTab();
      await panel.getByRole('button', { name: 'Duplicate and add' }).click();
      await page.waitForFunction(() => location.search.includes('default-copy'), null, {
        timeout: 30000,
      });
      await page.waitForTimeout(1500);
      const cardFile = '/src/components/ProfileCard.stories.tsx';
      expect('the copy is in the file', /DefaultCopy/.test((await source(cardFile)) ?? ''));
      mark('3 copy-takeback');
      await takeBack('Added the story DefaultCopy').click();
      await settle(4500);
      expect(
        'the copy is gone from the file',
        !/DefaultCopy/.test((await source(cardFile)) ?? ''),
      );
      out.canvasAfterCopyGone = {
        card: await frame.locator('#storybook-root .card').count(),
        errorScreen: await frame.locator('body.sb-show-errordisplay').count(),
      };
      expect(
        'the canvas of the story the manager went back to renders',
        out.canvasAfterCopyGone.card === 1 && out.canvasAfterCopyGone.errorScreen === 0,
        out.canvasAfterCopyGone,
      );
      out.afterCopyGone = await page.evaluate(() => location.search);
      expect(
        'and the manager is on the story it was copied from',
        /path=\/story\/example-profilecard--default(&|$)/.test(out.afterCopyGone),
        out.afterCopyGone,
      );
      expect(
        'the story is not in the index',
        !(await (await page.request.get(`${origin}/index.json`)).text()).includes('default-copy'),
      );

      mark('3 screen-open');
      await open(WELCOME, '#storybook-root h2');
      await editorTab();
      await panel.getByLabel('Name of the new screen').fill('UndoTemp');
      await panel.getByRole('button', { name: 'New screen' }).click();
      mark('3 screen-created');
      await page.waitForFunction(() => location.search.includes('screens-undotemp'), null, {
        timeout: 30000,
      });
      await page.waitForTimeout(1500);
      expect(
        'the new screen has its file',
        (await source('/src/screens/UndoTemp.stories.tsx')) !== null,
      );
      mark('3 screen-takeback');
      await takeBack('Created src/screens/UndoTemp.stories.tsx').click();
      await settle(4500);
      expect(
        'the file is gone',
        (await page.request.get(`${origin}/src/screens/UndoTemp.stories.tsx?raw`)).ok() === false,
      );
      // Before any page is opened again: the canvas of the story the manager went back to still
      // renders, and Storybook shows no error screen
      out.canvasAfterScreenGone = {
        heading: await frame.locator('#storybook-root h2').first().innerText({ timeout: 10000 }).catch(() => null),
        errorScreen: await frame.locator('body.sb-show-errordisplay').count(),
      };
      expect(
        'the canvas of the story the manager went back to renders',
        out.canvasAfterScreenGone.heading === 'Welcome back' && out.canvasAfterScreenGone.errorScreen === 0,
        out.canvasAfterScreenGone,
      );
      out.afterScreenGone = await page.evaluate(() => location.search);
      expect(
        'and the manager is on the story it started from',
        /screens-welcome--default/.test(out.afterScreenGone),
        out.afterScreenGone,
      );

      mark('3b');
      // (3b) A pasted component is taken back
      await open(CARD, '#storybook-root h2');
      await editorTab();
      await editMode(true);
      const follow = frame.locator('.card .button-primary');
      // Playwright gives the box of an element in the frame in page coordinates
      const box = await follow.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(500);
      await panel.getByRole('button', { name: 'Copy component' }).click();
      const secondary = page.locator('[data-item-id="example-button--secondary"]');
      if (!(await secondary.isVisible().catch(() => false))) {
        await page.locator('[data-item-id="example-button"]').click();
      }
      await secondary.click();
      await page.waitForFunction(() => location.search.includes('example-button--secondary'));
      await frame.locator('.button').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      const beforePaste = await source(BUTTON_FILE);
      await panel.getByRole('button', { name: 'Paste into this story' }).click();
      await settle();
      expect('the paste is in the file', (await source(BUTTON_FILE)) !== beforePaste);
      expect('and on the page', (await frame.locator('.button').count()) === 2);
      await takeBack('Paste of <Button> in Secondary').click();
      await settle(4500);
      expect('the paste is taken back from the file', (await source(BUTTON_FILE)) === beforePaste);
      expect('and from the page', (await frame.locator('.button').count()) === 1);

      mark('3c');
      // (3c) A copy that took the edits along: they are the story's own again when it is taken back
      await open(CARD, '#storybook-root h2');
      await editorTab();
      await editMode(true);
      const role = await frame.locator('.card-role').boundingBox();
      await page.mouse.dblclick(role.x + 5, role.y + 5);
      await page.waitForTimeout(300);
      await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Edited role');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
      const cardName = await frame.locator('.card-name').boundingBox();
      await page.mouse.click(cardName.x + 5, cardName.y + 5);
      await page.waitForTimeout(400);
      const grip = await frame.locator('[data-se-handle="e"]').boundingBox();
      await page.mouse.move(grip.x + 4, grip.y + 4);
      await page.mouse.down();
      await page.mouse.move(grip.x + 44, grip.y + 4, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(600);
      const carried = await draftOf(CARD);
      expect(
        'the card has edits to carry (an arg and an override)',
        carried?.args?.role === 'Edited role' && carried.overrides.length > 0,
        carried,
      );
      await panel.getByRole('button', { name: 'Duplicate and add' }).click();
      await page.waitForFunction(() => location.search.includes('default-copy'), null, {
        timeout: 30000,
      });
      await page.waitForTimeout(2000);
      expect('the edits moved to the copy', (await draftOf(CARD)) === null);
      await takeBack('Added the story DefaultCopy').click();
      await settle(4500);
      expect('the copy is gone', !/DefaultCopy/.test((await source(cardFile)) ?? ''));
      const given = await draftOf(CARD);
      expect(
        'the edits are the story\'s draft again',
        given?.args?.role === 'Edited role' && given.overrides.length > 0,
        given,
      );
      expect(
        'the canvas shows them',
        (await frame.locator('.card-role').innerText()) === 'Edited role',
      );
      expect('and they are unsaved', (await panel.getByText(/Unsaved/).count()) === 1);
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(1000);

      mark('3d');
      // (3d) A copy whose file changed since: the take-back is refused, says so (the panel is drawn
      // again when the manager moves, so the message is the store's), and the manager is back on the copy
      await open(CARD, '#storybook-root h2');
      await editorTab();
      await panel.getByRole('button', { name: 'Duplicate and add' }).click();
      await page.waitForFunction(() => location.search.includes('default-copy'), null, {
        timeout: 30000,
      });
      await page.waitForTimeout(2500);
      await editMode(true);
      await typeInto(frame.locator('.card-name'), 'Saved name');
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await settle();
      expect(
        'the copy has what was saved',
        /Saved name/.test((await source(cardFile)) ?? '') && /DefaultCopy/.test((await source(cardFile)) ?? ''),
      );
      const withSave = await source(cardFile);
      await takeBack('Added the story DefaultCopy').click();
      await page.waitForTimeout(3000);
      expect(
        'the take-back is refused and says why',
        (await panel.getByText(/has changed since it was written/).count()) === 1,
      );
      expect('the file is untouched', (await source(cardFile)) === withSave);
      expect(
        'the manager is on the copy again',
        (await page.evaluate(() => location.search)).includes('default-copy'),
        await page.evaluate(() => location.search),
      );
      expect(
        'and the row is still there',
        (await takeBack('Added the story DefaultCopy').count()) === 1,
      );
      // Story files changed a moment ago: the dev server reloads the page for them, so a page opened
      // now could be opened in the middle of that
      await settle(6000);

      mark('4');
      // (4) What the preview sends is not trusted: only an id the server gave works
      await open(WELCOME, '#storybook-root h2');
      out.forged = await frameChannel([
        ['story-editor/undo-write-request', { requestId: 'a', undoId: 'x' }],
        ['story-editor/undo-write-request', { requestId: 'b', undoId: '__proto__' }],
        ['story-editor/undo-write-request', { requestId: 'c', undoId: 5 }],
        ['story-editor/undo-write-request', { requestId: 'd', undoId: { id: 'x' } }],
        ['story-editor/undo-write-request', { requestId: 'e' }],
        [
          'story-editor/undo-write-request',
          { requestId: 'f', undoId: 'x', file: 'src/components/Button.stories.tsx', content: 'x' },
        ],
      ]);
      expect(
        'forged requests are refused',
        out.forged.length === 6 && out.forged.every((a) => a.ok === false),
        out.forged,
      );
      expect('and nothing was written', (await source(BUTTON_FILE)) === original);

      mark('end');
      out.marks = marks;
      out.storybookSettlingErrors = settling.length;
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
