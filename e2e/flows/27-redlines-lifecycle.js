// Redlines (M8, `redlines`), part 2: how long it lasts and what it leaves alone. The switch stays
// on while another element is selected; the distances follow the page scrolling and a scroller
// inside it; a fixed box in a portal can be measured; a hover that comes from the Layers list in
// the panel (not from the pointer on the canvas) draws them too, and one that comes outside edit
// mode does not; leaving edit mode takes them off, and the switch is still on when it is back; a
// reload starts with the switch off in the panel as in the preview; drawing them does not make a
// contrast check "out of date" (nothing of the page is touched; no accessibility check is run here);
// the preview document is the same text before the first distance and after all of it. Port 6007; the fixture is
// e2e/fixtures/RedlinesTemp.stories.tsx (copied into examples/radix-themes/src/screens/ for the run).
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
      const url = 'http://127.0.0.1:6007/?path=/story/screens-redlinestemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(url, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#rl-a').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const boxOf = (id) =>
        frame.locator(`#rl-${id}`).evaluate((e) => {
          const b = e.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
        });
      const drawn = () =>
        frame.locator('body').evaluate(() => {
          const shown = [...document.querySelectorAll('[data-se-redline]')].filter((e) => e.style.display === 'block');
          const rect = (e) => {
            const b = e.getBoundingClientRect();
            return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
          };
          return {
            lines: shown.filter((e) => e.dataset.seRedline === 'line').map(rect),
            labels: shown.filter((e) => e.dataset.seRedline === 'label').map((e) => e.textContent).sort(),
          };
        });
      const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
      const at = async (id, position) => {
        await frame.locator(`#rl-${id}`).hover({ force: true, position });
        await page.waitForTimeout(250);
        return drawn();
      };
      const pick = async (id) => {
        await frame.locator(`#rl-${id}`).click({ force: true });
        await page.waitForTimeout(400);
      };
      const toggle = () => panel.getByRole('button', { name: 'Show distances' });
      const pressed = async () => (await toggle().getAttribute('aria-pressed')) === 'true';
      const editing = async () => (await tool.getAttribute('aria-pressed')) === 'true';
      const setEditing = async (on) => {
        if ((await editing()) !== on) await tool.click();
        await page.waitForTimeout(600);
      };
      const document_ = () => frame.locator('html').evaluate((html) => html.outerHTML.replace(/<div data-se-ui[\s\S]*?<\/div>\s*<\/html>/, '</html>'));

      // ---- the switch stays on while another element is selected -------------------------------------
      await setEditing(true);
      await pick('a');
      // The page as it is before any distance was drawn (the pointer has not been over anything yet)
      const htmlStart = await document_();
      await toggle().click();
      expect('the switch is on', await pressed());
      let d = await at('b');
      expect('a to b is 50', JSON.stringify(d.labels) === '["50"]', d.labels);
      await pick('c');
      expect('after another element is selected the switch is still on', await pressed());
      d = await at('a', { x: 80, y: 30 });
      expect('and c to a (a column) is 40', JSON.stringify(d.labels) === '["40"]', d.labels);

      // ---- scrolling: the page ---------------------------------------------------------------------------
      await pick('a');
      d = await at('b');
      const before = d.lines[0];
      await frame.locator('html').evaluate(() => window.scrollTo(0, 40));
      await page.waitForTimeout(300);
      d = await drawn();
      const A = await boxOf('a');
      const B = await boxOf('b');
      out.data.page = { before, after: d.lines[0], A, B };
      expect('after the page scrolls 40 px the distance is the same', JSON.stringify(d.labels) === '["50"]', d.labels);
      expect('and the segment moved with it, to where the boxes are now', d.lines.length === 1 && near(d.lines[0].top, (Math.max(A.top, B.top) + Math.min(A.bottom, B.bottom)) / 2, 1) && near(d.lines[0].left, A.right) && near(d.lines[0].right, B.left), { line: d.lines[0], A, B });
      expect('by 40 px', before && d.lines[0] && near(before.top - d.lines[0].top, 40, 1), { before, after: d.lines[0] });
      await frame.locator('html').evaluate(() => window.scrollTo(0, 0));

      // ---- scrolling: a scroller inside the page ---------------------------------------------------------
      await pick('j');
      d = await at('k');
      const first = d.lines[0];
      expect('j to k (inside a scroller) is 40', JSON.stringify(d.labels) === '["40"]', d.labels);
      await frame.locator('#rl-s').evaluate((e) => { e.scrollTop = 15; });
      await page.waitForTimeout(300);
      // In Chromium the lines are read as they are, with the pointer where it was. In WebKit they were then measured to
      // other elements (the labels were 10, 10, 110 and 460, and not 40), so there the pointer is put back on k, which
      // has moved with the scroll, before they are read: what is held is that the lines follow the boxes
      if (page.context().browser().browserType().name() !== 'chromium') await at('k');
      d = await drawn();
      const J = await boxOf('j');
      const K = await boxOf('k');
      expect('after the scroller scrolls 15 px the distance is the same', JSON.stringify(d.labels) === '["40"]', d.labels);
      expect('and the segment follows the boxes', d.lines.length === 1 && first && near(first.top - d.lines[0].top, 15, 1) && near(d.lines[0].left, J.right) && near(d.lines[0].right, K.left), { first, now: d.lines[0], J, K });
      await frame.locator('#rl-s').evaluate((e) => { e.scrollTop = 0; });

      // ---- a fixed box in a portal, outside the story's root ----------------------------------------------
      await pick('a');
      d = await at('portal');
      const Pt = await boxOf('portal');
      const Aa = await boxOf('a');
      const expected = [String(Pt.left - Aa.right), String(Pt.top - Aa.bottom)].sort();
      expect('a to a box in a portal is measured as the browser has them', JSON.stringify(d.labels) === JSON.stringify(expected), { labels: d.labels, expected });

      // ---- the switch works both ways ------------------------------------------------------------------------------
      await pick('a');
      await toggle().click();
      expect('clicking the switch again turns it off', !(await pressed()));
      d = await at('b');
      expect('and then nothing is drawn', d.labels.length === 0 && d.lines.length === 0, d);
      await toggle().click();
      expect('clicking it once more turns it on', await pressed());
      d = await at('b');
      expect('and it draws again', JSON.stringify(d.labels) === '["50"]', d.labels);

      // ---- a hover that comes from the panel -----------------------------------------------------------------
      await pick('a');
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__hovers = [];
        const send = channel.emit.bind(channel);
        channel.emit = (name, ...args) => {
          if (name === 'story-editor/hover-element') window.__hovers.push(args[0]);
          return send(name, ...args);
        };
      });
      const tree = panel.getByRole('tree', { name: 'Layers' });
      const rows = tree.getByRole('treeitem');
      const count = await rows.count();
      out.data.rows = count;
      expect('the Layers list has rows', count > 8, count);
      const seen = [];
      let rowForB;
      for (let i = 0; i < Math.min(count, 16); i++) {
        await rows.nth(i).hover();
        await page.waitForTimeout(200);
        const there = await drawn();
        seen.push(there.labels.join('+'));
        if (JSON.stringify(there.labels) === '["50"]' && rowForB === undefined) rowForB = i;
      }
      out.data.rowLabels = seen;
      expect('hovering a row of the Layers list draws the distance to its element (one of them is b, 50)', rowForB !== undefined, seen);
      await panel.getByRole('heading', { name: 'Layers' }).hover();
      await page.waitForTimeout(250);
      d = await drawn();
      expect('and when the pointer leaves the list, nothing is drawn', d.labels.length === 0, d);
      const hovers = await page.evaluate(() => window.__hovers.filter(Boolean));
      const sentOne = hovers.find((h) => h && h.selector);
      expect('the manager sent the hover with a story and a selector', Boolean(sentOne && typeof sentOne.storyId === 'string' && typeof sentOne.selector === 'string'), hovers.slice(0, 2));

      // ---- while the text is edited in place, the pointer is the editor's: no distance ------------------------
      // (a hover from the pointer is not even followed then; a hover from the Layers list is, so that is the one to try)
      await pick('txt');
      await frame.locator('#rl-txt').dblclick({ force: true });
      await page.waitForTimeout(500);
      expect('the text editor is open on the box with text', (await frame.locator('[data-se-ui] textarea, [data-se-ui] input').count()) > 0);
      await rows.nth(rowForB ?? 0).hover();
      await page.waitForTimeout(250);
      d = await drawn();
      expect('while it is open, hovering a row of the Layers list draws no distance', d.labels.length === 0 && d.lines.length === 0, d);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      expect('the text editor is closed', (await frame.locator('[data-se-ui] textarea, [data-se-ui] input').count()) === 0);
      await rows.nth(0).hover();
      await rows.nth(rowForB ?? 0).hover();
      await page.waitForTimeout(250);
      d = await drawn();
      expect('and after it is closed, the same row does (txt to b is a diagonal)', d.labels.length === 2, d.labels);

      // ---- leaving edit mode takes them off; a hover from the panel outside edit mode draws nothing ----------
      await pick('a');
      await rows.nth(rowForB ?? 0).hover();
      await page.waitForTimeout(200);
      d = await drawn();
      expect('(drawn from the list again)', JSON.stringify(d.labels) === '["50"]', d.labels);
      // Edit mode is left by a message, so that the pointer stays in the list (a click on the toolbar would take it out
      // and the list would clear the hover by itself)
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/set-edit-mode', { enabled: false }));
      await page.waitForTimeout(400);
      d = await drawn();
      expect('leaving edit mode takes the distances off the canvas', d.labels.length === 0, d);
      expect('(the manager follows)', !(await editing()));
      const sent = await page.evaluate(() => window.__hovers.filter(Boolean).slice(-1)[0]);
      await page.evaluate((payload) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/hover-element', payload), sent);
      await page.waitForTimeout(300);
      d = await drawn();
      expect('a hover that comes from the panel outside edit mode draws no distance', d.labels.length === 0, d);
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/hover-element', null));

      // ---- back in edit mode the switch is still on ---------------------------------------------------------------
      await setEditing(true);
      await pick('a');
      expect('back in edit mode, the switch is still on', await pressed());
      d = await at('b');
      expect('and it draws', JSON.stringify(d.labels) === '["50"]', d.labels);

      // ---- drawing them touches nothing of the page ------------------------------------------------------------------
      // Every box has been pointed at by now, in all the ways above: the page is the text it was at the start
      const htmlNow = await document_();
      let firstDifference = -1;
      if (htmlNow !== htmlStart) {
        firstDifference = [...htmlNow].findIndex((c, i) => c !== htmlStart[i]);
        if (firstDifference < 0) firstDifference = Math.min(htmlNow.length, htmlStart.length);
      }
      expect('the preview document is the same text after all that drawing as before the first distance', htmlNow === htmlStart && htmlStart.length > 1000, { same: htmlNow === htmlStart, length: htmlStart.length, at: firstDifference, was: htmlStart.slice(Math.max(0, firstDifference - 60), firstDifference + 60), now: htmlNow.slice(Math.max(0, firstDifference - 60), firstDifference + 60) });
      // A contrast check is not made out of date by it
      await page.mouse.move(700, 20);
      const check = panel.getByRole('button', { name: 'Check contrast' });
      await check.click();
      // A finished check turns the button into "Check again"
      await panel.getByText('Check again', { exact: true }).waitFor({ timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1000);
      expect('a contrast check ran and has a report', (await panel.getByText('Check again', { exact: true }).count()) === 1);
      const staleNote = () => panel.getByText('The page changed since this check').count();
      expect('(not out of date yet)', (await staleNote()) === 0);
      d = await at('b');
      const drawnB = d.labels.slice();
      d = await at('c', { x: 140, y: 30 });
      const drawnC = d.labels.slice();
      d = await at('d');
      const drawnD = d.labels.slice();
      expect('(it drew a to b, a to c and a to d while the check was open)', JSON.stringify([drawnB, drawnC, drawnD]) === JSON.stringify([['50'], ['40'], ['120', '180']]), [drawnB, drawnC, drawnD]);
      await page.mouse.move(700, 20);
      await page.waitForTimeout(500);
      expect('drawing distances does not make the contrast check out of date', (await staleNote()) === 0);
      await toggle().click();
      await page.waitForTimeout(300);
      expect('switching them off does not either', (await staleNote()) === 0);
      await toggle().click();

      // ---- a story switch: both sides still agree --------------------------------------------------------------------
      const welcome = page.locator('[data-item-id="screens-welcome--default"]');
      if (!(await welcome.count())) await page.locator('[data-item-id="screens-welcome"]').first().click();
      await page.locator('[data-item-id="screens-welcome--default"]').first().click();
      await page.waitForTimeout(2500);
      await page.locator('[data-item-id="screens-redlinestemp--default"]').first().click().catch(async () => {
        await page.locator('[data-item-id="screens-redlinestemp"]').first().click();
        await page.locator('[data-item-id="screens-redlinestemp--default"]').first().click();
      });
      await frame.locator('#rl-a').waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      await setEditing(true);
      await pick('a');
      expect('after a story switch the switch is still on', await pressed());
      d = await at('b');
      expect('and the preview still draws (both sides kept it)', JSON.stringify(d.labels) === '["50"]', d.labels);

      // ---- a reload of the preview alone starts with it off: the panel is told, not left saying it is on -------------------
      await frame.locator('body').evaluate(() => location.reload());
      await frame.locator('#rl-a').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      await setEditing(true);
      await pick('a');
      expect('after the preview alone is reloaded the switch is off again', !(await pressed()));
      d = await at('b');
      expect('and nothing is drawn', d.labels.length === 0 && d.lines.length === 0, d);

      // ---- a reload of the whole page starts with it off, in the panel and in the preview --------------------------------
      await toggle().click();
      await page.reload();
      await frame.locator('#rl-a').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await setEditing(true);
      await pick('a');
      expect('after a reload the switch is off', !(await pressed()));
      d = await at('b');
      expect('and nothing is drawn', d.labels.length === 0 && d.lines.length === 0, d);
      await toggle().click();
      d = await at('b');
      expect('and the switch works again', JSON.stringify(d.labels) === '["50"]', d.labels);

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (e) {
    out.failed.push(`threw: ${String(e).slice(0, 500)}`);
  }
  return out;
}
