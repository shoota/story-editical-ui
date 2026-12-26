// Accessibility outline (M8, `a11yOutline`), part 4: the panel and the canvas. What the lens
// buttons say (the counts of the report), what each lens draws over the canvas (a label for each
// row, with the words the panel's list has, and no label for what is not listed), that the labels
// are not part of the page for an assistive technology (each label is aria-hidden, the editor's own container is not, and no node of
// Chromium's accessibility tree has a label's words), that a row selects its element, that
// nothing is saved, written, or put on the story (the story's root and the session storage are the
// same before and after), that a page that changes after a check makes the result stale (a heading
// that comes in late, a click that changes a title) and takes the labels off, that Check again reads
// the page as it is, that Clear and a switch of story take everything away, and that the labels and
// the result survive edit mode. Writes no file. Fixture copied into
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
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const base = 'http://127.0.0.1:6007/?path=/story/screens-a11ytemp--';
      await page.setViewportSize({ width: 1500, height: 1100 });
      const previewFrame = () => page.frames().find((f) => f.url().includes('iframe.html'));
      const open = async (story) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await page.frameLocator('#storybook-preview-iframe').locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
        await page.evaluate(() => {
          window.__a11y = [];
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/a11y-done', (m) => window.__a11y.push(m));
        });
      };
      const checkButton = () => panel.getByRole('button', { name: /^Check (accessibility|again)$/ });
      const check = async () => {
        const before = await page.evaluate(() => window.__a11y.length);
        await checkButton().click();
        await page.waitForFunction((n) => window.__a11y.length > n, before, { timeout: 20000 });
        await page.waitForTimeout(300);
        return page.evaluate(() => window.__a11y[window.__a11y.length - 1]);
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
        await page.waitForTimeout(300);
      };
      const lensButtons = async () => {
        const group = panel.getByRole('group', { name: 'What to show' });
        if (!(await group.count())) return null;
        return group.getByRole('button').evaluateAll((buttons) =>
          buttons.map((b) => ({ text: b.textContent.replace(/\s+/g, ' ').trim(), pressed: b.getAttribute('aria-pressed'), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true' })),
        );
      };
      const rootHtml = () => previewFrame().evaluate(() => document.querySelector('#storybook-root').innerHTML);
      const storage = () => page.evaluate(() => JSON.stringify(Object.entries(sessionStorage).sort()));
      const staleNote = () => panel.getByText('The page changed since this check').count();
      const axNames = async () => {
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send('Accessibility.enable');
          const { frameTree } = await cdp.send('Page.getFrameTree');
          const child = (frameTree.childFrames ?? []).find((f) => f.frame.url.includes('iframe.html'));
          const { nodes } = await cdp.send('Accessibility.getFullAXTree', { frameId: child.frame.id });
          return nodes.filter((n) => !n.ignored).map((n) => String(n.name?.value ?? ''));
        } finally {
          await cdp.detach();
        }
      };
      const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

      // ---- The headings story: lenses, labels, rows --------------------------------------------
      await open('headings');
      const html0 = await rootHtml();
      const storage0 = await storage();
      expect('before a check there is a button and nothing else', (await checkButton().count()) === 1 && (await lensButtons()) === null);
      expect('before a check the canvas has no label', (await labels()).length === 0);
      const answer = await check();
      const report = answer.report;
      // The button is named by the words it shows, and a person who cannot see is told that the check is over
      expect('after a check the button is named "Check again", as it reads', (await panel.getByRole('button', { name: 'Check again', exact: true }).count()) === 1);
      expect('and a status says that the check finished', (await panel.getByRole('status').innerText()).trim() === 'Check finished');
      out.data.counts = [report.landmarkCount, report.headingCount, report.tabCount, report.nameCount, report.unnamedCount];
      const buttons = await lensButtons();
      out.data.buttons = buttons;
      const count = (name) => Number(buttons?.find((b) => b.text.startsWith(name))?.text.match(/\d+/)?.[0]);
      expect('the lens buttons carry the counts of the report',
        count('Landmarks') === report.landmarkCount && count('Headings') === report.headingCount && count('Tab order') === report.tabCount && count('Names') === report.nameCount, buttons);
      expect('Landmarks is the lens that is on', buttons?.find((b) => b.text.startsWith('Landmarks'))?.pressed === 'true', buttons);
      expect('the landmarks lens draws nothing here (there are none)', (await labels()).length === 0, await labels());

      await lens('Headings');
      const headingLabels = await labels();
      const expected = report.headings.map((row) => cut(row.name ? `h${row.level} · ${row.name}` : `h${row.level}`, 60));
      out.data.headingLabels = headingLabels;
      expect('the headings lens draws a label for each heading, in the words of the panel', JSON.stringify(headingLabels) === JSON.stringify(expected), { headingLabels, expected });
      const hiding = await previewFrame().evaluate(() => {
        const container = document.querySelector('[data-se-ui]');
        const shown = [...container.children].filter((d) => d.style.display === 'block' && /^h\d/.test(d.textContent));
        return { container: container.getAttribute('aria-hidden'), labels: shown.length, hidden: shown.filter((d) => d.getAttribute('aria-hidden') === 'true').length };
      });
      expect('each label is hidden from assistive technology, and the editor\'s container is not', hiding.labels > 0 && hiding.hidden === hiding.labels && hiding.container === null, hiding);
      const names = await axNames();
      expect("no node of Chromium's accessibility tree has a label's words", !names.some((n) => /^h\d( · |$)/.test(n) && headingLabels.includes(n)), names.filter((n) => /^h\d · /.test(n)));
      const list = panel.getByRole('list', { name: 'Headings' });
      expect('the list has a row for each heading', (await list.getByRole('listitem').count()) === report.headings.length);
      const findings = panel.getByRole('list', { name: 'Findings' });
      const headingKinds = new Set(['no-h1', 'many-h1', 'skipped-level', 'empty-heading']);
      expect('the findings are those of the lens', (await findings.getByRole('listitem').count()) === report.findings.filter((f) => headingKinds.has(f.kind)).length);
      expect('the pressed lens is the headings one', (await lensButtons()).find((b) => b.text.startsWith('Headings')).pressed === 'true');

      // A row selects its element
      await list.getByRole('button', { name: 'A skipped level' }).click();
      await page.waitForTimeout(500);
      const selectBox = await previewFrame().evaluate(() => {
        const box = [...document.querySelectorAll('[data-se-ui] > div')].find((b) => b.style.border.includes('28, 126, 214') && b.style.display === 'block');
        const r = box?.getBoundingClientRect();
        const t = document.getElementById('hd-4').getBoundingClientRect();
        return r ? { dx: Math.abs(r.x - t.x), dy: Math.abs(r.y - t.y), dw: Math.abs(r.width - t.width) } : null;
      });
      expect('a row selects its element on the canvas', selectBox && selectBox.dx <= 1 && selectBox.dy <= 1 && selectBox.dw <= 1, selectBox);
      expect('the labels stay while an element is selected', (await labels()).length === report.headings.length, (await labels()).length);

      // Tab order lens: numbers, in order
      await lens('Tab order');
      expect('a page with no Tab stops draws no number', (await labels()).length === 0);
      await lens('Names');
      const nameLabels = await labels();
      out.data.nameLabels = nameLabels;
      expect('the names lens labels the image in a heading', nameLabels.length === report.names.length && nameLabels.every((t) => /^img · /.test(t)), nameLabels);

      // Nothing is saved, written, or put on the story
      expect('the story is untouched', (await rootHtml()) === html0);
      expect('the session storage is untouched', (await storage()) === storage0, { before: storage0, after: await storage() });

      // Edit mode keeps the labels
      await lens('Headings');
      await tool.click();
      await page.waitForTimeout(500);
      expect('edit mode keeps the labels', (await labels()).length === report.headings.length, (await labels()).length);
      expect('edit mode keeps the result', (await staleNote()) === 0 && (await lensButtons()) !== null);
      // The editor's own text box is reachable for a screen reader: only the labels are hidden from it
      await previewFrame().locator('#hd-1').dblclick();
      await page.waitForTimeout(400);
      const boxes = await page.frameLocator('#storybook-preview-iframe').getByRole('textbox', { name: 'Edit text in place' }).count();
      expect('the in-place text editor is found by its role', boxes === 1, boxes);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      expect('and Escape leaves the story as it was', (await rootHtml()) === html0);
      await tool.click();
      await page.waitForTimeout(300);

      // Clear takes it all away
      await panel.getByRole('button', { name: 'Clear', exact: true }).click();
      await page.waitForTimeout(400);
      expect('Clear takes the labels off', (await labels()).length === 0, await labels());
      expect('Clear takes the result away', (await lensButtons()) === null && (await checkButton().count()) === 1);
      expect('the story is still untouched', (await rootHtml()) === html0);

      // ---- A page that changes ----------------------------------------------------------------
      await open('late');
      {
        const first = await check();
        const headings0 = first.report.headings.map((h) => h.name);
        out.data.late0 = headings0;
        expect('late: the heading that has not come in is not there', JSON.stringify(headings0) === JSON.stringify(['First title']), headings0);
        await lens('Headings');
        expect('late: a label for the heading', JSON.stringify(await labels()) === JSON.stringify(['h1 · First title']), await labels());
        // Our own drawing is not a change of the page
        await page.waitForTimeout(1500);
        expect('late: the drawing of the labels did not make the result stale', (await staleNote()) === 0);
        // The heading comes in after 6 s
        await panel.getByText('The page changed since this check').waitFor({ timeout: 12000 });
        expect('late: a heading that came in makes the result stale', (await staleNote()) === 1);
        expect('late: and takes the labels off', (await labels()).length === 0, await labels());
        const stale = await lensButtons();
        expect('late: the lens buttons wait for a new check', stale?.every((b) => b.disabled), stale);
        await panel.getByRole('group', { name: 'What to show' }).getByRole('button', { name: /^Headings/ }).click({ force: true });
        await page.waitForTimeout(300);
        expect('late: a click on one of them draws nothing', (await labels()).length === 0, await labels());
        const again = await check();
        const headings1 = again.report.headings.map((h) => h.name);
        expect('late: Check again sees the heading', JSON.stringify(headings1) === JSON.stringify(['First title', 'Came in late']), headings1);
        expect('late: and the result is fresh', (await staleNote()) === 0);
        await lens('Headings');
        expect('late: two labels', JSON.stringify(await labels()) === JSON.stringify(['h1 · First title', 'h2 · Came in late']), await labels());
        // A click in the story that changes a title
        await page.frameLocator('#storybook-preview-iframe').getByRole('button', { name: 'Change the title' }).click();
        await panel.getByText('The page changed since this check').waitFor({ timeout: 5000 });
        expect('late: a text that changed makes the result stale', (await staleNote()) === 1);
        expect('late: and a status says that the results are out of date', (await panel.getByRole('status').innerText()).trim() === 'The results are out of date');
        expect('late: and the labels go', (await labels()).length === 0, await labels());
        const third = await check();
        expect('late: Check again reads the new title', third.report.headings[0]?.name === 'Second title', third.report.headings);
        await lens('Headings');
        expect('late: and draws it', (await labels())[0] === 'h1 · Second title', await labels());
      }

      // ---- A switch of story takes everything away -------------------------------------------
      {
        const item = page.locator('[data-item-id="screens-a11ytemp--tabs"]');
        expect('the sidebar has the next story', (await item.count()) === 1);
        await item.click();
        await page.frameLocator('#storybook-preview-iframe').locator('#tb-root').waitFor({ timeout: 30000 });
        await page.waitForTimeout(800);
        expect('a switch of story takes the result away', (await lensButtons()) === null && (await checkButton().count()) === 1);
        expect('and the labels', (await labels()).length === 0, await labels());
        const next = await check();
        await lens('Tab order');
        const tabLabels = await labels();
        out.data.tabLabels = tabLabels;
        expect('the next story is read as itself', next.report.storyId === 'screens-a11ytemp--tabs' && next.report.tabCount === 23, { id: next.report.storyId, tabs: next.report.tabCount });
        expect('the Tab lens numbers the stops in order', JSON.stringify(tabLabels) === JSON.stringify(Array.from({ length: next.report.tabs.length }, (_, i) => String(i + 1))), tabLabels);
        const rowTabs = await idsOf(next.report.tabs.map((r) => r.target.selector));
        expect('the rows of a story with ids map to them', rowTabs.every((id) => id && !id.startsWith('(')), rowTabs);

        // Away and back: what was found about a story is not there when it comes back
        await page.locator('[data-item-id="screens-a11ytemp--landmarks"]').click();
        await page.frameLocator('#storybook-preview-iframe').locator('#lm-root').waitFor({ timeout: 30000 });
        await page.waitForTimeout(500);
        await page.locator('[data-item-id="screens-a11ytemp--tabs"]').click();
        await page.frameLocator('#storybook-preview-iframe').locator('#tb-root').waitFor({ timeout: 30000 });
        await page.waitForTimeout(800);
        expect('a story that is back has no result from before', (await lensButtons()) === null && (await checkButton().count()) === 1);
        expect('and no labels', (await labels()).length === 0, await labels());

        // An answer that comes after the page has moved on: the story with 25,000 elements takes
        // about a second to read, and the next story is picked in the sidebar before that is over
        await page.locator('[data-item-id="screens-a11ytemp--many"]').click();
        await page.frameLocator('#storybook-preview-iframe').locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1500);
        await checkButton().click();
        await page.locator('[data-item-id="screens-a11ytemp--landmarks"]').click();
        await page.frameLocator('#storybook-preview-iframe').locator('#lm-root').waitFor({ timeout: 30000 });
        await page.waitForTimeout(3500);
        await page.locator('[data-item-id="screens-a11ytemp--many"]').click();
        await page.frameLocator('#storybook-preview-iframe').locator('#storybook-root *').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1000);
        expect('an answer that came after the story was left is not shown when it is back', (await lensButtons()) === null && (await checkButton().count()) === 1);
        expect('and it drew nothing', (await labels()).length === 0, await labels());
      }

      // ---- The labels follow what is inside a box that scrolls --------------------------------------
      {
        await page.goto(`${base}scroller`, { timeout: 60000 });
        await page.frameLocator('#storybook-preview-iframe').locator('#sc-box').waitFor({ timeout: 60000 });
        await page.waitForTimeout(1500);
        const tab3 = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab3.getAttribute('aria-selected')) !== 'true') await tab3.click();
        await page.waitForTimeout(500);
        await page.evaluate(() => {
          window.__a11y = [];
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/a11y-done', (m) => window.__a11y.push(m));
        });
        await check();
        await lens('Tab order');
        const offsets = () =>
          previewFrame().evaluate(() =>
            ['sc-1', 'sc-2', 'sc-3'].map((id, i) => {
              const r = document.getElementById(id).getBoundingClientRect();
              const l = [...document.querySelectorAll('[data-se-ui] > div')].filter((d) => d.style.display === 'block' && d.textContent === String(i + 1))[0];
              const t = l?.getBoundingClientRect().top;
              // The label is 18px above its element, or 2px inside it when there is no room above
              return t === undefined ? null : Math.min(Math.abs(t - (r.top - 18)), Math.abs(t - (r.top + 2)));
            }),
          );
        const before = await offsets();
        expect('scroller: a label for each button, on its button', before.every((d) => d !== null && d <= 1.5), before);
        await previewFrame().evaluate(() => { document.getElementById('sc-box').scrollTop = 70; });
        await page.waitForTimeout(500);
        const after = await offsets();
        out.data.scroller = { before, after };
        expect('scroller: a scroll inside the story is not a change of the page', (await staleNote()) === 0);
        expect('scroller: and the labels went with the buttons', after.every((d) => d !== null && d <= 1.5), after);
      }

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`flow threw: ${String(error && error.stack ? error.stack : error).slice(0, 600)}`);
  }
  return out;
}
