// Token lint (M8, `tokenLint`), part 4: switched off, as it is unless the config says so (the first
// example does not list it). The Story Editor panel has no Token lint section and no button, however
// the page is used (edit mode, a selected element, a story switch); the manager never sends the
// preview a message about it, even when the preview's answer is forged and sent anyway (nothing
// shows, nothing breaks); the preview never makes a scratch element of the kind the check uses,
// and its document is the same text before and after all of that; no console error. The preview
// does not know the switch (its handlers are always there), so what keeps the check from running is
// the manager never asking. Port 6006.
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
      // Every message the manager sends to the preview, and the ones the preview sends back
      await page.evaluate(() => {
        window.__sent = [];
        window.__heard = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          window.__sent.push(name);
          return send(name, ...args);
        };
        for (const name of ['story-editor/tokenlint-done', 'story-editor/tokenlint-stale']) {
          channel.on(name, () => window.__heard.push(name));
        }
      });
      const html = () =>
        frame.locator('html').evaluate((el) => {
          const clone = el.cloneNode(true);
          clone.querySelectorAll('[data-se-ui]').forEach((e) => e.remove());
          // Storybook itself writes the classes of the body in another order after a story switch
          const body = clone.querySelector('body');
          if (body) body.className = [...body.classList].sort().join(' ');
          return clone.outerHTML;
        });
      const section = () => panel.getByRole('heading', { name: 'Token lint' }).count();
      const button = () => panel.getByRole('button', { name: /^Check (tokens|again)$/ }).count();

      expect('the Story Editor panel is there, so the addon is', (await panel.getByRole('heading', { name: 'Edit', exact: true }).count()) === 1);
      const before = await html();
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root .card-bio').first().click({ force: true });
      await page.waitForTimeout(500);
      expect('an element is selected (the panel has its own controls)', (await panel.getByText('Text content', { exact: true }).count()) > 0);
      expect('there is no Token lint section', (await section()) === 0);
      expect('and no button to check tokens', (await button()) === 0);

      // The preview's answer, forged and sent: the manager has no request out, so it ignores it
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const report = { storyId: 'example-profilecard--default', sheets: { tokens: 1, raw: 1 }, inline: { tokens: 0, raw: 0 }, edits: { tokens: 0, raw: 0 }, findings: [], findingCount: 0, rules: 1, notEvaluated: 0, tokens: 1, tokensSkipped: 0, unreadable: 0, truncated: false };
        channel.emit('story-editor/tokenlint-done', { requestId: 'x', ok: true, report });
        channel.emit('story-editor/tokenlint-stale', { storyId: 'example-profilecard--default' });
      });
      await page.waitForTimeout(600);
      expect('a forged answer and a forged "out of date" show nothing', (await section()) === 0 && (await panel.getByText('The page changed since this check').count()) === 0 && (await panel.getByLabel('Coverage').count()) === 0);

      const sent = await page.evaluate(() => window.__sent);
      expect('the manager has sent the preview nothing about token lint', !sent.some((name) => /tokenlint/.test(name)), sent.filter((name) => /tokenlint/.test(name)));
      expect('(it did send other things, so the spy sees the channel)', sent.length > 0, sent);
      const heard = await page.evaluate(() => window.__heard);
      expect('and the only token lint messages that went by are the two forged ones', JSON.stringify(heard) === JSON.stringify(['story-editor/tokenlint-done', 'story-editor/tokenlint-stale']), heard);

      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);
      await page.locator('[data-item-id="example-profilecard--new-member"]').first().click().catch(async () => {
        await page.locator('[data-item-id="example-profilecard"]').first().click();
        await page.locator('[data-item-id="example-profilecard--new-member"]').first().click();
      });
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('after a story switch there is still no section', (await section()) === 0 && (await button()) === 0);
      expect('no scratch element of the check was ever made in the preview', (await frame.locator('se-scratch').count()) === 0);
      await page.locator('[data-item-id="example-profilecard--default"]').first().click();
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('back on the first story, the page is the text it was at the start', (await html()) === before);

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
