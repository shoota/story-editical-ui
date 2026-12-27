// Media emulation (M8, `mediaEmulation`), part 1: the fixture. e2e/fixtures/MediaTemp.stories.tsx asks
// about the user's preferences in every form the emulation has to read (a value, no value, `not`,
// `and`, `or`, a list, `@layer`, `@supports`, a nested rule, the media of a `<style>`, of a
// `<link>` and of an `@import`), and the value of each element under each preference is worked out
// below from the fixture's own comment, not read off a run. The panel's buttons set the preferences,
// the page is read back, and clearing puts every media query back as the page wrote it. Port 6007; the
// fixture is copied into examples/radix-themes/src/screens/ for the run. Writes no file.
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

      await page.goto('http://127.0.0.1:6007/?path=/story/screens-mediatemp--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      expect('the section is there', (await section.count()) === 1);

      // ---- What each element computes to, from the comment of the fixture ----
      const rgb = (r, g, b) => `rgb(${r}, ${g}, ${b})`;
      const clear = 'rgba(0, 0, 0, 0)';
      /** [class, property, value] for a state: `dark`, `reduce` and `active` say what the page is asked */
      const expected = ({ dark, reduce, active }) => [
        ['md-s1', 'color', dark ? rgb(2, 0, 0) : rgb(1, 0, 0)],
        ['md-s2', 'outlineWidth', '2px'],
        ['md-s3', 'backgroundColor', dark ? clear : rgb(3, 0, 0)],
        ['md-s4', 'color', dark ? rgb(4, 0, 0) : rgb(4, 1, 0)],
        ['md-s5', 'color', dark ? rgb(5, 1, 0) : rgb(5, 0, 0)],
        ['md-s6', 'color', dark ? rgb(6, 0, 0) : rgb(6, 1, 0)],
        ['md-s7', 'color', dark ? rgb(7, 0, 0) : rgb(7, 1, 0)],
        ['md-s8', 'color', dark ? rgb(8, 0, 0) : rgb(8, 1, 0)],
        ['md-s9', 'color', dark || reduce ? rgb(9, 0, 0) : rgb(9, 1, 0)],
        ['md-s10', 'color', dark ? rgb(10, 0, 0) : rgb(10, 1, 0)],
        ['md-s11', 'color', dark ? rgb(11, 1, 0) : rgb(11, 0, 0)],
        ['md-m1', 'opacity', reduce ? '0.5' : '1'],
        ['md-m2', 'borderTopWidth', reduce ? '1px' : '2px'],
        ['md-m3', 'color', reduce ? rgb(12, 0, 0) : rgb(12, 1, 0)],
        // Radix Themes' own rule (`@media (prefers-reduced-motion: no-preference)` on an open popper)
        ['md-radix', 'animationDuration', reduce ? '0s' : '0.16s'],
        ['md-cov', 'marginLeft', dark ? '1px' : '0px'],
        ['md-f1', 'color', active ? rgb(13, 0, 0) : rgb(13, 1, 0)],
        ['md-f1', 'outlineStyle', active ? 'solid' : 'none'],
        ['md-f2', 'color', active ? rgb(14, 1, 0) : rgb(14, 0, 0)],
        ['md-f3', 'color', active ? rgb(15, 0, 0) : rgb(15, 1, 0)],
        ['md-sm', 'color', dark ? rgb(16, 0, 0) : rgb(0, 0, 0)],
        ['md-lk', 'color', dark ? rgb(17, 0, 0) : rgb(0, 0, 0)],
        ['md-im', 'color', dark ? rgb(18, 0, 0) : rgb(0, 0, 0)],
        ['md-cross', 'color', dark ? rgb(20, 0, 0) : rgb(0, 0, 0)],
        // What the emulation does not reach stays as the browser has it
        ['md-ld', 'color', rgb(22, 0, 0)],
        ['md-cross2', 'color', rgb(0, 0, 0)],
      ];
      const readAll = (rows) =>
        frame.locator('body').evaluate(
          (_, rows) => rows.map(([cls, prop]) => getComputedStyle(document.querySelector(`.${cls}`))[prop]),
          rows,
        );
      const check = async (label, state) => {
        const rows = expected(state);
        const got = await readAll(rows);
        const gotWrong = rows.map((row, i) => (got[i] !== row[2] ? `${row[0]}.${row[1]} is ${got[i]}, wants ${row[2]}` : null)).filter(Boolean);
        expect(`${label}: every element computes what the fixture says`, gotWrong.length === 0, gotWrong.slice(0, 8));
      };

      /** Every media list of the page, as the page's own sheets write it (the ones the page may read) */
      const listTexts = () =>
        frame.locator('body').evaluate(() => {
          const out = [];
          const seen = new Set();
          const visit = (sheet) => {
            if (seen.has(sheet)) return;
            seen.add(sheet);
            out.push(`sheet:${sheet.media.mediaText}`);
            let rules;
            try {
              rules = sheet.cssRules;
            } catch {
              return;
            }
            const walk = (list) => {
              for (const rule of list) {
                if (rule instanceof CSSImportRule) {
                  out.push(`import:${rule.media.mediaText}`);
                  if (rule.styleSheet) visit(rule.styleSheet);
                } else {
                  if (rule instanceof CSSMediaRule) out.push(`media:${rule.media.mediaText}`);
                  if (rule.cssRules) walk(rule.cssRules);
                }
              }
            };
            walk(rules);
          };
          for (const sheet of document.styleSheets) visit(sheet);
          return out;
        });
      const texts0 = await listTexts();
      const naming = (texts, feature) => texts.filter((t) => t.includes(feature)).length;
      const asked = { scheme: naming(texts0, 'prefers-color-scheme'), motion: naming(texts0, 'prefers-reduced-motion'), forced: naming(texts0, 'forced-colors') };
      expect('the fixture has queries that name the features (the page as it was written)', asked.scheme >= 16 && asked.motion >= 5 && asked.forced === 3, asked);
      out.data.asked = asked;
      const html0 = await frame.locator('body').evaluate(() => document.documentElement.outerHTML);
      // Nothing in the page's DOM changes: no node, no attribute, no text
      await frame.locator('body').evaluate(() => {
        window.__records = [];
        new MutationObserver((records) => {
          for (const r of records) {
            const target = r.target instanceof Element ? r.target : r.target.parentElement;
            if (target?.closest('[data-se-ui]')) continue;
            if (r.type === 'attributes' && r.attributeName?.startsWith('data-se-')) continue;
            window.__records.push(`${r.type}:${r.attributeName ?? ''}:${target?.tagName}`);
          }
        }).observe(document, { subtree: true, attributes: true, childList: true, characterData: true });
      });

      // ---- The page as the browser has it ----
      await check('before anything', { dark: false, reduce: false, active: false });
      const group = (name) => section.getByRole('group', { name });
      const pressed = async (name, button) => (await group(name).getByRole('button', { name: button }).getAttribute('aria-pressed')) === 'true';
      expect('the browser is chosen for each preference', (await pressed('Color scheme', /^Browser/)) && (await pressed('Motion', /^Browser/)) && (await pressed('Forced colors', /^Browser/)));
      expect('the buttons say what the browser has', (await group('Color scheme').getByRole('button', { name: 'Browser (light)' }).count()) === 1 && (await group('Motion').getByRole('button', { name: 'Browser (no-preference)' }).count()) === 1 && (await group('Forced colors').getByRole('button', { name: 'Browser (none)' }).count()) === 1);
      const notes = await section.innerText();
      expect('the panel says how many queries ask about each (the count is the one read from the page above)', notes.includes(`${asked.scheme} media queries in the page's style sheets ask about prefers-color-scheme`) && notes.includes(`${asked.motion} media queries in the page's style sheets ask about prefers-reduced-motion`) && notes.includes(`${asked.forced} media queries in the page's style sheets ask about forced-colors`), { asked, notes: notes.slice(0, 700) });
      expect('with nothing emulated there is no "Clear" and no count of what changed', (await section.getByRole('button', { name: 'Clear' }).count()) === 0 && (await section.getByLabel('Emulated').count()) === 0);

      // ---- The panel's buttons ----
      await group('Color scheme').getByRole('button', { name: 'Dark', exact: true }).click();
      await page.waitForTimeout(800);
      await check('dark', { dark: true, reduce: false, active: false });
      expect('the button for dark is the one that is pressed', (await pressed('Color scheme', 'Dark')) && !(await pressed('Color scheme', /^Browser/)));
      expect('the panel says how many it changed (every query that names the color scheme)', (await section.getByLabel('Emulated').innerText()) === `Changed ${asked.scheme} media queries.`, await section.getByLabel('Emulated').innerText().catch(() => ''));
      expect('and that one style sheet could not be read (the one from another origin)', /1 style sheet could not be read/.test(await section.getByLabel('Unreadable').innerText().catch(() => '')));
      const texts1 = await listTexts();
      expect('the text of a query now has the constant', texts1.some((t) => t === 'media:(min-width: 0px)') && texts1.some((t) => t.includes('(not (min-width: 0px))')), texts1.filter((t) => /min-width: 0px/.test(t)).length);

      await group('Motion').getByRole('button', { name: 'Reduce' }).click();
      await page.waitForTimeout(800);
      await check('dark and reduce', { dark: true, reduce: true, active: false });
      await group('Forced colors').getByRole('button', { name: 'Active' }).click();
      await page.waitForTimeout(800);
      await check('dark, reduce and active', { dark: true, reduce: true, active: true });
      expect('the panel says what it does not reach', /Not emulated: script that calls matchMedia/.test(await section.innerText()));

      await group('Color scheme').getByRole('button', { name: 'Light', exact: true }).click();
      await page.waitForTimeout(800);
      await check('light, reduce and active', { dark: false, reduce: true, active: true });
      await group('Color scheme').getByRole('button', { name: /^Browser/ }).click();
      await page.waitForTimeout(500);
      await group('Motion').getByRole('button', { name: 'No preference' }).click();
      await page.waitForTimeout(500);
      await check('no preference and active', { dark: false, reduce: false, active: true });
      await group('Forced colors').getByRole('button', { name: 'None', exact: true }).click();
      await page.waitForTimeout(500);
      await check('forced colors none', { dark: false, reduce: false, active: false });

      // ---- Clear puts every query back as the page wrote it ----
      await group('Color scheme').getByRole('button', { name: 'Dark', exact: true }).click();
      await page.waitForTimeout(500);
      await section.getByRole('button', { name: 'Clear' }).click();
      await page.waitForTimeout(800);
      await check('after Clear', { dark: false, reduce: false, active: false });
      const texts2 = await listTexts();
      expect('every media query reads as the page wrote it', JSON.stringify(texts2) === JSON.stringify(texts0), { before: texts0.length, after: texts2.length, changed: texts2.filter((t, i) => t !== texts0[i]).slice(0, 4) });
      expect('"Clear" is gone with nothing emulated', (await section.getByRole('button', { name: 'Clear' }).count()) === 0);
      expect('the browser is chosen again', (await pressed('Color scheme', /^Browser/)) && (await pressed('Motion', /^Browser/)) && (await pressed('Forced colors', /^Browser/)));

      // ---- The page's DOM was not written to ----
      const records = await frame.locator('body').evaluate(() => window.__records);
      expect('no node, attribute or text of the page changed (the queries are in the CSSOM)', records.length === 0, records.slice(0, 6));
      expect('the document is the same text after all of it', (await frame.locator('body').evaluate(() => document.documentElement.outerHTML)) === html0);

      // ---- Another story: the section stays, and so does what was chosen ----
      await group('Color scheme').getByRole('button', { name: 'Dark', exact: true }).click();
      await page.waitForTimeout(500);
      await page.locator('[data-item-id="screens-mediatemp--other"]').first().click();
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForTimeout(1500);
      expect('what was chosen stays while the story changes (it is the preview\'s)', await pressed('Color scheme', 'Dark'));
      const otherReport = await section.getByLabel('Emulated').innerText().catch(() => '');
      expect('and the page is still answering (its own queries are rewritten)', /Changed \d+ media quer/.test(otherReport), otherReport);
      await section.getByRole('button', { name: 'Clear' }).click();
      await page.waitForTimeout(500);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
