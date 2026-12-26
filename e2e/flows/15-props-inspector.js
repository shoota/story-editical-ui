// The props inspector (M5b): the props of a component on a design page, each with the field its
// story's `argTypes` call for. Before running:
//   cp e2e/fixtures/PropsTemp.stories.tsx examples/react-vite/src/screens/
// SAVES to `Screens/PropsTemp` (the copy). After running, remove what it made and restore:
//   rm examples/react-vite/src/screens/PropsTemp.stories.tsx
//   git checkout -- examples/react-vite/src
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
      const WELCOME = 'screens-welcome--default';
      const METER = 'screens-propstemp--page';
      const draftOf = (id) =>
        page.evaluate(
          (story) =>
            JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null')?.[story] ?? null,
          id,
        );
      const find = (nodes, id) => {
        for (const node of nodes ?? []) {
          if (node.id === id) return node;
          const inner = find(node.children, id);
          if (inner) return inner;
        }
        return undefined;
      };
      const propsOfNode = async (story, id) =>
        find((await draftOf(story))?.design?.nodes, id)?.props;
      const open = async (story, ready) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2000);
      };
      const editorTab = () => page.getByRole('tab', { name: 'Story Editor' }).click();
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const props = panel.getByRole('group', { name: 'Props' });
      const field = (name) => props.getByLabel(`Prop ${name}`, { exact: true });
      const select = async (locator) => {
        await locator.click({ position: { x: 4, y: 4 } });
        await page.waitForTimeout(900);
      };
      const rowNames = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('[role="group"][aria-label="Props"] [aria-label^="Prop "]')]
            .map((el) => el.getAttribute('aria-label').slice(5)),
        );

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}${WELCOME}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());

      // (1) A select from `argTypes`: the Button's variant
      await open(WELCOME, '#storybook-root h2[data-se-node="n2"]');
      await editorTab();
      await editMode(true);
      const button = frame.locator('#storybook-root button[data-se-node="n5"]');
      await select(button);
      await field('variant').waitFor({ timeout: 10000 });
      const variant = field('variant');
      expect('a select for a list of choices', (await variant.evaluate((el) => el.tagName)) === 'SELECT');
      expect(
        'its choices are the story’s options',
        JSON.stringify(await variant.locator('option').allTextContents()) ===
          JSON.stringify(['(default)', 'primary', 'secondary']),
        await variant.locator('option').allTextContents(),
      );
      expect('it shows the prop’s value', (await variant.inputValue()) === '0');
      expect(
        'the description is its tooltip',
        (await props.locator('[title="Visual style"]').count()) === 1,
      );
      expect(
        'children is not a prop here (it is a layer)',
        !(await rowNames()).includes('children'),
        await rowNames(),
      );
      await variant.selectOption({ label: 'secondary' });
      await page.waitForTimeout(900);
      expect(
        'a choice changes the page',
        (await button.getAttribute('class')) === 'button button-secondary',
        await button.getAttribute('class'),
      );
      expect(
        'and the document',
        (await propsOfNode(WELCOME, 'n5'))?.variant === 'secondary',
        await propsOfNode(WELCOME, 'n5'),
      );
      await panel.getByRole('button', { name: 'Undo' }).click();
      await page.waitForTimeout(800);
      expect('undo puts it back', (await button.getAttribute('class')) === 'button button-primary');
      await panel.getByRole('button', { name: 'Redo' }).click();
      await page.waitForTimeout(800);
      expect('redo does it again', (await button.getAttribute('class')) === 'button button-secondary');
      await props.getByRole('button', { name: 'Reset variant' }).click();
      await page.waitForTimeout(800);
      expect(
        'Reset takes the prop off, so the component’s default applies',
        (await button.getAttribute('class')) === 'button button-primary' &&
          (await propsOfNode(WELCOME, 'n5'))?.variant === undefined,
        await propsOfNode(WELCOME, 'n5'),
      );
      expect(
        'a prop that is not set has no Reset',
        (await props.getByRole('button', { name: 'Reset variant' }).count()) === 0,
      );

      // (2) A card: text, a list as JSON, and a checkbox
      const card = frame.locator('#storybook-root article[data-se-node="n4"]');
      await select(card);
      await field('tags').waitFor({ timeout: 10000 });
      expect(
        'the card’s props, in the order of its story, then the others',
        JSON.stringify(await rowNames()) ===
          JSON.stringify(['tags', 'isNew', 'name', 'role', 'bio']),
        await rowNames(),
      );
      expect(
        'a checkbox for a boolean',
        (await field('isNew').getAttribute('type')) === 'checkbox' &&
          !(await field('isNew').isChecked()),
      );
      await field('isNew').check();
      await page.waitForTimeout(900);
      expect('it shows the badge', (await frame.locator('.badge').count()) === 1);
      expect('and keeps true', (await propsOfNode(WELCOME, 'n4'))?.isNew === true);
      await field('isNew').uncheck();
      await page.waitForTimeout(900);
      expect(
        'unchecking sets false, it does not take the prop off',
        (await frame.locator('.badge').count()) === 0 &&
          (await propsOfNode(WELCOME, 'n4'))?.isNew === false,
        await propsOfNode(WELCOME, 'n4'),
      );

      const name = field('name');
      await name.fill('Alex Morgan');
      await name.press('Enter');
      await page.waitForTimeout(900);
      expect(
        'text is committed on Enter',
        (await frame.locator('.card-name').innerText()) === 'Alex Morgan',
        await frame.locator('.card-name').innerText(),
      );
      await panel.getByRole('button', { name: 'Undo' }).click();
      await page.waitForTimeout(800);
      expect(
        'and is one undo step',
        (await frame.locator('.card-name').innerText()) === 'Jane Cooper',
        await frame.locator('.card-name').innerText(),
      );

      const tags = field('tags');
      await tags.fill('["A","B"]');
      await props.getByRole('button', { name: 'Apply tags' }).click();
      await page.waitForTimeout(900);
      expect('a list is edited as JSON', (await frame.locator('li.tag').count()) === 2);
      await tags.fill('["A",');
      await props.getByRole('button', { name: 'Apply tags' }).click();
      expect(
        'JSON that does not parse is refused where it is typed',
        (await props.getByText('That is not valid JSON').count()) === 1 &&
          (await frame.locator('li.tag').count()) === 2,
      );
      await tags.fill(`[${'1,'.repeat(6000)}1]`);
      await props.getByRole('button', { name: 'Apply tags' }).click();
      expect(
        'a text longer than any prop can be is refused before it is parsed',
        (await props.getByText('That is too long').count()) === 1 &&
          (await frame.locator('li.tag').count()) === 2,
      );
      await tags.fill('[{"__proto__":{"x":1}}]');
      await props.getByRole('button', { name: 'Apply tags' }).click();
      await page.waitForTimeout(500);
      expect(
        'a key that reaches the prototype is refused by the document',
        (await props.getByText(/not allowed/).count()) >= 1 &&
          (await frame.locator('li.tag').count()) === 2,
        await props.innerText(),
      );
      await name.fill('javascript:alert(1)');
      await name.press('Enter');
      await page.waitForTimeout(500);
      expect(
        'a text a browser would run is refused by the document',
        (await frame.locator('.card-name').innerText()) === 'Jane Cooper' &&
          (await propsOfNode(WELCOME, 'n4'))?.name === 'Jane Cooper',
        await propsOfNode(WELCOME, 'n4'),
      );

      // (3) A prop that follows an arg: an edit is the arg's
      const links = panel.getByRole('group', { name: 'Controls links' });
      await links.getByRole('button', { name: /^Link name to the arg/ }).click();
      await page.waitForTimeout(900);
      expect(
        'a linked prop says so and has no Reset',
        (await props.getByText('Follows arg').count()) >= 1 &&
          (await props.getByRole('button', { name: 'Reset name' }).count()) === 0,
      );
      await field('name').fill('Casey Lee');
      await field('name').press('Enter');
      await page.waitForTimeout(1000);
      const draft = await draftOf(WELCOME);
      expect(
        'the edit sets the arg and keeps the value as the prop’s own',
        draft?.args?.name === 'Casey Lee' &&
          find(draft.design.nodes, 'n4').props.name === 'Casey Lee',
        draft,
      );
      expect(
        'the page shows it',
        (await frame.locator('.card-name').innerText()) === 'Casey Lee',
      );
      await page.evaluate(() => sessionStorage.clear());

      // (4) Kinds only the fixture has: a number, a mapped arg, props that are not editable
      await open(METER, '#storybook-root [role="meter"]');
      await editorTab();
      await editMode(true);
      const meter = frame.locator('#storybook-root [role="meter"]');
      await select(meter);
      await field('value').waitFor({ timeout: 10000 });
      expect(
        'the props a field can edit, and none of the others',
        JSON.stringify(await rowNames()) ===
          JSON.stringify(['value', 'mode', 'tone', 'label', 'items']),
        await rowNames(),
      );
      expect(
        'a number field',
        (await field('value').getAttribute('type')) === 'number' &&
          (await field('value').inputValue()) === '5',
      );
      await field('value').fill('42');
      await field('value').press('Enter');
      await page.waitForTimeout(900);
      expect(
        'a number changes the page, as a number',
        (await meter.getAttribute('aria-valuenow')) === '42' &&
          (await propsOfNode(METER, 'n1'))?.value === 42,
        await propsOfNode(METER, 'n1'),
      );
      // A number field reports nothing for "-": that is not an empty field, so the prop stays
      await field('value').fill('');
      await field('value').pressSequentially('-');
      await field('value').press('Enter');
      await page.waitForTimeout(500);
      expect(
        'a number field that holds only a minus sign is not taken for an empty one',
        (await props.getByText('That is not a number').count()) === 1 &&
          (await propsOfNode(METER, 'n1'))?.value === 42,
        await propsOfNode(METER, 'n1'),
      );
      await field('value').fill('');
      await field('value').press('Enter');
      await page.waitForTimeout(900);
      expect(
        'an empty number field takes the prop off',
        (await meter.getAttribute('aria-valuenow')) === '0' &&
          (await propsOfNode(METER, 'n1'))?.value === undefined,
        await propsOfNode(METER, 'n1'),
      );
      await field('mode').selectOption({ label: 'c' });
      await page.waitForTimeout(900);
      expect('a select of text', (await meter.getAttribute('data-mode')) === 'c');
      expect(
        'a mapped arg is shown, not edited',
        (await props.getByText(/maps this arg/).count()) === 1 &&
          (await field('tone').getAttribute('readonly')) !== null &&
          (await props.getByRole('button', { name: 'Reset tone' }).count()) === 0,
      );

      // Save and reload give the same page
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await page.waitForTimeout(4000);
      expect('the save says so', (await panel.getByText('Saved to the story file').count()) === 1);
      await page.reload();
      await frame.locator('#storybook-root [role="meter"]').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      expect(
        'the saved page is the page',
        (await meter.getAttribute('data-mode')) === 'c' &&
          (await meter.getAttribute('aria-valuenow')) === '0' &&
          (await draftOf(METER)) === null,
        [await meter.getAttribute('data-mode'), await draftOf(METER)],
      );

      // (5) Forged events: an answer nobody asked for, and a request for something that is no story
      await editorTab();
      await editMode(true);
      await select(meter);
      await field('value').waitFor({ timeout: 10000 });
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__answers = [];
        channel.on('story-editor/design-props-described', (a) => window.__answers.push(a));
        for (const specs of [
          [{ name: 'evil', kind: 'text' }],
          'text',
          null,
          [{ name: '__proto__', kind: 'text' }],
        ]) {
          channel.emit('story-editor/design-props-described', {
            requestId: 'nobody-asked',
            ok: true,
            specs,
          });
        }
        for (const story of ['__proto__', 'not a story', '../x', '']) {
          channel.emit('story-editor/design-props', { requestId: `r-${story}`, story });
        }
      });
      await page.waitForTimeout(1500);
      const answers = await page.evaluate(() => window.__answers);
      expect(
        'a story id that is not one is refused by the preview',
        answers.filter((a) => a.ok === false && a.error === 'Not a story id').length === 4,
        answers.map((a) => [a.requestId, a.ok, a.error]),
      );
      expect(
        'an answer nobody asked for adds no row',
        !(await rowNames()).includes('evil'),
        await rowNames(),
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
