// Accessibility outline (M8, `a11yOutline`), part 5: pages that are hard on the check. A page with
// aria-labelledby that points at itself, at each other, and at 5,000 ids at once; a name of 200,000
// letters; names that are markup and newlines; a heading that is markup. A thousand elements
// inside each other (a selector of 20 KB, which the editor never writes: it is not kept, and the
// count still says that the element is there; Chromium itself crashes in layout at 2,000 levels,
// so that is as deep as a page can be). Twenty-five thousand elements, more than the check
// walks: it stops at its limit, says so, and lists no more than 300 of each. Names are page-
// controlled text, so they are shown as text only (nothing in the panel or on the canvas is made
// from them; nothing runs), and the names Chromium works out for the cases that have an answer are
// the ones the addon reports. 2,000 buttons: the names stop at 1,500 and it says so. Each check answers in seconds. Writes no file. Fixture copied into
// examples/radix-themes/src/screens/ first. Port 6007.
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
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const base = 'http://127.0.0.1:6007/?path=/story/screens-a11ytemp--';
      await page.setViewportSize({ width: 1500, height: 1100 });
      const previewFrame = () => page.frames().find((f) => f.url().includes('iframe.html'));
      const open = async (story) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await page.frameLocator('#storybook-preview-iframe').locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
        await page.evaluate(() => {
          window.__a11y = [];
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/a11y-done', (m) => window.__a11y.push(m));
        });
      };
      const check = async () => {
        const before = await page.evaluate(() => window.__a11y.length);
        const started = Date.now();
        await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
        await page.waitForFunction((n) => window.__a11y.length > n, before, { timeout: 30000 });
        const ms = Date.now() - started;
        await page.waitForTimeout(300);
        return { answer: await page.evaluate(() => window.__a11y[window.__a11y.length - 1]), ms };
      };
      const idsOf = (selectors) =>
        previewFrame().evaluate((list) => {
          const root = document.querySelector('#storybook-root');
          return list.map((selector) => {
            try {
              const element = selector.startsWith('body')
                ? document.querySelector(selector)
                : root.querySelector(`:scope ${selector}`);
              return element ? element.id || `(${element.localName})` : null;
            } catch {
              return null;
            }
          });
        }, selectors);
      const labels = () =>
        previewFrame().evaluate(() =>
          [...document.querySelectorAll('[data-se-ui] > div')]
            .filter((d) => d.style.display === 'block' && d.textContent && !d.style.background.includes('28, 126, 214'))
            .map((d) => d.textContent),
        );
      const lens = async (name) => {
        await panel.getByRole('group', { name: 'What to show' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
        await page.waitForTimeout(400);
      };
      const axNamed = async () => {
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send('DOM.enable');
          await cdp.send('Accessibility.enable');
          const { frameTree } = await cdp.send('Page.getFrameTree');
          const child = (frameTree.childFrames ?? []).find((f) => f.frame.url.includes('iframe.html'));
          const { nodes } = await cdp.send('Accessibility.getFullAXTree', { frameId: child.frame.id });
          const result = new Map();
          for (const node of nodes) {
            if (node.ignored || !node.backendDOMNodeId) continue;
            const { node: dom } = await cdp.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId });
            const attributes = dom.attributes ?? [];
            const at = attributes.indexOf('id');
            const id = at >= 0 ? attributes[at + 1] : '';
            if (id.startsWith('cy-')) result.set(id, String(node.name?.value ?? ''));
          }
          return result;
        } finally {
          await cdp.detach();
        }
      };
      const pwned = async () => ({
        preview: await previewFrame().evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });

      // ---- Names that loop, that are huge, that are markup ---------------------------------------
      await open('cycle');
      {
        const { answer, ms } = await check();
        expect('cycle: answered', answer?.ok === true, answer);
        const report = answer.report;
        const ids = await idsOf(report.names.map((r) => r.target.selector));
        const mine = new Map(report.names.map((r, i) => [ids[i], r.name]));
        const theirs = await axNamed();
        out.data.cycle = { ms, skipped: report.skipped, rows: report.names.length, names: [...mine].map(([id, n]) => [id, n.slice(0, 40)]) };
        expect('cycle: answers in seconds', ms < 6000, ms);
        expect('cycle: nothing was cut short', report.truncated === false, report.truncated);
        for (const id of ['cy-a', 'cy-b', 'cy-self', 'cy-ok', 'cy-newlines', 'cy-markup']) {
          expect(`cycle: ${id} is named as Chromium names it`, mine.get(id) === theirs.get(id), { mine: mine.get(id), chromium: theirs.get(id) });
        }
        expect('cycle: a name with newlines is on one line', mine.get('cy-newlines') === 'one two three', mine.get('cy-newlines'));
        expect('cycle: markup is a name like any other', mine.get('cy-markup') === '<img src=x onerror=window.__pwned=1>', mine.get('cy-markup'));
        expect('cycle: 5,000 ids give a short name', mine.get('cy-many')?.startsWith('word word') && mine.get('cy-many').length <= 120, mine.get('cy-many')?.length);
        expect('cycle: 200,000 letters give a short name', mine.get('cy-huge')?.startsWith('WWWW') && mine.get('cy-huge').length <= 120, mine.get('cy-huge')?.length);
        expect('cycle: no name is longer than 120', report.names.every((r) => r.name.length <= 120));
        expect('cycle: no name has a newline', report.names.every((r) => !/[\r\n]/.test(r.name)));
        // Shown as text: in the panel, and on the canvas
        await lens('Names');
        const nameLabels = await labels();
        expect('cycle: the canvas shows the markup as text', nameLabels.some((t) => t.includes('<img src=x onerror=window.__pwned=1>')), nameLabels.map((t) => t.slice(0, 50)));
        expect('cycle: no label is longer than 60', nameLabels.every((t) => t.length <= 60), nameLabels.map((t) => t.length));
        await lens('Headings');
        expect('cycle: a heading that is markup is a label that is text', (await labels()).some((t) => t === 'h2 · <b>bold</b> heading'), await labels());
        const made = await previewFrame().evaluate(() => ({
          img: document.querySelectorAll('[data-se-ui] img').length,
          b: document.querySelectorAll('[data-se-ui] b').length,
          any: document.querySelectorAll('[data-se-ui] *:not(div)').length,
        }));
        expect('cycle: nothing was made from a name on the canvas', made.img === 0 && made.b === 0 && made.any === 0, made);
        await lens('Names');
        expect('cycle: no markup got into the panel', (await panel.locator('img').count()) === 0 && (await panel.locator('b', { hasText: 'bold' }).count()) === 0);
        expect('cycle: the markup is in the panel as text', (await panel.getByRole('list', { name: 'Names' }).innerText()).includes('<img src=x onerror=window.__pwned=1>'));
        const ran = await pwned();
        expect('cycle: and nothing ran', ran.preview === undefined && ran.manager === undefined, ran);
      }

      // ---- A thousand elements inside each other -------------------------------------------
      await open('deep');
      {
        const { answer, ms } = await check();
        expect('deep: answered', answer?.ok === true, answer);
        const report = answer.report;
        out.data.deep = { ms, skipped: report.skipped, tabCount: report.tabCount, tabRows: report.tabs.length, names: report.names.length, scanned: report.scanned, truncated: report.truncated };
        expect('deep: answers in seconds', ms < 6000, ms);
        expect('deep: the button is counted', report.tabCount === 1 && report.nameCount === 1, { tabs: report.tabCount, names: report.nameCount });
        expect('deep: all 1,000 levels were walked', report.scanned >= 1000 && report.truncated === false, { scanned: report.scanned, truncated: report.truncated });
        // The element is found, and the canvas labels it, though the path to it is too long for a row
        await lens('Names');
        const deepLabels = await labels();
        expect('deep: the canvas labels it', deepLabels.length === 1 && deepLabels[0] === 'button · Deep', deepLabels);
        const rows = report.tabs.length + report.names.length;
        expect('deep: a path of 1,000 steps is no row (the editor never writes one), and the count still says there is one', rows === 0 && report.tabCount === 1, { rows });
        expect('deep: so the message stays small', JSON.stringify(report).length < 5000, JSON.stringify(report).length);
        await lens('Names');
        expect('deep: the panel says that the list is shorter than the count', (await panel.getByText('Listed 0 of 1').count()) === 1, await panel.innerText().then((t) => t.slice(-300)));
      }

      // ---- More elements than the check will walk -----------------------------------------------
      await open('many');
      {
        const { answer, ms } = await check();
        expect('many: answered', answer?.ok === true, answer);
        const report = answer.report;
        out.data.many = { ms, scanned: report.scanned, truncated: report.truncated, tabCount: report.tabCount, tabRows: report.tabs.length, names: report.nameCount };
        expect('many: answers in seconds', ms < 8000, ms);
        expect('many: it stops at its limit and says so', report.truncated === true && report.scanned <= 20000, { scanned: report.scanned, truncated: report.truncated });
        expect('many: at most 300 rows of each', report.tabs.length <= 300 && report.names.length <= 300 && report.headings.length <= 300, { tabs: report.tabs.length, names: report.names.length });
        expect('many: the counts go on past the rows', report.tabCount > report.tabs.length || report.tabCount <= 300, { tabCount: report.tabCount, rows: report.tabs.length });
        const summary = (await panel.getByText(/looked at\./).first().innerText()).replace(/\s+/g, ' ');
        expect('many: the panel says it stopped', /The check stopped at its limit/.test(summary), summary);
        await lens('Tab order');
        expect('many: no more labels than rows', (await labels()).length <= 300, (await labels()).length);
        // The page is still the user's: it answers right away
        const quick = await previewFrame().evaluate(() => new Promise((resolve) => { const t = performance.now(); setTimeout(() => resolve(performance.now() - t), 0); }));
        expect('many: the page is not left busy', quick < 500, quick);
      }

      // ---- More names than the check will work out ---------------------------------------------------
      await open('buttons');
      {
        const { answer, ms } = await check();
        expect('buttons: answered', answer?.ok === true, answer);
        const report = answer.report;
        out.data.buttons = { ms, scanned: report.scanned, truncated: report.truncated, tabCount: report.tabCount, nameCount: report.nameCount, tabRows: report.tabs.length };
        expect('buttons: answers in seconds', ms < 6000, ms);
        // The heading of the story takes one of the 1,500 names, so 1,499 buttons are named
        expect('buttons: it stops working out names at its limit and says so', report.truncated === true && report.nameCount === 1499, { truncated: report.truncated, nameCount: report.nameCount });
        expect('buttons: a control past the limit is not called unnamed', report.unnamedCount === 0 && !report.findings.some((f) => f.kind === 'no-name'), { unnamed: report.unnamedCount, findings: report.findings.map((f) => f.kind) });
        expect('buttons: every stop of the Tab order is still counted', report.tabCount === 2000, report.tabCount);
        expect('buttons: at most 300 rows, all with a name', report.tabs.length === 300 && report.tabs.every((row) => row.name !== ''), report.tabs.length);
      }

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`flow threw: ${String(error && error.stack ? error.stack : error).slice(0, 600)}`);
  }
  return out;
}
