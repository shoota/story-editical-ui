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
    // `.sm\\:hidden` and `.w-1\\/2` need escapes: they are listed as `sm:hidden` and `w-1/2`, and
    // never read as `sm`, `w-1` or `hidden`
    escapedMisread: [...small, ...half].filter((n) => n === 'sm' || n === 'w-1' || n === 'hidden')
      .length,
    escapedListed: ['sm:hidden', 'w-1/2'].every((n) => [...small, ...half].includes(n)),
    // `.u-no\\22 name` decodes to a name with a quote in it: counted, never listed
    skippedNote: await page.getByText(/have characters that cannot be used here/).textContent(),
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

  // (5c) Forged events sent from inside the preview (where story code runs) reach the manager and
  // cannot break the panel. Receipt is checked: the forged label shows up, and the forged edit
  // lands in the draft with only the fields of a target
  const inPreview = (fn, arg) =>
    page.evaluate(
      ([src, a]) => {
        const win = document.querySelector('#storybook-preview-iframe').contentWindow;
        return win.eval(`(${src})`)(a);
      },
      [fn.toString(), arg],
    );
  const forgedTarget = '> article:nth-of-type(1)';
  // A real selection, captured as the manager receives it; the forged ones are copies of it
  await page.evaluate(() => {
    window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/element-selected', (info) => {
      if (info) window.__lastInfo = info;
    });
  });
  await click('.card-role');
  const real = await page.evaluate(() => window.__lastInfo);
  const forgeSelection = (change) =>
    inPreview(
      (info) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/element-selected', info),
      change,
    );
  const { classes: _dropped, ...withoutList } = real;
  await forgeSelection({ ...withoutList, label: 'forged one' });
  await page.waitForTimeout(500);
  out.forgedNoList = {
    shown: (await panel.locator('strong').first().textContent()).includes('forged one'),
    chips: await chips(),
  };
  await forgeSelection({ ...real, classes: 5, label: 'forged two' });
  await page.waitForTimeout(500);
  out.forgedWrongList = {
    shown: (await panel.locator('strong').first().textContent()).includes('forged two'),
    chips: await chips(),
  };
  await forgeSelection({
    ...real,
    classes: ['ok', 7, null, {}, 'x'.repeat(500)],
    label: 'forged four',
  });
  await page.waitForTimeout(500);
  out.forgedMixedList = {
    shown: (await panel.locator('strong').first().textContent()).includes('forged four'),
    chips: await chips(),
  };
  await inPreview(() => {
    const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
    const target = { selector: '> article:nth-of-type(1)', tag: 'article', label: 'forged three' };
    // An edit whose target carries data that does not belong to a target, and a patch that is not lists
    channel.emit('story-editor/commit-edit', {
      storyId: 'example-profilecard--default',
      target: { ...target, classes: { add: 5, remove: 'x' }, style: { color: 'red' } },
      patch: { hidden: true },
    });
    channel.emit('story-editor/commit-edit', {
      storyId: 'example-profilecard--default',
      target,
      patch: { classes: { add: 5, remove: 'x', forget: { length: 2 } } },
    });
  });
  await page.waitForTimeout(800);
  const draftEdit = await page.evaluate((selector) => {
    const drafts = JSON.parse(sessionStorage.getItem('story-editor:drafts') || '{}');
    return (drafts['example-profilecard--default']?.overrides ?? []).find((o) => o.selector === selector);
  }, forgedTarget);
  out.afterForgedEvents = {
    draftKeys: draftEdit ? Object.keys(draftEdit).sort() : null,
    panelAlive: await panel.getByRole('button', { name: 'Save to this story' }).isVisible(),
    errorBoundary: await page.getByText('This addon has errors').count(),
  };
  await page.evaluate(() => sessionStorage.clear());

  // (6) A forged draft. Bad class data of every shape sits on elements of its own; after the
  // reload each one is selected, so the editor renders with it, and one chip is clicked
  const fifty = Array.from({ length: 50 }, (_, i) => `c${String(i).padStart(2, '0')}`);
  await page.evaluate((names) => {
    const id = 'example-profilecard--default';
    const at = (path, extra) => ({
      selector: `> article:nth-of-type(1)${path}`,
      label: 'x',
      ...extra,
    });
    sessionStorage.setItem(
      'story-editor:drafts',
      JSON.stringify({
        [id]: [
          at('', {
            tag: 'article',
            classes: { add: ['ok-class', 'a b', 'x"y', '<b>', ''], remove: [5, null, 'card'] },
          }),
          at(' > header:nth-of-type(1)', {
            tag: 'header',
            style: { color: 'rgb(255, 0, 0)' },
            classes: { add: 5 },
          }),
          at(' > header:nth-of-type(1) > div:nth-of-type(2) > h2:nth-of-type(1)', {
            tag: 'h2',
            classes: 'not-an-object',
          }),
          at(' > p:nth-of-type(1)', { tag: 'p', classes: { add: names } }),
          at(' > ul:nth-of-type(1)', { tag: 'ul', classes: { remove: { includes: 1 } } }),
          at(' > footer:nth-of-type(1)', { tag: 'footer', classes: { add: [{}] } }),
        ],
      }),
    );
  }, fifty);
  await page.reload();
  await frame.locator('.card, article').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  out.forged = {
    article: await frame
      .locator('article')
      .first()
      .evaluate((e) => [...e.classList].sort()),
    headerColor: await css('.card-header', 'color'),
    bio: (await classes('.card-bio')).filter((n) => n.startsWith('c')).length,
  };

  // (6b) Select each element: the editor must render with whatever is stored, and still work
  await page.getByRole('tab', { name: 'Story Editor' }).click();
  await tool.click();
  await page.waitForTimeout(400);
  const tree = panel.getByRole('tree', { name: 'Layers' });
  const select = async (name) => {
    await tree.getByRole('treeitem', { name }).first().click();
    await page.waitForTimeout(500);
  };
  const shapes = {};
  for (const [key, name] of [
    ['header', /header\.card-header/],
    ['heading', /h2\.card-name/],
    ['list', /ul\.tags/],
    ['footer', /footer\.card-actions/],
  ]) {
    await select(name);
    shapes[key] = {
      chips: (await chips()).length,
      addEnabled: await panel.getByRole('button', { name: 'Add a class' }).isEnabled(),
    };
  }
  await select(/p\.card-bio/);
  shapes.bio = {
    chips: (await chips()).length,
    addDisabled: await panel.getByRole('button', { name: 'Add a class' }).isDisabled(),
    limitNote: await panel.getByText(/At most 50 added/).count(),
  };
  // Clicking × on a chip of an element whose stored data was bad goes through the whole patch path
  await select(/footer\.card-actions/);
  await panel.getByRole('button', { name: 'Remove class card-actions' }).click();
  await page.waitForTimeout(500);
  shapes.removedOnBad = !(await classes('footer')).includes('card-actions');
  out.shapes = shapes;
  out.errorBoundaryAfterSelect = await page.getByText('This addon has errors').count();
  await page.evaluate(() => sessionStorage.clear());

  // (7) Typing a name, and what the list offers or refuses. The Button story, from a clean draft
  await open('example-button--primary', '.button');
  await tool.click();
  await page.waitForTimeout(400);
  await click('.button');
  const heading = () => panel.getByRole('heading', { name: /Edits/ }).textContent();
  const draft = () =>
    page.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem('story-editor:drafts') || '{}')[
          'example-button--primary'
        ]?.overrides,
    );
  await panel.getByRole('button', { name: 'Add a class' }).click();
  const search = page.getByRole('textbox', { name: 'Search classes' });
  await search.fill('bad name');
  out.invalidTyped = {
    addRow: await page.getByRole('option', { name: /Add “/ }).count(),
    empty: await page.getByText('No matching class').count(),
  };
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  out.invalidTyped.draftAfterEnter = (await draft())?.length ?? 0;
  await search.fill('my-custom-class');
  out.typedRow = await page.getByRole('option', { name: /Add “my-custom-class”/ }).count();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  out.typedAdded = {
    chips: await chips(),
    classes: await classes('.button'),
    heading: await heading(),
  };
  // A class the component renders, taken away and then chosen again from the list, is put back:
  // no "+" chip, and nothing left to store for it
  await panel.getByRole('button', { name: 'Take away added class my-custom-class' }).click();
  await panel.getByRole('button', { name: 'Remove class button-primary' }).click();
  await page.waitForTimeout(400);
  out.removedOriginal = { heading: await heading(), chips: await chips() };
  await panel.getByRole('button', { name: 'Add a class' }).click();
  await search.fill('button-primary');
  await page
    .getByRole('option', { name: /^button-primary/ })
    .first()
    .click();
  await page.waitForTimeout(500);
  out.pickedAgain = {
    chips: await chips(),
    plusChips: (await chips()).filter((c) => c.startsWith('+')).length,
    heading: await heading(),
    draft: JSON.stringify(await draft()),
    classes: await classes('.button'),
  };

  await page.evaluate(() => sessionStorage.clear());
  out.consoleErrors = errors;
  return out;
}
