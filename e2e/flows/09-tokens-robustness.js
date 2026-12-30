// Does not write story files. Covers timing (panel already open on a fresh load, preview reload),
// tokens that exist only where the selected element is not, aliases, and hostile input
async (page) => {
  const out = {};
  const errors = [];
  const hostileRequests = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('request', (r) => r.url().includes('evil.png') && hostileRequests.push(r.url()));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const picker = (property) => panel.getByRole('button', { name: `${property}: choose a token` });
  const field = (name) => panel.getByRole('textbox', { name, exact: true });
  const options = async () =>
    (await page.getByRole('option').locator('.name').allTextContents()).sort();
  const inPreview = (fn, arg) =>
    page.evaluate(
      ([src, a]) => {
        const win = document.querySelector('#storybook-preview-iframe').contentWindow;
        return win.eval(`(${src})`)(a);
      },
      [fn.toString(), arg],
    );
  const selectCard = async () => {
    const b = await frame.locator('.card').boundingBox();
    await page.mouse.click(b.x + 4, b.y + 4);
    await page.waitForTimeout(500);
  };

  await page.setViewportSize({ width: 1440, height: 1000 });

  // (1) Fresh load with the Story Editor panel already open: tokens arrive without switching stories
  await page.goto(
    'http://127.0.0.1:6006/?path=/story/example-profilecard--default&addonPanel=story-editor/panel',
    { timeout: 60000 },
  );
  await page.evaluate(() => sessionStorage.clear()); // a draft left by another flow would change the page
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await tool.click();
  await page.waitForTimeout(400);
  await selectCard();
  out.freshLoad = await picker('backgroundColor')
    .waitFor({ timeout: 10000 })
    .then(() => true, () => false);

  // (2) The preview reloads (same story): the catalog still arrives, and a stylesheet added later is noticed
  await page.evaluate(() => document.querySelector('#storybook-preview-iframe').contentWindow.location.reload());
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  await tool.click();
  await page.waitForTimeout(400);
  await selectCard();
  out.afterPreviewReload = await picker('backgroundColor')
    .waitFor({ timeout: 10000 })
    .then(() => true, () => false);

  await inPreview(() => {
    const style = document.createElement('style');
    style.textContent = `
      .never-here { --probe-length: 17px; --space-card: var(--space-2); }
      .never-here-either { --probe-color: #123456; }
      :root { --alias-color: var(--color-primary); }`;
    document.head.append(style);
  });
  await page.waitForTimeout(1200);
  await picker('paddingLeft').click();
  const lengths = await options();
  out.lengthsAfterInject = {
    probe: lengths.includes('--probe-length'),
    alias: lengths.includes('--space-card'),
    colorLeak: lengths.some((n) => n.includes('color')),
  };
  out.probeDim = await page.getByRole('option', { name: /--probe-length/ }).getAttribute('data-dim');
  out.realTokenDim = await page.getByRole('option', { name: /--space-3/ }).getAttribute('data-dim');
  await page.keyboard.press('Escape');
  await picker('backgroundColor').click();
  const colors = await options();
  out.colorsAfterInject = {
    aliasOfColor: colors.includes('--alias-color'),
    probeColor: colors.includes('--probe-color'),
    scopedLengthLeak: colors.includes('--space-card') || colors.includes('--probe-length'),
  };
  await page.keyboard.press('Escape');

  // (3) A reference to a token that nothing declares is flagged
  await field('background-color').fill('var(--nope)');
  await page.waitForTimeout(400);
  out.undeclaredTitle = await picker('backgroundColor').getAttribute('title');
  await field('background-color').fill('var(--probe-color)');
  await page.waitForTimeout(400);
  out.scopedTitle = await picker('backgroundColor').getAttribute('title');
  await field('background-color').fill('');

  // (3b) What the collector reaches: a declaration inside a nested at-rule, a <link> that finishes
  // loading, a <link> switched off, and a change of the system color scheme
  const pairs = () =>
    page.getByRole('option').evaluateAll((els) =>
      Object.fromEntries(
        els.map((e) => [e.querySelector('.name').textContent, e.querySelector('.value').textContent]),
      ),
    );
  await inPreview(() => {
    const style = document.createElement('style');
    style.textContent = `
      :root { --scheme-probe: 1px; @media (min-width: 1px) { --nested-probe: 3px; } }
      @media (prefers-color-scheme: dark) { :root { --scheme-probe: 55px; } }`;
    document.head.append(style);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'probe-link';
    link.href = URL.createObjectURL(new Blob([':root { --link-probe: 11px; }'], { type: 'text/css' }));
    document.head.append(link);
  });
  await page.waitForTimeout(1500);
  await picker('paddingLeft').click();
  const before = await pairs();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(1200);
  await picker('paddingLeft').click();
  const dark = await pairs();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: null });
  await inPreview(() => document.getElementById('probe-link').setAttribute('disabled', ''));
  await page.waitForTimeout(1200);
  await picker('paddingLeft').click();
  const disabled = await pairs();
  await page.keyboard.press('Escape');
  // The same link, enabled again, then taken out of use and brought back by its `media`, then pointed at another file
  // by its `href`: each is a change that the collector has to notice by itself
  const tokensNow = async () => {
    await page.waitForTimeout(1200);
    await picker('paddingLeft').click();
    const got = await pairs();
    await page.keyboard.press('Escape');
    return got;
  };
  await inPreview(() => document.getElementById('probe-link').removeAttribute('disabled'));
  const reenabled = await tokensNow();
  await inPreview(() => document.getElementById('probe-link').setAttribute('media', 'not all'));
  const mediaOff = await tokensNow();
  await inPreview(() => document.getElementById('probe-link').setAttribute('media', 'all'));
  const mediaOn = await tokensNow();
  await inPreview(() => {
    document.getElementById('probe-link').href = URL.createObjectURL(new Blob([':root { --link-probe: 22px; --link-probe-2: 5px; }'], { type: 'text/css' }));
  });
  const hrefChanged = await tokensNow();
  out.linkChanges = {
    reenabled: reenabled['--link-probe'],
    mediaOffGone: !('--link-probe' in mediaOff),
    mediaBack: mediaOn['--link-probe'],
    hrefNew: hrefChanged['--link-probe'],
    hrefNewToken: hrefChanged['--link-probe-2'],
  };
  // Only these are judged here (the rest of the flow is read by eye). A link whose `media` does not match stays in the
  // catalog, as the rules inside a `@media` that does not match do: a sheet for `(prefers-color-scheme: dark)` is wanted
  out.failed = [];
  const link = out.linkChanges;
  if (link.reenabled !== '11px') out.failed.push(`a link that is enabled again is listed again: ${link.reenabled}`);
  if (link.mediaOffGone !== false) out.failed.push(`a link whose media does not match stays listed: ${link.mediaOffGone}`);
  if (link.mediaBack !== '11px') out.failed.push(`and is the same when the media matches again: ${link.mediaBack}`);
  if (link.hrefNew !== '22px' || link.hrefNewToken !== '5px') out.failed.push(`a link pointed at another file shows the new value and the new token: ${link.hrefNew} ${link.hrefNewToken}`);
  out.collector = {
    nestedAtRule: before['--nested-probe'],
    linkLoaded: before['--link-probe'],
    schemeLight: before['--scheme-probe'],
    schemeDark: dark['--scheme-probe'],
    linkDisabledGone: !('--link-probe' in disabled),
  };

  // (4) Hostile stylesheet and forged events must not make the manager fetch anything or crash
  await inPreview(() => {
    const style = document.createElement('style');
    style.textContent = `.dark-x { --hostile: var(--zzz, image-set("http://127.0.0.1:9/evil.png" 1x)); }`;
    document.head.append(style);
  });
  await page.waitForTimeout(1200);
  await picker('backgroundColor').click();
  out.hostileListed = (await options()).includes('--hostile');
  await page.keyboard.press('Escape');

  await inPreview(() => {
    const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
    const evil = 'var(--zz, image-set("http://127.0.0.1:9/evil.png" 1x))';
    channel.emit('story-editor/tokens', {
      tokens: [
        { name: '--forged', type: 'color', value: evil, declarations: [] },
        { name: '--forged2', type: 'color', value: 'image-set("http://127.0.0.1:9/evil.png" 1x)', declarations: [] },
        { name: 'not a token', type: 'color', value: 'red', declarations: [] },
        { name: '--bad-type', type: 'script', value: 'red', declarations: [] },
        { name: '--good', type: 'color', value: 'rgb(1, 2, 3)' },
      ],
    });
  });
  await page.waitForTimeout(500);
  await picker('backgroundColor').click();
  out.forged = {
    names: await options(),
    swatches: await page.getByRole('option').locator('span[style*="background"]').count(),
  };
  await page.keyboard.press('Escape');
  await inPreview(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/tokens', { tokens: 'x' }));
  await inPreview(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/tokens', null));
  await page.waitForTimeout(400);
  out.panelAliveAfterGarbage = await panel
    .getByRole('button', { name: 'Save to this story' })
    .isVisible();

  out.hostileRequests = hostileRequests;
  out.consoleErrors = errors;
  return out;
}
