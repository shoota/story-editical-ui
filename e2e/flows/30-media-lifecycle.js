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
      const DARK_TEXT = '(prefers-color-scheme: dark)';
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

      // While nothing is emulated the page's style sheets are not watched: a sheet that comes in is not walked (and not answered)
      await page.evaluate(() => {
        window.__heard = 0;
        window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/media-applied', () => window.__heard++);
      });
      const addSheet = (id) =>
        frame.locator('body').evaluate((_, id) => {
          const style = document.createElement('style');
          style.id = id;
          style.textContent = '@media (prefers-color-scheme: dark) { .md-none { color: rgb(1, 2, 3); } }';
          document.head.append(style);
        }, id);
      const sheetText = (id) => frame.locator(`style#${id}`).evaluate((el) => [...el.sheet.cssRules].map((r) => r.media?.mediaText));
      await addSheet('md-added-1');
      await page.waitForTimeout(1200);
      expect('nothing emulated: a sheet that comes in is not answered, and nobody is told', (await page.evaluate(() => window.__heard)) === 0 && JSON.stringify(await sheetText('md-added-1')) === JSON.stringify([DARK_TEXT]), { heard: await page.evaluate(() => window.__heard), text: await sheetText('md-added-1') });
      await addon({ scheme: 'dark' });
      await settle();
      const heardAfterAsk = await page.evaluate(() => window.__heard);
      expect('the sheet that was there is answered when something is asked for', JSON.stringify(await sheetText('md-added-1')) === JSON.stringify(['(min-width: 0px)']), await sheetText('md-added-1'));
      await addSheet('md-added-2');
      await page.waitForTimeout(1200);
      expect('emulating: a sheet that comes in is answered, and the manager is told', JSON.stringify(await sheetText('md-added-2')) === JSON.stringify(['(min-width: 0px)']) && (await page.evaluate(() => window.__heard)) > heardAfterAsk, { text: await sheetText('md-added-2'), heard: await page.evaluate(() => window.__heard), before: heardAfterAsk });
      const heardBeforePlain = await page.evaluate(() => window.__heard);
      await frame.locator('body').evaluate(() => {
        const style = document.createElement('style');
        style.id = 'md-plain-sheet';
        style.textContent = '.md-none { margin: 1px; }';
        document.head.append(style);
      });
      await page.waitForTimeout(1200);
      expect('a sheet with no query in it changes nothing, so the manager is not told again', (await page.evaluate(() => window.__heard)) === heardBeforePlain, { before: heardBeforePlain, after: await page.evaluate(() => window.__heard) });
      await addon({});
      await settle();
      expect('cleared: both are as written', JSON.stringify(await sheetText('md-added-1')) === JSON.stringify([DARK_TEXT]) && JSON.stringify(await sheetText('md-added-2')) === JSON.stringify([DARK_TEXT]));
      const heardCleared = await page.evaluate(() => window.__heard);
      await addSheet('md-added-3');
      await page.waitForTimeout(1200);
      expect('and after Clear the page is not watched again', (await page.evaluate(() => window.__heard)) === heardCleared && JSON.stringify(await sheetText('md-added-3')) === JSON.stringify([DARK_TEXT]), { heard: await page.evaluate(() => window.__heard), cleared: heardCleared });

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

      // ---- 3b. A sheet that is switched off through its own property while the emulation changes ----
      await open('screens-mediatemp--default', '#md-stage');
      const countsWith = await addon({ scheme: 'dark' });
      await settle();
      expect('the <style media> of .md-sm is answered', (await color('.md-sm')) === 'rgb(16, 0, 0)', await color('.md-sm'));
      await frame.locator('body').evaluate(() => {
        const style = [...document.querySelectorAll('style')].find((s) => s.textContent.includes('.md-sm'));
        window.__mdSheet = style.sheet;
        style.sheet.disabled = true;
      });
      const countsWithout = await addon({ scheme: 'light' });
      await settle();
      expect('a sheet that is switched off is not counted', countsWithout.named.scheme === countsWith.named.scheme - 1 && countsWithout.changed === countsWith.changed - 1, { with: [countsWith.named.scheme, countsWith.changed], without: [countsWithout.named.scheme, countsWithout.changed] });
      await frame.locator('body').evaluate(() => {
        window.__mdSheet.disabled = false;
      });
      await page.waitForTimeout(300);
      expect('a sheet that was off while the emulation changed is not left with the old answer when it comes back (light)', (await color('.md-sm')) === 'rgb(0, 0, 0)', await color('.md-sm'));
      await addon({});
      await settle();
      expect('and cleared, it is as written', (await color('.md-sm')) === 'rgb(0, 0, 0)' && (await frame.locator('body').evaluate(() => window.__mdSheet.media.mediaText)) === DARK_TEXT, await frame.locator('body').evaluate(() => window.__mdSheet.media.mediaText));

      // ---- 3c. Two choices in a row, before the answer to the first has come ----
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__origEmit = channel.emit.bind(channel);
        window.__slow = true;
        channel.emit = (name, ...args) =>
          name === 'story-editor/media-applied' && window.__slow ? setTimeout(() => window.__origEmit(name, ...args), 1500) : window.__origEmit(name, ...args);
      });
      const media = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      await media.getByRole('group', { name: 'Color scheme' }).getByRole('button', { name: 'Dark', exact: true }).click();
      await media.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduce', exact: true }).click();
      await page.waitForTimeout(3500);
      const opacity = (selector) => frame.locator(selector).evaluate((el) => getComputedStyle(el).opacity);
      expect('both choices stand, though the answer to the first had not come when the second was made', (await color('.md-s1')) === 'rgb(2, 0, 0)' && (await opacity('.md-m1')) === '0.5', { s1: await color('.md-s1'), m1: await opacity('.md-m1') });
      expect('and the panel shows both', (await media.getByRole('group', { name: 'Color scheme' }).getByRole('button', { name: 'Dark', exact: true }).getAttribute('aria-pressed')) === 'true' && (await media.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduce', exact: true }).getAttribute('aria-pressed')) === 'true');
      await frame.locator('body').evaluate(() => {
        window.__slow = false;
      });
      await addon({});
      await settle();

      // The preview starts again: the manager hears that it is ready and asks it what it has (control for the off flow)
      await media.getByRole('group', { name: 'Color scheme' }).getByRole('button', { name: 'Dark', exact: true }).click();
      await settle();
      await page.evaluate(() => {
        window.__setMedia = 0;
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          // The ask is counted and not sent, so that the preview answers nothing and the panel can only show what it knows
          if (name === 'story-editor/set-media') {
            window.__setMedia++;
            if (window.__dropSetMedia) return undefined;
          }
          return send(name, ...args);
        };
        window.__dropSetMedia = true;
        document.getElementById('storybook-preview-iframe').contentWindow.location.reload();
      });
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      expect('control: when the feature is on, a preview that started again is asked', (await page.evaluate(() => window.__setMedia)) >= 1, await page.evaluate(() => window.__setMedia));
      expect('the panel starts again from the browser\'s own preferences, not from the answer of the page that is gone', (await pressed('Color scheme', /^Browser/)) && !(await pressed('Color scheme', 'Dark')));
      await page.evaluate(() => {
        window.__dropSetMedia = false;
      });
      // The choice made before is not carried over: the next one is built on what the preview has now
      await media.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduce', exact: true }).click();
      await page.waitForTimeout(900);
      expect('a choice after that is not built on the one made for the page that is gone', (await color('.md-s1')) === 'rgb(1, 0, 0)' && (await opacity('.md-m1')) === '0.5', { s1: await color('.md-s1'), m1: await opacity('.md-m1') });
      await addon({});
      await settle();

      // ---- 3d. A sheet that is switched off is not counted, nor is the sheet it imports ----
      await open('screens-mediatemp--default', '#md-stage');
      const countsOn = await addon({ scheme: 'dark' });
      await settle();
      await frame.locator('body').evaluate(() => {
        window.__mdImporter = [...document.querySelectorAll('style')].find((s) => s.textContent.includes('@import'));
        window.__mdImporter.sheet.disabled = true;
      });
      const countsOff = await addon({ scheme: 'light' });
      await frame.locator('body').evaluate(() => window.__mdImporter.remove());
      await page.waitForTimeout(1000);
      const countsGone = await addon({ scheme: 'dark' });
      expect('a sheet that is switched off, and the one it imports, are counted as a page without them', countsOff.named.scheme === countsGone.named.scheme && countsOff.changed === countsGone.changed && countsOn.named.scheme > countsGone.named.scheme, { on: [countsOn.named.scheme, countsOn.changed], off: [countsOff.named.scheme, countsOff.changed], gone: [countsGone.named.scheme, countsGone.changed] });
      await addon({});
      await settle();

      // ---- 3e. A sheet that left the page while it held our text is put back on Clear ----
      await open('screens-mediatemp--default', '#md-stage');
      await addon({ scheme: 'dark' });
      await settle();
      const heldWhenGone = await frame.locator('body').evaluate(() => {
        const style = [...document.querySelectorAll('style')].find((s) => s.textContent.includes('.md-sm'));
        window.__mdGone = style.sheet;
        const text = window.__mdGone.media.mediaText;
        style.remove();
        return text;
      });
      expect('the sheet held the constant when it left the page', heldWhenGone === '(min-width: 0px)', heldWhenGone);
      await page.waitForTimeout(800);
      await addon({});
      await settle();
      const backWhenGone = await frame.locator('body').evaluate(() => window.__mdGone.media.mediaText);
      expect('and Clear puts the page\'s text back in it, though it is no longer in the page', backWhenGone === DARK_TEXT, backWhenGone);

      // ---- 3f. A browser that does not take the text we write ----
      await open('screens-mediatemp--default', '#md-stage');
      const asWritten = await listTexts();
      await frame.locator('body').evaluate(() => {
        const real = window.matchMedia.bind(window);
        window.__mdRealMatch = window.matchMedia;
        window.matchMedia = (text) => (String(text).includes('min-width: 0px') ? { media: 'not all', matches: false } : real(text));
      });
      const refused = await addon({ scheme: 'dark' });
      await settle();
      expect('texts that the browser would not take are not left in place', JSON.stringify(await listTexts()) === JSON.stringify(asWritten));
      expect('and the report counts them as skipped, not as changed', refused.changed === 0 && refused.skipped > 0, { changed: refused.changed, skipped: refused.skipped });
      await frame.locator('body').evaluate(() => {
        window.matchMedia = window.__mdRealMatch;
      });
      await addon({});
      await settle();

      // ---- 3g. A panel that is opened after the preview was ready shows what the page asks about ----
      await page.emulateMedia({ colorScheme: null, reducedMotion: null, forcedColors: null });
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-mediatemp--default&addonPanel=storybook/controls/panel', { timeout: 60000 });
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(3000);
      expect('control: another panel is open, so the Media section is not mounted yet', (await page.getByRole('heading', { name: 'Media', exact: true }).count()) === 0);
      await page.getByRole('tab', { name: 'Story Editor' }).click();
      await page.waitForTimeout(1200);
      const lateCounts = await panel.getByText(/media quer(y|ies) in the page's style sheets asks?\b/).count();
      expect('the panel, opened late, says how many queries ask about each feature', lateCounts === 3, lateCounts);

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

      // ---- 4b. A sheet comes in while a state is forced and the emulation is on ----
      await open('screens-mediatemp--late', '#md-stage');
      await editMode(true);
      await frame.locator('.md-late').click({ position: { x: 2, y: 2 } });
      await page.waitForTimeout(800);
      await park();
      await hoverToggle.click();
      await page.waitForTimeout(800);
      await addon({ scheme: 'dark' });
      await settle();
      await frame.locator('body').evaluate(() => window.__mdAddLate());
      await page.waitForTimeout(1500);
      expect('forced :hover, dark on, then a sheet comes in: the copy of its rule has the nested query as the emulation answers it', (await color('.md-late')) === 'rgb(27, 3, 0)', await color('.md-late'));
      await addon({});
      await settle();
      await page.waitForTimeout(500);
      expect('and with the emulation cleared it is the hover rule again', (await color('.md-late')) === 'rgb(27, 2, 0)', await color('.md-late'));
      await clearStates();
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
      // The same ask again (the browser's own preferences, which is what the page has) changes nothing on the page
      await addon({});
      await page.waitForTimeout(600);
      await panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) }).getByRole('group', { name: 'Motion' }).getByRole('button', { name: /^Browser/ }).click();
      await page.waitForTimeout(800);
      expect('an ask that changes nothing tells nobody, and no result is marked out of date', JSON.stringify(await staleCounts()) === JSON.stringify({ contrast: 0, a11y: 0, tokenlint: 0, csscoverage: 0 }) && (await notes()) === 0, { told: await staleCounts(), notes: await notes() });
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

      // ---- 6. The features arrive after the preview was ready ----
      // The dev server's answer about what is switched on is held back for 4 s, so the preview is ready first and the manager has
      // nothing to ask with; the section that appears when the answer comes must ask for itself
      await page.addInitScript(() => {
        if (sessionStorage.getItem('md-hold-features') !== '1') return;
        const held = (event) => typeof event.data === 'string' && event.data.includes('story-editor/response') && event.data.includes('features');
        const add = WebSocket.prototype.addEventListener;
        WebSocket.prototype.addEventListener = function (type, listener, options) {
          if (type !== 'message' || typeof listener !== 'function') return add.call(this, type, listener, options);
          return add.call(this, type, (event) => (held(event) ? setTimeout(() => listener.call(this, event), 4000) : listener.call(this, event)), options);
        };
        const descriptor = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');
        Object.defineProperty(WebSocket.prototype, 'onmessage', {
          ...descriptor,
          set(listener) {
            descriptor.set.call(this, typeof listener === 'function' ? (event) => (held(event) ? setTimeout(() => listener.call(this, event), 4000) : listener.call(this, event)) : listener);
          },
        });
      });
      await page.evaluate(() => sessionStorage.setItem('md-hold-features', '1'));
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-mediatemp--default&addonPanel=story-editor/panel', { timeout: 60000 });
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(1500);
      expect('control: 1.5 s after the page came up, the features are not known and there is no Media section', (await page.getByRole('heading', { name: 'Media', exact: true }).count()) === 0);
      await page.waitForTimeout(7000);
      expect('control: the section is there once the answer has come', (await page.getByRole('heading', { name: 'Media', exact: true }).count()) === 1);
      await page.waitForTimeout(1500);
      const heldCounts = await panel.getByText(/media quer(y|ies) in the page's style sheets asks?\b/).count();
      expect('and, though the preview was ready long before, it says how many queries ask about each feature', heldCounts === 3, heldCounts);
      await page.evaluate(() => sessionStorage.removeItem('md-hold-features'));

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
