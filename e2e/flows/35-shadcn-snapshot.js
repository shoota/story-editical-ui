// shadcn/ui example (the third example), part 3: copying a page as styled HTML or as a PNG when
// its colors are oklch, `oklab` (what a `color-mix` computes to) and Tailwind's layers. Writes no
// file. The dev server of `examples/shadcn-ui` must be running on port 6008 (`npm run
// storybook:shadcn`; `htmlSnapshot` is on there). The copy is put in a blank page and compared with
// the canvas by element, not by pixel: the example's font (Inter, a web font) is used by name and
// not included, so the text of a copy is set in another face, which the notes say.
async (page) => {
  const out = { failed: [], data: {} };
  let context;
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      context = await page.context().browser().newContext({
        viewport: { width: 1600, height: 1100 },
        deviceScaleFactor: 1,
      });
      // Chromium is given the clipboard permissions and read back. WebKit has no such permission names (Playwright refuses
      // them there), so what the page hands to the clipboard (the text, the bytes of the image) is caught on its way, and
      // the browser's own write is still made
      const chromium = page.context().browser().browserType().name() === 'chromium';
      if (chromium) {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: 'http://127.0.0.1:6008',
        });
      } else {
        await context.addInitScript(() => {
          const state = (window.__clip = { text: null, writes: [] });
          const c = navigator.clipboard;
          if (!c) return;
          const writeText = c.writeText.bind(c);
          const write = c.write.bind(c);
          c.writeText = (t) => { state.text = t; return writeText(t); };
          c.write = async (items) => {
            const entry = { types: [...items[0].types] };
            try {
              const blob = await items[0].getType(entry.types[0]);
              const bytes = new Uint8Array(await blob.arrayBuffer());
              let t = '';
              for (const b of bytes) t += String.fromCharCode(b);
              entry.b64 = btoa(t);
            } catch (e) {
              entry.err = String(e).slice(0, 80);
            }
            state.writes.push(entry);
            return write(items);
          };
        });
      }
      const p = await context.newPage();
      const errors = [];
      p.on('console', (m) => {
        if (m.type() === 'error' && !/favicon\.ico/.test(m.location().url ?? ''))
          errors.push(m.text().slice(0, 200));
      });
      p.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = p.frameLocator('#storybook-preview-iframe');
      const panel = p.getByRole('tabpanel', { name: 'Story Editor' });
      await p.goto('http://127.0.0.1:6008/?path=/story/screens-pricing--default', { timeout: 60000 });
      await p.evaluate(() => sessionStorage.clear());
      await p.reload();
      await frame.locator('#storybook-root [data-slot="card"]').first().waitFor({ timeout: 60000 });
      await p.waitForTimeout(2500);
      const tab = p.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await p.waitForTimeout(800);

      // The look of every element of the canvas that draws a color: its tag, its text, and the
      // colors the browser computed for it
      const looks = () => {
        const list = [];
        const seen = (root) => {
          for (const e of root.querySelectorAll('*')) {
            const s = getComputedStyle(e);
            const bg = s.backgroundColor;
            const text = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
            const paints = bg !== 'rgba(0, 0, 0, 0)';
            if (!paints && !text) continue;
            list.push(`${e.localName}|${text.slice(0, 30)}|${paints ? bg : ''}|${text ? s.color : ''}`);
          }
        };
        const root = document.querySelector('#storybook-root') ?? document.body.firstElementChild;
        seen(root);
        return list.sort();
      };

      // (1) Styled HTML
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      const area = panel.getByLabel('Exported text');
      await area.waitFor({ timeout: 30000 });
      await p.waitForTimeout(300);
      const rich = await area.inputValue();
      const status = await panel.getByText(/^(Copied the styled HTML|Select the text below)/).first().textContent();
      expect('the status says it was copied', status === 'Copied the styled HTML', status);
      expect('the clipboard has the text that is shown', (await p.evaluate(() => (window.__clip ? window.__clip.text : navigator.clipboard.readText()))) === rich);
      const notes = await panel.getByRole('list', { name: 'Not exported' }).locator('li').allTextContents();
      out.data.notes = notes;
      expect('the one thing the copy cannot hold is the web font, by name', notes.length === 1 && /^Web fonts are used by name, not included: .*Inter Variable/.test(notes[0]), notes);
      out.data.richChars = rich.length;
      expect('the copy writes colors in the notation of the page', /oklch\(0\.205 0 0\)/.test(rich));
      for (const [what, pattern] of [['a class', /\sclass=/], ['an editor mark', /data-se-/], ['a style element', /<style/i], ['a script', /<script/i]]) {
        expect(`the copy has no ${what}`, !pattern.test(rich), rich.match(pattern)?.[0]);
      }
      const original = await frame.locator('#storybook-root').evaluate(looks);
      const rootBox = await frame.locator('#storybook-root').evaluate((e) => { const r = e.getBoundingClientRect(); return { w: Math.ceil(r.width), h: Math.ceil(r.height) }; });
      const blank = await context.newPage();
      await blank.setViewportSize({ width: rootBox.w, height: rootBox.h });
      await blank.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">${rich}</body></html>`);
      await blank.waitForTimeout(400);
      // `looks` reads `#storybook-root`, which the blank page does not have: it takes the copy's top element
      const copy = await blank.evaluate(looks);
      out.data.counts = { original: original.length, copy: copy?.length };
      expect('the copy has a look for as many elements as the canvas', copy !== null && copy.length === original.length, out.data.counts);
      const missing = original.filter((entry, i) => entry !== copy?.[i]);
      expect('every text and every background has the color the canvas computed for it', missing.length === 0, missing.slice(0, 5));
      expect('(and the canvas has the colors that make the comparison mean something)', original.some((e) => e.includes('oklch(0.205 0 0)')) && original.some((e) => e.includes('oklch(0.556 0 0)')), original.slice(0, 4));
      // Boxes: each card is where it is in the canvas, in a page of the canvas's width
      const boxesIn = (root) => [...root.querySelectorAll('*')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width]; });
      const originalCards = await frame.locator('#storybook-root').evaluate((root) => {
        const base = root.getBoundingClientRect();
        return [...root.querySelectorAll('[data-slot="card"]')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x - base.x), Math.round(r.y - base.y), Math.round(r.width)]; });
      });
      const copyBoxes = await blank.evaluate((src) => {
        const top = document.body.firstElementChild;
        const base = top.getBoundingClientRect();
        return [...top.querySelectorAll('*')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x - base.x), Math.round(r.y - base.y), Math.round(r.width)]; });
      }, boxesIn.toString());
      out.data.cards = originalCards;
      expect('three cards, side by side', originalCards.length === 3 && new Set(originalCards.map((c) => c[1])).size <= 2, originalCards);
      expect('the copy has an element of each card\'s place and width (within 2 px)', originalCards.every(([x, y, w]) => copyBoxes.some(([cx, cy, cw]) => Math.abs(cx - x) <= 2 && Math.abs(cy - y) <= 2 && Math.abs(cw - w) <= 2)), { originalCards, copy: copyBoxes.slice(0, 8) });
      await blank.close();

      // (2) PNG
      await panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await panel.getByText(/^(Copied the PNG|Copy the image below)/).first().waitFor({ timeout: 40000 });
      const png = await panel.getByText(/^(Copied the PNG|Copy the image below)/).first().textContent();
      out.data.png = { status: png };
      expect('the PNG is reported as copied, at the size of the page', /^Copied the PNG \(\d+ x \d+ px\)$/.test(png ?? ''), png);
      const drawn = await p.evaluate(async () => {
        let blob;
        if (window.__clip) {
          // The last image with bytes that the page handed to the clipboard (WebKit)
          const written = window.__clip.writes.filter((w) => w.b64 && w.types.includes('image/png')).pop();
          blob = new Blob([Uint8Array.from(atob(written.b64), (c) => c.charCodeAt(0))], { type: 'image/png' });
        } else {
          const items = await navigator.clipboard.read();
          blob = await items[0].getType('image/png');
        }
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const g = canvas.getContext('2d');
        g.drawImage(bitmap, 0, 0);
        const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
        let ink = 0;
        let dark = 0;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3] > 0 && (px[i] < 250 || px[i + 1] < 250 || px[i + 2] < 250)) ink++;
          if (px[i + 3] > 0 && px[i] < 80 && px[i + 1] < 80 && px[i + 2] < 80) dark++;
        }
        return { width: bitmap.width, height: bitmap.height, ink, dark };
      });
      out.data.png.drawn = drawn;
      const size = /\((\d+) x (\d+) px\)/.exec(png ?? '');
      expect('the image is twice the size the status says', size !== null && drawn.width === 2 * Number(size[1]) && drawn.height === 2 * Number(size[2]), [drawn, png]);
      expect('it has ink on it: the borders and the text, and the dark fill of the main button', drawn.ink > 5000 && drawn.dark > 2000, drawn);
      // A page of white with text and thin borders: 6% of the pixels have ink (a border of 3px on every box, which a copy without the border rule drew, has 23%)
      expect('and not more than a page of text and thin borders has', drawn.ink < 0.15 * drawn.width * drawn.height, drawn);

      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  } finally {
    await context?.close().catch(() => {});
  }
  return out;
}
