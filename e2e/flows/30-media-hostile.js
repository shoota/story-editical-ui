// Media emulation (M8, `mediaEmulation`), part 5: both ends of the channel are page code, so each reads
// what it is sent as data. The preview is sent forged requests (an object with `__proto__`, text in
// another case, arrays, a very large object, things that are not objects at all): only the values the
// emulation knows are taken, and the answer says what is in force. The manager is sent forged
// answers (the preview's own emit is wrapped, so the manager gets the forged one): a report with
// an emulation that holds markup, counts that are not counts (negative, fractional, text, over a
// million), a missing field, a `real` that is not a preference, a report that is not an object;
// the panel rebuilds what it can and keeps what it had for the rest, nothing runs, and nothing is
// fetched. A well-formed report that nobody asked for changes the display and nothing else (story
// code can say what the panel shows, as it can say anything on the channel, but it does not change
// the page, and the next click builds on what the manager itself asked for, not on what was shown:
// what the preview applied is read back from the style sheets). Port 6007; the fixture is
// copied into examples/radix-themes/src/screens/. Writes no file.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      const requests = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      page.on('request', (r) => /127\.0\.0\.1:9\b/.test(r.url()) && requests.push(r.url().slice(0, 100)));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const story = 'screens-mediatemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#md-stage').waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Media', exact: true }) });
      const pressed = async (name, button) => (await section.getByRole('group', { name }).getByRole('button', typeof button === 'string' ? { name: button, exact: true } : { name: button }).getAttribute('aria-pressed')) === 'true';
      const color = (selector) => frame.locator(selector).evaluate((el) => getComputedStyle(el).color);
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });
      /** Sends a request to the preview as any script could, and says what the preview answered */
      const send = (payload, raw) =>
        page.evaluate(
          ([payload, raw]) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const body = raw ? JSON.parse(payload) : payload;
              const timer = setTimeout(() => {
                channel.off('story-editor/media-applied', on);
                resolve('no answer');
              }, 4000);
              const on = (message) => {
                clearTimeout(timer);
                channel.off('story-editor/media-applied', on);
                resolve(message);
              };
              channel.on('story-editor/media-applied', on);
              channel.emit('story-editor/set-media', body);
            }),
          [payload, raw],
        );
      /** What the preview answers the manager with, instead of the real answer; `'drop'` says nothing */
      const forge = (source) =>
        frame.locator('body').evaluate((_, body) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__forgeSource = body;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/media-applied' && window.__forgeSource) {
                if (window.__forgeSource === 'drop') return undefined;
                const make = new Function('real', `return (${window.__forgeSource})`);
                return window.__origEmit(name, make(args[0]));
              }
              return window.__origEmit(name, ...args);
            };
          }
        }, source);
      const unforge = () => frame.locator('body').evaluate(() => { window.__forgeSource = undefined; });
      const emulated = () => section.getByLabel('Emulated').innerText().catch(() => '');
      const click = async (group, name) => {
        await section.getByRole('group', { name: group }).getByRole('button', { name, exact: true }).click();
        await page.waitForTimeout(900);
      };
      const text = () => section.innerText();
      const markup = () => section.locator('img, iframe, script, link, svg').count();

      // ---- 1. Requests to the preview are read as data ----
      const cases = [
        ['an object with a `__proto__` that holds a value', '{"__proto__":{"scheme":"dark"}}', {}],
        ['an object with a `constructor` key', '{"constructor":{"scheme":"dark"},"toString":"x"}', {}],
        ['text in another case', '{"scheme":"DARK","motion":"Reduce"}', {}],
        ['a value of another feature', '{"scheme":"reduce","motion":"dark","forced":"light"}', {}],
        ['a list as a value', '{"scheme":["dark"],"motion":{"v":"reduce"},"forced":null}', {}],
        ['one good value among bad ones', '{"scheme":"dark","motion":"bogus","forced":3,"extra":"x"}', { scheme: 'dark' }],
        ['every good value', '{"scheme":"light","motion":"reduce","forced":"active"}', { scheme: 'light', motion: 'reduce', forced: 'active' }],
        ['null', 'null', {}],
        ['a list', '["dark"]', {}],
        ['text', '"dark"', {}],
        ['a number', '7', {}],
      ];
      for (const [name, raw, want] of cases) {
        const answer = await send(raw, true);
        expect(`${name}: the preview applies ${JSON.stringify(want)}`, answer !== 'no answer' && JSON.stringify(answer.emulation) === JSON.stringify(want), answer === 'no answer' ? answer : answer.emulation);
      }
      const big = await send(JSON.stringify(Object.fromEntries([...Array.from({ length: 50_000 }, (_, i) => [`k${i}`, 'dark']), ['scheme', 'dark']])), true);
      expect('an object of 50,000 keys: only the one that is a setting is taken', big !== 'no answer' && JSON.stringify(big.emulation) === '{"scheme":"dark"}', big === 'no answer' ? big : big.emulation);
      await send({}, false);
      await page.waitForTimeout(500);
      expect('and nothing of it was left on the page', (await color('.md-s1')) === 'rgb(1, 0, 0)', await color('.md-s1'));

      // ---- 2. A forged answer with an emulation that holds markup: the emulation is read again ----
      const evil = '<img src=x onerror=\\"window.__pwned=1\\">';
      const good = (extra = '') => `({ emulation: ${'EMU'}, real: { scheme: 'light', motion: 'no-preference', forced: 'none' }, named: { scheme: 3, motion: 2, forced: 1 }, changed: 4, skipped: 0, unreadable: 0, tooDeep: 0${extra ? `, ${extra}` : ''} })`;
      await forge(good().replace('EMU', `{ scheme: "${evil}", motion: 'reduce', forced: { a: 1 }, __proto__x: 1 }`));
      await click('Motion', 'Reduce');
      expect('a forged emulation is read again: only the good value is shown (motion reduce)', (await pressed('Motion', 'Reduce')) && (await pressed('Color scheme', /^Browser/)) && (await pressed('Forced colors', /^Browser/)), await text());
      expect('and the counts of the forged answer are shown (4 changed)', (await emulated()) === 'Changed 4 media queries.', await emulated());
      expect('and nothing of the markup is on the page, and none of it ran', (await markup()) === 0 && JSON.stringify(await pwned()) === '{}', { markup: await markup(), ran: await pwned() });
      expect('and nothing was fetched from a name that looks like an address', requests.length === 0, requests);

      // ---- 3. Forged answers that are not reports: the panel keeps what it had ----
      await unforge();
      await click('Color scheme', 'Dark');
      const beforeNote = await emulated();
      expect('first the real answer: dark is pressed and the count is the page\'s', (await pressed('Color scheme', 'Dark')) && /^Changed \d+ media queries\.$/.test(beforeNote), beforeNote);
      const bad = (extra) => good().replace('EMU', "{ scheme: 'light' }").replace(/changed: 4/, extra);
      const wrongs = [
        ['a negative count', bad('changed: -1')],
        ['a count that is a fraction', bad('changed: 1.5')],
        ['a count that is text', bad("changed: '4'")],
        ['a count over a million', bad('changed: 2000000')],
        ['a count that is not a number', bad('changed: NaN')],
        ['a count that is infinite', bad('changed: Infinity')],
        ['a missing count', bad('changed: undefined')],
        ['a `real` that is not a preference', good().replace('EMU', "{ scheme: 'light' }").replace("scheme: 'light', motion", "scheme: 'purple', motion")],
        ['a `real` of the wrong feature', good().replace('EMU', "{ scheme: 'light' }").replace("forced: 'none' }", "forced: 'dark' }")],
        ['no `real`', good().replace('EMU', "{ scheme: 'light' }").replace(/real: \{[^}]*\}, /, '')],
        ['no `named`', good().replace('EMU', "{ scheme: 'light' }").replace(/named: \{[^}]*\}, /, '')],
        ['a `named` count that is negative', good().replace('EMU', "{ scheme: 'light' }").replace('scheme: 3', 'scheme: -3')],
        ['a report that is a list', '[1, 2, 3]'],
        ['a report that is text', "'Changed 9 media queries.'"],
        ['a report that is null', 'null'],
        ['no report at all', 'undefined'],
      ];
      for (const [name, source] of wrongs) {
        await forge(source);
        await click('Motion', 'Reduce');
        const note = await emulated();
        const dark = await pressed('Color scheme', 'Dark');
        const light = await pressed('Color scheme', 'Light');
        expect(`${name}: the panel keeps the answer it had (dark pressed, not light, the same count)`, dark && !light && note === beforeNote, { dark, light, note });
        await unforge();
        await click('Motion', 'No preference');
      }
      expect('and none of it left a mark on the panel', (await markup()) === 0);

      // ---- 4. An answer nobody asked for: the display, not the page ----
      await unforge();
      await click('Color scheme', /^Browser/);
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.emit('story-editor/media-applied', { emulation: { forced: 'active' }, real: { scheme: 'light', motion: 'no-preference', forced: 'none' }, named: { scheme: 1, motion: 1, forced: 1 }, changed: 9, skipped: 0, unreadable: 0, tooDeep: 0 });
      });
      // The manager's own emit is a local event: the preview did not apply it, and the panel shows what it was told
      await page.waitForTimeout(600);
      out.data.forgedDisplay = { forced: await pressed('Forced colors', 'Active'), note: await emulated() };
      const f1 = await frame.locator('.md-f2').evaluate((el) => getComputedStyle(el).color);
      expect('the page did not change with a displayed answer (the forced-colors rule of .md-f2 is not applied)', f1 === 'rgb(14, 0, 0)', f1);
      // A click then sends what the user chose, on top of what the manager itself asked for: not the forced colors that the answer showed
      await click('Color scheme', 'Dark');
      expect('a click applies the choice (dark)', (await color('.md-s1')) === 'rgb(2, 0, 0)', await color('.md-s1'));
      expect('and not the forced colors that a forged answer showed', (await frame.locator('.md-f2').evaluate((el) => getComputedStyle(el).color)) === 'rgb(14, 0, 0)', await frame.locator('.md-f2').evaluate((el) => getComputedStyle(el).color));
      expect('and the panel then shows what the preview answered (forced colors are not active)', (await pressed('Color scheme', 'Dark')) && !(await pressed('Forced colors', 'Active')), await text());
      await section.getByRole('button', { name: 'Clear' }).click();
      await page.waitForTimeout(600);
      expect('Clear puts the page back', (await color('.md-s1')) === 'rgb(1, 0, 0)', await color('.md-s1'));

      // ---- 5. An answer that never comes ----
      await forge('drop');
      await click('Color scheme', 'Dark');
      expect('with no answer the panel shows what it had and does not hang', await section.getByRole('button', { name: /^Browser/ }).first().isEnabled());
      await unforge();
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/set-media', {}));
      await page.waitForTimeout(600);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
