// Accessibility outline (M8, `a11yOutline`), part 3: what the check does not look into, and where
// it looks beyond the story's root. Media (audio, video with controls, an image map: counted, not
// listed), a frame (a Tab stop, its inside not read), a shadow tree (counted, not entered), a modal
// dialog in the body (the rest of the page is inert: the dialog is all there is, for the outline
// and for Tab, and Chromium's tree agrees), and a portal that is not modal (the story and the portal
// both). The panel says what was not looked into. Rows are mapped to ids by their selectors, and the
// Tab order is the real key's. Writes no file. Fixture copied into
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
        await page.waitForTimeout(2000);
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
        await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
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
      const ids = async (rows) => idsOf(rows.map((row) => row.target.selector));
      const axTree = async () => {
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send('DOM.enable');
          await cdp.send('Accessibility.enable');
          const { frameTree } = await cdp.send('Page.getFrameTree');
          const child = (frameTree.childFrames ?? []).find((f) => f.frame.url.includes('iframe.html'));
          const { nodes } = await cdp.send('Accessibility.getFullAXTree', { frameId: child.frame.id });
          const result = [];
          for (const node of nodes) {
            if (node.ignored || !node.backendDOMNodeId) continue;
            let id = '';
            try {
              const { node: dom } = await cdp.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId });
              const attributes = dom.attributes ?? [];
              const at = attributes.indexOf('id');
              id = at >= 0 ? attributes[at + 1] : '';
            } catch {
              continue;
            }
            if (!id) continue;
            const level = node.properties?.find((p) => p.name === 'level')?.value?.value;
            result.push({ id, role: String(node.role?.value ?? ''), name: String(node.name?.value ?? ''), level });
          }
          return result;
        } finally {
          await cdp.detach();
        }
      };
      // Press Tab from the top of the manager until the preview has the focus, then write down the
      // focused element after every press until the focus leaves it again
      const realTab = async (limit) => {
        await page.evaluate(() => document.activeElement?.blur?.());
        const seen = [];
        let entered = false;
        for (let press = 0; press < 120; press++) {
          await page.keyboard.press('Tab');
          const state = await previewFrame().evaluate(() => {
            const el = document.activeElement;
            return { focus: document.hasFocus(), id: !el || el === document.body ? '(body)' : el.id || `(${el.localName})` };
          });
          if (state.focus && state.id !== '(body)') {
            entered = true;
            if (seen.includes(state.id)) break;
            seen.push(state.id);
          } else if (entered) break;
          if (seen.length > limit + 6) break;
        }
        return seen;
      };
      const noteText = async () => (await panel.getByText(/looked at\./).first().innerText()).replace(/\s+/g, ' ');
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

      // ---- Media, a frame, an image map ---------------------------------------------------------
      await open('media');
      {
        const answer = await check();
        expect('media: answered', answer?.ok === true, answer);
        const report = answer.report;
        out.data.media = { skipped: report.skipped, tabs: await ids(report.tabs), names: await ids(report.names) };
        expect('media: audio, video with controls and an image map area are counted', report.skipped.media === 3, report.skipped);
        expect('media: a frame is counted', report.skipped.frames === 1, report.skipped);
        const tabIds = await ids(report.tabs);
        expect('media: the frame is a Tab stop and so is the button after it', tabIds.includes('md-iframe') && tabIds.includes('md-button'), tabIds);
        expect('media: a video with no controls is not a stop', !tabIds.includes('md-video-plain'), tabIds);
        const text = await noteText();
        expect('media: the panel says what was not looked into', /Not looked into: 1 frame, 3 audio, video or image map controls\./.test(text), text);
        expect('media: nothing was cut short', report.truncated === false);
      }

      // ---- A shadow tree ------------------------------------------------------------------------
      await open('shadow');
      {
        const answer = await check();
        const report = answer.report;
        const headings = await ids(report.headings);
        const tabs = await ids(report.tabs);
        out.data.shadow = { skipped: report.skipped, headings, tabs };
        expect('shadow: counted', report.skipped.shadow === 1, report.skipped);
        expect('shadow: its heading is not listed, the one before it is', JSON.stringify(headings) === JSON.stringify(['sh-1']), headings);
        expect('shadow: its button is not listed, the one after it is', JSON.stringify(tabs) === JSON.stringify(['sh-after']), tabs);
        const text = await noteText();
        expect('shadow: the panel says so', /Not looked into: 1 shadow tree\./.test(text), text);
      }

      // ---- A modal dialog in the body: the rest of the page is inert --------------------------
      await open('portal');
      {
        const answer = await check();
        const report = answer.report;
        const headings = await ids(report.headings);
        const tabs = await ids(report.tabs);
        const names = await ids(report.names);
        const tree = await axTree();
        const theirHeadings = tree.filter((n) => n.role === 'heading' && n.id.startsWith('pt-')).map((n) => n.id);
        const seen = await realTab(tabs.length);
        out.data.portal = { headings, tabs, names, theirHeadings, seen, selectors: report.headings.map((r) => r.target.selector) };
        expect('portal: only the dialog is outlined', JSON.stringify(headings) === JSON.stringify(['pt-dialog-title']), headings);
        expect("portal: Chromium's tree has the same heading", JSON.stringify(theirHeadings) === JSON.stringify(headings), theirHeadings);
        expect('portal: only the dialog has a Tab stop', JSON.stringify(tabs) === JSON.stringify(['pt-dialog-button']), tabs);
        expect('portal: the real key goes where the report says', JSON.stringify(seen) === JSON.stringify(tabs), { seen, tabs });
        expect('portal: the dialog is named', JSON.stringify(names) === JSON.stringify(['pt-dialog', 'pt-dialog-button']) , names);
        expect('portal: the selector of a row in the body starts at the body', report.headings[0]?.target.selector.startsWith('body >'), report.headings[0]?.target.selector);
      }

      // ---- A portal that is not modal: the story and the portal -----------------------------------
      await open('portal-open');
      {
        const answer = await check();
        const report = answer.report;
        const headings = await ids(report.headings);
        const tabs = await ids(report.tabs);
        const names = await ids(report.names);
        const tree = await axTree();
        const theirNames = tree.filter((n) => ['dialog', 'button'].includes(n.role) && n.id.startsWith('po-')).map((n) => [n.id, n.role, n.name]);
        const seen = await realTab(tabs.length);
        out.data.portalopen = { headings, tabs, names, theirNames, seen };
        expect('portalopen: the story heading is listed', JSON.stringify(headings) === JSON.stringify(['po-title']), headings);
        expect('portalopen: the portal button is a Tab stop', JSON.stringify(tabs) === JSON.stringify(['po-button']), tabs);
        expect('portalopen: the real key goes there', JSON.stringify(seen) === JSON.stringify(tabs), { seen, tabs });
        expect('portalopen: the portal and its button have names', JSON.stringify(names) === JSON.stringify(['po-popover', 'po-button']), names);
        const mine = report.names.map((r, i) => [names[i], r.role, r.name]);
        expect("portalopen: Chromium agrees about the names", JSON.stringify(mine) === JSON.stringify(theirNames), { mine, theirNames });
      }

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`flow threw: ${String(error && error.stack ? error.stack : error).slice(0, 600)}`);
  }
  return out;
}
