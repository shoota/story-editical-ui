// Token lint (M8, `tokenLint`), part 7: what the manager keeps while the preview changes under it.
// (1) A check is awaited and the preview is reloaded alone: the awaited answer is not coming, and
//     when the manager gives up on it (15 s) nothing is said, because the check is not the
//     current one any more. (2) A check that failed ("Boom") stays a failure when a message says
//     that the page changed: only an answer that is on the screen can go out of date. Port 6007;
//     e2e/fixtures/TokenLintTemp.stories.tsx is copied into examples/radix-themes/src/screens/ for the
//     run. Writes no file.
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
      await page.setViewportSize({ width: 1440, height: 1000 });
      const story = 'screens-tokenlinttemp--plain';

      const open = async () => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      const button = () => section.getByRole('button', { name: /^Check (tokens|again)$/ });
      /** What the preview says to a request: nothing, or a failure with this text */
      const answerWith = (mode) =>
        frame.locator('body').evaluate((_, how) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          if (!window.__origEmit) window.__origEmit = channel.emit.bind(channel);
          channel.emit = (name, ...args) => {
            if (name === 'story-editor/tokenlint-done') {
              if (how === 'nothing') return undefined;
              return window.__origEmit(name, { requestId: args[0]?.requestId, ok: false, error: 'Boom' });
            }
            return window.__origEmit(name, ...args);
          };
        }, mode);

      // ---- (1) the preview is reloaded while a check is awaited -----------------------------------------------------------
      await open();
      await answerWith('nothing');
      await button().click();
      expect('the check is awaited (the button is off)', await button().isDisabled());
      await page.waitForTimeout(500);
      await frame.locator('body').evaluate(() => location.reload());
      await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
      await page.waitForTimeout(500);
      expect('after the reload the button is back at once, and nothing is shown', (await button().isEnabled()) && (await panel.getByLabel('Coverage').count()) === 0);
      await page.waitForTimeout(16000);
      expect('and when the manager would have given up on the awaited answer nothing is said', (await section.getByText('No answer from the preview').count()) === 0 && (await button().textContent()) === 'Check tokens', await section.innerText());

      // ---- (2) "the page changed" for a check that failed -----------------------------------------------------------------
      await open();
      await answerWith('boom');
      await button().click();
      await section.getByText('Boom').waitFor({ timeout: 15000 });
      await page.evaluate((id) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/tokenlint-stale', { storyId: id }), story);
      await page.waitForTimeout(500);
      expect('a failure stays a failure when a message says that the page changed', (await section.getByText('Boom').count()) === 1 && (await section.getByText('The page changed since this check').count()) === 0, await section.innerText());

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error).slice(0, 300)}`);
  }
  return out;
}
