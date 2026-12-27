// Media emulation (M8, `mediaEmulation`), part 6: the limits, each one said and none a hang. 5,000
// queries are all answered, and put back; 25,000 are past the limit (20,000 are rewritten, the first
// ones, and the report and the panel say that 5,000 stay as written); a query of over 2,000
// characters is left as written and counted, and the one after it is not lost; 14 nested `@media` are
// deeper than the walk follows (the report says so, and what is not read is not changed); a query
// that names a feature the emulation answers and one it does not (`(prefers-color-scheme: dark) and
// (prefers-reduced-motion: reduce)` answers both, a value that is no value is left as written) agrees
// with the browser's own emulation. The counts are read from the style sheets themselves, not from
// the report. The time of each answer is recorded and held to a limit that says "did not hang".
// Port 6007; the fixture is copied into examples/radix-themes/src/screens/. Writes no file.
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

      const open = async (name) => {
        await page.emulateMedia({ colorScheme: null, reducedMotion: null, forcedColors: null });
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-mediatemp--${name}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const addon = (emulation) =>
        page.evaluate(
          async (emulation) => {
            const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
            const started = performance.now();
            const report = await new Promise((resolve) => {
              const on = (message) => {
                channel.off('story-editor/media-applied', on);
                resolve(message);
              };
              channel.on('story-editor/media-applied', on);
              channel.emit('story-editor/set-media', emulation);
            });
            return { report, ms: performance.now() - started };
          },
          emulation,
        );
      /** The text of every media list in the page's style sheets, in order (read from the sheets, not from the report) */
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
      const count = (list, text) => list.filter((t) => t === text).length;
      const color = (selector) => frame.locator(selector).evaluate((el) => getComputedStyle(el).color);

      // ---- 1. 5,000 queries ----
      await open('many');
      const manyBefore = await texts();
      const manyDark = count(manyBefore, '(prefers-color-scheme: dark)');
      expect('the story has 5,000 queries about the scheme', manyDark === 5000, manyDark);
      const many = await addon({ scheme: 'dark' });
      out.data.manyMs = Math.round(many.ms);
      const manyAfter = await texts();
      expect('all 5,000 are answered (counted in the style sheets)', count(manyAfter, '(min-width: 0px)') === 5000 && count(manyAfter, '(prefers-color-scheme: dark)') === 0, { constants: count(manyAfter, '(min-width: 0px)') });
      expect('and the report says 5,000 changed, none skipped', many.report.changed === 5000 && many.report.skipped === 0 && many.report.named.scheme === 5000, many.report);
      expect('and it did not take long', many.ms < 5000, many.ms);
      await addon({});
      expect('and every one is as the page wrote it', JSON.stringify(await texts()) === JSON.stringify(manyBefore));

      // ---- 2. 25,000 queries: past the limit ----
      await open('limit');
      const limitBefore = await texts();
      expect('the story has 25,000 queries about the scheme', count(limitBefore, '(prefers-color-scheme: dark)') === 25000, count(limitBefore, '(prefers-color-scheme: dark)'));
      const limit = await addon({ scheme: 'dark' });
      out.data.limitMs = Math.round(limit.ms);
      const limitAfter = await texts();
      const rewritten = count(limitAfter, '(min-width: 0px)');
      expect('20,000 are rewritten and 5,000 are as the page wrote them (counted in the style sheets)', rewritten === 20000 && count(limitAfter, '(prefers-color-scheme: dark)') === 5000, { rewritten });
      expect('the first ones are the ones rewritten', limitAfter.lastIndexOf('(min-width: 0px)') < limitAfter.indexOf('(prefers-color-scheme: dark)'), { lastRewritten: limitAfter.lastIndexOf('(min-width: 0px)'), firstLeft: limitAfter.indexOf('(prefers-color-scheme: dark)') });
      expect('the report says 20,000 changed and 5,000 skipped', limit.report.changed === 20000 && limit.report.skipped === 5000, limit.report);
      expect('and it did not take long', limit.ms < 8000, limit.ms);
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      await page.waitForTimeout(600);
      expect('the panel says that 5,000 stay as written', /5000 media queries could not be changed/.test(await section.getByLabel('Skipped').innerText().catch(() => '')), await section.getByLabel('Skipped').innerText().catch(() => ''));
      await addon({});
      expect('and cleared, every one is as the page wrote it', JSON.stringify(await texts()) === JSON.stringify(limitBefore));

      // ---- 3. A query of over 2,000 characters ----
      await open('long');
      const longBefore = await texts();
      const longText = longBefore.find((t) => t.length > 2000);
      expect('the story has a query over 2,000 characters that names the scheme', Boolean(longText) && longText.includes('prefers-color-scheme'), longBefore.map((t) => t.length));
      const long = await addon({ scheme: 'dark' });
      const longAfter = await texts();
      expect('it is left as written', longAfter.includes(longText));
      expect('and the one after it is answered (its element has the color of the dark rule)', (await color('.ml2')) === 'rgb(1, 2, 3)' && count(longAfter, '(min-width: 0px)') === 1, { color: await color('.ml2'), constants: count(longAfter, '(min-width: 0px)') });
      expect('the report counts one skipped, one changed', long.report.skipped === 1 && long.report.changed === 1, long.report);
      await addon({});
      expect('cleared: as written (long)', JSON.stringify(await texts()) === JSON.stringify(longBefore));

      // ---- 4. Nested deeper than the walk follows ----
      await open('deep');
      const deepBefore = await texts();
      const deep = await addon({ scheme: 'dark' });
      const deepAfter = await texts();
      expect('rules deeper than the walk follows are said to be so', deep.report.tooDeep >= 1, deep.report);
      const constants = count(deepAfter, '(min-width: 0px)');
      expect('what the walk did not read is as the page wrote it, and the count of what it changed is the count in the sheets', constants === deep.report.changed && constants >= 2 && constants < 15, { constants, report: deep.report });
      await page.waitForTimeout(600);
      const sectionDeep = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      expect('the panel says so', (await sectionDeep.getByLabel('Too deep').count()) === 1);
      expect('the shallow one is answered (its element has the color of the dark rule)', (await color('.md-shallow')) === 'rgb(1, 2, 3)', await color('.md-shallow'));
      expect('the deep one is not: a query that was not read is false on a light browser, and the element keeps its color (a limit, as said)', (await color('.md-deep')) !== 'rgb(1, 2, 3)', await color('.md-deep'));
      await page.emulateMedia({ colorScheme: 'dark' });
      await addon({});
      await page.waitForTimeout(400);
      expect('control: under the browser\'s own dark the deep one has the color of its rule', (await color('.md-deep')) === 'rgb(1, 2, 3)', await color('.md-deep'));
      await page.emulateMedia({ colorScheme: null });
      await addon({});
      expect('cleared: as written (deep)', JSON.stringify(await texts()) === JSON.stringify(deepBefore));

      // ---- 5. A query that names a feature that is answered and one that is not, against the browser ----
      await open('mixed');
      const rows = ['.mx', '.mx2', '.mx3'];
      const read = () => frame.locator('body').evaluate((_, rows) => rows.map((r) => getComputedStyle(document.querySelector(r)).color), rows);
      const plain = await read();
      const mixedTexts = await texts();
      for (const [name, real, ours] of [
        ['dark', { colorScheme: 'dark' }, { scheme: 'dark' }],
        ['reduce', { reducedMotion: 'reduce' }, { motion: 'reduce' }],
        ['dark and reduce', { colorScheme: 'dark', reducedMotion: 'reduce' }, { scheme: 'dark', motion: 'reduce' }],
      ]) {
        await addon({});
        await page.emulateMedia(real);
        await page.waitForTimeout(400);
        const byBrowser = await read();
        await page.emulateMedia({ colorScheme: null, reducedMotion: null });
        await addon(ours);
        await page.waitForTimeout(400);
        const byAddon = await read();
        expect(`${name}: the three rules read as they do under the browser's own emulation`, JSON.stringify(byBrowser) === JSON.stringify(byAddon), { byBrowser, byAddon });
        out.data[`mixed ${name}`] = byAddon;
      }
      expect('control: the rules are not all the same in every state', JSON.stringify(out.data['mixed dark and reduce']) !== JSON.stringify(plain) && JSON.stringify(out.data['mixed reduce']) !== JSON.stringify(plain));
      expect('a value that is no value of the feature (banana) is never true', out.data['mixed dark and reduce'][2] === plain[2], out.data['mixed dark and reduce']);
      await addon({ scheme: 'dark' });
      const mixedDark = await texts();
      expect('the query that has another feature too keeps that one as written', mixedDark.includes('(min-width: 0px) and (prefers-reduced-motion: reduce)'), mixedDark.filter((t) => /reduced|min-width: 0px/.test(t)));
      expect('and a value that is no value is left as written', mixedDark.includes('(prefers-color-scheme: banana)'), mixedDark.filter((t) => /banana/.test(t)));
      await addon({});
      expect('cleared: as written (mixed)', JSON.stringify(await texts()) === JSON.stringify(mixedTexts));

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
