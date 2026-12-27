// Token lint (M8, `tokenLint`), part 9: the forms of CSS that a first version read wrongly, found by a
// review of the code. Each is a story of e2e/fixtures/TokenLintTemp.stories.tsx, and each number below is
// derived from that file's comments, as the difference from the same screen without any style (`Plain`):
//
//   Review      .tl-u   a nested rule, and declarations written after it (`CSSNestedDeclarations`)   2 written out
//               .tl-v   declarations in a nested @media that is on                                    1 written out
//               .tl-w   the same in one that is off                                                  nothing
//               .tl-x   .tl-x:hover { .tl-x-in { } }  a state on the rule that the inner one is in    1 written out
//               .tl-y   .tl-y { &:hover { .tl-y-in { } } }                                           1 written out
//               .tl-z   @media (off) { @container { } }  off, whatever is inside                     not "could not be judged"
//               ...     a selector of 2,250 characters (too long to read)                            "could not be judged"
//               .tl-ab  box-shadow with no color: drawn in the element's own color                   nothing (and its token is left out)
//               .tl-ac  box-shadow in black, which a token has                                       1 written out, equal to that token
//               .tl-ad  a seven-layer shadow (over 200 characters), which a token has                1 written out, equal to that token
//   Unreadable  a style sheet from another origin                                                    "1 style sheet could not be read"
//   ManyTokens  more custom properties than the catalog holds                                        "stopped at its limit"
//
// Port 6007; the fixture is copied into examples/radix-themes/src/screens/ for the run. Writes no file.
// The `Unreadable` story links e2e/flows/28-tokenlint-cross.css from the server that serves the flows (port
// 6020, `python3 -m http.server 6020` in e2e/flows), which sends no CORS header: without that server the
// story has no sheet and the flow says so.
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
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
        await page.waitForTimeout(3000);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      const check = async () => {
        await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      const read = async () => {
        const rows = await panel.getByLabel('Coverage').locator('li').allInnerTexts();
        const coverage = rows.map((row) => {
          const m = /\((\d+) of (\d+) declarations? use a token\)/.exec(row);
          return m ? { tokens: Number(m[1]), raw: Number(m[2]) - Number(m[1]) } : { tokens: 0, raw: 0, empty: /nothing to count/.test(row) };
        });
        const scope = await panel.getByLabel('Scope').innerText();
        const num = (re) => Number(re.exec(scope)?.[1] ?? 0);
        const findings = await panel.getByLabel('Values that equal a token').locator('li').evaluateAll((items) =>
          items.map((item) => {
            const meta = item.querySelector('p')?.textContent ?? '';
            return {
              value: item.querySelector('code')?.textContent ?? '',
              tokens: (item.querySelector('span:not([aria-hidden])')?.textContent ?? '').replace(/^= /, '').split(', '),
              count: Number(/^(\d+) declaration/.exec(meta)?.[1] ?? NaN),
              properties: (meta.split(' · ')[1] ?? '').split(', ').filter(Boolean),
            };
          }),
        ).catch(() => []);
        return {
          sheets: coverage[0],
          rules: num(/^(\d+) style rules?/),
          tokens: num(/(\d+) tokens? compared/),
          left: num(/(\d+) left out/),
          notEvaluated: num(/(\d+) rules? could not be judged/),
          unreadable: num(/(\d+) style sheets? from another origin could not be read/),
          stopped: /stopped at its limit/.test(scope),
          findings,
          scope,
        };
      };

      // ---- the baseline ------------------------------------------------------------------------------------
      await open('plain');
      await check();
      const base = await read();
      out.data.base = { ...base, findings: undefined };
      expect('the baseline reads every sheet, and is not cut short', base.unreadable === 0 && !base.stopped && base.notEvaluated === 0, base.scope);

      // ---- Review -------------------------------------------------------------------------------------------
      await open('review');
      const longToken = await frame.locator('#tl-stage').evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--tl-long-shadow').trim().length);
      expect('the fixture\'s shadow token is longer than the 200 characters that the catalog keeps', longToken > 200, longToken);
      await check();
      const run = await read();
      out.data.review = { ...run, findings: undefined };
      expect('7 more declarations are written out, none uses a token (.tl-u twice, .tl-v, .tl-x, .tl-y, .tl-ac, .tl-ad)', run.sheets.raw - base.sheets.raw === 7 && run.sheets.tokens - base.sheets.tokens === 0, { run: run.sheets, base: base.sheets });
      expect('8 more rules apply (those 7 and .tl-ab), and .tl-w, .tl-z and the long selector do not', run.rules - base.rules === 8, { run: run.rules, base: base.rules });
      expect('the selector that is too long to read is the one that could not be judged; the @container inside an @media that is off is not', run.notEvaluated === 1, run.notEvaluated);
      expect('4 more tokens are compared (space, green, black shadow, long shadow)', run.tokens - base.tokens === 4, { run: run.tokens, base: base.tokens });
      expect('1 more is left out: the shadow with no color', run.left - base.left === 1, { run: run.left, base: base.left });
      expect('not cut short, no sheet unread', !run.stopped && run.unreadable === 0, run.scope);
      const rows = run.findings.map((row) => ({ ...row, value: row.value.slice(0, 80) }));
      const expected = [
        { value: '13px', tokens: ['--tl-space'], count: 3, properties: ['padding-top'] },
        { value: 'rgb(0, 0, 0) 0px 2px 5px 0px', tokens: ['--tl-shadow-black'], count: 1, properties: ['box-shadow'] },
        { value: 'rgb(18, 171, 52)', tokens: ['--tl-green'], count: 1, properties: ['color'] },
        { value: 'rgba(0, 0, 0, 0.11) 0px 1px 1px 0px, rgba(0, 0, 0, 0.11) 0px 2px 2px 0px, rgba(0', tokens: ['--tl-long-shadow'], count: 1, properties: ['box-shadow'] },
      ];
      expect('4 rows: 13px three times (.tl-u, .tl-v, .tl-x), the green once (.tl-y), the black shadow once and only for its own token (.tl-ac), the long shadow once (.tl-ad)', JSON.stringify(rows) === JSON.stringify(expected), rows);

      // ---- Unreadable ------------------------------------------------------------------------------------------
      await open('unreadable');
      const unreadable = await frame.locator('#tl-stage').evaluate(() =>
        [...document.styleSheets].filter((sheet) => {
          try {
            void sheet.cssRules;
            return false;
          } catch {
            return true;
          }
        }).length,
      );
      expect('the fixture has one sheet that the page may not read', unreadable === 1, unreadable);
      await check();
      const cross = await read();
      out.data.cross = { ...cross, findings: undefined };
      expect('the panel says that one style sheet could not be read, and is not counted', cross.unreadable === 1 && /1 style sheet from another origin could not be read and is not counted/.test(cross.scope), cross.scope);
      expect('and the numbers are those of the screen without it', cross.rules === base.rules && JSON.stringify(cross.sheets) === JSON.stringify(base.sheets), { cross: cross.sheets, base: base.sheets });

      // ---- ManyTokens ------------------------------------------------------------------------------------------
      await open('many-tokens');
      await check();
      const many = await read();
      out.data.many = { ...many, findings: undefined };
      expect('more tokens than the catalog holds: the check says that it stopped at its limit', many.stopped, many.scope);
      expect('and compared no more than the 3,000 it has', many.tokens <= 3000 && many.tokens > base.tokens, { many: many.tokens, base: base.tokens });

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
