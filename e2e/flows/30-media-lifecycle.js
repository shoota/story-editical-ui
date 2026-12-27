// Media emulation (M8, `mediaEmulation`), part 3: what happens over time. A style sheet that comes in
// after the emulation is on is answered too (and put back by Clear); the emulation follows the story
// the canvas changes to; a text that the page writes over one the emulation wrote is the page's own,
// and stays when the emulation is cleared; a reload ends it; a state forced from the panel (a copy of
// the rule) follows the emulation, in both orders, and gives the same colors as really hovering under
// the browser's own emulation; and the checks that hold a result (contrast, accessibility, token lint,
// CSS coverage) are told that the page changed, once each, and say nothing when they hold nothing.
// Port 6007; the fixture is copied into examples/radix-themes/src/screens/ for the run. Writes no file.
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

      const open = async (story, anchor) => {
        await page.emulateMedia({ colorScheme: null, reducedMotion: null, forcedColors: null });
        await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(anchor).first().waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const addon = (emulation) =>
        page.evaluate(
          (emulation) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const on = (message) => {
                channel.off('story-editor/media-applied', on);
                resolve(message);
              };
              channel.on('story-editor/media-applied', on);
              channel.emit('story-editor/set-media', emulation);
            }),
          emulation,
        );
      const settle = () => page.waitForTimeout(500);
      const color = (selector) => frame.locator(selector).evaluate((el) => getComputedStyle(el).color);
      /** Every media list of the page, as text, in the order of the sheets */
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
      /** The media rule that holds the rule for a selector (the fixture has one per selector) */
      const mediaTextFor = (selector) =>
        frame.locator('body').evaluate((_, selector) => {
          const found = [];
          const walk = (rules) => {
            for (const rule of rules) {
              if (rule instanceof CSSMediaRule && [...rule.cssRules].some((r) => r.selectorText === selector)) found.push(rule.media.mediaText);
              if (rule.cssRules) walk(rule.cssRules);
            }
          };
          for (const sheet of document.styleSheets) {
            try {
              walk(sheet.cssRules);
            } catch {
              // another origin
            }
          }
          return found;
        }, selector);
      const writeMediaFor = (selector, text) =>
        frame.locator('body').evaluate(
          (_, [selector, text]) => {
            const walk = (rules) => {
              for (const rule of rules) {
                if (rule instanceof CSSMediaRule && [...rule.cssRules].some((r) => r.selectorText === selector)) {
                  rule.media.mediaText = text;
                  return true;
                }
                if (rule.cssRules && walk(rule.cssRules)) return true;
              }
              return false;
            };
            for (const sheet of document.styleSheets) {
              try {
                if (walk(sheet.cssRules)) return true;
              } catch {
                // another origin
              }
            }
            return false;
          },
          [selector, text],
        );

      // ---- 1. A style sheet that comes in later, and a story that changes ----
      await open('screens-mediatemp--default', '#md-stage');
      const texts0 = await listTexts();
      await addon({ scheme: 'dark' });
      await settle();
      expect('dark is on in the first story', (await color('.md-s1')) === 'rgb(2, 0, 0)', await color('.md-s1'));
      await page.locator('[data-item-id="screens-mediatemp--late"]').first().click();
      await frame.locator('#md-stage .md-late').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForTimeout(1500);
      await frame.locator('body').evaluate(() => window.__mdAddLate());
      await page.waitForTimeout(1200);
      expect('a sheet that came in after the emulation was on is answered (and the story that changed)', (await color('.md-late')) === 'rgb(27, 0, 0)', await color('.md-late'));
      const lateTexts = await frame.locator('style#md-late-sheet').evaluate((el) => [...el.sheet.cssRules].filter((r) => r instanceof CSSMediaRule).map((r) => r.media.mediaText));
      expect('its query holds the constant', lateTexts.length === 1 && lateTexts[0] === '(min-width: 0px)', lateTexts);
      await addon({});
      await settle();
      const lateBack = await frame.locator('style#md-late-sheet').evaluate((el) => [...el.sheet.cssRules].filter((r) => r instanceof CSSMediaRule).map((r) => r.media.mediaText));
      expect('after Clear the late sheet has the query the page wrote', lateBack.length === 1 && lateBack[0] === '(prefers-color-scheme: dark)' && (await color('.md-late')) === 'rgb(27, 1, 0)', { lateBack, color: await color('.md-late') });

      // ---- 2. A text the page writes over ours is the page's ----
      await open('screens-mediatemp--default', '#md-stage');
      await addon({ scheme: 'dark' });
      await settle();
      expect('the rule of .md-s1 holds the constant', JSON.stringify(await mediaTextFor('.md-s1')) === '["(min-width: 0px)"]', await mediaTextFor('.md-s1'));
      expect('the page can write its own text', await writeMediaFor('.md-s1', '(prefers-color-scheme: dark) and (min-width: 5px)'));
      await addon({ scheme: 'dark' });
      await settle();
      expect('the page\'s new text is answered (it is the original now)', JSON.stringify(await mediaTextFor('.md-s1')) === '["(min-width: 0px) and (min-width: 5px)"]', await mediaTextFor('.md-s1'));
      await addon({});
      await settle();
      expect('after Clear the page\'s own text is back, not the text the page had first', JSON.stringify(await mediaTextFor('.md-s1')) === '["(prefers-color-scheme: dark) and (min-width: 5px)"]', await mediaTextFor('.md-s1'));
      // A text that names nothing, written over ours, stays as it is
      await addon({ scheme: 'dark' });
      await settle();
      expect('the page can write a text that names nothing over one of ours', await writeMediaFor('.md-s4', '(min-width: 123px)'));
      await addon({ scheme: 'dark' });
      await settle();
      expect('a text that names no feature is left as the page wrote it', JSON.stringify(await mediaTextFor('.md-s4')) === '["(min-width: 123px)"]', await mediaTextFor('.md-s4'));
      await addon({});
      await settle();
      expect('and still is after Clear', JSON.stringify(await mediaTextFor('.md-s4')) === '["(min-width: 123px)"]', await mediaTextFor('.md-s4'));

      // ---- 3. A reload ends it ----
      await addon({ scheme: 'dark', motion: 'reduce' });
      await settle();
      await page.reload();
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      const pressed = async (name, button) => (await section.getByRole('group', { name }).getByRole('button', { name: button }).getAttribute('aria-pressed')) === 'true';
      expect('after a reload the preview is as the browser has it', (await color('.md-s1')) === 'rgb(1, 0, 0)' && JSON.stringify(await listTexts()) === JSON.stringify(texts0), await color('.md-s1'));
      expect('and the panel says so', (await pressed('Color scheme', /^Browser/)) && (await pressed('Motion', /^Browser/)));

      // The preview starts again: the manager hears that it is ready and asks it what it has (control for the off flow)
      await page.evaluate(() => {
        window.__setMedia = 0;
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          if (name === 'story-editor/set-media') window.__setMedia++;
          return send(name, ...args);
        };
        document.getElementById('storybook-preview-iframe').contentWindow.location.reload();
      });
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      expect('control: when the feature is on, a preview that started again is asked', (await page.evaluate(() => window.__setMedia)) >= 1, await page.evaluate(() => window.__setMedia));

      // ---- 4. A state forced from the panel, in both orders ----
      const hoverLight = await (async () => {
        await frame.locator('.md-ps').hover();
        await page.waitForTimeout(300);
        const c = await color('.md-ps');
        await page.mouse.move(2, 2);
        return c;
      })();
      await page.emulateMedia({ colorScheme: 'dark' });
      await frame.locator('.md-ps').hover();
      await page.waitForTimeout(300);
      const hoverDark = await color('.md-ps');
      await page.mouse.move(2, 2);
      await page.emulateMedia({ colorScheme: null });
      await page.waitForTimeout(300);
      expect('control, really hovered: the nested query decides (light, then dark)', hoverLight === 'rgb(26, 2, 0)' && hoverDark === 'rgb(26, 3, 0)', { hoverLight, hoverDark });

      const park = async () => {
        await page.mouse.move(2, 2);
        await page.waitForTimeout(450);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const hoverToggle = panel.getByRole('button', { name: ':hover', exact: true });
      const clearStates = async () => {
        if ((await hoverToggle.getAttribute('aria-pressed')) === 'true') await hoverToggle.click();
        await page.waitForTimeout(500);
      };
      await editMode(true);
      await frame.locator('.md-ps').click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(800);
      await park();
      expect('the rest color of the element', (await color('.md-ps')) === 'rgb(26, 1, 0)', await color('.md-ps'));

      // forced, then emulated
      await hoverToggle.click();
      await page.waitForTimeout(800);
      expect('forced :hover, no emulation: the hover rule', (await color('.md-ps')) === 'rgb(26, 2, 0)', await color('.md-ps'));
      await addon({ scheme: 'dark' });
      await settle();
      await page.waitForTimeout(500);
      expect('forced, then dark: the copy of the rule has the nested query as the emulation answers it', (await color('.md-ps')) === 'rgb(26, 3, 0)', await color('.md-ps'));
      await addon({ scheme: 'light' });
      await settle();
      await page.waitForTimeout(500);
      expect('then light: back to the hover rule', (await color('.md-ps')) === 'rgb(26, 2, 0)', await color('.md-ps'));
      await addon({});
      await settle();
      await clearStates();
      expect('everything cleared: the rest color', (await color('.md-ps')) === 'rgb(26, 1, 0)', await color('.md-ps'));

      // emulated, then forced
      await addon({ scheme: 'dark' });
      await settle();
      await hoverToggle.click();
      await page.waitForTimeout(800);
      expect('dark, then forced :hover: the copy is made from the rule as the page wrote it', (await color('.md-ps')) === 'rgb(26, 3, 0)', await color('.md-ps'));
      await addon({});
      await settle();
      await page.waitForTimeout(500);
      expect('and with the emulation cleared the forced state is the hover rule again', (await color('.md-ps')) === 'rgb(26, 2, 0)', await color('.md-ps'));
      await clearStates();
      expect('cleared: the rest color', (await color('.md-ps')) === 'rgb(26, 1, 0)', await color('.md-ps'));
      await editMode(false);

      // ---- 5. The checks that hold a result are told ----
      await open('screens-mediatemp--default', '#md-stage');
      await page.evaluate(() => {
        window.__stale = { contrast: 0, a11y: 0, tokenlint: 0, csscoverage: 0 };
        for (const name of Object.keys(window.__stale)) {
          window.__STORYBOOK_ADDONS_CHANNEL__.on(`story-editor/${name}-stale`, () => window.__stale[name]++);
        }
      });
      const staleCounts = () => page.evaluate(() => ({ ...window.__stale }));
      const notes = () => panel.getByText('The page changed since this check').count();
      // Nothing held: nothing is said
      await addon({ scheme: 'dark' });
      await settle();
      await addon({});
      await settle();
      expect('with no check held, a change of the emulation tells nobody', JSON.stringify(await staleCounts()) === JSON.stringify({ contrast: 0, a11y: 0, tokenlint: 0, csscoverage: 0 }) && (await notes()) === 0, await staleCounts());

      const heading = (name) => panel.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
      await heading('Contrast').getByRole('button', { name: /^Check (contrast|again)$/ }).click();
      await page.waitForTimeout(2500);
      await heading('Accessibility').getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
      await page.waitForTimeout(2500);
      await heading('Token lint').getByRole('button', { name: /^Check (tokens|again)$/ }).click();
      await page.waitForTimeout(2500);
      await heading('CSS coverage').getByRole('button', { name: /^Check (coverage|again)$/ }).click();
      await page.waitForTimeout(2500);
      expect('four checks hold a result and none is out of date', (await notes()) === 0, await notes());
      expect('and nobody was told', JSON.stringify(await staleCounts()) === JSON.stringify({ contrast: 0, a11y: 0, tokenlint: 0, csscoverage: 0 }), await staleCounts());
      await addon({ scheme: 'dark' });
      await page.waitForTimeout(1000);
      const told = await staleCounts();
      expect('a change of the emulation tells each of the four, once', JSON.stringify(told) === JSON.stringify({ contrast: 1, a11y: 1, tokenlint: 1, csscoverage: 1 }), told);
      expect('and each panel says that the page changed', (await notes()) === 4, await notes());
      await addon({ motion: 'reduce' });
      await page.waitForTimeout(1000);
      expect('a second change has nobody left to tell', JSON.stringify(await staleCounts()) === JSON.stringify(told), await staleCounts());
      await addon({});
      await settle();

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
