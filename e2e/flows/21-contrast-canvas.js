// Contrast (M8, `contrast`), part 5: the color under a text that nothing paints behind, in the four
// pairs of the manager's color scheme and the page's. A page's canvas (`Canvas`) follows its
// `color-scheme`, but the screen shows it only when the page's scheme is not the iframe element's:
// when the two are the same the canvas is transparent and what shows is what is behind the page, the
// iframe element's own background (Storybook gives it a white one). So under the manager's dark
// theme a page with `color-scheme: dark` and no background anywhere is white on the screen, while
// `Canvas` is #121212. The pixel on the screen is the oracle: the check has to name that color, and
// list a text exactly when its ratio to that pixel is below 4.5. Two texts, #222 (fails on a dark
// backdrop only) and #ddd (fails on a white one only), so that the row says which backdrop was
// assumed. Writes no file. Port 6007.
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
      const open = async () => {
        await page.goto('http://127.0.0.1:6007/?path=/story/radix-button--solid', { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const check = async () => {
        await panel.getByRole('button', { name: /^Check/ }).first().click();
        await panel.getByLabel('Summary').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const rowsOf = async () =>
        panel.getByLabel('Failing texts').locator('li').evaluateAll((items) =>
          items.map((item) => {
            const note = item.querySelector('p')?.textContent ?? '';
            const m = /^([\d.]+):1, needs ([\d.]+):1 .* \u00b7 text (#[0-9a-f]{6}) on (#[0-9a-f]{6})/.exec(note);
            return {
              label: item.querySelector('button')?.textContent ?? '',
              ratio: m ? Number(m[1]) : NaN,
              fg: m?.[3],
              bg: m?.[4],
            };
          }),
        );
      const rgbOf = (hex) => ({
        r: Number.parseInt(hex.slice(1, 3), 16),
        g: Number.parseInt(hex.slice(3, 5), 16),
        b: Number.parseInt(hex.slice(5, 7), 16),
      });
      const luminance = ({ r, g, b }) => {
        const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratioOf = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      const near = (a, b, tolerance) =>
        Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) <= tolerance;
      /** The pixel at the center of each text, with every text made transparent, from a screenshot of the iframe */
      const pixelsOf = async (ids) => {
        const points = await frame.locator('body').evaluate((_, list) => {
          return list.map((id) => {
            const range = document.createRange();
            range.selectNodeContents(document.getElementById(id));
            const r = [...range.getClientRects()].find((q) => q.width > 2 && q.height > 2);
            return { x: Math.floor(r.left + r.width / 2), y: Math.floor(r.top + r.height / 2) };
          });
        }, ids);
        await frame.locator('head').evaluate((head) => {
          const style = document.createElement('style');
          style.id = 'oracle-style';
          style.textContent =
            '* { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; } [data-se-ui] { display: none !important; }';
          head.append(style);
        });
        await page.waitForTimeout(250);
        const box = await page.locator('#storybook-preview-iframe').boundingBox();
        const shot = await page.screenshot({ clip: box, type: 'png' });
        await frame.locator('#oracle-style').evaluate((el) => el.remove());
        return page.evaluate(
          async ({ b64, points }) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.drawImage(bitmap, 0, 0);
            return points.map(({ x, y }) => {
              const [r, g, b] = context.getImageData(x, y, 1, 1).data;
              return { r, g, b };
            });
          },
          { b64: shot.toString('base64'), points },
        );
      };

      /** Checks the page and compares what it says with the pixel on the screen */
      const judge = async (tag) => {
        await check();
        const rows = await rowsOf();
        const [seen] = await pixelsOf(['cv-a']);
        const darkText = rows.find((r) => r.label.includes('"dark-text'));
        const lightText = rows.find((r) => r.label.includes('"light-text'));
        const failsDark = ratioOf(rgbOf('#222222'), seen) < 4.5;
        const failsLight = ratioOf(rgbOf('#dddddd'), seen) < 4.5;
        out.data[tag] = { seen, rows: rows.map((r) => `${r.label} ${r.ratio} on ${r.bg}`), failsDark, failsLight };
        expect(`${tag}: the #222 text is listed when it fails on what is on the screen`, Boolean(darkText) === failsDark, out.data[tag]);
        expect(`${tag}: the #ddd text is listed when it fails on what is on the screen`, Boolean(lightText) === failsLight, out.data[tag]);
        for (const row of [darkText, lightText]) {
          if (row) expect(`${tag}: ${row.label} is judged against the color on the screen`, near(rgbOf(row.bg), seen, 2), { bg: row.bg, seen });
        }
        expect(`${tag}: one of the two fails (so this checks something)`, failsDark !== failsLight, { failsDark, failsLight });
        return seen;
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      const seenBy = {};
      for (const manager of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: manager });
        await open();
        const managerDark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
        expect(`${manager} manager: the scheme is the one asked for`, managerDark === (manager === 'dark'), managerDark);
        // Two texts that nothing paints behind: every box above them is made transparent
        await frame.locator('#storybook-root').evaluate((root) => {
          const box = document.createElement('div');
          box.id = 'cv-box';
          box.innerHTML =
            '<p id="cv-a" style="margin:0;padding:0 4px;font:20px sans-serif;color:#222222">dark-text</p>' +
            '<p id="cv-b" style="margin:0;padding:0 4px;font:20px sans-serif;color:#dddddd">light-text</p>';
          root.prepend(box);
          for (let el = root; el; el = el.parentElement) {
            el.style.setProperty('background', 'transparent', 'important');
            el.dataset.cvBare = '';
          }
        });
        for (const preview of ['light', 'dark']) {
          const tag = `manager ${manager}, page ${preview}`;
          await frame.locator('html').evaluate((html, value) => {
            html.style.colorScheme = value;
          }, preview);
          await page.waitForTimeout(400);
          seenBy[`${manager}/${preview}`] = await judge(tag);
        }
      }
      // The iframe element's own color may be translucent: it is laid over what the manager paints behind it
      await page.locator('#storybook-preview-iframe').evaluate((el) => {
        el.style.setProperty('background-color', 'rgba(200, 0, 0, 0.5)', 'important');
      });
      await page.waitForTimeout(400);
      const veiled = await judge('manager dark, page dark, a translucent iframe element');
      expect('the translucent iframe element changes what is on the screen (so this checks the layers)', !near(veiled, seenBy['dark/dark'], 20), { veiled, plain: seenBy['dark/dark'] });
      await page.locator('#storybook-preview-iframe').evaluate((el) => el.style.removeProperty('background-color'));
      // The dark canvas shows only where the browser paints it: a dark page in a light manager
      expect('light manager, dark page: the canvas is dark on the screen', seenBy['light/dark'].r < 80, seenBy['light/dark']);
      expect('light manager, light page: white', seenBy['light/light'].r === 255, seenBy['light/light']);
      expect('dark manager, light page: white (the browser paints a white canvas)', seenBy['dark/light'].r === 255, seenBy['dark/light']);
      out.data.darkManagerDarkPage = seenBy['dark/dark'];
      await page.emulateMedia({ colorScheme: null });
      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
