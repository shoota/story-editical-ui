// shadcn/ui example (the third example), part 1: what a design system that is copied into the
// project and styled by Tailwind CSS v4 gives the editor. Writes no file. The dev server of
// `examples/shadcn-ui` must be running on port 6008 (`npm run storybook:shadcn`).
// Checked, in the browser, against the example as it is:
//   - tokens: the catalog holds the theme variables with their oklch values, `@theme inline` does
//     not write `--color-*`, and Tailwind's own `--tw-*` variables are in the catalog too
//   - the tokens file (`design/shadcn.tokens.json`): its status line, the descriptions, a token
//     picked for a color, and the dark theme (a `dark` class on <html>) sending a new catalog
//   - classes: the catalog holds what the sources use and nothing else (Tailwind writes only the
//     classes it finds), a class with no rule is offered with a note and does nothing, and a class
//     that conflicts with one the component has wins only if the stylesheet puts it later
//   - props: `variant` and `size` of a design page's Button come from the story's `argTypes`
//   - the three design pages render, with the layout classes of their saved edits
//   - the theme matrix finds `.dark` and shows the story in it
//   - contrast: the colors in the report are the oklch tokens converted by an independent function
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && !/favicon\.ico/.test(m.location().url ?? ''))
          errors.push(m.text().slice(0, 200));
      });
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const base = 'http://127.0.0.1:6008/?path=/story/';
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
      const catalogs = () =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const got = {};
              const done = () => {
                if (got.tokens && got.classes) resolve(got);
              };
              const onTokens = (catalog) => {
                channel.off('story-editor/tokens', onTokens);
                got.tokens = catalog;
                done();
              };
              const onClasses = (catalog) => {
                channel.off('story-editor/classes', onClasses);
                got.classes = catalog;
                done();
              };
              channel.on('story-editor/tokens', onTokens);
              channel.on('story-editor/classes', onClasses);
              channel.emit('story-editor/request-catalogs', { tokens: true, classes: true });
            }),
        );
      const tokenOf = (catalog, name) => catalog.tokens.tokens.find((t) => t.name === name);
      // Two oklch() colors that are the same to a thousandth: a browser writes a channel its own way (WebKit
      // says 27.325001 for the 27.325 that the style sheet has). Anything else must be the same text
      const sameColor = (a, b) => {
        const pa = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(a);
        const pb = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(b);
        return pa && pb ? [1, 2, 3].every((i) => Math.abs(Number(pa[i]) - Number(pb[i])) < 0.001) : a === b;
      };

      // oklch to sRGB, written out here and not taken from the addon, so that the contrast report
      // is held against something that is not the code that made it
      const toHex = (oklch) => {
        const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(oklch);
        const L = Number(m[1]);
        const C = Number(m[2]);
        const h = (Number(m[3]) * Math.PI) / 180;
        const a = C * Math.cos(h);
        const b = C * Math.sin(h);
        const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
        const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
        const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
        const linear = [
          4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
          -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
          -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
        ];
        const encode = (v) => {
          const c = Math.min(1, Math.max(0, v));
          return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
        };
        return `#${linear.map((v) => encode(v).toString(16).padStart(2, '0')).join('')}`;
      };
      const luminance = (hex) => {
        const channel = (i) => {
          const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
      };
      const ratioOf = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };

      await page.setViewportSize({ width: 1600, height: 1100 });

      // (1) Tokens: the theme variables, in oklch
      await open('shadcn-button--default', '#storybook-root button');
      const light = await catalogs();
      const count = light.tokens.tokens.length;
      const twCount = light.tokens.tokens.filter((t) => t.name.startsWith('--tw-')).length;
      out.data.tokens = { count, twCount, truncated: light.tokens.truncated };
      expect('the catalog is whole and holds the theme variables', count >= 100 && light.tokens.truncated === false, out.data.tokens);
      expect('Tailwind\'s own variables are in the catalog too', twCount >= 30, twCount);
      expect(
        '--primary is a color, in oklch',
        tokenOf(light, '--primary')?.type === 'color' && tokenOf(light, '--primary').value === 'oklch(0.205 0 0)',
        tokenOf(light, '--primary'),
      );
      expect(
        '--radius is a length',
        tokenOf(light, '--radius')?.type === 'length' && tokenOf(light, '--radius').value === '0.625rem',
        tokenOf(light, '--radius'),
      );
      expect('`@theme inline` writes no --color-primary', tokenOf(light, '--color-primary') === undefined);
      expect('the spacing base is declared', tokenOf(light, '--spacing')?.value === '0.25rem', tokenOf(light, '--spacing'));

      // (2) The tokens file and the picker
      await editMode(true);
      await select(frame.locator('#storybook-root button'));
      await picker('backgroundColor').waitFor({ timeout: 15000 });
      await picker('backgroundColor').click();
      await page.waitForTimeout(800);
      const status = await page.locator('[data-tokens-json]').allTextContents();
      out.data.status = status;
      expect(
        'the status line says the 32 tokens of the file are declared',
        status.length === 1 && status[0] === 'design/shadcn.tokens.json: 32 of 32 tokens are declared in the stylesheets.',
        status,
      );
      const colors = await optionNames();
      expect('the picker lists the theme colors', ['--background', '--primary', '--destructive', '--sidebar-ring'].every((n) => colors.includes(n)), colors);
      const row = await page.getByRole('option').filter({ has: page.locator('.name', { hasText: /^--primary$/ }) }).first().innerText();
      expect('the row of --primary carries the description of the file', row.includes('Main action fill'), row);
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('destructive');
      await page.waitForTimeout(300);
      await page.getByRole('option', { name: /--destructive/ }).first().click();
      await page.waitForTimeout(700);
      const field = await panel.getByRole('textbox', { name: 'background-color', exact: true }).inputValue();
      const bg = await css('#storybook-root button', 'backgroundColor');
      expect('choosing a token writes var(--destructive)', field === 'var(--destructive)', field);
      expect('the canvas follows, in the token\'s own oklch', sameColor(bg, tokenOf(light, '--destructive').value), [bg, tokenOf(light, '--destructive').value]);

      // The dark theme is a class on <html>: the toolbar sets it, and a catalog arrives by itself
      await page.evaluate(() => {
        window.__tokenEvents = [];
        window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/tokens', (catalog) =>
          window.__tokenEvents.push(catalog.tokens.find((t) => t.name === '--background')?.value),
        );
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: 'dark' } });
      });
      await page.waitForTimeout(2000);
      out.data.dark = {
        htmlClass: await frame.locator('html').getAttribute('class'),
        events: await page.evaluate(() => window.__tokenEvents),
      };
      expect('the toolbar puts the dark class on <html>', /\bdark\b/.test(out.data.dark.htmlClass ?? ''), out.data.dark.htmlClass);
      expect(
        'a catalog arrived with the dark --background',
        out.data.dark.events.at(-1) === 'oklch(0.145 0 0)' && tokenOf(light, '--background').value === 'oklch(1 0 0)',
        out.data.dark,
      );
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: 'light' } }));
      await page.waitForTimeout(1200);

      // (3) Classes
      await open('shadcn-button--default', '#storybook-root button');
      await editMode(true);
      await select(frame.locator('#storybook-root button'));
      const known = await catalogs();
      const classNames = new Set(known.classes.classes.map((c) => c.name));
      out.data.classes = { count: classNames.size, truncated: known.classes.truncated };
      expect('the class catalog is whole', classNames.size >= 250 && known.classes.truncated === false, out.data.classes);
      expect('a class the sources use is listed', classNames.has('bg-primary') && classNames.has('rounded-full') && classNames.has('dark:bg-input/30'));
      expect('a class no source uses has no rule, so it is not listed', !classNames.has('p-7') && !classNames.has('bg-red-500'));
      const radiusBefore = await css('#storybook-root button', 'borderRadius');
      expect('the button starts with rounded-md (0.8 of --radius)', radiusBefore === '8px', radiusBefore);
      await panel.getByRole('button', { name: 'Add a class' }).click();
      const search = page.getByRole('textbox', { name: 'Search classes' });
      // A name with no rule is still offered, with a note that says so, and changes nothing
      // (The button eases its color on hover, so the pointer is taken away and the color settles)
      await page.mouse.move(5, 5);
      await page.waitForTimeout(700);
      const colorBefore = await css('#storybook-root button', 'backgroundColor');
      await search.fill('bg-red-500');
      await page.waitForTimeout(300);
      expect('the class with no rule is offered, with the note', (await optionNames()).includes('Add \u201cbg-red-500\u201d') && (await page.getByText('not in a stylesheet').count()) >= 1);
      await page.getByRole('option', { name: /bg-red-500/ }).first().click();
      await page.mouse.move(5, 5);
      await page.waitForTimeout(700);
      out.data.noRule = {
        classes: await frame.locator('#storybook-root button').evaluate((e) => [...e.classList].filter((c) => c === 'bg-red-500')),
        colorBefore,
        colorAfter: await css('#storybook-root button', 'backgroundColor'),
      };
      expect('the class is on the element', out.data.noRule.classes.length === 1, out.data.noRule);
      expect('and the color did not change: there is no rule for it', out.data.noRule.colorBefore === out.data.noRule.colorAfter, out.data.noRule);
      // A class that conflicts with one the component has: both are `border-radius` rules of one
      // layer, so the stylesheet's order decides, and `rounded-full` comes before `rounded-md`
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await search.fill('rounded-full');
      await page.waitForTimeout(300);
      await page.getByRole('option', { name: /^rounded-full\b/ }).first().click();
      await page.waitForTimeout(600);
      const radiusAdded = await css('#storybook-root button', 'borderRadius');
      expect('rounded-full added next to rounded-md changes nothing', radiusAdded === '8px', radiusAdded);
      await panel.getByRole('button', { name: 'Remove class rounded-md' }).click();
      await page.waitForTimeout(600);
      const radiusSwapped = await css('#storybook-root button', 'borderRadius');
      out.data.radius = { before: radiusBefore, added: radiusAdded, swapped: radiusSwapped };
      expect('removing rounded-md lets rounded-full win', parseFloat(radiusSwapped) > 1000, radiusSwapped);
      await editMode(false);

      // (4) Props of a design page's Button: from the story's argTypes
      await open('screens-sign-in--default', '#storybook-root [data-slot="button"]');
      await editMode(true);
      const second = frame.locator('#storybook-root [data-slot="button"]').nth(1);
      await select(second);
      const props = panel.getByRole('group', { name: 'Props' });
      const prop = (name) => props.getByLabel(`Prop ${name}`, { exact: true });
      await prop('variant').waitFor({ timeout: 15000 });
      const variants = await prop('variant').locator('option').allTextContents();
      expect('the variants are the story\'s options', JSON.stringify(variants) === JSON.stringify(['(default)', 'default', 'outline', 'secondary', 'ghost', 'destructive', 'link']), variants);
      expect('it starts as the node says', (await second.getAttribute('data-variant')) === 'outline');
      await prop('variant').selectOption('destructive');
      await page.waitForTimeout(800);
      expect('variant destructive reaches the component', (await second.getAttribute('data-variant')) === 'destructive');
      expect('and its text is the destructive token', sameColor(await second.evaluate((e) => getComputedStyle(e).color), tokenOf(light, '--destructive').value));
      await prop('size').selectOption('lg');
      await page.waitForTimeout(800);
      expect('size lg is 40px high', (await second.evaluate((e) => getComputedStyle(e).height)) === '40px');
      await editMode(false);

      // (5) The three design pages
      const edits = async () => (await panel.innerText()).match(/Edits \((\d+)\)/)?.[1];
      const metrics = (sel) => frame.locator(sel).first().evaluate((e) => ({ classes: [...e.classList], width: getComputedStyle(e).maxWidth }));

      await open('screens-sign-in--default', '#storybook-root [data-slot="card"]');
      const signIn = {
        cards: await frame.locator('[data-slot="card"]').count(),
        inputs: await frame.locator('input').count(),
        checkboxes: await frame.locator('[data-slot="checkbox"]').count(),
        buttons: await frame.locator('[data-slot="button"]').count(),
        page: await metrics('[data-se-node="n1"]'),
        edits: await edits(),
      };
      out.data.signIn = signIn;
      expect('Sign in has a card, two inputs, a checkbox and two buttons', signIn.cards === 1 && signIn.inputs === 2 && signIn.checkboxes === 1 && signIn.buttons === 2, signIn);
      expect('the page element has its saved classes and max-w-sm (24rem) holds', signIn.page.classes.includes('max-w-sm') && signIn.page.width === '384px', signIn.page);
      expect('all 8 saved edits are listed', signIn.edits === '8', signIn.edits);
      expect('the label points at its input', (await frame.locator('label[for="email"]').count()) === 1 && (await frame.locator('input#email').count()) === 1);

      await open('screens-pricing--default', '#storybook-root [data-slot="card"]');
      const pricing = {
        cards: await frame.locator('[data-slot="card"]').count(),
        badge: await frame.locator('[data-slot="badge"]').allTextContents(),
        popular: await frame.locator('[data-slot="card"].ring-2').count(),
        columns: (await css('.md\\:grid-cols-3', 'gridTemplateColumns')).split(' ').length,
        heading: await frame.locator('#storybook-root h1').allTextContents(),
        edits: await edits(),
      };
      out.data.pricing = pricing;
      expect('Pricing has three plans and one badge', pricing.cards === 3 && pricing.badge.length === 1 && pricing.badge[0] === 'Most popular', pricing);
      expect('one plan stands out by a class', pricing.popular === 1, pricing.popular);
      expect('md:grid-cols-3 gives three columns', pricing.columns === 3, pricing.columns);
      expect('the heading and all 15 saved edits', pricing.heading[0] === 'Pricing' && pricing.edits === '15', pricing);

      await open('screens-settings--default', '#storybook-root [data-slot="card"]');
      const settings = {
        alerts: await frame.locator('[role="alert"]').count(),
        switches: await frame.locator('[data-slot="switch"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-state'))),
        progress: await frame.locator('[data-slot="progress-indicator"]').evaluate((e) => e.style.transform),
        edits: await edits(),
      };
      out.data.settings = settings;
      expect('Settings has an alert, an on switch and an off switch', settings.alerts === 1 && JSON.stringify(settings.switches) === '["checked","unchecked"]', settings);
      expect('the progress bar is 64 percent full', settings.progress === 'translateX(-36%)', settings.progress);
      expect('all 7 saved edits are listed', settings.edits === '7', settings.edits);

      // (6) The theme matrix finds `.dark`
      const dialog = page.getByRole('dialog', { name: 'Themes' });
      await page.getByRole('button', { name: 'Show the story in every theme' }).click();
      await dialog.waitFor({ timeout: 10000 });
      await dialog.getByLabel('Style sheet themes').waitFor();
      await page.waitForFunction(() => !document.body.innerText.includes('Reading the themes'), null, { timeout: 15000 });
      const themes = await dialog.getByRole('group', { name: 'Themes found' }).getByRole('button').allTextContents();
      out.data.themes = themes;
      expect('the style sheet has one theme, `.dark`', themes.length === 1 && /^\.dark \u00b7 1 rule$/.test(themes[0]), themes);
      const titles = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      const looks = [];
      for (let i = 0; i < titles.length; i++) {
        const handle = await dialog.locator('iframe').nth(i).elementHandle();
        const inner = await handle.contentFrame();
        // A frame is read when it has rendered, and when the matrix has set its theme (the own look has none)
        await inner.waitForFunction(
          (dark) =>
            document.querySelector('[data-slot="card"]') !== null &&
            document.documentElement.classList.contains('dark') === dark,
          i > 0,
          { timeout: 15000 },
        );
        looks.push(
          await inner.evaluate(() => ({
            htmlClass: document.documentElement.className,
            card: getComputedStyle(document.querySelector('[data-slot="card"]')).backgroundColor,
          })),
        );
      }
      out.data.themeFrames = { titles, looks };
      expect('there is the page\'s own look and the dark one', titles.length === 2 && titles[1].endsWith(' in .dark'), titles);
      expect('the own look has the light card, the dark frame the dark one', looks[0]?.card === 'oklch(1 0 0)' && looks[1]?.htmlClass === 'dark' && looks[1]?.card === 'oklch(0.205 0 0)', looks);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 });

      // (7) Contrast: the pair the report names is the tokens, converted. The button's text is
      // --primary-foreground, and its background is set to --muted, which is nearly the same
      await open('shadcn-button--default', '#storybook-root button');
      await editMode(true);
      await select(frame.locator('#storybook-root button'));
      await picker('backgroundColor').click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('muted');
      await page.waitForTimeout(300);
      await page.getByRole('option').filter({ has: page.locator('.name', { hasText: /^--muted$/ }) }).first().click();
      await page.waitForTimeout(700);
      await page.mouse.move(5, 5);
      await panel.getByRole('button', { name: /^Check contrast/ }).click();
      await panel.getByLabel('Summary').waitFor({ timeout: 15000 });
      await page.waitForTimeout(300);
      const note = await panel.getByLabel('Failing texts').locator('li p').first().textContent();
      const found = /^([\d.]+):1, needs ([\d.]+):1 .* text (#[0-9a-f]{6}) on (#[0-9a-f]{6})/.exec(note ?? '');
      out.data.contrast = { note, summary: await panel.getByLabel('Summary').innerText() };
      expect('the report names a failing pair', found !== null, note);
      if (found) {
        const fg = toHex(tokenOf(light, '--primary-foreground').value);
        const bgHex = toHex(tokenOf(light, '--muted').value);
        const channelsOff = (a, b) => [1, 3, 5].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
        out.data.contrast.expected = { fg, bg: bgHex, ratio: ratioOf(fg, bgHex) };
        expect('the text color is --primary-foreground converted (within 1 per channel)', Math.max(...channelsOff(found[3], fg)) <= 1, [found[3], fg]);
        expect('the background is --muted converted (within 1 per channel)', Math.max(...channelsOff(found[4], bgHex)) <= 1, [found[4], bgHex]);
        expect('the ratio is the one the converted colors make', Math.abs(Number(found[1]) - ratioOf(fg, bgHex)) <= 0.1, [found[1], ratioOf(fg, bgHex)]);
      }
      await editMode(false);

      // (8) A forced :hover is what a real one is. Tailwind writes `hover:` inside
      // `@media (hover: hover)`, and the button eases its color, so each read waits for it to settle
      await open('shadcn-button--default', '#storybook-root button');
      await editMode(true);
      await select(frame.locator('#storybook-root button'));
      const button = frame.locator('#storybook-root button').first();
      const fill = async () => {
        await page.waitForTimeout(800);
        return button.evaluate((e) => getComputedStyle(e).backgroundColor);
      };
      await page.mouse.move(5, 5);
      const atRest = await fill();
      await panel.getByRole('button', { name: ':hover', exact: true }).click();
      const forced = await fill();
      await panel.getByRole('button', { name: ':hover', exact: true }).click();
      await page.mouse.move(5, 5);
      expect('with the state off the button is back at rest', (await fill()) === atRest);
      await button.hover();
      const real = await fill();
      out.data.hover = { atRest, forced, real };
      expect('hovering changes the color', real !== atRest, out.data.hover);
      expect('and the forced state gives the same color as the real one', forced === real, out.data.hover);
      await editMode(false);

      // (9) The viewports view reads Tailwind's `md` breakpoint (`@media (width >= 48rem)`) as 768px
      await open('screens-pricing--default', '#storybook-root [data-slot="card"]');
      const views = page.getByRole('dialog', { name: 'Viewports' });
      await page.getByRole('button', { name: 'Show the story at several widths' }).click();
      await views.waitFor({ timeout: 10000 });
      await views.getByLabel('Breakpoints').waitFor();
      await page.waitForFunction(() => !document.body.innerText.includes('Reading the breakpoints'), null, { timeout: 15000 });
      const breakpoints = await views.getByLabel('Breakpoints').innerText();
      out.data.breakpoints = breakpoints;
      expect('the view lists "from 768px" for md', /from 768px \u00b7 @media \u00b7 \d+ rules?/.test(breakpoints), breakpoints);
      await page.keyboard.press('Escape');
      await views.waitFor({ state: 'detached', timeout: 5000 });

      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
