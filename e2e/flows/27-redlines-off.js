// Redlines (M8, `redlines`), part 3: switched off, as it is unless the config says so (the first
// example does not list it). The Story Editor panel has no Distances section and no switch, however
// the page is used (edit mode, a selected element, a hovered element, a story switch); the manager
// never sends the preview a message about it; the preview never makes a piece of one (no node of
// a distance is in the document at all), and the size label and the name label are drawn as they
// always were; no console error. Port 6006.
async (page) => {
  const out = { failed: [], data: {} };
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
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      // Every message the manager sends to the preview
      await page.evaluate(() => {
        window.__sent = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          window.__sent.push(name);
          return send(name, ...args);
        };
      });
      const pieces = () => frame.locator('html').evaluate((html) => html.ownerDocument.querySelectorAll('[data-se-redline]').length);
      const pills = () =>
        frame.locator('body').evaluate(() =>
          [...document.querySelectorAll('[data-se-ui] > div')].filter((e) => e.style.display === 'block' && e.textContent).map((e) => e.textContent),
        );
      const section = () => panel.getByText('Distances', { exact: true }).count();
      const button = () => panel.getByRole('button', { name: 'Show distances' }).count();

      expect('the Story Editor panel is there, so the addon is', (await panel.getByRole('heading', { name: 'Edit', exact: true }).count()) === 1);
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root .card-bio').first().click({ force: true });
      await page.waitForTimeout(500);
      expect('an element is selected (the panel has its own controls)', (await panel.getByText('Text content', { exact: true }).count()) > 0);
      expect('there is no Distances section', (await section()) === 0);
      expect('and no switch', (await button()) === 0);

      // The pair is one that would be measured if the feature were on: the name is above the bio, with a gap
      const rectOf = (selector) => frame.locator(selector).first().evaluate((e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });
      const nameBox = await rectOf('#storybook-root .card-name');
      const bioBox = await rectOf('#storybook-root .card-bio');
      expect('(the hovered name is apart from the selected bio, so a distance would be drawn if the feature were on)', nameBox.bottom < bioBox.top, { nameBox, bioBox });
      await frame.locator('#storybook-root .card-name').first().hover({ force: true });
      await page.waitForTimeout(400);
      const shown = await pills();
      expect('hovering another element draws the size label and the name label, as always', shown.length === 2, shown);
      expect('and no piece of a distance is made', (await pieces()) === 0);
      const tagsBox = await rectOf('#storybook-root .tags');
      expect('(and the tags are apart from it too)', bioBox.bottom < tagsBox.top, { bioBox, tagsBox });
      await frame.locator('#storybook-root .tags').first().hover({ force: true });
      await page.waitForTimeout(300);
      expect('not for a second element either', (await pieces()) === 0);

      const sent = await page.evaluate(() => window.__sent);
      expect('the manager has sent the preview nothing about distances', !sent.some((name) => /redline/.test(name)), sent.filter((name) => /redline/.test(name)));
      expect('(it did send other things, so the spy sees the channel)', sent.length > 0, sent);

      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);
      await page.locator('[data-item-id="example-profilecard--new-member"]').first().click().catch(async () => {
        await page.locator('[data-item-id="example-profilecard"]').first().click();
        await page.locator('[data-item-id="example-profilecard--new-member"]').first().click();
      });
      await page.waitForTimeout(2500);
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root .card-bio').first().click({ force: true });
      await page.waitForTimeout(500);
      expect('after a story switch there is still no switch', (await button()) === 0 && (await section()) === 0);
      expect('and still no piece of a distance', (await pieces()) === 0);
      const sentAfter = await page.evaluate(() => window.__sent);
      expect('and still no message about it', !sentAfter.some((name) => /redline/.test(name)), sentAfter.filter((name) => /redline/.test(name)));
      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (e) {
    out.failed.push(`threw: ${String(e).slice(0, 500)}`);
  }
  return out;
}
