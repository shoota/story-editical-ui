// Token lint (M8, `tokenLint`), part 6: the time limits. Each part of a check has a budget (the
// tokens 0.8 s, the rules 1.2 s, the `style` attributes 0.5 s). The page that is slow enough to
// reach them is not made here: the preview's clock is made to run fast (every call of
// `performance.now()` is 250 ms later than the one before), so that the first look at the clock
// in each part is already over its budget. The check then reads one unit of each part (one token,
// one rule, one element) and says that it stopped at its limit. With the real clock again the
// same page is read whole. Port 6007; e2e/fixtures/TokenLintTemp.stories.tsx is copied into
// examples/radix-themes/src/screens/ for the run. Writes no file.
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

      await page.goto('http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--inline-3000', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tl-many').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      const check = async () => {
        await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
        const rows = await panel.getByLabel('Coverage').locator('li').allInnerTexts();
        const read = (row) => {
          const m = /\((\d+) of (\d+) declarations? use a token\)/.exec(row ?? '');
          return m ? { tokens: Number(m[1]), written: Number(m[2]) - Number(m[1]) } : { tokens: 0, written: 0 };
        };
        const scope = await panel.getByLabel('Scope').innerText();
        return {
          sheets: read(rows[0]),
          inline: read(rows[1]),
          compared: Number(/(\d+) tokens? compared/.exec(scope)?.[1] ?? NaN),
          stopped: /stopped at its limit/.test(scope),
        };
      };

      const whole = await check();
      out.data.whole = whole;
      expect('with the real clock: all 3,000 elements and over a thousand tokens are read, and it does not stop', whole.inline.written === 3000 && whole.compared > 1000 && whole.stopped === false, whole);

      await frame.locator('body').evaluate(() => {
        const real = performance.now.bind(performance);
        window.__realNow = performance.now;
        let t = real();
        performance.now = () => (t += 250);
      });
      const fast = await check();
      await frame.locator('body').evaluate(() => { performance.now = window.__realNow; });
      out.data.fast = fast;
      expect('with a fast clock the tokens stop at their budget (a few of them are read)', fast.compared >= 1 && fast.compared <= 8, fast);
      expect('and the style attributes stop at theirs (a few of 3,000 are read)', fast.inline.written >= 1 && fast.inline.written <= 8, fast);
      expect('and the check says that it stopped at its limit', fast.stopped === true, fast);

      const again = await check();
      expect('with the real clock again the same page is read whole', JSON.stringify(again) === JSON.stringify(whole), { whole, again });
      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error).slice(0, 300)}`);
  }
  return out;
}
