// Token lint (M8, `tokenLint`), part 3: the preview is page code, so what it says is checked again
// by the manager. The preview's answer is forged (the editor's own emit is wrapped in the preview,
// so the manager gets the forged one and not the real one): rows that are wrong in any field are
// dropped one by one and the rest is listed; a name that is not a token's, a property that is not
// in the table, a count that is not a count, more edits than declarations, markup in a value, a
// value that is a `url()` where a color is expected (no swatch is made of it, and nothing is
// fetched), lists far over their limits, ten thousand rows, strings of a hundred thousand
// characters, an answer for another story, no report at all, an error of a very long text, an
// answer to a request nobody made, a forged "out of date" for another story, and an answer that
// never comes. Writes no file. Port 6007; the fixture is copied into examples/radix-themes/src/screens/.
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
      const story = 'screens-tokenlinttemp--plain';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      /**
       * What the preview will answer instead of the real answer. `source` is an expression that can
       * use `requestId`; `'drop'` makes the preview say nothing at all
       */
      const forge = (source) =>
        frame.locator('body').evaluate((_, body) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__pwned = undefined;
          window.__forgeSource = body;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/tokenlint-done' && window.__delayMs) {
                // The real answer, late
                const wait = window.__delayMs;
                return setTimeout(() => window.__origEmit(name, ...args), wait);
              }
              if (name === 'story-editor/tokenlint-done' && window.__forgeSource) {
                if (window.__forgeSource === 'drop') return undefined;
                const make = new Function('requestId', `return (${window.__forgeSource})`);
                return window.__origEmit(name, make(args[0]?.requestId));
              }
              return window.__origEmit(name, ...args);
            };
          }
        }, source);
      const unforge = () => frame.locator('body').evaluate(() => { window.__forgeSource = undefined; window.__delayMs = undefined; });
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });
      /** Clicks "Check" and waits for the answer or an error note */
      const look = async (wait = 1500) => {
        await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await page.waitForTimeout(wait);
        const rows = await panel.getByLabel('Values that equal a token').locator('li').evaluateAll((items) =>
          items.map((item) => {
            const meta = item.querySelector('p')?.textContent ?? '';
            return {
              value: item.querySelector('code')?.textContent ?? '',
              tokens: (item.querySelector('span:not([aria-hidden])')?.textContent ?? '').replace(/^= /, ''),
              swatch: item.querySelector('span[aria-hidden]') !== null,
              count: Number(/^(\d+) declaration/.exec(meta)?.[1] ?? NaN),
              edits: Number(/(\d+) in your edits/.exec(meta)?.[1] ?? 0),
              properties: (meta.split(' · ')[1] ?? '').split(', ').filter(Boolean),
              examples: [...item.querySelectorAll('button')].map((b) => b.textContent),
            };
          }),
        ).catch(() => []);
        return {
          rows,
          text: await section.innerText(),
          images: await section.locator('img, svg, iframe, script, link').count(),
          error: await section.locator('p').filter({ hasText: /could not be read|No answer|not on the page|Failed|failed|x{20}/ }).allInnerTexts(),
        };
      };

      const good = { type: 'length', value: '13px', tokens: ['--tl-space'], properties: ['padding-top'], count: 2, edits: 0, examples: [{ selector: '> div:nth-of-type(1)', tag: 'div', label: 'div.tl-a' }] };
      const report = (findings, extra = {}) => ({
        storyId: story,
        sheets: { tokens: 3, raw: 2 },
        inline: { tokens: 0, raw: 0 },
        edits: { tokens: 0, raw: 0 },
        findings,
        findingCount: findings.length,
        rules: 5,
        notEvaluated: 0,
        tokens: 10,
        tokensSkipped: 0,
        unreadable: 0,
        truncated: false,
        ...extra,
      });
      const answer = (rep, extra = '') => `({ requestId, ok: true, report: ${JSON.stringify(rep)}${extra} })`;

      // ---- 1. Rows that are wrong, among a good one -------------------------------------------------------------
      const evil = '<img src=x onerror="window.__pwned=1">';
      await forge(
        answer(
          report([
            good,
            { ...good, type: 'width' },
            { ...good, value: '' },
            { ...good, tokens: [] },
            { ...good, tokens: ['not a token'] },
            { ...good, count: -1 },
            { ...good, count: 1, edits: 2 },
            { ...good, count: 1.5 },
            { ...good, count: '2' },
            null,
            7,
            'x',
            { ...good, value: evil, tokens: ['--evil'], count: 3 },
            { type: 'color', value: 'url(http://127.0.0.1:9/evil.png)', tokens: ['--c'], properties: ['color'], count: 1, edits: 0, examples: [] },
            { type: 'color', value: 'rgb(url(http://127.0.0.1:9/x.png))', tokens: ['--c'], properties: ['color'], count: 1, edits: 0, examples: [] },
            { type: 'color', value: 'rgb(18, 171, 52)', tokens: ['--tl-green'], properties: ['color'], count: 4, edits: 1, examples: [] },
          ]),
        ),
      );
      let seen = await look();
      out.data.hostile = seen.rows.map((r) => r.value);
      expect('the good row is listed, the bad ones are dropped, the ones with markup or a url() are listed as text', JSON.stringify(seen.rows.map((r) => r.value)) === JSON.stringify(['13px', evil, 'url(http://127.0.0.1:9/evil.png)', 'rgb(url(http://127.0.0.1:9/x.png))', 'rgb(18, 171, 52)']), seen.rows.map((r) => r.value));
      expect('the good row has its tokens, count and element', seen.rows[0]?.tokens === '--tl-space' && seen.rows[0]?.count === 2 && seen.rows[0]?.examples.length === 1, seen.rows[0]);
      expect('a color that is a real color has a swatch, and its edits are said', seen.rows[4]?.swatch === true && seen.rows[4]?.edits === 1 && seen.rows[4]?.count === 4, seen.rows[4]);
      expect('no swatch is made of a url() or of a function that holds one', seen.rows[2]?.swatch === false && seen.rows[3]?.swatch === false, seen.rows.map((r) => r.swatch));
      expect('markup in a value is text: nothing was made of it', seen.images === 0 && JSON.stringify(await pwned()) === '{}', { images: seen.images, pwned: await pwned() });
      expect('nothing was fetched from the address in the values', requests.length === 0, requests);

      // ---- 2. Lists far over their limits --------------------------------------------------------------------------
      // Only the first entries of each list are read (four tokens, four properties, three elements);
      // the ones among them that are not right are dropped
      const longName = `--${'a'.repeat(5000)}`;
      const at = (n, label = `e${n}`) => ({ selector: `> div:nth-of-type(${n})`, tag: 'div', label });
      await forge(
        answer(
          report([
            {
              ...good,
              value: '10px',
              tokens: ['--a', '--b', '--c', '--d', '--e', '--f'],
              properties: ['padding-top', 'margin-top', 'row-gap', 'column-gap', 'font-size', 'letter-spacing'],
              examples: [at(1), at(2), at(3), at(4), at(5)],
            },
            {
              ...good,
              value: '11px',
              tokens: ['--a', 'x', 7, null, '--b'],
              properties: ['padding-top', 'width', '<script>', 'margin-top', 'row-gap'],
              examples: [at(1), { selector: 'html > body', tag: 'div', label: 'not an override selector' }, at(2), at(3), null],
            },
            { ...good, value: '12px', examples: [at(1, 'x'.repeat(100000))] },
            { ...good, value: 'v'.repeat(100000), tokens: ['--long'] },
            { ...good, value: 'name too long', tokens: [longName] },
          ]),
        ),
      );
      seen = await look();
      const [cut, mixed, longLabel, long] = seen.rows;
      out.data.limits = { rows: seen.rows.length, cut, mixed, longLabel: longLabel?.examples.map((e) => e.length), long: long?.value.length };
      expect('a row with lists over their limits is kept, cut: 4 tokens, 4 properties, 3 elements', cut?.tokens === '--a, --b, --c, --d' && JSON.stringify(cut.properties) === '["padding-top","margin-top","row-gap","column-gap"]' && JSON.stringify(cut.examples) === '["e1","e2","e3"]', cut);
      expect('among the first of each list the ones that are not right are dropped (a name that is not a token, a property that is not in the table, an element that is not an override selector)', mixed?.tokens === '--a' && JSON.stringify(mixed.properties) === '["padding-top","margin-top"]' && JSON.stringify(mixed.examples) === '["e1","e2"]', mixed);
      expect('a label of a hundred thousand characters is cut', longLabel?.examples.length === 1 && longLabel.examples[0].length <= 220, longLabel?.examples.map((e) => e.length));
      expect('a value of a hundred thousand characters is cut to 120', long && long.value.length <= 120 && long.value.startsWith('vvvv'), long?.value.length);
      expect('a token name of five thousand characters is not a name: its row is dropped', seen.rows.length === 4, seen.rows.map((r) => r.value.slice(0, 20)));

      // ---- 3. Ten thousand rows -----------------------------------------------------------------------------------------
      await forge(
        `(() => { const good = ${JSON.stringify(good)}; const report = ${JSON.stringify(report([], { findingCount: 10000 }))}; report.findings = Array.from({ length: 10000 }, (_, i) => ({ ...good, value: i + 'px' })); return { requestId, ok: true, report }; })()`,
      );
      seen = await look(2500);
      out.data.many = { rows: seen.rows.length };
      expect('ten thousand rows: sixty are listed', seen.rows.length === 60, seen.rows.length);
      expect('and the panel says how many there were', /Showing the first 60 of 10000/.test(seen.text), seen.text.slice(0, 300));

      // ---- 4. Answers that are not a report -------------------------------------------------------------------------------
      for (const [name, source, pattern] of [
        ['an answer for another story', answer(report([good], { storyId: 'some--other-story' })), /could not be read/],
        ['an answer with no report', '({ requestId, ok: true })', /could not be read/],
        ['an answer with a report that is a string', '({ requestId, ok: true, report: "x" })', /could not be read/],
        ['a count that is not a count', answer(report([good], { rules: -1 })), /could not be read/],
        ['a count of a trillion', answer(report([good], { tokens: 1e12 })), /could not be read/],
        ['coverage that is not an object', answer(report([good], { sheets: 3 })), /could not be read/],
        ['an error with a very long text', `({ requestId, ok: false, error: 'x'.repeat(100000) })`, /xxxxxxxxxxxxxxxxxxxx/],
      ]) {
        await forge(source);
        seen = await look(1200);
        expect(`${name}: nothing is listed`, seen.rows.length === 0, seen.rows.length);
        expect(`${name}: the panel says why, once, in a bounded text`, seen.error.length === 1 && pattern.test(seen.error[0]) && seen.error[0].length <= 260, seen.error.map((e) => e.slice(0, 80)));
        expect(`${name}: no result is shown`, (await panel.getByLabel('Coverage').count()) === 0);
      }

      // ---- 5. An answer nobody asked for, and a forged "out of date" -------------------------------------------------------
      await unforge();
      await page.reload();
      await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      await page.evaluate((rep) => {
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/tokenlint-done', { requestId: 'nobody-asked', ok: true, report: rep });
      }, report([good]));
      await frame.locator('body').evaluate((_, rep) => {
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/tokenlint-done', { requestId: 'nobody-asked', ok: true, report: rep });
      }, report([good]));
      await page.waitForTimeout(800);
      expect('an answer to a request nobody made shows nothing', (await panel.getByLabel('Coverage').count()) === 0 && (await section.getByRole('button', { name: 'Check tokens' }).count()) === 1);
      seen = await look(1500);
      expect('a real check works after that', seen.rows.length === 0 && (await panel.getByLabel('Coverage').count()) === 1, seen.text.slice(0, 200));
      const emitStale = (id) => page.evaluate((storyId) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/tokenlint-stale', { storyId }), id);
      for (const id of ['some--other-story', 7, null, undefined, '']) await emitStale(id);
      await page.waitForTimeout(500);
      expect('"out of date" for another story (or for nothing) does not make this answer out of date', (await section.getByText('The page changed since this check').count()) === 0);
      await emitStale(story);
      await page.waitForTimeout(500);
      expect('and for this story it does (all a forged one can do: ask for a new check)', (await section.getByText('The page changed since this check').count()) === 1);

      // ---- 5b. An answer that comes after the story was left ------------------------------------------------------------------
      // The answer is the real one, four seconds late. The story is left, and entered again, before it comes
      await forge(undefined);
      await frame.locator('body').evaluate(() => { window.__delayMs = 4000; });
      await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
      await page.waitForTimeout(300);
      const goTo = (id) => page.locator(`[data-item-id="${id}"]`).first().click();
      await goTo('screens-tokenlinttemp--default');
      await frame.locator('#tl-j').waitFor({ timeout: 30000 });
      await goTo('screens-tokenlinttemp--plain');
      await frame.locator('#tl-stage').waitFor({ timeout: 30000 });
      await page.waitForTimeout(6000);
      expect('an answer that comes after the story was left and entered again is not shown', (await panel.getByLabel('Coverage').count()) === 0 && (await section.getByRole('button', { name: 'Check tokens' }).count()) === 1);
      await unforge();

      // ---- 5c. What the page sends to the preview, and a page that cannot be read ----------------------------------------------
      await page.evaluate(() => {
        window.__tlDone = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.on('story-editor/tokenlint-done', (m) => window.__tlDone.push({ length: String(m?.requestId).length, ok: m?.ok, error: m?.error, hasReport: m?.report !== undefined }));
        channel.emit('story-editor/tokenlint', null);
        channel.emit('story-editor/tokenlint', 'x');
        channel.emit('story-editor/tokenlint', { requestId: {}, storyId: 5 });
        channel.emit('story-editor/tokenlint', { requestId: 'r'.repeat(1_000_000), storyId: {} });
        channel.emit('story-editor/tokenlint', { requestId: 'nobody-else', storyId: 'no--such-story' });
        channel.emit('story-editor/tokenlint-clear', 'garbage');
      });
      await page.waitForTimeout(800);
      const asked = await page.evaluate(() => window.__tlDone);
      out.data.asked = asked;
      expect('a request with a million letters for an id is answered under an id cut to 80, and told the story is not on the page', asked.some((d) => d.length === 80 && d.ok === false && d.error === 'That story is not on the page'), asked);
      expect('a request for a story that is not on the page is told so', asked.some((d) => d.length === 'nobody-else'.length && d.ok === false && d.error === 'That story is not on the page'), asked);
      expect('and nothing else is answered (no request with an id that is not a string, no null)', asked.length === 2 && asked.every((d) => !d.hasReport), asked);
      // The page itself fails while it is being read (the one `querySelectorAll('[style]')` of a check throws)
      await frame.locator('body').evaluate(() => {
        window.__qsa = Element.prototype.querySelectorAll;
        Element.prototype.querySelectorAll = function (selector) {
          if (selector === '[style]') throw new Error('boom');
          return window.__qsa.call(this, selector);
        };
      });
      seen = await look(1200);
      await frame.locator('body').evaluate(() => { Element.prototype.querySelectorAll = window.__qsa; });
      expect('a page that cannot be read is answered, and the panel says so', seen.error.length === 1 && seen.error[0] === 'The page could not be read', seen.error);
      expect('and no result is shown, and no scratch element is left on the page', (await panel.getByLabel('Coverage').count()) === 0 && (await frame.locator('se-scratch').count()) === 0);
      seen = await look(1500);
      expect('a check after that works', (await panel.getByLabel('Coverage').count()) === 1 && seen.error.length === 0);

      // ---- 6. An answer that never comes ------------------------------------------------------------------------------------
      await forge('drop');
      const t0 = Date.now();
      await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
      const busy = await section.getByRole('button', { name: /^Check (tokens|again)$/ }).isDisabled();
      expect('while the answer is awaited the button is off', busy);
      // An answer under another id comes while the real one is awaited: it is not the answer
      await frame.locator('body').evaluate((_, rep) => {
        window.__origEmit('story-editor/tokenlint-done', { requestId: 'someone-else', ok: true, report: rep });
      }, report([good]));
      await page.waitForTimeout(800);
      expect('an answer under another id is not taken for the one that is awaited', (await panel.getByLabel('Coverage').count()) === 0 && (await section.getByRole('button', { name: /^Check (tokens|again)$/ }).isDisabled()));
      await section.getByText('No answer from the preview').waitFor({ timeout: 25000 });
      const waited = Date.now() - t0;
      out.data.waited = waited;
      expect('the manager gives up after about fifteen seconds and says so', waited > 13000 && waited < 20000, waited);
      expect('and the button is back, to try again', await section.getByRole('button', { name: /^Check (tokens|again)$/ }).isEnabled());
      await unforge();
      seen = await look(1500);
      expect('a check after that works', (await panel.getByLabel('Coverage').count()) === 1 && (await section.getByText('No answer from the preview').count()) === 0);

      expect('no console error and nothing fetched', errors.length === 0 && requests.length === 0, { errors, requests });
      expect('nothing ran', JSON.stringify(await pwned()) === '{}', await pwned());
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
