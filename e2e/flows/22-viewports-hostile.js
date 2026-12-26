// Viewports (M8, `viewports`), part 2: the preview is page code, so what it says the breakpoints
// are is checked again by the manager. The answer is forged in the preview (the editor's own emit
// is wrapped, so the manager gets the forged one and not the real one): entries that are wrong in
// any field are dropped one by one and the rest is listed; a width that is not a whole number of
// pixels, a kind or a source that is not ours, a count that is not a count, markup in a field no
// one reads, ten thousand entries, no list at all, an error with a very long text, an answer to a
// request nobody made, a count of unreadable sheets that is not one, and an answer that never
// comes. Nothing is run; no frame is made for a width that is not allowed. Writes no file. Port 6007.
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
      const story = 'radix-button--solid';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      const dialog = page.getByRole('dialog', { name: 'Viewports' });
      const toolButton = page.getByRole('button', { name: 'Show the story at several widths' });
      const header = () => dialog.getByLabel('Breakpoints');

      /**
       * What the preview will answer instead of the real answer. `source` is an expression that
       * can use `requestId`; `'drop'` makes the preview say nothing at all
       */
      const forge = (source) =>
        frame.locator('body').evaluate((_, body) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__pwned = undefined;
          window.__forgeSource = body;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/viewports-done' && window.__delayMs) {
                // The real answer, late
                const wait = window.__delayMs;
                return setTimeout(() => window.__origEmit(name, ...args), wait);
              }
              if (name === 'story-editor/viewports-done' && window.__forgeSource) {
                if (window.__forgeSource === 'drop') return undefined;
                const make = new Function('requestId', `return (${window.__forgeSource})`);
                return window.__origEmit(name, make(args[0]?.requestId));
              }
              return window.__origEmit(name, ...args);
            };
          }
        }, source);
      const unforge = () => frame.locator('body').evaluate(() => { window.__forgeSource = undefined; window.__delayMs = undefined; });
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });
      /** Opens the view and waits until it has an answer or a note about one */
      const look = async (wait = 3000) => {
        await toolButton.click();
        await dialog.waitFor({ timeout: 10000 });
        await page.waitForTimeout(wait);
        const groups = await header().getByRole('group').evaluateAll((els) =>
          els.map((el) => ({ label: el.getAttribute('aria-label'), buttons: [...el.querySelectorAll('button')].map((b) => b.textContent) })),
        );
        const text = await header().innerText();
        const frames = await dialog.locator('iframe').count();
        return { groups, text, frames };
      };
      const close = async () => {
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
      };
      const good = { width: 768, kind: 'min', source: 'media', count: 3 };
      const answer = (list, extra = '') => `({ requestId, ok: true, breakpoints: ${list}${extra} })`;

      // ---- 1. Hostile entries among a good one --------------------------------------------------
      await forge(
        answer(
          JSON.stringify([
            good,
            { ...good, width: '768' },
            { ...good, width: 1e9 },
            { ...good, width: 0 },
            { ...good, width: 1.5 },
            { ...good, kind: 'MIN' },
            { ...good, source: 'style' },
            { ...good, count: -1 },
            { ...good, count: 1e12 },
            { ...good, count: '3' },
            null,
            7,
            'x',
            { ...good, label: '<img src=x onerror="window.__pwned=1">', width: 1024, kind: 'max' },
            good,
          ]),
        ),
      );
      let seen = await look();
      out.data.hostile = seen.groups.map((g) => g.label);
      expect('the good entries are listed, the bad ones dropped', seen.groups.length === 2, seen.groups.map((g) => g.label));
      expect('the first is the good one, with its count', seen.groups[0]?.label === 'from 768px · @media · 3 rules', seen.groups.map((g) => g.label));
      expect('the second is the one with markup in a field no one reads, as 1024', seen.groups[1]?.label === 'up to 1024px · @media · 3 rules', seen.groups.map((g) => g.label));
      expect('it is not listed twice', seen.groups.filter((g) => g.label === 'from 768px · @media · 3 rules').length === 1);
      expect('no markup got into the dialog', (await dialog.locator('img').count()) === 0);
      expect('and nothing ran', JSON.stringify(await pwned()) === '{}', await pwned());
      expect('the buttons are the two either side of the switch', seen.groups[0]?.buttons.join() === '767,768', seen.groups[0]?.buttons);
      expect('three frames, the usual ones', seen.frames === 3, seen.frames);
      await close();

      // ---- 2. A width no frame can have ---------------------------------------------------------
      await forge(answer(JSON.stringify([{ width: 9000, kind: 'min', source: 'media', count: 1 }, { width: 60, kind: 'max', source: 'container', count: 1 }])));
      seen = await look();
      expect('a breakpoint nobody can show is listed with no button to show it', seen.groups.length === 2 && seen.groups.every((g) => g.buttons.length === 0), seen.groups);
      await close();

      // ---- 3. Ten thousand entries --------------------------------------------------------------
      await forge(answer('Array.from({ length: 10000 }, (_, i) => ({ width: i + 1, kind: "min", source: "media", count: 1 }))'));
      seen = await look(4000);
      const listed = seen.groups.length;
      expect('ten thousand entries are listed as at most forty', listed === 40, listed);
      await close();

      // ---- 4. An answer that is not one ----------------------------------------------------------
      const bad = {
        'not a list': answer('"x"'),
        'an object for a list': answer('{ "0": { "width": 768, "kind": "min", "source": "media", "count": 1 }, "length": 1 }'),
        'no list at all': '({ requestId, ok: true })',
        'a null list': answer('null'),
        'a failure with a very long reason': `({ requestId, ok: false, error: ${JSON.stringify('E'.repeat(5000))} })`,
        'a failure with no reason': '({ requestId, ok: false })',
      };
      for (const [name, source] of Object.entries(bad)) {
        await forge(source);
        seen = await look();
        expect(`${name}: no breakpoints are listed`, seen.groups.length === 0, seen.groups.map((g) => g.label));
        expect(`${name}: it says the breakpoints could not be read, in a short note`, /could not be read/.test(seen.text) && seen.text.length <= 320, seen.text.length);
        expect(`${name}: the view still works, with its widths`, seen.frames === 3, seen.frames);
        await close();
      }

      // ---- 5. The count of sheets that could not be read -----------------------------------------
      for (const [value, expectedNote] of [[5, '5 style sheets could not be read'], [1, '1 style sheet could not be read'], [0, null], [-1, null], ['"x"', null], [1.5, null], [1e12, null]]) {
        await forge(answer('[]', `, unreadable: ${value}`));
        seen = await look();
        const note = /(\d+) style sheets? could not be read/.exec(seen.text)?.[0] ?? null;
        expect(`unreadable ${value}: ${expectedNote ?? 'no note'}`, note === expectedNote, seen.text);
        await close();
      }

      // ---- 6. An answer to a request nobody made ----------------------------------------------------
      // The real answer is held back, and one for another request arrives in the meantime
      await unforge();
      await frame.locator('body').evaluate(() => { window.__delayMs = 2500; });
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      await frame.locator('body').evaluate(() => {
        window.__origEmit('story-editor/viewports-done', { requestId: 'nobody', ok: true, breakpoints: [{ width: 321, kind: 'min', source: 'media', count: 1 }] });
      });
      await page.waitForTimeout(800);
      expect('the answer to nobody is not taken for the answer', (await header().innerText()).includes('Reading the breakpoints'), await header().innerText());
      await page.waitForTimeout(2500);
      const groups6 = await header().getByRole('group').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
      expect('the real one is listed when it comes, and the one to nobody is not', groups6.some((g) => g?.startsWith('from 768px')) && !groups6.some((g) => g?.includes('321')), groups6);
      await close();
      await unforge();

      // ---- 7. An answer that never comes ---------------------------------------------------------------
      await forge('drop');
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForTimeout(2000);
      expect('it says it is reading', (await header().innerText()).includes('Reading the breakpoints'));
      expect('and the frames are already there', (await dialog.locator('iframe').count()) === 3);
      await page.waitForTimeout(10000);
      const waited = await header().innerText();
      expect('the wait ends with a note', waited.includes('No answer from the preview'), waited);
      await close();

      // ---- 8. Closing while it waits ---------------------------------------------------------------------
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await close();
      await unforge();
      await page.waitForTimeout(500);
      await frame.locator('body').evaluate(() => {
        const emit = window.__origEmit ?? window.__STORYBOOK_ADDONS_CHANNEL__.emit.bind(window.__STORYBOOK_ADDONS_CHANNEL__);
        emit('story-editor/viewports-done', { requestId: 'late', ok: true, breakpoints: [] });
      });
      await page.waitForTimeout(500);
      expect('an answer after the view was closed does nothing', (await dialog.count()) === 0);
      // The next opening is not troubled by the old request
      seen = await look();
      expect('and a new opening gets its own answer', seen.groups.some((g) => g.label?.startsWith('from 768px')), seen.groups.map((g) => g.label));
      await close();

      expect('nothing ran', JSON.stringify(await pwned()) === '{}', await pwned());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
