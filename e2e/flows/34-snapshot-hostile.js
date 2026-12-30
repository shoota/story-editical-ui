// Copying the canvas as styled HTML or a PNG (M8, `htmlSnapshot`), part 3: a page that is out to
// do harm, and a preview that lies. Radix Themes example (port 6007, the feature is on there).
// Needs the fixture e2e/fixtures/SnapTemp.stories.tsx copied into examples/radix-themes/src/screens/
// (and deleted after). Writes nothing.
//
// (1) The Hostile story has handlers, a script, a style, a link element, an object, an embed, a form
// with an image input, an SVG with a script and a handler, javascript: and data: links, a background
// that is a javascript: address, and a style sheet that loads an image. The copy is read as a page
// reads markup (DOMParser: nothing in it runs) and has none of them; what the page could fetch is not
// fetched by the copy, in the text or in the PNG; the page's own `__pwn` is not touched.
// (2) The preview is made to answer with what it likes (the answer on the channel is replaced where
// the preview sends it): markup that has handlers, scripts, frames, style sheets and images at
// another address, answers that are not what they should be, an answer for another request. The
// manager shows the text as text, and draws the PNG from it, and nothing runs and nothing is
// fetched; the same markup put in a page as markup does run and fetch (a control that says that
// the hits are seen).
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
      // (WebKit has no such permission names, and nothing here reads the clipboard)
      if (page.context().browser().browserType().name() === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: 'http://127.0.0.1:6007',
        });
      }
      const PIXEL = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
        'base64',
      );
      const hits = [];
      await context.route('http://127.0.0.1:6099/**', (route) => {
        hits.push(route.request().url().replace('http://127.0.0.1:6099', ''));
        return route.fulfill({ status: 200, contentType: route.request().url().endsWith('.css') ? 'text/css' : 'image/png', body: PIXEL });
      });
      const p = await context.newPage();
      const errors = [];
      p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      p.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = p.frameLocator('#storybook-preview-iframe');
      const panel = p.getByRole('tabpanel', { name: 'Story Editor' });
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const open = async (id, waitFor) => {
        await p.goto(`${base}${id}`, { timeout: 60000 });
        await p.evaluate(() => sessionStorage.clear());
        await p.reload();
        await frame.locator(waitFor).first().waitFor({ state: 'attached', timeout: 60000 });
        await p.waitForTimeout(2500);
        const tab = p.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await p.waitForTimeout(500);
      };
      const exported = async () => {
        const area = panel.getByLabel('Exported text');
        await area.waitFor({ timeout: 30000 });
        await p.waitForTimeout(300);
        return area.inputValue();
      };
      // Markup read as markup, with nothing run
      const inspect = (markup) =>
        p.evaluate((markup) => {
          const doc = new DOMParser().parseFromString(`<!doctype html><body>${markup}`, 'text/html');
          const all = [...doc.body.querySelectorAll('*')];
          const bad = [];
          const tags = new Set();
          for (const el of all) {
            tags.add(el.localName);
            for (const attr of el.getAttributeNames()) {
              const value = el.getAttribute(attr);
              if (/^on/i.test(attr)) bad.push(`handler ${attr}`);
              if (['class', 'contenteditable', 'srcdoc', 'action', 'formaction', 'xmlns'].includes(attr)) bad.push(`attribute ${attr}`);
              if (['href', 'src', 'xlink:href', 'data', 'poster'].includes(attr) && !/^(https?:|#|data:image\/)/i.test(value)) bad.push(`address ${attr}=${value.slice(0, 40)}`);
              if (attr === 'href' && /^data:/i.test(value)) bad.push(`data link ${value.slice(0, 20)}`);
              if (attr === 'style' && /javascript:|vbscript:|expression\(|@import|<\/?script|image-set\(/i.test(value)) bad.push(`style ${value.slice(0, 60)}`);
              for (const m of (attr === 'style' ? value : '').matchAll(/url\(([^)]*)\)/g)) {
                if (!/^["']?(https?:|#|data:image\/)/i.test(m[1])) bad.push(`style url ${m[1].slice(0, 40)}`);
              }
            }
          }
          return {
            tags: [...tags].sort(),
            bad,
            active: doc.body.querySelectorAll('script, style, link, meta, base, iframe, frame, object, embed, noscript, template, applet, form[action]').length,
          };
        }, markup);
      const pwn = () => p.evaluate(() => window.__pwn ?? null);
      const pwnPreview = () => frame.locator('body').evaluate(() => window.__pwn ?? null);

      // ---- (1) The hostile page ---------------------------------------------------------------
      await open('screens-snaptemp--hostile', '[data-testid="snap-hostile"]');
      // What the page does by itself (a broken image calls its handler) is not what is looked for
      await frame.locator('body').evaluate(() => (window.__pwn = 'reset'));
      await p.evaluate(() => (window.__pwn = 'reset'));
      const hitsBefore = [...hits];
      out.data.hitsBefore = hitsBefore;
      // What a person did to the page: chose a file, typed in a field that was written with another text
      await frame.locator('input[type=file]').setInputFiles({ name: 'secret-file.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
      await frame.locator('textarea[aria-label="typed notes"]').fill('typed by a person');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      const markup = await exported();
      out.data.hostileChars = markup.length;
      const seen = await inspect(markup);
      out.data.tags = seen.tags;
      expect('the copy has no handler, no style or link element, no object, embed, iframe or script, no way to load but an address that is http, https or an image', seen.bad.length === 0 && seen.active === 0, seen);
      const DRAWN = ['a', 'annotation-xml', 'area', 'canvas', 'div', 'form', 'img', 'input', 'map', 'math', 'mglyph', 'mtext', 'option', 'p', 'rect', 'slot', 'span', 'svg', 'text', 'textarea'];
      expect('and only elements that draw something: the story had a script, a style, a link, a meta, an object and an embed as well', JSON.stringify(seen.tags) === JSON.stringify(DRAWN), seen.tags);
      expect('the links that are not fine have no address, the fine one has', !/javascript:/i.test(markup) && !/data:text/i.test(markup) && /href="https:\/\/example\.com\/fine"/.test(markup));
      expect('the object and the embed are boxes that say what they were', /data-snapshot-omitted="object"/.test(markup) && /data-snapshot-omitted="embed"/.test(markup));
      expect('the copy has no editable text', !/contenteditable/i.test(markup));
      const parts = await p.evaluate((markup) => {
        const doc = new DOMParser().parseFromString(`<!doctype html><body>${markup}`, 'text/html');
        return {
          file: doc.querySelector('input[type=file]')?.getAttribute('value') ?? null,
          fileKept: doc.querySelector('input[type=file]') !== null,
          long: doc.querySelector('input[aria-label="long value"]')?.getAttribute('value')?.length ?? null,
          typed: doc.querySelector('textarea[aria-label="typed notes"]')?.textContent ?? null,
          area: doc.querySelector('area')?.getAttribute('href') ?? null,
          unsafeImg: doc.querySelector('img[alt="unsafe source"]')?.hasAttribute('src') ?? null,
          imageInput: doc.querySelector('input[type=image]')?.hasAttribute('src') ?? null,
          fills: [...doc.querySelectorAll('svg rect')].map((r) => r.getAttribute('fill')),
        };
      }, markup);
      out.data.parts = parts;
      expect('a file that was chosen is an input with no value (a path is not left in the copy)', parts.fileKept && parts.file === null && !/secret-file/.test(markup), parts);
      expect('a long value is cut at 10,000 characters', parts.long === 10000, parts.long);
      expect('what a person typed in a text area is its text, not the text it was written with', parts.typed === 'typed by a person' && !/written in the markup/.test(markup), parts.typed);
      expect('an area keeps its address (an area is drawn when the page says so)', parts.area === 'http://127.0.0.1:6099/area', parts.area);
      expect('an image whose source is not an address that may be kept has no source, and an input that is an image has none', parts.unsafeImg === false && parts.imageInput === false, [parts.unsafeImg, parts.imageInput]);
      expect('an SVG attribute that has a url( is rewritten as one is anywhere: the address that is kept is written as a string, the one that is not is not written', JSON.stringify(parts.fills.slice(-2)) === JSON.stringify([null, 'url("http://127.0.0.1:6099/paint.svg#p")']), parts.fills);
      // Elements that markup cannot make, and what a serializer would write out as it was given
      expect('a formula keeps the attributes that lay it out (display, mathvariant) and none that loads, runs or makes a place where a parser reads HTML (href, a handler, definitionURL, encoding)', /<math[^>]* display="block"/.test(markup) && /<mtext[^>]* mathvariant="bold"/.test(markup) && !/mathhref|mathclick|definition|encoding=/i.test(markup), markup.match(/<math[^>]*>/)?.[0]);
      // A formula (built in its namespaces, with HTML and MathML elements that are raw text in HTML inside it): what the parser makes of the copy has no image of theirs and no handler
      const formula = await p.evaluate((markup) => {
        const doc = new DOMParser().parseFromString(`<!doctype html><body>${markup}`, 'text/html');
        const math = doc.querySelector('math');
        return { found: math !== null, images: [...(math?.querySelectorAll('img') ?? [])].length, tags: [...new Set([...(math?.querySelectorAll('*') ?? [])].map((e) => `${e.namespaceURI?.endsWith('MathML') ? 'm' : 'h'}:${e.localName}`))].sort(), text: math?.textContent ?? null, body: doc.body.textContent ?? '' };
      }, markup);
      out.data.formula = { ...formula, text: undefined, body: undefined };
      expect('the formula is in the copy as a formula, and nothing in it made an image: the strings are text (escaped), and what is raw text in HTML is not copied', formula.found && formula.images === 0 && !/<img[^>]*(?:xmp|noembed|noframes|style|title|textarea|text)\.png/.test(markup) && !/<(?:xmp|noembed|noframes)/i.test(markup), formula);
      // (what a parser makes of a formula that has an HTML `div` in a MathML element that is not a text place is not what was built: the `div` ends the formula, and what follows is outside it. That is a parser's way, and the copy is read as it is here)
      expect('what is in a formula is its own tags, the divs and the text areas, and the elements of the other namespaces that have the names of an HTML element (a text area, a slot, a canvas) are copied with their text, and nothing stopped the copy', formula.tags.every((t) => /^(m:(mtext|mglyph|annotation-xml|textarea|slot|canvas|option|a|img|input)|h:div|h:textarea)$/.test(t)) && /in a formula/.test(formula.text ?? '') && ['textarea', 'slot', 'canvas', 'option'].every((n) => (formula.body ?? '').includes(`a ${n} in a formula`) && (formula.body ?? '').includes(`a ${n} in an SVG`)), formula.tags);
      expect('raw text is not in the copy (a text with markup in it would end the element that holds it)', !/<\/xmp|xmp\.png|noembed\.png|<xmp|<noembed/i.test(markup), markup.match(/.{20}xmp.{20}/i)?.[0]);
      expect('an element written with capitals is looked up as it is parsed: not copied', !/SCRIPT|STYLE|upper\.css/.test(markup), markup.match(/.{20}(?:SCRIPT|STYLE).{20}/)?.[0]);
      expect('an SVG element with a capital is not copied either', !/svgScript/.test(markup));
      expect('a link of an SVG that is animated is copied with no animation (nothing sets its address)', !/animate|values=|attributeName/i.test(markup) && /<a href="#here"/.test(markup), markup.match(/.{30}animate.{30}/i)?.[0]);
      expect('an attribute with an escape in it is left out (a style would read it as what it spells)', !/\\75rl/.test(markup) && !/fill=/.test(markup.match(/<rect[^>]*>/)?.[0] ?? ''), markup.match(/<rect[^>]*>/)?.[0]);
      expect('a string that has a url( in it is not written, so nothing in it can end its declaration', !/inset:0|z-index:9|inj/.test(markup), markup.match(/.{30}(?:inset:0|inj).{30}/)?.[0]);
      expect('a link to a hash is a link to a place in the page', /<a href="#"[ >]/.test(markup), markup.match(/<a href="[^"]{0,30}/g));
      expect('a text with half of a pair of surrogates and a form feed is there, as it was', markup.includes('half\ud83d pair and form\fdeed'));
      const notes = await panel.getByRole('list', { name: 'Not exported' }).locator('li').allTextContents();
      out.data.notes = notes;
      // The two links with no address that can be kept and the svg's, the SVG fill written with an escape
      // (as an attribute, and as the url the browser made of it), and the font family that has a url( in a string
      expect('eight values were left out, for their address', notes.includes('Values left out for an address that is not http, https or an image in the page itself: 8'), notes);
      expect('and the addresses that were kept are counted (the broken image, the background that names the evil image, and the SVG fill, as an attribute and as a style): 4', notes.includes('Images and backgrounds kept as an address, not included (a PNG leaves them out): 4'), notes);
      expect('and the one SVG animation is said', notes.includes('SVG animations are not copied: 1'), notes);
      expect('nothing ran for the copy: neither the preview nor the manager had a handler called', (await pwn()) === 'reset' && (await pwnPreview()) === 'reset', [await pwn(), await pwnPreview()]);
      expect('nothing was fetched for it', hits.length === hitsBefore.length, hits.slice(hitsBefore.length));
      // The same, drawn as a PNG
      await panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await panel.getByRole('img', { name: 'The PNG of the canvas' }).waitFor({ timeout: 30000 });
      expect('nor for the PNG, and nothing ran', hits.length === hitsBefore.length && (await pwn()) === 'reset' && (await pwnPreview()) === 'reset', [hits.slice(hitsBefore.length), await pwn(), await pwnPreview()]);
      // The page itself, as markup, does what it does (the page is in this context, and its own loads are seen)
      expect('(the hits are seen: the page itself asked for its own images when it was drawn)', hitsBefore.length > 0, hitsBefore);

      // ---- (2) A preview that lies --------------------------------------------------------------
      await open('screens-snaptemp--rich', '[data-testid="snap-root"]');
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => (name === 'story-editor/snapshot-done' && window.__forge ? send(name, window.__forge(args[0])) : send(name, ...args));
      });
      const forge = (source) => frame.locator('body').evaluate((_body, source) => { window.__forge = source ? new Function('real', source) : undefined; }, source);
      const EVIL =
        '<div onclick="window.__pwn=\'forged-click\'" style="width:100px;height:60px;background:url(http://127.0.0.1:6099/forged-bg.png)">' +
        '<img src="http://127.0.0.1:6099/forged-img.png" onerror="window.__pwn=\'forged-error\';window.parent.__pwn=\'forged-parent\'">' +
        '<script>window.__pwn="forged-script";window.parent.__pwn="forged-script-parent"</script>' +
        '<iframe src="http://127.0.0.1:6099/forged-frame.html"></iframe>' +
        '<link rel="stylesheet" href="http://127.0.0.1:6099/forged.css">' +
        '<style>@import url(http://127.0.0.1:6099/forged-import.css); div{background:url(http://127.0.0.1:6099/forged-style.png)}</style>' +
        '<svg onload="window.__pwn=\'forged-svg\'"><image href="http://127.0.0.1:6099/forged-svgimg.png" width="10" height="10"/><script>window.__pwn="forged-svg-script"</script></svg>' +
        '<object data="http://127.0.0.1:6099/forged-object.png"></object><embed src="http://127.0.0.1:6099/forged-embed.png">' +
        '</div></foreignObject></svg><svg onload="window.__pwn=\'break-out\'"><script>window.__pwn="break-out-script"</script>' +
        '<meta http-equiv="refresh" content="0;url=http://127.0.0.1:6099/forged-refresh">' +
        '</div>';
      const EVIL_NOTE = '<img src="http://127.0.0.1:6099/forged-note.png" onerror="window.__pwn=\'forged-note\'">';
      await forge(`return { requestId: real.requestId, ok: true, html: ${JSON.stringify(EVIL)}, width: 100, height: 60, notes: [${JSON.stringify(EVIL_NOTE)}] };`);
      const forgedBefore = hits.length;
      await p.evaluate(() => (window.__pwn = 'reset'));
      await frame.locator('body').evaluate(() => (window.__pwn = 'reset'));
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      const shownText = await exported();
      expect('the forged markup is shown as text, character for character', shownText === EVIL, shownText.length);
      const NODES = '[src*="6099"], [href*="6099"], [onclick], [onload], [onerror], iframe:not(#storybook-preview-iframe), object, embed, script[src], link[rel=stylesheet][href*="6099"]';
      const inPanel = await panel.locator(NODES).evaluateAll((els) => els.map((e) => e.outerHTML.slice(0, 80)));
      expect('nothing of it is in the panel as an element', inPanel.length === 0, inPanel);
      expect('the note that is markup is shown as text', (await panel.getByRole('list', { name: 'Not exported' }).locator('li').allTextContents()).join('|').includes(EVIL_NOTE) && (await panel.getByRole('list', { name: 'Not exported' }).locator('img').count()) === 0);
      expect('nothing ran and nothing was fetched, in the manager or the preview', (await pwn()) === 'reset' && (await pwnPreview()) === 'reset' && hits.length === forgedBefore, [await pwn(), await pwnPreview(), hits.slice(forgedBefore)]);
      // As a PNG: drawn from it, and nothing ran and nothing was fetched
      await panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await panel.getByRole('img', { name: 'The PNG of the canvas' }).waitFor({ timeout: 30000 });
      await p.waitForTimeout(1500);
      expect('the PNG of it is an image of the size that was said, drawn without running or fetching anything', JSON.stringify(await panel.getByRole('img', { name: 'The PNG of the canvas' }).evaluate((e) => [e.naturalWidth, e.naturalHeight])) === JSON.stringify([200, 120]) && (await pwn()) === 'reset' && (await pwnPreview()) === 'reset' && hits.length === forgedBefore, [await pwn(), await pwnPreview(), hits.slice(forgedBefore)]);
      const inManager = await p.locator(NODES).evaluateAll((els) => els.map((e) => e.outerHTML.slice(0, 80)));
      expect('(the manager has the same markup nowhere as a node of its own)', inManager.filter((h) => !/^<script src=/.test(h)).length === 0, inManager);
      // The control: the same markup, put in a page as markup, does run and fetch
      const control = await context.newPage();
      // Without the refresh, which would take the page away from what it was asked to show
      await control.setContent(`<!doctype html><body>${EVIL.replace(/<meta[^>]*>/, '')}</body>`);
      await control.waitForTimeout(1500);
      const controlPwn = await control.evaluate(() => window.__pwn ?? null);
      expect('(control: put in a page as markup it runs, and it loads what it names)', controlPwn !== null && hits.length > forgedBefore, [controlPwn, hits.slice(forgedBefore)]);
      await control.close();

      // Answers that are not what they should be
      const refusals = [
        ['an answer with a size that is not a number', "return { requestId: real.requestId, ok: true, html: '<p>x</p>', width: 'wide', height: 10, notes: [] };", 'The answer could not be read'],
        ['an answer with no size', "return { requestId: real.requestId, ok: true, html: '<p>x</p>', notes: [] };", 'The answer could not be read'],
        ['an answer with more characters than may be sent', "return { requestId: real.requestId, ok: true, html: 'x'.repeat(1000001), width: 10, height: 10, notes: [] };", 'The answer could not be read'],
        ['an answer with a text that is not text', "return { requestId: real.requestId, ok: true, html: { toString() { window.__pwn = 'tostring'; return 'x'; } }, width: 10, height: 10, notes: [] };", 'The answer could not be read'],
        ['an error that is markup', `return { requestId: real.requestId, ok: false, error: ${JSON.stringify(EVIL_NOTE)} };`, EVIL_NOTE],
        ['an error that is not text', "return { requestId: real.requestId, ok: false, error: { message: 'x' } };", 'The answer could not be read'],
      ];
      for (const [what, source, message] of refusals) {
        await forge(source);
        await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
        await panel.getByText(message, { exact: true }).waitFor({ timeout: 20000 }).catch(() => {});
        expect(`${what} is refused with "${message.slice(0, 40)}", and shows no text`, (await panel.getByText(message, { exact: true }).count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
        expect(`(${what}: the buttons work again)`, await panel.getByRole('button', { name: 'Copy as styled HTML' }).isEnabled());
      }
      expect('no handler was called by any of them', (await pwn()) === 'reset' && (await pwnPreview()) === 'reset');
      // What is not something to draw, asked for as a PNG
      const pngRefusals = [
        ['markup that is only text', "return { requestId: real.requestId, ok: true, html: 'only text', width: 10, height: 10, notes: [] };", 'The snapshot has nothing to draw'],
        ['more elements than a snapshot may have', "return { requestId: real.requestId, ok: true, html: '<div>' + '<i></i>'.repeat(12001) + '</div>', width: 10, height: 10, notes: [] };", 'The snapshot has too many elements to draw'],
        ['a size that is more than a PNG may have', "return { requestId: real.requestId, ok: true, html: '<p>x</p>', width: 9000, height: 10, notes: [] };", 'The page is too large for a PNG (over 8000 px on a side)'],
      ];
      for (const [what, source, message] of pngRefusals) {
        await forge(source);
        await panel.getByRole('button', { name: 'Copy as PNG' }).click();
        await panel.getByText(message, { exact: true }).waitFor({ timeout: 20000 }).catch(() => {});
        expect(`${what} is refused as a PNG with "${message.slice(0, 40)}", and shows no image`, (await panel.getByText(message, { exact: true }).count()) === 1 && (await panel.getByRole('img', { name: 'The PNG of the canvas' }).count()) === 0);
        expect(`(${what}: the buttons work again)`, await panel.getByRole('button', { name: 'Copy as PNG' }).isEnabled());
      }
      // A browser that cannot draw it, and one that takes too long
      await forge('');
      await p.evaluate(() => { window.__RealImage = window.Image; window.Image = class { set src(_v) { setTimeout(() => this.onerror?.(new Event('error')), 20); } }; });
      await panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await panel.getByText('The browser could not draw the snapshot', { exact: true }).waitFor({ timeout: 20000 }).catch(() => {});
      expect('an image that the browser cannot draw is said so, and shows no image', (await panel.getByText('The browser could not draw the snapshot', { exact: true }).count()) === 1 && (await panel.getByRole('img', { name: 'The PNG of the canvas' }).count()) === 0);
      await p.evaluate(() => { window.Image = class { set src(_v) {} }; });
      await panel.getByRole('button', { name: 'Copy as PNG' }).click();
      await panel.getByText('Drawing the snapshot took too long', { exact: true }).waitFor({ timeout: 30000 }).catch(() => {});
      expect('an image that is never drawn is given up after a while, and says so', (await panel.getByText('Drawing the snapshot took too long', { exact: true }).count()) === 1 && (await panel.getByRole('img', { name: 'The PNG of the canvas' }).count()) === 0);
      await p.evaluate(() => { window.Image = window.__RealImage; });
      // An answer for another request is not the answer
      await forge("return { requestId: 'another', ok: true, html: '<p>another</p>', width: 10, height: 10, notes: [] };");
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      await panel.getByText('No answer from the preview').waitFor({ timeout: 30000 }).catch(() => {});
      expect('an answer for another request is not shown; the manager waits and then says there was none', (await panel.getByText('No answer from the preview').count()) === 1 && (await panel.getByLabel('Exported text').count()) === 0);
      await forge('');
      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      expect('and the real answer is shown after that', (await exported()).includes('data-snapshot-host'));
      expect('no listener for answers is left on the channel when a request is done', (await p.evaluate(() => (window.__STORYBOOK_ADDONS_CHANNEL__.listeners('story-editor/snapshot-done') ?? []).length)) === 0);
      // Requests that the manager does not send, put on the channel by a page: the preview answers what it can
      const asked = await p.evaluate(async () => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const got = [];
        const keep = (m) => got.push({ id: m?.requestId, ok: m?.ok, error: m?.error });
        channel.on('story-editor/snapshot-done', keep);
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const story = 'screens-snaptemp--rich';
        channel.emit('story-editor/snapshot', { storyId: story });
        channel.emit('story-editor/snapshot', { requestId: '', storyId: story });
        await wait(2500);
        const none = got.length;
        channel.emit('story-editor/snapshot', { requestId: 'r'.repeat(200), storyId: story });
        await wait(3000);
        const long = got.filter((a) => a.id && a.id.startsWith('rrrr'));
        channel.emit('story-editor/snapshot', { requestId: 'nowhere', storyId: 'no--such-story' });
        await wait(1500);
        const missing = got.find((a) => a.id === 'nowhere');
        channel.off('story-editor/snapshot-done', keep);
        return { none, long: long.map((a) => [a.id.length, a.ok]), missing };
      });
      out.data.asked = asked;
      expect('a request with no id, or an empty one, is not answered', asked.none === 0, asked);
      expect('an id that is longer than 80 characters is answered with the first 80', JSON.stringify(asked.long) === JSON.stringify([[80, true]]), asked.long);
      expect('a request for a story that is not on the page is answered with that', asked.missing?.ok === false && asked.missing?.error === 'That story is not on the page', asked.missing);
      // What the hostile story does to itself when it is drawn: a broken image, and an SVG fill that names a javascript: address
      // (the last two are how WebKit words the paint server at javascript: and the one at another address, which the story's own SVG asks for)
      expect('no console error but the ones the hostile story makes by itself', errors.every((e) => /status of 404|net::ERR_FAILED|SVG document at 'javascript:window\.__pwn=1'|Unsafe attempt to load URL (javascript:window\.__pwn=1|http:\/\/127\.0\.0\.1:6099\/paint\.svg) from origin/.test(e)), errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 600)}`);
  } finally {
    await context?.close().catch(() => {});
  }
  return out;
}
