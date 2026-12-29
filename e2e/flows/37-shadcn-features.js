// shadcn/ui example, part 5: the optional features on a design system that is written with Tailwind
// CSS v4 (a reset sheet, utilities, `dark` as a class, oklch). The dev server of `examples/shadcn-ui`
// must be running on port 6008 (every optional feature is on there). Writes no file. Each section
// runs one feature on a story of the example and holds the answer against something that is not
// the addon: a count of the page's own elements, Chromium's accessibility snapshot, a computed
// style, a pixel.
//   1. Token lint: a reset sheet's rule on a pseudo-element of a file input is not about a story
//      that has none (it was reported against the first element), and is when there is one
//   2. CSS coverage: the elements it read are the elements of the page, its denominators are the
//      catalogs, and a class added to an element raises the numbers by what that class reads
//   3. The accessibility check: the names and the headings are the ones in Chromium's snapshot
//   4. Redlines: the distance drawn between a selected card and the element under the pointer
//      is the one that the rectangles give, for a sibling below and for the four insets of a child
//   5. Color vision simulation: the pixels of three of the theme's own colors and of three saturated
//      ones, in the light theme with each mode and in the dark theme with one, are the ones that a
//      matrix typed again here gives (the grays of the theme are the same in every mode)
//   6. Media emulation: what the page asks about is said (nothing for the color scheme, since
//      `dark` is a class), and the one rule that asks about motion is answered
//   7. Content stress: six frames, the counts of the texts replaced are a count of the page's own
//      text nodes, and a long text makes a card taller
//   8. The theme matrix on a story whose content is drawn in a portal
//   9. A portal story: token lint reads what is drawn beside the root (a rule that only an element
//      on the body has is counted, with controls for a rule no element has, for the same element
//      inside the root and for both; the `style` attribute of a select's viewport is counted and
//      its row selects the element), and a token suggestion of the contrast check, for a text that is in a
//      portal, is applied and gives the ratio that it names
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
        if (m.type() === 'error' && !/favicon\.ico|Failed to load resource/.test(m.text()))
          errors.push(m.text().slice(0, 200));
      });
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      await page.setViewportSize({ width: 1440, height: 1000 });
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const base = 'http://127.0.0.1:6008/?path=/story/';
      const section = (heading) =>
        panel.locator('section').filter({ has: page.getByRole('heading', { name: heading }) });
      const open = async (id) => {
        await page.goto(`${base}${id}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const text = async (heading) => (await section(heading).innerText()).replace(/\n+/g, ' | ');

      // ---- 1. Token lint -------------------------------------------------------------------------
      await open('screens-pricing--default');
      await panel.getByRole('button', { name: 'Check tokens' }).click();
      await page.waitForTimeout(3000);
      const lint = await text('Token lint');
      out.data.lint = lint.slice(0, 400);
      const share = /Stylesheets: (\d+)% \((\d+) of (\d+) declarations use a token\)/.exec(lint);
      expect('token lint reports the share of declarations that use a token', share !== null, lint.slice(0, 300));
      if (share) {
        expect('the share is the numbers it is made of', Number(share[1]) === Math.floor((100 * Number(share[2])) / Number(share[3])) || Number(share[1]) === Math.round((100 * Number(share[2])) / Number(share[3])), share.slice(1));
      }
      // Tailwind's reset has `::file-selector-button { margin-inline-end: 4px }`, and 4px is the
      // value of `--spacing`. The page has no file input, so there is nothing for it to be about
      expect('the page has no file input', (await frame.locator('input[type="file"]').count()) === 0);
      expect('and no written-out value is reported for it', /No written-out value is the value of a token/.test(lint), lint.slice(0, 400));
      // With a file input in the story the same rule is about it, and the value is found
      await frame.locator('#storybook-root').evaluate((root) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.setAttribute('data-test-file', '');
        root.append(input);
      });
      await page.waitForTimeout(500);
      await panel.getByRole('button', { name: /^Check (tokens|again)$/ }).first().click();
      await page.waitForTimeout(3000);
      const withFile = await text('Token lint');
      out.data.lintWithFile = withFile.slice(0, 500);
      expect('with a file input in the story the rule of the reset applies: 4px is the value of --spacing', /1 written-out value equals a token/.test(withFile) && /4px/.test(withFile) && /--spacing/.test(withFile) && /margin-inline-end/.test(withFile), withFile.slice(0, 500));
      const spacing = await frame.locator('html').evaluate(() => {
        const probe = document.createElement('div');
        probe.style.width = 'var(--spacing)';
        document.body.append(probe);
        const width = getComputedStyle(probe).width;
        probe.remove();
        return width;
      });
      expect('--spacing is 4px in the browser', spacing === '4px', spacing);
      // The same for the parts of a date field and of a number field, which Chromium draws and a reset
      // writes on their own: two rules of the page's own, about no element that the story has yet
      await frame.locator('#storybook-root').evaluate((root) => {
        root.querySelector('[data-test-file]').remove();
        const style = document.createElement('style');
        style.textContent =
          '::-webkit-calendar-picker-indicator { margin-inline-end: 4px } ::-webkit-inner-spin-button { margin-inline-start: 4px }';
        document.head.append(style);
      });
      const lintAgain = async () => {
        await page.waitForTimeout(500);
        await panel.getByRole('button', { name: /^Check (tokens|again)$/ }).first().click();
        await page.waitForTimeout(3000);
        return text('Token lint');
      };
      const noInputs = await lintAgain();
      expect('two rules about the parts of fields that the story has none of say nothing', /No written-out value is the value of a token/.test(noInputs), noInputs.slice(0, 500));
      await frame.locator('#storybook-root').evaluate((root) => {
        const input = document.createElement('input');
        input.type = 'date';
        root.append(input);
      });
      const withDate = await lintAgain();
      expect(
        'a date field makes the first of them about it, and not the second',
        /1 declaration \u00b7 margin-inline-end/.test(withDate) && !/margin-inline-start/.test(withDate),
        withDate.slice(0, 600),
      );
      await frame.locator('#storybook-root').evaluate((root) => {
        const input = document.createElement('input');
        input.type = 'number';
        root.append(input);
      });
      const withNumber = await lintAgain();
      out.data.lintFields = { noInputs: noInputs.slice(0, 300), withDate: withDate.slice(0, 400), withNumber: withNumber.slice(0, 400) };
      expect('and a number field the second', /2 declarations/.test(withNumber) && /margin-inline-end/.test(withNumber) && /margin-inline-start/.test(withNumber), withNumber.slice(0, 600));

      // ---- 2. CSS coverage -----------------------------------------------------------------------
      await open('shadcn-card--default');
      const pageCounts = () =>
        frame.locator('body').evaluate(() => {
          const all = [...document.querySelectorAll('*')].filter((e) => !e.closest('[data-se-ui]'));
          return { elements: all.length };
        });
      const coverage = async () => {
        await panel.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
        await page.waitForTimeout(3500);
        const t = await text('CSS coverage');
        const n = (re) => {
          const m = re.exec(t);
          return m ? m.slice(1).map(Number) : [NaN, NaN, NaN];
        };
        return {
          text: t,
          read: n(/Read (\d+) elements/)[0],
          classes: n(/Classes: (\d+)% used \((\d+) of (\d+)\)/),
          tokens: n(/Tokens: (\d+)% used \((\d+) of (\d+)\)/),
          popover: n(/\| popover: (\d+) of (\d+) used/),
        };
      };
      const before = await coverage();
      const counted = await pageCounts();
      out.data.coverageBefore = { read: before.read, classes: before.classes, tokens: before.tokens, popover: before.popover, elements: counted.elements };
      expect('coverage read every element of the page (what is not the editor\'s)', before.read === counted.elements, { read: before.read, elements: counted.elements });
      // The catalogs that the class and token pickers list are what it divides by
      await editMode(true);
      await frame.locator('[data-slot="card"]').first().click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await page.getByRole('textbox', { name: 'Search classes' }).fill('bg-popover');
      await page.waitForTimeout(400);
      await page.getByRole('option', { name: /^bg-popover\b/ }).first().click();
      await page.waitForTimeout(800);
      const after = await coverage();
      out.data.coverageAfter = { read: after.read, classes: after.classes, tokens: after.tokens, popover: after.popover };
      expect('a class that was not used is now: one more class, of the same number', after.classes[1] === before.classes[1] + 1 && after.classes[2] === before.classes[2], { before: before.classes, after: after.classes });
      expect('the token that it reads is used now (the family went up by one)', after.popover[0] === before.popover[0] + 1 && after.popover[1] === before.popover[1], { before: before.popover, after: after.popover });
      expect('and so is the count of tokens', after.tokens[1] > before.tokens[1] && after.tokens[2] === before.tokens[2], { before: before.tokens, after: after.tokens });
      await editMode(false);

      // ---- 3. The accessibility check -----------------------------------------------------------
      const INTERACTIVE = new Set(['button', 'textbox', 'checkbox', 'switch', 'link', 'combobox', 'radio', 'slider', 'spinbutton', 'searchbox']);
      for (const id of ['screens-sign-in--default', 'screens-pricing--default', 'screens-settings--default']) {
        await open(id);
        await page.evaluate(() => {
          window.__a11y = [];
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/a11y-done', (m) => window.__a11y.push(m));
        });
        await panel.getByRole('button', { name: 'Check accessibility', exact: true }).click();
        await page.waitForFunction(() => window.__a11y.length > 0, null, { timeout: 20000 });
        const report = (await page.evaluate(() => window.__a11y[0])).report;
        const snapshot = (await frame.locator('#storybook-root').ariaSnapshot()).split('\n');
        const theirNames = snapshot
          .map((line) => /^\s*- ([a-z]+) "([^"]*)"/.exec(line))
          .filter((m) => m && INTERACTIVE.has(m[1]))
          .map((m) => `${m[1]} ${m[2]}`);
        const theirHeadings = snapshot
          .map((line) => /^\s*- heading "([^"]*)" \[level=(\d)\]/.exec(line))
          .filter(Boolean)
          .map((m) => `${m[2]} ${m[1]}`);
        const mine = report.names.map((n) => `${n.role} ${n.name}`);
        const myHeadings = report.headings.map((h) => `${h.level} ${h.name}`);
        out.data[id] = { names: mine, headings: myHeadings, landmarks: report.landmarks.length, findings: report.findingCount };
        expect(`${id}: the names are the ones in Chromium's snapshot, in its order`, JSON.stringify(mine) === JSON.stringify(theirNames) && mine.length > 0, { mine, theirs: theirNames });
        expect(`${id}: and so are the headings`, JSON.stringify(myHeadings) === JSON.stringify(theirHeadings), { mine: myHeadings, theirs: theirHeadings });
        expect(`${id}: the Tab order has the same stops as the names`, JSON.stringify(report.tabs.map((t) => `${t.role} ${t.name}`)) === JSON.stringify(mine), report.tabs.map((t) => t.name));
      }
      // shadcn's CardTitle is a `div`, so the sign-in page has no heading: the outline says so
      expect('the sign-in page has no heading (CardTitle is a div)', out.data['screens-sign-in--default'].headings.length === 0 && out.data['screens-pricing--default'].headings.join() === '1 Pricing', [out.data['screens-sign-in--default'].headings, out.data['screens-pricing--default'].headings]);

      // ---- 4. Redlines ---------------------------------------------------------------------------
      await open('screens-pricing--default');
      await editMode(true);
      const cards = frame.locator('[data-slot="card"]');
      await cards.nth(0).click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: 'Show distances' }).click();
      await page.waitForTimeout(300);
      const readLabels = () =>
        frame.locator('body').evaluate(() =>
          [...document.querySelectorAll('[data-se-redline="label"]')]
            .filter((e) => e.style.display === 'block')
            .map((e) => e.textContent),
        );
      // The overlay follows the pointer on the next frame: wait up to 4 s for something to be drawn,
      // and read what is there (an empty answer after that is a failure)
      const labelsDrawn = async () => {
        for (let i = 0; i < 20; i++) {
          const labels = await readLabels();
          if (labels.length > 0) {
            await page.waitForTimeout(200);
            return readLabels();
          }
          await page.waitForTimeout(200);
        }
        return [];
      };
      // The element under a point, and the card that is selected, as the page gives them
      const rectsAt = (n, position) =>
        cards.nth(n).evaluate((card, position) => {
          const box = card.getBoundingClientRect();
          const target = document.elementFromPoint(box.left + position.x, box.top + position.y);
          const t = target.getBoundingClientRect();
          const first = document.querySelector('[data-slot="card"]').getBoundingClientRect();
          return { target: { left: t.left, top: t.top, right: t.right, bottom: t.bottom }, selected: { left: first.left, top: first.top, right: first.right, bottom: first.bottom } };
        }, position);
      // A sibling below: the distance is from the bottom of the selected card to the top of the target
      for (const n of [1, 2]) {
        const position = { x: 20, y: 40 };
        await cards.nth(n).hover({ position });
        await page.waitForTimeout(400);
        const { target, selected } = await rectsAt(n, position);
        const labels = await labelsDrawn();
        out.data[`redlines-below-${n}`] = { labels, gap: target.top - selected.bottom };
        expect(`redlines: the distance to the card ${n + 1} is the gap of the rectangles`, labels.length === 1 && Number(labels[0]) === Math.round(target.top - selected.bottom), { labels, gap: target.top - selected.bottom });
      }
      // A child of the selected card: the four insets
      for (const position of [{ x: 40, y: 40 }, { x: 300, y: 130 }]) {
        await cards.nth(0).hover({ position });
        await page.waitForTimeout(400);
        const { target, selected } = await rectsAt(0, position);
        const insets = [target.top - selected.top, selected.right - target.right, selected.bottom - target.bottom, target.left - selected.left].map((v) => String(Math.round(v)));
        const labels = await labelsDrawn();
        out.data[`redlines-inside-${position.x}`] = { labels, insets };
        expect('redlines: inside the selected card the four insets are drawn', JSON.stringify([...labels].sort()) === JSON.stringify([...insets].sort()), { labels, insets });
      }
      await editMode(false);

      // ---- 5. Color vision simulation -------------------------------------------------------------
      const M = {
        protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
        deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
        tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
        achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
      };
      const lin = (c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      const enc = (v) => {
        v = Math.min(1, Math.max(0, v));
        return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
      };
      const worked = (mode, rgb) => {
        const [r, g, b] = rgb.map(lin);
        const m = M[mode];
        return [0, 1, 2].map((i) => enc(m[i * 3] * r + m[i * 3 + 1] * g + m[i * 3 + 2] * b));
      };
      const pixelAt = async (selector) => {
        const box = await frame.locator(selector).boundingBox();
        const clip = { x: Math.round(box.x + box.width / 2) - 3, y: Math.round(box.y + box.height / 2) - 3, width: 6, height: 6 };
        const buffer = await page.screenshot({ clip });
        return page.evaluate(async (b64) => {
          const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
          const bitmap = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const g = canvas.getContext('2d');
          g.drawImage(bitmap, 0, 0);
          const d = g.getImageData(Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2), 1, 1).data;
          return [d[0], d[1], d[2]];
        }, buffer.toString('base64'));
      };
      const far = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
      const cvd = page.getByRole('combobox', { name: 'Color vision simulation' });
      // Swatches: three in the theme's own colors, which are oklch custom properties, and three
      // saturated ones written here. The theme's colors in this preset are a red and grays (a gray
      // is the same in every mode, because each row of a matrix adds up to 1), so the three
      // literal ones are what moves in every mode: a green, a blue and an orange
      const swatches = ['var(--destructive)', 'var(--chart-1)', 'var(--primary)', 'rgb(0, 160, 60)', 'rgb(30, 60, 220)', 'rgb(200, 120, 30)'];
      const place = () =>
        frame.locator('body').evaluate((body, swatches) => {
          document.querySelectorAll('[data-sw]').forEach((e) => e.remove());
          swatches.forEach((value, i) => {
            const swatch = document.createElement('div');
            swatch.setAttribute('data-sw', String(i));
            swatch.style.cssText = `position:fixed;left:${10 + i * 70}px;top:10px;width:60px;height:60px;background:${value};z-index:1`;
            body.append(swatch);
          });
        }, swatches);
      await open('shadcn-button--default');
      for (const theme of ['light', 'dark']) {
        await page.evaluate((t) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: t } }), theme);
        await page.waitForTimeout(1200);
        await place();
        await cvd.selectOption('');
        await page.waitForTimeout(500);
        const plain = [];
        for (let i = 0; i < swatches.length; i++) plain.push(await pixelAt(`[data-sw="${i}"]`));
        const modes = theme === 'light' ? Object.keys(M) : ['deuteranopia'];
        for (const mode of modes) {
          await cvd.selectOption(mode);
          await page.waitForTimeout(600);
          let worst = 0;
          let moved = 0;
          for (let i = 0; i < swatches.length; i++) {
            const seen = await pixelAt(`[data-sw="${i}"]`);
            worst = Math.max(worst, far(seen, worked(mode, plain[i])));
            moved = Math.max(moved, far(seen, plain[i]));
          }
          out.data[`cvd-${theme}-${mode}`] = { plain, worst, moved };
          // Chromium's filter is within 2 levels of the arithmetic. WebKit's is up to 8 levels off in the darkest channel
          // of a saturated color (the blue of an orange: 0 where the arithmetic says 8), which is the engine's own
          // rounding in linear light and not the matrix: the others are within 2. So the bound is 2 in Chromium and 8
          // elsewhere, which still fails for a matrix entry that is wrong (those move a color by tens of levels)
          const bound = page.context().browser().browserType().name() === 'chromium' ? 2 : 8;
          expect(`${theme} theme, ${mode}: the six swatches are the worked-out colors, within ${bound} levels`, worst <= bound, { worst, plain });
          // The control: the mode did move a color, so that agreeing with the matrix is not agreeing about nothing
          expect(`${theme} theme, ${mode}: it moved a swatch by more than 20 levels`, moved > 20, { moved, plain });
        }
        await cvd.selectOption('');
        // The swatches are not all grays: the three written here and the theme's red have color in them
        expect(`${theme} theme: four of the swatches have color in them`, plain.filter((rgb) => Math.max(...rgb) - Math.min(...rgb) > 40).length >= 4, plain);
      }
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: 'light' } }));
      await page.waitForTimeout(800);

      // ---- 6. Media emulation ----------------------------------------------------------------------
      // A select that is open: its items have `outline-hidden`, which Tailwind writes with a rule for
      // forced colors (`outline: 2px solid transparent`), and they are in a portal
      await open('shadcn-select--open');
      await frame.locator('[data-slot="select-item"]').first().waitFor({ timeout: 30000 });
      const media = section('Media');
      const mediaText = async () => (await media.innerText()).replace(/\n+/g, ' | ');
      const first = await mediaText();
      expect('media: nothing asks about the color scheme, and the panel says so (dark is a class here)', /Nothing in the page's style sheets asks about prefers-color-scheme, so this changes nothing there\./.test(first), first.slice(0, 500));
      expect('media: one query asks about motion and one about forced colors', /1 media query in the page's style sheets asks about prefers-reduced-motion\./.test(first) && /1 media query in the page's style sheets asks about forced-colors\./.test(first), first.slice(0, 700));
      const outline = () =>
        frame.locator('[data-slot="select-item"]').first().evaluate((e) => {
          const s = getComputedStyle(e);
          return `${s.outlineStyle} ${s.outlineWidth}`;
        });
      const bodyBackground = () => frame.locator('body').evaluate((e) => getComputedStyle(e).backgroundColor);
      const plainOutline = await outline();
      const plainBackground = await bodyBackground();
      await media.getByRole('group', { name: 'Color scheme' }).getByRole('button', { name: 'Dark', exact: true }).click();
      await page.waitForTimeout(600);
      expect('media: Dark changes no query, and the page looks the same', /Changed 0 media queries\./.test(await mediaText()) && (await outline()) === plainOutline && (await bodyBackground()) === plainBackground, await mediaText());
      await media.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduce', exact: true }).click();
      await page.waitForTimeout(600);
      expect('media: Reduce changes one query', /Changed 1 media query\./.test(await mediaText()), (await mediaText()).slice(-300));
      await media.getByRole('group', { name: 'Forced colors' }).getByRole('button', { name: 'Active', exact: true }).click();
      await page.waitForTimeout(600);
      const forcedOutline = await outline();
      out.data.media = { plainOutline, forcedOutline, said: (await mediaText()).slice(-420) };
      expect('media: Active changes the other query: the items get the outline that the rule gives, and the count is two', /Changed 2 media queries\./.test(await mediaText()) && plainOutline.startsWith('none') && forcedOutline === 'solid 2px', { plainOutline, forcedOutline });
      await media.getByRole('button', { name: 'Clear', exact: true }).click();
      await page.waitForTimeout(600);
      expect('media: Clear gives the page back', (await outline()) === plainOutline, await outline());

      // ---- 7. Content stress -----------------------------------------------------------------------
      await open('screens-pricing--default');
      const story = 'screens-pricing--default';
      const dialog = page.getByRole('dialog', { name: 'Content' });
      await page.getByRole('button', { name: 'Show the story with stressed text' }).click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForTimeout(8000);
      const titles = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      expect('content: a frame for the page as it loads and one for each mode', titles.join('|') === ['Default', 'Long', 'Empty', 'Pseudo-localized', 'CJK', 'Right-to-left'].map((mode) => `${story} in ${mode}`).join('|'), titles);
      const inFrame = async (index, fn) => (await (await dialog.locator('iframe').nth(index).elementHandle()).contentFrame()).evaluate(fn);
      const sourceNodes = await inFrame(0, () => {
        const nodes = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.data.trim()) continue;
          if (n.parentElement.closest('script, style, noscript, template, textarea, title, .sb-wrapper, #storybook-docs, #storybook-highlights-root')) continue;
          nodes.push(n.data);
        }
        return nodes;
      });
      const withLetters = sourceNodes.filter((data) => /\p{L}/u.test(data)).length;
      const labels = await dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      out.data.content = { nodes: sourceNodes.length, withLetters, labels };
      expect('content: the page as it loads says so', labels[0] === 'Default: The page as it loads', labels[0]);
      for (const [index, mode] of [[1, 'Long'], [3, 'Pseudo-localized'], [4, 'CJK'], [5, 'Right-to-left']]) {
        expect(`content: ${mode}: the texts with letters are counted (${withLetters})`, labels[index] === `${mode}: ${withLetters} texts replaced`, [labels[index], withLetters]);
      }
      expect('content: Empty: every text that is not blank is counted', labels[2] === `Empty: ${sourceNodes.length} texts replaced`, [labels[2], sourceNodes.length]);
      const heights = [];
      for (let i = 0; i < 6; i++) heights.push(await inFrame(i, () => document.querySelector('[data-slot="card"]').getBoundingClientRect().height));
      out.data.content.cardHeights = heights;
      expect('content: a long text makes the card taller, and no text makes it shorter', heights[1] > heights[0] && heights[2] < heights[0], heights);
      expect('content: the width of the card is the same in every frame', (await Promise.all([0, 1, 2, 3, 4, 5].map((i) => inFrame(i, () => document.querySelector('[data-slot="card"]').getBoundingClientRect().width)))).every((w, _, all) => w === all[0]));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // ---- 8. The theme matrix on a story whose content is in a portal ------------------------------
      await open('shadcn-dialog--open');
      const themes = page.getByRole('dialog', { name: 'Themes' });
      await page.getByRole('button', { name: 'Show the story in every theme' }).click();
      await themes.waitFor({ timeout: 10000 });
      await themes.getByLabel('Style sheet themes').waitFor();
      await page.waitForFunction(() => !document.body.innerText.includes('Reading the themes'), null, { timeout: 15000 });
      const frames = await themes.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      const looks = [];
      for (let i = 0; i < frames.length; i++) {
        const inner = await (await themes.locator('iframe').nth(i).elementHandle()).contentFrame();
        await inner.waitForFunction((dark) => document.querySelector('[data-slot="dialog-content"]') !== null && document.documentElement.classList.contains('dark') === dark, i > 0, { timeout: 20000 });
        await inner.waitForTimeout(800);
        looks.push(await inner.evaluate(() => {
          const content = document.querySelector('[data-slot="dialog-content"]');
          return { dark: document.documentElement.classList.contains('dark'), inRoot: content.closest('#storybook-root') !== null, background: getComputedStyle(content).backgroundColor, title: getComputedStyle(document.querySelector('[data-slot="dialog-title"]')).color };
        }));
      }
      out.data.matrix = { frames, looks };
      expect('theme matrix: two frames, the page as it is and `.dark`', frames.length === 2 && looks.length === 2 && looks[0].dark === false && looks[1].dark === true, { frames, looks });
      expect('theme matrix: the dialog is a portal in both, and its panel and its title have the colors of the theme', looks.every((l) => !l.inRoot) && looks[0].background === 'oklch(1 0 0)' && looks[1].background === 'oklch(0.205 0 0)' && looks[0].title !== looks[1].title, looks);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // ---- 9. Token lint and a contrast suggestion on a portal story ----------------------------------
      // Token lint matches the rules against the elements in the story's root and the elements that
      // the story drew beside it (a dialog's content is on the body). A rule that no element has is
      // not counted; it is counted once an element has it, on the body or inside the root
      const lintAll = async () => {
        await panel.getByRole('button', { name: /^Check (tokens|again)/ }).first().click();
        await page.waitForTimeout(2500);
        const said = await text('Token lint');
        const declarations = /\((\d+) of (\d+) declarations use a token\)/.exec(said);
        const rules = /(\d+) style rules? apply to this story/.exec(said);
        lintRules = rules ? Number(rules[1]) : NaN;
        return declarations ? Number(declarations[2]) : NaN;
      };
      let lintRules = NaN;
      await open('shadcn-dialog--closed');
      const lintBase = await lintAll();
      const closedRules = lintRules;
      await frame.locator('body').evaluate(() => {
        const style = document.createElement('style');
        style.textContent = '.lint-probe { padding: 13px }';
        document.head.append(style);
      });
      await page.waitForTimeout(500);
      const lintStyle = await lintAll();
      await frame.locator('body').evaluate(() => {
        const el = document.createElement('div');
        el.className = 'lint-probe';
        el.textContent = 'probe';
        document.body.append(el);
      });
      await page.waitForTimeout(500);
      const lintBody = await lintAll();
      await frame.locator('body').evaluate(() => document.querySelector('#storybook-root').append(document.querySelector('.lint-probe')));
      await page.waitForTimeout(500);
      const lintRoot = await lintAll();
      // An element on the body again, with the one in the root still there: a rule is counted once
      await frame.locator('body').evaluate(() => {
        const el = document.createElement('div');
        el.className = 'lint-probe';
        el.textContent = 'probe too';
        document.body.append(el);
      });
      await page.waitForTimeout(500);
      const lintBoth = await lintAll();
      out.data.portalLint = { base: lintBase, styleOnly: lintStyle, onBody: lintBody, inRoot: lintRoot, inBoth: lintBoth, closedRules };
      expect(
        'token lint counts a rule only when an element has it: not with none, once with one on the body, once with one in the root, and once with both',
        Number.isFinite(lintBase) && lintStyle === lintBase && lintBody === lintBase + 1 && lintRoot === lintBase + 1 && lintBoth === lintBase + 1,
        out.data.portalLint,
      );
      // The open dialog has far more rules that apply than the closed one, which has its trigger only
      await open('shadcn-dialog--open');
      const openDeclarations = await lintAll();
      out.data.portalLint.open = { rules: lintRules, declarations: openDeclarations };
      expect(
        'the open dialog has more rules and more declarations apply to it than the closed one',
        lintRules >= closedRules + 10 && openDeclarations >= lintBase + 10,
        { closedRules, closedDeclarations: lintBase, open: out.data.portalLint.open },
      );

      // The `style` attributes of what a portal draws are read too, and a row's example selects the element.
      // Radix's open select writes `margin-top: 10px` on its viewport, outside the root, and 10px is the value of --radius
      await open('shadcn-select--closed');
      await panel.getByRole('button', { name: /^Check (tokens|again)/ }).first().click();
      await page.waitForTimeout(2500);
      const closedInline = await text('Token lint');
      expect('the closed select has no inline style to count', /Inline styles: nothing to count/.test(closedInline), closedInline.slice(0, 300));
      await open('shadcn-select--open');
      await frame.locator('[data-slot="select-item"]').first().waitFor({ timeout: 30000 });
      const inlineOnPage = await frame.locator('body').evaluate(() => {
        const found = [...document.querySelectorAll('[style]')].filter((e) => e.style.marginTop === '10px');
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;width:var(--radius)';
        document.body.append(probe);
        const radius = getComputedStyle(probe).width;
        probe.remove();
        // The label that the editor gives an element: its tag, its first two classes and the first 24 characters of its text
        const label = (e) => {
          const text = e.textContent.replace(/\s+/g, ' ').trim();
          return `${e.localName}${[...e.classList].slice(0, 2).map((c) => '.' + c).join('')}${text ? ` "${text.length > 24 ? text.slice(0, 24) + '\u2026' : text}"` : ''}`;
        };
        return { count: found.length, onBody: found.every((e) => e.parentElement === document.body), label: found[0] && label(found[0]), radius };
      });
      expect('the open select has one element with an inline margin-top of 10px, a child of the body, and --radius is 10px', inlineOnPage.count === 1 && inlineOnPage.onBody && inlineOnPage.radius === '10px', inlineOnPage);
      await panel.getByRole('button', { name: /^Check (tokens|again)/ }).first().click();
      await page.waitForTimeout(2500);
      const openInline = await text('Token lint');
      out.data.portalInline = openInline.slice(0, 520);
      expect(
        'token lint counts that inline style and reports it: 10px is --radius, in margin-top',
        /Inline styles: 0% \(0 of 1 declaration use a token\)/.test(openInline) && /1 written-out value equals a token/.test(openInline) && /10px/.test(openInline) && /--radius/.test(openInline) && /margin-top/.test(openInline),
        openInline.slice(0, 520),
      );
      await section('Token lint').getByRole('button').filter({ hasText: /^div/ }).first().click();
      await page.waitForTimeout(1000);
      const selected = await panel.innerText();
      expect('the row\'s example selects the portal\'s element: the panel names it by the label that the page\'s element has', inlineOnPage.label.length > 5 && selected.includes(inlineOnPage.label), { label: inlineOnPage.label, panel: selected.replace(/\n+/g, ' | ').slice(0, 300) });

      await open('shadcn-dialog--open');
      await editMode(true);
      await frame.locator('[data-slot="dialog-title"]').click();
      await page.waitForTimeout(900);
      await panel.getByRole('button', { name: 'color: choose a token', exact: true }).click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('border');
      await page.waitForTimeout(300);
      await page.getByRole('option').filter({ has: page.locator('.name', { hasText: /^--border$/ }) }).first().click();
      await page.waitForTimeout(800);
      await page.mouse.move(5, 5);
      await panel.getByRole('button', { name: /^Check (contrast|again)/ }).first().click();
      await page.waitForTimeout(2500);
      const failing = await panel.getByLabel('Failing texts').locator('li').first().innerText();
      const summary = (await panel.getByLabel('Summary').innerText()).trim();
      const found = /([\d.]+):1, needs ([\d.]+):1 .* text (#[0-9a-f]{6}) on (#[0-9a-f]{6})/.exec(failing);
      out.data.portalFailing = { summary, failing: failing.replace(/\n+/g, ' | ') };
      expect('the text in the portal fails, and it is the only failure', /^4 texts at AA: 2 pass, 1 fail, 1 cannot be told\./.test(summary), summary);
      // The WCAG ratio, written again here from the two hex colors that the report names
      const luminance = (hex) => {
        const channel = (i) => {
          const v = parseInt(hex.slice(i, i + 2), 16) / 255;
          return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
      };
      const ratio = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      expect('the report names the pair: the text is --border and the layer is the dialog panel, white', found !== null && found[3] === '#e5e5e5' && found[4] === '#ffffff', failing);
      if (found) expect('and the ratio is the one that the two colors make', Math.abs(Number(found[1]) - ratio(found[3], found[4])) <= 0.02, [found[1], ratio(found[3], found[4])]);
      const suggestions = await panel.getByLabel('Failing texts').getByRole('button', { name: /^(Text|Background) / }).allInnerTexts();
      out.data.portalFailing.suggestions = suggestions;
      expect(
        'the suggestions are for the text only (a background is offered for a layer inside the story\'s root)',
        suggestions.length > 0 && suggestions.every((label) => /^Text --/.test(label)),
        suggestions,
      );
      // A suggestion is applied, and its ratio is the one that the color it writes makes on white
      const wanted = suggestions.find((label) => /^Text --chart-3 /.test(label));
      expect('--chart-3 is among the suggestions', wanted !== undefined, suggestions);
      if (wanted) {
        const named = Number(/([\d.]+):1$/.exec(wanted)[1]);
        await panel.getByLabel('Failing texts').getByRole('button', { name: wanted, exact: true }).click();
        await page.waitForTimeout(900);
        const applied = await frame.locator('body').evaluate(() => {
          const title = document.querySelector('[data-slot="dialog-title"]');
          const swatch = document.createElement('div');
          swatch.style.cssText = 'position:fixed;color:var(--chart-3)';
          document.body.append(swatch);
          const want = getComputedStyle(swatch).color;
          swatch.remove();
          // The color as sRGB bytes, which a canvas converts from oklch
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const g = canvas.getContext('2d');
          g.fillStyle = want;
          g.fillRect(0, 0, 1, 1);
          const d = g.getImageData(0, 0, 1, 1).data;
          return { now: getComputedStyle(title).color, want, hex: '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('') };
        });
        out.data.portalFailing.applied = { ...applied, named };
        expect('the title now has the color of --chart-3', applied.now === applied.want, applied);
        expect('and the ratio that the suggestion named is the ratio of that color on white', Math.abs(named - ratio(applied.hex, '#ffffff')) <= 0.02, { named, mine: ratio(applied.hex, '#ffffff') });
        await panel.getByRole('button', { name: /^Check (contrast|again)/ }).first().click();
        await page.waitForTimeout(2500);
        const after = (await panel.getByLabel('Summary').innerText()).trim();
        expect('the check, run again, finds no failure', /^4 texts at AA: 3 pass, 0 fail, 1 cannot be told\./.test(after), after);
      }
      await editMode(false);

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
