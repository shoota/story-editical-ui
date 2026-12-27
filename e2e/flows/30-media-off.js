// Media emulation (M8, `mediaEmulation`), part 7: switched off, as it is unless the config says so
// (the first example does not list it). The Story Editor panel has no Media section and no buttons
// for the color scheme, motion or forced colors, however the page is used (edit mode, a selected
// element, a story switch); the manager never sends the preview a message about it (the spy sees
// the channel: it saw other messages); the media queries of the preview's style sheets are the text
// they had, and the document is the same text before and after all of that; no console error. The
// preview does not know the switch (its handlers are always there, as for every feature), so what keeps
// the emulation from running is the manager never asking. A forged answer from the preview shows
// nothing (read, not asserted as a defence: with no section there is nowhere to show it, and the
// check on what was sent is the one that can tell). Port 6006.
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
      // Every message the manager sends, and the ones the preview sends back about media
      await page.evaluate(() => {
        window.__sent = [];
        window.__heard = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          window.__sent.push(name);
          return send(name, ...args);
        };
        channel.on('story-editor/media-applied', () => window.__heard.push('story-editor/media-applied'));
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
      const mediaTexts = () =>
        frame.locator('body').evaluate(() => {
          const texts = [];
          const walk = (rules) => {
            for (const rule of rules) {
              if (rule instanceof CSSMediaRule) texts.push(rule.media.mediaText);
              if (rule.cssRules) walk(rule.cssRules);
            }
          };
          for (const sheet of document.styleSheets) {
            texts.push(sheet.media.mediaText);
            try {
              walk(sheet.cssRules);
            } catch {
              // another origin
            }
          }
          return texts;
        });
      const section = () => panel.getByRole('heading', { name: 'Media', exact: true }).count();
      const buttons = () => panel.getByRole('group', { name: /^(Color scheme|Motion|Forced colors)$/ }).count();

      expect('the Story Editor panel is there, so the addon is', (await panel.getByRole('heading', { name: 'Edit', exact: true }).count()) === 1);
      const before = await html();
      const textsBefore = await mediaTexts();
      out.data.mediaLists = textsBefore.length;
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await frame.locator('#storybook-root .card-bio').first().click({ force: true });
      await page.waitForTimeout(500);
      expect('an element is selected (the panel has its own controls)', (await panel.getByText('Text content', { exact: true }).count()) > 0);
      expect('there is no Media section', (await section()) === 0);
      expect('and no buttons for the color scheme, motion or forced colors', (await buttons()) === 0);

      // The preview's answer, forged and sent: the manager has no request out, so there is nothing to show it in
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.emit('story-editor/media-applied', { emulation: { scheme: 'dark' }, real: { scheme: 'light', motion: 'no-preference', forced: 'none' }, named: { scheme: 1, motion: 1, forced: 1 }, changed: 9, skipped: 0, unreadable: 0, tooDeep: 0 });
      });
      await page.waitForTimeout(600);
      expect('after a forged answer there is still no section and no buttons', (await section()) === 0 && (await buttons()) === 0);

      const sent = await page.evaluate(() => window.__sent);
      expect('the manager has sent the preview nothing about media', !sent.some((name) => /set-media/.test(name)), sent.filter((name) => /media/.test(name)));
      expect('(it did send other things, so the spy sees the channel)', sent.length > 0, sent);
      const heard = await page.evaluate(() => window.__heard);
      expect('and the only media message that went by is the forged one', JSON.stringify(heard) === JSON.stringify(['story-editor/media-applied']), heard);
      expect('the queries of the style sheets are the text they had', JSON.stringify(await mediaTexts()) === JSON.stringify(textsBefore));

      // The preview starts again (as it does when its code changes): the manager hears that it is ready, and asks nothing
      await page.evaluate(() => document.getElementById('storybook-preview-iframe').contentWindow.location.reload());
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(2500);
      expect('after the preview started again there is still no section, and nothing about media was sent', (await section()) === 0 && !(await page.evaluate(() => window.__sent)).some((name) => /set-media/.test(name)));
      expect('and the preview, which was never asked, said nothing about media when its story was drawn again', JSON.stringify(await page.evaluate(() => window.__heard)) === JSON.stringify(['story-editor/media-applied']), await page.evaluate(() => window.__heard));
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== false) await tool.click();
      await page.waitForTimeout(600);
      await page.locator('[data-item-id="example-profilecard--new-member"]').first().click().catch(async () => {
        await page.locator('[data-item-id="example-profilecard"]').first().click();
        await page.locator('[data-item-id="example-profilecard--new-member"]').first().click();
      });
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('after a story switch there is still no section', (await section()) === 0 && (await buttons()) === 0);
      await page.locator('[data-item-id="example-profilecard--default"]').first().click();
      await frame.locator('#storybook-root article').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1200);
      expect('back on the first story, the page is the text it was at the start', (await html()) === before);
      const sentAfter = await page.evaluate(() => window.__sent);
      expect('and the manager still sent nothing about media', !sentAfter.some((name) => /set-media/.test(name)));

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
