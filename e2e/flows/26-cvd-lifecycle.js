// Color-vision simulation (M8, `cvdSimulation`), part 2: how long it lasts and what it touches.
// The simulation stays while stories are switched and goes when the control leaves the toolbar
// (the toolbar hidden with the Alt+T shortcut), so the canvas cannot stay filtered with no way to turn
// it off; it is not kept over a reload. Switching quickly between modes leaves one filter and one
// rule. A value that is not a mode (an option put into the control by script, a name that an
// object has) turns the simulation off and writes nothing into the manager. The panel keeps
// working under the filter (edit mode selects an element), and a check that reads computed colors
// (contrast) gives the same answer with and without it (the same failing text, the same ratio, and
// a control that the ratio of the simulated colors would have been another) and says that it
// reads the real colors.
// Writes no file. Needs e2e/fixtures/CvdTemp.stories.tsx in examples/radix-themes/src/screens/.
// Port 6007 (the Radix example, which has `cvdSimulation` and `contrast` switched on).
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
      const select = () => page.getByRole('combobox', { name: 'Color vision simulation' });
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const held = () => page.evaluate(() => ({
        svgs: document.querySelectorAll('svg[data-story-editor="cvd-filter"]').length,
        filters: [...document.querySelectorAll('svg[data-story-editor="cvd-filter"] filter')].map((f) => f.id),
        rules: [...document.querySelectorAll('style[data-story-editor="cvd-rule"]')].map((s) => s.textContent),
        iframeFilter: getComputedStyle(document.getElementById('storybook-preview-iframe')).filter,
      }));
      const nothing = (h) => h.svgs === 0 && h.rules.length === 0 && h.iframeFilter === 'none';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-cvdtemp--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#cv-red').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      // Contrast: the same answer with and without the filter, and the note only with it
      const note = () => panel.getByText('The color-vision simulation is on.', { exact: false });
      const check = async () => {
        await panel.getByRole('button', { name: /^Check (contrast|again)/ }).first().click();
        await panel.getByLabel('Summary').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
        return await panel.getByLabel('Summary').innerText();
      };
      expect('no note while the vision is normal', (await note().count()) === 0);
      const plain = await check();
      const failing = () => panel.getByLabel('Failing texts').innerText();
      const plainRows = await failing();
      // The control: the text of the fixture is rgb(200, 60, 60) on rgb(60, 150, 60), which fails
      // AA at 1.34:1 with its own colors and would be 1.90:1 under protanopia (worked out here
      // from the matrix), so an answer from simulated colors would show
      const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const enc = (v) => { v = Math.min(1, Math.max(0, v)); return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255); };
      const protan = [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998];
      const simulate = (rgb) => { const [r, g, b] = rgb.map(lin); return [0, 1, 2].map((i) => enc(protan[i * 3] * r + protan[i * 3 + 1] * g + protan[i * 3 + 2] * b)); };
      const luminance = (rgb) => { const [r, g, b] = rgb.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const shown = (value) => (Math.floor(value * 100) / 100).toFixed(2); // the panel cuts, it does not round
      const trueRatio = ratio([200, 60, 60], [60, 150, 60]);
      const simulatedRatio = ratio(simulate([200, 60, 60]), simulate([60, 150, 60]));
      expect('the control: the simulated ratio would differ from the true one', Math.abs(simulatedRatio - trueRatio) > 0.4, { trueRatio, simulatedRatio });
      expect('the chromatic text fails and is listed with its true ratio', plainRows.includes(shown(trueRatio)) && !plainRows.includes(shown(simulatedRatio)), { plainRows, trueRatio, simulatedRatio });
      await select().selectOption('protanopia');
      await page.waitForTimeout(500);
      expect('the note says that a check reads the real colors', (await note().count()) === 1);
      expect('and says it in full', /reads the colors the page really has, not the\s+simulated ones/.test(await panel.innerText()), await panel.innerText());
      const simulated = await check();
      expect('a contrast check says the same with the filter on', simulated === plain, { plain, simulated });
      expect('and lists the same failing texts with the same ratios', (await failing()) === plainRows, { plainRows, now: await failing() });
      out.data.summary = plain;
      out.data.ratios = { trueRatio, simulatedRatio };
      await select().selectOption({ value: '' });
      await page.waitForTimeout(400);
      expect('the note goes with the simulation', (await note().count()) === 0);

      // Edit mode works under the filter: a click on the canvas selects the swatch
      await select().selectOption('protanopia');
      await page.waitForTimeout(400);
      const editTool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      if ((await editTool.getAttribute('aria-pressed')) !== 'true') await editTool.click();
      await page.waitForTimeout(500);
      expect('before the click nothing is selected', (await panel.getByRole('button', { name: 'Deselect' }).count()) === 0);
      await frame.locator('#cv-green').click({ force: true });
      await page.waitForTimeout(600);
      expect('a click on the filtered canvas selects an element', (await panel.getByRole('button', { name: 'Deselect' }).count()) === 1);
      if ((await editTool.getAttribute('aria-pressed')) === 'true') await editTool.click();
      await page.waitForTimeout(400);

      // The other views show true colors: the frames of the widths view are not filtered, while the canvas behind it is
      await page.getByRole('button', { name: 'Show the story at several widths' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('iframe').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(800);
      const frames = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => getComputedStyle(el).filter));
      expect('the widths view has frames', frames.length >= 2, frames.length);
      expect('and none of them is filtered', frames.every((f) => f === 'none'), frames);
      expect('while the canvas behind is', (await held()).iframeFilter.includes('story-editor-cvd-protanopia'), await held());
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      if (await dialog.count()) await dialog.getByRole('button', { name: /close/i }).first().click();
      await page.waitForTimeout(300);

      // Switching stories keeps it
      await select().selectOption('tritanopia');
      await page.waitForTimeout(400);
      const welcome = page.locator('[data-item-id="screens-welcome--default"]');
      if (!(await welcome.count())) await page.locator('[data-item-id="screens-welcome"]').first().click();
      await welcome.first().click();
      await frame.locator('#storybook-root *').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      let h = await held();
      expect('after a story switch the mode is still tritanopia', (await select().inputValue()) === 'tritanopia', await select().inputValue());
      expect('and so is the filter on the iframe', h.svgs === 1 && h.filters.length === 1 && h.filters[0] === 'story-editor-cvd-tritanopia' && h.iframeFilter.includes('story-editor-cvd-tritanopia'), h);

      // Quick changes leave one filter and one rule
      for (let round = 0; round < 6; round++) {
        for (const mode of ['protanopia', 'deuteranopia', '', 'achromatopsia']) await select().selectOption({ value: mode });
      }
      await page.waitForTimeout(500);
      h = await held();
      expect('after many changes: the last mode (achromatopsia) is on, once', (await select().inputValue()) === 'achromatopsia' && h.svgs === 1 && h.rules.length === 1 && h.filters[0] === 'story-editor-cvd-achromatopsia', h);

      // Something that is not a mode turns it off and writes nothing
      for (const bad of ['__proto__', 'toString', 'constructor', 'protanopia"} body{display:none} #x{', '<img src=x onerror=window.__pwned=1>', 'url(javascript:1)']) {
        await select().selectOption('protanopia');
        await page.waitForTimeout(200);
        await page.evaluate((value) => {
          const el = [...document.querySelectorAll('select')].find((s) => s.getAttribute('aria-label') === 'Color vision simulation');
          const option = document.createElement('option');
          option.value = value;
          option.textContent = 'forged';
          el.appendChild(option);
          el.value = value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          option.remove();
        }, bad);
        await page.waitForTimeout(250);
        h = await held();
        expect(`a forged value ${JSON.stringify(bad).slice(0, 30)} turns it off and writes nothing`, nothing(h) && (await select().inputValue()) === '', h);
      }
      expect('and nothing ran', (await page.evaluate(() => window.__pwned)) === undefined);

      // The toolbar hidden (Alt+T): the control goes, so does the filter; shown again, it starts at normal vision
      await select().selectOption('deuteranopia');
      await page.waitForTimeout(400);
      await page.locator('body').click({ position: { x: 5, y: 5 }, force: true });
      await page.keyboard.press('Alt+KeyT');
      await page.waitForTimeout(800);
      const hidden = (await select().count()) === 0;
      h = await held();
      expect('with the toolbar hidden the control is gone', hidden, await select().count());
      expect('and so is the filter', nothing(h), h);
      await page.keyboard.press('Alt+KeyT');
      await page.waitForTimeout(800);
      expect('shown again, the control is back at normal vision', (await select().count()) === 1 && (await select().inputValue()) === '', (await select().count()));
      expect('and nothing is filtered', nothing(await held()));

      // A reload does not keep it
      await select().selectOption('protanopia');
      await page.waitForTimeout(300);
      await page.reload();
      await frame.locator('#storybook-root *').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);
      expect('after a reload it is at normal vision and nothing is filtered', (await select().inputValue()) === '' && nothing(await held()), await held());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
