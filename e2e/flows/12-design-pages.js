// Design pages (M3). Writes story files. Before running:
//   cp e2e/fixtures/HostileTemp.stories.tsx examples/react-vite/src/screens/
// After running, remove what it made and restore what it changed:
//   rm examples/react-vite/src/screens/HostileTemp.stories.tsx examples/react-vite/src/screens/FlowTemp.stories.tsx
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
      const layers = () => panel.getByRole('tree', { name: 'Page layers' });
      const rows = () => layers().getByRole('treeitem').allInnerTexts();
      const draft = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const root = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      const stamps = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) =>
            [...e.querySelectorAll('[data-se-node]')].map(
              (x) => `${x.getAttribute('data-se-node')}:${x.localName}`,
            ),
          );
      const open = async (id, ready) => {
        await page.goto(base + id, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(300);
      };
      const click = async (sel) => {
        const b = await frame.locator(sel).first().boundingBox();
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(500);
      };
      const palette = async (filter, name) => {
        await panel.getByRole('textbox', { name: 'Filter components' }).fill(filter);
        await panel.getByRole('button', { name: `+ ${name}`, exact: true }).click();
        await page.waitForTimeout(700);
      };
      const undo = async () => {
        await panel.getByRole('button', { name: 'Undo', exact: true }).click();
        await page.waitForTimeout(400);
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(base + 'example-button--primary', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());

      // (1) The committed example page: rendered with no wrapper elements, and an ordinary story is not touched
      await open('screens-welcome--default', '#storybook-root h2');
      out.welcome = { stamps: await stamps(), layers: await rows() };
      expect(
        'welcome stamps',
        JSON.stringify(out.welcome.stamps) ===
          JSON.stringify(['n1:div', 'n2:h2', 'n4:article', 'n5:button', 'n7:button']),
        out.welcome.stamps,
      );
      expect(
        'welcome has the heading, the card and two buttons',
        (await frame.locator('#storybook-root > div > *').count()) === 4,
      );
      expect('layers listed', out.welcome.layers.length === 8, out.welcome.layers);
      // The project's own decorators run on a page: the example's theme decorator sets data-theme on <html>
      out.welcome.theme = await frame.locator('html').getAttribute('data-theme');
      expect(
        'project decorators wrap a design page',
        out.welcome.theme === 'light',
        out.welcome.theme,
      );
      await open('example-button--primary', '#storybook-root button');
      out.plain = { stamps: (await stamps()).length, html: await root() };
      expect(
        'plain story untouched',
        out.plain.stamps === 0 &&
          out.plain.html === '<button type="button" class="button button-primary">Button</button>',
        out.plain,
      );

      // (2) Selecting: a click on the canvas finds the node, and so does the layers list
      await open('screens-welcome--default', '#storybook-root h2');
      await tool.click();
      await page.waitForTimeout(400);
      await click('h2.card-name');
      const nameRow = layers().getByRole('treeitem').filter({ hasText: 'ProfileCard' });
      out.canvasSelect = await nameRow.getAttribute('aria-selected');
      expect(
        'canvas click selects the node of the card',
        out.canvasSelect === 'true',
        out.canvasSelect,
      );
      await layers()
        .getByRole('treeitem')
        .filter({ hasText: 'Page' })
        .getByRole('button')
        .first()
        .click();
      await page.waitForTimeout(500);
      out.pageSelect = await layers()
        .getByRole('treeitem')
        .filter({ hasText: 'Page' })
        .getAttribute('aria-selected');
      expect('layers click selects the node', out.pageSelect === 'true', out.pageSelect);
      expect(
        'insert target follows the selection',
        (await panel.getByText('New items go into Page').count()) === 1,
      );

      // (3) Insert into the selected container, then undo and redo
      const buttons = () => frame.locator('#storybook-root > div > button').count();
      const before = await buttons();
      await palette('Secondary', 'Secondary');
      out.afterInsert = {
        buttons: await buttons(),
        layers: (await rows()).length,
        edits: await panel.getByRole('heading', { name: /Edits/ }).innerText(),
      };
      expect(
        'inserted a button into the page',
        out.afterInsert.buttons === before + 1,
        out.afterInsert,
      );
      expect(
        'draft is marked unsaved',
        /Unsaved/.test(out.afterInsert.edits),
        out.afterInsert.edits,
      );
      expect('new node is stamped', (await stamps()).includes('n9:button'), await stamps());
      await undo();
      expect('undo removes it', (await buttons()) === before);
      await panel.getByRole('button', { name: 'Redo', exact: true }).click();
      await page.waitForTimeout(400);
      expect('redo puts it back', (await buttons()) === before + 1);
      await undo();

      // (3b) Delete on a node's own element takes the node out of the page (not just hides it), and undo puts it back
      await click('#storybook-root > div > button.button-secondary');
      await page.keyboard.press('Delete');
      await page.waitForTimeout(500);
      const dNode = (await draft())?.['screens-welcome--default'];
      out.deleteKey = {
        stamps: await stamps(),
        overrides: dNode?.overrides?.length,
        children: dNode?.design?.nodes?.[0]?.children?.length,
        selectedRows: await layers().locator('[aria-selected="true"]').count(),
      };
      expect(
        'the selection goes with the node it was on',
        out.deleteKey.selectedRows === 0,
        out.deleteKey,
      );
      expect(
        'Delete on a node element removes the node',
        !out.deleteKey.stamps.includes('n7:button') &&
          out.deleteKey.overrides === 0 &&
          out.deleteKey.children === 3,
        out.deleteKey,
      );
      await undo();
      expect('undo puts the node back', (await stamps()).includes('n7:button'));

      // (3c) A copied component cannot be pasted into a design page (it would be written and never shown)
      await click('#storybook-root > div > button.button-primary');
      await panel.getByRole('button', { name: 'Copy component' }).click();
      await page.waitForTimeout(300);
      await panel.getByRole('button', { name: 'Paste into this story' }).click();
      await page.waitForTimeout(800);
      out.paste = await panel.getByText(/cannot take a pasted component/).count();
      expect('paste into a design page is refused', out.paste === 1, out.paste);

      // (4) An edit to an element inside a component stays on that element when an earlier node goes away
      await click('h2.card-name');
      await page.keyboard.press('Delete');
      await page.waitForTimeout(500);
      const d1 = await draft();
      out.anchored = d1?.['screens-welcome--default']?.overrides?.map((o) => o.selector);
      expect(
        'override is anchored to the card node',
        out.anchored?.length === 1 && /^\[data-se-node="n4"\] > /.test(out.anchored[0]),
        out.anchored,
      );
      expect(
        'the name is hidden',
        (await frame.locator('h2.card-name').evaluate((e) => getComputedStyle(e).display)) ===
          'none',
      );
      await layers()
        .getByRole('treeitem')
        .filter({ hasText: /^h2 element/ })
        .getByRole('button', { name: /Delete/ })
        .click();
      await page.waitForTimeout(600);
      out.afterEarlierDelete = {
        headings: await frame.locator('#storybook-root > div > h2').count(),
        nameDisplay: await frame
          .locator('h2.card-name')
          .evaluate((e) => getComputedStyle(e).display),
      };
      expect('the heading is gone', out.afterEarlierDelete.headings === 0, out.afterEarlierDelete);
      expect(
        'the hidden name is still the card name',
        out.afterEarlierDelete.nameDisplay === 'none',
        out.afterEarlierDelete,
      );
      const buttonsStyled = await frame
        .locator('#storybook-root > div > button')
        .evaluate((els) => els.map((e) => getComputedStyle(e).display))
        .catch(() => null);
      expect(
        'the buttons were not hidden by a shifted selector',
        JSON.stringify(buttonsStyled) === JSON.stringify(['inline-flex', 'inline-flex']) ||
          (buttonsStyled ?? []).every((v) => v !== 'none'),
        buttonsStyled,
      );
      await undo();
      expect(
        'undo brings the heading back',
        (await frame.locator('#storybook-root > div > h2').count()) === 1,
      );
      expect(
        'and the override with it',
        (await frame.locator('h2.card-name').evaluate((e) => getComputedStyle(e).display)) ===
          'none',
      );
      // Deleting the card takes its overrides with it, and undo gives both back
      await layers()
        .getByRole('treeitem')
        .filter({ hasText: 'ProfileCard' })
        .getByRole('button', { name: /Delete/ })
        .click();
      await page.waitForTimeout(600);
      const d2 = await draft();
      out.afterCardDelete = {
        overrides: d2?.['screens-welcome--default']?.overrides?.length,
        article: await frame.locator('article.card').count(),
      };
      expect(
        'card and its overrides are gone',
        out.afterCardDelete.overrides === 0 && out.afterCardDelete.article === 0,
        out.afterCardDelete,
      );
      await undo();
      const d3 = await draft();
      expect(
        'undo restores the card and its override',
        (await frame.locator('article.card').count()) === 1 &&
          d3?.['screens-welcome--default']?.overrides?.length === 1,
      );
      await panel.getByRole('button', { name: 'Discard unsaved' }).click();
      await page.waitForTimeout(500);
      expect(
        'discard returns to the saved page',
        JSON.stringify(await stamps()) === JSON.stringify(out.welcome.stamps),
      );
      await tool.click();

      // (4b) A name whose story id is taken is refused, also when the new file would be in another directory
      await open('example-button--primary', '#storybook-root button');
      await panel.getByRole('textbox', { name: 'Name of the new screen' }).fill('Welcome');
      await panel.getByRole('button', { name: 'New screen' }).click();
      await page.waitForTimeout(800);
      out.idTaken = {
        message: await panel.getByText(/exists already/).count(),
        url: page.url().split('?')[1],
      };
      expect(
        'a taken id is refused',
        out.idTaken.message === 1 && /example-button--primary/.test(out.idTaken.url),
        out.idTaken,
      );
      await open('screens-welcome--default', '#storybook-root h2');
      await tool.click();
      await page.waitForTimeout(400);

      // (5) New screen: the file is written next to this one, the page starts empty, three components go in, and it survives a reload
      await panel.getByRole('textbox', { name: 'Name of the new screen' }).fill('FlowTemp');
      await panel.getByRole('button', { name: 'New screen' }).click();
      await frame.locator('#storybook-root').waitFor({ timeout: 30000 });
      await page.waitForFunction(
        () => location.search.includes('screens-flowtemp--default'),
        null,
        {
          timeout: 30000,
        },
      );
      await page.waitForTimeout(1500);
      out.newScreen = {
        url: page.url().split('?')[1],
        html: await root(),
        layers: await rows().catch(() => null),
      };
      expect(
        'opened the new screen',
        /screens-flowtemp--default/.test(out.newScreen.url),
        out.newScreen.url,
      );
      expect('it starts empty', out.newScreen.html === '', out.newScreen.html);
      if (
        (await page.getByRole('tab', { name: 'Story Editor' }).getAttribute('aria-selected')) !==
        'true'
      )
        await page.getByRole('tab', { name: 'Story Editor' }).click();
      await panel.getByRole('button', { name: '+ Heading' }).click();
      await page.waitForTimeout(500);
      await palette('ProfileCard', 'Default');
      await palette('Example/Button', 'Primary');
      await palette('Example/Button', 'Secondary');
      out.built = { stamps: await stamps(), layers: await rows() };
      expect(
        'three components and a heading',
        out.built.stamps.length === 4 && (await frame.locator('#storybook-root > *').count()) === 4,
        out.built.stamps,
      );
      // The text of a button that Button's story gave as `children` became a text node of its own
      expect(
        'button text is a node',
        out.built.layers.some((r) => /"Button" text/.test(r)),
        out.built.layers,
      );
      const beforeSave = await root();
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(2500);
      expect(
        'saved page is shown without a draft',
        Object.keys((await draft()) ?? {}).length === 0,
        await draft(),
      );
      await page.evaluate(() => sessionStorage.clear());
      await open('screens-flowtemp--default', '#storybook-root > *');
      const afterReload = await root();
      out.identicalAfterReload = afterReload === beforeSave;
      expect('page identical after a draft-free reload', out.identicalAfterReload, {
        beforeSave: beforeSave.slice(0, 300),
        afterReload: afterReload.slice(0, 300),
      });
      // Edits made with the token, class and style editors on elements of the page (the first button's
      // own element, an element inside the card), then a new node, saved together: all of it survives
      await tool.click();
      await page.waitForTimeout(500);
      await click('h2.card-name');
      await page.keyboard.press('Delete');
      await page.waitForTimeout(400);
      await click('#storybook-root > button.button-primary');
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await page.getByRole('textbox', { name: 'Search classes' }).fill('u-uppercase');
      await page
        .getByRole('option', { name: /u-uppercase/ })
        .first()
        .click();
      await page.waitForTimeout(500);
      const width = panel.getByRole('textbox', { name: 'width', exact: true });
      await width.fill('200');
      await width.blur();
      await page.waitForTimeout(500);
      // With a component selected, an insert goes to the end of the page, not into the component
      await panel.getByRole('button', { name: '+ Divider' }).click();
      await page.waitForTimeout(500);
      const draftNow = (await draft())?.['screens-flowtemp--default'];
      out.editorsDraft = {
        selectors: draftNow?.overrides?.map((o) => o.selector),
        nodes: draftNow?.design?.nodes?.map(
          (n) => `${n.id}:${n.kind === 'element' ? n.tag : n.kind}`,
        ),
      };
      expect(
        'the node element has its own override, and the divider went to the end of the page',
        out.editorsDraft.selectors?.includes('[data-se-node="n4"]') &&
          out.editorsDraft.nodes?.at(-1)?.endsWith(':hr') &&
          out.editorsDraft.nodes.length === 5,
        out.editorsDraft,
      );
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(2500);
      await page.evaluate(() => sessionStorage.clear());
      await open('screens-flowtemp--default', '#storybook-root > *');
      out.afterEditorsSave = await frame.locator('#storybook-root').evaluate((root) => {
        const first = root.querySelector(':scope > button.button-primary');
        return {
          stamps: [...root.querySelectorAll('[data-se-node]')].length,
          classes: first && [...first.classList].sort(),
          width: first && getComputedStyle(first).width,
          dividers: root.querySelectorAll(':scope > hr').length,
          dividerInsideButton: root.querySelectorAll('button hr').length,
          nameDisplay: getComputedStyle(root.querySelector('h2.card-name')).display,
        };
      });
      expect(
        'class, style, hidden and the new node all survive a save and a reload',
        out.afterEditorsSave.stamps === 5 &&
          out.afterEditorsSave.classes?.includes('u-uppercase') &&
          out.afterEditorsSave.width === '200px' &&
          out.afterEditorsSave.dividers === 1 &&
          out.afterEditorsSave.dividerInsideButton === 0 &&
          out.afterEditorsSave.nameDisplay === 'none',
        out.afterEditorsSave,
      );
      await tool.click();

      // (6) Hostile documents. As a request to the server, from inside the preview
      const forged = await frame.locator('body').evaluate(async () => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = [];
        channel.on('story-editor/response', (r) => answers.push(r));
        const send = (design, id) =>
          channel.emit('story-editor/save-request', {
            requestId: id,
            storyId: 'screens-flowtemp--default',
            importPath: './src/screens/FlowTemp.stories.tsx',
            overrides: [],
            design,
          });
        send({ version: 1, nodes: [{ id: 'n1', kind: 'element', tag: 'script' }] }, 'a');
        send(
          {
            version: 1,
            nodes: [
              {
                id: 'n1',
                kind: 'element',
                tag: 'img',
                attrs: { src: 'x', onerror: 'window.__pwned=1' },
              },
            ],
          },
          'b',
        );
        send(
          {
            version: 1,
            nodes: [
              {
                id: 'n1',
                kind: 'component',
                story: 'a--b',
                props: { dangerouslySetInnerHTML: { __html: 'x' } },
              },
            ],
          },
          'c',
        );
        channel.emit('story-editor/new-screen-request', {
          requestId: 'd',
          importPath: './src/screens/FlowTemp.stories.tsx',
          name: '../Evil',
        });
        channel.emit('story-editor/new-screen-request', {
          requestId: 'e',
          importPath: './src/screens/FlowTemp.stories.tsx',
          name: 'FlowTemp',
        });
        channel.emit('story-editor/new-screen-request', {
          requestId: 'f',
          importPath: '../../../etc/passwd',
          name: 'Okay',
        });
        await new Promise((r) => setTimeout(r, 2500));
        return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
      });
      out.forged = forged;
      expect(
        'every forged request is refused',
        forged.length === 6 && forged.every((a) => a.ok === false),
        forged,
      );
      const afterForged = await (async () => {
        await open('screens-flowtemp--default', '#storybook-root > *');
        return root();
      })();
      expect('nothing was written by them', (await stamps()).length === 5, await stamps());

      // As a draft in sessionStorage: the document is dropped, the saved page stays
      await page.evaluate(() => {
        sessionStorage.setItem(
          'story-editor:drafts',
          JSON.stringify({
            'screens-flowtemp--default': {
              overrides: [],
              design: {
                version: 1,
                nodes: [
                  {
                    id: 'n1',
                    kind: 'element',
                    tag: 'img',
                    attrs: { src: 'x', onerror: 'window.__pwned=1' },
                  },
                ],
              },
            },
          }),
        );
      });
      await open('screens-flowtemp--default', '#storybook-root > *');
      out.hostileDraft = {
        stamps: (await stamps()).length,
        pwned: await frame.locator('body').evaluate(() => window.__pwned ?? null),
      };
      expect(
        'hostile draft ignored, saved page shown',
        out.hostileDraft.stamps === 5 && out.hostileDraft.pwned === null,
        out.hostileDraft,
      );
      await page.evaluate(() => sessionStorage.clear());

      // As the saved parameter of a story file
      out.hostileStories = {};
      for (const name of [
        'script-tag',
        'image-handler',
        'javascript-link',
        'handler-prop',
        'html-prop',
        'style-field',
        'prototype-key',
        'same-id-twice',
        'not-a-document',
        'arg-name-prototype',
        'bind-handler',
        'bind-html',
        'bind-prototype',
      ]) {
        await page.goto(
          `http://127.0.0.1:6006/iframe.html?id=screens-hostiletemp--${name}&viewMode=story`,
          { timeout: 60000 },
        );
        await page.locator('#storybook-root [role="alert"]').waitFor({ timeout: 30000 });
        await page.waitForTimeout(400);
        out.hostileStories[name] = await page.evaluate(() => ({
          alert: document.querySelector('#storybook-root [role="alert"]').textContent.slice(0, 110),
          scripts: document.querySelectorAll('#storybook-root script').length,
          handlers: document.querySelectorAll(
            '#storybook-root [onerror], #storybook-root [onclick]',
          ).length,
          pwned: window.__pwned ?? null,
          polluted: {}.polluted ?? null,
        }));
        const r = out.hostileStories[name];
        expect(
          `hostile story ${name} refused`,
          /not valid/.test(r.alert) &&
            r.scripts === 0 &&
            r.handlers === 0 &&
            r.pwned === null &&
            r.polluted === null,
          r,
        );
      }

      await page.evaluate(() => sessionStorage.clear());
      out.consoleErrors = errors.filter((e) => !/Failed to load resource|favicon/.test(e));
      expect('no console errors', out.consoleErrors.length === 0, out.consoleErrors);
    })();
  } catch (error) {
    out.crash = String(error).slice(0, 600);
  }
  return out;
}
