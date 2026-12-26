// Themes (M8, `themeMatrix`), part 1. Needs the fixture story in the Radix example, and removes
// nothing itself:
//   cp e2e/fixtures/ThemeTemp.stories.tsx examples/radix-themes/src/screens/   (then wait ~10 s)
//   ... run this flow (port 6007) ...
//   rm examples/radix-themes/src/screens/ThemeTemp.stories.tsx
// The view shows a story side by side in the page's own look and in each theme the style sheets
// define. Checked here: the themes it lists against a second reading of the style sheets (names,
// counts, and what is left out: a `data-state` palette, a class that sets one property, a class
// that does not name a look, names inside `:not()` or `:is()`, after a combinator or a tag, with a
// pseudo-class or in a compound, the rules that wait for the system's color scheme); each
// frame really has its theme (computed colors of the fixture, `color-scheme`, the Radix wrapper
// swapped from `light` to `dark`, an attribute on <html>, a color scheme and a brand on one page
// kept apart); the theme stays on when the story puts its own back, and a story that fights is
// given up on after a cap; each frame says whether it differs from the page's own look; the
// story's own preview is not touched; the picks, width, height and scale. Writes no file.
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
      const story = 'screens-themetemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tm-attr').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);

      const dialog = page.getByRole('dialog', { name: 'Themes' });
      const toolButton = page.getByRole('button', { name: 'Show the story in every theme' });
      const openView = async () => {
        await toolButton.click();
        await dialog.waitFor({ timeout: 10000 });
        await dialog.getByLabel('Style sheet themes').waitFor();
        await page.waitForFunction(() => !document.body.innerText.includes('Reading the themes'), null, {
          timeout: 15000,
        });
      };
      const closeView = async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
      };
      const listed = () =>
        dialog
          .getByRole('group', { name: 'Themes found' })
          .getByRole('button')
          .evaluateAll((els) =>
            els.map((el) => {
              const m = /^(.*) · (\d+) rules?$/.exec(el.textContent ?? '');
              return { name: m?.[1] ?? el.textContent, count: Number(m?.[2]), on: el.getAttribute('aria-pressed') };
            }),
          );
      const titles = () => dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      const statuses = () =>
        dialog.locator('[title]').evaluateAll((els) =>
          Object.fromEntries(
            els
              .map((el) => el.getAttribute('title') ?? '')
              .filter((t) => t.includes(': '))
              .map((t) => {
                const i = t.lastIndexOf(': ');
                return [t.slice(0, i), t.slice(i + 2)];
              }),
          ),
        );
      const inFrame = async (label, fn, arg) => {
        const all = await titles();
        const index = all.indexOf(`${story} in ${label}`);
        if (index < 0) throw new Error(`no frame for ${label}: ${JSON.stringify(all)}`);
        const handle = await dialog.locator('iframe').nth(index).elementHandle();
        return (await handle.contentFrame()).evaluate(fn, arg);
      };
      const look = () => {
        const s = (id) => getComputedStyle(document.getElementById(id));
        const radix = document.querySelector('.radix-themes');
        return {
          attrBg: s('tm-attr').backgroundColor,
          attrFg: s('tm-attr').color,
          attrEdge: s('tm-attr').borderTopColor,
          classBg: s('tm-class').backgroundColor,
          classFg: s('tm-class').color,
          bodyBg: s('tm-body').backgroundColor,
          bodyClass: document.body.className,
          lateBg: document.getElementById('tm-late') ? s('tm-late').backgroundColor : null,
          lateWrapClass: document.getElementById('tm-late-wrap')?.className ?? null,
          scheme: getComputedStyle(document.documentElement).colorScheme,
          htmlTheme: document.documentElement.getAttribute('data-theme'),
          htmlMode: document.documentElement.getAttribute('data-color-mode'),
          wrapMode: document.getElementById('tm-wrap').getAttribute('data-color-mode'),
          htmlClass: document.documentElement.className,
          radixClass: radix?.className ?? null,
          wrapClass: document.getElementById('tm-wrap').className,
        };
      };

      // ---- The main preview, before --------------------------------------------------------------
      const snapshot = () =>
        frame.locator('html').evaluate(() => ({
          root: document.getElementById('storybook-root').outerHTML,
          theme: document.documentElement.getAttribute('data-theme'),
          htmlClass: document.documentElement.className,
          htmlStyle: document.documentElement.getAttribute('style'),
        }));
      const before = await snapshot();
      expect('the main preview holds the fixture\'s own value', before.theme === 'light', before.theme);

      // ---- 1. The themes, against a second reading of the style sheets ----------------------------
      await openView();
      const names = await listed();
      out.data.listed = names.map((n) => `${n.name}:${n.count}`);
      const expected = [
        '.dark', '.light', '.theme-ink', '.theme-paper', 'body.theme-body', 'html[data-theme="night"]', ':root[data-color-mode="same"]',
      ];
      expect('exactly the themes of the style sheets are listed', JSON.stringify(names.map((n) => n.name).sort()) === JSON.stringify([...expected].sort()), names.map((n) => n.name));
      for (const bad of ['[data-state="open"]', '.theme-lonely', '.theme-hidden', '.theme-nested', '.theme-ink-alias', '.theme-hover', '.theme-compound', '.theme-tag', '.theme-is', '.card-surface', '.theme-media']) {
        expect(`${bad} is not listed`, !names.some((n) => n.name === bad), names.map((n) => n.name));
      }
      expect('all of them are picked, within the cap', names.every((n) => n.on === 'true'), names);
      expect('the cap is reached and the view says so', (await dialog.getByText('At most 8 frames at once').count()) === 1);
      const second = await frame.locator('body').evaluate((_, wanted) => {
        const found = {};
        let prefers = 0;
        const first = (selectorText) => {
          for (const part of selectorText.split(',')) {
            const t = part.trim();
            const a = /^(html|body|:root)?\[(data-[\w-]+)=["']?([\w-]+)["']?\]$/.exec(t);
            if (a) return `${a[1] ?? ''}[${a[2]}="${a[3]}"]`;
            const c = /^(html|body|:root)?\.([\w-]+)$/.exec(t);
            if (c) return `${c[1] ?? ''}.${c[2]}`;
          }
          return null;
        };
        const looks = (style) => {
          let custom = 0;
          for (const name of style) {
            if (name === 'color-scheme') return true;
            if (name.startsWith('--')) custom++;
          }
          return custom >= 3;
        };
        const walk = (rules, inPrefers) => {
          for (const rule of rules) {
            if (rule.selectorText !== undefined) {
              if (inPrefers) {
                prefers++;
                continue;
              }
              const key = first(rule.selectorText);
              if (key && wanted.includes(key) && looks(rule.style)) found[key] = (found[key] ?? 0) + 1;
            } else if (rule.cssRules) {
              walk(rule.cssRules, inPrefers || (rule.media && /prefers-color-scheme/.test(rule.media.mediaText)));
            }
          }
        };
        for (const sheet of document.styleSheets) {
          try {
            walk(sheet.cssRules, false);
          } catch {}
        }
        return { found, prefers };
      }, expected);
      for (const n of names) {
        expect(`${n.name}: the count is the sheets' own`, second.found[n.name] === n.count, { listed: n.count, second: second.found[n.name] });
      }
      const prefersNote = /(\d+) rules? waits? for the system's color scheme/.exec(await dialog.getByLabel('Style sheet themes').innerText());
      expect('the rules that wait for the system\'s color scheme are counted, not listed', Number(prefersNote?.[1]) === second.prefers && second.prefers === 2, { note: prefersNote?.[0], second: second.prefers });

      // ---- 2. The frames: one per theme, and the page's own first ------------------------------------
      await page.waitForTimeout(4500);
      const all = await titles();
      expect('a frame for the page\'s own look and one per theme', all.length === 8, all);
      expect('the page\'s own is first', all[0] === `${story} in Default`, all[0]);
      const base = await inFrame('Default', look);
      out.data.base = base;
      expect('the default frame is the page as it loads', base.attrBg === 'rgb(255, 255, 255)' && base.classBg === 'rgb(240, 225, 190)' && base.bodyBg === 'rgb(255, 255, 255)' && base.lateBg === 'rgb(240, 225, 190)' && base.htmlTheme === 'light' && /\blight\b/.test(base.radixClass) && !/theme-/.test(base.bodyClass), base);

      const night = await inFrame('html[data-theme="night"]', look);
      expect('night: the attribute theme colors its box', night.attrBg === 'rgb(10, 10, 40)' && night.attrFg === 'rgb(240, 240, 240)' && night.attrEdge === 'rgb(1, 2, 3)', night);
      expect('night: it is on <html>, in spite of the story setting its own value after a moment', night.htmlTheme === 'night', night.htmlTheme);
      expect('night: color-scheme follows', night.scheme === 'dark', night.scheme);
      expect('night: the class theme\'s box is as it was', night.classBg === base.classBg && night.wrapClass === base.wrapClass, night);
      expect('night: the Radix wrapper is as it was', night.radixClass === base.radixClass, night.radixClass);
      expect('night: nothing else is colored by it', night.bodyBg === base.bodyBg && night.lateBg === base.lateBg, night);

      const ink = await inFrame('.theme-ink', look);
      expect('ink: the class theme colors its box', ink.classBg === 'rgb(5, 5, 5)' && ink.classFg === 'rgb(250, 250, 200)', ink);
      expect('ink: the wrapper that held theme-paper holds theme-ink instead', /\btheme-ink\b/.test(ink.wrapClass) && !/\btheme-paper\b/.test(ink.wrapClass), ink.wrapClass);
      expect('ink: the color scheme is not touched (Radix still holds light, not dark)', ink.radixClass === base.radixClass && /\blight\b/.test(ink.radixClass), ink.radixClass);
      expect('ink: the attribute theme\'s box is as it was', ink.attrBg === base.attrBg && ink.htmlTheme === 'light', ink);
      expect('ink: a holder that came in after the first render is switched too', ink.lateBg === 'rgb(5, 5, 5)' && /\btheme-ink\b/.test(ink.lateWrapClass ?? '') && !/\btheme-paper\b/.test(ink.lateWrapClass ?? ''), { bg: ink.lateBg, cls: ink.lateWrapClass });
      expect('ink: <body> is not given a class, as the rule is not written for it', ink.bodyClass === base.bodyClass && ink.bodyBg === base.bodyBg, ink.bodyClass);

      const bodyTheme = await inFrame('body.theme-body', look);
      expect('body: a theme written for <body> goes on <body> and colors its box', /\btheme-body\b/.test(bodyTheme.bodyClass) && bodyTheme.bodyBg === 'rgb(11, 22, 33)', bodyTheme);
      expect('body: not on <html>, and not in place of the wrapper\'s own class', !/theme-/.test(bodyTheme.htmlClass) && bodyTheme.wrapClass === base.wrapClass && bodyTheme.classBg === base.classBg, bodyTheme);

      const dark = await inFrame('.dark', look);
      expect('dark: nothing was put on <body> or the late holder', dark.bodyClass === base.bodyClass && dark.lateWrapClass === base.lateWrapClass, dark);
      expect('dark: the Radix wrapper holds dark and no longer light', /\bdark\b/.test(dark.radixClass) && !/\blight\b/.test(dark.radixClass), dark.radixClass);
      expect('dark: <html> got no class of its own (the wrapper that held light took it)', !/\bdark\b/.test(dark.htmlClass), dark.htmlClass);
      expect('dark: the brand class is not swapped for it', dark.wrapClass === base.wrapClass && dark.classBg === base.classBg, dark);
      const darkScheme = await inFrame('.dark', () => getComputedStyle(document.querySelector('.radix-themes')).colorScheme);
      expect('dark: the wrapper\'s color-scheme is dark', darkScheme === 'dark', darkScheme);

      const sameTheme = await inFrame(':root[data-color-mode="same"]', look);
      expect('same: a theme written for :root goes on <html>, and the wrapper that holds the attribute keeps its own value', sameTheme.htmlMode === 'same' && sameTheme.wrapMode === 'plain' && base.htmlMode === null && base.wrapMode === 'plain', { html: sameTheme.htmlMode, wrap: sameTheme.wrapMode, base: [base.htmlMode, base.wrapMode] });
      for (const label of ['.light', '.theme-paper', ':root[data-color-mode="same"]']) {
        const same = await inFrame(label, look);
        const colors = (x) => JSON.stringify([x.attrBg, x.attrFg, x.attrEdge, x.classBg, x.classFg, x.bodyBg, x.lateBg, x.scheme, x.wrapClass, x.radixClass]);
        expect(`${label}: it is the page's own look, so the frame is too`, colors(same) === colors(base), same);
      }

      // ---- 3. Each frame says whether it differs ------------------------------------------------------------
      const said = await statuses();
      out.data.said = said;
      expect('the default says what it is', said.Default === 'The page as it loads', said.Default);
      for (const label of ['html[data-theme="night"]', '.dark', '.theme-ink', 'body.theme-body']) {
        expect(`${label}: says it differs`, said[label] === 'Differs from the default', said[label]);
      }
      for (const label of ['.light', '.theme-paper', ':root[data-color-mode="same"]']) {
        expect(`${label}: says there is no visible change`, said[label] === 'No visible change from the default', said[label]);
      }

      // ---- 4. The theme stays when the story puts its own back ------------------------------------------------
      await inFrame('html[data-theme="night"]', () => {
        document.documentElement.setAttribute('data-theme', 'light');
      });
      await page.waitForTimeout(500);
      expect('night: a value set from outside is put back', (await inFrame('html[data-theme="night"]', look)).htmlTheme === 'night');
      await inFrame('.theme-ink', () => {
        const wrap = document.getElementById('tm-wrap');
        wrap.classList.remove('theme-ink');
        wrap.classList.add('theme-paper');
      });
      await page.waitForTimeout(500);
      expect('ink: a class taken off by the story is put back', /\btheme-ink\b/.test((await inFrame('.theme-ink', look)).wrapClass) && !/\btheme-paper\b/.test((await inFrame('.theme-ink', look)).wrapClass));

      // ---- 5. A story that fights is given up on ----------------------------------------------------------------
      await inFrame(':root[data-color-mode="same"]', () => {
        window.__calls = 0;
        const original = Element.prototype.setAttribute;
        Element.prototype.setAttribute = function (name, value) {
          if (name === 'data-color-mode' && this === document.documentElement && value === 'same') window.__calls++;
          return original.call(this, name, value);
        };
        new MutationObserver(() => {
          if (document.documentElement.getAttribute('data-color-mode') !== 'plain') original.call(document.documentElement, 'data-color-mode', 'plain');
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
        original.call(document.documentElement, 'data-color-mode', 'plain');
      });
      await page.waitForTimeout(2500);
      const calls = await inFrame(':root[data-color-mode="same"]', () => window.__calls);
      expect('a story that always puts its own value back is fought a bounded number of times', calls > 1 && calls <= 210, calls);
      expect('and the page is still responsive', (await inFrame('Default', () => 1 + 1)) === 2);

      // ---- 6. The story's own preview is not touched -----------------------------------------------------------------
      const during = await snapshot();
      expect('the main preview is as it was, with the view open', JSON.stringify(during) === JSON.stringify(before), { before: before.theme, during: during.theme });

      // ---- 7. The picks --------------------------------------------------------------------------------------------------
      await dialog.getByRole('button', { name: 'Theme .theme-ink', exact: true }).click();
      await page.waitForTimeout(400);
      let now = await titles();
      expect('a theme taken off the list loses its frame', now.length === 7 && !now.some((t) => t.endsWith('.theme-ink')), now);
      expect('its button says it is off', (await listed()).find((n) => n.name === '.theme-ink')?.on === 'false');
      await dialog.getByRole('button', { name: 'Theme .theme-ink', exact: true }).click();
      await page.waitForTimeout(400);
      now = await titles();
      expect('and gets it back', now.length === 8 && now.some((t) => t.endsWith('.theme-ink')), now);
      await page.waitForTimeout(3500);
      expect('the frame that came back has its theme', (await inFrame('.theme-ink', look)).classBg === 'rgb(5, 5, 5)');

      // ---- 8. Width, height, scale ------------------------------------------------------------------------------------------
      const geometry = () =>
        dialog.locator('iframe').evaluateAll((els) =>
          els.map((el) => ({ w: Number.parseInt(el.style.width, 10), h: Number.parseInt(el.style.height, 10), scale: Number((/scale\(([\d.]+)\)/.exec(el.style.transform) ?? [])[1]) })),
        );
      await dialog.getByLabel('Width').selectOption('320');
      await dialog.getByLabel('Height').selectOption('600');
      await dialog.getByLabel('Scale').selectOption('0.5');
      await page.waitForTimeout(600);
      const g = await geometry();
      expect('every frame has the width, the height and the scale picked', g.length === 8 && g.every((x) => x.w === 320 && x.h === 600 && x.scale === 0.5), g);
      await dialog.getByLabel('Scale').selectOption('fit');
      await dialog.getByLabel('Height').selectOption('fit');
      await page.waitForTimeout(600);
      const fit = await geometry();
      const boxes = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { r: r.right, b: r.bottom }; }));
      expect('fit keeps every frame inside the window', boxes.every((b) => b.r <= 1440 && b.b <= 1000) && fit.every((x) => x.scale > 0 && x.scale <= 1), { fit: fit[0], boxes: boxes.slice(0, 2) });

      // ---- 9. Close: the story is as it was -------------------------------------------------------------------------------------
      await closeView();
      expect('its frames go', (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());
      await page.waitForTimeout(1500);
      const after = await snapshot();
      expect('the main preview is as it was after the view is closed', JSON.stringify(after) === JSON.stringify(before), { before: before.theme, after: after.theme });
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
