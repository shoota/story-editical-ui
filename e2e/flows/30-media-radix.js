// Media emulation (M8, `mediaEmulation`), part 8: a real design system. Radix Themes has more than 500
// media queries (breakpoints, mostly), 3 of which ask about reduced motion and none about the color
// scheme or forced colors (counted in the style sheets, not taken from the report). On a real story
// of it the panel says that, answers the 3 (and only those: every other query of the page is the text
// it had, which is counted against the page before and after), takes a time that says it did not hang,
// and puts everything back. Nothing of the story changes (the computed style of every element is the
// same with and without the emulation: reduced motion has no effect on a button at rest). Port 6007.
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
      await page.goto('http://127.0.0.1:6007/?path=/story/radix-button--solid', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      const texts = () =>
        frame.locator('body').evaluate(() => {
          const out = [];
          const seen = new Set();
          const visit = (sheet) => {
            if (seen.has(sheet)) return;
            seen.add(sheet);
            out.push(sheet.media.mediaText);
            let rules;
            try {
              rules = sheet.cssRules;
            } catch {
              return;
            }
            const walk = (list) => {
              for (const rule of list) {
                if (rule instanceof CSSImportRule) {
                  out.push(rule.media.mediaText);
                  if (rule.styleSheet) visit(rule.styleSheet);
                } else {
                  if (rule instanceof CSSMediaRule) out.push(rule.media.mediaText);
                  if (rule.cssRules) walk(rule.cssRules);
                }
              }
            };
            walk(rules);
          };
          for (const sheet of document.styleSheets) visit(sheet);
          return out;
        });
      const styles = () =>
        frame.locator('#storybook-root').evaluate((root) =>
          [...root.querySelectorAll('*')].map((el) => {
            const cs = getComputedStyle(el);
            return [...cs].map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';');
          }),
        );
      const before = await texts();
      const named = (feature) => before.filter((t) => t.includes(feature)).length;
      const asked = { scheme: named('prefers-color-scheme'), motion: named('prefers-reduced-motion'), forced: named('forced-colors') };
      out.data.mediaLists = before.length;
      out.data.asked = asked;
      expect('Radix Themes asks about reduced motion in 3 queries and about nothing else of these', asked.motion === 3 && asked.scheme === 0 && asked.forced === 0, asked);
      expect('there are more than 500 media queries on the page', before.length > 500, before.length);

      const note = await section.innerText();
      expect('the panel says that nothing asks about the color scheme or forced colors', note.includes("Nothing in the page's style sheets asks about prefers-color-scheme") && note.includes("Nothing in the page's style sheets asks about forced-colors"), note.slice(0, 500));
      expect('and that 3 queries ask about reduced motion', note.includes("3 media queries in the page's style sheets ask about prefers-reduced-motion"), note.slice(0, 500));

      const stylesBefore = await styles();
      const started = Date.now();
      await section.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduce', exact: true }).click();
      await page.waitForSelector('text=Changed 3 media queries.', { timeout: 10000 }).catch(() => {});
      out.data.ms = Date.now() - started;
      const during = await texts();
      const changed = before.map((t, i) => [t, during[i]]).filter(([a, b]) => a !== b);
      expect('3 lists changed, each one a query that asks about reduced motion, now the constant', changed.length === 3 && changed.every(([a, b]) => a.includes('prefers-reduced-motion') && b === '(not (min-width: 0px))'), changed.slice(0, 4));
      expect('every other query of the page is the text it had', during.length === before.length);
      expect('the panel says 3 changed', (await section.getByLabel('Emulated').innerText().catch(() => '')) === 'Changed 3 media queries.', await section.getByLabel('Emulated').innerText().catch(() => ''));
      expect('the story, which has no popper or tooltip, is the same to the last computed property', JSON.stringify(await styles()) === JSON.stringify(stylesBefore));
      expect('and it took well under the time of a hang', out.data.ms < 8000, out.data.ms);

      await section.getByRole('button', { name: 'Clear' }).click();
      await page.waitForTimeout(700);
      expect('after Clear every query is as the page wrote it', JSON.stringify(await texts()) === JSON.stringify(before));

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
