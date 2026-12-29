// CSS coverage (M8, `cssCoverage`), part 6: what a review of the check found. Each case is a story of
// e2e/fixtures/CssCoverageTemp.stories.tsx whose comment says what every name is worth:
//   ReviewReads    a name with an escape in an alias chain, `@scope`, `fill="var()"` on an SVG element, `@page`,
//                  the condition of `@supports`, `style()` in `if()`: all read, the report is complete
//   ReviewLost     declarations that the browser keeps no text of: counted, and the report is not complete
//   ReviewShadow   open shadow roots are counted (a closed one cannot be seen), and the report is not complete
//   ReviewPending  a <link> and an @import whose responses are held back: counted while they are, complete when they have loaded
//   ReviewDeep     rules nested deeper than the walk follows: the report says the check stopped at its limit
//   ManyEdges      more pairs of "this token reads that one" than the check keeps: the same
//   ManyTokens     a family with more names than one list shows: "Show all N names" shows them all
// Port 6007; the fixture is copied into examples/radix-themes/src/screens/ for the run. Writes no file.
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
      const rv = (list) => (list ?? []).filter((n) => /^--rv-/.test(n)).map((n) => n.replace(/^--rv-/, '')).sort();
      const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
      const incompleteNote = async () =>
        (await panel.getByLabel('Incomplete').count()) ? await panel.getByLabel('Incomplete').innerText() : '';
      const flags = (r) => ({ unreadable: r.unreadable, shadowRoots: r.shadowRoots, lost: r.lost, truncated: r.truncated });

      // ---- ReviewReads: every one of these is read, and nothing was left unread ----
      await open('review-reads');
      const reads = await ask('screens-csscoveragetemp--review-reads');
      expect('ReviewReads: the preview answers', reads.ok === true && reads.report, reads.error);
      const r1 = reads.report;
      expect('ReviewReads: the tokens that are used', same(rv(r1.tokens.used), ['b', 'case', 'if', 'long', 'page', 'scope', 'scope-far', 'sup', 'svgattr']), rv(r1.tokens.used));
      expect('ReviewReads: the one that nothing reads is not', same(rv(r1.tokens.unused), ['unused']), rv(r1.tokens.unused));
      expect('ReviewReads: the name with an escape is not in the catalog, and its target is used through it', !r1.tokens.used.concat(r1.tokens.unused).some((n) => n.startsWith('--rv-sp')) && r1.tokens.used.includes('--rv-b'));
      expect('ReviewReads: nothing was left unread', flags(r1).unreadable === 0 && r1.shadowRoots === 0 && r1.lost === 0 && !r1.truncated, flags(r1));
      expect('ReviewReads: the classes of the elements are used', ['rv-card', 'rv-title', 'rv-esc', 'rv-if'].every((n) => r1.classes.used.includes(n)), r1.classes.used);
      expect('ReviewReads: a class of a rule that nothing matches is not', !r1.classes.used.includes('rv-x'), r1.classes.used);
      await check();
      expect('ReviewReads: the panel has no "not complete" note', (await incompleteNote()) === '', await incompleteNote());

      // ---- ReviewLost: declarations that the browser kept no text of ----
      await open('review-lost');
      const lostAnswer = await ask('screens-csscoveragetemp--review-lost');
      const r2 = lostAnswer.report;
      expect('ReviewLost: the preview answers', lostAnswer.ok === true && r2, lostAnswer.error);
      // Chromium keeps the text of `v\\61r(--rv-fn)` as it was written, which the reader cannot see a var() in, so that one is
      // lost there. WebKit writes it back as `var(--rv-fn)` (its cssText says so), so it is read there
      // and 3 are lost, and `fn` is a token in use
      const chromium = page.context().browser().browserType().name() === 'chromium';
      const lostCount = chromium ? 4 : 3;
      expect(`ReviewLost: ${lostCount} declarations: the rule, the inline style, the @page${chromium ? ' and the escaped function' : ' (the escaped function is read here)'} (not the rule that no element has)`, r2.lost === lostCount, r2.lost);
      expect('ReviewLost: the report is the only thing that changed: no sheet unread, nothing cut', r2.unreadable === 0 && r2.shadowRoots === 0 && !r2.truncated, flags(r2));
      expect('ReviewLost: the names are listed as not used, as the report says it is not complete', same(rv(r2.tokens.unused), chromium ? ['fn', 'gone', 'm', 'm2', 'pg'] : ['gone', 'm', 'm2', 'pg']), rv(r2.tokens.unused));
      await check();
      const lostNote = await incompleteNote();
      expect(`ReviewLost: the panel says ${lostCount} declarations could not be read`, new RegExp(`${lostCount} declarations could not be read for the tokens they use`).test(lostNote), lostNote);
      expect('ReviewLost: and that a name may be used', /may be used/.test(lostNote), lostNote);
      const lostLead = await section.locator('[role=group][aria-label="Tokens"] > p').first().innerText();
      expect('ReviewLost: the percentages say that more may be in use', /more may be in use/.test(lostLead), lostLead);

      // ---- ReviewShadow: open shadow roots are counted, a closed one cannot be seen ----
      await open('review-shadow');
      const shadowAnswer = await ask('screens-csscoveragetemp--review-shadow');
      const r3 = shadowAnswer.report;
      expect('ReviewShadow: the preview answers', shadowAnswer.ok === true && r3, shadowAnswer.error);
      expect('ReviewShadow: 2 open roots are counted (the closed one is not seen)', r3.shadowRoots === 2, r3.shadowRoots);
      expect('ReviewShadow: what is in the light DOM is read', rv(r3.tokens.used).includes('light') && rv(r3.tokens.unused).includes('shadow'), { used: rv(r3.tokens.used), unused: rv(r3.tokens.unused) });
      await check();
      const shadowNote = await incompleteNote();
      expect('ReviewShadow: the panel says 2 shadow roots were not entered', /2 shadow roots were not entered/.test(shadowNote), shadowNote);

      // ---- ReviewPending: a <link> and an @import that have not loaded are sheets that are not there (an alternate and a disabled link are not) ----
      const linkUrl = 'http://127.0.0.1:6020/29-csscoverage-pending.css';
      const importUrl = 'http://127.0.0.1:6007/29-csscoverage-pending-import.css';
      const altUrl = 'http://127.0.0.1:6020/29-csscoverage-alt.css';
      const held = { link: [], import: [] };
      // The alternate and the disabled link are held back for good: they are not applied, so they are not "not there"
      await page.route(altUrl, () => undefined);
      await page.route(linkUrl, (route) => held.link.push(route));
      await page.route(importUrl, (route) => held.import.push(route));
      await open('review-pending');
      expect('ReviewPending: both requests are held', held.link.length >= 1 && held.import.length >= 1, { link: held.link.length, import: held.import.length });
      const pending = await ask('screens-csscoveragetemp--review-pending');
      const r4 = pending.report;
      expect('ReviewPending: the preview answers', pending.ok === true && r4, pending.error);
      expect('ReviewPending: while they load, 2 style sheets could not be read (the link and the import; not the alternate one and the disabled one, which are held back too)', r4.unreadable === 2, r4.unreadable);
      await check();
      const pendingNote = await incompleteNote();
      expect('ReviewPending: the panel says so', /2 style sheets could not be read \(from another origin, or not loaded\)/.test(pendingNote), pendingNote);
      // Let them go (the latest request of each only: the ones of the page before the reload are dead)
      const send = async (kind, body, headers) =>
        held[kind][held[kind].length - 1]
          .fulfill({ status: 200, contentType: 'text/css', headers, body })
          .catch((error) => out.failed.push(`the held ${kind} could not be sent: ${String(error).slice(0, 120)}`));
      await send('link', '.rv-pend { color: var(--rv-pending); }', { 'access-control-allow-origin': '*' });
      await send('import', '.rv-imp { color: var(--rv-imported); }', {});
      await page.waitForTimeout(1200);
      await check();
      const loaded = await ask('screens-csscoveragetemp--review-pending');
      const r5 = loaded.report;
      expect('ReviewPending: when they have loaded the report is complete', r5.unreadable === 0 && r5.lost === 0 && r5.shadowRoots === 0 && !r5.truncated, flags(r5));
      expect('ReviewPending: and the sheets that came late are read (their classes and the tokens they read are used)', ['rv-pend', 'rv-imp'].every((n) => r5.classes.used.includes(n)) && ['--rv-pending', '--rv-imported'].every((n) => r5.tokens.used.includes(n)), { classes: r5.classes.used, tokens: r5.tokens.used });
      expect('ReviewPending: the panel has no "not complete" note any more', (await incompleteNote()) === '', await incompleteNote());
      await page.unroute(altUrl);
      await page.unroute(linkUrl);
      await page.unroute(importUrl);

      // ---- ReviewDeep: rules nested deeper than the walk follows ----
      await open('review-deep');
      const deep = await ask('screens-csscoveragetemp--review-deep');
      expect('ReviewDeep: the preview answers', deep.ok === true && deep.report, deep.error);
      expect('ReviewDeep: the check says it stopped at its limit', deep.report.truncated === true, flags(deep.report));
      await check();
      expect('ReviewDeep: and so does the panel', /the check stopped at its limit and part of the page was not read/.test(await incompleteNote()), await incompleteNote());

      // ---- ManyEdges: more pairs of tokens than the check keeps ----
      await open('many-edges');
      const edges = await ask('screens-csscoveragetemp--many-edges');
      expect('ManyEdges: the preview answers', edges.ok === true && edges.report, edges.error);
      expect('ManyEdges: the check says it stopped at its limit', edges.report.truncated === true, flags(edges.report));
      expect('ManyEdges: it was read to the end otherwise (no sheet unread, no shadow root, nothing lost)', edges.report.unreadable === 0 && edges.report.shadowRoots === 0 && edges.report.lost === 0, flags(edges.report));
      await check();
      expect('ManyEdges: the panel says so', /the check stopped at its limit and part of the page was not read/.test(await incompleteNote()), await incompleteNote());

      // ---- A family with more names than one list shows ----
      await open('many-tokens');
      await check();
      const manyAnswer = await ask('screens-csscoveragetemp--many-tokens');
      const unusedCount = manyAnswer.report.tokens.unused.filter((n) => /^--cc-many-/.test(n)).length;
      expect('Many: more names than a list shows', unusedCount > 60, unusedCount);
      const family = section
        .locator('[role=group][aria-label="Tokens"] details')
        .filter({ has: page.locator('summary', { hasText: /^cc: / }) });
      await family.evaluate((d) => (d.open = true));
      const shownBefore = await family.locator('code').first().evaluate((c) => (c.textContent ?? '').split(' ').filter(Boolean).length);
      expect('Many: 60 names are shown, and how many more', shownBefore === 60 && (await family.getByText(`… and ${unusedCount - 60} more`).count()) === 1, shownBefore);
      await family.getByRole('button', { name: `Show all ${unusedCount} names` }).click();
      const shownAfter = await family.locator('code').first().evaluate((c) => (c.textContent ?? '').split(' ').filter(Boolean).length);
      expect('Many: "Show all" shows every name of the list', shownAfter === unusedCount, { shownAfter, unusedCount });
      expect('Many: and the button and the count of what is left are gone', (await family.getByRole('button', { name: /^Show all \d+ names$/ }).count()) === 0 && (await family.getByText(/… and \d+ more/).count()) === 0);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
