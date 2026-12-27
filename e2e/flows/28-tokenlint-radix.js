// Token lint (M8, `tokenLint`), part 5: real stories of a real design system (Radix Themes), not the
// fixture. For each story the check runs; what it says is checked against the browser, not
// against the addon's own reading: every token listed for a value computes to that value (for
// the kind of value it is), the numbers are whole counts, the scan took well under its limit, and
// the story's document is the same text after the check as before (on one story, before anything
// else touches it). The coverage numbers and the
// rows are printed (in `data`) and read, not asserted: Radix Themes writes its own sheet with
// tokens, so most of what a story shows is expected to use them. Port 6007. Writes no file.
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
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      await page.setViewportSize({ width: 1440, height: 1000 });
      const stories = ['radix-button--solid', 'radix-card--default', 'radix-callout-text--default', 'radix-heading--default', 'radix-text--default', 'screens-welcome--default'];
      for (const story of stories) {
        await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
        const t0 = Date.now();
        await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        const ms = Date.now() - t0;
        await page.waitForTimeout(300);
        const coverage = (await panel.getByLabel('Coverage').locator('li').allInnerTexts()).map((row) => {
          const m = /\((\d+) of (\d+) declarations? use a token\)/.exec(row);
          return m ? { tokens: Number(m[1]), raw: Number(m[2]) - Number(m[1]) } : { tokens: 0, raw: 0 };
        });
        const scope = await panel.getByLabel('Scope').innerText();
        const rows = await panel.getByLabel('Values that equal a token').locator('li').evaluateAll((items) =>
          items.map((item) => ({
            value: item.querySelector('code')?.textContent ?? '',
            tokens: (item.querySelector('span:not([aria-hidden])')?.textContent ?? '').replace(/^= /, '').split(', '),
            meta: item.querySelector('p')?.textContent ?? '',
          })),
        ).catch(() => []);
        out.data[story] = { ms, coverage, scope: scope.replace(/\(inside.*$/, '').trim(), rows: rows.map((r) => `${r.value} = ${r.tokens.join(', ')} (${r.meta})`) };

        expect(`${story}: some rules apply and the numbers are whole`, /^[1-9]\d* style rules? apply/.test(scope) && coverage.every((c) => Number.isInteger(c.tokens) && Number.isInteger(c.raw)), scope);
        expect(`${story}: the style sheets use tokens`, coverage[0].tokens > 0, coverage[0]);
        expect(`${story}: the check took well under its limit`, ms < 1500, ms);
        expect(`${story}: it was not cut short`, !/stopped at its limit/.test(scope), scope);
        // Every token of a row computes to the row's value, as the browser says it, for some kind of value
        const bad = await frame.locator('#storybook-root').evaluate((root, rows) => {
          const probe = document.createElement('div');
          probe.style.display = 'none';
          root.append(probe);
          const kinds = ['color', 'margin-left', 'box-shadow', 'font-family', 'transition-duration'];
          const wrong = [];
          for (const row of rows) {
            for (const name of row.tokens) {
              const forms = kinds.map((property) => {
                probe.style.cssText = 'display: none';
                probe.style.setProperty(property, `var(${name})`);
                return getComputedStyle(probe).getPropertyValue(property).trim();
              });
              if (!forms.includes(row.value)) wrong.push({ value: row.value, token: name, forms });
            }
          }
          probe.remove();
          return wrong;
        }, rows);
        expect(`${story}: every token listed computes to its row's value`, bad.length === 0, bad.slice(0, 3));
      }

      // The document comparison, on its own story and before anything else touches it
      await page.goto('http://127.0.0.1:6007/?path=/story/radix-card--default', { timeout: 60000 });
      await frame.locator('#storybook-root *').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const snapshot = () =>
        frame.locator('html').evaluate((html) => {
          const clone = html.cloneNode(true);
          clone.querySelectorAll('[data-se-ui]').forEach((e) => e.remove());
          return clone.outerHTML;
        });
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      const start = await snapshot();
      await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
      await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
      expect('a real story: the document is the same text after the check', (await snapshot()) === start);

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
