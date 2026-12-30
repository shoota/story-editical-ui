// Copying the canvas as a PNG (M8, `htmlSnapshot`), part 2.
// Radix Themes example (port 6007, the feature is on there). Needs the fixture
// e2e/fixtures/SnapTemp.stories.tsx copied into examples/radix-themes/src/screens/ (and deleted
// after). Writes nothing to disk: the image is put on the clipboard and shown.
//
// The PNG is drawn by the manager from the text of the snapshot (an SVG image with the markup in a
// foreignObject), at twice the px of the page. It is compared with Playwright's own screenshot of
// the canvas at the same scale; the pixels may differ only where the page has what a PNG cannot
// hold (a web font that is not installed, an image at another address, a form control, a counter,
// a password, a scrolled container, a reference outside the copy, an iframe, a video), and
// do differ there, so the comparison can see a difference. The clipboard holds the very bytes that
// are shown; when the clipboard refuses, the image is shown with a line that says so; a page that
// is too long for a PNG says so and the clipboard is left as it was. Nothing is fetched for the
// drawing.
async (page) => {
  const out = { failed: [], data: {} };
  let context;
  let denied;
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const browser = page.context().browser();
      // Chromium is given the clipboard permissions and read back. WebKit has no such permission names (Playwright's
      // `grantPermissions` refuses them), so the clipboard is not read there: what the page writes is caught on its way
      // (`window.__clip`) and the browser's own write is still made
      const chromium = browser.browserType().name() === 'chromium';
      const shim = async (ctx) => {
        if (chromium) return;
        await ctx.addInitScript(() => {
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
      };
      // (a write from `evaluate` has no user gesture; WebKit may refuse it, and the catch has already seen the text)
      const seed = (pg) =>
        chromium
          ? pg.evaluate(() => navigator.clipboard.writeText('left as it was'))
          : pg.evaluate(() => navigator.clipboard.writeText('left as it was').catch(() => {}));
      const readText = (pg) =>
        chromium ? pg.evaluate(() => navigator.clipboard.readText()) : pg.evaluate(() => window.__clip.text);
      // The images that were written with bytes in them (the page hands the clipboard a promise for the image before it is
      // made, and a page that is too large rejects it: that write has no bytes, and leaves the clipboard as it was)
      const writesOf = (pg) =>
        chromium
          ? Promise.resolve(0)
          : pg.evaluate(() => window.__clip.writes.filter((w) => w.types.includes('image/png') && w.b64).length);
      const PIXEL = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
        'base64',
      );
      const base = 'http://127.0.0.1:6007/?path=/story/';
      // WebKit asks for the preview's own address, as an image, when the page with the references to `#id` is copied (it is the
      // address of the page, not one that the markup names; the other addresses are counted by `hits`)
      const own = (u) => u.startsWith('http://127.0.0.1:6007/iframe.html?id=screens-snaptemp--rich');
      const start = async (ctx, id, waitFor) => {
        const p = await ctx.newPage();
        const errors = [];
        p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
        const frame = p.frameLocator('#storybook-preview-iframe');
        await p.goto(`${base}${id}`, { timeout: 60000 });
        await p.evaluate(() => sessionStorage.clear());
        await p.reload();
        await frame.locator(waitFor).first().waitFor({ state: 'attached', timeout: 60000 });
        await p.waitForTimeout(2500);
        const tab = p.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await p.waitForTimeout(500);
        return { p, frame, errors, panel: p.getByRole('tabpanel', { name: 'Story Editor' }) };
      };
      const pixelDiff = (pg, a, b, regions, tolerance = 8, block = 1) =>
        pg.evaluate(async ([a, b, regions, tolerance, block]) => {
          const load = (s) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + s; });
          const [ia, ib] = await Promise.all([load(a), load(b)]);
          const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
          const get = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
          let da = get(ia), db = get(ib);
          // WebKit puts a line of text at a whole px of the page before the picture is drawn larger, and measures a generated
          // text a little differently from the same text in an element: a line or a word sits a px away from where the page has it,
          // and the edge of every letter differs. With `block` more than 1 the two pictures are compared as the mean of each square
          // of `block` px: a box, an image, a color or a size that is not the page's still shows, and a text a px away does not
          let W = w, H = h, R = regions, margin = 6;
          if (block > 1) {
            const bw = Math.ceil(w / block), bh = Math.ceil(h / block);
            const mean = (d) => {
              const sum = new Float64Array(bw * bh * 3), n = new Float64Array(bw * bh);
              for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                const k = ((y / block) | 0) * bw + ((x / block) | 0), i = (y * w + x) * 4;
                sum[k * 3] += d[i]; sum[k * 3 + 1] += d[i + 1]; sum[k * 3 + 2] += d[i + 2]; n[k]++;
              }
              const out = new Uint8ClampedArray(bw * bh * 4);
              for (let k = 0; k < bw * bh; k++) { out[k * 4] = sum[k * 3] / n[k]; out[k * 4 + 1] = sum[k * 3 + 1] / n[k]; out[k * 4 + 2] = sum[k * 3 + 2] / n[k]; out[k * 4 + 3] = 255; }
              return out;
            };
            da = mean(da); db = mean(db); W = bw; H = bh; margin = 1;
            R = regions.map((r) => ({ x: r.x / block, y: r.y / block, w: r.w / block, h: r.h / block }));
          }
          let inside = 0, outside = 0, soft = 0;
          const first = [];
          for (let i = 0; i < da.length; i += 4) {
            const delta = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
            if (delta > tolerance) {
              const q = i / 4, x = q % W, y = (q / W) | 0;
              if (R.some((r) => x >= r.x - margin && x <= r.x + r.w + margin && y >= r.y - margin && y <= r.y + r.h + margin)) inside++;
              // The end of an underline or the edge of a letter, anti-aliased a little differently (only when some difference is allowed at all)
              else if (tolerance > 0 && block === 1 && delta <= 40) soft++;
              else { outside++; if (first.length < 5) first.push([x, y, delta]); }
            }
          }
          return { sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height], inside, outside, soft, first, block };
        }, [a, b, regions, tolerance, block]);

      // ---- The rich page, with the clipboard ---------------------------------------------------
      context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
      if (chromium) await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:6007' });
      await shim(context);
      const hits = [];
      await context.route('http://127.0.0.1:6099/**', (route) => {
        hits.push(route.request().url());
        return route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
      });
      const s = await start(context, 'screens-snaptemp--rich', '[data-testid="snap-root"]');
      const { p, frame, panel } = s;
      await p.evaluate(() => {
        window.__sent = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => { window.__sent.push(name); return send(name, ...args); };
      });
      const hitsBefore = hits.length;
      const requests = [];
      p.on('request', (r) => requests.push(r.url().slice(0, 80)));
      const started = Date.now();
      await panel.getByRole('button', { name: 'Copy as PNG' }).click();
      const img = panel.getByRole('img', { name: 'The PNG of the canvas' });
      await img.waitFor({ timeout: 30000 });
      out.data.pngMs = Date.now() - started;
      const status = await panel.getByText(/^(Copied the PNG|Copy the image below)/).first().textContent();
      const pageSize = await frame.locator('#storybook-root').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.ceil(r.width), Math.ceil(r.height)]; });
      out.data.pageSize = pageSize;
      expect('the status says it was copied, with the size of the page', status === `Copied the PNG (${pageSize[0]} x ${pageSize[1]} px)`, [status, pageSize]);
      const natural = await img.evaluate((el) => [el.naturalWidth, el.naturalHeight]);
      expect('the image has twice the pixels of the page', JSON.stringify(natural) === JSON.stringify([pageSize[0] * 2, pageSize[1] * 2]), [natural, pageSize]);
      const shown = await img.evaluate(async (el) => { const r = await fetch(el.src); const bytes = new Uint8Array(await r.arrayBuffer()); let t = ''; for (const b of bytes) t += String.fromCharCode(b); return btoa(t); });
      const clipboard = chromium
        ? await p.evaluate(async () => {
            const items = await navigator.clipboard.read();
            const types = items.map((i) => i.types);
            const blob = await items[0].getType('image/png');
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let t = '';
            for (const b of bytes) t += String.fromCharCode(b);
            return { types, b64: btoa(t) };
          })
        : await p.evaluate(() => {
            const writes = window.__clip.writes;
            const images = writes.filter((w) => w.types.includes('image/png') && w.b64);
            return { types: images.map((w) => w.types), b64: images[images.length - 1]?.b64 };
          });
      expect('the clipboard holds one item, an image/png', JSON.stringify(clipboard.types) === JSON.stringify([['image/png']]), clipboard.types);
      // The browser writes an image to the clipboard in its own encoding: it is the same picture, not the same bytes
      const same = await pixelDiff(p, clipboard.b64, shown, [], 0);
      expect('and it is the picture that is shown, pixel for pixel', same.outside === 0 && same.inside === 0 && same.soft === 0 && JSON.stringify(same.sizeA) === JSON.stringify([pageSize[0] * 2, pageSize[1] * 2]), same);
      expect('which are a PNG', Buffer.from(shown, 'base64').subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
      const notes = await panel.getByRole('list', { name: 'Not exported' }).locator('li').allTextContents();
      expect('the notes are those of the snapshot, then the line about what a PNG is', notes.length === 9 && notes[8] === 'A PNG leaves out images and web fonts that are not in the page itself, and draws form controls plainly' && notes[0].startsWith('Left as empty boxes'), [notes.length, notes.at(-1)]);
      const sent = await p.evaluate(() => window.__sent.filter((n) => /snapshot|export/.test(n)));
      expect('one request went to the preview, for a snapshot', JSON.stringify(sent) === JSON.stringify(['story-editor/snapshot']), sent);
      expect('nothing was fetched for it, and the other address was not asked again', requests.filter((u) => !u.startsWith('blob:') && (chromium || !own(u))).length === 0 && hits.length === hitsBefore, [requests, hits.length - hitsBefore]);
      expect('the plain text area is not shown (it is an image)', (await panel.getByLabel('Exported text').count()) === 0);

      // The pixels, against the screenshot of the canvas at the same scale
      await frame.locator('[data-testid="snap-portal"]').evaluate((e) => (e.style.visibility = 'hidden'));
      // A picture of the page's own, not an element's: Playwright's picture of an element changes the page's default fonts
      const rootClip = await frame.locator('#storybook-root').boundingBox();
      await p.setViewportSize({ width: 1440, height: 1500 });
      await p.waitForTimeout(600);
      const shot = await p.screenshot({ clip: { x: Math.floor(rootClip.x), y: Math.floor(rootClip.y), width: Math.ceil(rootClip.width), height: Math.ceil(rootClip.height) } });
      await frame.locator('[data-testid="snap-portal"]').evaluate((e) => (e.style.visibility = ''));
      const regions = await frame.locator('#storybook-root').evaluate((root, selectors) => {
        const rootRect = root.getBoundingClientRect();
        return selectors.flatMap((sel) => [...root.querySelectorAll(sel)].map((el) => { const r = el.getBoundingClientRect(); return { sel, x: (r.x - rootRect.x) * 2, y: (r.y - rootRect.y) * 2, w: r.width * 2, h: r.height * 2 }; }));
      }, ['.webfont', '.counter', 'input', 'select', 'textarea', '.scroller', 'iframe', 'video', 'svg use:nth-of-type(2)', 'svg image', '#snapnoise', 'p:has(img[alt=far])', '.bg-far']);
      expect('the places that may differ were found', regions.length === 15, regions.map((r) => r.sel));
      if (process.env.SNAP_DUMP) { const fs = process.mainModule.require('fs'); fs.writeFileSync(process.env.SNAP_DUMP + 'shot.png', shot); fs.writeFileSync(process.env.SNAP_DUMP + 'png.png', Buffer.from(shown, 'base64')); }
      const diff = await pixelDiff(p, shot.toString('base64'), shown, regions, chromium ? 8 : 64, chromium ? 1 : 32);
      out.data.pixels = diff;
      expect('the image is of the size of the screenshot', JSON.stringify(diff.sizeA) === JSON.stringify(diff.sizeB), diff);
      expect('no pixel differs outside the places a PNG cannot hold, but for a few on the edge of a letter or the end of an underline (at most 8, none more than 40 levels apart)', diff.outside === 0 && diff.soft <= 8, diff);
      expect('(and pixels do differ inside them, so the comparison can see a difference)', diff.inside > (chromium ? 1000 : 2), diff);
      expect('no console error', s.errors.length === 0, s.errors);

      // ---- A page that is too long for a PNG ---------------------------------------------------
      const big = await start(context, 'screens-snaptemp--big', '[data-testid="snap-big"]');
      await seed(big.p);
      const bigWrites = await writesOf(big.p);
      await big.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await big.panel.getByText('The page is too large for a PNG (over 8000 px on a side)').waitFor({ timeout: 30000 }).catch(() => {});
      expect('a page of 12,766 px says it is too long for a PNG', (await big.panel.getByText('The page is too large for a PNG (over 8000 px on a side)').count()) === 1);
      expect('and shows no image', (await big.panel.getByRole('img', { name: 'The PNG of the canvas' }).count()) === 0);
      const bigAfter = [await readText(big.p), await writesOf(big.p)];
      expect('and the clipboard is left as it was', bigAfter[0] === 'left as it was' && bigAfter[1] === bigWrites, [bigAfter, bigWrites]);
      expect('the buttons work again', await big.panel.getByRole('button', { name: 'Copy as PNG' }).isEnabled());
      expect('no console error', big.errors.length === 0, big.errors);

      // ---- A story change while the image is made, and the address that the image had -----------------
      const sw = await start(context, 'screens-snaptemp--rich', '[data-testid="snap-root"]');
      await seed(sw.p);
      const swWrites = await writesOf(sw.p);
      // The picture is made when the story has been changed, however fast the page is: the image
      // is given its source four seconds late
      await sw.p.evaluate(() => {
        const Real = window.Image;
        const setSource = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src').set;
        window.Image = function () {
          const image = new Real();
          Object.defineProperty(image, 'src', { set: (value) => void setTimeout(() => setSource.call(image, value), 4000) });
          return image;
        };
      });
      // The addresses of the pictures that are made, and the ones that are given back
      await sw.p.evaluate(() => {
        window.__urls = { made: [], given: [] };
        const make = URL.createObjectURL.bind(URL);
        const give = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (blob) => { const url = make(blob); window.__urls.made.push(url); return url; };
        URL.revokeObjectURL = (url) => { window.__urls.given.push(url); return give(url); };
      });
      await sw.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await sw.p.waitForTimeout(800);
      await sw.p.locator('[id$="-screens-snaptemp--plain"]').click();
      await sw.p.waitForTimeout(7000);
      const swAfter = [await readText(sw.p), await writesOf(sw.p)];
      expect('a story that was changed for another while the image was made leaves the clipboard as it was', swAfter[0] === 'left as it was' && swAfter[1] === swWrites, [swAfter, swWrites]);
      const urls = await sw.p.evaluate(() => window.__urls);
      expect('and keeps no address of a picture of the story that is gone (the ones that were made were given back)', urls.made.every((url) => urls.given.includes(url)), urls);
      expect('and shows no image of the story that is gone', (await sw.panel.getByRole('img', { name: 'The PNG of the canvas' }).count()) === 0);
      const kept = await start(context, 'screens-snaptemp--rich', '[data-testid="snap-root"]');
      await kept.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      const keptImg = kept.panel.getByRole('img', { name: 'The PNG of the canvas' });
      await keptImg.waitFor({ timeout: 30000 });
      const address = await keptImg.evaluate((el) => el.src);
      await kept.p.locator('[id$="-screens-snaptemp--plain"]').click();
      await kept.p.waitForTimeout(1500);
      const given = await kept.p.evaluate(async (old) => { try { await fetch(old); return 'still there'; } catch { return 'gone'; } }, address);
      expect('the address of the image is given back when the story changes (it cannot be fetched any more)', given === 'gone', given);
      expect('no console error (a story change), but the one that fetching the address that was given back makes', sw.errors.length === 0 && kept.errors.every((e) => /ERR_FILE_NOT_FOUND|WebKitBlobResource error 1/.test(e)), [sw.errors, kept.errors]);

      // ---- A page that is not a whole number of px -------------------------------------------------
      const tiny = await start(context, 'screens-snaptemp--tiny', '[data-testid="snap-tiny"]');
      await tiny.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      const tinyImg = tiny.panel.getByRole('img', { name: 'The PNG of the canvas' });
      await tinyImg.waitFor({ timeout: 30000 });
      const tinyStatus = await tiny.panel.getByText(/^(Copied the PNG|Copy the image below)/).first().textContent();
      expect('a page of 100.5 by 1200.25 px is drawn on 101 by 1201 px (the px that hold it), at twice that', tinyStatus === 'Copied the PNG (101 x 1201 px)' && JSON.stringify(await tinyImg.evaluate((el) => [el.naturalWidth, el.naturalHeight])) === JSON.stringify([202, 2402]), tinyStatus);
      expect('no console error (tiny)', tiny.errors.length === 0, tiny.errors);
      await context.close();

      // ---- A clipboard that refuses -----------------------------------------------------------
      denied = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
      await denied.route('http://127.0.0.1:6099/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }));
      const d = await start(denied, 'screens-snaptemp--rich', '[data-testid="snap-root"]');
      // No permission was given, and the page is told the write fails, as it does when the page is not
      // a secure context, whatever the browser would have done
      await d.p.evaluate(() => { navigator.clipboard.write = () => Promise.reject(new DOMException('refused', 'NotAllowedError')); });
      await d.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await d.panel.getByRole('img', { name: 'The PNG of the canvas' }).waitFor({ timeout: 30000 });
      const refused = await d.panel.getByText(/^(Copied the PNG|Copy the image below)/).first().textContent();
      expect('when the clipboard refuses the image is shown, with a line that says to copy it', refused === 'Copy the image below (the browser did not allow copying it)', refused);
      expect('no console error (a refusal is not an error of the page)', d.errors.length === 0, d.errors);
      // And a click on the button again makes another image, and the old address is not left
      const first = await d.panel.getByRole('img', { name: 'The PNG of the canvas' }).evaluate((el) => el.src);
      await d.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await d.p.waitForFunction((old) => { const el = document.querySelector('img[alt="The PNG of the canvas"]'); return el && el.src !== old; }, first, { timeout: 30000 });
      const stale = await d.p.evaluate(async (old) => { try { await fetch(old); return 'still there'; } catch { return 'gone'; } }, first);
      expect('the address of the first image was given back (it cannot be fetched any more)', stale === 'gone', stale);
      // ---- A clipboard that never answers ----------------------------------------------------------
      const w = await start(denied, 'screens-snaptemp--rich', '[data-testid="snap-root"]');
      await w.p.evaluate(() => { navigator.clipboard.write = () => new Promise(() => {}); });
      const waitStart = Date.now();
      await w.panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await w.panel.getByRole('img', { name: 'The PNG of the canvas' }).waitFor({ timeout: 20000 });
      const waited = Date.now() - waitStart;
      const unanswered = await w.panel.getByText(/^(Copied the PNG|Copy the image below)/).first().textContent();
      expect('a clipboard that never answers does not keep the image back: it is shown after a wait of about three seconds, with the line that says to copy it', unanswered === 'Copy the image below (the browser did not allow copying it)' && waited >= 2500 && waited < 12000, [unanswered, waited]);
      await denied.close();
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 600)}`);
  } finally {
    await context?.close().catch(() => {});
    await denied?.close().catch(() => {});
  }
  return out;
}
