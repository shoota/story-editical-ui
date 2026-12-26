// Accessibility outline (M8, `a11yOutline`), part 1: the real design system. Every story of the
// Radix Themes example is checked, and what the addon says is compared with Chromium's own
// accessibility tree for the same page (CDP `Accessibility.getFullAXTree`): the landmarks, the
// headings and their levels, and the roles and names of the controls, for every element of the
// story (the elements have no ids here, so each is tagged with a `data-se-*` attribute, which the
// addon ignores, and found again in the tree by it); and the Tab order is compared with the real
// Tab key's. Also: the panel's counts are the report's, the labels on the canvas are the rows of
// the lens, a click on a row selects the element, the story's root is the same before and after (no
// attribute, no element), and a forced :hover (the pseudo states feature) makes the result stale.
// Writes no file. Port 6007.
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
      const base = 'http://127.0.0.1:6007/?path=/story/';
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
        await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
        await page.waitForFunction((n) => window.__a11y.length > n, before, { timeout: 20000 });
        await page.waitForTimeout(300);
        return page.evaluate(() => window.__a11y[window.__a11y.length - 1]);
      };
      // Tags every element of the story and of the body's other children (not the editor's own, not
      // Storybook's), and says, for a list of selectors, the tag of the element each points at
      const tagAll = () =>
        previewFrame().evaluate(() => {
          let n = 0;
          const tag = (el) => {
            el.setAttribute('data-se-chk', String(n++));
            for (const child of el.children) tag(child);
          };
          for (const child of document.body.children) {
            if (child.hasAttribute('data-se-ui') || child.classList.contains('sb-wrapper') || child.id === 'storybook-docs' || child.id === 'storybook-highlights-root') continue;
            if (['SCRIPT', 'STYLE'].includes(child.tagName)) continue;
            tag(child);
          }
          return n;
        });
      const keysOf = (selectors) =>
        previewFrame().evaluate((list) => {
          const root = document.querySelector('#storybook-root');
          return list.map((selector) => {
            try {
              const element = selector.startsWith('body')
                ? document.querySelector(selector)
                : root.querySelector(`:scope ${selector}`);
              return element ? element.getAttribute('data-se-chk') : null;
            } catch {
              return null;
            }
          });
        }, selectors);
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
            let key = null;
            try {
              const { node: dom } = await cdp.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId });
              const attributes = dom.attributes ?? [];
              const at = attributes.indexOf('data-se-chk');
              key = at >= 0 ? attributes[at + 1] : null;
            } catch {
              continue;
            }
            if (key === null) continue;
            const level = node.properties?.find((p) => p.name === 'level')?.value?.value;
            result.push({ key, role: String(node.role?.value ?? '').toLowerCase(), name: String(node.name?.value ?? ''), level });
          }
          return result;
        } finally {
          await cdp.detach();
        }
      };
      const realTab = async (limit) => {
        await page.evaluate(() => document.activeElement?.blur?.());
        const seen = [];
        let entered = false;
        for (let press = 0; press < 120; press++) {
          await page.keyboard.press('Tab');
          const state = await previewFrame().evaluate(() => {
            const el = document.activeElement;
            return { focus: document.hasFocus(), key: !el || el === document.body ? null : el.getAttribute('data-se-chk') };
          });
          if (state.focus && state.key !== null) {
            entered = true;
            if (seen.includes(state.key)) break;
            seen.push(state.key);
          } else if (entered) break;
          if (seen.length > limit + 6) break;
        }
        return seen;
      };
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

      const LANDMARKS = new Set(['banner', 'navigation', 'complementary', 'main', 'region', 'form', 'search', 'contentinfo']);
      const NAMED = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'img', 'dialog', 'alertdialog', 'iframe']);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      // A run can be cut in parts (a call of the browser tool must stay under two minutes): the
      // runner sets `globalThis.__a11yStories` to a part of the list, and `__a11yPseudo` to false
      const all = [
        'radix-badge--default',
        'radix-button--solid',
        'radix-button--soft',
        'radix-callout-root--default',
        'radix-callout-text--default',
        'radix-card--default',
        'radix-heading--default',
        'radix-text--default',
        'screens-welcome--default',
      ];
      const stories = globalThis.__a11yStories ?? all;
      let rowsSeen = 0;
      for (const story of stories) {
        await open(story);
        const html0 = await previewFrame().evaluate(() => document.querySelector('#storybook-root').innerHTML);
        const answer = await check();
        if (!answer?.ok) {
          expect(`${story}: answered`, false, answer);
          continue;
        }
        const report = answer.report;
        expect(`${story}: the answer is for this story`, report.storyId === story, report.storyId);
        expect(`${story}: nothing was cut short`, report.truncated === false, report.skipped);
        await tagAll();
        const kinds = { landmarks: report.landmarks, headings: report.headings, tabs: report.tabs, names: report.names };
        const keys = {};
        for (const [lensName, rows] of Object.entries(kinds)) {
          keys[lensName] = await keysOf(rows.map((r) => r.target.selector));
          expect(`${story}: every ${lensName} row finds its element`, keys[lensName].every((k) => k !== null), keys[lensName]);
        }
        const tree = await axTree();
        // Landmarks
        const mineL = report.landmarks.map((r, i) => [keys.landmarks[i], r.role, r.name]).sort();
        const theirL = tree.filter((n) => LANDMARKS.has(n.role) && !(n.role === 'form' && n.name === '')).map((n) => [n.key, n.role, n.name]).sort();
        expect(`${story}: the landmarks are Chromium's`, same(mineL, theirL), { mineL, theirL });
        // Headings
        const mineH = report.headings.map((r, i) => [keys.headings[i], r.level, r.name]).sort();
        const theirH = tree.filter((n) => n.role === 'heading').map((n) => [n.key, n.level, n.name]).sort();
        expect(`${story}: the headings are Chromium's`, same(mineH, theirH), { mineH, theirH });
        // Names
        const mineN = report.names.map((r, i) => [keys.names[i], r.role, r.name]).sort();
        const theirN = tree.map((n) => ({ ...n, role: n.role === 'image' ? 'img' : n.role })).filter((n) => NAMED.has(n.role)).map((n) => [n.key, n.role, n.name]).sort();
        expect(`${story}: the names are Chromium's`, same(mineN, theirN), { mineN, theirN });
        // Tab order
        const mineT = keys.tabs;
        const seen = await realTab(mineT.length);
        expect(`${story}: the Tab order is the real key's`, same(mineT, seen), { mineT, seen });
        rowsSeen += report.landmarks.length + report.headings.length + report.tabs.length + report.names.length;
        out.data[story] = { landmarks: report.landmarkCount, headings: report.headingCount, tabs: report.tabCount, names: report.nameCount, unnamed: report.unnamedCount, findings: report.findings.map((f) => f.kind) };

        // The counts in the panel, and a label for each row of a lens
        const group = panel.getByRole('group', { name: 'What to show' });
        const texts = await group.getByRole('button').evaluateAll((bs) => bs.map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
        const num = (prefix) => Number(texts.find((t) => t.startsWith(prefix))?.match(/\d+/)?.[0]);
        expect(`${story}: the panel's counts are the report's`, num('Landmarks') === report.landmarkCount && num('Headings') === report.headingCount && num('Tab order') === report.tabCount && num('Names') === report.nameCount, texts);
        await lens('Tab order');
        const tabLabels = await labels();
        expect(`${story}: a number on every stop, in order`, same(tabLabels, report.tabs.map((_, i) => String(i + 1))), tabLabels);
        await lens('Names');
        expect(`${story}: a label for every name`, (await labels()).length === report.names.length, { labels: await labels(), rows: report.names.length });
        // A tag is not part of the story as the editor sees it: the root is as it was, but for ours
        const html1 = await previewFrame().evaluate(() => document.querySelector('#storybook-root').innerHTML.replace(/ data-se-chk="\d+"/g, ''));
        expect(`${story}: the story is as it was (the tags apart)`, html1 === html0);
      }
      out.data.rowsCompared = rowsSeen;

      // ---- A forced state makes the result stale ------------------------------------------------
      if (globalThis.__a11yPseudo !== false) {
        await open('radix-button--solid');
        await check();
        await lens('Tab order');
        expect('a label on the button', (await labels()).length === 1);
        await tool.click();
        await page.waitForTimeout(400);
        await page.frameLocator('#storybook-preview-iframe').locator('#storybook-root button').first().click();
        await page.waitForTimeout(500);
        expect('selecting an element does not make the result stale', (await panel.getByText('The page changed since this check').count()) === 0 && (await labels()).length === 1, await labels());
        const hover = panel.getByRole('button', { name: ':hover' });
        if (await hover.count()) {
          await hover.first().click();
          await page.waitForTimeout(500);
          expect('a forced :hover makes the result stale', (await panel.getByText('The page changed since this check').count()) === 1);
          expect('and takes the labels off', (await labels()).length === 0, await labels());
        } else {
          expect('the pseudo state buttons are there to try', false, 'no :hover button');
        }
      }

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`flow threw: ${String(error && error.stack ? error.stack : error).slice(0, 600)}`);
  }
  return out;
}
