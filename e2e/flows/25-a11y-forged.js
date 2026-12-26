// Needs the A11yTemp fixture copied into the Radix example (part 6 of this flow reads its Landmarks story):
//   cp e2e/fixtures/A11yTemp.stories.tsx examples/radix-themes/src/screens/   (then wait ~9 s; remove it after)
// Accessibility outline (M8, `a11yOutline`), part 6: the preview is page code, so anything it
// answers is read again by the manager. The answer to a check is forged in the preview (the
// editor's own emit is wrapped, so the manager gets the forged one and not the real one): rows that
// are wrong in any field are dropped one by one and the rest is shown (a selector that could reach
// outside its element, a role that is not a word, a level that is not one to nine, an order that
// is not a whole number, a finding that is not one of ours), names and labels that are markup are
// shown as text, text that is far too long is cut and a name with newlines is one line, ten thousand
// rows are shown as at most 300, a report for another story or with counts that are not counts is
// refused, a failure with a very long reason is a short note, and an answer that is null is waited
// for and given up. Messages that are not for this check do nothing (an answer to a request nobody
// made; a stale message for another story or with garbage in it), and what the page sends to the
// preview (a lens that is not a lens, requests with objects for ids, a request for a story that is
// not on the page) does no harm and gets no wrong answer. Nothing is run or fetched. Writes no
// file. Port 6007.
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
      const previewFrame = () => page.frames().find((f) => f.url().includes('iframe.html'));

      // What the preview will answer instead of the real report, set from the flow
      const forge = (body) =>
        frame.locator('body').evaluate((_, source) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__pwned = undefined;
          window.__forgeSource = source;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/a11y-done' && window.__forgeSource) {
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
        await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
        await page.waitForTimeout(1200);
      };
      const clear = async () => {
        const button = panel.getByRole('button', { name: 'Clear', exact: true });
        if (await button.count()) await button.click();
        await page.waitForTimeout(300);
      };
      const T = (n, extra = {}) => ({
        selector: `> div:nth-of-type(1) > button:nth-of-type(${n})`,
        tag: 'button',
        label: `button "row ${n}"`,
        ...extra,
      });
      const report = (extra = {}) => ({
        storyId: 'radix-button--solid',
        scanned: 3,
        landmarks: [],
        landmarkCount: 0,
        headings: [],
        headingCount: 0,
        tabs: [],
        tabCount: 0,
        names: [],
        nameCount: 0,
        unnamedCount: 0,
        findings: [],
        findingCount: 0,
        skipped: { shadow: 0, frames: 0, media: 0, untold: 0 },
        truncated: false,
        ...extra,
      });
      const answer = (body) => `({ requestId, ok: true, report: ${body} })`;
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });
      const lens = async (name) => {
        await panel.getByRole('group', { name: 'What to show' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
        await page.waitForTimeout(300);
      };
      const rowsOf = (name) =>
        panel.getByRole('list', { name }).locator('li').evaluateAll((lis) => lis.map((li) => [...li.children].map((c) => c.textContent).join(' ').replace(/\s+/g, ' ').trim()));

      // ---- 1. Rows that are wrong in one field each ---------------------------------------------
      const hostile = report({
        landmarks: [
          { target: T(1, { label: '<img src=x onerror="window.__pwned=1">' }), role: 'main', name: '<b>x</b>' },
          { target: T(2, { selector: 'body > script' }), role: 'main', name: 'script path' },
          { target: T(3), role: 'main; evil', name: 'bad role' },
          { target: T(4), role: 'navigation', name: 'L'.repeat(5000) },
          { target: T(5), role: 'banner', name: 'line one\nline two' },
          { target: T(6, { selector: '> div:nth-of-type(1) > button:nth-of-type(1), body' }), role: 'search', name: 'two selectors' },
          { target: T(7, { tag: 'button onclick=x' }), role: 'search', name: 'bad tag' },
          null,
          7,
          'row',
          { target: T(8), role: 'contentinfo', name: 'last good' },
        ],
        landmarkCount: 11,
        headings: [
          { target: T(1), level: 99, name: 'level 99' },
          { target: T(2), level: 0, name: 'level 0' },
          { target: T(3), level: 2.5, name: 'level 2.5' },
          { target: T(4), level: '2', name: 'level string' },
          { target: T(5), level: 3, name: '<i>y</i>' },
        ],
        headingCount: 5,
        tabs: [
          { target: T(1), order: 1.5, role: 'button', name: 'order 1.5', hidden: false },
          { target: T(2), order: -1, role: 'button', name: 'order -1', hidden: false },
          { target: T(3), order: 3, role: 'Button', name: 'role upper', hidden: false },
          { target: T(4), order: 4, role: 'button', name: 'hidden is a string', hidden: 'no' },
          { target: T(5), order: 5, role: 'button', name: 'huge tabindex', hidden: false, tabindex: 99999999999 },
          { target: T(6), order: 6, role: 'button', name: 'good', hidden: true, tabindex: 2 },
        ],
        tabCount: 6,
        names: [
          { target: T(1), role: 'button', name: '<script>window.__pwned=1</script>' },
          { target: T(2), role: '', name: 'empty role' },
        ],
        nameCount: 2,
        unnamedCount: 0,
        findings: [
          { kind: 'no-main' },
          { kind: 'evil' },
          { kind: 'skipped-level', target: T(9), from: 2, to: 4 },
          { kind: 'many-main', count: 1e12 },
          { kind: 'skipped-level', target: T(10, { selector: '> a' }), from: 1, to: 3 },
          { kind: 'same-name-landmarks', role: 'navigation; x', count: 2 },
        ],
        findingCount: 6,
      });
      await forge(answer(JSON.stringify(hostile)));
      await check();
      let landmarks = await rowsOf('Landmarks');
      out.data.landmarks = landmarks.map((t) => t.slice(0, 60));
      expect('landmarks: the markup is shown as text', landmarks.some((t) => t === 'main <b>x</b>'), landmarks);
      expect('landmarks: the last good row is kept', landmarks.some((t) => t === 'contentinfo last good'), landmarks);
      expect('landmarks: a path to the body is dropped', !landmarks.some((t) => t.includes('script path')), landmarks);
      expect('landmarks: a role that is not a word is dropped', !landmarks.some((t) => t.includes('bad role')), landmarks);
      expect('landmarks: two selectors in one are dropped', !landmarks.some((t) => t.includes('two selectors')), landmarks);
      expect('landmarks: a tag that is not a tag is dropped', !landmarks.some((t) => t.includes('bad tag')), landmarks);
      expect('landmarks: a name of 5,000 letters is cut to 120', landmarks.some((t) => /^navigation L+…?$/.test(t) && t.length <= 'navigation '.length + 121), landmarks.map((t) => t.length));
      expect('landmarks: a name with a newline is one line', landmarks.some((t) => t === 'banner line one line two'), landmarks);
      expect('landmarks: no more than the good ones', landmarks.length === 4, landmarks.length);
      await lens('Headings');
      const headings = await rowsOf('Headings');
      expect('headings: only the row with a level from one to nine is kept', headings.length === 1 && headings[0] === 'h3 <i>y</i>', headings);
      await lens('Tab order');
      const tabs = await rowsOf('Tab order');
      expect('tabs: the rows with a whole order, a word for a role and a true or false are kept', tabs.length === 2, tabs);
      expect('tabs: a tabindex outside the range is not shown', tabs.every((t) => !t.includes('99999999999')), tabs);
      expect('tabs: a good tabindex is shown', tabs.some((t) => t.includes('tabindex 2')), tabs);
      await lens('Names');
      const names = await rowsOf('Names');
      expect('names: a script is text', names.length === 1 && names[0] === 'button <script>window.__pwned=1</script>', names);
      expect('no markup got into the panel', (await panel.locator('img').count()) === 0 && (await panel.locator('script').count()) === 0 && (await panel.locator('i', { hasText: 'y' }).count()) === 0);
      const ran = await pwned();
      expect('and nothing ran', ran.preview === undefined && ran.manager === undefined, ran);
      // Findings: only the ones that are ours and whole
      await lens('Landmarks');
      const findingRows = await panel.getByRole('list', { name: 'Findings' }).locator('li').evaluateAll((lis) => lis.map((li) => li.textContent.replace(/\s+/g, ' ').trim()));
      out.data.findings = findingRows;
      expect('findings: a kind that is not ours is dropped, a path that is not ours is dropped, a count that is not one is dropped', findingRows.length === 1, findingRows);
      await clear();

      // ---- 2. Ten thousand rows --------------------------------------------------------------
      const rowsLike = (make) => `Array.from({ length: 10000 }, (_, i) => (${make}))`;
      await forge(
        answer(
          `{ ...${JSON.stringify(report({ landmarkCount: 10000, headingCount: 10000, tabCount: 10000, nameCount: 10000, findingCount: 10000 }))},
            landmarks: ${rowsLike(JSON.stringify({ target: T(1), role: 'main', name: 'x' }))},
            headings: ${rowsLike(JSON.stringify({ target: T(1), level: 2, name: 'x' }))},
            tabs: ${rowsLike(JSON.stringify({ target: T(1), order: 1, role: 'button', name: 'x', hidden: false }))},
            names: ${rowsLike(JSON.stringify({ target: T(1), role: 'button', name: 'x' }))},
            findings: ${rowsLike(JSON.stringify({ kind: 'no-name', target: T(1) }))} }`,
        ),
      );
      await check();
      const manyLandmarks = await panel.getByRole('list', { name: 'Landmarks' }).locator('li').count();
      expect('ten thousand rows are shown as at most 300', manyLandmarks === 300, manyLandmarks);
      expect('and it says so', (await panel.getByText('Listed 300 of 10000').count()) === 1);
      await lens('Names');
      expect('the same for the other lens', (await panel.getByRole('list', { name: 'Names' }).locator('li').count()) === 300);
      const manyFindings = await panel.getByRole('list', { name: 'Findings' }).locator('li').count();
      expect('findings are shown as at most 100', manyFindings === 100, manyFindings);
      expect('and it says that findings were left out', (await panel.getByText('Listed the first 100 of 10000 findings.').count()) === 1);
      await lens('Tab order');
      expect('the Tab lens lists 300 rows although every row says it is the first', (await panel.getByRole('list', { name: 'Tab order' }).locator('li').count()) === 300);
      await clear();

      // ---- 3. An answer that is not one --------------------------------------------------------
      const bad = {
        'another story': answer(JSON.stringify(report({ storyId: 'example-button--primary' }))),
        'a string for a report': answer(JSON.stringify('report')),
        'an array for a report': answer('[]'),
        'a count that is not a count': answer(JSON.stringify(report({ scanned: -5 }))),
        'a count beyond any page': answer(JSON.stringify(report({ nameCount: 1e12 }))),
        'a count that is a word': answer(JSON.stringify(report({ tabCount: 'many' }))),
        'skipped that is not an object': answer(JSON.stringify(report({ skipped: 'none' }))),
        'a count in skipped that is negative': answer(JSON.stringify(report({ skipped: { shadow: -1, frames: 0, media: 0, untold: 0 } }))),
        'no report at all': '({ requestId, ok: true })',
        'a failure with a very long reason': `({ requestId, ok: false, error: ${JSON.stringify('E'.repeat(5000))} })`,
        'a failure with no reason': '({ requestId, ok: false })',
      };
      for (const [name, source] of Object.entries(bad)) {
        await forge(source);
        await check();
        const shown = await panel.getByRole('group', { name: 'What to show' }).count();
        const note = await panel.locator('p').filter({ hasText: /could not be read|^E+$|No answer|Failed/ }).first().innerText().catch(() => '');
        expect(`${name}: no result is shown`, shown === 0, shown);
        expect(`${name}: the reason is a short note`, note.length > 0 && note.length <= 200, note.length);
      }

      // An answer that is null is no answer: the check waits, and gives up with a note
      await forge('null');
      await check();
      expect('an answer that is null is waited for', (await panel.getByText('Checking…').count()) === 1 && (await panel.getByRole('group', { name: 'What to show' }).count()) === 0);
      await page.waitForTimeout(15000);
      expect('and the wait ends with a note', (await panel.getByText('No answer from the preview').count()) === 1);

      // ---- 4. Messages that are not for this check ----------------------------------------------
      await unforge();
      // What the preview answers to the requests below, as the manager sees it
      await page.evaluate(() => {
        window.__done = [];
        window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/a11y-done', (m) => window.__done.push({ length: String(m?.requestId).length, ok: m?.ok, error: m?.error, hasReport: m?.report !== undefined }));
      });
      await check();
      const real = await panel.getByRole('group', { name: 'What to show' }).innerText();
      expect('a real check is answered once the forging stops', real.includes('Tab order 1'), real);
      await frame.locator('body').evaluate(() => {
        const channel = window.__origEmit ? { emit: window.__origEmit } : window.__STORYBOOK_ADDONS_CHANNEL__;
        const empty = { storyId: 'radix-button--solid', scanned: 99, landmarks: [], landmarkCount: 77, headings: [], headingCount: 0, tabs: [], tabCount: 0, names: [], nameCount: 0, unnamedCount: 0, findings: [], findingCount: 0, skipped: { shadow: 0, frames: 0, media: 0, untold: 0 }, truncated: false };
        // An answer to a request nobody made, and messages that say the page changed
        channel.emit('story-editor/a11y-done', { requestId: 'nobody', ok: true, report: empty });
        channel.emit('story-editor/a11y-stale', { storyId: 'example-button--primary' });
        channel.emit('story-editor/a11y-stale', null);
        channel.emit('story-editor/a11y-stale', { storyId: { toString: () => 'radix-button--solid' } });
        channel.emit('story-editor/a11y-stale', 'radix-button--solid');
        // To the preview: a lens that is not one, requests that are not requests
        for (const lens of [null, 'toString', '__proto__', 'constructor', 7, {}, ['headings'], 'Headings']) channel.emit('story-editor/a11y-lens', { lens });
        channel.emit('story-editor/a11y-lens', null);
        channel.emit('story-editor/a11y', null);
        channel.emit('story-editor/a11y', 'x');
        channel.emit('story-editor/a11y', { requestId: {}, storyId: 5 });
        channel.emit('story-editor/a11y', { requestId: 'r'.repeat(1_000_000), storyId: {} });
        channel.emit('story-editor/a11y', { requestId: 'nobody-else', storyId: 'no--such-story' });
        channel.emit('story-editor/a11y-clear', 'garbage');
      });
      await page.waitForTimeout(800);
      // (the one forged answer above carries a report; the first is the real check's)
      const done = (await page.evaluate(() => window.__done.slice(1))).filter((d) => !d.hasReport);
      out.data.done = done;
      expect('a request with a million letters for an id is answered under an id cut to 80', done.some((d) => d.length === 80 && d.ok === false && d.error === 'That story is not on the page'), done);
      expect('a request for a story that is not on the page is told so', done.some((d) => d.length === 'nobody-else'.length && d.ok === false && d.error === 'That story is not on the page'), done);
      expect('and nothing else is answered (no request with an id that is not a string, no null)', done.length === 2, done);
      expect('no answer is longer than an id of 80 letters', done.every((d) => d.length <= 80), done);
      const after = await panel.getByRole('group', { name: 'What to show' }).innerText();
      expect('messages that are not for this check change nothing', after === real, { real, after });
      expect('and the page did not go stale', (await panel.getByText('The page changed since this check').count()) === 0);
      // The real result is still drawn (a clear message came last, so it is gone from the canvas: draw it again)
      await check();
      const again = await panel.getByRole('group', { name: 'What to show' }).innerText();
      expect('a real check works after all of that', again.includes('Tab order 1'), again);
      await lens('Tab order');
      const labels = await previewFrame().evaluate(() =>
        [...document.querySelectorAll('[data-se-ui] > div')].filter((d) => d.style.display === 'block' && d.textContent && !d.style.background.includes('28, 126, 214')).map((d) => d.textContent),
      );
      expect('and draws its label', labels.length === 1 && labels[0] === '1', labels);

      // ---- 5. The library that works out names cannot be loaded ---------------------------------
      // (the file is held back when the page asks for it, as a network that fails would)
      await page.route(/dom-accessibility-api/, (route) => route.abort());
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab4 = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab4.getAttribute('aria-selected')) !== 'true') await tab4.click();
      await page.waitForTimeout(500);
      await check();
      expect('a failed check is told as an alert with its reason, and the status says that it failed', (await panel.getByRole('alert').filter({ hasText: 'The library that works out names could not be loaded' }).count()) === 1 && (await panel.getByRole('status').innerText()).trim() === 'The check failed');
      expect('a library that cannot be loaded is a note, not a result', (await panel.getByText('The library that works out names could not be loaded').count()) === 1 && (await panel.getByRole('group', { name: 'What to show' }).count()) === 0);
      expect('and nothing is drawn', (await previewFrame().evaluate(() => [...document.querySelectorAll('[data-se-ui] > div')].filter((d) => d.style.display === 'block' && d.textContent).length)) === 0);
      await page.unroute(/dom-accessibility-api/);

      // ---- 6. The labels are taken back while the library is coming in --------------------------
      // (the file is held back for a few seconds, so that the first check is still waiting for it)
      await page.route(/dom-accessibility-api/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 3500));
        await route.continue().catch(() => {});
      });
      // A story with a landmark, so that a check that is not dropped would draw a label (needs the A11yTemp fixture)
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-a11ytemp--landmarks', { timeout: 60000 });
      await page.reload();
      await frame.locator('#lm-main').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab5 = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab5.getAttribute('aria-selected')) !== 'true') await tab5.click();
      await page.waitForTimeout(500);
      await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
      await panel.getByText('Checking…').waitFor({ timeout: 5000 });
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/a11y-clear'));
      await page.waitForTimeout(6000);
      expect('a check that began before the labels were taken back is dropped: no label is drawn', (await previewFrame().evaluate(() => [...document.querySelectorAll('[data-se-ui] > div')].filter((d) => d.style.display === 'block' && d.textContent).length)) === 0);
      expect('and no result is shown', (await panel.getByRole('group', { name: 'What to show' }).count()) === 0);
      expect('and the preview says that it was cancelled', (await panel.getByText('The check was cancelled').count()) === 1);
      await page.unroute(/dom-accessibility-api/);

      // The console of the failed load is the browser's own
      expect('no console errors', errors.filter((e) => !/Failed to load resource|ERR_FAILED|dom-accessibility-api|Failed to fetch dynamically imported module/i.test(e)).length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`flow threw: ${String(error && error.stack ? error.stack : error).slice(0, 600)}`);
  }
  return out;
}
