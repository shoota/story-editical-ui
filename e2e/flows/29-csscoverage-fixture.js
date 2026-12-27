// CSS coverage (M8, `cssCoverage`), part 1: the fixture. e2e/fixtures/CssCoverageTemp.stories.tsx is one
// screen that uses classes and tokens in every way the check has to tell apart, and the lists below
// are derived from that file's own comment (not read off a run). What the preview answers (read from
// the channel, whole) is compared with them name by name, and the panel is compared with the answer:
// the family `cc` says the numbers that the lists have, opens to the same names, and a story whose
// check was cut short or could not read everything says so. Port 6007; the fixture is copied into
// examples/radix-themes/src/screens/ for the run. Writes no file.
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
      await page.setViewportSize({ width: 1440, height: 1000 });

      const open = async (story) => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-csscoveragetemp--${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#cc-stage').waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'CSS coverage' }) });
      const check = async () => {
        await section.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      /** The answer of the preview, whole, as the page sends it */
      const ask = (storyId) =>
        page.evaluate(
          (storyId) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const requestId = `flow-${Math.random()}`;
              const on = (message) => {
                if (message.requestId !== requestId) return;
                channel.off('story-editor/csscoverage-done', on);
                resolve(message);
              };
              channel.on('story-editor/csscoverage-done', on);
              channel.emit('story-editor/csscoverage', { requestId, storyId });
            }),
          storyId,
        );
      const names = (list, re) => (list ?? []).filter((n) => re.test(n)).map((n) => n.replace(/^--cc-/, '').replace(/^cc-/, '')).sort();
      const cc = (report) => ({
        classes: { used: names(report.classes.used, /^cc-/), unused: names(report.classes.unused, /^cc-/) },
        tokens: { used: names(report.tokens.used, /^--cc-(?!many)/), unused: names(report.tokens.unused, /^--cc-(?!many)/) },
      });
      const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

      // ---- Expected, from the comment of the fixture ----
      const tokensUsed = ['alias-leaf', 'alias-mid', 'alias-top', 'body', 'container', 'direct', 'fb-a', 'fb-b', 'from-html', 'hover-only', 'inline', 'is-hover', 'keyframes', 'layer', 'nested', 'nested-decl', 'not-taken', 'off-media', 'portal', 'print', 'shorthand', 'string', 'supports', 'unsupported', 'via-inline', 'via-inline-target'];
      const tokensUnused = ['absent', 'alias-unread', 'behind', 'fb-c', 'ghost-hover', 'unread'];
      const classesUsed = ['body', 'box', 'hidden', 'inner', 'portal', 'responsive', 'svg', 'v:esc'];
      const classesUnused = ['absent-element', 'ghost', 'never'];
      expect('the expected lists below have the sizes that the comment of the fixture gives (an edit of a list and not of the comment)', tokensUsed.length === 26 && tokensUnused.length === 6 && classesUsed.length === 8 && classesUnused.length === 3);
      const otherUsed = ['body', 'container', 'from-html', 'is-hover', 'keyframes', 'not-taken'];

      // ---- Default: what the preview says, name by name ----
      await open('default');
      const ready = await ask('screens-csscoveragetemp--default');
      expect('the preview answers', ready.ok === true && ready.report, ready.error);
      const mine = cc(ready.report);
      expect('Default: the classes that are used', same(mine.classes.used, classesUsed), mine.classes.used);
      expect('Default: the classes that are not', same(mine.classes.unused, classesUnused), mine.classes.unused);
      expect('Default: the tokens that are used', same(mine.tokens.used, tokensUsed), mine.tokens.used);
      expect('Default: the tokens that are not', same(mine.tokens.unused, tokensUnused), mine.tokens.unused);
      const r = ready.report;
      expect('Default: nothing was left unread', r.unreadable === 0 && !r.classesTruncated && !r.tokensTruncated && !r.truncated, { u: r.unreadable, c: r.classesTruncated, t: r.tokensTruncated, s: r.truncated });
      expect('Default: the numbers are whole', [r.elements, r.rules, r.assumed, r.skipped].every((n) => Number.isInteger(n) && n >= 0));
      expect('Default: a name is in one list only', ['classes', 'tokens'].every((k) => !r[k].used.some((n) => r[k].unused.includes(n))));
      expect('Default: the rules that could not be matched count as in use (the namespaced one, keyframes)', r.assumed >= 2, r.assumed);
      out.data.defaultMeta = { elements: r.elements, rules: r.rules, assumed: r.assumed, classes: [r.classes.used.length, r.classes.unused.length], tokens: [r.tokens.used.length, r.tokens.unused.length] };

      // ---- The panel says what the answer says ----
      await check();
      const scope = await panel.getByLabel('Scope').innerText();
      expect('the panel says what "not used" means', /Not used means not used by the page as it is now/.test(scope), scope);
      expect('the panel says how many rules were counted as in use', new RegExp(`${r.assumed} rules? could not be matched`).test(scope), scope);
      expect('a complete check has no "not complete" note', (await panel.getByLabel('Incomplete').count()) === 0);
      const family = async (kind, name) => {
        const group = section.locator(`[role=group][aria-label="${kind}"]`);
        const details = group.locator('details').filter({ has: page.locator('summary', { hasText: new RegExp(`^${name}: `) }) });
        return { group, details };
      };
      const classFamily = await family('Classes', 'cc');
      const tokenFamily = await family('Tokens', 'cc');
      // The class with a variant (`cc-v:esc`) is in a family of its own, so `cc` has 10 of the 11 and 7 of the 8 that are used
      expect('Classes: the family cc says 7 of 10', (await classFamily.details.locator('summary').innerText()) === 'cc: 7 of 10 used', await classFamily.details.locator('summary').innerText().catch(() => ''));
      expect('Tokens: the family cc says 26 of 32', (await tokenFamily.details.locator('summary').innerText()) === 'cc: 26 of 32 used', await tokenFamily.details.locator('summary').innerText().catch(() => ''));
      // The family `cc-v:esc` holds the escaped class: a name with a variant goes by it
      const lists = async (details) => {
        await details.evaluate((d) => (d.open = true));
        return details.evaluate((d) => {
          const notes = [...d.querySelectorAll('p')].map((p) => p.textContent ?? '');
          const result = { unused: [], used: [] };
          for (let i = 0; i < notes.length; i++) {
            if (notes[i] === 'Not used:') result.unused = (notes[i + 1] ?? '').split(' ').filter(Boolean);
            if (notes[i] === 'Used:') result.used = (notes[i + 1] ?? '').split(' ').filter(Boolean);
          }
          return result;
        });
      };
      const panelTokens = await lists(tokenFamily.details);
      expect('Tokens: the family opens to the unused names of the answer', same(panelTokens.unused.map((n) => n.replace(/^--cc-/, '')), tokensUnused), panelTokens.unused);
      expect('Tokens: and the used ones', same(panelTokens.used.map((n) => n.replace(/^--cc-/, '')), tokensUsed), panelTokens.used);
      const panelClasses = await lists(classFamily.details);
      const ccClassesUsed = classesUsed.filter((n) => !n.includes(':'));
      expect('Classes: the family opens to the unused names', same(panelClasses.unused.map((n) => n.replace(/^cc-/, '')), classesUnused), panelClasses.unused);
      expect('Classes: and the used ones (the one with a variant is in a family of its own)', same(panelClasses.used.map((n) => n.replace(/^cc-/, '')), ccClassesUsed), panelClasses.used);
      // Only the first families are shown: the rest is behind "Show all"
      await section.locator('[role=group][aria-label="Classes"]').getByRole('button', { name: /^Show all \d+ families$/ }).click();
      const escaped = await section.locator('[role=group][aria-label="Classes"] details summary').filter({ hasText: /^cc-v:esc: 1 of 1 used$/ }).count();
      expect('Classes: the escaped class is in a family of its own, shown after "Show all"', escaped === 1, escaped);
      const percents = await section.locator('[role=group] > p').allInnerTexts();
      const ofAnswer = (kind) => `${Math.floor((r[kind].used.length * 100) / (r[kind].used.length + r[kind].unused.length))}%`;
      expect('the percentages are the answer\'s, rounded down', percents.some((p) => p.startsWith(`Classes: ${ofAnswer('classes')} used (${r.classes.used.length} of `)) && percents.some((p) => p.startsWith(`Tokens: ${ofAnswer('tokens')} used (${r.tokens.used.length} of `)), { percents, c: ofAnswer('classes'), t: ofAnswer('tokens') });
      expect('the bars are as wide as the percentages', await section.locator('[role=group]').evaluateAll((groups) => groups.every((g) => {
        const said = /(\d+)% used/.exec(g.querySelector('p')?.textContent ?? '')?.[1];
        return said === undefined || g.querySelector('div[aria-hidden] > div')?.style.width === `${said}%`;
      })));

      // ---- The page changes: the result goes stale, and a new check sees it ----
      await frame.locator('#cc-box').evaluate((el) => el.classList.add('cc-never'));
      await page.waitForTimeout(600);
      expect('after a change of the page the panel says so', (await section.getByText('The page changed since this check').count()) === 1);
      await check();
      expect('the note is gone after a new check', (await section.getByText('The page changed since this check').count()) === 0);
      const later = cc((await ask('screens-csscoveragetemp--default')).report);
      expect('a class that an element has now is used', later.classes.used.includes('never') && !later.classes.unused.includes('never'), later.classes);
      expect('and nothing else moved', same(later.classes.unused, ['absent-element', 'ghost']) && same(later.tokens.used, tokensUsed));
      await frame.locator('#cc-box').evaluate((el) => el.classList.remove('cc-never'));

      // ---- The editor's own elements are not the page's: a class on one, a `style` attribute on one and an element in one count for nothing ----
      await frame.locator('#cc-box').evaluate((el) => {
        const ui = document.createElement('div');
        ui.id = 'cc-fake-ui';
        ui.setAttribute('data-se-ui', '');
        ui.className = 'cc-never';
        ui.style.color = 'var(--cc-unread)';
        const inner = document.createElement('i');
        inner.className = 'cc-ghost';
        inner.style.outlineColor = 'var(--cc-fb-c)';
        ui.append(inner);
        el.after(ui);
      });
      const withUi = cc((await ask('screens-csscoveragetemp--default')).report);
      expect('an element of the editor, its class and its style attribute, and what is inside it are not read', withUi.classes.unused.includes('never') && withUi.classes.unused.includes('ghost') && withUi.tokens.unused.includes('unread') && withUi.tokens.unused.includes('fb-c'), { classes: withUi.classes.unused, tokens: withUi.tokens.unused });
      await frame.locator('#cc-fake-ui').evaluate((el) => el.remove());

      // ---- Other: the same style sheet, none of the elements ----
      await open('other');
      const other = await ask('screens-csscoveragetemp--other');
      const o = cc(other.report);
      expect('Other: no class is used', o.classes.used.length === 0 && same(o.classes.unused, [...classesUsed, ...classesUnused]), o.classes);
      expect('Other: only what does not depend on an element is used', same(o.tokens.used, otherUsed), o.tokens.used);
      expect('Other: everything else is not', same(o.tokens.unused, [...tokensUsed, ...tokensUnused].filter((n) => !otherUsed.includes(n))), o.tokens.unused);

      // ---- What the check could not read, it says ----
      const incomplete = async (story, pattern, label) => {
        await open(story);
        await check();
        const note = (await panel.getByLabel('Incomplete').count()) ? await panel.getByLabel('Incomplete').innerText() : '';
        expect(`${label}: the panel says it is not complete`, pattern.test(note), note);
        expect(`${label}: and that a name may be used`, /may be used/.test(note), note);
        const lead = await section.locator('[role=group] > p').first().innerText();
        expect(`${label}: the percentages say that more may be in use`, /more may be in use/.test(lead), lead);
      };
      await incomplete('unreadable', /1 style sheet could not be read \(from another origin, or not loaded\)/, 'a sheet from another origin');
      await incomplete('many-tokens', /the list of tokens stopped at its limit/, 'more tokens than the catalog holds');
      await incomplete('many-elements', /the check stopped at its limit and part of the page was not read/, 'more elements than a check reads');
      await open('dense');
      await check();
      expect('Dense: 40,000 elements are read whole', (await panel.getByLabel('Incomplete').count()) === 0);
      const dense = await ask('screens-csscoveragetemp--dense');
      expect('Dense: and the class of all of them is used', dense.report.classes.used.includes('cc-many') && dense.report.elements > 40000, dense.report.elements);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
