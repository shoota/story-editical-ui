// Copying the canvas as styled HTML (M8, `htmlSnapshot`), part 1: the copy is the page.
// Radix Themes example (port 6007, the feature is on there). Needs the fixture
// e2e/fixtures/SnapTemp.stories.tsx copied into examples/radix-themes/src/screens/ (and deleted
// after). Writes nothing: the copy goes to the clipboard and is shown, and no file or draft changes.
//
// The oracle shares no code with the feature: the copy is put in a blank page at the width of the
// canvas and compared with the canvas (1) box by box, every element that has a box, by position and
// size, and (2) by pixels, against Playwright's own screenshot of the element. The pixels may differ
// only where the notes say the copy cannot hold something (a web font, a counter, a password, a
// scrolled container, a reference outside the copy, an iframe, a video); a check that the
// differences exist inside those boxes says that the comparison can see a difference at all.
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
        viewport: { width: 1440, height: 1000 },
        deviceScaleFactor: 1,
      });
      // WebKit has no such permission names (Playwright refuses them there): the text the page hands to the clipboard is
      // caught on its way, and the browser's own write is still made
      if (page.context().browser().browserType().name() === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: 'http://127.0.0.1:6007',
        });
      }
      await context.addInitScript(() => {
        window.__clip = { text: null };
        const c = navigator.clipboard;
        if (!c) return;
        const writeText = c.writeText.bind(c);
        c.writeText = (t) => { window.__clip.text = t; return writeText(t); };
      });
      // The other address of the fixture answers with a picture, and is counted
      const PIXEL = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
        'base64',
      );
      await context.route('http://127.0.0.1:6099/**', (route) =>
        route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }),
      );
      const p = await context.newPage();
      const errors = [];
      p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      p.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = p.frameLocator('#storybook-preview-iframe');
      const panel = p.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = p.getByRole('button', { name: 'Edit mode (toolbar)' });
      const base = 'http://127.0.0.1:6007/?path=/story/';

      const open = async (id, waitFor = '#storybook-root > *') => {
        await p.goto(`${base}${id}`, { timeout: 60000 });
        await p.evaluate(() => sessionStorage.clear());
        await p.reload();
        await frame.locator(waitFor).first().waitFor({ state: 'attached', timeout: 60000 });
        await p.waitForTimeout(2500);
        const tab = p.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await p.waitForTimeout(500);
      };
      // The markup of the preview as it is, without the editor's own elements
      const html = () =>
        frame.locator('html').evaluate((el) => {
          const clone = el.cloneNode(true);
          clone.querySelectorAll('[data-se-ui]').forEach((e) => e.remove());
          const body = clone.querySelector('body');
          if (body) body.className = [...body.classList].sort().join(' ');
          return clone.outerHTML;
        });
      const takeStyled = async () => {
        await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
        const area = panel.getByLabel('Exported text');
        await area.waitFor({ timeout: 30000 });
        await p.waitForTimeout(300);
        return area.inputValue();
      };
      const notesOf = () => panel.getByRole('list', { name: 'Not exported' }).locator('li').allTextContents();
      const rectsOriginal = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const DROP = new Set(['script', 'style', 'link', 'meta', 'base', 'noscript', 'template', 'head', 'title', 'source', 'track', 'param']);
          const kids = (el) => {
            let nodes;
            if (el.shadowRoot) nodes = [...el.shadowRoot.childNodes];
            else if (el.localName === 'slot') nodes = el.assignedNodes({ flatten: true });
            else nodes = [...el.childNodes];
            return nodes.filter((n) => n.nodeType === 1 && !DROP.has(n.localName) && !n.hasAttribute('data-se-ui') && getComputedStyle(n).display !== 'none');
          };
          const rootRect = root.getBoundingClientRect();
          const list = [];
          const walk = (el, inScroller) => {
            const r = el.getBoundingClientRect();
            list.push({ tag: el.localName, x: r.x - rootRect.x, y: r.y - rootRect.y, w: r.width, h: r.height, scrolled: inScroller, text: (el.textContent || '').trim().slice(0, 24) });
            if (['iframe', 'video', 'object', 'embed', 'canvas', 'img', 'input'].includes(el.localName)) return;
            const scrolls = inScroller || el.scrollTop > 0;
            for (const k of kids(el)) walk(k, scrolls);
          };
          walk(root, false);
          return list;
        });
      const rectsOfCopy = (pg) =>
        pg.evaluate(() => {
          const top = document.body.firstElementChild;
          const rootRect = top.getBoundingClientRect();
          const list = [];
          const walk = (el) => {
            const r = el.getBoundingClientRect();
            list.push({ tag: el.localName, x: r.x - rootRect.x, y: r.y - rootRect.y, w: r.width, h: r.height, omitted: el.getAttribute('data-snapshot-omitted'), host: el.getAttribute('data-snapshot-host') });
            if (['img', 'input'].includes(el.localName)) return;
            for (const k of el.children) if (!k.hasAttribute('data-snapshot-pseudo')) walk(k);
          };
          walk(top);
          return list;
        });
      const mismatches = (orig, copy) => {
        const bad = [];
        const n = Math.max(orig.length, copy.length);
        for (let i = 0; i < n; i++) {
          const a = orig[i];
          const b = copy[i];
          if (!a || !b) {
            bad.push({ i, a, b });
            continue;
          }
          const tagOk = a.tag === b.tag || b.omitted === a.tag || b.host === a.tag || (a.tag === 'canvas' && b.tag === 'img') || (a.tag === 'slot' && b.tag === 'span');
          // An element with no box (a symbol, an option, a slot) has none in the copy either; where it is says nothing
          const none = a.w === 0 && a.h === 0 && b.w === 0 && b.h === 0;
          const close = Math.abs(a.x - b.x) <= 0.6 && Math.abs(a.y - b.y) <= 0.6 && Math.abs(a.w - b.w) <= 0.6 && Math.abs(a.h - b.h) <= 0.6;
          if (!tagOk || !(none || close)) bad.push({ i, a, b });
        }
        return bad;
      };
      const blankOf = async (markup, width, height, extraCss = '') => {
        const b = await context.newPage();
        await b.setViewportSize({ width, height });
        await b.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${extraCss}</style></head><body style="margin:0">${markup}</body></html>`);
        await b.waitForTimeout(400);
        return b;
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
          let W = w, H = h, R = regions, margin = 3;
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
      const regionsOf = (selectors) =>
        frame.locator('#storybook-root').evaluate((root, selectors) => {
          const rootRect = root.getBoundingClientRect();
          return selectors.flatMap((s) => [...root.querySelectorAll(s)].map((el) => { const r = el.getBoundingClientRect(); return { sel: s, x: r.x - rootRect.x, y: r.y - rootRect.y, w: r.width, h: r.height }; }));
        }, selectors);

      // ---- The rich page ----------------------------------------------------------------------
      await open('screens-snaptemp--rich', '[data-testid="snap-root"]');
      expect('the Story Editor panel has the two buttons of the feature (it is on)', (await panel.getByRole('button', { name: 'Copy as styled HTML' }).count()) === 1 && (await panel.getByRole('button', { name: 'Copy as PNG' }).count()) === 1);
      expect('and the plain "Copy as HTML" is still there', (await panel.getByRole('button', { name: 'Copy as HTML', exact: true }).count()) === 1);

      // A person picks the other option: the markup still says the one it was written with
      await frame.locator('select[aria-label=pick]').selectOption('a');
      // What the page does while it is copied: every change of its markup, and what the preview tells the manager
      await frame.locator('body').evaluate(() => {
        window.__mutations = [];
        new MutationObserver((records) => {
          for (const r of records) window.__mutations.push({ type: r.type, target: r.target.nodeName, added: [...r.addedNodes].map((n) => n.nodeName + (n.hasAttribute?.('data-se-ui') ? '[ui]' : '')), sandboxes: [...r.addedNodes].filter((n) => n.hasAttribute?.('data-se-ui')).map((n) => n.getAttribute('sandbox')), removed: [...r.removedNodes].map((n) => n.nodeName + (n.hasAttribute?.('data-se-ui') ? '[ui]' : '')), attr: r.attributeName });
        }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      });
      await p.evaluate(() => {
        window.__heard = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        for (const name of ['story-editor/tree', 'story-editor/tokens', 'story-editor/classes', 'story-editor/commit-edit', 'story-editor/overrides-status'])
          channel.on(name, () => window.__heard.push(name));
      });
      const draftsBefore = await p.evaluate(() => sessionStorage.getItem('story-editor:drafts'));
      const pageBefore = await html();
      const started = Date.now();
      const rich = await takeStyled();
      out.data.richMs = Date.now() - started;
      out.data.richChars = rich.length;
      const status = await panel.getByText(/^(Copied the styled HTML|Select the text below)/).first().textContent();
      expect('the status says it was copied', status === 'Copied the styled HTML', status);
      const clip = await p.evaluate(() => window.__clip.text);
      expect('and the clipboard has the text that is shown', clip === rich && rich.length > 1000, [clip.length, rich.length]);
      const notes = await notesOf();
      out.data.notes = notes;
      expect('the notes say what the copy cannot hold, and nothing else', JSON.stringify(notes) === JSON.stringify([
        'Left as empty boxes of their size: 2 <canvas>, 1 <iframe>, 1 <video>',
        'Canvases not copied (too large, or the browser would not give the pixels): 2',
        // The fixture has a portal in the body beside the story
        'Drawn in the body beside the story, not copied (a dialog, a menu or a tooltip is drawn there): 1',
        'Scrolled containers are copied from the top: 1',
        'Web fonts are used by name, not included: SnapWebFont',
        'Images and backgrounds kept as an address, not included (a PNG leaves them out): 4',
        'Generated content that is not a string (a counter, a quote, an image) is not copied: 1',
        'SVG references that point outside the copy: 1',
      ]), notes);

      // The page after: the same markup, no element left behind, only the helper page came and went
      const pageAfter = await html();
      expect('the preview is the markup it was before the copy', pageAfter === pageBefore);
      const mutations = await frame.locator('body').evaluate(() => window.__mutations);
      const other = mutations.filter((m) => !(m.type === 'childList' && m.target === 'HTML' && [...m.added, ...m.removed].every((n) => n === 'IFRAME[ui]')));
      expect('the only changes while it was copied are the helper page coming and going', other.length === 0, other.slice(0, 4));
      expect('(it did come and go, so the observer sees the page)', mutations.some((m) => m.added.includes('IFRAME[ui]')) && mutations.some((m) => m.removed.includes('IFRAME[ui]')), mutations.slice(0, 3));
      expect('no helper page is left', (await frame.locator('iframe[data-se-ui]').count()) === 0);
      const sandboxes = mutations.flatMap((m) => m.sandboxes ?? []);
      expect('the helper page had no script when it was put in: it was sandboxed with only the same origin', sandboxes.length >= 1 && sandboxes.every((v) => v === 'allow-same-origin'), sandboxes);
      const heard = await p.evaluate(() => window.__heard);
      expect('the preview did not send the manager the tree, the catalogs or an edit', heard.length === 0, heard);
      expect('no draft was written', (await p.evaluate(() => sessionStorage.getItem('story-editor:drafts'))) === draftsBefore);

      // What is not in the text
      for (const [what, pattern] of [
        ['a class', /\sclass=/],
        ['an editor mark', /data-se-/],
        ['a style element', /<style/i],
        ['a script', /<script/i],
        ['an event handler', /\son[a-z]+=/i],
        ['the password', /secret-value/],
        ['the portal', /Portal \(in the body/],
        ['a link element', /<link/i],
        ['the helper page', /<iframe/i],
        ['a text that is not drawn (display: none, hidden, a pseudo-element that is not drawn)', /HIDDEN-TEXT-THAT-IS-NOT-DRAWN|HIDDEN-BY-ATTRIBUTE|PSEUDO-HIDDEN/],
        ['a text fill color that is the color', /-webkit-text-fill-color/],
        ['a font that nothing uses', /SnapUnusedFont/],
      ]) {
        expect(`the copy has no ${what}`, !pattern.test(rich), rich.match(pattern)?.[0]);
      }
      // Box by box, in a blank page of the canvas's width
      const rootBox = await frame.locator('#storybook-root').evaluate((e) => { const r = e.getBoundingClientRect(); return { w: Math.ceil(r.width), h: Math.ceil(r.height) }; });
      const blank = await blankOf(rich, rootBox.w, rootBox.h);
      // What the copy holds, read from the markup as a page reads it
      const facts = await blank.evaluate(() => ({
        typed: document.querySelector('input[type=text]')?.getAttribute('value'),
        checked: document.querySelector('input[type=checkbox]')?.hasAttribute('checked'),
        option: document.querySelector('option[selected]')?.getAttribute('value'),
        selectedCount: document.querySelectorAll('option[selected]').length,
        afterHasWidth: [...document.querySelectorAll('[data-snapshot-pseudo=after]')].map((e) => /(?:^|;)width:/.test(e.getAttribute('style') ?? '')),
        links: [...document.querySelectorAll('a[href="#here"]')].map((a) => ({ deco: getComputedStyle(a).textDecorationLine, color: getComputedStyle(a).color, parent: getComputedStyle(a.parentElement).color })),
        heading: getComputedStyle(document.querySelector('h2')).fontSize,
        cells: [...document.querySelectorAll('tbody td')].map((td) => getComputedStyle(td).verticalAlign),
        checkboxMargin: getComputedStyle(document.querySelector('input[type=checkbox]')).margin,
        iframeBox: (() => { const b = document.querySelector('[data-snapshot-omitted=iframe]'); const c = getComputedStyle(b); return [c.marginLeft, c.verticalAlign, c.position]; })(),
        videoBox: (() => { const b = document.querySelector('[data-snapshot-omitted=video]'); const c = getComputedStyle(b); return [c.marginLeft, c.borderTopLeftRadius]; })(),
        textarea: document.querySelector('textarea')?.textContent,
        pre: document.querySelector('pre')?.textContent,
        hrefs: [...document.querySelectorAll('a')].filter((a) => a.namespaceURI === 'http://www.w3.org/1999/xhtml').map((a) => a.getAttribute('href')),
        svgLinks: [...document.querySelectorAll('svg a')].map((a) => a.getAttribute('href') + '|' + (a.getAttribute('style') ?? '')),
        slotSpans: document.querySelectorAll('span[data-snapshot-slot]').length,
        svgImage: document.querySelector('svg image')?.getAttribute('href'),
        pseudoStyles: [...document.querySelectorAll('[data-snapshot-pseudo]')].map((e) => (e.getAttribute('style') ?? '').split(';').filter(Boolean).map((d) => d.split(':')[0])),
        boxStyles: [...document.querySelectorAll('[data-snapshot-omitted]')].map((e) => e.getAttribute('style') ?? ''),
        canvasImage: document.querySelector('img[id=snapcanvas]') !== null,
        rootStyle: document.body.firstElementChild.getAttribute('style') ?? '',
        host: document.querySelector('[data-snapshot-host]')?.getAttribute('data-snapshot-host'),
        hostIsDiv: document.querySelector('[data-snapshot-host]')?.localName,
        snapCard: document.querySelectorAll('snap-card').length,
        shadowText: document.querySelector('[data-snapshot-host]')?.textContent,
        before: [...document.querySelectorAll('[data-snapshot-pseudo=before]')].map((e) => e.textContent),
        after: [...document.querySelectorAll('[data-snapshot-pseudo=after]')].length,
        images: [...document.querySelectorAll('img')].map((i) => (i.getAttribute('src') ?? '').slice(0, 30) + '|' + i.getAttribute('width')),
        password: document.querySelector('input[type=password]')?.getAttribute('value') ?? null,
        passwordType: document.querySelector('input[type=password]')?.getAttribute('type'),
        rectStyle: document.querySelector('rect')?.getAttribute('style') ?? '',
        useHrefs: [...document.querySelectorAll('use')].map((u) => u.getAttribute('href')),
        omitted: [...document.querySelectorAll('[data-snapshot-omitted]')].map((e) => e.getAttribute('data-snapshot-omitted')),
        ids: [...document.querySelectorAll('[id]')].map((e) => e.id).sort(),
      }));
      out.data.facts = facts;
      expect('what a person typed is the value of the input', facts.typed === 'typed by a person', facts.typed);
      expect('the checked box is checked, and the option that was chosen is the one that is selected, and only it (the markup says another)', facts.checked === true && facts.option === 'a' && facts.selectedCount === 1, [facts.checked, facts.option, facts.selectedCount]);
      expect('a link that the page makes look like text has no underline and its text\'s color; a link that it does not is underlined and has its own', facts.links.length === 2 && facts.links[0].deco === 'none' && facts.links[0].color === facts.links[0].parent && facts.links[1].deco === 'underline' && facts.links[1].color !== facts.links[1].parent, facts.links);
      expect('a heading that is 24px in text of 14px is 24px', facts.heading === '24px', facts.heading);
      expect('a cell that the page aligns to the baseline is, and the one that it does not is aligned as a cell is', JSON.stringify(facts.cells) === JSON.stringify(['baseline', 'middle', 'middle']), facts.cells);
      expect('a checkbox that the page has no margin on has none', facts.checkboxMargin === '0px', facts.checkboxMargin);
      expect('the box of the iframe keeps its margin and its alignment, and the box of the video its margin and its corners', JSON.stringify(facts.iframeBox) === JSON.stringify(['30px', 'top', 'static']) && JSON.stringify(facts.videoBox) === JSON.stringify(['12px', '8px']), [facts.iframeBox, facts.videoBox]);
      expect('a bar that was as wide as its text has no width written, and the box that was given one has', JSON.stringify(facts.afterHasWidth) === JSON.stringify([true, false]), facts.afterHasWidth);
      expect('the text of the textarea is its value, and a line break that its value starts with is kept (a parser drops the first one)', facts.textarea === '\nline one\nline two', facts.textarea);
      expect('the text of a pre that starts with a line break keeps it', facts.pre === '\nfirst line after a break\nsecond line', facts.pre);
      expect('the links: a hash, a mail address, a phone number, and an address with no host written is the page\'s (a link with no address is dropped)', JSON.stringify(facts.hrefs) === JSON.stringify(['#here', '#here', 'mailto:snap@example.com', 'tel:+15550100', 'http://127.0.0.1:6007/snap-relative/page', '#black']), facts.hrefs);
      expect('the link of an SVG is a link of the SVG, with no style of the browser\'s links written on it', facts.svgLinks.length === 1 && facts.svgLinks[0].startsWith('#svglink|'), facts.svgLinks);
      expect('a slot is a span that says so, one for each of the two', facts.slotSpans === 2, facts.slotSpans);
      expect('an SVG image keeps its address', facts.svgImage === 'http://127.0.0.1:6099/svgimg.png', facts.svgImage);
      expect('the id of the canvas that was copied as an image is kept', facts.canvasImage);
      expect('a generated text has only the declarations that it needs: nothing that its element has, no origin of a transform that is not, no minimum', facts.pseudoStyles.every((names) => !names.some((n) => /^(?:transform-origin|perspective-origin|min-width|min-height|font-family|font-size|line-height|font-weight)$/.test(n))), facts.pseudoStyles);
      expect('the box of an element that is not copied has no text style, and says its width once', facts.boxStyles.every((v) => !/(?:^|;)(?:font-family|color|line-height|letter-spacing):/.test(v) && (v.match(/(?:^|;)width:/g) ?? []).length === 1), facts.boxStyles);
      expect('the root has no margin of its own: where the copy is put decides it', /(?:^|;)margin:0;/.test(facts.rootStyle) && !/margin-(?:top|right|bottom|left):/.test(facts.rootStyle), facts.rootStyle);
      expect('the password is an input with no value', facts.passwordType === 'password' && facts.password === null, [facts.passwordType, facts.password]);
      expect('the element with a shadow root is a div that says what it was, and holds what the shadow and the slots drew', facts.host === 'snap-card' && facts.hostIsDiv === 'div' && facts.snapCard === 0 && /Card/.test(facts.shadowText) && /Light text in the default slot/.test(facts.shadowText), facts);
      expect('the generated text is in spans: the string, and the one that came from an attribute', JSON.stringify(facts.before) === JSON.stringify(['\u2192', '[from an attribute] ']) && facts.after === 2, [facts.before, facts.after]);
      expect('the pictures: the canvas as an image, the data image, the address, and the one that the page chose of a set', JSON.stringify(facts.images) === JSON.stringify(['data:image/png;base64,iVBORw0K|40', 'data:image/png;base64,iVBORw0K|16', 'http://127.0.0.1:6099/pic.png|16', 'http://127.0.0.1:6099/high.png|16']), facts.images);
      expect('the gradient is a place in the copy', /fill:url\("#snapg"\)/.test(facts.rectStyle), facts.rectStyle);
      expect('the references are places in the copy', JSON.stringify(facts.useHrefs) === JSON.stringify(['#snapsym', '#snapoutside']), facts.useHrefs);
      expect('the canvas that is too large, the one whose picture is too long, the iframe and the video are boxes', JSON.stringify(facts.omitted) === JSON.stringify(['canvas', 'canvas', 'iframe', 'video']), facts.omitted);
      expect('the id of the canvas root is not in the copy, the ids inside are', !facts.ids.includes('storybook-root') && facts.ids.includes('snapg') && facts.ids.includes('snapsym') && facts.ids.includes('snapcanvas'), facts.ids);
      const orig = await rectsOriginal();
      const copy = await rectsOfCopy(blank);
      out.data.elements = [orig.length, copy.length];
      expect('the same number of elements are in the page and in the copy', orig.length === copy.length, [orig.length, copy.length]);
      out.data.drift = orig.map((a, i) => ({ i, tag: a.tag, text: a.text.slice(0, 12), dx: +(copy[i].x - a.x).toFixed(3), dy: +(copy[i].y - a.y).toFixed(3), dw: +(copy[i].w - a.w).toFixed(3), dh: +(copy[i].h - a.h).toFixed(3) })).filter((d) => Math.abs(d.dx) > 0.01 || Math.abs(d.dy) > 0.01 || Math.abs(d.dw) > 0.01 || Math.abs(d.dh) > 0.01).slice(0, 12);
      const bad = mismatches(orig, copy);
      const expected = bad.filter((m) => m.a && (m.a.scrolled || m.a.tag === 'use'));
      const unexpected = bad.filter((m) => !(m.a && (m.a.scrolled || m.a.tag === 'use')));
      expect('every element has the place and the size it has in the page', unexpected.length === 0, unexpected.slice(0, 4));
      expect('(the elements the copy cannot hold are the scrolled one and the reference outside, so the comparison can see a difference)', expected.length === 2, expected.map((m) => m.a.tag + ' ' + m.a.text));

      // Pixel by pixel, against the screenshot of the element
      await frame.locator('[data-testid="snap-portal"]').evaluate((e) => (e.style.visibility = 'hidden'));
      // A picture of the page's own, not an element's: Playwright's picture of an element changes the page's
      // default fonts (the page's body goes from Times to the system's, a textarea from 182 px wide to 162)
      const rootClip = await frame.locator('#storybook-root').boundingBox();
      await p.setViewportSize({ width: 1440, height: 1500 });
      await p.waitForTimeout(600);
      const shotClip = { x: Math.floor(rootClip.x), y: Math.floor(rootClip.y), width: Math.ceil(rootClip.width), height: Math.ceil(rootClip.height) };
      const shotA = await p.screenshot({ clip: shotClip });
      await p.setViewportSize({ width: 1440, height: 1000 });
      await frame.locator('[data-testid="snap-portal"]').evaluate((e) => (e.style.visibility = ''));
      const shotB = await blank.locator('body > *').first().screenshot();
      if (process.env.SNAP_DUMP) { const fs = process.mainModule.require('fs'); fs.writeFileSync(process.env.SNAP_DUMP + 'A.png', shotA); fs.writeFileSync(process.env.SNAP_DUMP + 'B.png', shotB); }
      const regions = await regionsOf(['.webfont', '.counter', 'input[type=password]', '.scroller', 'iframe', 'video', 'svg use:nth-of-type(2)', '#snapnoise']);
      expect('the places that may differ were found (one of each)', regions.length === 8, regions.map((r) => r.sel));
      const diff = await pixelDiff(blank, shotA.toString('base64'), shotB.toString('base64'), regions, page.context().browser().browserType().name() === 'chromium' ? 8 : 40, page.context().browser().browserType().name() === 'chromium' ? 1 : 8);
      out.data.pixels = diff;
      // What is at the places that differ outside the named ones, in the page (to read a failure)
      out.data.pixelsAt = await frame.locator('#storybook-root').evaluate((root, points) => {
        const r = root.getBoundingClientRect();
        return points.map(([x, y]) => {
          let best = null;
          let area = Infinity;
          for (const e of root.querySelectorAll('*')) {
            const b = e.getBoundingClientRect();
            if (r.x + x >= b.x - 1 && r.x + x <= b.right + 1 && r.y + y >= b.y - 1 && r.y + y <= b.bottom + 1 && b.width * b.height < area) { best = e; area = b.width * b.height; }
          }
          return best ? `${best.localName}${best.id ? '#' + best.id : ''} ${(best.textContent || '').slice(0, 30)} ${Math.round(area)}` : null;
        });
      }, diff.first);
      expect('the images are of the same size', JSON.stringify(diff.sizeA) === JSON.stringify(diff.sizeB), diff);
      expect('no pixel differs outside the places the notes name, but for a few on the edge of a curve or a letter (at most 8, none more than 40 levels apart)', diff.outside === 0 && diff.soft <= 8, diff);
      expect('(and pixels do differ inside them, so the comparison can see a difference)', diff.inside > (page.context().browser().browserType().name() === 'chromium' ? 200 : 20), diff);
      await blank.close();

      // Put in another page: the inherited style is in the copy, the sizes follow the page it is put in
      const hostile = 'body { color: red; font: 31px/3 serif; text-align: center; letter-spacing: 4px; visibility: visible; white-space: pre; direction: rtl }';
      const wrapped = await blankOf(rich, rootBox.w, rootBox.h, hostile);
      const copyHostile = await rectsOfCopy(wrapped);
      const bad2 = mismatches(orig, copyHostile).filter((m) => !(m.a && (m.a.scrolled || m.a.tag === 'use')));
      expect('a page that sets the color, font, alignment, spacing, white space and direction of its body changes nothing', bad2.length === 0, bad2.slice(0, 3));
      await wrapped.close();
      const narrow = await blankOf(rich, 400, 900);
      const widths = (pg) => pg.evaluate(() => { const top = document.body.firstElementChild; const snap = top.firstElementChild.firstElementChild; return { root: top.getBoundingClientRect().width, snap: snap.getBoundingClientRect().width }; });
      const wide = await widths(await blankOf(rich, 1000, 900));
      const tight = await widths(narrow);
      expect('in a wider page the copy is as wide as the page, and its box that has a most width stops there; in a narrower one it is as wide as the page (it is laid out again)', wide.root === 1000 && wide.snap === 640 && tight.root === 400 && tight.snap === 400, [wide, tight]);
      await narrow.close();

      // Edit mode with an element selected: the same text
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await p.waitForTimeout(600);
      await frame.locator('[data-testid="snap-root"] .row > div').first().click({ force: true });
      await p.waitForTimeout(500);
      expect('an element is selected (the panel shows its own controls)', (await panel.getByText('Text content', { exact: true }).count()) > 0);
      const inEdit = await takeStyled();
      const firstDiff = [...inEdit].findIndex((c, i) => c !== rich[i]);
      expect('with edit mode on and an element selected the copy is the same text', inEdit === rich, [inEdit.length, rich.length, firstDiff, inEdit.slice(Math.max(0, firstDiff - 60), firstDiff + 80), rich.slice(Math.max(0, firstDiff - 60), firstDiff + 80)]);
      if ((await tool.getAttribute('aria-pressed')) === 'true') await tool.click();
      await p.waitForTimeout(500);

      // ---- A big page ------------------------------------------------------------------------
      await open('screens-snaptemp--big', '[data-testid="snap-big"]');
      const t1 = Date.now();
      const big = await takeStyled();
      out.data.bigMs = Date.now() - t1;
      out.data.bigChars = big.length;
      expect('a page of 1,500 elements is copied (under a tenth of the limit of characters)', big.length > 50_000 && big.length < 400_000, big.length);
      expect('in well under the time it may take', out.data.bigMs < 4000, out.data.bigMs);
      const bigBox = await frame.locator('#storybook-root').evaluate((e) => { const r = e.getBoundingClientRect(); return { w: Math.ceil(r.width), h: Math.ceil(r.height) }; });
      const bigBlank = await blankOf(big, bigBox.w, Math.min(bigBox.h, 2000));
      const bigBad = mismatches(await rectsOriginal(), await rectsOfCopy(bigBlank));
      expect('every one of them has its place and its size', bigBad.length === 0, bigBad.slice(0, 3));
      await bigBlank.close();

      // ---- A page that is too big ---------------------------------------------------------------
      await open('screens-snaptemp--too-big', '[data-testid="snap-toobig"]');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('The page is too large to copy (over 4000 elements)').waitFor({ timeout: 20000 }).catch(() => {});
      expect('a page of more elements than are read says so, and shows no text', (await panel.getByText('The page is too large to copy (over 4000 elements)').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
      expect('and no helper page is left', (await frame.locator('iframe[data-se-ui]').count()) === 0);
      expect('the buttons work again', (await panel.getByRole('button', { name: 'Copy as styled HTML' }).isEnabled()));

      // ---- A page that is nested too deep, and one that has too much text -------------------------
      await open('screens-snaptemp--deep', '[data-testid="snap-deep"]');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('The page is nested too deep to copy (over 200)').waitFor({ timeout: 20000 }).catch(() => {});
      expect('a page nested deeper than is read says so, and shows no text', (await panel.getByText('The page is nested too deep to copy (over 200)').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
      expect('and no helper page is left (deep)', (await frame.locator('iframe[data-se-ui]').count()) === 0);
      await open('screens-snaptemp--huge', '[data-testid="snap-huge"]');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('The page is too large to copy (over 1000000 characters)').waitFor({ timeout: 30000 }).catch(() => {});
      expect('a page whose markup is longer than may be copied says so, and shows no text', (await panel.getByText('The page is too large to copy (over 1000000 characters)').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
      expect('and no helper page is left (huge)', (await frame.locator('iframe[data-se-ui]').count()) === 0);

      // ---- Pseudo-elements count as elements, a component that has not loaded ---------------------
      await open('screens-snaptemp--pseudos', '[data-testid="snap-pseudos"]');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('The page is too large to copy (over 4000 elements)').waitFor({ timeout: 30000 }).catch(() => {});
      expect('2,500 elements with 5,000 generated texts are more than are read, though the elements alone are not', (await panel.getByText('The page is too large to copy (over 4000 elements)').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
      await open('screens-snaptemp--placeholder', '[data-testid="snap-placeholder"]');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('A component on the page has not loaded or has failed: copy again when it shows').waitFor({ timeout: 20000 }).catch(() => {});
      expect('a page with a placeholder for a component that has not loaded says so, and shows no text', (await panel.getByText('A component on the page has not loaded or has failed: copy again when it shows').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);

      // ---- What the root is drawn on ------------------------------------------------------------
      const backdrop = async (id, waitFor) => {
        await open(id, waitFor);
        const behind = await frame.locator('#storybook-root').evaluate((root) => {
          for (let n = root.parentElement; n; n = n.parentElement) {
            const c = getComputedStyle(n).backgroundColor;
            if (c && c !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(c)) return c;
          }
          return 'none';
        });
        const text = await takeStyled();
        return { behind, style: text.match(/^<[^>]*?style="([^"]*)"/)?.[1] ?? '' };
      };
      const plain = await backdrop('screens-snaptemp--plain', '[data-testid="snap-plain"]');
      out.data.plain = plain;
      expect('a root with no background and nothing behind it on the page is drawn on white', plain.behind === 'none' && /(?:^|;)background-color:rgb\(255, 255, 255\);/.test(plain.style), plain);
      const backed = await backdrop('screens-snaptemp--backed', '[data-testid="snap-backdrop"]');
      expect('a root with no background of its own is drawn on the background that the page has behind it', backed.behind === 'rgb(10, 20, 30)' && /(?:^|;)background-color:rgb\(10, 20, 30\);/.test(backed.style), backed);

      // ---- A browser that cannot read styles the way a snapshot needs, and a page that fails --------
      await open('screens-snaptemp--plain', '[data-testid="snap-plain"]');
      await frame.locator('body').evaluate(() => {
        window.__csm = Object.getOwnPropertyDescriptor(Element.prototype, 'computedStyleMap');
        Object.defineProperty(Element.prototype, 'computedStyleMap', { value: undefined, configurable: true, writable: true });
      });
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('This browser cannot read styles the way a snapshot needs (computedStyleMap)').waitFor({ timeout: 20000 }).catch(() => {});
      expect('a browser with no computedStyleMap is refused with a message that says so', (await panel.getByText('This browser cannot read styles the way a snapshot needs (computedStyleMap)').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
      await frame.locator('body').evaluate(() => {
        Object.defineProperty(Element.prototype, 'computedStyleMap', {
          value() {
            throw new Error('the page fails');
          },
          configurable: true,
          writable: true,
        });
      });
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('The page could not be read').waitFor({ timeout: 20000 }).catch(() => {});
      expect('a read that throws is answered at once with a message, not left to time out', (await panel.getByText('The page could not be read').count()) === 1 && (await panel.getByText('No answer from the preview').count()) === 0);
      await frame.locator('body').evaluate(() => Object.defineProperty(Element.prototype, 'computedStyleMap', window.__csm));
      expect('and when the page works again the copy works', (await takeStyled()).includes('no background of its own'));
      expect('no helper page is left (after the failures)', (await frame.locator('iframe[data-se-ui]').count()) === 0);

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 600)}`);
  } finally {
    await context?.close().catch(() => {});
  }
  return out;
}
