// Contrast (M8, `contrast`), part 3: the preview is page code, so anything it answers is checked
// again by the manager. The answer to a check is forged in the preview (the editor's own emit is
// wrapped, so the manager gets the forged one and not the real one): rows that are wrong in any
// field are dropped one by one and the rest is shown; a selector that could reach outside its
// element, a token name that could close a rule, a color that is not `#rrggbb`, a label that is
// markup, text that is far too long, ten thousand rows, a report for another story or another
// level, and no report at all. Nothing is run or fetched; the answer to some other request does
// nothing; a stale message for another story does nothing. Writes no file. Port 6007.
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
      const story = 'radix-button--solid';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      // What the preview will answer instead of the real report, set from the flow
      const forge = (body) =>
        frame.locator('body').evaluate((_, source) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__pwned = undefined;
          window.__forgeSource = source;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/contrast-done' && window.__forgeSource) {
                const make = new Function('requestId', 'storyId', `return (${window.__forgeSource})`);
                return window.__origEmit(name, make(args[0]?.requestId, 'radix-button--solid'));
              }
              return window.__origEmit(name, ...args);
            };
          }
        }, body);
      const unforge = () =>
        frame.locator('body').evaluate(() => {
          window.__forgeSource = undefined;
        });
      const check = async () => {
        await panel.getByRole('button', { name: /^Check/ }).first().click();
        await page.waitForTimeout(1200);
      };
      const target = (n, extra = {}) => ({
        selector: `> div:nth-of-type(1) > button:nth-of-type(${n})`,
        tag: 'button',
        label: `button "row ${n}"`,
        ...extra,
      });
      const row = (n, extra = {}) => ({
        target: target(n),
        text: `row ${n}`,
        fg: '#777777',
        bg: '#ffffff',
        ratio: 4.47,
        required: 4.5,
        large: false,
        size: 16,
        weight: 400,
        suggestions: [],
        ...extra,
      });
      const report = (extra = {}) => ({
        storyId: 'radix-button--solid',
        level: 'AA',
        scanned: 20,
        passing: 5,
        exempt: 0,
        onCanvas: 0,
        offscreen: 0,
        failing: [],
        failingCount: 0,
        unknownCount: 0,
        unknownByReason: [],
        unknown: [],
        truncated: false,
        ...extra,
      });
      const answer = (reportSource) => `({ requestId, ok: true, report: ${reportSource} })`;
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });

      // ---- 1. Hostile rows among good ones ---------------------------------------------------
      const hostile = report({
        scanned: 40,
        passing: 10,
        failingCount: 14,
        failing: [
          row(1, { target: target(1, { label: '<img src=x onerror="window.__pwned=1">' }) }),
          row(2, { target: target(2, { selector: '> p:nth-of-type(1), body > script' }) }),
          row(3, { target: target(3, { selector: '> p:nth-of-type(1) { color: red }' }) }),
          row(4, { fg: '#000000; background: url(http://127.0.0.1:1/x)' }),
          row(5, { bg: 'red' }),
          row(6, { ratio: 'abc' }),
          row(7, { ratio: 1e9 }),
          row(8, { required: 99 }),
          row(9, {
            suggestions: [
              { side: 'text', name: '--ok-token', color: '#112233', ratio: 12 },
              { side: 'text', name: '--x);} body{display:none', color: '#112233', ratio: 12 },
              { side: 'text', name: '--ok', color: 'url(http://127.0.0.1:1/x)', ratio: 12 },
              { side: 'background', name: '--bg-token', color: '#445566', ratio: 9 },
              ...Array.from({ length: 200 }, (_, i) => ({ side: 'text', name: `--t${i}`, color: '#000000', ratio: 21 })),
            ],
            bgTarget: target(9, { selector: 'body > script' }),
          }),
          row(10, { target: target(10, { label: 'x'.repeat(5000) }), text: 'y'.repeat(5000) }),
          // A path as long as a deep element's is not cut to something else (the editor takes up to 1000)
          row(12, { target: target(12, { selector: `> ${Array.from({ length: 40 }, () => 'div:nth-of-type(1)').join(' > ')} > p:nth-of-type(1)` }) }),
          // One longer than the editor ever writes is not a path of the editor's
          row(13, { target: target(13, { selector: `> ${Array.from({ length: 60 }, () => 'div:nth-of-type(1)').join(' > ')} > p:nth-of-type(1)` }) }),
          null,
          7,
          'row',
          row(11),
        ],
      });
      await forge(answer(JSON.stringify(hostile)));
      await check();
      const list = panel.getByLabel('Failing texts');
      const items = await list.locator('li').evaluateAll((lis) =>
        lis.map((li) => ({
          label: li.querySelector('button')?.textContent ?? '',
          buttons: [...li.querySelectorAll('button')].slice(1).map((b) => b.textContent ?? ''),
          swatches: [...li.querySelectorAll('[aria-hidden="true"]')].map((s) => s.getAttribute('style') ?? ''),
        })),
      );
      out.data.kept = items.map((i) => i.label.slice(0, 30));
      // Kept: the markup label (as text), the row with suggestions (its bad ones dropped), the
      // long label (clipped), the last good row
      expect('the good rows are kept, the bad ones dropped', items.length === 5, items.map((i) => i.label.slice(0, 40)));
      expect('a label that is markup is shown as text', items[0]?.label === '<img src=x onerror="window.__pwned=1">', items[0]?.label);
      expect('no markup got into the panel', (await panel.locator('img').count()) === 0);
      const ran = await pwned();
      expect('and nothing ran', ran.preview === undefined && ran.manager === undefined, ran);
      const withSuggestions = items[1];
      const names = withSuggestions?.buttons.map((b) => /--[\w-]+/.exec(b)?.[0]);
      expect('a token name that could close a rule is dropped', names && !names.some((n) => n?.includes(')')) && !names.some((n) => !n), names);
      expect('the suggestions are held to six', withSuggestions && withSuggestions.buttons.length <= 6, withSuggestions?.buttons.length);
      expect('a suggestion to a background without a valid element is not offered', !withSuggestions?.buttons.some((b) => b.startsWith('Background')), withSuggestions?.buttons);
      expect('the label is clipped to 200', items[2]?.label.length === 200, items[2]?.label.length);
      expect('a long path that is one of the editor\'s is kept, whole', items[3]?.label === 'button "row 12"', items.map((i) => i.label.slice(0, 20)));
      expect('and one beyond what the editor writes is dropped', !items.some((i) => i.label === 'button "row 13"'), items.length);
      for (const item of items) {
        for (const swatch of item.swatches) {
          expect('a swatch is only ever a color it was given as #rrggbb', /^background: (rgb\(\d+, \d+, \d+\)|#[0-9a-f]{6});( margin-right: 4px;)?$/i.test(swatch.trim()), swatch);
        }
      }
      expect('the count says how many failed, not how many are shown', (await panel.getByLabel('Summary').innerText()).includes('14 fail'));

      // ---- 2. Ten thousand rows --------------------------------------------------------------
      await forge(
        answer(
          `{ ...${JSON.stringify(report({ failingCount: 10000, scanned: 10000 }))}, failing: Array.from({ length: 10000 }, (_, i) => (${JSON.stringify(row(1))})) }`,
        ),
      );
      await check();
      const many = await panel.getByLabel('Failing texts').locator('li').count();
      expect('ten thousand rows are shown as at most a hundred', many === 100, many);
      expect('and it says so', (await panel.getByText('Showing the first 100 of 10000').count()) === 1);

      // ---- 3. An answer that is not one --------------------------------------------------------
      const bad = {
        'another story': answer(JSON.stringify(report({ storyId: 'example-button--primary' }))),
        'another level': answer(JSON.stringify(report({ level: 'AAA' }))),
        'a string for a report': answer(JSON.stringify('report')),
        'an array for a report': answer('[]'),
        'a count that is not a count': answer(JSON.stringify(report({ scanned: -5 }))),
        'a count beyond any page': answer(JSON.stringify(report({ failingCount: 1e12 }))),
        'a negative count of texts on the canvas': answer(JSON.stringify(report({ onCanvas: -1 }))),
        'a count of texts off the screen that is not one': answer(JSON.stringify(report({ offscreen: 'many' }))),
        'no report at all': '({ requestId, ok: true })',
        'a failure with a very long reason': `({ requestId, ok: false, error: ${JSON.stringify('E'.repeat(5000))} })`,
        'a failure with no reason': '({ requestId, ok: false })',
      };
      for (const [name, source] of Object.entries(bad)) {
        await forge(source);
        await check();
        const shown = await panel.getByLabel('Failing texts').count();
        const note = await panel.locator('p').filter({ hasText: /could not be read|^E+$|No answer|Failed/ }).first().innerText().catch(() => '');
        expect(`${name}: no report is shown`, shown === 0, shown);
        expect(`${name}: the reason is a short note`, note.length > 0 && note.length <= 200, note.length);
      }

      // An answer that is null is no answer: the check waits, and gives up with a note
      await forge('null');
      await check();
      expect('an answer that is null is waited for', (await panel.getByText('Checking…').count()) === 1 && (await panel.getByLabel('Failing texts').count()) === 0);
      await page.waitForTimeout(15000);
      expect('and the wait ends with a note', (await panel.getByText('No answer from the preview').count()) === 1);

      // ---- 4. Messages that are not for this check ----------------------------------------------
      await unforge();
      await check();
      const realRows = await panel.getByLabel('Summary').innerText();
      await frame.locator('body').evaluate(() => {
        const channel = window.__origEmit ? { emit: window.__origEmit } : window.__STORYBOOK_ADDONS_CHANNEL__;
        // An answer to a request nobody made, and a message that says another story went stale
        channel.emit('story-editor/contrast-done', { requestId: 'nobody', ok: true, report: { storyId: 'radix-button--solid', level: 'AA', scanned: 99, passing: 99, exempt: 0, onCanvas: 0, offscreen: 0, failing: [], failingCount: 0, unknownCount: 0, unknownByReason: [], unknown: [], truncated: false } });
        channel.emit('story-editor/contrast-stale', { storyId: 'some-other--story' });
        channel.emit('story-editor/contrast-stale', null);
        channel.emit('story-editor/contrast-stale', 'x');
      });
      await page.waitForTimeout(500);
      expect('the answer to nobody and a stale message for another story change nothing', (await panel.getByLabel('Summary').innerText()) === realRows && (await panel.getByText('The page changed since this check').count()) === 0, await panel.getByLabel('Summary').innerText());
      await frame.locator('body').evaluate(() => {
        (window.__origEmit ?? window.__STORYBOOK_ADDONS_CHANNEL__.emit.bind(window.__STORYBOOK_ADDONS_CHANNEL__))('story-editor/contrast-stale', { storyId: 'radix-button--solid' });
      });
      await page.waitForTimeout(500);
      expect('a stale message for this story does mark it', (await panel.getByText('The page changed since this check').count()) === 1);

      const ranLast = await pwned();
      expect('nothing ran in either page', ranLast.preview === undefined && ranLast.manager === undefined, ranLast);
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
