// Accessibility outline (M8, `a11yOutline`), part 2: the addon's answers against Chromium's own.
// For the stories of e2e/fixtures/A11yTemp.stories.tsx the flow asks the addon for its report
// through the panel (the answer is read from the channel, with its selectors), then asks Chromium
// what it thinks of the same page: the accessibility tree (CDP `Accessibility.getFullAXTree`) for
// the landmarks, the headings with their levels, and the roles and names of the controls, and the
// real Tab key (pressed, with the id of the focused element written down after each press) for the
// Tab order. Each row is mapped to an element id by its selector. Every element of the fixtures
// has an id, so a row that is missing, or one that should not be there, is named.
// Writes no file. The fixture is copied into examples/radix-themes/src/screens/ first and deleted
// afterwards. Port 6007.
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
      // The report as the preview sent it, with its selectors
      const check = async () => {
        const before = await page.evaluate(() => window.__a11y.length);
        await panel.getByRole('button', { name: /^Check (accessibility|again)$/ }).click();
        await page.waitForFunction((n) => window.__a11y.length > n, before, { timeout: 20000 });
        await page.waitForTimeout(300);
        const answer = await page.evaluate(() => window.__a11y[window.__a11y.length - 1]);
        return answer;
      };
      // Each selector of a report as the id of the element it points at (null when it points at none)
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

      // Chromium's accessibility tree for the preview, as { id, role, name, level, ignored }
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
            const role = String(node.role?.value ?? '');
            let id = '';
            try {
              const { node: dom } = await cdp.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId });
              const attributes = dom.attributes ?? [];
              const at = attributes.indexOf('id');
              id = at >= 0 ? attributes[at + 1] : '';
              if (!id) continue;
            } catch {
              continue;
            }
            const level = node.properties?.find((p) => p.name === 'level')?.value?.value;
            result.push({ id, role, name: String(node.name?.value ?? ''), level });
          }
          return result;
        } finally {
          await cdp.detach();
        }
      };

      const LANDMARKS = new Set(['banner', 'navigation', 'complementary', 'main', 'region', 'form', 'search', 'contentinfo']);
      // Where the addon and Chromium's tree differ on purpose, with the reason
      const known = {
        'lm-form':
          'Chromium lists a form with no name as role form; HTML-AAM and ARIA in HTML make it a landmark only with a name, so the addon does not list it',
        'nm-file':
          "A file input is a button that the browser names with its own text, in the browser's language (the same kind of difference as the reset button); the addon leaves it out of the names",
        'nm-none': 'A button with role none: ARIA ignores the role on an element that takes focus and Chromium names it; the library names it as nothing, so the addon leaves it out and counts it as a name it could not work out',
        'nm-link-none': 'A link with role presentation: the same',
        'nm-none-minus': 'A button with role none and tabindex -1: the same (it can take focus from script)',
        'nm-reset':
          "A reset button with no value is named by the browser's own word for it, in the browser's language; the library says Reset whatever the language is",
      };
      const compare = (label, mine, theirs, fields) => {
        // mine, theirs: Map id -> object
        for (const [id, row] of mine) {
          const other = theirs.get(id);
          if (!other) {
            expect(`${label}: ${id} is reported but Chromium has no such node`, false, row);
            continue;
          }
          for (const field of fields) {
            if (String(row[field]) === String(other[field])) continue;
            // The Chromium on the machine that ran this keeps a space at the end of a name that is made
            // of a wrapped inline element ('Wrapped '); a name that differs only there is the same name
            if (field === 'name' && String(row[field]).trim() === String(other[field]).trim()) {
              (out.data.spaceOnlyDifferences ??= []).push(id);
              continue;
            }
            if (known[id]) {
              (out.data.knownDifferences ??= {})[id] = { mine: row, chromium: other, reason: known[id] };
              continue;
            }
            expect(`${label}: ${id} ${field}`, false, { mine: row[field], chromium: other[field] });
          }
        }
        for (const [id, row] of theirs) {
          if (mine.has(id)) continue;
          if (known[id]) {
            (out.data.knownDifferences ??= {})[id] = { chromium: row, reason: known[id] };
            continue;
          }
          expect(`${label}: ${id} is in Chromium's tree but not in the report`, false, row);
        }
      };

      const analyze = async (story) => {
        await open(story);
        const answer = await check();
        expect(`${story}: the report arrives`, answer?.ok === true, answer);
        const report = answer.report;
        const tree = await axTree();
        const rowsWithIds = async (rows) => {
          const ids = await idsOf(rows.map((row) => row.target.selector));
          return rows.map((row, index) => ({ ...row, id: ids[index] }));
        };
        return {
          report,
          tree,
          landmarks: await rowsWithIds(report.landmarks),
          headings: await rowsWithIds(report.headings),
          tabs: await rowsWithIds(report.tabs),
          names: await rowsWithIds(report.names),
        };
      };

      // ---------------------------------------------------------------------------------------
      // Landmarks
      {
        const a = await analyze('landmarks');
        const mine = new Map(a.landmarks.map((row) => [row.id, { role: row.role, name: row.name }]));
        const theirs = new Map(
          a.tree
            .filter((node) => LANDMARKS.has(node.role) && node.id.startsWith('lm-'))
            .map((node) => [node.id, { role: node.role, name: node.name }]),
        );
        out.data.landmarks = { mine: [...mine], theirs: [...theirs], count: a.report.landmarkCount };
        compare('landmarks', mine, theirs, ['role', 'name']);
        expect('landmarks: no row for an element that has no id', a.landmarks.every((row) => row.id && !row.id.startsWith('(')), a.landmarks.map((r) => r.id));
        expect('landmarks: the count is the rows', a.report.landmarkCount === a.landmarks.length, a.report.landmarkCount);
        // What the fixture was written to show, whatever Chromium says
        const roleOf = (id) => mine.get(id)?.role;
        expect('landmarks: a top-level header is a banner', roleOf('lm-banner') === 'banner');
        expect('landmarks: a header in main is nothing', !mine.has('lm-main-header'));
        expect('landmarks: a footer in an article is nothing', !mine.has('lm-article-footer'));
        expect('landmarks: a top-level footer is contentinfo', roleOf('lm-contentinfo') === 'contentinfo');
        expect('landmarks: a section with no name is nothing', !mine.has('lm-section'));
        expect('landmarks: a section with a name is a region', roleOf('lm-section-named') === 'region');
        expect('landmarks: a section named by a heading is a region', roleOf('lm-section-labelled') === 'region' && mine.get('lm-section-labelled')?.name === 'Labelled by a heading');
        expect('landmarks: a form with no name is nothing', !mine.has('lm-form'));
        expect('landmarks: a form with a name is a form', roleOf('lm-form-named') === 'form');
        expect('landmarks: role=search and <search> are search', roleOf('lm-search') === 'search' && roleOf('lm-search-element') === 'search');
        expect('landmarks: the first word of a written role is the role', roleOf('lm-multi') === 'banner');
        expect('landmarks: an unknown first word is skipped', roleOf('lm-foo') === 'main');
        expect('landmarks: a written role is read in lower case', roleOf('lm-upper') === 'navigation');
        expect('landmarks: a region with no name is nothing', !mine.has('lm-region-bare'));
        expect('landmarks: hidden elements are not landmarks', ['lm-nav-hidden', 'lm-nav-none', 'lm-nav-aria', 'lm-nav-invisible', 'lm-nav-inert'].every((id) => !mine.has(id)));
        // Findings: more than one main (lm-main and lm-foo), more than one banner (lm-banner and lm-multi)
        const kinds = a.report.findings.map((f) => f.kind);
        out.data.landmarkFindings = kinds;
        expect('landmarks: two mains are a finding', kinds.includes('many-main'), kinds);
        expect('landmarks: two banners are a finding', kinds.includes('many-banner'), kinds);
        expect('landmarks: no finding about a missing main', !kinds.includes('no-main'), kinds);
      }

      // ---------------------------------------------------------------------------------------
      // Rules that an earlier review asked about: compared with Chromium, whatever it says
      {
        const a = await analyze('rules');
        const mine = new Map(a.landmarks.map((row) => [row.id, { role: row.role, name: row.name }]));
        const theirs = new Map(
          a.tree
            .filter((node) => LANDMARKS.has(node.role) && node.id.startsWith('rl-'))
            .map((node) => [node.id, { role: node.role, name: node.name }]),
        );
        out.data.rules = { mine: [...mine], theirs: [...theirs] };
        compare('rules', mine, theirs, ['role', 'name']);
        expect('rules: a section with only a title is a region named by it', mine.get('rl-section-title')?.role === 'region' && mine.get('rl-section-title')?.name === 'Titled section', mine.get('rl-section-title'));
        expect('rules: aria-hidden written in capitals hides, as Chromium reads it', !mine.has('rl-nav-upper-hidden') && !theirs.has('rl-nav-upper-hidden'));
        expect('rules: a header and a footer inside role=main are no banner and no contentinfo', !mine.has('rl-header-in-role-main') && !mine.has('rl-footer-in-role-main') && !theirs.has('rl-header-in-role-main') && !theirs.has('rl-footer-in-role-main'));
      }

      // ---------------------------------------------------------------------------------------
      // Headings
      {
        const a = await analyze('headings');
        const mine = new Map(a.headings.map((row) => [row.id, { level: row.level, name: row.name }]));
        const theirs = new Map(
          a.tree
            .filter((node) => node.role === 'heading' && node.id.startsWith('hd-'))
            .map((node) => [node.id, { level: node.level, name: node.name }]),
        );
        out.data.headings = { mine: [...mine], theirs: [...theirs] };
        compare('headings', mine, theirs, ['level', 'name']);
        const ordered = await previewFrame().evaluate((ids) => {
          const elements = ids.map((id) => document.getElementById(id));
          return elements.every(
            (el, i) => i === 0 || (elements[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
          );
        }, a.headings.map((r) => r.id));
        expect('headings: in the order of the page', ordered === true);
        const kinds = a.report.findings.map((f) => f.kind);
        out.data.headingFindings = kinds;
        expect('headings: a skipped level is a finding', kinds.includes('skipped-level'), kinds);
        expect('headings: an empty heading is a finding', kinds.includes('empty-heading'), kinds);
        expect('headings: two h1 are a finding', kinds.includes('many-h1'), kinds);
        expect('headings: a role without a level is a 2', mine.get('hd-role')?.level === 2);
        expect('headings: aria-level wins over the tag', mine.get('hd-h2-3')?.level === 3);
        expect('headings: hidden ones are not there', ['hd-hidden', 'hd-none', 'hd-aria', 'hd-invisible', 'hd-inert'].every((id) => !mine.has(id)));
        expect('headings: inside a presentation they still are', mine.has('hd-in-presentation'));
      }

      // ---------------------------------------------------------------------------------------
      // Tab order, against the real key
      {
        const a = await analyze('tabs');
        const mine = a.tabs.map((row) => row.id);
        // Press Tab from the top of the manager until the preview has the focus, then write down
        // the focused element after every press until the focus leaves it again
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
            seen.push(state.id);
          } else if (entered) break;
          if (seen.length > mine.length + 6) break;
        }
        out.data.tabs = { mine, seen };
        expect('tabs: the same stops in the same order as the real key', JSON.stringify(mine) === JSON.stringify(seen), { mine, seen });
        expect('tabs: two forms with a radio group of the same name are two stops, the first of each', mine.includes('tb-fa1') && mine.includes('tb-fb1') && !mine.includes('tb-fa2') && !mine.includes('tb-fb2'), mine);
        expect('tabs: the count is the rows', a.report.tabCount === a.tabs.length, a.report.tabCount);
        const byId = new Map(a.tabs.map((row) => [row.id, row]));
        expect('tabs: an element hidden from assistive technology is flagged', byId.get('tb-aria')?.hidden === true);
        expect('tabs: tabindex is kept on the rows', byId.get('tb-d4')?.tabindex === 2 && byId.get('tb-weird')?.tabindex === 3);
        const kinds = a.report.findings.map((f) => f.kind);
        expect('tabs: a positive tabindex is a finding', kinds.includes('positive-tabindex'), kinds);
        expect('tabs: a stop that is hidden from assistive technology is a finding', kinds.includes('hidden-focusable'), kinds);
        out.data.tabFindings = a.report.findings.filter((f) => f.kind === 'positive-tabindex' || f.kind === 'hidden-focusable').map((f) => [f.kind, f.target?.label]);
      }

      // ---------------------------------------------------------------------------------------
      // Names, against Chromium's names
      {
        const a = await analyze('names');
        const mine = new Map(a.names.map((row) => [row.id, { role: row.role, name: row.name }]));
        const NAMED = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'img', 'dialog', 'alertdialog', 'iframe']);
        const theirs = new Map(
          a.tree
            .map((node) => ({ ...node, role: node.role.toLowerCase() === 'image' ? 'img' : node.role.toLowerCase() }))
            .filter((node) => NAMED.has(node.role) && node.id.startsWith('nm-'))
            .map((node) => [node.id, { role: node.role, name: node.name }]),
        );
        out.data.rawTree = a.tree.filter((node) => ['nm-number-ph', 'nm-date', 'nm-file', 'nm-none', 'nm-none-disabled'].includes(node.id));
        out.data.names = { mine: [...mine], theirs: [...theirs], unnamed: a.report.unnamedCount };
        compare('names', mine, theirs, ['role', 'name']);
        expect('names: an image in a button is listed, as Chromium lists it', mine.get('nm-svg-img')?.name === 'Menu');
        expect('names: an image in a link is', mine.get('nm-link-img')?.name === 'Home');
        expect('names: a placeholder names a field with no label', mine.get('nm-placeholder')?.name === 'Search here');
        expect('names: an image with an empty alt is not listed', !mine.has('nm-img-decor'));
        // ARIA ignores a presentational role on an element that takes focus, and Chromium names it as the
        // control it is. The library does not: such an element is left out and counted as untold, not called unnamed
        expect('names: a button with role none is not listed, and not called unnamed', !mine.has('nm-none') && theirs.get('nm-none')?.name === 'Presented');
        expect('names: a link with role presentation is not listed either', !mine.has('nm-link-none') && theirs.get('nm-link-none')?.role === 'link');
        // The two above, and the one with tabindex -1 (focusable by script); an image with role presentation cannot take focus
        expect('names: the three are counted as names that could not be worked out', a.report.skipped.untold === 3, a.report.skipped);
        expect('names: a presented button with tabindex -1 is not listed, and Chromium names it', !mine.has('nm-none-minus') && theirs.get('nm-none-minus')?.role === 'button', theirs.get('nm-none-minus'));
        expect('names: an image with role presentation is not listed anywhere', !mine.has('nm-img-none') && !theirs.has('nm-img-none'));
        expect('names: a number field with no label is named by its placeholder, as Chromium names it', mine.get('nm-number-ph')?.name === 'Quantity' && theirs.get('nm-number-ph')?.name === 'Quantity', [mine.get('nm-number-ph'), theirs.get('nm-number-ph')]);
        expect('names: a disabled button with role none is not focusable, so it is not counted and not listed', !mine.has('nm-none-disabled') && !theirs.has('nm-none-disabled'));
        expect('names: a span with role none is nothing', !mine.has('nm-span-none') && !theirs.has('nm-span-none'));
        expect('names: a hidden control is not listed', !mine.has('nm-hidden'));
        expect('names: the count is the rows', a.report.nameCount === a.names.length, a.report.nameCount);
        const empty = a.names.filter((row) => row.name === '').map((row) => row.id);
        expect('names: unnamedCount is the rows with no name', a.report.unnamedCount === empty.length, { empty, count: a.report.unnamedCount });
        const kinds = a.report.findings.filter((f) => f.kind === 'no-name').length;
        expect('names: a finding for each control with no name', kinds === Math.min(empty.length, 100), { kinds, empty });
      }

      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`flow threw: ${String(error && error.stack ? error.stack : error).slice(0, 600)}`);
  }
  return out;
}
