// Copying the canvas as styled HTML or a PNG (M8, `htmlSnapshot`), part 4: switched off, as it is
// unless the config says so (the first example does not list it). The Export section has "Copy as
// HTML" and nothing else: no "Copy as styled HTML" and no "Copy as PNG", whatever is done (edit mode, a
// selected element, a story switch, a restart of the preview); the manager never asks the preview
// for a snapshot (the spy sees the channel: it saw the plain "Copy as HTML" ask); the preview has no
// helper page put in it at any time (an observer on the document sees the page change: it saw a
// node that this flow put there); a forged answer from the preview shows nothing; the markup of the
// preview is the same before and after; no console error. The preview does not know the switch (its
// handlers are always there, as for every feature), so what keeps the snapshot from being made is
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
      // Every message the manager sends, and the answers of the preview about snapshots
      await page.evaluate(() => {
        window.__sent = [];
        window.__heard = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          window.__sent.push(name);
          return send(name, ...args);
        };
        channel.on('story-editor/snapshot-done', () => window.__heard.push('story-editor/snapshot-done'));
      });
      // Every node that is added to the document of the preview, anywhere
      const watch = () =>
        frame.locator('body').evaluate(() => {
          window.__added = [];
          new MutationObserver((records) => {
            for (const r of records) for (const n of r.addedNodes) window.__added.push(`${r.target.nodeName}>${n.nodeName}`);
          }).observe(document, { subtree: true, childList: true });
        });
      await watch();
      const html = () =>
        frame.locator('html').evaluate((el) => {
          const clone = el.cloneNode(true);
          clone.querySelectorAll('[data-se-ui]').forEach((e) => e.remove());
          const body = clone.querySelector('body');
          if (body) body.className = [...body.classList].sort().join(' ');
          return clone.outerHTML;
        });
      const buttons = () => panel.getByRole('button', { name: /^Copy as (styled HTML|PNG)$/ }).count();
      const section = () => panel.getByRole('heading', { name: 'Export', exact: true }).count();

      expect('the Story Editor panel is there, with its Export section', (await section()) === 1);
      expect('with "Copy as HTML"', (await panel.getByRole('button', { name: 'Copy as HTML', exact: true }).count()) === 1);
      expect('and no button for a styled copy or a PNG', (await buttons()) === 0);
      const before = await html();

      // The plain copy still works, and the spy sees it ask the preview
      await panel.getByRole('button', { name: 'Copy as HTML', exact: true }).click();
      await panel.getByLabel('Exported text').waitFor({ timeout: 20000 });
      expect('the plain "Copy as HTML" gives the markup of the story', (await panel.getByLabel('Exported text').inputValue()).includes('<article'));
      let sent = await page.evaluate(() => window.__sent);
      expect('(the spy saw the plain copy ask the preview, so it sees the channel)', sent.includes('story-editor/export-html'), sent);

      // Edit mode, a selected element
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root .card-bio').first().click({ force: true });
      await page.waitForTimeout(500);
      expect('an element is selected (the panel has its own controls)', (await panel.getByText('Text content', { exact: true }).count()) > 0);
      expect('there is still no button for a styled copy or a PNG', (await buttons()) === 0);

      // The preview answers, forged: the manager has asked for nothing, and shows nothing
      await frame.locator('body').evaluate(() => {
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/snapshot-done', { requestId: 'forged', ok: true, html: '<p>forged</p>', width: 10, height: 10, notes: [] });
      });
      await page.waitForTimeout(600);
      expect('after a forged answer there is no button and no text', (await buttons()) === 0 && (await panel.getByText('forged', { exact: true }).count()) === 0 && (await panel.getByLabel('Exported text').inputValue().catch(() => '')) .includes('forged') === false);
      expect('(the forged answer went by: the spy heard it)', (await page.evaluate(() => window.__heard)).length === 1);

      sent = await page.evaluate(() => window.__sent);
      expect('the manager has sent the preview nothing about a snapshot', !sent.some((name) => /snapshot/.test(name)), sent.filter((n) => /snapshot/.test(n)));

      // The preview starts again, and a story is switched
      await page.evaluate(() => document.getElementById('storybook-preview-iframe').contentWindow.location.reload());
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(2500);
      expect('after the preview started again there is still no button', (await buttons()) === 0);
      await watch();
      if ((await tool.getAttribute('aria-pressed')) === 'true') await tool.click();
      await page.waitForTimeout(600);
      await page.locator('[data-item-id="example-profilecard--new-member"]').first().click().catch(async () => {
        await page.locator('[data-item-id="example-profilecard"]').first().click();
        await page.locator('[data-item-id="example-profilecard--new-member"]').first().click();
      });
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('after a story switch there is still no button', (await buttons()) === 0);
      await page.locator('[data-item-id="example-profilecard--default"]').first().click();
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('back on the first story, the page is the text it was at the start', (await html()) === before);

      // No helper page was put in the preview, at any time since the observer started
      const added = await frame.locator('body').evaluate(() => window.__added);
      expect('nothing that looks like the helper page was added to the preview (an iframe)', !added.some((n) => /IFRAME/.test(n)), added.filter((n) => /IFRAME/.test(n)));
      await frame.locator('body').evaluate(() => { document.documentElement.append(document.createElement('iframe')); });
      expect('(the observer sees an iframe that is put there)', (await frame.locator('body').evaluate(() => window.__added)).some((n) => n === 'HTML>IFRAME'));
      await frame.locator('html > iframe').last().evaluate((e) => e.remove());
      sent = await page.evaluate(() => window.__sent);
      expect('and the manager still sent nothing about a snapshot', !sent.some((name) => /snapshot/.test(name)));
      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
