// Taking back the files the addon wrote (M6b). A save is taken back and the edits it held are the
// story's draft again, with the canvas and the Controls panel agreeing; a take-back is refused while
// the file holds something else (a later save); a copy of a story and a new screen are taken back
// and the manager leaves them first; forged requests are refused. WRITES to the example's story
// files and creates `Screens/UndoTemp`: run `git checkout -- examples/react-vite/src` afterwards
// (the file of the new screen is taken back by the flow itself).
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
      // The text of a story file as the dev server serves it (Vite's `?raw`), or null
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
      expect('nothing is left to take back', (await panel.getByText('File changes').count()) === 1);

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
      await takeBack('Added the story DefaultCopy').click();
      await settle(4500);
      expect(
        'the copy is gone from the file',
        !/DefaultCopy/.test((await source(cardFile)) ?? ''),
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

      await open(WELCOME, '#storybook-root h2');
      await editorTab();
      await panel.getByLabel('Name of the new screen').fill('UndoTemp');
      await panel.getByRole('button', { name: 'New screen' }).click();
      await page.waitForFunction(() => location.search.includes('screens-undotemp'), null, {
        timeout: 30000,
      });
      await page.waitForTimeout(1500);
      expect(
        'the new screen has its file',
        (await source('/src/screens/UndoTemp.stories.tsx')) !== null,
      );
      await takeBack('Created src/screens/UndoTemp.stories.tsx').click();
      await settle(4500);
      expect(
        'the file is gone',
        (await page.request.get(`${origin}/src/screens/UndoTemp.stories.tsx?raw`)).ok() === false,
      );
      out.afterScreenGone = await page.evaluate(() => location.search);
      expect(
        'and the manager is on the story it started from',
        /screens-welcome--default/.test(out.afterScreenGone),
        out.afterScreenGone,
      );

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

      expect('no console errors', errors.length === 0, errors);
      out.consoleErrors = errors;
      await page.evaluate(() => sessionStorage.clear());
    })();
  } catch (error) {
    out.crash = String(error).slice(0, 600);
  }
  return out;
}
