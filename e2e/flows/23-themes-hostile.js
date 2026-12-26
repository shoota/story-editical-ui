// Themes (M8, `themeMatrix`), part 3: the preview is page code, so what it says the themes are is
// checked again by the manager, which then writes the names into the DOM of its frames. The answer
// is forged in the preview (the editor's own emit is wrapped, so the manager gets the forged one
// and not the real one): entries that are wrong in any field are dropped one by one and the rest
// is listed (a kind that is not ours, a name that is not a `data-*` attribute that picks a look, a
// value outside the alphabet or too long, markup, a class that does not name a look, a count that
// is not a count, a host that is not html, body or root); ten thousand entries are cut, and at most eight frames are made; no list at
// all, an error with a very long text, counts that are not counts, an answer to a request nobody
// made, an answer that never comes, an answer after the view was closed. Nothing is run. Writes no
// file. Port 6007.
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

      const dialog = page.getByRole('dialog', { name: 'Themes' });
      const toolButton = page.getByRole('button', { name: 'Show the story in every theme' });
      const header = () => dialog.getByLabel('Style sheet themes');

      /** What the preview will answer instead of the real answer. `'drop'` makes it say nothing */
      const forge = (source) =>
        frame.locator('body').evaluate((_, body) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__pwned = undefined;
          window.__forgeSource = body;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/themes-done' && window.__delayMs) {
                const wait = window.__delayMs;
                return setTimeout(() => window.__origEmit(name, ...args), wait);
              }
              if (name === 'story-editor/themes-done' && window.__forgeSource) {
                if (window.__forgeSource === 'drop') return undefined;
                const make = new Function('requestId', `return (${window.__forgeSource})`);
                return window.__origEmit(name, make(args[0]?.requestId));
              }
              return window.__origEmit(name, ...args);
            };
          }
        }, source);
      const unforge = () =>
        frame.locator('body').evaluate(() => {
          window.__forgeSource = undefined;
          window.__delayMs = undefined;
        });
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });
      const look = async (wait = 2500) => {
        await toolButton.click();
        await dialog.waitFor({ timeout: 10000 });
        await page.waitForTimeout(wait);
        const buttons = await dialog.getByRole('group', { name: 'Themes found' }).getByRole('button').evaluateAll((els) =>
          els.map((el) => ({ text: el.textContent, on: el.getAttribute('aria-pressed'), disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true' })),
        );
        const text = await header().innerText();
        const frames = await dialog.locator('iframe').count();
        return { buttons, text, frames };
      };
      const close = async () => {
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
      };
      const good = { kind: 'class', name: 'class', value: 'dark', count: 3 };
      const answer = (list, extra = '') => `({ requestId, ok: true, themes: ${list}${extra} })`;

      // ---- 1. Hostile entries among good ones ---------------------------------------------------------
      await forge(
        answer(
          JSON.stringify([
            good,
            { ...good, kind: 'selector' },
            { ...good, kind: 'ATTRIBUTE' },
            { ...good, name: 'data-theme' },
            { ...good, value: 'a b' },
            { ...good, value: '"><img src=x onerror="window.__pwned=1">' },
            { ...good, value: 7 },
            { ...good, value: 'x'.repeat(41) },
            { ...good, value: 'button' },
            { ...good, value: `dark-${'x'.repeat(60)}` },
            { ...good, count: -1 },
            { ...good, count: 1e12 },
            { ...good, count: '3' },
            { ...good, host: 'head' },
            { ...good, host: '"><img src=x onerror="window.__pwned=1">' },
            { ...good, host: null },
            { kind: 'attribute', name: 'data-state', value: 'open', count: 1 },
            { kind: 'attribute', name: 'onclick', value: 'x', count: 1 },
            { kind: 'attribute', name: 'data-theme"]', value: 'x', count: 1 },
            { kind: 'attribute', name: 'data-theme', value: '"><img src=x>', count: 1 },
            null,
            7,
            'x',
            { kind: 'attribute', name: 'data-theme', value: 'sepia', count: 2, label: '<img src=x onerror="window.__pwned=1">' },
            good,
          ]),
        ),
      );
      let seen = await look();
      out.data.hostile = seen.buttons.map((b) => b.text);
      expect('the good entries are listed, the bad ones dropped', seen.buttons.length === 2, seen.buttons);
      expect('the first is the class, with its count', seen.buttons[0]?.text === '.dark · 3 rules', seen.buttons);
      expect('the second is the attribute with markup in a field no one reads', seen.buttons[1]?.text === '[data-theme="sepia"] · 2 rules', seen.buttons);
      expect('no markup got into the dialog', (await dialog.locator('img').count()) === 0);
      expect('and nothing ran', JSON.stringify(await pwned()) === '{}', await pwned());
      expect('a frame for the page\'s own look and one per theme', seen.frames === 3, seen.frames);
      const names = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      expect('and no frame is named from anything but the two names', names.join('|') === 'radix-button--solid in Default|radix-button--solid in .dark|radix-button--solid in [data-theme="sepia"]', names);
      await close();

      // ---- 2. Ten thousand entries -----------------------------------------------------------------------
      await forge(answer('Array.from({ length: 10000 }, (_, i) => ({ kind: "class", name: "class", value: "theme-" + i, count: 1 }))'));
      seen = await look(5000);
      out.data.many = { buttons: seen.buttons.length, frames: seen.frames };
      expect('ten thousand entries are listed as at most twenty-four', seen.buttons.length === 24, seen.buttons.length);
      expect('and only seven are picked, the page\'s own look making eight frames', seen.buttons.filter((b) => b.on === 'true').length === 7 && seen.frames === 8, { picked: seen.buttons.filter((b) => b.on === 'true').length, frames: seen.frames });
      expect('the rest cannot be picked, until a place is free', seen.buttons.filter((b) => b.on === 'false').every((b) => b.disabled), seen.buttons.filter((b) => b.on === 'false' && !b.disabled).length);
      expect('it says why', (await dialog.getByText('At most 8 frames at once').count()) === 1);
      await dialog.getByRole('button', { name: 'Theme .theme-0', exact: true }).click();
      await page.waitForTimeout(400);
      expect('taking one off frees a place', (await dialog.locator('iframe').count()) === 7 && !(await dialog.getByRole('button', { name: 'Theme .theme-9', exact: true }).isDisabled()));
      await dialog.getByRole('button', { name: 'Theme .theme-9', exact: true }).click();
      await page.waitForTimeout(400);
      expect('and the place is taken again, never a ninth', (await dialog.locator('iframe').count()) === 8 && (await dialog.getByRole('button', { name: 'Theme .theme-0', exact: true }).isDisabled()));
      // A click that gets through a disabled button makes no ninth frame either
      await dialog.getByRole('button', { name: 'Theme .theme-0', exact: true }).click({ force: true });
      await page.waitForTimeout(400);
      expect('a forced click on a disabled button adds no frame', (await dialog.locator('iframe').count()) === 8, await dialog.locator('iframe').count());
      await close();

      // ---- 3. An answer that is not one ----------------------------------------------------------------------
      const bad = {
        'not a list': answer('"x"'),
        'an object for a list': answer('{ "0": { "kind": "class", "name": "class", "value": "dark", "count": 1 }, "length": 1 }'),
        'no list at all': '({ requestId, ok: true })',
        'a null list': answer('null'),
        'a failure with a very long reason': `({ requestId, ok: false, error: ${JSON.stringify('E'.repeat(5000))} })`,
        'a failure with no reason': '({ requestId, ok: false })',
      };
      for (const [name, source] of Object.entries(bad)) {
        await forge(source);
        seen = await look();
        expect(`${name}: no theme is listed`, seen.buttons.length === 0, seen.buttons);
        expect(`${name}: it says the themes could not be read, in a short note`, /could not be read/.test(seen.text) && seen.text.length <= 320, seen.text.length);
        expect(`${name}: the view still has the page's own look`, seen.frames === 1, seen.frames);
        await close();
      }

      // ---- 4. The counts of rules that wait and of sheets that could not be read -------------------------------------
      for (const [key, note] of [['preferenceRules', /(\d+) (?:rules wait|rule waits) for the system's color scheme/], ['unreadable', /(\d+) style sheets? could not be read/]]) {
        for (const [value, expectedCount] of [[5, 5], [1, 1], [0, null], [-1, null], ['"x"', null], [1.5, null], [1e12, null]]) {
          await forge(answer('[]', `, ${key}: ${value}`));
          seen = await look(1500);
          const found = note.exec(seen.text);
          expect(`${key} ${value}: ${expectedCount === null ? 'no note' : `a note of ${expectedCount}`}`, (found ? Number(found[1]) : null) === expectedCount, seen.text);
          await close();
        }
      }

      // ---- 5. An answer to a request nobody made --------------------------------------------------------------------------------
      await unforge();
      await frame.locator('body').evaluate(() => {
        window.__delayMs = 2500;
      });
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      await frame.locator('body').evaluate(() => {
        window.__origEmit('story-editor/themes-done', { requestId: 'nobody', ok: true, themes: [{ kind: 'class', name: 'class', value: 'dark-nobody', count: 1 }] });
      });
      await page.waitForTimeout(800);
      expect('the answer to nobody is not taken for the answer', (await header().innerText()).includes('Reading the themes'), await header().innerText());
      await page.waitForTimeout(2500);
      const names5 = await dialog.getByRole('group', { name: 'Themes found' }).getByRole('button').allInnerTexts();
      expect('the real one is listed when it comes, and the one to nobody is not', names5.some((t) => t.startsWith('.dark')) && !names5.some((t) => t.includes('nobody')), names5);
      await close();
      await unforge();

      // ---- 6. An answer that never comes ---------------------------------------------------------------------------------------------
      await forge('drop');
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForTimeout(2000);
      expect('it says it is reading', (await header().innerText()).includes('Reading the themes'));
      expect('and the page\'s own look is already there', (await dialog.locator('iframe').count()) === 1);
      await page.waitForTimeout(10000);
      expect('the wait ends with a note', (await header().innerText()).includes('No answer from the preview'), await header().innerText());
      await close();

      // ---- 7. Closing while it waits ----------------------------------------------------------------------------------------------------
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await close();
      await unforge();
      await page.waitForTimeout(500);
      await frame.locator('body').evaluate(() => {
        const emit = window.__origEmit ?? window.__STORYBOOK_ADDONS_CHANNEL__.emit.bind(window.__STORYBOOK_ADDONS_CHANNEL__);
        emit('story-editor/themes-done', { requestId: 'late', ok: true, themes: [] });
      });
      await page.waitForTimeout(500);
      expect('an answer after the view was closed does nothing', (await dialog.count()) === 0);
      seen = await look();
      expect('and a new opening gets its own answer', seen.buttons.some((b) => b.text?.startsWith('.dark')), seen.buttons);
      await close();

      expect('nothing ran', JSON.stringify(await pwned()) === '{}', await pwned());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
