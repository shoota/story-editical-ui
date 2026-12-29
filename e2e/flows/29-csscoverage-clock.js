// CSS coverage (M8, `cssCoverage`), part 5: the time limits. The elements may be read for 1 s, the
// rules for 2 s and the `style` attributes for 0.5 s. A page slow enough to reach them is not made
// here: the preview's clock is made to run fast (every call of `performance.now()` is 250 ms later
// than the one before). The clock is looked at every 256 elements, and it is 250 ms later each time,
// so the fifth look (after 1,280 elements) is the first over 1 s: 1,280 are read. It is looked at
// before every rule, so the ninth rule is the first over 2 s: at most 8 rules are read, and a rule
// that reads no token is one of them (the first sheets of the page may have none, so there may be
// none that read a token). The `style` attributes have 0.5 s: with the clock at 250 ms a call, the
// third is the first over it. The check says that it stopped at its limit, and the panel says that it is not complete (a name it lists as not used may be used). With
// the real clock again the same page is read whole and the note is gone. Port 6007; the fixture is
// copied into examples/radix-themes/src/screens/. Writes no file.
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
      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'CSS coverage' }) });
      const ask = (storyId) =>
        page.evaluate(
          (storyId) =>
            new Promise((resolve) => {
              const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
              const requestId = `flow-${Math.random()}`;
              const on = (message) => {
                if (message.requestId !== requestId) return;
                channel.off('story-editor/csscoverage-done', on);
                resolve(message.report);
              };
              channel.on('story-editor/csscoverage-done', on);
              channel.emit('story-editor/csscoverage', { requestId, storyId });
            }),
          storyId,
        );
      const fastClock = () =>
        frame.locator('body').evaluate(() => {
          const real = performance.now.bind(performance);
          window.__realNow = performance.now;
          let t = real();
          performance.now = () => (t += 250);
        });
      // A clock that runs fast only for the calls that the scan makes to ask whether a budget is over, and only for
      // one phase: the rules' (`look`) or everything else that asks (the `style` attributes' when the page has fewer
      // than 256 elements). It tells the phase from the names in the stack, which the dev server keeps
      const phaseClock = (phase) =>
        frame.locator('body').evaluate((_, phase) => {
          const real = performance.now.bind(performance);
          window.__realNow = performance.now;
          let offset = 0;
          performance.now = () => {
            const stack = new Error().stack ?? '';
            // V8 writes a frame as `at stopped (url)`, WebKit as `stopped@url`
            const asked = /\bstopped(?:@| \()/.test(stack);
            const inRules = /\blook(?:@| \()/.test(stack);
            if (asked && (phase === 'rules' ? inRules : !inRules)) offset += 250;
            return real() + offset;
          };
        }, phase);
      const realClock = () => frame.locator('body').evaluate(() => { performance.now = window.__realNow; });

      // Other has fewer than 256 elements and the rules' clock is the only one that runs fast, so only the rules' budget
      // can stop it; ReviewInline has five `style` attributes and the clock runs fast for everything but the rules, so only
      // the budget of the `style` attributes can. Each says that it stopped, which the other budget would not say for it
      for (const [story, anchor] of [
        ['screens-csscoveragetemp--default', '#cc-box'],
        ['screens-csscoveragetemp--dense', '#cc-many'],
        ['screens-csscoveragetemp--other', '#cc-stage'],
        ['screens-csscoveragetemp--review-inline', '#cc-stage'],
      ]) {
        await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(anchor).waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
        const check = async () => {
          await section.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
          await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
          await page.waitForTimeout(300);
          return { incomplete: (await panel.getByLabel('Incomplete').count()) ? await panel.getByLabel('Incomplete').innerText() : '' };
        };

        const whole = await ask(story);
        const panelWhole = await check();
        expect(`${story}: with the real clock nothing is cut and the panel says nothing is missing`, whole.truncated === false && panelWhole.incomplete === '', { truncated: whole.truncated, note: panelWhole.incomplete });

        if (story.endsWith('--other')) await phaseClock('rules');
        else if (story.endsWith('--review-inline')) await phaseClock('inline');
        else await fastClock();
        const fast = await ask(story);
        const panelFast = await check();
        await realClock();
        out.data[story] = { whole: { elements: whole.elements, rules: whole.rules }, fast: { elements: fast.elements, rules: fast.rules, truncated: fast.truncated } };
        expect(`${story}: with a fast clock the check says that it stopped at its limit`, fast.truncated === true, fast.truncated);
        expect(`${story}: and the panel says that it is not complete and that a name may be used`, /the check stopped at its limit and part of the page was not read/.test(panelFast.incomplete) && /may be used/.test(panelFast.incomplete), panelFast.incomplete);
        if (!story.endsWith('--review-inline')) {
          expect(`${story}: the rules stop at their budget (at most 8 are read, not all ${whole.rules})`, fast.rules <= 8, fast.rules);
        } else {
          expect(`${story}: the rules were not what stopped it (they are read whole)`, fast.rules === whole.rules, { fast: fast.rules, whole: whole.rules });
        }
        if (story.endsWith('--other') || story.endsWith('--review-inline')) {
          expect(`${story}: fewer than 256 elements, so the elements' budget is not what stopped it`, fast.elements < 256, fast.elements);
        }
        if (story.endsWith('--dense')) {
          expect(`${story}: the elements stop at their budget (1,280 are read, not 40,000)`, fast.elements === 1280, fast.elements);
          expect(`${story}: with the real clock all 40,000 are read`, whole.elements > 40000, whole.elements);
        }

        const again = await ask(story);
        expect(`${story}: with the real clock again the same page is read whole`, JSON.stringify(again) === JSON.stringify(whole));
        const panelAgain = await check();
        expect(`${story}: and the note is gone`, panelAgain.incomplete === '', panelAgain.incomplete);
      }

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
