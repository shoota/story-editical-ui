// Rewrites a story file (the save step). After running, restore it with
// `git checkout -- examples/react-vite/src/components/ProfileCard.stories.tsx`
async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const base = 'http://127.0.0.1:6006/?path=/story/';
  const chips = () =>
    panel.getByRole('list', { name: 'Element classes' }).getByRole('listitem').allTextContents();
  const classAttr = (sel) =>
    frame
      .locator(sel)
      .first()
      .evaluate((e) => e.getAttribute('class'));
  const classes = (sel) =>
    frame
      .locator(sel)
      .first()
      .evaluate((e) => [...e.classList].sort());
  const css = (sel, prop) =>
    frame
      .locator(sel)
      .first()
      .evaluate((e, p) => getComputedStyle(e)[p], prop);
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
  const add = async (name, search = name) => {
    await panel.getByRole('button', { name: 'Add a class' }).click();
    await page.getByRole('textbox', { name: 'Search classes' }).fill(search);
    await page
      .getByRole('option', { name: new RegExp(name) })
      .first()
      .click();
    await page.waitForTimeout(500);
  };
  const undo = async (n) => {
    for (let i = 0; i < n; i++) {
      await panel.getByRole('button', { name: 'Undo', exact: true }).click();
      await page.waitForTimeout(350);
    }
  };

  await page.setViewportSize({ width: 1440, height: 1000 });

  // (1) The Button story: add and remove classes; the canvas follows
  await page.goto(base + 'example-button--primary', { timeout: 60000 });
  await page.evaluate(() => sessionStorage.clear());
  await open('example-button--primary', '.button');
  out.originalAttr = await classAttr('.button');
  const btn = '#storybook-root > button';
  const bgBefore = await css('.button', 'backgroundColor');
  await tool.click();
  await page.waitForTimeout(400);
  await click('.button');
  out.chipsAtStart = await chips();

  await panel.getByRole('button', { name: 'Add a class' }).click();
  out.moreThanShown = await page.getByText(/Showing \d+ of \d+/).textContent();
  const optionNames = () => page.getByRole('option').locator('.name').allTextContents();
  await page.getByRole('textbox', { name: 'Search classes' }).fill('u-');
  const utilities = await optionNames();
  await page.getByRole('textbox', { name: 'Search classes' }).fill('sm');
  const small = await optionNames();
  await page.getByRole('textbox', { name: 'Search classes' }).fill('w-1');
  const half = await optionNames();
  out.listed = {
    utilities: utilities.filter((n) => n.startsWith('u-')).length,
    // `.sm\\:hidden` and `.w-1\\/2` need escapes: they are counted, never read as `sm` or `w-1`
    escapedMisread: [...small, ...half].filter((n) => n === 'sm' || n === 'w-1' || n === 'hidden')
      .length,
    skippedNote: await page.getByText(/need CSS escapes/).textContent(),
  };
  await page.getByRole('textbox', { name: 'Search classes' }).fill('theme');
  out.containerNote = await page.getByRole('option', { name: /theme-contrast/ }).textContent();
  await page.getByRole('textbox', { name: 'Search classes' }).fill('button-wide');
  const wide = page.getByRole('option', { name: /button-wide/ });
  out.wideTooltip = await wide.getAttribute('title');
  await page.keyboard.press('Escape');

  await add('u-uppercase', 'uppercase');
  out.afterAdd = {
    chips: await chips(),
    classes: await classes(btn),
    transform: await css(btn, 'textTransform'),
  };
  await panel.getByRole('button', { name: 'Remove class button-primary' }).click();
  await page.waitForTimeout(500);
  out.afterRemove = {
    chips: await chips(),
    classes: await classes(btn),
    bgChanged: (await css(btn, 'backgroundColor')) !== bgBefore,
  };
  await panel.getByRole('button', { name: 'Remove class button' }).click();
  await page.waitForTimeout(500);
  out.afterRemoveBase = await classes(btn);

  // (2) A re-render that rewrites className: the edits are applied again on the new value
  await page.evaluate(() =>
    window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', {
      storyId: 'example-button--primary',
      updatedArgs: { variant: 'secondary' },
    }),
  );
  await page.waitForTimeout(1200);
  out.afterRerender = { classes: await classes(btn), chips: await chips() };

  // (3) Undo puts back what the component rendered, exactly
  await undo(3);
  out.afterUndo = { attr: await classAttr(btn), chips: await chips() };
  await panel.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.waitForTimeout(400);
  out.afterRedo = await classes(btn);

  // (3b) Page code changes classes on top of the GUI's (classList.add, as a toggle would):
  // undo takes away only what the GUI added and leaves the page's own change alone
  await frame.locator(btn).evaluate((e) => e.classList.add('open'));
  await page.waitForTimeout(500);
  out.afterPageAdd = await classes(btn);
  await undo(1);
  out.afterUndoWithPageClass = await classes(btn);

  // (4) An element that has no class attribute: undo removes the attribute again
  await open('example-profilecard--default', '.card');
  await tool.click();
  await page.waitForTimeout(400);
  await panel
    .getByRole('tree', { name: 'Layers' })
    .getByRole('treeitem', { name: /^div$|^div / })
    .first()
    .click();
  await page.waitForTimeout(500);
  const noClass = '.card-header > div:nth-of-type(2)';
  out.noClassBefore = await frame.locator(noClass).evaluate((e) => e.hasAttribute('class'));
  out.noClassChips = await chips();
  await add('u-col', 'u-col');
  out.noClassAfterAdd = await classAttr(noClass);
  await undo(1);
  out.noClassAfterUndo = await frame.locator(noClass).evaluate((e) => e.hasAttribute('class'));

  // (5) Save, then reload without a draft: the classes come from the story file
  await click('.card-name');
  await add('u-uppercase', 'uppercase');
  await panel.getByRole('button', { name: 'Remove class card-name' }).click();
  await page.waitForTimeout(500);
  out.beforeSave = await classes('.card h2');
  await panel.getByRole('button', { name: 'Save to this story' }).click();
  await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.afterReload = {
    classes: await classes('.card h2'),
    transform: await css('.card h2', 'textTransform'),
  };

  // (5b) Something that keeps writing the class back cannot make the editor fight with it forever:
  // the page must stay responsive, and the last word is the other party's
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  await tool.click();
  await page.waitForTimeout(400);
  await click('.card h2');
  await frame.locator('.card h2').evaluate((e) => {
    new MutationObserver(() => {
      if (e.getAttribute('class') !== 'rival') e.setAttribute('class', 'rival');
    }).observe(e, { attributes: true, attributeFilter: ['class'] });
  });
  await add('u-muted', 'u-muted');
  out.afterRival = {
    responsive: await page.evaluate(() => 1),
    attr: await classAttr('.card h2'),
  };

  // (5c) Forged events from the preview cannot break the panel, with or without a selection
  await page.evaluate(() => {
    const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
    const target = { selector: '> article:nth-of-type(1)', tag: 'article', label: 'x' };
    // A selection with no classes list, and one with the wrong kind of thing in it
    channel.emit('story-editor/element-selected', { ...target, sources: [], html: '', text: '', style: {} });
    channel.emit('story-editor/element-selected', { ...target, classes: 5, sources: [], html: '', text: '', style: {} });
    // An edit whose target carries data that does not belong to a target
    channel.emit('story-editor/commit-edit', {
      storyId: 'example-profilecard--default',
      target: { ...target, classes: { add: 5, remove: 'x' }, style: { color: 'red' } },
      patch: { hidden: true },
    });
  });
  await page.waitForTimeout(800);
  out.afterForgedEvents = {
    panelAlive: await panel.getByRole('button', { name: 'Save to this story' }).isVisible(),
    errorBoundary: await page.getByText('This addon has errors').count(),
  };
  await page.evaluate(() => sessionStorage.clear());

  // (6) A forged draft: a bad name must not stop the rest from applying, and nothing throws
  await page.evaluate(() => {
    const id = 'example-profilecard--default';
    sessionStorage.setItem(
      'story-editor:drafts',
      JSON.stringify({
        [id]: [
          {
            selector: '> article:nth-of-type(1)',
            tag: 'article',
            label: 'x',
            classes: { add: ['ok-class', 'a b', 'x"y', '<b>', ''], remove: [5, null, 'card'] },
          },
          {
            selector: '> article:nth-of-type(1) > header:nth-of-type(1)',
            tag: 'header',
            label: 'h',
            style: { color: 'rgb(255, 0, 0)' },
          },
          {
            selector: '> article:nth-of-type(1) > p:nth-of-type(1)',
            tag: 'p',
            label: 'p',
            classes: 'not-an-object',
          },
        ],
      }),
    );
  });
  await page.reload();
  await frame.locator('.card, article').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.forged = {
    article: await frame
      .locator('article')
      .first()
      .evaluate((e) => [...e.classList].sort()),
    headerColor: await css('.card-header', 'color'),
  };

  // The forged draft would otherwise stay in this tab's sessionStorage and break the next flow
  await page.evaluate(() => sessionStorage.clear());
  out.consoleErrors = errors;
  return out;
}
