// Media emulation (M8, `mediaEmulation`), part 4: what reads the page's style sheets while the emulation
// is on. The labels of a rule's context (the token and class catalogs, the breakpoints, the themes) are
// what the page wrote: never the constant the emulation put in its place (a query that names the color
// scheme is still a query that names the color scheme, so the themes still count it, and
// `(prefers-color-scheme: dark) and (min-width: 100px)` still has its breakpoint). The checks that
// ask which rules are in force follow what the canvas shows, on purpose: the token lint counts the rules
// of a dark-only query when the canvas is dark, whatever the browser prefers, and gives the report
// that the browser's own emulation gives.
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
      const story = 'screens-mediatemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);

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
      const settle = () => page.waitForTimeout(600);
      /** One request and its answer, as the channel carries it */
      const ask = (request, answer, payload) =>
        page.evaluate(
          ([request, answer, storyId, payload]) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const requestId = `flow-${Math.random()}`;
              const on = (message) => {
                if (payload === undefined && message?.requestId !== requestId) return;
                channel.off(answer, on);
                resolve(message);
              };
              channel.on(answer, on);
              channel.emit(request, payload ?? { requestId, storyId });
            }),
          [request, answer, story, payload],
        );
      /** Every `context` list in an answer, however deep */
      const contextsOf = (value, found = new Set()) => {
        if (Array.isArray(value)) value.forEach((item) => contextsOf(item, found));
        else if (value && typeof value === 'object') {
          for (const [key, item] of Object.entries(value)) {
            if (key === 'context' && Array.isArray(item)) item.forEach((text) => found.add(String(text)));
            else contextsOf(item, found);
          }
        }
        return found;
      };
      const readAll = async () => {
        // The preview sends a catalog when it changed: what it sent last is the catalog the page has
        await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/request-catalogs', { tokens: true, classes: true }));
        await page.waitForTimeout(700);
        const catalogs = await page.evaluate(() => ({ ...window.__catalogs }));
        expect('the catalogs are known', Boolean(catalogs.tokens) && Boolean(catalogs.classes), Object.keys(catalogs));
        const viewports = await ask('story-editor/viewports', 'story-editor/viewports-done');
        const themes = await ask('story-editor/themes', 'story-editor/themes-done');
        const lint = await ask('story-editor/tokenlint', 'story-editor/tokenlint-done');
        const { requestId: _a, ...viewportsBody } = viewports;
        const { requestId: _b, ...themesBody } = themes;
        return {
          contexts: [...contextsOf(catalogs)].sort(),
          viewports: viewportsBody,
          themes: themesBody,
          lint: lint.ok ? lint.report : lint,
          catalogs,
        };
      };

      await page.evaluate(() => {
        window.__catalogs = {};
        window.__sent = 0;
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.on('story-editor/tokens', (message) => ((window.__catalogs.tokens = message), window.__sent++));
        channel.on('story-editor/classes', (message) => ((window.__catalogs.classes = message), window.__sent++));
      });
      const base = await readAll();
      out.data.baseContexts = base.contexts.filter((c) => /prefers|min-width/.test(c));
      expect('the page, as it is: the catalogs have the context of the dark-only token', base.contexts.some((c) => c.includes('prefers-color-scheme: dark')), base.contexts.slice(0, 6));
      expect('and the breakpoint of the query that names the scheme and a width', JSON.stringify(base.viewports).includes('100'), base.viewports);
      expect('and the themes count the rules that wait for the system\'s color scheme', typeof base.themes.preferenceRules === 'number' && base.themes.preferenceRules > 0, base.themes.preferenceRules);
      expect('and the token lint answered', typeof base.lint.rules === 'number', base.lint);
      out.data.base = { preferenceRules: base.themes.preferenceRules, breakpoints: base.viewports.breakpoints?.length, lintRules: base.lint.rules };

      // A sheet that is switched off is read by nothing but the emulation (which has to put its queries right for when it
      // comes back): the catalogs do not list what only it has, and do list what a sheet that is on has
      await frame.locator('body').evaluate(() => {
        for (const [id, off] of [['md-off-sheet', true], ['md-on-sheet', false]]) {
          const style = document.createElement('style');
          style.id = id;
          style.textContent = `:root { --${id}-token: 1px; } .${id}-class { color: red; }`;
          document.head.append(style);
          style.sheet.disabled = off;
        }
      });
      await page.waitForTimeout(900);
      const withSheets = JSON.stringify((await readAll()).catalogs);
      expect('control: the catalogs list the token and the class of a sheet that is on', withSheets.includes('md-on-sheet-token') && withSheets.includes('md-on-sheet-class'), withSheets.length);
      expect('a sheet that is switched off is in no catalog', !withSheets.includes('md-off-sheet-token') && !withSheets.includes('md-off-sheet-class'));
      await frame.locator('body').evaluate(() => {
        document.getElementById('md-off-sheet').remove();
        document.getElementById('md-on-sheet').remove();
      });
      await page.waitForTimeout(900);

      // The browser's own emulation, read the same way: what the lint says about each state
      const real = {};
      for (const [name, emulation] of [
        ['dark', { colorScheme: 'dark' }],
        ['reduce', { reducedMotion: 'reduce' }],
        ['dark and reduce', { colorScheme: 'dark', reducedMotion: 'reduce' }],
        ['active', { forcedColors: 'active' }],
      ]) {
        await page.emulateMedia(emulation);
        await settle();
        real[name] = (await readAll()).lint;
        await page.emulateMedia({ colorScheme: null, reducedMotion: null, forcedColors: null });
        await settle();
      }
      expect('control: the lint of the page is not the same in every state of the browser (dark has more rules)', real.dark.rules > base.lint.rules && JSON.stringify(real.reduce) !== JSON.stringify(base.lint), { base: base.lint.rules, dark: real.dark.rules, reduce: real.reduce.rules });

      const states = [
        ['dark', { scheme: 'dark' }],
        ['reduce', { motion: 'reduce' }],
        ['dark and reduce', { scheme: 'dark', motion: 'reduce' }],
        ['active', { forced: 'active' }],
      ];
      for (const [name, emulation] of states) {
        await addon(emulation);
        await settle();
        const now = await readAll();
        expect(`${name}: the contexts are what the page wrote`, JSON.stringify(now.contexts) === JSON.stringify(base.contexts), { added: now.contexts.filter((c) => !base.contexts.includes(c)).slice(0, 4), lost: base.contexts.filter((c) => !now.contexts.includes(c)).slice(0, 4) });
        expect(`${name}: no context is a constant`, now.contexts.every((c) => !/min-width: 0px\)/.test(c)), now.contexts.filter((c) => /min-width: 0px\)/.test(c)));
        expect(`${name}: the breakpoints are the page's`, JSON.stringify(now.viewports) === JSON.stringify(base.viewports), { base: base.viewports, now: now.viewports });
        expect(`${name}: the themes are the page's`, JSON.stringify(now.themes) === JSON.stringify(base.themes), { base: base.themes, now: now.themes });
        if (name === 'active') {
          // The browser's forced colors also make every color a token resolves to the forced one (white, black): what the
          // lint finds differs, and is not emulated (said in the panel); which rules are in force is what is compared
          expect(`${name}: the same rules are in force as under the browser's own emulation`, now.lint.rules === real[name].rules && now.lint.notEvaluated === real[name].notEvaluated, { addon: now.lint.rules, browser: real[name].rules });
          expect(`${name}: control, the browser's forced colors change what the lint finds (the palette is not emulated)`, JSON.stringify(now.lint.findings) !== JSON.stringify(real[name].findings));
        } else {
          expect(`${name}: the token lint says what it says under the browser's own emulation`, JSON.stringify(now.lint) === JSON.stringify(real[name]), { addon: now.lint.rules, browser: real[name].rules });
        }
      }

      // The canvas decides, not the browser: really dark, the addon says light
      await page.emulateMedia({ colorScheme: 'dark' });
      await addon({ scheme: 'light' });
      await settle();
      const against = await readAll();
      expect('really dark, emulated light: the canvas is light, and so is the lint', JSON.stringify(against.lint) === JSON.stringify(base.lint), { base: base.lint.rules, now: against.lint.rules });
      expect('and the contexts are still the page\'s', JSON.stringify(against.contexts) === JSON.stringify(base.contexts));
      await addon({});
      await page.emulateMedia({ colorScheme: null });
      await settle();

      await addon({});
      await settle();
      const after = await readAll();
      expect('cleared: the same answers as at the start', JSON.stringify([after.contexts, after.viewports, after.themes, after.lint]) === JSON.stringify([base.contexts, base.viewports, base.themes, base.lint]));

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
