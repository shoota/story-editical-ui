// Token lint (M8, `tokenLint`), part 5: limits and scope. 3,000 elements with a `style` attribute are
// all read and the check does not say that it stopped; with one more, 3,000 are read, the 3,001st is
// not, and the check says that it stopped at its limit. A token that is declared on the story's own
// wrapper and not on :root is found (the tokens are read where the story is rendered). The editor's
// live sheet (`style[data-story-editor-live]`, which holds what is being dragged or typed and is not
// a style of the page) is not read: one that is added to the page changes no number. Port 6007;
// e2e/fixtures/TokenLintTemp.stories.tsx is copied into examples/radix-themes/src/screens/ for the
// run. Writes no file.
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

      const run = async (story) => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#tl-many').waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
        const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
        const rendered = await frame.locator('#tl-many > i').count();
        await section.getByRole('button', { name: 'Check tokens' }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
        const rows = await panel.getByLabel('Coverage').locator('li').allInnerTexts();
        const inline = /\((\d+) of (\d+) declarations? use a token\)/.exec(rows[1] ?? '');
        const scope = await panel.getByLabel('Scope').innerText();
        return {
          rendered,
          row: rows[1],
          tokens: inline ? Number(inline[1]) : undefined,
          written: inline ? Number(inline[2]) - Number(inline[1]) : undefined,
          stopped: /stopped at its limit/.test(scope),
        };
      };

      const exact = await run('inline-3000');
      out.data.exact = exact;
      expect('the page has 3,000 elements with a style attribute', exact.rendered === 3000, exact.rendered);
      expect('all 3,000 are read, each is one written-out declaration', exact.written === 3000 && exact.tokens === 0, exact);
      expect('and the check does not say that it stopped', exact.stopped === false);

      const over = await run('inline-3001');
      out.data.over = over;
      expect('the page has 3,001 elements with a style attribute', over.rendered === 3001, over.rendered);
      expect('3,000 are read and the 3,001st is not', over.written === 3000 && over.tokens === 0, over);
      expect('and the check says that it stopped at its limit', over.stopped === true);

      // ---- a token on the story's wrapper ------------------------------------------------------------
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--scoped-token', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tl-scoped').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const scopedTab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await scopedTab.getAttribute('aria-selected')) !== 'true') await scopedTab.click();
      const tokenLint = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      await tokenLint.getByRole('button', { name: 'Check tokens' }).click();
      await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
      const scopedRows = await panel.getByLabel('Values that equal a token').locator('li').evaluateAll((items) =>
        items.map((item) => ({ value: item.querySelector('code')?.textContent, text: item.textContent })),
      ).catch(() => []);
      out.data.scoped = scopedRows;
      const scopedRow = scopedRows.find((row) => row.value === '17px');
      expect('a written-out 17px is the value of the token that the story\'s wrapper declares', !!scopedRow && /--tl-scoped/.test(scopedRow.text) && /1 declaration/.test(scopedRow.text), scopedRows);

      // ---- the live sheet is not a style of the page ---------------------------------------------------
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tabAgain = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tabAgain.getAttribute('aria-selected')) !== 'true') await tabAgain.click();
      const numbers = async () => {
        await tokenLint.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
        return {
          rows: await panel.getByLabel('Coverage').locator('li').allInnerTexts(),
          scope: await panel.getByLabel('Scope').innerText(),
          findings: await panel.getByLabel('Values that equal a token').locator('li').allInnerTexts().catch(() => []),
        };
      };
      const before = await numbers();
      await frame.locator('body').evaluate(() => {
        const live = document.createElement('style');
        live.dataset.storyEditorLive = 'tl-limits';
        live.textContent = '.tl-a { margin-top: 13px; margin-bottom: 7px; color: red; }';
        document.head.append(live);
      });
      await page.waitForTimeout(500);
      expect('the page changing made the answer out of date', (await page.getByText('The page changed since this check').count()) >= 1);
      const after = await numbers();
      expect('a live sheet that is added changes no number', JSON.stringify(after) === JSON.stringify(before), { before, after });
      out.data.live = after.rows;

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error).slice(0, 300)}`);
  }
  return out;
}
