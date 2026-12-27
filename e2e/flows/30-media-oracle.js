// Media emulation (M8, `mediaEmulation`), part 2: does the emulation do what the browser's own
// emulation does? The browser is the oracle, not the addon: Playwright's `emulateMedia` sets the
// real preference (what DevTools' "Emulate CSS media feature" does), and the computed style of every
// element, with its ::before and ::after, under that must be the same text as under the addon's
// emulation with the browser's own preference left alone.
//
// Both directions are run. The addon switching a rule on is half of it: with the browser really
// dark, the addon asks for light, and the page must be what the plain light page is (an emulation
// that can only switch rules on would pass the first and fail this). A control with teeth: the
// emulated page must differ from the page as it is (or an oracle that sees nothing passes everything).
//
// What the emulation does not reach is run, not recalled: for each of `light-dark()`, script that
// calls `matchMedia`, a `<picture>`'s `<source media>`, a style sheet in a shadow root, a rule in a style
// sheet from another origin and the colors of forced colors, the browser's own emulation gives another
// answer than the addon's, and the flow says which. Forced colors are compared only on the elements
// that keep the author's colors (`forced-color-adjust: none`), because the browser also forces a palette.
//
// Port 6007; the fixture is copied into examples/radix-themes/src/screens/ for the run. Writes no file.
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
      await page.setViewportSize({ width: 1440, height: 1000 });

      const open = async (story, anchor) => {
        await page.emulateMedia({ colorScheme: null, reducedMotion: null, forcedColors: null });
        await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(anchor).first().waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
        await frame.locator('body').evaluate(() => {
          const props = [...getComputedStyle(document.documentElement)].filter((p) => !p.startsWith('--'));
          /** The computed style of the elements that match `scope` (or all but the editor's own), as text */
          window.__snap = (scope, only) => {
            const names = only ?? props;
            const elements = scope
              ? [...document.querySelectorAll(scope)]
              : [...document.body.querySelectorAll('*')].filter((el) => !el.closest('[data-se-ui]') && !el.closest('[data-gap]'));
            const parts = [];
            for (const el of elements) {
              for (const pseudo of [null, '::before', '::after']) {
                const cs = getComputedStyle(el, pseudo);
                let text = `${el.tagName}.${el.className}${pseudo ?? ''}|`;
                for (const p of names) text += `${p}:${cs.getPropertyValue(p)};`;
                parts.push(text);
              }
            }
            return parts;
          };
          window.__props = props.length;
        });
      };
      /** Asks the addon for an emulation (as the panel does) and waits for its answer */
      const addon = (emulation) =>
        page.evaluate(
          (emulation) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const on = (message) => {
                channel.off('story-editor/media-applied', on);
                resolve(message);
              };
              channel.on('story-editor/media-applied', on);
              channel.emit('story-editor/set-media', emulation);
            }),
          emulation,
        );
      const settle = () => page.waitForTimeout(500);
      const snap = (scope, only) => frame.locator('body').evaluate((_, [scope, only]) => window.__snap(scope, only), [scope, only]);
      const reset = async () => {
        await page.emulateMedia({ colorScheme: null, reducedMotion: null, forcedColors: null });
        await addon({});
        await settle();
      };
      /** The properties that differ between two snapshots, by element */
      const diff = (a, b) => {
        if (a.length !== b.length) return [`sizes ${a.length} and ${b.length}`];
        const rows = [];
        for (let i = 0; i < a.length && rows.length < 5; i++) {
          if (a[i] === b[i]) continue;
          const [name, x] = a[i].split('|');
          const y = b[i].split('|')[1];
          const px = x.split(';');
          const py = y.split(';');
          rows.push(`${name}: ${px.filter((p, k) => p !== py[k]).slice(0, 3).join(' / ')} vs ${py.filter((p, k) => p !== px[k]).slice(0, 3).join(' / ')}`);
        }
        return rows;
      };
      const differing = (a, b) => a.length !== b.length || a.some((text, i) => text !== b[i]);

      // The browser's forced colors also change the color scheme and the font variants of every element, which
      // the emulation does not reach (said in the panel); what is compared is what the author's rules decide
      const FORCED_PROPS = ['color', 'background-color', 'outline-style', 'outline-width', 'outline-color', 'border-top-color', 'opacity', 'forced-color-adjust'];
      // The cases: what the browser is asked for, and what the addon is asked for to get the same page
      const CASES = [
        { name: 'dark', real: { colorScheme: 'dark' }, ours: { scheme: 'dark' }, opposite: { real: { colorScheme: 'dark' }, ours: { scheme: 'light' } } },
        { name: 'reduce', real: { reducedMotion: 'reduce' }, ours: { motion: 'reduce' }, opposite: { real: { reducedMotion: 'reduce' }, ours: { motion: 'no-preference' } } },
        { name: 'dark and reduce', real: { colorScheme: 'dark', reducedMotion: 'reduce' }, ours: { scheme: 'dark', motion: 'reduce' }, opposite: { real: { colorScheme: 'dark', reducedMotion: 'reduce' }, ours: { scheme: 'light', motion: 'no-preference' } } },
        { name: 'forced colors', real: { forcedColors: 'active' }, ours: { forced: 'active' }, scope: '.md-f1, .md-f2, .md-f3', only: FORCED_PROPS, opposite: { real: { forcedColors: 'active' }, ours: { forced: 'none' } }, fixtureOnly: true },
      ];

      const run = async (story, anchor, label, fixture) => {
        await open(story, anchor);
        for (const c of CASES) {
          if (c.fixtureOnly && !fixture) continue;
          await reset();
          const plain = await snap(c.scope, c.only);
          expect(`${label}: ${c.name}: control, the page is the same twice`, !differing(plain, await snap(c.scope, c.only)));

          // The browser's own emulation
          await page.emulateMedia(c.real);
          await settle();
          const real = await snap(c.scope, c.only);
          const realMatches = await frame.locator('body').evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, matchMedia('(prefers-reduced-motion: reduce)').matches, matchMedia('(forced-colors: active)').matches]);
          await reset();

          // The addon's, on the browser's own preferences
          await addon(c.ours);
          await settle();
          const ours = await snap(c.scope, c.only);
          const oursMatches = await frame.locator('body').evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, matchMedia('(prefers-reduced-motion: reduce)').matches, matchMedia('(forced-colors: active)').matches]);
          expect(`${label}: ${c.name}: the same computed style as the browser's own emulation`, !differing(real, ours), diff(real, ours));
          if (fixture) {
            expect(`${label}: ${c.name}: control with teeth, the emulated page is not the page as it is (${real.length} rows)`, differing(plain, ours) && differing(plain, real));
            // script that asks the browser is not answered: `matchMedia` has the browser's value
            expect(`${label}: ${c.name}: matchMedia is the browser's, not the emulation's`, JSON.stringify(oursMatches) === JSON.stringify([false, false, false]) && JSON.stringify(realMatches) !== JSON.stringify([false, false, false]), { real: realMatches, ours: oursMatches });
          }
          await reset();

          // The other way: the browser asks for it, the addon for the opposite; the page is the plain one
          await page.emulateMedia(c.opposite.real);
          await addon(c.opposite.ours);
          await settle();
          const against = await snap(c.scope, c.only);
          expect(`${label}: ${c.name}: asked the opposite of what the browser has, the page is the plain one`, !differing(plain, against), diff(plain, against));
          await reset();
          out.data[`${label} ${c.name}`] = { rows: real.length, changesUnderTheBrowser: differing(plain, real), props: c.only ? c.only.length : await frame.locator('body').evaluate(() => window.__props) };
        }
      };

      // ---- The fixture: every form, and what the emulation does not reach ----
      await run('screens-mediatemp--default', '#md-stage', 'fixture', true);

      // What the emulation does not reach: the browser's own emulation gives another answer
      const gap = async (label, real, ours, read, differs) => {
        await reset();
        const before = await frame.locator('body').evaluate(read);
        await page.emulateMedia(real);
        await settle();
        const byBrowser = await frame.locator('body').evaluate(read);
        await reset();
        await addon(ours);
        await settle();
        const byAddon = await frame.locator('body').evaluate(read);
        await reset();
        expect(`not emulated: ${label}: the browser's emulation changes it`, JSON.stringify(byBrowser) !== JSON.stringify(before), { before, byBrowser });
        expect(`not emulated: ${label}: and the addon's does not (it stays what the page has)`, JSON.stringify(byAddon) === JSON.stringify(before), { before, byAddon });
        out.data[`gap ${label}`] = { before, byBrowser, byAddon };
        void differs;
      };
      await gap('light-dark() and color-scheme', { colorScheme: 'dark' }, { scheme: 'dark' }, () => getComputedStyle(document.querySelector('.md-ld')).color);
      await gap('script that calls matchMedia', { colorScheme: 'dark' }, { scheme: 'dark' }, () => document.querySelector('.md-js').dataset.scheme);
      await gap('a picture\'s source media', { colorScheme: 'dark' }, { scheme: 'dark' }, () => document.querySelector('.md-pic img').currentSrc.slice(-12));
      await gap('a style sheet in a shadow root', { colorScheme: 'dark' }, { scheme: 'dark' }, () => getComputedStyle(document.querySelector('.md-shadow').shadowRoot.querySelector('span')).color);
      await gap('a rule in a sheet from another origin', { colorScheme: 'dark', reducedMotion: 'reduce' }, { scheme: 'dark', motion: 'reduce' }, () => getComputedStyle(document.querySelector('.md-cross2')).color);
      await gap('the colors that forced colors makes the browser use', { forcedColors: 'active' }, { forced: 'active' }, () => getComputedStyle(document.querySelector('.md-plain')).color);

      // ---- Real stories: the same, where the page asks anything at all ----
      for (const [story, anchor] of [
        ['radix-button--solid', '#storybook-root *'],
        ['radix-card--default', '#storybook-root *'],
        ['radix-callout-root--default', '#storybook-root *'],
        ['screens-welcome--default', '#storybook-root *'],
      ]) {
        await run(story, anchor, story, false);
      }

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
