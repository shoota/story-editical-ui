// Text, props and the story's args (M5a). A text edit on the canvas goes to the arg that holds the
// text, the document's text or the prop it comes from; a text or a prop of a design page can follow
// an arg, and the Controls panel and the story file follow it. SAVES to the story files of
// `Example/Button` and `Screens/Welcome`: run `git checkout -- examples/react-vite/src` afterwards.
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
      const base = 'http://127.0.0.1:6006/?path=/story/';
      const BUTTON = 'example-button--primary';
      const WELCOME = 'screens-welcome--default';
      const draftOf = (id) =>
        page.evaluate(
          (story) =>
            JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null')?.[story] ?? null,
          id,
        );
      const controls = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('#storybook-panel-root table tbody tr')].map((row) => {
            const input = row.querySelector('input,textarea');
            return `${row.innerText.replace(/\s+/g, ' ').trim().split(' ')[0]}=${input ? input.value : ''}`;
          }),
        );
      const setArgs = (storyId, updatedArgs) =>
        page.evaluate(
          ([id, args]) =>
            window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', {
              storyId: id,
              updatedArgs: args,
            }),
          [storyId, updatedArgs],
        );
      const open = async (story, ready) => {
        await page.goto(`${base}${story}&addonPanel=storybook/controls/panel`, { timeout: 60000 });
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

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}${BUTTON}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());

      // (1) A story that is not a design page: the text is an arg, so the edit goes to the arg
      await open(BUTTON, '#storybook-root button');
      const button = frame.locator('#storybook-root button');
      await controlsTab();
      expect(
        'the Controls panel starts with the arg',
        (await controls()).includes('children*=Button'),
        await controls(),
      );
      await editorTab();
      await editMode(true);
      await typeInto(button, 'Buy now');
      let draft = await draftOf(BUTTON);
      expect(
        'the edit is an arg, not an override',
        draft?.args?.children === 'Buy now' && draft.overrides.length === 0,
        draft,
      );
      expect('the canvas shows it', (await button.innerText()) === 'Buy now');
      await controlsTab();
      expect(
        'the Controls panel follows the canvas',
        (await controls()).includes('children*=Buy now'),
        await controls(),
      );
      await editorTab();
      expect(
        'the edits list says which arg',
        (await panel.getByText('Arg children').count()) === 1,
      );
      await panel.getByRole('button', { name: 'Undo' }).click();
      await page.waitForTimeout(1000);
      expect(
        'undo puts the arg and the draft back',
        (await button.innerText()) === 'Button' && (await draftOf(BUTTON)) === null,
        await draftOf(BUTTON),
      );
      await panel.getByRole('button', { name: 'Redo' }).click();
      await page.waitForTimeout(1000);
      expect('redo does it again', (await button.innerText()) === 'Buy now');
      await page.reload();
      await frame.locator('#storybook-root button').waitFor({ timeout: 60000 });
      await page.waitForTimeout(3000);
      expect(
        'a reload keeps the arg and the draft',
        (await button.innerText()) === 'Buy now' && (await draftOf(BUTTON))?.args?.children === 'Buy now',
      );
      // Typing in the Controls panel after a canvas edit changes the canvas again
      await controlsTab();
      const field = page.locator('#control-children');
      await field.fill('From Controls');
      await field.blur();
      await page.waitForTimeout(1000);
      expect('the Controls panel edits the canvas', (await button.innerText()) === 'From Controls');
      // Saving writes the args the editor set, with the value the story shows
      await editorTab();
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await page.waitForTimeout(4000);
      expect('the save says so', (await panel.getByText('Saved to the story file').count()) === 1);
      expect(
        'a saved draft is gone',
        (await draftOf(BUTTON)) === null,
        await draftOf(BUTTON),
      );
      await page.reload();
      await frame.locator('#storybook-root button').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      expect(
        'the saved arg is the story',
        (await button.innerText()) === 'From Controls',
        await button.innerText(),
      );

      // A canvas edit back to the value the file has, after the Controls panel changed it: the story
      // must show the edit (the draft is not "saved" while the story shows something else)
      await open(BUTTON, '#storybook-root button');
      await editorTab();
      await editMode(true);
      await setArgs(BUTTON, { children: 'Elsewhere' });
      await page.waitForTimeout(1200);
      expect('the Controls edit shows', (await button.innerText()) === 'Elsewhere');
      expect('a Controls edit is not a draft', (await draftOf(BUTTON)) === null, await draftOf(BUTTON));
      await typeInto(button, 'From Controls');
      expect(
        'an edit back to the saved value is shown',
        (await button.innerText()) === 'From Controls',
        await button.innerText(),
      );
      await controlsTab();
      expect(
        'and the Controls panel agrees',
        (await controls()).includes('children*=From Controls'),
        await controls(),
      );
      await editorTab();

      // A text the channel would carry as a date arrives as a Date: the edit is ignored (a limit of
      // Storybook's channel), nothing throws, and nothing is pushed
      await page.evaluate(() => {
        window.__pushes = 0;
        window.__STORYBOOK_ADDONS_CHANNEL__.on('updateStoryArgs', () => window.__pushes++);
      });
      await typeInto(button, '2026-12-26T10:00:00Z');
      await page.waitForTimeout(2500);
      draft = await draftOf(BUTTON);
      expect('a date-like text is neither an override nor an arg', draft === null, draft);
      expect('nothing was pushed to the args', (await page.evaluate(() => window.__pushes)) === 0);

      // An edit is pushed to the story's args once, not after every draw
      await page.evaluate(() => (window.__pushes = 0));
      await typeInto(button, 'Pushed once');
      await page.waitForTimeout(3000);
      const pushes = await page.evaluate(() => window.__pushes);
      expect('an edit is pushed once', pushes === 1, pushes);

      // The draft's args come back when the story starts again without `args` in the URL
      await page.goto(`${base}${BUTTON}`, { timeout: 60000 });
      await frame.locator('#storybook-root button').waitFor({ timeout: 60000 });
      await page.waitForTimeout(3000);
      expect(
        'a draft is put back on a story that starts without args in its URL',
        (await button.innerText()) === 'Pushed once' && (await draftOf(BUTTON))?.args?.children === 'Pushed once',
        [await button.innerText(), await draftOf(BUTTON)],
      );
      // "Reset controls" for an arg the file has: the story shows the file's value again
      await controlsTab();
      await page.getByRole('button', { name: /Reset controls/i }).click();
      await page.waitForTimeout(2000);
      expect(
        'Reset controls shows the value the file has and the draft is gone',
        (await button.innerText()) === 'From Controls' && (await draftOf(BUTTON)) === null,
        [await button.innerText(), await draftOf(BUTTON)],
      );
      await page.evaluate(() => sessionStorage.clear());

      // Two args holding the same text: it cannot be told which one is shown, so it is an override
      await page.evaluate(() => sessionStorage.clear());
      await open('example-profilecard--default', '.card');
      await setArgs('example-profilecard--default', { name: 'Same', role: 'Same' });
      await page.waitForTimeout(1000);
      await editorTab();
      await editMode(true);
      await typeInto(frame.locator('.card-name'), 'Other');
      draft = await draftOf('example-profilecard--default');
      expect(
        'two args hold the text: an override, not an arg',
        draft?.overrides?.length === 1 && !draft.args,
        draft,
      );
      await editMode(false);
      await page.evaluate(() => sessionStorage.clear());

      // (2) A design page: the text of a node is in the document, and it can follow an arg
      await open(WELCOME, '#storybook-root h2[data-se-node="n2"]');
      const heading = frame.locator('#storybook-root h2[data-se-node="n2"]');
      await editorTab();
      await editMode(true);
      await typeInto(heading, 'Hello there');
      draft = await draftOf(WELCOME);
      expect(
        'a text that follows nothing is written into the document',
        draft?.overrides?.length === 0 &&
          draft.design.nodes[0].children[0].children[0].text === 'Hello there' &&
          !draft.args,
        draft,
      );
      await panel.getByRole('button', { name: 'Undo' }).click();
      await page.waitForTimeout(800);
      expect('undo puts the text back', (await heading.innerText()) === 'Welcome back');

      await heading.click();
      await page.waitForTimeout(800);
      const links = panel.getByRole('group', { name: 'Controls links' });
      expect('the link tool is there', (await links.count()) === 1);
      expect(
        'a name that is suggested can be linked',
        await links.getByRole('button', { name: /^Link Text to the arg/ }).isEnabled(),
      );
      await links.getByLabel('Arg name for Text').fill('not valid');
      expect(
        'a name with a space cannot be linked',
        await links.getByRole('button', { name: /^Link Text to the arg/ }).isDisabled(),
      );
      await links.getByLabel('Arg name for Text').fill('title');
      await links.getByRole('button', { name: 'Link Text to the arg title' }).click();
      await page.waitForTimeout(1000);
      draft = await draftOf(WELCOME);
      const textNode = () => draft.design.nodes[0].children[0].children[0];
      expect(
        'the text follows the arg, which starts with the text',
        textNode().arg === 'title' && draft.args?.title === 'Welcome back',
        draft,
      );
      expect(
        'the panel says what it follows',
        (await links.getByText('title').count()) >= 1 &&
          (await links.getByRole('button', { name: 'Unlink Text from title' }).count()) === 1,
      );
      await controlsTab();
      expect(
        'before a save there is no control for it yet',
        !(await controls()).some((row) => row.startsWith('title=')),
        await controls(),
      );
      await editorTab();
      await typeInto(heading, 'Hello again');
      draft = await draftOf(WELCOME);
      expect(
        'an edit of the text goes to the arg, and the text keeps the value',
        draft.args.title === 'Hello again' && textNode().text === 'Hello again',
        draft,
      );
      expect('the canvas shows it', (await heading.innerText()) === 'Hello again');

      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await page.waitForTimeout(4000);
      expect('the page is saved', (await panel.getByText('Saved to the story file').count()) === 1);
      await controlsTab();
      expect(
        'after a save the Controls panel has the arg',
        (await controls()).includes('title=Hello again'),
        await controls(),
      );
      const titleField = page.locator('#control-title');
      await titleField.fill('From Controls');
      await titleField.blur();
      await page.waitForTimeout(1000);
      expect('the Controls panel edits the page', (await heading.innerText()) === 'From Controls');
      await editorTab();
      await editMode(true);
      await typeInto(heading, 'From canvas');
      await controlsTab();
      expect(
        'the canvas edits the Controls panel',
        (await controls()).includes('title=From canvas'),
        await controls(),
      );
      await editorTab();
      await panel.getByRole('button', { name: 'Undo' }).click();
      await page.waitForTimeout(1000);
      expect(
        'undo takes the arg back with the text',
        (await heading.innerText()) === 'Hello again',
        await heading.innerText(),
      );

      // (3) A prop of a component follows an arg, and what the arg holds is checked again
      await frame.locator('#storybook-root .card').click();
      await page.waitForTimeout(800);
      expect('the props are listed', (await links.getByLabel('Arg name for bio').count()) === 1);
      await links.getByLabel('Arg name for bio').fill('about');
      await links.getByRole('button', { name: 'Link bio to the arg about' }).click();
      await page.waitForTimeout(1000);
      const bio = () => frame.locator('#storybook-root .card .card-bio').innerText().catch(() => '');
      const first = await bio();
      expect('the bio is shown', first.length > 0, first);
      await setArgs(WELCOME, { about: 'A new bio' });
      await page.waitForTimeout(800);
      expect('the arg sets the prop', (await bio()) === 'A new bio', await bio());
      for (const hostile of ['javascript:window.__pwned=1', ' JavaScript:alert(1)']) {
        await setArgs(WELCOME, { about: hostile });
        await page.waitForTimeout(600);
        expect(
          `an arg that would be a script URL is not used (${hostile})`,
          (await bio()) === first,
          await bio(),
        );
      }
      await setArgs(WELCOME, { about: { __html: '<b>x</b>' } });
      await page.waitForTimeout(600);
      expect('an arg that is not plain is not used', (await bio()) === first, await bio());
      expect(
        'nothing ran',
        (await frame.locator('body').evaluate(() => window.__pwned)) === undefined,
      );
      await links.getByRole('button', { name: 'Unlink bio from about' }).click();
      await page.waitForTimeout(800);
      draft = await draftOf(WELCOME);
      const card = draft.design.nodes[0].children[1];
      expect('unlinking keeps the value and the prop is free again', !card.bind && card.props.bio === first, card);

      // (4) Text that is a prop of a component, and text a component was given, go to the document
      await typeInto(frame.locator('#storybook-root .card-name'), 'Alex Kim');
      draft = await draftOf(WELCOME);
      expect(
        'the name is a prop of the card, written to the document',
        draft.design.nodes[0].children[1].props.name === 'Alex Kim' &&
          !draft.overrides.some((o) => o.text),
        draft,
      );
      await typeInto(frame.locator('#storybook-root button[data-se-node="n5"]'), 'Go on');
      draft = await draftOf(WELCOME);
      expect(
        'the label of a button is its child text, written to the document',
        draft.design.nodes[0].children[2].children[0].text === 'Go on',
        draft,
      );

      // (5) Unlinking keeps what is shown
      await heading.click();
      await page.waitForTimeout(600);
      await links.getByRole('button', { name: 'Unlink Text from title' }).click();
      await page.waitForTimeout(800);
      draft = await draftOf(WELCOME);
      expect(
        'the text is free and keeps what it showed',
        !draft.design.nodes[0].children[0].children[0].arg &&
          draft.design.nodes[0].children[0].children[0].text === 'Hello again',
        draft.design.nodes[0].children[0].children[0],
      );

      expect('no console errors', errors.length === 0, errors);
      out.consoleErrors = errors;
      await page.evaluate(() => sessionStorage.clear());
    })();
  } catch (error) {
    out.crash = String(error).slice(0, 600);
  }
  return out;
}
