// Color-vision simulation (M8, `cvdSimulation`), part 1: a pixel oracle. The story has flat
// swatches (e2e/fixtures/CvdTemp.stories.tsx, copied into examples/radix-themes/src/screens/
// first; remove it again after). For every mode the toolbar control is set, the page is
// screenshot and the pixel in the middle of each swatch is held to a worked-out color: sRGB to
// linear light, the matrix of the published model (typed again here, not read from the addon),
// back to sRGB, within 2 levels. The same is read for a `position: fixed` swatch and for one in a
// portal in <body>, which have to give the simulated color of the swatch that they repeat (a
// filter inside the page would move or miss them). Also: grays and white are kept, achromatopsia
// agrees with Chromium's own emulation (CDP, within 2), the filter is on the preview iframe in
// the manager and the story's document is the same text before, during and after (no mark, no
// style; after the clicks and the typing, whose one visible effect, the count, is set aside), the
// page still takes clicks and typing, and the manager holds one filter at a time.
// Writes no file. Port 6007 (the Radix example, which has `cvdSimulation` switched on).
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
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-cvdtemp--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#cv-red').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      // The model's matrices (Machado, Oliveira, Fernandes 2009, severity 1.0), linear light
      const M = {
        protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
        deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
        tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
        achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
      };
      const swatches = {
        red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], yellow: [255, 255, 0],
        cyan: [0, 255, 255], magenta: [255, 0, 255], white: [255, 255, 255], black: [0, 0, 0],
        gray: [128, 128, 128], orange: [255, 128, 0], brand: [0, 102, 204], olive: [110, 140, 40],
      };
      const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const enc = (v) => { v = Math.min(1, Math.max(0, v)); return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255); };
      const worked = (mode, rgb) => {
        const [r, g, b] = rgb.map(lin);
        const m = M[mode];
        return [0, 1, 2].map((i) => enc(m[i * 3] * r + m[i * 3 + 1] * g + m[i * 3 + 2] * b));
      };
      const read = async (selector) => {
        const box = await frame.locator(selector).boundingBox();
        const clip = { x: Math.round(box.x + box.width / 2) - 3, y: Math.round(box.y + box.height / 2) - 3, width: 6, height: 6 };
        const buffer = await page.screenshot({ clip });
        return await page.evaluate(async (b64) => {
          const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
          const bitmap = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const g = canvas.getContext('2d');
          g.drawImage(bitmap, 0, 0);
          const d = g.getImageData(Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2), 1, 1).data;
          return [d[0], d[1], d[2]];
        }, buffer.toString('base64'));
      };
      const readAll = async () => {
        const result = {};
        for (const name of Object.keys(swatches)) result[name] = await read(`#cv-${name}`);
        result.fixed = await read('#cv-fixed');
        result.portal = await read('#cv-portal');
        return result;
      };
      const far = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
      const document_ = () => frame.locator('html').evaluate((html) => html.outerHTML);
      const sheets = () => frame.locator('html').evaluate((html) => ({
        sheets: html.ownerDocument.styleSheets.length,
        styles: html.ownerDocument.querySelectorAll('style').length,
        htmlStyle: html.getAttribute('style'),
        bodyStyle: html.ownerDocument.body.getAttribute('style'),
        htmlFilter: getComputedStyle(html).filter,
        bodyFilter: getComputedStyle(html.ownerDocument.body).filter,
        marks: [...html.ownerDocument.querySelectorAll('*')].filter((el) => [...el.attributes].some((a) => /cvd|simulat|vision/i.test(a.name))).length,
      }));
      const managerHolds = () => page.evaluate(() => ({
        svgs: document.querySelectorAll('svg[data-story-editor="cvd-filter"]').length,
        filters: [...document.querySelectorAll('svg[data-story-editor="cvd-filter"] filter')].map((f) => f.id),
        rules: [...document.querySelectorAll('style[data-story-editor="cvd-rule"]')].map((s) => s.textContent),
        iframeFilter: getComputedStyle(document.getElementById('storybook-preview-iframe')).filter,
      }));

      // Before: the control is there, set to normal vision, nothing in the manager, true colors
      expect('the control is on the toolbar', (await select().count()) === 1);
      expect('it starts at normal vision', (await select().inputValue()) === '');
      const options = await select().locator('option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
      expect('the options are normal vision and the four modes, in order', JSON.stringify(options.map((o) => o[0])) === JSON.stringify(['', 'protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia']), options);
      expect('each option is named for its mode', options.every(([value, label]) => (value === '' ? label === 'Normal vision' : label.toLowerCase().startsWith(value))), options);
      let held = await managerHolds();
      expect('before: no filter, no rule', held.svgs === 0 && held.rules.length === 0 && held.iframeFilter === 'none', held);
      const before = await readAll();
      for (const [name, rgb] of Object.entries(swatches)) expect(`before: ${name} is itself`, far(before[name], rgb) === 0, before[name]);
      expect('before: the fixed swatch is red', far(before.fixed, swatches.red) === 0, before.fixed);
      expect('before: the portal swatch is green', far(before.portal, swatches.green) === 0, before.portal);
      const htmlBefore = await document_();
      const sheetsBefore = await sheets();

      const cdp = await page.context().newCDPSession(page);
      const modes = Object.keys(M);
      out.data.differenceFromChromium = {};
      for (const mode of modes) {
        await select().selectOption(mode);
        await page.waitForTimeout(500);
        held = await managerHolds();
        expect(`${mode}: one filter and one rule in the manager`, held.svgs === 1 && held.filters.length === 1 && held.rules.length === 1, held);
        expect(`${mode}: the filter has this mode's id`, held.filters[0] === `story-editor-cvd-${mode}`, held.filters);
        expect(`${mode}: the rule is on the preview iframe`, held.rules[0] === `#storybook-preview-iframe { filter: url(#story-editor-cvd-${mode}); }`, held.rules);
        expect(`${mode}: the iframe is filtered`, held.iframeFilter.includes(`story-editor-cvd-${mode}`), held.iframeFilter);
        const colorSpace = await page.evaluate(() => document.querySelector('svg[data-story-editor="cvd-filter"] filter').getAttribute('color-interpolation-filters'));
        expect(`${mode}: the filter says its color space`, colorSpace === 'linearRGB', colorSpace);
        const now = await readAll();
        let worst = 0;
        for (const [name, rgb] of Object.entries(swatches)) {
          const want = worked(mode, rgb);
          const gap = far(now[name], want);
          worst = Math.max(worst, gap);
          expect(`${mode}: ${name} is ${want} (within 2)`, gap <= 2, { got: now[name], want });
        }
        expect(`${mode}: the fixed swatch has the simulated red`, far(now.fixed, worked(mode, swatches.red)) <= 2, { got: now.fixed, want: worked(mode, swatches.red) });
        expect(`${mode}: the portal swatch has the simulated green`, far(now.portal, worked(mode, swatches.green)) <= 2, { got: now.portal, want: worked(mode, swatches.green) });
        expect(`${mode}: white, black and gray are kept`, far(now.white, [255, 255, 255]) <= 1 && far(now.black, [0, 0, 0]) === 0 && far(now.gray, [128, 128, 128]) <= 1, [now.white, now.black, now.gray]);
        expect(`${mode}: the story's document is the same text`, (await document_()) === htmlBefore);
        const s = await sheets();
        expect(`${mode}: the story's styles, marks and filters are unchanged`, JSON.stringify(s) === JSON.stringify(sheetsBefore) && s.marks === 0, { s, sheetsBefore });
        expect(`${mode}: the swatch's own color is still its own`, (await frame.locator('#cv-red').evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(255, 0, 0)');
        // Chromium's own emulation, for the record; achromatopsia has to agree
        await select().selectOption({ value: '' });
        await page.waitForTimeout(300);
        await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: mode });
        await page.waitForTimeout(300);
        const theirs = await readAll();
        await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
        await page.waitForTimeout(300);
        let gap = 0;
        for (const name of Object.keys(swatches)) gap = Math.max(gap, far(now[name], theirs[name]));
        out.data.differenceFromChromium[mode] = gap;
        if (mode === 'achromatopsia') expect('achromatopsia agrees with Chromium within 2', gap <= 2, gap);
        for (const gray of ['white', 'black', 'gray']) expect(`${mode}: Chromium keeps ${gray} too`, far(theirs[gray], swatches[gray]) <= 1, theirs[gray]);
        await select().selectOption(mode);
        await page.waitForTimeout(300);
      }

      // The page takes the pointer and the keyboard as it did
      await select().selectOption('deuteranopia');
      await page.waitForTimeout(400);
      await frame.locator('#cv-button').click();
      await frame.locator('#cv-button').click();
      await frame.locator('#cv-input').click();
      await page.keyboard.type('abc');
      expect('clicks land under the filter', (await frame.locator('#cv-clicks').textContent()) === '2', await frame.locator('#cv-clicks').textContent());
      expect('typing works under the filter', (await frame.locator('#cv-input').inputValue()) === 'abc');

      // Back to normal vision: nothing is left in the manager and the colors are the true ones
      await select().selectOption({ value: '' });
      await page.waitForTimeout(500);
      held = await managerHolds();
      expect('after: no filter, no rule', held.svgs === 0 && held.rules.length === 0 && held.iframeFilter === 'none', held);
      const after = await readAll();
      for (const [name, rgb] of Object.entries(swatches)) expect(`after: ${name} is itself`, far(after[name], rgb) === 0, after[name]);
      // What the clicks changed is the count that the button shows; the typed text is a property,
      // not markup. Set the count aside and the document is the text it was
      const same = (html) => html.replace(/(<span [^>]*id="cv-clicks"[^>]*>)\d+(<\/span>)/, '$1N$2');
      const htmlAfter = await document_();
      expect('after: the count is the one thing that changed in the story\'s document', htmlAfter !== htmlBefore && same(htmlAfter) === same(htmlBefore), (() => { let i = 0; const a = same(htmlBefore), b = same(htmlAfter); while (i < a.length && a[i] === b[i]) i++; return { length: [htmlBefore.length, htmlAfter.length], differsAt: i, before: a.slice(Math.max(0, i - 60), i + 80), after: b.slice(Math.max(0, i - 60), i + 80) }; })());
      expect('after: the story\'s styles and marks are unchanged', JSON.stringify(await sheets()) === JSON.stringify(sheetsBefore), await sheets());
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
