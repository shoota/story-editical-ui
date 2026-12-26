// Needs `features: { tokens: false, classes: false, design: false, args: false, bogus: true }` in the addon options of examples/react-vite/.storybook/main.ts
// (and a dev server restart). Checks that a feature that is switched off does no work: no picker,
// and the preview never sends a catalog, even while another addon's tab is the one that is open.
// Does not write story files.
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });

  await page.setViewportSize({ width: 1440, height: 1000 });

  // (1) Another addon's tab is open: listen for catalogs, then change the page's stylesheets
  await page.goto(
    'http://127.0.0.1:6006/?path=/story/example-profilecard--default&addonPanel=storybook/controls/panel',
    { timeout: 60000 },
  );
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(3000); // The server's answer (5 s at most) has been waited for below
  await page.evaluate(() => {
    window.__catalogs = 0;
    window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/tokens', () => window.__catalogs++);
    window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/classes', () => window.__catalogs++);
  });
  await page.evaluate(() => {
    const win = document.querySelector('#storybook-preview-iframe').contentWindow;
    const style = win.document.createElement('style');
    style.textContent = ':root { --late-token: 1px; }';
    win.document.head.append(style);
  });
  await page.waitForTimeout(6000);
  out.catalogsWhileOtherTabOpen = await page.evaluate(() => window.__catalogs);

  // (2) The Story Editor tab: no picker next to any field
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  await tool.click();
  await page.waitForTimeout(400);
  const b = await frame.locator('.card').boundingBox();
  await page.mouse.click(b.x + 4, b.y + 4);
  await page.waitForTimeout(800);
  out.fieldsShown = await panel
    .getByRole('textbox', { name: 'background-color', exact: true })
    .count();
  out.pickerButtons = await panel.getByRole('button', { name: /choose a token/ }).count();
  out.classEditor = {
    list: await panel.getByRole('list', { name: 'Element classes' }).count(),
    addButton: await panel.getByRole('button', { name: 'Add a class' }).count(),
  };
  await frame
    .locator('style')
    .first()
    .evaluate((s) => {
      const style = s.ownerDocument.createElement('style');
      style.textContent = ':root { --later-token: 2px; }';
      s.ownerDocument.head.append(style);
    });
  await page.waitForTimeout(1500);
  out.catalogsAfterEditing = await page.evaluate(() => window.__catalogs);

  // (3) Design pages off: no section, no New screen, the server refuses to write a document or a
  // screen, and a page that is already saved still renders
  await page.goto('http://127.0.0.1:6006/?path=/story/screens-welcome--default', {
    timeout: 60000,
  });
  await frame.locator('#storybook-root h2').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(3000);
  const tab = page.getByRole('tab', { name: 'Story Editor' });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await page.waitForTimeout(500);
  out.design = {
    section: await panel.getByRole('heading', { name: 'Design page' }).count(),
    newScreen: await panel.getByRole('button', { name: 'New screen' }).count(),
    palette: await panel.getByRole('textbox', { name: 'Filter components' }).count(),
    renders: await frame
      .locator('#storybook-root')
      .evaluate((e) =>
        [...e.querySelectorAll('[data-se-node]')].map((x) => x.getAttribute('data-se-node')),
      ),
    answers: await frame.locator('body').evaluate(async () => {
      const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
      const answers = [];
      channel.on('story-editor/response', (r) => answers.push(r));
      channel.emit('story-editor/new-screen-request', {
        requestId: 'a',
        importPath: './src/screens/Welcome.stories.tsx',
        name: 'ShouldNotExist',
      });
      channel.emit('story-editor/save-request', {
        requestId: 'b',
        storyId: 'screens-welcome--default',
        importPath: './src/screens/Welcome.stories.tsx',
        overrides: [],
        design: { version: 1, nodes: [] },
      });
      await new Promise((r) => setTimeout(r, 2000));
      return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
    }),
  };
  // Delete on the element of a node hides it (an override) rather than taking the node out of
  // the page, which could not be saved with the feature off
  await page.evaluate(() => {
    window.__propsAsked = 0;
    window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/design-props', () => window.__propsAsked++);
  });
  await tool.click();
  await page.waitForTimeout(500);
  const box = await frame.locator('#storybook-root > div > button').first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(600);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(500);
  out.deleteWithDesignOff = await page.evaluate(() => {
    const draft = JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? '{}')[
      'screens-welcome--default'
    ];
    return {
      selectors: draft?.overrides?.map((o) => o.selector),
      hidden: draft?.overrides?.map((o) => o.hidden),
      children: draft?.design?.nodes?.[0]?.children?.length,
    };
  });
  // The props inspector is part of design pages: with them off it is not there and asks nothing
  out.propsInspectorWithDesignOff = {
    asked: await page.evaluate(() => window.__propsAsked),
    group: await panel.getByRole('group', { name: 'Props' }).count(),
  };
  // Exporting a page as a component is part of design pages: with them off the button is not there
  // and the server refuses the request (the HTML of any story can still be copied)
  out.exportWithDesignOff = {
    component: await panel.getByRole('button', { name: 'Copy as component' }).count(),
    html: await panel.getByRole('button', { name: 'Copy as HTML' }).count(),
    forged: await frame.locator('body').evaluate(async () => {
      const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
      const answers = [];
      channel.on('story-editor/response', (r) => answers.push(r));
      channel.emit('story-editor/export-imports-request', {
        requestId: 'e',
        target: './src/screens/Welcome.stories.tsx',
        stories: [
          { storyId: 'example-button--primary', importPath: './src/components/Button.stories.tsx' },
        ],
      });
      await new Promise((r) => setTimeout(r, 1500));
      return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
    }),
  };
  out.nodeStillInPage = await frame
    .locator('[data-se-node="n5"]')
    .evaluate((e) => getComputedStyle(e).display);

  // (4) Structure operations are off with the rest: no tools in the panel, and neither a drag on
  // the canvas nor a forged move changes the document
  out.structureTools = {
    layers: await panel.getByRole('tree', { name: 'Page layers' }).count(),
    duplicate: await panel.getByRole('button', { name: /^Duplicate (?!and add)/ }).count(),
    autoLayout: await panel.getByRole('group', { name: 'Auto layout' }).count(),
  };
  const drafts = () => page.evaluate(() => sessionStorage.getItem('story-editor:drafts'));
  const beforeMoves = await drafts();
  const heading = await frame.locator('#storybook-root h2').first().boundingBox();
  const card = await frame.locator('#storybook-root article').first().boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2 + 12, card.y + card.height / 2 - 12, { steps: 3 });
  await page.mouse.move(heading.x + heading.width / 2, heading.y + 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  out.dragWithDesignOff = (await drafts()) === beforeMoves;
  await frame.locator('body').evaluate(() => {
    window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/design-move', {
      storyId: 'screens-welcome--default',
      id: 'n4',
      target: 'n2',
      position: 'before',
    });
  });
  await page.waitForTimeout(800);
  out.forgedMoveWithDesignOff = (await drafts()) === beforeMoves;
  await page.evaluate(() => sessionStorage.clear());

  // (5) Args off: a text that is an arg's value stays an override of the element, no arg is set,
  // and the server refuses to write args whoever asks
  await page.goto('http://127.0.0.1:6006/?path=/story/example-button--primary', { timeout: 60000 });
  await frame.locator('#storybook-root button').waitFor({ timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  await page.waitForTimeout(400);
  await tool.click();
  await page.waitForTimeout(500);
  await frame.locator('#storybook-root button').dblclick();
  await page.waitForTimeout(500);
  await page.keyboard.press('Meta+a');
  await page.keyboard.type('Buy now');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  out.argsOff = await page.evaluate(() => {
    const draft = JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? '{}')[
      'example-button--primary'
    ];
    return { overrides: draft?.overrides?.length, args: draft?.args ?? null, url: location.search };
  });
  out.argsOff.canvas = await frame.locator('#storybook-root button').innerText();
  out.argsOff.answers = await frame.locator('body').evaluate(async () => {
    const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
    const answers = [];
    channel.on('story-editor/response', (r) => answers.push(r));
    const importPath = './src/components/Button.stories.tsx';
    channel.emit('story-editor/save-request', {
      requestId: 'c',
      storyId: 'example-button--primary',
      importPath,
      overrides: [],
      args: { children: 'Forged' },
    });
    channel.emit('story-editor/duplicate-request', {
      requestId: 'd',
      storyId: 'example-button--primary',
      importPath,
      newName: 'ShouldNotExist',
      args: { children: 'Forged' },
    });
    await new Promise((r) => setTimeout(r, 2000));
    return answers.map((a) => ({ id: a.requestId, ok: a.ok, error: a.error }));
  });
  await page.evaluate(() => sessionStorage.clear());
  out.consoleErrors = errors;
  return out;
}
