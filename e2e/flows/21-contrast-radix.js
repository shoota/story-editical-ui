// Contrast (M8, `contrast`), part 1: the real Radix Themes stories, with a pixel oracle.
// For each story the check runs at AA and at AAA. Every text that is listed as failing has its
// background compared with the pixels: the texts are made transparent, the page is screenshot, and
// the pixel inside the text's box has to be the background the check says (within 2 per channel).
// Radix paints its surfaces with translucent tokens over a theme background, so a check that does
// not composite the layers is wrong here. Also: one outline on the canvas per failing text, at
// the text element's box, the story's DOM untouched by the check, and no console error.
// Writes no file. Port 6007 (the Radix example, which has `contrast` switched on).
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
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const open = async (story) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const level = async (name) => {
        const button = panel.getByRole('group', { name: 'Level' }).getByRole('button', {
          name,
          exact: true,
        });
        if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
      };
      const check = async () => {
        await panel.getByRole('button', { name: /^Check/ }).first().click();
        await panel.getByLabel('Summary').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const summaryOf = async () => {
        const text = await panel.getByLabel('Summary').innerText();
        const number = (re) => Number(re.exec(text)?.[1] ?? 0);
        return {
          text,
          scanned: number(/^(\d+) text/),
          pass: number(/(\d+) pass/),
          fail: number(/(\d+) fail/),
          unknown: number(/(\d+) cannot be told/),
          exempt: number(/(\d+) disabled/),
        };
      };
      const rowsOf = async () =>
        panel.getByLabel('Failing texts').locator('li').evaluateAll((items) =>
          items.map((item) => {
            const note = item.querySelector('p')?.textContent ?? '';
            const m = /^([\d.]+):1, needs ([\d.]+):1 .* text (#[0-9a-f]{6}) on (#[0-9a-f]{6})/.exec(
              note,
            );
            return {
              label: item.querySelector('button')?.textContent ?? '',
              ratio: m ? Number(m[1]) : NaN,
              required: m ? Number(m[2]) : NaN,
              fg: m?.[3],
              bg: m?.[4],
            };
          }),
        );
      const clear = async () => {
        const button = panel.getByRole('button', { name: 'Clear', exact: true });
        if (await button.count()) await button.click();
        await page.waitForTimeout(300);
      };
      const markBoxes = () =>
        frame.locator('body').evaluate(() =>
          [...document.querySelectorAll('[data-se-ui] > div')]
            .filter((box) => box.style.border.includes('224, 49, 49') && box.style.display === 'block')
            .map((box) => {
              const r = box.getBoundingClientRect();
              return { x: r.x, y: r.y, w: r.width, h: r.height };
            }),
        );

      // The text of every element of the story that has some, with where its text is, by the same
      // name the panel gives it
      const textsInStory = () =>
        frame.locator('body').evaluate(() => {
          const label = (el) => {
            const classes = [...el.classList].slice(0, 2).map((n) => `.${n}`);
            const text = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
            const excerpt = text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : '';
            return `${el.localName}${classes.join('')}${excerpt}`.slice(0, 200);
          };
          const root = document.getElementById('storybook-root');
          const found = [];
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          const seen = new Set();
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement;
            if (!el || seen.has(el) || !/\S/.test(n.nodeValue)) continue;
            seen.add(el);
            const range = document.createRange();
            range.selectNodeContents(n);
            const rect = [...range.getClientRects()].find((r) => r.width > 2 && r.height > 2);
            if (rect) {
              found.push({
                label: label(el),
                x: Math.floor(rect.left + rect.width / 2),
                y: Math.floor(rect.top + rect.height / 2),
              });
            }
          }
          return found;
        });

      // The pixels of the page with every text transparent (and the editor's own marks hidden),
      // read back at the points asked for
      const pixelsAt = async (points) => {
        await frame.locator('head').evaluate((head) => {
          const style = document.createElement('style');
          style.id = 'oracle-style';
          style.textContent =
            '* { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; } [data-se-ui] { display: none !important; }';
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

      await page.setViewportSize({ width: 1440, height: 1000 });
      const stories = [
        'radix-button--solid',
        'radix-button--soft',
        'radix-badge--default',
        'radix-callout-root--default',
        'radix-callout-text--default',
        'radix-card--default',
        'radix-heading--default',
        'radix-text--default',
        'screens-welcome--default',
      ];
      let compared = 0;
      let failingSeen = 0;
      const mismatches = [];
      for (const story of stories) {
        await open(story);
        const rootBefore = await frame.locator('#storybook-root').evaluate((el) => el.outerHTML);
        for (const name of ['AA', 'AAA']) {
          await level(name);
          const started = Date.now();
          await check();
          const took = Date.now() - started;
          const summary = await summaryOf();
          const rows = summary.fail > 0 ? await rowsOf() : [];
          const key = `${story} ${name}`;
          out.data[key] = {
            took,
            scanned: summary.scanned,
            pass: summary.pass,
            fail: summary.fail,
            unknown: summary.unknown,
            rows: rows.map((r) => `${r.label.slice(0, 30)} ${r.ratio} ${r.fg} on ${r.bg}`),
          };
          // Nothing is held back that does not have to be: every text of these stories is judged, but
          // the Card's, whose surface is a translucent `::before` under the text (`z-index: -1`),
          // which the styles of its ancestors do not show, so it is not given a ratio
          if (story === 'radix-card--default') {
            expect(`${key}: the Card's text cannot be told`, summary.unknown === 1 && summary.pass === 0 && summary.fail === 0, summary);
          } else {
            expect(`${key}: every text is judged`, summary.unknown === 0, summary);
          }
          expect(`${key}: the counts add up`, summary.pass + summary.fail + summary.unknown + summary.exempt === summary.scanned, summary);
          expect(`${key}: a row for each failing text`, rows.length === Math.min(summary.fail, 100), { rows: rows.length, fail: summary.fail });
          // Each row's numbers: the ratio that is shown is what the colors it shows come to, and
          // it is below what is needed
          for (const row of rows) {
            expect(`${key}: ${row.label}: the row is readable`, Number.isFinite(row.ratio) && row.fg && row.bg, row);
            if (!row.fg || !row.bg) continue;
            const own = ratioOf(rgbOf(row.fg), rgbOf(row.bg));
            expect(`${key}: ${row.label}: the ratio follows from the colors`, Math.abs(own - row.ratio) < 0.05, { own, shown: row.ratio });
            expect(`${key}: ${row.label}: it is under the line`, row.ratio < row.required, row);
          }
          // One outline per failing text, and nothing in the story's markup
          const boxes = await markBoxes();
          expect(`${key}: one outline per row`, boxes.length === rows.length, { boxes: boxes.length, rows: rows.length });
          const rootNow = await frame.locator('#storybook-root').evaluate((el) => el.outerHTML);
          expect(`${key}: the story's markup is as it was`, rootNow === rootBefore);

          // The oracle: this background is what is on the screen
          if (rows.length > 0) {
            const texts = await textsInStory();
            const counts = new Map();
            for (const t of texts) counts.set(t.label, (counts.get(t.label) ?? 0) + 1);
            const pairs = rows
              .map((row) => ({ row, at: texts.find((t) => t.label === row.label) }))
              .filter(({ row, at }) => at && counts.get(row.label) === 1);
            await clear();
            const pixels = await pixelsAt(pairs.map(({ at }) => ({ x: at.x, y: at.y })));
            const box = await page.locator('#storybook-preview-iframe').boundingBox();
            expect(`${key}: the screenshot is the preview`, box && box.width > 100);
            pairs.forEach(({ row }, i) => {
              failingSeen++;
              const shown = rgbOf(row.bg);
              const seen = pixels[i];
              const worst = Math.max(Math.abs(shown.r - seen.r), Math.abs(shown.g - seen.g), Math.abs(shown.b - seen.b));
              compared++;
              if (worst > 2) mismatches.push({ key, label: row.label, shown: row.bg, seen });
            });
          }
          await clear();
        }
      }
      expect('there were texts to compare against pixels', compared >= 8, compared);
      expect('every background that is listed is on the screen', mismatches.length === 0, mismatches.slice(0, 6));
      out.data.compared = compared;
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
