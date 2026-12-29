// Contrast (M8, `contrast`), part 2: texts with known colors, next to a story, so that each rule of
// the check has a case that is decided by arithmetic done here. The edges of the size rule
// (24px, 18.66px bold) and of the line (#767676 on white passes, #777777 does not), a translucent
// text, translucent layers (also three deep), the colors that need the browser to read them
// (color-mix, oklch, display-p3, hsl with alpha) checked against pixels, the page's own canvas
// color under a dark color-scheme, every reason for "cannot be told", disabled controls, text that
// is not shown. Then: a click on a row selects the text, suggestions pass and are the ones that
// are nearest, one that is applied changes the page and the result goes stale, a change of the
// page makes the result stale and the outlines go (the editor's own UI does not), a forced :hover
// is what is checked, the outlines follow a scroll, a story switch takes them off.
// Writes no file (an applied suggestion stays a draft). Port 6007.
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
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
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
        const button = panel
          .getByRole('group', { name: 'Level' })
          .getByRole('button', { name, exact: true });
        if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
      };
      const check = async () => {
        await panel.getByRole('button', { name: /^Check/ }).first().click();
        await panel.getByLabel('Summary').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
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
            const m =
              /^([\d.]+):1, needs ([\d.]+):1 \((large text|text) ([\d.]+)px \/ (\d+)\) · text (#[0-9a-f]{6}) on (#[0-9a-f]{6})/.exec(
                note,
              );
            const buttons = [...item.querySelectorAll('button')];
            return {
              label: buttons[0]?.textContent ?? '',
              ratio: m ? Number(m[1]) : NaN,
              required: m ? Number(m[2]) : NaN,
              large: m?.[3] === 'large text',
              size: m ? Number(m[4]) : NaN,
              weight: m ? Number(m[5]) : NaN,
              fg: m?.[6],
              bg: m?.[7],
              suggestions: buttons.slice(1).map((b) => b.textContent ?? ''),
            };
          }),
        );
      const unknownOf = async () => {
        const details = panel.locator('details').filter({ hasText: 'Not checked' });
        if (!(await details.count())) return [];
        if (!(await details.evaluate((d) => d.open))) await details.locator('summary').click();
        return panel.getByLabel('Texts not checked').locator('li').evaluateAll((items) =>
          items.map((item) => ({
            label: item.querySelector('button')?.textContent ?? '',
            reason: item.querySelector('p')?.textContent ?? '',
          })),
        );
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
      const staleShown = async () =>
        (await panel.getByText('The page changed since this check').count()) > 0;
      const clear = async () => {
        const button = panel.getByRole('button', { name: 'Clear', exact: true });
        if (await button.count()) await button.click();
        await page.waitForTimeout(300);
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
      const near = (a, b, tolerance) =>
        Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) <= tolerance;

      // The pixels of the page with every text transparent, at the center of each element's text
      const pixelsOf = async (ids) => {
        const points = await frame.locator('body').evaluate((_, list) => {
          return list.map((id) => {
            const el = document.getElementById(id);
            const range = document.createRange();
            range.selectNodeContents(el);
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

      await page.setViewportSize({ width: 1440, height: 1200 });
      await open('radix-text--default');
      await frame.locator('#storybook-root').evaluate((root) => {
        const style = document.createElement('style');
        style.id = 'fx-style';
        style.textContent = `
          #fx { font: 16px/20px sans-serif; padding: 4px; }
          #fx p, #fx span.blk, #fx div.t { margin: 0 0 2px; padding: 0 4px; }
          .fx-h { color: #fff; background: #ddd; }
          .fx-h:hover { background: #333; }
          .fx-veil { position: relative; background: #fff; }
          .fx-veil::after { content: ''; position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); }
          .fx-veil2 { position: relative; background: #fff; }
          .fx-veil2::after { content: ''; position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); pointer-events: none; }
          .fx-stripe { position: relative; background: #fff; }
          .fx-stripe::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: #f00; }
        `;
        document.head.append(style);
        if (!customElements.get('x-fx')) {
          customElements.define(
            'x-fx',
            class extends HTMLElement {
              constructor() {
                super();
                this.attachShadow({ mode: 'open' }).innerHTML =
                  '<div style="background:#000;padding:4px"><slot></slot></div>';
              }
            },
          );
        }
        const fx = document.createElement('div');
        fx.id = 'fx';
        fx.innerHTML = `
          <div style="position:relative;height:22px"><p id="u-covered" style="color:#000;background:#fff;margin:0">cannot-covered</p><div style="position:absolute;inset:0;background:rgba(255,255,255,.01)"></div></div>
          <div style="position:relative;height:22px"><div style="position:absolute;inset:0;background:#900"></div><p id="b-opaque" style="position:relative;color:#000;background:#fff;margin:0">pass-behind-opaque</p></div>
          <div style="position:relative;height:22px"><div style="position:absolute;inset:0;background:#900"></div><p id="b-opaque-fail" style="position:relative;color:#777;background:#fff;margin:0">fail-behind-opaque</p></div>
          <p id="e-pass" style="color:#767676;background:#fff">edge-pass</p>
          <p id="e-fail" style="color:#777;background:#fff">edge-fail</p>
          <p id="e-almost" style="color:rgb(113,120,122);background:#fff">edge-almost</p>
          <p id="e-large" style="color:#777;background:#fff;font-size:24px;line-height:28px">edge-large</p>
          <p id="e-notlarge" style="color:#777;background:#fff;font-size:23.9px;line-height:28px">edge-notlarge</p>
          <p id="e-bold" style="color:#777;background:#fff;font-size:18.66px;font-weight:700">edge-bold</p>
          <p id="e-notbold" style="color:#777;background:#fff;font-size:18.65px;font-weight:700">edge-notbold</p>
          <p id="e-bgfix" style="color:#fff;background:#aaa">edge-bgfix</p>
          <p id="e-semibold" style="color:#777;background:#fff;font-size:18.66px;font-weight:600">edge-semibold</p>
          <p id="a-text" style="color:rgba(0,0,0,.5);background:#fff">alpha-text</p>
          <div style="background:#fff"><div style="background:rgba(0,0,0,.5)"><p id="a-layers" style="color:#fff">alpha-layers</p></div></div>
          <div style="background:#eee"><div style="background:rgba(255,0,0,.2)"><div style="background:rgba(0,0,255,.2)"><p id="a-deep" style="color:#fff">alpha-deep</p></div></div></div>
          <p id="c-mix" style="color:#fff;background:color-mix(in oklab, #ffff00 60%, #00ffff)">syntax-mix</p>
          <p id="c-oklch" style="color:#fff;background:oklch(0.9 0.1 120)">syntax-oklch</p>
          <p id="c-p3" style="color:#fff;background:color(display-p3 1 1 0)">syntax-p3</p>
          <div style="background:#ccc"><p id="c-hsl" style="color:#fff;background:hsl(60 100% 80% / .5)">syntax-hsl</p></div>
          <p id="c-fgmix" style="color:color-mix(in srgb, #000 40%, #fff);background:#fff">syntax-fgmix</p>
          <p id="h-fx" class="fx-h">hover-fx</p>
          <p id="u-grad" style="color:#000;background:linear-gradient(#fff,#000)">cannot-gradient</p>
          <div style="opacity:.5"><p id="u-opacity" style="color:#000;background:#fff">cannot-opacity</p></div>
          <p id="u-blend" style="color:#000;background:#fff;mix-blend-mode:multiply">cannot-blend</p>
          <p id="u-filter" style="color:#000;background:#fff;filter:grayscale(1)">cannot-filter</p>
          <p id="u-clip" style="color:#000;background:linear-gradient(red,blue);-webkit-background-clip:text;background-clip:text">cannot-clip</p>
          <p id="u-fill" style="color:#000;background:#fff;-webkit-text-fill-color:#f00">cannot-fill</p>
          <svg width="160" height="20"><text id="u-svg" x="0" y="15" fill="#ccc">cannot-svg</text></svg>
          <div style="position:relative;height:22px"><div style="position:absolute;inset:0;background:#000;z-index:0"></div><p id="u-behind" style="position:relative;z-index:1;color:#000;margin:0">cannot-behind</p></div>
          <div style="background:#fff;position:relative"><p id="u-negz" style="position:relative;z-index:-1;color:#000;margin:0">cannot-negz</p></div>
          <div class="fx-veil"><p id="u-pseudo" style="margin:0;color:#000">cannot-pseudo</p></div>
          <p id="u-nopointer" style="color:#000;background:#fff;pointer-events:none">cannot-nopointer</p>
          <x-fx><span id="u-shadow" style="color:#000">cannot-shadow</span></x-fx>
          <div style="background:#fff;position:relative;width:60px;height:20px"><div style="position:relative;width:60px;height:20px;background:#000"><span id="u-outside" style="position:absolute;left:100px;top:0;color:#000;white-space:nowrap">cannot-outside</span></div></div>
          <div style="background:#fff"><div style="display:contents;background:#000"><p id="f-contents" style="margin:0;color:#fff">contents-fail</p></div></div>
          <div class="fx-veil2"><p id="u-pseudo2" style="margin:0;color:#000">cannot-pseudo-passive</p></div>
          <div class="fx-veil2"><p id="u-pseudo3" style="margin:0;color:#000;background:#fff">cannot-pseudo-opaque</p></div>
          <div class="fx-stripe"><p id="f-stripe" style="margin:0;color:#777">stripe-fail</p></div>
          <button id="x-btn" disabled style="color:#999;background:#fff">exempt-button</button>
          <fieldset disabled style="border:0;margin:0;padding:0"><button id="x-field" style="color:#999;background:#fff">exempt-fieldbutton</button><p id="x-text" style="color:#999;background:#fff;margin:0">checked-fieldset</p></fieldset>
          <span class="blk" id="x-aria" aria-disabled="true" style="display:block;color:#999;background:#fff">exempt-aria</span>
          <label for="x-in" id="x-label" style="display:block;color:#999;background:#fff">exempt-label</label><input id="x-in" disabled style="width:40px">
          <span id="s-sronly" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">skipped-sronly</span>
          <p id="s-vis" style="visibility:hidden;color:#999;background:#fff">skipped-visibility</p>
          <p id="s-none" style="display:none;color:#999;background:#fff">skipped-none</p>
          <p id="s-hidden" hidden style="color:#999;background:#fff">skipped-hidden</p>
          <p id="s-empty" style="color:#999;background:#fff">   </p>
        `;
        // At the top: a Radix story is a screen high, and the part of the page that is not on the
        // screen cannot be asked what is drawn over it
        root.prepend(fx);
        // What a portal draws on the body, beside the story's root (a dialog, a popover, a tooltip)
        const portal = document.createElement('div');
        portal.id = 'fx-portal';
        portal.style.cssText = 'position:absolute;right:10px;top:200px;width:200px';
        portal.innerHTML = '<p id="p-pass" style="margin:0;color:#000;background:#fff">portal-pass</p><p id="p-fail" style="margin:0;color:#777;background:#fff">portal-fail</p><p id="p-bare" style="margin:0;color:#777">cannot-portal-bare</p>';
        document.body.append(portal);
        // A text of a portal with no layer of its own, far below the story and the screen: nothing is
        // under it, so it is read against the canvas
        const below = document.createElement('p');
        below.id = 'p-bare-below';
        below.style.cssText = 'position:absolute;left:10px;top:3200px;margin:0;color:#777';
        below.textContent = 'portal-bare-below';
        document.body.append(below);
        // And one that stays where it is when the page scrolls, as a dialog's panel does
        const fixed = document.createElement('div');
        fixed.id = 'fx-portal-fixed';
        fixed.style.cssText = 'position:fixed;right:10px;top:120px;width:200px';
        fixed.innerHTML = '<p id="p-fixed" style="margin:0;color:#777;background:#fff">portal-fixed-fail</p>';
        document.body.append(fixed);
        // A failing text far below the fold, where nothing can be asked about what is drawn around it
        const tail = document.createElement('p');
        tail.id = 'e-below';
        tail.style.cssText = 'margin:2400px 0 0;color:#777;background:#fff';
        tail.textContent = 'edge-below';
        root.append(tail);
        // A deep text: the path to it is far longer than the 400 characters the report once cut it to
        let nest = document.createElement('p');
        nest.id = 'e-deep';
        nest.style.cssText = 'margin:0;color:#777;background:#fff';
        nest.textContent = 'edge-deep';
        for (let i = 0; i < 40; i++) {
          const wrap = document.createElement('div');
          wrap.append(nest);
          nest = wrap;
        }
        fx.prepend(nest);
      });
      await page.waitForTimeout(300);

      // ---- AA: what passes, what fails, what cannot be told --------------------------------
      await level('AA');
      const rootBefore = await frame.locator('#storybook-root').evaluate((el) => el.outerHTML);
      await check();
      const aa = await summaryOf();
      const rows = await rowsOf();
      const unknown = await unknownOf();
      out.data.summary = aa.text;
      const rowOf = (word) => rows.find((r) => r.label.includes(`"${word}`));
      const passes = ['edge-pass', 'edge-large', 'edge-bold', 'pass-behind-opaque', 'portal-pass'];
      const fails = [
        'fail-behind-opaque',
        'portal-fail',
        'portal-fixed-fail',
        'portal-bare-below',
        'edge-fail',
        'edge-almost',
        'edge-notlarge',
        'edge-notbold',
        'edge-semibold',
        'edge-bgfix',
        'edge-deep',
        'edge-below',
        'checked-fieldset',
        'contents-fail',
        'stripe-fail',
        'alpha-text',
        'alpha-layers',
        'alpha-deep',
        'syntax-mix',
        'syntax-oklch',
        'syntax-p3',
        'syntax-hsl',
        'syntax-fgmix',
        'hover-fx',
      ];
      const cannot = [
        ['cannot-gradient', 'an image or a gradient'],
        ['cannot-opacity', 'translucent'],
        ['cannot-blend', 'a blend mode or a filter'],
        ['cannot-filter', 'a blend mode or a filter'],
        ['cannot-clip', 'clipped background'],
        ['cannot-fill', 'fill color is not its color'],
        ['cannot-covered', 'drawn over or under'],
        // A text with no layer of its own, in a portal that is drawn over the story: the story's boxes
        // are under it, so what it sits on is not known
        ['cannot-portal-bare', 'drawn over or under'],
        ['cannot-behind', 'drawn over or under'],
        ['cannot-negz', 'drawn over or under'],
        ['cannot-pseudo', 'drawn over or under'],
        ['cannot-pseudo-passive', 'drawn over or under'],
        ['cannot-pseudo-opaque', 'drawn over or under'],
        ['cannot-nopointer', 'cannot be placed'],
        ['cannot-shadow', 'shadow tree'],
        ['cannot-outside', 'outside the box'],
        ['cannot-svg', 'SVG'],
      ];
      const exemptN = 4;
      for (const word of passes) expect(`${word} passes`, !rowOf(word));
      for (const word of fails) expect(`${word} fails`, rowOf(word) !== undefined);
      for (const word of [...passes, ...fails]) {
        expect(`${word} is not among the texts that cannot be told`, !unknown.some((u) => u.label.includes(word)));
      }
      for (const [word, why] of cannot) {
        const found = unknown.find((u) => u.label.includes(`"${word}`));
        expect(`${word} cannot be told`, found !== undefined, unknown.map((u) => u.label));
        expect(`${word}: because ${why}`, found?.reason.includes(why), found?.reason);
        expect(`${word} is not in the failing list`, !rowOf(word));
      }
      const skipped = ['skipped-visibility', 'skipped-none', 'skipped-hidden', 'skipped-sronly', 'exempt-'];
      for (const word of skipped) {
        expect(`${word}: not listed anywhere`, !rows.some((r) => r.label.includes(word)) && !unknown.some((u) => u.label.includes(word)));
      }
      // The counts: the story's own text passes
      const expectedScanned = 1 + passes.length + fails.length + cannot.length + exemptN;
      expect('scanned', aa.scanned === expectedScanned, { got: aa.scanned, expectedScanned });
      expect('pass', aa.pass === 1 + passes.length, aa);
      expect('fail', aa.fail === fails.length, aa);
      expect('cannot be told', aa.unknown === cannot.length, aa);
      expect('exempt', aa.exempt === exemptN, aa);
      expect('rows as many as failing', rows.length === fails.length, rows.length);

      // A text in a portal that has no layer of its own, with nothing under it, is read against the canvas
      expect('a bare text of a portal is read against the canvas', rowOf('portal-bare-below')?.bg === '#ffffff' && rowOf('portal-bare-below')?.fg === '#777777', rowOf('portal-bare-below'));

      // The numbers of the edges
      const e = (word) => rowOf(word);
      expect('#777777 on white is 4.47, needs 4.5', Math.abs(e('edge-fail')?.ratio - 4.478) < 0.011 && e('edge-fail')?.required === 4.5 && !e('edge-fail')?.large && e('edge-fail')?.fg === '#777777' && e('edge-fail')?.bg === '#ffffff', e('edge-fail'));
      // 4.497 is under the line, and is shown as 4.49: rounded it would read 4.50 and look as if it passed
      expect('4.497 fails and is shown cut, not rounded', e('edge-almost')?.ratio === 4.49 && e('edge-almost')?.required === 4.5, e('edge-almost'));
      expect('23.9px is not large', e('edge-notlarge')?.large === false && e('edge-notlarge')?.required === 4.5, e('edge-notlarge'));
      expect('18.65px bold is not large', e('edge-notbold')?.large === false && e('edge-notbold')?.required === 4.5, e('edge-notbold'));
      expect('18.66px at 600 is not bold', e('edge-semibold')?.large === false, e('edge-semibold'));
      // Alpha: the text over white, then the layers over white
      expect('translucent text is composited', e('alpha-text')?.fg === '#808080' && e('alpha-text')?.bg === '#ffffff' && Math.abs(e('alpha-text')?.ratio - 3.97) <= 0.011, e('alpha-text'));
      expect('translucent layer is composited', e('alpha-layers')?.bg === '#808080' && e('alpha-layers')?.fg === '#ffffff', e('alpha-layers'));
      expect('three layers are composited', e('alpha-deep')?.bg === '#c198cb', e('alpha-deep'));
      expect('a display: contents ancestor paints nothing, so the text is on white', e('contents-fail')?.bg === '#ffffff' && e('contents-fail')?.fg === '#ffffff', e('contents-fail'));
      expect('a stripe pseudo-element is a decoration, not a veil', e('stripe-fail')?.bg === '#ffffff', e('stripe-fail'));
      expect('a text in a disabled fieldset that is not a control is checked', e('checked-fieldset')?.bg === '#ffffff', e('checked-fieldset'));
      expect('the text color that is a color-mix is read', e('syntax-fgmix')?.fg === '#999999', e('syntax-fgmix'));
      // Every row: the ratio follows from its own colors and is under the line
      for (const row of rows) {
        const own = ratioOf(rgbOf(row.fg), rgbOf(row.bg));
        expect(`${row.label}: ratio follows from colors`, Math.abs(own - row.ratio) < 0.05, { own, row });
        expect(`${row.label}: under the line`, row.ratio < row.required, row);
      }

      // What was judged without a check that could be made is said, with a count
      // The oracle: the texts that are known to be failing or passing (an answer with a ratio) and that
      // lie outside the iframe's window
      const below = await frame.locator('body').evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('#storybook-root *, #p-bare-below')) {
          const own = [...el.childNodes].find((n) => n.nodeType === 3 && /\S/.test(n.nodeValue));
          if (!own) continue;
          // Texts that are not shown are not judged, so they are not counted
          if (getComputedStyle(el).visibility !== 'visible') continue;
          const range = document.createRange();
          range.selectNodeContents(own);
          const r = range.getClientRects()[0];
          if (!r || r.width === 0) continue;
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (r.left < 0 || r.top < 0 || x >= innerWidth || y >= innerHeight) out.push(own.nodeValue.trim().slice(0, 30));
        }
        return out;
      });
      const offscreenNote = await panel.getByLabel('Off screen').allInnerTexts();
      expect('the texts that were put below the fold are the ones there (the tail, and the bare text of a portal)', below.length === 2 && below.includes('edge-below') && below.includes('portal-bare-below'), below);
      expect('the panel counts the same texts as outside the visible part', offscreenNote.length === 1 && offscreenNote[0].startsWith('2 texts are outside'), offscreenNote);
      const onCanvas = await panel.getByLabel('On the canvas').allInnerTexts();
      expect('one text was judged on the canvas: the bare text of a portal, the others have a background of their own', onCanvas.length === 1 && onCanvas[0].startsWith('1 text is'), onCanvas);
      // The deep text: its row is there (its path is far over the 400 characters it was once cut to)
      expect('the deep text is listed', rowOf('edge-deep') !== undefined, rows.length);

      // The story's markup is as it was, and the outlines are one per row
      const rootAfter = await frame.locator('#storybook-root').evaluate((el) => el.outerHTML);
      expect("the check does not touch the story's markup", rootAfter === rootBefore);
      const boxes = await markBoxes();
      expect('one outline per failing text', boxes.length === rows.length, { boxes: boxes.length, rows: rows.length });
      const rects = await frame.locator('body').evaluate(
        (_, ids) =>
          ids.map((id) => {
            const r = document.getElementById(id).getBoundingClientRect();
            return { id, x: r.x, y: r.y, w: r.width, h: r.height };
          }),
        ['e-fail', 'a-deep', 'c-fgmix', 'p-fail', 'p-fixed'],
      );
      for (const r of rects) {
        expect(`an outline is on #${r.id}`, boxes.some((b) => Math.abs(b.x - r.x) <= 1 && Math.abs(b.y - r.y) <= 1 && Math.abs(b.w - r.w) <= 1 && Math.abs(b.h - r.h) <= 1), { r, boxes: boxes.length });
      }

      // ---- The colors that the browser has to read, against the pixels ---------------------
      await clear();
      const oracleIds = {
        'syntax-mix': 'c-mix',
        'syntax-oklch': 'c-oklch',
        'syntax-p3': 'c-p3',
        'syntax-hsl': 'c-hsl',
        'alpha-deep': 'a-deep',
        'alpha-layers': 'a-layers',
        'edge-fail': 'e-fail',
      };
      const words = Object.keys(oracleIds);
      const pixels = await pixelsOf(words.map((w) => oracleIds[w]));
      words.forEach((word, i) => {
        const shown = rgbOf(e(word).bg);
        expect(`${word}: the background is what is on the screen`, near(shown, pixels[i], 2), { shown: e(word).bg, seen: pixels[i] });
      });
      out.data.pixels = Object.fromEntries(words.map((w, i) => [w, { shown: e(w).bg, seen: pixels[i] }]));

      // ---- A canvas that lies (fingerprint protection adds noise to what it gives back) ---------
      // A color that has to go through the canvas must then be "cannot be told", not a wrong number
      await frame.locator('body').evaluate(() => {
        const proto = CanvasRenderingContext2D.prototype;
        window.__realGetImageData = proto.getImageData;
        proto.getImageData = function (...args) {
          const image = window.__realGetImageData.apply(this, args);
          image.data[0] = (image.data[0] + 3) % 256;
          return image;
        };
      });
      await check();
      const lyingRows = await rowsOf();
      const lyingUnknown = await unknownOf();
      for (const word of ['syntax-mix', 'syntax-oklch', 'syntax-p3', 'syntax-fgmix']) {
        expect(`a lying canvas: ${word} is not given a ratio`, !lyingRows.some((r) => r.label.includes(`"${word}`)));
        const found = lyingUnknown.find((u) => u.label.includes(`"${word}`));
        expect(`a lying canvas: ${word} cannot be told, because the color could not be read`, found?.reason.includes('could not be read'), found);
      }
      expect('a lying canvas: a plain color is read as before', lyingRows.some((r) => r.label.includes('"edge-fail')));
      await frame.locator('body').evaluate(() => {
        CanvasRenderingContext2D.prototype.getImageData = window.__realGetImageData;
      });

      // ---- Nothing is painted behind a text: the page's own canvas, which follows color-scheme ---
      // Every box above the text is made transparent, and the text takes a color that fails in both
      // schemes. Under a dark scheme the canvas is not white, and the pixel says what it is
      await frame.locator('#fx').evaluate((fx) => {
        const p = document.createElement('p');
        p.id = 'k-canvas';
        p.style.cssText = 'color:light-dark(#ddd,#222);margin:0;padding:0 4px;';
        p.textContent = 'canvas-text';
        fx.prepend(p);
        for (let el = fx.parentElement; el; el = el.parentElement) {
          el.style.setProperty('background', 'transparent', 'important');
          el.dataset.fxBare = '';
        }
      });
      const canvasSeen = {};
      for (const scheme of ['light', 'dark']) {
        await frame.locator('html').evaluate((html, value) => {
          html.style.colorScheme = value;
        }, scheme);
        await page.waitForTimeout(300);
        await check();
        const row = (await rowsOf()).find((r) => r.label.includes('"canvas-text'));
        expect(`${scheme}: the text on the canvas is listed`, row !== undefined);
        const [seen] = await pixelsOf(['k-canvas']);
        canvasSeen[scheme] = { shown: row?.bg, seen };
        expect(`${scheme}: the panel says a text was measured against the canvas`, (await panel.getByLabel('On the canvas').count()) === 1, await panel.getByLabel('On the canvas').count());
        expect(`${scheme}: the canvas color is what is on the screen`, row && near(rgbOf(row.bg), seen, 2), canvasSeen[scheme]);
        if (scheme === 'dark') expect('the dark canvas is not white (so this checks something)', seen.r < 80, seen);
        else expect('the light canvas is white', seen.r === 255 && seen.g === 255 && seen.b === 255, seen);
      }
      out.data.canvas = canvasSeen;
      await frame.locator('html').evaluate((html) => {
        html.style.colorScheme = '';
        for (const el of document.querySelectorAll('[data-fx-bare]')) {
          el.style.removeProperty('background');
          delete el.dataset.fxBare;
        }
        document.getElementById('k-canvas').remove();
      });
      await page.waitForTimeout(300);

      // ---- AAA: the line moves, and large text keeps its own ------------------------------
      await level('AAA');
      await check();
      const aaaRows = await rowsOf();
      const aaa = (word) => aaaRows.find((r) => r.label.includes(`"${word}`));
      expect('AAA: #767676 now fails, and needs 7', aaa('edge-pass')?.required === 7, aaa('edge-pass'));
      expect('AAA: 24px #777 fails and needs 4.5 (large)', aaa('edge-large')?.required === 4.5 && aaa('edge-large')?.large === true, aaa('edge-large'));
      expect('AAA: 18.66px bold needs 4.5 (large)', aaa('edge-bold')?.required === 4.5 && aaa('edge-bold')?.large === true, aaa('edge-bold'));
      await level('AA');

      // ---- A click on a row selects the text ----------------------------------------------
      await check();
      await panel.getByLabel('Failing texts').getByRole('button', { name: /"edge-fail"/ }).first().click();
      await page.waitForTimeout(500);
      const selectBox = await frame.locator('body').evaluate(() => {
        const box = [...document.querySelectorAll('[data-se-ui] > div')].find(
          (b) => b.style.border.includes('2px solid') && b.style.display === 'block',
        );
        const r = box?.getBoundingClientRect();
        const t = document.getElementById('e-fail').getBoundingClientRect();
        return r ? { dx: Math.abs(r.x - t.x), dy: Math.abs(r.y - t.y), dw: Math.abs(r.width - t.width) } : null;
      });
      expect('the row selects its text on the canvas', selectBox && selectBox.dx <= 1 && selectBox.dy <= 1 && selectBox.dw <= 1, selectBox);

      // The same for a text that a portal drew on the body, one that scrolls with the page and one that
      // does not: the outline of the selection is where the text is
      for (const [word, id] of [['portal-fail', 'p-fail'], ['portal-fixed-fail', 'p-fixed']]) {
        await panel.getByLabel('Failing texts').getByRole('button', { name: new RegExp(`"${word}"`) }).first().click();
        await page.waitForTimeout(500);
        const portalBox = await frame.locator('body').evaluate((_, id) => {
          const box = [...document.querySelectorAll('[data-se-ui] > div')].find(
            (b) => b.style.border.includes('2px solid') && b.style.display === 'block',
          );
          const r = box?.getBoundingClientRect();
          const t = document.getElementById(id).getBoundingClientRect();
          return r ? { dx: Math.abs(r.x - t.x), dy: Math.abs(r.y - t.y), dw: Math.abs(r.width - t.width) } : null;
        }, id);
        expect(`the row of ${word} selects it on the canvas`, portalBox && portalBox.dx <= 1 && portalBox.dy <= 1 && portalBox.dw <= 1, portalBox);
      }

      // The same for the deep one: a path that was cut would not find it
      await panel.getByLabel('Failing texts').getByRole('button', { name: /"edge-deep"/ }).first().click();
      await page.waitForTimeout(500);
      const deepBox = await frame.locator('body').evaluate(() => {
        const box = [...document.querySelectorAll('[data-se-ui] > div')].find(
          (b) => b.style.border.includes('2px solid') && b.style.display === 'block',
        );
        const r = box?.getBoundingClientRect();
        const t = document.getElementById('e-deep').getBoundingClientRect();
        let depth = 0;
        for (let el = document.getElementById('e-deep'); el && el.id !== 'storybook-root'; el = el.parentElement) depth++;
        return r ? { dx: Math.abs(r.x - t.x), dy: Math.abs(r.y - t.y), depth } : null;
      });
      expect('a text 40 levels deep is selected from its row', deepBox && deepBox.dx <= 1 && deepBox.dy <= 1 && deepBox.depth >= 40, deepBox);

      // ---- Suggestions: they pass, they are the colors the tokens have there, nearest first --
      // For a text that is nearly right (#777777 on white) only another text color can help: white
      // is the lightest background there is. For white on #aaa only another background can
      const valuesAt = (id, names) =>
        frame.locator('body').evaluate(
          (_, { id, names }) => {
            const el = document.getElementById(id);
            const canvas = document.createElement('canvas').getContext('2d', {
              willReadFrequently: true,
            });
            return names.map((name) => {
              const value = getComputedStyle(el).getPropertyValue(name).trim();
              canvas.clearRect(0, 0, 1, 1);
              canvas.fillStyle = '#000';
              canvas.fillStyle = value;
              canvas.fillRect(0, 0, 1, 1);
              const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
              return { name, value, r, g, b, a };
            });
          },
          { id, names },
        );
      const verifySuggestions = async (word, id) => {
        const row = (await rowsOf()).find((r) => r.label.includes(`"${word}`));
        const parsed = row.suggestions
          .map((text) =>
            /^(Text|Background) (--[\w-]+) · ([\d.]+):1$/.exec(text.trim().replace(/\s+/g, ' ')),
          )
          .filter(Boolean);
        expect(`${word}: every suggestion button reads as one`, parsed.length === row.suggestions.length, row.suggestions);
        const values = await valuesAt(id, parsed.map((m) => m[2]));
        const fg = rgbOf(row.fg);
        const bg = rgbOf(row.bg);
        const last = { Text: -1, Background: -1 };
        parsed.forEach((m, i) => {
          const v = values[i];
          const side = m[1];
          // A text can be given a translucent token (what it comes to over the background counts);
          // a background cannot
          expect(`${word}: ${m[2]}: only a text may be translucent`, side === 'Text' || v.a === 255, v);
          const alpha = v.a / 255;
          const color = side === 'Text'
            ? { r: v.r * alpha + bg.r * (1 - alpha), g: v.g * alpha + bg.g * (1 - alpha), b: v.b * alpha + bg.b * (1 - alpha) }
            : { r: v.r, g: v.g, b: v.b };
          const own = side === 'Text' ? ratioOf(color, bg) : ratioOf(fg, color);
          expect(`${word}: ${side} ${m[2]} passes (${own.toFixed(2)})`, own >= row.required, own);
          expect(`${word}: ${side} ${m[2]} shows the ratio it has`, Math.abs(own - Number(m[3])) < 0.02, { own, shown: m[3] });
          const from = side === 'Text' ? fg : bg;
          const distance = Math.hypot(color.r - from.r, color.g - from.g, color.b - from.b);
          expect(`${word}: ${m[2]} is not nearer than the one before it`, distance >= last[side] - 1e-9, { distance, before: last[side] });
          last[side] = distance;
        });
        return { row, parsed, values };
      };
      const fixText = await verifySuggestions('edge-fail', 'e-fail');
      const fixBg = await verifySuggestions('edge-bgfix', 'e-bgfix');
      out.data.suggestions = { text: fixText.row.suggestions, background: fixBg.row.suggestions };
      expect('a nearly-right text is given text colors', fixText.parsed.length > 0 && fixText.parsed.every((m) => m[1] === 'Text'), fixText.row.suggestions);
      const kind = (found, side) => found.parsed.filter((m) => m[1] === side).length;
      expect('white on #aaa is given both a darker text and a darker background', kind(fixBg, 'Text') > 0 && kind(fixBg, 'Background') > 0, fixBg.row.suggestions);
      expect('at most three of each kind', kind(fixText, 'Text') <= 3 && kind(fixBg, 'Text') <= 3 && kind(fixBg, 'Background') <= 3);

      // ---- Applying a suggestion: the page changes, the result is stale ---------------------
      const pick = fixText.parsed[0];
      const pickValue = fixText.values[0];
      await panel
        .getByLabel('Failing texts')
        .locator('li')
        .filter({ hasText: 'edge-fail' })
        .first()
        .getByRole('button', { name: new RegExp(`^Text ${pick[2]} `) })
        .click();
      await page.waitForTimeout(900);
      const now = await frame.locator('#e-fail').evaluate((el) => getComputedStyle(el).color);
      // Where the display is wide (the browser says `(color-gamut: p3)`) Radix's tokens are color(display-p3 ...) and not the
      // hex that the file gives, so there the token is held to its own computed value, read from a probe
      const wide = await frame.locator('body').evaluate(() => matchMedia('(color-gamut: p3)').matches);
      // The value a token has where the element is (a Radix token is declared on the theme element, not on the page)
      const tokenAs = (selector, name, property) =>
        frame.locator(selector).evaluate((element, [n, p]) => {
          const probe = document.createElement('span');
          probe.style.cssText = `${p}: var(${n}); position: fixed; top: 0; left: 0`;
          element.append(probe);
          const value = getComputedStyle(probe).getPropertyValue(p);
          probe.remove();
          return value;
        }, [name, property]);
      out.data.wide = wide;
      expect('the token is applied to the text', now === (wide ? await tokenAs('#e-fail', pick[2], 'color') : `rgb(${pickValue.r}, ${pickValue.g}, ${pickValue.b})`), { now, pick: pick[2], wide });
      expect('the result is stale after the page changed', await staleShown());
      expect('the outlines are gone', (await markBoxes()).length === 0);
      expect(
        'a stale suggestion cannot be applied',
        await panel.getByLabel('Failing texts').getByRole('button', { name: /^(Text|Background) --/ }).first().isDisabled(),
      );
      await check();
      const afterRows = await rowsOf();
      expect('the text that was given a token now passes', !afterRows.some((r) => r.label.includes('"edge-fail')), afterRows.length);
      expect('the others still fail', afterRows.length === fails.length - 1, afterRows.length);

      // A background token goes on the element that paints the background
      const bgIndex = fixBg.parsed.findIndex((m) => m[1] === 'Background');
      const bgPick = fixBg.parsed[bgIndex];
      const bgPickValue = fixBg.values[bgIndex];
      await panel
        .getByLabel('Failing texts')
        .locator('li')
        .filter({ hasText: 'edge-bgfix' })
        .first()
        .getByRole('button', { name: new RegExp(`^Background ${bgPick[2]} `) })
        .click();
      await page.waitForTimeout(900);
      const bgNow = await frame.locator('#e-bgfix').evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
      expect('the background token is applied to the background', bgNow[0] === (wide ? await tokenAs('#e-bgfix', bgPick[2], 'background-color') : `rgb(${bgPickValue.r}, ${bgPickValue.g}, ${bgPickValue.b})`) && bgNow[1] === 'rgb(255, 255, 255)', { bgNow, pick: bgPick[2], wide });
      await check();
      const afterBg = await rowsOf();
      expect('and the text on it passes', !afterBg.some((r) => r.label.includes('"edge-bgfix')) && afterBg.length === fails.length - 2, afterBg.length);

      // ---- Something the editor draws is not the page changing; the page changing is ---------
      await editMode(true);
      await check();
      const marksBefore = (await markBoxes()).length;
      const box = await frame.locator('#e-pass').boundingBox();
      await page.mouse.move(box.x + 5, box.y + 5);
      await page.waitForTimeout(500);
      await page.mouse.move(box.x + 60, box.y + 40);
      await page.waitForTimeout(600);
      expect("hovering (the editor's own marks) is not a change", !(await staleShown()) && (await markBoxes()).length === marksBefore, marksBefore);
      await frame.locator('#storybook-root').evaluate((root) => root.append(document.createElement('i')));
      await page.waitForTimeout(600);
      expect('a change of the page makes it stale', await staleShown());
      expect('and takes the outlines off', (await markBoxes()).length === 0);
      await frame.locator('#storybook-root > i').evaluate((el) => el.remove());

      // The window's size (a media query), the user's color scheme: a change with no change of the DOM
      await check();
      expect('a fresh check is not stale', !(await staleShown()));
      await page.setViewportSize({ width: 1300, height: 1200 });
      await page.waitForTimeout(800);
      expect('a resize of the window makes it stale', await staleShown());
      await page.setViewportSize({ width: 1440, height: 1200 });
      await page.waitForTimeout(500);
      await check();
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(800);
      expect('a change of the color scheme makes it stale', await staleShown());
      await page.emulateMedia({ colorScheme: null });
      await page.waitForTimeout(500);

      // ---- A forced :hover is what is checked -------------------------------------------------
      await check();
      expect('the hover text fails without the state', (await rowsOf()).some((r) => r.label.includes('"hover-fx')));
      await panel.getByLabel('Failing texts').getByRole('button', { name: /"hover-fx"/ }).first().click();
      await page.waitForTimeout(600);
      await panel.getByRole('button', { name: ':hover', exact: true }).click();
      await page.waitForTimeout(600);
      expect('forcing a state makes the result stale', await staleShown());
      await check();
      const forced = await rowsOf();
      expect('with :hover forced, that text passes (white on #333)', !forced.some((r) => r.label.includes('"hover-fx')), forced.map((r) => r.label));
      expect('and the others are what they were', forced.length === afterBg.length - 1, { forced: forced.length, before: afterBg.length });
      await panel.getByRole('button', { name: ':hover', exact: true }).click();
      await page.waitForTimeout(400);

      // ---- The outlines follow a scroll ---------------------------------------------------------
      await check();
      const beforeScroll = await markBoxes();
      await frame.locator('body').evaluate(() => window.scrollTo(0, 40));
      await page.waitForTimeout(500);
      const afterScroll = await markBoxes();
      // The one on a fixed text stays where the text is, which is not where the page moved to
      const fixedAt = await frame.locator('body').evaluate(() => {
        const r = document.getElementById('p-fixed').getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      });
      const atFixed = (b) => Math.abs(b.x - fixedAt.x) <= 1 && Math.abs(b.y - fixedAt.y) <= 1 && Math.abs(b.w - fixedAt.w) <= 1 && Math.abs(b.h - fixedAt.h) <= 1;
      const fixedBefore = beforeScroll.filter(atFixed).length;
      const moved =
        beforeScroll.length > 0 &&
        afterScroll.length === beforeScroll.length &&
        beforeScroll.every((b, i) => (atFixed(b) ? atFixed(afterScroll[i]) : Math.abs(b.y - afterScroll[i].y - 40) <= 1));
      expect('the outlines move with the page when it scrolls, and the one of a fixed text does not', moved && fixedBefore === 1, { b: beforeScroll[0], a: afterScroll[0], fixedBefore });
      await frame.locator('body').evaluate(() => window.scrollTo(0, 0));

      // A portal that closes is a change of the page: the result is stale and the outlines are gone
      await check();
      expect('there are outlines before the portal closes', (await markBoxes()).length > 0);
      await frame.locator('body').evaluate(() => {
        document.getElementById('fx-portal').remove();
        document.getElementById('fx-portal-fixed').remove();
      });
      await page.waitForTimeout(600);
      expect('the result is stale when a portal closes', await staleShown());
      expect('and the outlines are gone', (await markBoxes()).length === 0);

      // ---- Clear, and leaving the story ---------------------------------------------------------
      await clear();
      expect('Clear takes the outlines off', (await markBoxes()).length === 0);
      await check();
      expect('there are outlines again', (await markBoxes()).length > 0);
      const solid = page.locator('[data-item-id="radix-button--solid"]');
      if (!(await solid.count())) await page.locator('[data-item-id="radix-button"]').click();
      await solid.first().click();
      await page.waitForTimeout(2500);
      expect('a story switch takes the outlines off', (await markBoxes()).length === 0);

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
