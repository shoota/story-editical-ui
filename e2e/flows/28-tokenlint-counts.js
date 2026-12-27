// Token lint (M8, `tokenLint`), part 1: the numbers. The fixture (e2e/fixtures/TokenLintTemp.stories.tsx)
// is one screen written in every way the check has to tell apart, and every number below is derived
// from that file's own comment (not read off a run). The same screen without any style (`Plain`)
// is the baseline, because Radix Themes' own sheet adds the same to both: what the check says
// about `Default` minus what it says about `Plain` is what the fixture adds.
// Also checked against the browser and not against the addon's own reading: every token listed
// for a value computes to that value, no token of the fixture that has the value is left out of
// its row, and the element a row points at has that value computed. A row's element can be
// selected from the panel. Port 6007; the fixture is copied into examples/radix-themes/src/screens/
// for the run. Writes no file.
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
      await page.setViewportSize({ width: 1440, height: 1000 });

      const open = async (story) => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-tokenlinttemp--${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#tl-stage').waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      // The panel has other sections with a "Check" button: this one is looked for in its own
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'Token lint' }) });
      const check = async () => {
        await section.getByRole('button', { name: /^Check (tokens|again)$/ }).click();
        await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
        await page.waitForTimeout(300);
      };
      /** What the panel says, as numbers */
      const read = async () => {
        const rows = await panel.getByLabel('Coverage').locator('li').allInnerTexts();
        const coverage = rows.map((row) => {
          const m = /\((\d+) of (\d+) declarations? use a token\)/.exec(row);
          return m ? { tokens: Number(m[1]), raw: Number(m[2]) - Number(m[1]) } : { tokens: 0, raw: 0, empty: /nothing to count/.test(row) };
        });
        const scope = await panel.getByLabel('Scope').innerText();
        const num = (re) => Number(re.exec(scope)?.[1] ?? 0);
        // The bar under each row is as wide as the percentage that the row says (0 for nothing to count)
        const bars = await panel.getByLabel('Coverage').locator('li').evaluateAll((items) =>
          items.map((item) => ({ said: /(\d+)%/.exec(item.textContent ?? '')?.[1] ?? '0', width: item.querySelector('div[aria-hidden] > div')?.style.width })),
        );
        const findings = await panel.getByLabel('Values that equal a token').locator('li').evaluateAll((items) =>
          items.map((item) => {
            const meta = item.querySelector('p')?.textContent ?? '';
            return {
              value: item.querySelector('code')?.textContent ?? '',
              tokens: (item.querySelector('span:not([aria-hidden])')?.textContent ?? '').replace(/^= /, '').split(', '),
              count: Number(/^(\d+) declaration/.exec(meta)?.[1] ?? NaN),
              inEdits: Number(/(\d+) in your edits/.exec(meta)?.[1] ?? 0),
              properties: (meta.split(' · ')[1] ?? '').split(', ').filter(Boolean),
              examples: [...item.querySelectorAll('button')].map((b) => b.textContent),
            };
          }),
        ).catch(() => []);
        return {
          coverage: { sheets: coverage[0], inline: coverage[1], edits: coverage[2] },
          bars,
          rules: num(/^(\d+) style rules?/),
          tokens: num(/(\d+) tokens? compared/),
          left: num(/(\d+) left out/),
          notEvaluated: num(/(\d+) rules? could not be judged/),
          stopped: /stopped at its limit/.test(scope),
          summary: await panel.getByLabel('Summary').innerText(),
          findings,
          scope,
        };
      };

      // ---- the baseline: the same screen with no style of its own ------------------------------------
      await open('plain');
      await check();
      const base = await read();
      out.data.base = { ...base, findings: undefined };
      expect('the baseline has no value that equals a token', base.findings.length === 0 && /No written-out value/.test(base.summary), base.summary);
      expect('the baseline has no written-out declaration in the style sheets', base.coverage.sheets.raw === 0 && base.coverage.sheets.tokens > 0, base.coverage.sheets);
      expect('and nothing inline or edited', base.coverage.inline.empty === true && base.coverage.edits.empty === true, base.coverage);
      expect('Radix Themes has hundreds of tokens, all compared', base.tokens > 500, base.tokens);
      expect('and nothing could not be judged', base.notEvaluated === 0 && !base.stopped, base);

      // ---- the fixture ---------------------------------------------------------------------------------
      await open('default');
      await check();
      const run = await read();
      out.data.run = { ...run, findings: undefined };
      const delta = (a, b) => ({ tokens: a.tokens - b.tokens, raw: a.raw - b.raw });
      expect('the style sheets: 2 declarations use a token (.tl-b), 17 are written out', JSON.stringify(delta(run.coverage.sheets, base.coverage.sheets)) === '{"tokens":2,"raw":17}', delta(run.coverage.sheets, base.coverage.sheets));
      expect('each bar is as wide as the percentage that its row says', run.bars.length === 3 && run.bars.every((bar) => bar.width === `${bar.said}%`) && run.bars[0].said !== '0', run.bars);
      expect('inline: 1 declaration uses a token, 3 are written out (the fill that is a paint server is nothing)', JSON.stringify(run.coverage.inline) === '{"tokens":1,"raw":3}', run.coverage.inline);
      expect('no edits yet', run.coverage.edits.empty === true, run.coverage.edits);
      expect('17 more rules apply: the hover, the pseudo-element, the nested ones, the @media/@supports/@layer that are on and the sheet whose media is on', run.rules - base.rules === 17, { run: run.rules, base: base.rules });
      expect('the @container rule and the rule with a namespace prefix (a query cannot ask for one) could not be judged', run.notEvaluated === 2, run.notEvaluated);
      expect('9 more tokens are compared', run.tokens - base.tokens === 9, { run: run.tokens, base: base.tokens });
      expect('2 more are left out (a color-mix with currentcolor, a calc with em)', run.left - base.left === 2, { run: run.left, base: base.left });
      expect('the check was not cut short', !run.stopped);

      const expected = [
        { value: '13px', tokens: ['--tl-space', '--tl-space-b'], count: 7, properties: ['padding-top'], examples: ['div.tl-a "tl-a"', 'div.tl-j "tl-j"', 'div.tl-l "tl-l"'] },
        { value: 'rgb(18, 171, 52)', tokens: ['--tl-green'], count: 5, properties: ['color', 'fill'], examples: ['div.tl-a "tl-a"', 'div.tl-p "tl-p"', 'div.tl-q'] },
        { value: '0.234s', tokens: ['--tl-fast'], count: 1, properties: ['transition-duration'], examples: ['div.tl-d "tl-d"'] },
        { value: '7px', tokens: ['--tl-gap'], count: 1, properties: ['padding-top'], examples: ['div.tl-e "tl-e"'] },
        { value: '9px', tokens: ['--tl-radius'], count: 1, properties: ['border-top-left-radius'], examples: ['div.tl-c "tl-c"'] },
        { value: 'Zilla, serif', tokens: ['--tl-font'], count: 1, properties: ['font-family'], examples: ['div.tl-c "tl-c"'] },
        { value: 'rgb(255, 0, 0)', tokens: ['--tl-red'], count: 1, properties: ['color'], examples: ['div.tl-h "tl-h"'] },
        { value: 'rgba(1, 2, 3, 0.4) 0px 1px 3px 0px', tokens: ['--tl-shadow'], count: 1, properties: ['box-shadow'], examples: ['div.tl-d "tl-d"'] },
      ];
      expect('8 values equal a token', /^8 written-out values equal a token/.test(run.summary), run.summary);
      expect('the rows: the most used first, then by their text; each with its tokens, count, properties and elements', JSON.stringify(run.findings.map(({ inEdits, ...row }) => row)) === JSON.stringify(expected), run.findings);
      expect('no row has an edit in it', run.findings.every((row) => row.inEdits === 0));
      expect('the value that no token has (21px, 3.3px) and the ones never counted (0, auto, %, em, calc, transparent) are not rows', !run.findings.some((row) => ['21px', '3.3px', 'transparent'].includes(row.value)));

      // ---- against the browser ---------------------------------------------------------------------------
      const proxy = { color: 'color', length: 'margin-left', shadow: 'box-shadow', font: 'font-family', duration: 'transition-duration' };
      const kinds = ['length', 'color', 'duration', 'length', 'length', 'font', 'color', 'shadow'];
      const computed = await frame.locator('#tl-stage').evaluate((stage, { rows, kinds, proxy }) => {
        const probe = document.createElement('div');
        probe.style.display = 'none';
        stage.append(probe);
        const valueOf = (kind, name) => {
          probe.style.cssText = 'display: none';
          probe.style.setProperty(proxy[kind], `var(${name})`);
          return getComputedStyle(probe).getPropertyValue(proxy[kind]).trim();
        };
        // Every token of the fixture, by what it computes to, for each kind
        const names = [...document.styleSheets]
          .flatMap((sheet) => [...sheet.cssRules])
          .flatMap((rule) => (rule.selectorText === ':root' ? [...rule.style] : []))
          .filter((name) => name.startsWith('--tl-'));
        const byValue = {};
        for (const kind of new Set(kinds)) {
          for (const name of names) {
            const value = valueOf(kind, name);
            if (value) (byValue[`${kind}\0${value}`] ??= []).push(name);
          }
        }
        const listed = rows.map((row, i) => row.tokens.map((name) => valueOf(kinds[i], name)));
        const samePlace = {};
        const el = (id) => document.getElementById(id);
        const css = (id, prop) => getComputedStyle(el(id)).getPropertyValue(prop).trim();
        samePlace['a'] = [css('tl-a', 'padding-top'), css('tl-a', 'color')];
        samePlace['e'] = [css('tl-e', 'padding-top'), css('tl-e', 'padding-right')];
        samePlace['c'] = [css('tl-c', 'border-top-left-radius'), css('tl-c', 'font-family')];
        samePlace['d'] = [css('tl-d', 'box-shadow'), css('tl-d', 'transition-duration')];
        samePlace['h'] = [css('tl-h', 'color')];
        probe.remove();
        return { listed, byValue, samePlace };
      }, { rows: run.findings, kinds, proxy });
      out.data.computed = computed;
      run.findings.forEach((row, i) => {
        expect(`every token listed for ${row.value} computes to it`, computed.listed[i].every((value) => value === row.value), computed.listed[i]);
        const same = computed.byValue[`${kinds[i]}\0${row.value}`] ?? [];
        expect(`and no other token of the fixture has it (${row.value})`, JSON.stringify([...same].sort()) === JSON.stringify([...row.tokens].sort()), { same, listed: row.tokens });
      });
      expect('.tl-a really has padding 13px and the color', computed.samePlace.a[0] === '13px' && computed.samePlace.a[1] === 'rgb(18, 171, 52)', computed.samePlace.a);
      expect('.tl-e really has 7px and 21px (only the first equals a token)', computed.samePlace.e[0] === '7px' && computed.samePlace.e[1] === '21px', computed.samePlace.e);
      expect('.tl-c really has the radius and the font list', computed.samePlace.c[0] === '9px' && computed.samePlace.c[1] === 'Zilla, serif', computed.samePlace.c);
      expect('.tl-d really has the shadow and the duration', computed.samePlace.d[0] === 'rgba(1, 2, 3, 0.4) 0px 1px 3px 0px' && computed.samePlace.d[1] === '0.234s', computed.samePlace.d);
      expect('.tl-h really has the named color', computed.samePlace.h[0] === 'rgb(255, 0, 0)', computed.samePlace.h);

      // ---- a row's element can be picked -----------------------------------------------------------------
      await open('default');
      await tool.click();
      await page.waitForTimeout(600);
      await check();
      await panel.getByLabel('Values that equal a token').locator('li').first().getByRole('button').nth(1).click();
      await page.waitForTimeout(600);
      const tree = panel.getByRole('tree', { name: 'Layers' });
      const selected = await tree.getByRole('treeitem').evaluateAll((rows) => rows.filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.textContent));
      out.data.selected = selected;
      expect('the second element of the first row (div.tl-j) is selected in the layers list', selected.length === 1 && /div\.tl-j/.test(selected[0]), selected);
      // Both in the preview's own coordinates
      const box = await frame.locator('#tl-j').evaluate((e) => {
        const b = e.getBoundingClientRect();
        return { x: b.left, y: b.top, width: b.width, height: b.height };
      });
      const frameBox = await frame.locator('[data-se-ui] [data-se-selection], [data-se-ui] > div').evaluateAll((els) =>
        els.filter((e) => e.style.display !== 'none' && e.getBoundingClientRect().width > 0).map((e) => {
          const b = e.getBoundingClientRect();
          return { left: b.left, top: b.top, width: b.width, height: b.height };
        }),
      );
      expect('and the selection frame is around it', box && frameBox.some((b) => Math.abs(b.left - box.x) <= 2 && Math.abs(b.top - box.y) <= 2 && Math.abs(b.width - box.width) <= 4), { box, frameBox });
      expect('picking a row does not make the check out of date', (await panel.getByText('The page changed since this check').count()) === 0);

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
