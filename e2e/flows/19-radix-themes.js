// Radix Themes example (M7), part 1: tokens, classes and props on a real design system. Writes no
// file. The dev server of `examples/radix-themes` must be running on port 6007 (`npm run storybook
// -w example-radix-themes`).
async (page) => {
  const out = { failed: [] };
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
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const css = (sel, prop) =>
        frame.locator(sel).first().evaluate((e, p) => getComputedStyle(e)[p], prop);
      const open = async (story, ready) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const select = async (locator) => {
        await locator.click({ position: { x: 4, y: 4 } });
        await page.waitForTimeout(900);
      };
      const picker = (property) =>
        panel.getByRole('button', { name: `${property}: choose a token`, exact: true });
      const optionNames = () => page.getByRole('option').locator('.name').allTextContents();
      const tokenAnswer = () =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const on = (catalog) => {
                channel.off('story-editor/tokens', on);
                const by = Object.fromEntries(catalog.tokens.map((t) => [t.name, t]));
                const pick = (name) => (by[name] ? { type: by[name].type, value: by[name].value } : null);
                resolve({
                  count: catalog.tokens.length,
                  truncated: catalog.truncated,
                  tokens: Object.fromEntries(
                    ['--space-4', '--space-9', '--shadow-5', '--font-size-3', '--radius-3', '--gray-1', '--accent-9', '--violet-9', '--yellow-9'].map((n) => [n, pick(n)]),
                  ),
                });
              };
              channel.on('story-editor/tokens', on);
              channel.emit('story-editor/request-catalogs', { tokens: true });
            }),
        );

      await page.setViewportSize({ width: 1440, height: 1000 });

      // (1) Tokens. Radix declares 1,243 of them, and its scales on the element of its `Theme`
      // (`.radix-themes`), not on `:root`
      await open('radix-button--solid', '#storybook-root button');
      const light = await tokenAnswer();
      out.catalog = light;
      expect('the whole catalog is read', light.count >= 1200 && light.truncated === false, [light.count, light.truncated]);
      for (const name of ['--space-4', '--space-9', '--shadow-5', '--font-size-3', '--radius-3', '--accent-9', '--violet-9', '--yellow-9']) {
        expect(`${name} is in the catalog`, light.tokens[name] !== null);
      }
      // A scale that is declared on the theme element has a value where the story is rendered
      expect(
        'a spacing token has a value, as a length',
        light.tokens['--space-4']?.type === 'length' && /^calc\(16px/.test(light.tokens['--space-4'].value),
        light.tokens['--space-4'],
      );
      expect(
        'the accent color has a color value',
        // A hex value, or color(display-p3 ...) where the browser says `(color-gamut: p3)`, which Radix writes for wide displays
        light.tokens['--accent-9']?.type === 'color' && /^(#|color\(display-p3 )/.test(light.tokens['--accent-9'].value),
        light.tokens['--accent-9'],
      );
      await editMode(true);
      await select(frame.locator('#storybook-root button'));
      await picker('marginTop').waitFor({ timeout: 15000 });
      await picker('marginTop').click();
      out.shownFirst = (await page.getByText(/Showing \d+ of \d+/).textContent().catch(() => '')) ?? '';
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('--space-');
      await page.waitForTimeout(400);
      const lengths = await optionNames();
      out.lengthTokens = { count: lengths.length, spaces: lengths.filter((n) => /^--space-\d$/.test(n)) };
      expect('the picker offers --space-1 to --space-9', out.lengthTokens.spaces.length === 9, out.lengthTokens.spaces);
      expect('no note about tokens that are not listed', (await page.getByText(/Some tokens are not listed/).count()) === 0);
      await page.getByRole('option', { name: /--space-6/ }).click();
      await page.waitForTimeout(600);
      out.marginField = await panel.getByRole('textbox', { name: 'margin-top', exact: true }).inputValue();
      out.marginComputed = await css('#storybook-root button', 'marginTop');
      expect('choosing a token writes var(--space-6)', out.marginField === 'var(--space-6)', out.marginField);
      expect('the canvas follows (--space-6 is 32px in the Radix scale)', out.marginComputed === '32px', out.marginComputed);

      // The toolbar switches the appearance: the story is rendered again, and the catalog is read
      // again with it, without being asked
      const watch = () =>
        page.evaluate(() => {
          window.__tokenEvents = [];
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/tokens', (catalog) =>
            window.__tokenEvents.push({
              gray: catalog.tokens.find((t) => t.name === '--gray-1')?.value,
              accent: catalog.tokens.find((t) => t.name === '--accent-9')?.value,
              probe: catalog.tokens.find((t) => t.name === '--probe-scope')?.value,
            }),
          );
        });
      // The preview reads the tokens again some time after a change (ten times what the last read cost, at least 250 ms),
      // so what is waited for is the catalog that has the new value, for at most 10 s: Chromium sends it within about
      // 0.5 s and WebKit, whose read is slower, within about 2 s
      const catalogWhere = async (holds) => {
        for (let waited = 0; waited < 10000; waited += 250) {
          const events = await page.evaluate(() => window.__tokenEvents);
          if (events.length >= 1 && holds(events.at(-1))) break;
          await page.waitForTimeout(250);
        }
        await page.waitForTimeout(300);
      };
      await watch();
      await page.evaluate(() =>
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { appearance: 'dark' } }),
      );
      await catalogWhere((event) => event.gray !== light.tokens['--gray-1']?.value);
      out.dark = {
        themeClass: await frame.locator('.radix-themes').first().getAttribute('class'),
        events: await page.evaluate(() => window.__tokenEvents),
      };
      expect('the theme is dark', /\bdark\b/.test(out.dark.themeClass), out.dark.themeClass);
      expect(
        'a new catalog arrived by itself, with the dark value of --gray-1',
        out.dark.events.length >= 1 && out.dark.events.at(-1).gray !== light.tokens['--gray-1']?.value,
        { events: out.dark.events, light: light.tokens['--gray-1'] },
      );
      await page.evaluate(() =>
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { appearance: 'light' } }),
      );
      await page.waitForTimeout(1500);

      // The theme changes without the story being rendered again (the page's own code flips the
      // accent on the theme element, which is where Radix keeps it and nowhere else): only watching
      // the element the tokens are read on finds it
      await watch();
      await frame.locator('.radix-themes').first().evaluate((e) => e.setAttribute('data-accent-color', 'amber'));
      await catalogWhere((event) => event.accent !== light.tokens['--accent-9']?.value);
      out.accent = await page.evaluate(() => window.__tokenEvents);
      expect(
        'a new catalog arrived by itself, with the amber value of --accent-9',
        out.accent.length >= 1 && ['#ffc53d', 'color(display-p3 1 0.77 0.26)'].includes(out.accent.at(-1).accent) && out.accent.at(-1).accent !== light.tokens['--accent-9']?.value,
        { events: out.accent, light: light.tokens['--accent-9'] },
      );
      await frame.locator('.radix-themes').first().evaluate((e) => e.setAttribute('data-accent-color', 'indigo'));
      await page.waitForTimeout(800);

      // (2) Classes. Most of Radix's are responsive variants, written with an escape (`xs\:rt-r-size-1`)
      await open('radix-button--solid', '#storybook-root button');
      await editMode(true);
      await select(frame.locator('#storybook-root button'));
      const heightBefore = await css('#storybook-root button', 'height');
      await panel.getByRole('button', { name: 'Add a class' }).click();
      const search = page.getByRole('textbox', { name: 'Search classes' });
      await search.fill('xs:rt-r-size');
      await page.waitForTimeout(400);
      const variants = await optionNames();
      out.variants = variants;
      expect('breakpoint variants are listed under the name the attribute holds', variants.includes('xs:rt-r-size-1') && variants.includes('xs:rt-r-size-9'), variants);
      expect('and never as a name cut at the colon', !variants.includes('xs') && !variants.includes('rt-r-size-1\\'), variants);
      await search.fill('rt-variant');
      await page.waitForTimeout(300);
      const plain = await optionNames();
      expect('plain classes are there too', plain.includes('rt-variant-soft') && plain.includes('rt-variant-outline'), plain);
      await search.fill('xs:rt-r-size-1');
      await page.waitForTimeout(300);
      await page.getByRole('option', { name: /^xs:rt-r-size-1\b/ }).first().click();
      await page.waitForTimeout(700);
      out.afterAdd = {
        classes: await frame.locator('#storybook-root button').evaluate((e) => [...e.classList]),
        height: await css('#storybook-root button', 'height'),
        heightBefore,
      };
      expect('the class is on the element', out.afterAdd.classes.includes('xs:rt-r-size-1'), out.afterAdd.classes);
      expect('and it applies (a smaller button: `xs` starts at 520px and the preview is 720px wide)', parseFloat(out.afterAdd.height) < parseFloat(heightBefore), out.afterAdd);
      const chips = await panel.getByRole('list', { name: 'Element classes' }).getByRole('listitem').allTextContents();
      expect('the chip shows the name', chips.some((c) => c.includes('xs:rt-r-size-1')), chips);
      await panel.getByRole('button', { name: 'Undo', exact: true }).click();
      await page.waitForTimeout(600);
      out.afterUndo = await frame.locator('#storybook-root button').evaluate((e) => [...e.classList]);
      expect('undo takes it off', !out.afterUndo.includes('xs:rt-r-size-1') && (await css('#storybook-root button', 'height')) === heightBefore, out.afterUndo);

      // (3) Props of the nodes of a design page. The Badge's story has `argTypes` (a select); the
      // Button's has none, so its props are the args its story gives, typed by their value
      await open('screens-welcome--default', '#storybook-root button[data-se-node="n7"]');
      await editMode(true);
      const props = panel.getByRole('group', { name: 'Props' });
      const field = (name) => props.getByLabel(`Prop ${name}`, { exact: true });
      const rowNames = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('[role="group"][aria-label="Props"] [aria-label^="Prop "]')].map((el) => el.getAttribute('aria-label').slice(5)),
        );
      await select(frame.locator('#storybook-root span[data-se-node="n9"]'));
      await field('color').waitFor({ timeout: 10000 });
      const colors = await field('color').locator('option').allTextContents();
      expect('a select with the choices of the argTypes', (await field('color').evaluate((e) => e.tagName)) === 'SELECT' && colors.includes('amber'), colors);
      await field('color').selectOption('amber');
      await page.waitForTimeout(600);
      out.badge = await frame.locator('#storybook-root span[data-se-node="n9"]').getAttribute('data-accent-color');
      expect('the badge follows the select', out.badge === 'amber', out.badge);

      await select(frame.locator('#storybook-root button[data-se-node="n7"]'));
      await field('variant').waitFor({ timeout: 10000 });
      out.buttonRows = await rowNames();
      expect('the Button has no argTypes, and still shows what its story gives', out.buttonRows.includes('variant') && out.buttonRows.includes('size'), out.buttonRows);
      expect('as text fields', (await field('size').evaluate((e) => e.tagName)) === 'INPUT');
      const buttonHeight = await css('#storybook-root button[data-se-node="n7"]', 'height');
      await field('size').fill('4');
      await field('size').press('Enter');
      await page.waitForTimeout(700);
      out.button = {
        classes: await frame.locator('#storybook-root button[data-se-node="n7"]').evaluate((e) => [...e.classList]),
        height: await css('#storybook-root button[data-se-node="n7"]', 'height'),
        buttonHeight,
      };
      expect('the button follows the text field', out.button.classes.includes('rt-r-size-4') && parseFloat(out.button.height) > parseFloat(buttonHeight), out.button);

      // (4) The theme element is a layer like any other, and the page's nodes keep their stamps
      out.stamps = await frame.locator('#storybook-root').evaluate((e) =>
        [...e.querySelectorAll('[data-se-node]')].map((x) => `${x.getAttribute('data-se-node')}:${x.localName}`),
      );
      expect(
        'the design page has the nodes of the document and nothing else',
        JSON.stringify(out.stamps) === JSON.stringify(['n1:div', 'n2:h1', 'n4:div', 'n5:p', 'n7:button', 'n9:span']),
        out.stamps,
      );
      out.wrapper = await frame.locator('#storybook-root > *').evaluateAll((els) => els.map((e) => e.className));
      expect('the theme element is the only wrapper', out.wrapper.length === 1 && /radix-themes/.test(out.wrapper[0]), out.wrapper);

      // The chain of elements the tokens are read on is [#storybook-root, the theme element, the
      // page's own root]. The element in the middle is not where it starts or ends, and the page
      // swaps what it holds: the chain then ends on an element that is no longer in the page, and
      // reading the tokens there gives nothing. The new element has a scope of its own
      await frame.locator('head').evaluate((head) => {
        const style = document.createElement('style');
        style.textContent = ':root { --probe-scope: red } .probe-scope { --probe-scope: blue }';
        head.appendChild(style);
      });
      await page.waitForTimeout(1500);
      await watch();
      await frame.locator('#storybook-root > .radix-themes').evaluate((theme) => {
        const old = theme.firstElementChild;
        const copy = old.cloneNode(true);
        copy.classList.add('probe-scope');
        old.replaceWith(copy);
      });
      await catalogWhere((event) => event.probe === 'blue');
      out.swapped = await page.evaluate(() => window.__tokenEvents);
      expect(
        'a catalog arrived by itself after the element in the middle of the chain was swapped, read on the new one',
        out.swapped.length >= 1 && out.swapped.at(-1).probe === 'blue',
        out.swapped,
      );

      await editMode(false);
      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
