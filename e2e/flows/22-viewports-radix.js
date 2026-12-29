// Viewports (M8, `viewports`), part 1. Needs the fixture story in the Radix example, and removes
// nothing itself:
//   cp e2e/fixtures/ResponsiveTemp.stories.tsx examples/radix-themes/src/screens/   (then wait ~9 s)
//   ... run this flow (port 6007) ...
//   rm examples/radix-themes/src/screens/ResponsiveTemp.stories.tsx
// The view shows a story at several widths, side by side, in iframes of its own. Checked here:
// the breakpoints it lists against the style sheets' own text (a second, independent reading) and
// against a fixture with known conditions of every kind; each frame really has the width it is
// labelled with and the page in it really changes at the breakpoint (the computed colors of the
// fixture on both sides of a switch); scale and height; the limits (at most 8 frames, a width is
// held between 120 and 4000 and whole); removing and closing; unsaved edits are shown in the
// frames; the story's markup is not touched. Writes no file.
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
      const story = 'screens-responsivetemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#rv-box').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const dialog = page.getByRole('dialog', { name: 'Viewports' });
      const toolButton = page.getByRole('button', { name: 'Show the story at several widths' });
      const openView = async () => {
        await toolButton.click();
        await dialog.waitFor({ timeout: 10000 });
        await dialog.getByLabel('Breakpoints').waitFor();
        // The breakpoints are read from the preview: "Reading…" goes away
        await page.waitForFunction(
          () => !document.body.innerText.includes('Reading the breakpoints'),
          null,
          { timeout: 15000 },
        );
        await page.waitForTimeout(400);
      };
      const closeView = async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
      };
      const groups = () =>
        dialog.getByLabel('Breakpoints').getByRole('group').evaluateAll((els) =>
          els.map((el) => {
            const label = el.getAttribute('aria-label') ?? '';
            const m = /^(from|up to) (\d+)px · @(media|container) · (\d+) rules?$/.exec(label);
            return m
              ? {
                  kind: m[1] === 'from' ? 'min' : 'max',
                  width: Number(m[2]),
                  source: m[3],
                  count: Number(m[4]),
                  buttons: [...el.querySelectorAll('button')].map((b) => Number(b.textContent)),
                }
              : { bad: label };
          }),
        );
      const frames = () =>
        dialog.locator('iframe').evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return {
              title: el.title,
              width: Number.parseInt(el.style.width, 10),
              height: Number.parseInt(el.style.height, 10),
              scale: Number((/scale\(([\d.]+)\)/.exec(el.style.transform) ?? [])[1]),
              rect: { w: r.width, h: r.height },
              src: el.getAttribute('src'),
            };
          }),
        );
      const pressed = (name) =>
        dialog.getByRole('button', { name, exact: true }).first().getAttribute('aria-pressed');
      /** What a frame's page says, once the story is in it */
      const inFrame = async (width, fn, arg) => {
        const all = await dialog.locator('iframe').elementHandles();
        for (const h of all) {
          const w = await h.evaluate((el) => Number.parseInt(el.style.width, 10));
          if (w !== width) continue;
          const f = await h.contentFrame();
          await f.waitForSelector('#rv-box', { timeout: 30000 });
          return f.evaluate(fn, arg);
        }
        return undefined;
      };
      const rootBefore = await frame.locator('#storybook-root').evaluate((el) => el.outerHTML);

      // ---- The tool is there, and opens a dialog ------------------------------------------------
      expect('the toolbar has the button', (await toolButton.count()) === 1);
      await openView();
      expect('the dialog is open', await dialog.isVisible());

      // ---- The widths on offer ------------------------------------------------------------------
      for (const width of [320, 375, 768, 1024, 1280, 1440]) {
        expect(`preset ${width} is offered`, (await pressed(`Width ${width}px`)) !== null, width);
      }
      expect('375, 768 and 1280 are shown first', (await pressed('Width 375px')) === 'true' && (await pressed('Width 768px')) === 'true' && (await pressed('Width 1280px')) === 'true');
      expect('320 is not', (await pressed('Width 320px')) === 'false');
      let shown = await frames();
      expect('three frames, in order of width', shown.map((f) => f.width).join() === '375,768,1280', shown.map((f) => f.width));
      expect('each frame is the story, by its id', shown.every((f) => f.src === `iframe.html?id=${story}&viewMode=story`), shown.map((f) => f.src));
      for (const f of shown) {
        expect(`${f.width}: the frame is as wide as it says once scaled`, Math.abs(f.rect.w - f.width * f.scale) <= 1.5, f);
      }
      // Side by side without a scroll: the scale is the one that fits
      const fitted = await dialog.locator('iframe').first().evaluate((el) => {
        const area = el.closest('div[class]')?.parentElement?.parentElement;
        return area ? { scroll: area.scrollWidth, client: area.clientWidth } : null;
      });
      expect('the frames fit the window at the default scale', fitted && fitted.scroll <= fitted.client + 1, fitted);

      // ---- Every frame has the width it is labelled with ----------------------------------------
      for (const width of [375, 768, 1280]) {
        const inner = await inFrame(width, () => ({ w: innerWidth, strict: matchMedia('(min-width: 768px)').matches }));
        expect(`${width}: the page in the frame is ${width}px wide`, inner?.w === width, inner);
        expect(`${width}: and the media query agrees`, inner?.strict === (width >= 768), inner);
      }

      // ---- The breakpoints, against the style sheets' own text -----------------------------------
      const listed = await groups();
      expect('every group reads as a breakpoint', listed.every((g) => !g.bad), listed.filter((g) => g.bad));
      out.data.listed = listed.map((g) => `${g.kind}${g.width}${g.source[0]}x${g.count}`).join(' ');
      const key = (g) => `${g.source}:${g.kind}:${g.width}`;
      const ours = new Map(listed.map((g) => [key(g), g]));

      // The text of every style of the page (and of the sheets it links), read as text
      const cssText = await frame.locator('body').evaluate(async () => {
        const parts = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '');
        for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
          try {
            parts.push(await (await fetch(link.href)).text());
          } catch {}
        }
        return parts.join('\n');
      });
      // `min-width` and `max-width` in an `@media` or `@container` prelude, in px, em or rem
      const fromText = new Set();
      for (const [, kind, prelude] of cssText.matchAll(/@(media|container)\b([^{;]*)\{/g)) {
        for (const [, edge, value, unit] of prelude.matchAll(/(min|max)-width\s*:\s*(\d+(?:\.\d+)?|\.\d+)(px|em|rem)/gi)) {
          const px = Number(value) * (unit === 'px' ? 1 : 16);
          fromText.add(edge.toLowerCase() === 'min' ? `${kind}:min:${Math.ceil(px)}` : `${kind}:max:${Math.floor(px)}`);
        }
      }
      const missing = [...fromText].filter((k) => !ours.has(k));
      expect('every min-width / max-width condition in the text is listed', missing.length === 0, missing);
      // What is listed and is not in the text came from the range syntax of the fixture
      const extra = [...ours.keys()].filter((k) => !fromText.has(k));
      expect('what is listed beyond the text is only the fixture\'s range syntax', extra.sort().join() === ['container:min:201', 'media:max:499', 'media:min:1000', 'media:min:401'].sort().join(), extra);
      expect('Radix Themes is there: its five breakpoints', [520, 768, 1024, 1280, 1640].every((w) => ours.has(`media:min:${w}`)), [...ours.keys()]);
      expect('every one holds a rule', listed.every((g) => g.count >= 1), listed.filter((g) => g.count < 1));

      // ---- The fixture: exact counts, and nothing for what is not a width -----------------------
      const fx = (k) => ours.get(k)?.count;
      expect('640px in px and in em are one breakpoint with two rules', fx('media:min:640') === 2, fx('media:min:640'));
      expect('max-width 900px, behind `screen and`', fx('media:max:900') === 1, fx('media:max:900'));
      expect('a range inside a layer: width >= 1000px', fx('media:min:1000') === 1, fx('media:min:1000'));
      expect('a media query inside @supports', fx('media:min:1111') === 1, fx('media:min:1111'));
      expect('400px < width < 500px is from 401 and up to 499', fx('media:min:401') === 1 && fx('media:max:499') === 1, [fx('media:min:401'), fx('media:max:499')]);
      expect('a media query nested in a style rule', fx('media:min:777') === 1, fx('media:min:777'));
      expect('a fraction: max-width 800.5px holds up to 800, min-width 850.2px from 851', fx('media:max:800') === 1 && fx('media:min:851') === 1, [fx('media:max:800'), fx('media:min:851')]);
      expect('a named container query', fx('container:min:300') === 1, fx('container:min:300'));
      expect('an unnamed container range: width > 200px is from 201', fx('container:min:201') === 1, fx('container:min:201'));
      for (const w of [556, 7000]) {
        expect(`nothing for a condition that is not a plain width (${w})`, ![...ours.values()].some((g) => g.width === w), w);
      }
      const labels = (await dialog.getByLabel('Breakpoints').innerText());
      expect('a color scheme or a resolution is not listed', !/dark|dppx|resolution/i.test(labels), labels.slice(0, 200));
      // A breakpoint offers the two widths either side of the switch
      expect('from 640px offers 639 and 640', ours.get('media:min:640')?.buttons.join() === '639,640', ours.get('media:min:640')?.buttons);
      expect('up to 900px offers 900 and 901', ours.get('media:max:900')?.buttons.join() === '900,901', ours.get('media:max:900')?.buttons);

      // ---- The page really switches at the widths it offers --------------------------------------
      await dialog.getByRole('group', { name: /^from 640px/ }).getByRole('button', { name: 'Width 639px' }).click();
      await dialog.getByRole('group', { name: /^from 640px/ }).getByRole('button', { name: 'Width 640px' }).click();
      await dialog.getByRole('group', { name: /^up to 900px/ }).getByRole('button', { name: 'Width 900px' }).click();
      await dialog.getByRole('group', { name: /^up to 900px/ }).getByRole('button', { name: 'Width 901px' }).click();
      await page.waitForTimeout(800);
      shown = await frames();
      expect('seven frames now, in order', shown.map((f) => f.width).join() === '375,639,640,768,900,901,1280', shown.map((f) => f.width));
      const look = (width) =>
        inFrame(width, () => {
          const style = getComputedStyle(document.getElementById('rv-box'));
          return { background: style.backgroundColor, border: style.borderTopWidth, inner: innerWidth };
        });
      const a = await look(639);
      const b = await look(640);
      const c = await look(900);
      const d = await look(901);
      expect('639px is the narrow look: red', a?.background === 'rgb(255, 0, 0)' && a.inner === 639, a);
      expect('640px is the wide look: green', b?.background === 'rgb(0, 128, 0)' && b.inner === 640, b);
      expect('900px still has the border of max-width: 900px', c?.border === '5px', c);
      expect('901px does not', d?.border === '0px', d);

      // A fraction: the browser says where it flips, and the widths offered are either side of it
      for (const w of [639, 640, 900, 901]) await dialog.getByRole('button', { name: `Remove the ${w}px frame` }).click();
      for (const [group, widths] of [[/^up to 800px/, [800, 801]], [/^from 851px/, [850, 851]]]) {
        for (const w of widths) await dialog.getByRole('group', { name: group }).getByRole('button', { name: `Width ${w}px` }).click();
      }
      await page.waitForTimeout(800);
      const probe = (width) => inFrame(width, () => {
        const style = getComputedStyle(document.getElementById('rv-box'));
        return { mb: style.marginBottom, pb: style.paddingBottom, w: innerWidth };
      });
      const p800 = await probe(800);
      const p801 = await probe(801);
      const p850 = await probe(850);
      const p851 = await probe(851);
      expect('max-width 800.5px still holds at 800', p800?.mb === '2px', p800);
      expect('and not at 801', p801?.mb === '0px', p801);
      expect('min-width 850.2px does not hold at 850', p850?.pb === '4px', p850);
      expect('and holds at 851', p851?.pb === '11px', p851);
      for (const w of [800, 801, 850, 851]) await dialog.getByRole('button', { name: `Remove the ${w}px frame` }).click();

      // ---- Scale and height ------------------------------------------------------------------------
      await dialog.getByLabel('Scale').selectOption('1');
      await page.waitForTimeout(400);
      shown = await frames();
      expect('at 100% a frame is as wide as its width', shown.every((f) => Math.abs(f.rect.w - f.width) <= 1.5), shown.map((f) => [f.width, f.rect.w]));
      const scroll = await dialog.locator('iframe').first().evaluate((el) => {
        const area = el.closest('div[class]')?.parentElement?.parentElement;
        return { scroll: area.scrollWidth, client: area.clientWidth };
      });
      expect('and the frames scroll sideways', scroll.scroll > scroll.client, scroll);
      await dialog.getByLabel('Scale').selectOption('0.5');
      await dialog.getByLabel('Height').selectOption('600');
      await page.waitForTimeout(400);
      shown = await frames();
      expect('at 50% a frame is half as wide', shown.every((f) => Math.abs(f.rect.w - f.width / 2) <= 1.5), shown.map((f) => [f.width, f.rect.w]));
      expect('at 600px high, and so 300 on screen', shown.every((f) => f.height === 600 && Math.abs(f.rect.h - 300) <= 1.5), shown.map((f) => [f.height, f.rect.h]));
      await dialog.getByLabel('Scale').selectOption('fit');
      await dialog.getByLabel('Height').selectOption('fit');
      await page.waitForTimeout(400);

      // ---- A width of one's own ------------------------------------------------------------------------
      const custom = dialog.getByLabel('Custom width', { exact: true });
      const add = dialog.getByRole('button', { name: 'Add the custom width' });
      const widthsNow = async () => (await frames()).map((f) => f.width).join();
      expect('back to three', (await widthsNow()) === '375,768,1280', await widthsNow());
      await custom.fill('500');
      await add.click();
      expect('500 is added, in its place', (await widthsNow()) === '375,500,768,1280', await widthsNow());
      expect('and the box is emptied', (await custom.inputValue()) === '');
      await custom.fill('500');
      await custom.press('Enter');
      expect('the same width twice is one frame (Enter adds too)', (await frames()).filter((f) => f.width === 500).length === 1);
      await custom.fill('50');
      await add.click();
      expect('50 is held to 120', (await widthsNow()) === '120,375,500,768,1280', await widthsNow());
      await custom.fill('120.4');
      await add.click();
      expect('120.4 is 120, and not a second one', (await frames()).filter((f) => f.width === 120).length === 1, await widthsNow());
      await custom.fill('');
      await add.click();
      expect('nothing typed is refused and says so', (await custom.getAttribute('aria-invalid')) === 'true');
      expect('and adds no frame', (await frames()).length === 5, await widthsNow());
      await custom.fill('99999');
      await add.click();
      expect('99999 is held to 4000', (await widthsNow()) === '120,375,500,768,1280,4000', await widthsNow());

      // ---- At most 8 frames ------------------------------------------------------------------------------
      await custom.fill('150');
      await add.click();
      await custom.fill('200');
      await add.click();
      expect('eight frames', (await frames()).length === 8, await widthsNow());
      expect('the add button is off at the limit', await add.isDisabled());
      expect('so are the presets that are not shown', await dialog.getByRole('button', { name: 'Width 320px', exact: true }).isDisabled());
      expect('and the ones that are shown are not', !(await dialog.getByRole('button', { name: 'Width 768px', exact: true }).first().isDisabled()));
      expect('it says why', (await dialog.getByText('At most 8 widths at once.').count()) === 1);
      await custom.fill('300');
      await custom.press('Enter');
      expect('Enter does not add a ninth either', (await frames()).length === 8, await widthsNow());
      await dialog.getByRole('button', { name: 'Remove the 4000px frame' }).click();
      expect('removing one frees the place', (await frames()).length === 7 && !(await add.isDisabled()), await widthsNow());

      // ---- Removing, and closing -----------------------------------------------------------------------------
      await dialog.getByRole('button', { name: 'Remove the 768px frame' }).click();
      expect('a frame is removed', !(await widthsNow()).split(',').includes('768'), await widthsNow());
      expect('and its button is not pressed', (await pressed('Width 768px')) === 'false');
      // Escape closes it from inside a frame too
      const inside = await (await dialog.locator('iframe').first().elementHandle()).contentFrame();
      await inside.locator('#rv-box').click();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('Escape closes it, also when a frame has the focus', (await dialog.count()) === 0);
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      expect('and its frames go', (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());
      expect('the story is as it was', (await frame.locator('#storybook-root').evaluate((el) => el.outerHTML)) === rootBefore);

      // ---- The frames are not in edit mode, even when the story's own preview is --------------------------
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(500);
      await openView();
      const third = await (await dialog.locator('iframe').nth(2).elementHandle()).contentFrame();
      await third.locator('#rv-box').waitFor({ timeout: 30000 });
      await third.locator('#rv-box').dblclick({ force: true });
      await page.waitForTimeout(600);
      const inEdit = await third.evaluate(() => ({
        textbox: document.querySelectorAll('[aria-label="Edit text in place"]').length,
        editable: document.querySelectorAll('[contenteditable]').length,
        text: document.getElementById('rv-box').textContent,
      }));
      expect('a double click in a frame opens no text editor', inEdit.textbox === 0 && inEdit.editable === 0, inEdit);
      expect('and the text is as it was', inEdit.text === 'Responsive box', inEdit);
      await closeView();
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(400);

      // ---- A switch of story closes the view: it is of the story it was opened on -----------------------------
      // (Storybook's own shortcut for the previous story, which works with the view open)
      await openView();
      await page.keyboard.press('Alt+ArrowLeft');
      await dialog.waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      expect('a story switch closes the view', (await dialog.count()) === 0);
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#rv-box').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);

      // ---- Unsaved edits are in the frames ---------------------------------------------------------------------
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(500);
      const box = await frame.locator('#rv-box').boundingBox();
      await page.mouse.dblclick(box.x + 5, box.y + 5);
      await page.waitForTimeout(300);
      await frame.getByRole('textbox', { name: 'Edit text in place' }).fill('Edited box');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(800);
      expect('the edit is on the canvas', (await frame.locator('#rv-box').innerText()) === 'Edited box');
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await openView();
      expect('the view says the edits are not saved', (await dialog.getByText('Showing unsaved edits').count()) === 1);
      const texts = [];
      for (const width of [375, 768, 1280]) texts.push(await inFrame(width, () => document.getElementById('rv-box').textContent));
      expect('every frame shows them', texts.every((t) => t === 'Edited box'), texts);
      await closeView();

      // A value changed in Controls is not in the frames, and the view says so; it does not say the
      // markup is edited. Storybook's own `args` in the address is how a flow changes a control
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}&args=label:Changed`, { timeout: 60000 });
      await frame.locator('#rv-box').waitFor({ timeout: 60000 });
      await frame.getByText('Changed', { exact: true }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);
      await openView();
      expect('a Controls value is said not to be applied', (await dialog.getByText('Edited Controls values are not applied in these frames').count()) === 1);
      expect('and nothing is said to be shown', (await dialog.getByText('Showing unsaved edits').count()) === 0);
      const fourth = await (await dialog.locator('iframe').first().elementHandle()).contentFrame();
      await fourth.locator('#rv-box').waitFor({ timeout: 30000 });
      expect('the frames hold the story\'s own value', (await fourth.locator('.rv-nest').innerText()) === 'Nested');
      await closeView();
      // Back to the story's own values: no note
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#rv-box').waitFor({ timeout: 60000 });
      await frame.getByText('Nested', { exact: true }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);
      await openView();
      expect('no Controls note when the values are the story\'s own', (await dialog.getByText('Edited Controls values are not applied in these frames').count()) === 0);
      await closeView();

      // A draft that holds only an arg is not an edit of the markup, even though a draft holds everything
      await page.evaluate(
        (id) => sessionStorage.setItem('story-editor:drafts', JSON.stringify({ [id]: { overrides: [], args: { label: 'Changed' } } })),
        story,
      );
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.getByText('Changed', { exact: true }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);
      await openView();
      expect('a draft of an arg says the Controls value is not applied', (await dialog.getByText('Edited Controls values are not applied in these frames').count()) === 1);
      expect('and not that the markup is edited', (await dialog.getByText('Showing unsaved edits').count()) === 0);
      await closeView();
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await frame.locator('#rv-box').waitFor({ timeout: 60000 });
      await frame.getByText('Nested', { exact: true }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);

      // ---- The view takes the keys while it is open, also in edit mode --------------------------------
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(500);
      await frame.locator('#rv-inner').click();
      await page.waitForTimeout(600);
      await toolButton.focus();
      await openView();
      const focusIn = await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null);
      expect('focus is in the view when it opens', focusIn);
      // Tab goes around inside the view, forwards and backwards
      // A press of Tab or Shift+Tab may leave the focus nowhere (on the page's body) in a browser that passes it through
      // its own window between two stops, which Chromium does not do. That is allowed once, only if the next press brings
      // the focus back into the view: what is not allowed is the focus on a control outside the view
      let escaped = 0;
      let onBody = 0;
      let lost = 0;
      let wasBody = false;
      for (const [key, times] of [['Tab', 70], ['Shift+Tab', 12]]) {
        for (let i = 0; i < times; i++) {
          await page.keyboard.press(key);
          const state = await page.evaluate(() => ({ inside: document.activeElement?.closest('[role="dialog"]') != null, body: document.activeElement === document.body }));
          if (!state.inside) {
            if (state.body) onBody++;
            else escaped++;
            if (wasBody) lost++;
          }
          wasBody = !state.inside && state.body;
        }
      }
      const chromium = page.context().browser().browserType().name() === 'chromium';
      expect('Tab never leaves the view', escaped === 0 && lost === 0 && (!chromium || onBody === 0), { escaped, lost, onBody });
      // A key that edit mode would take (it deletes the selected element) goes nowhere
      await dialog.getByRole('button', { name: 'Width 320px', exact: true }).focus();
      await page.keyboard.press('Delete');
      // Playwright's WebKit takes Backspace on a page as "go back" and leaves the page, whatever has the focus,
      // so it is pressed only where it is a key to the page (Chromium); Delete is the same command in the editor
      if (page.context().browser().browserType().name() === 'chromium') await page.keyboard.press('Backspace');
      await page.waitForTimeout(500);
      expect('Delete in the view does not touch the element behind it', (await frame.locator('#rv-inner').count()) === 1 && (await frame.locator('#rv-inner').isVisible()));
      // The first Escape closes the view; edit mode and the selection are not touched by it
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('the first Escape closes the view', (await dialog.count()) === 0);
      expect('edit mode is still on', (await page.getByRole('button', { name: 'Edit mode (toolbar)' }).getAttribute('aria-pressed')) === 'true');
      expect('and focus is back on the toolbar button', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Show the story at several widths'));
      if ((await dialog.count()) > 0) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(400);
      await page.evaluate(() => sessionStorage.clear());

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
