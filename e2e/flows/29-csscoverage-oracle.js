// CSS coverage (M8, `cssCoverage`), part 2: is a token that the check calls "not used" really not
// read? The browser is the oracle, not the addon. For a story, every token the check lists as not
// used is set, in one rule with !important on every element and its ::before and ::after, to a value
// that the page does not have (a length, a color, a number and a word, one run each: a property
// that reads the token and gets a value it cannot take falls back to its initial value, and a
// property that gets one it can take shows it). The computed style of every element, with its
// pseudo-elements, must be the same text as before. A difference means that something read a token
// that was called unused: the tokens are found by halving the list, and named.
//
// The other direction is not asserted (a used token need not change anything: a rule for a state is
// read with its state taken off), but it is a control: with the same oracle, setting the tokens
// that are used one by one must change the page for some of them, or an oracle that sees nothing
// would pass anything. A second control sets nothing at all: the page must be the same text twice
// (no animation or clock in what is compared).
//
// Run on the fixture (where the answer is known), on a story with nothing rendered, and on six
// stories of Radix Themes, 1,243 tokens of its own. Port 6007; the fixture is copied into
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
      await page.setViewportSize({ width: 1440, height: 1000 });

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

      /** In the preview: the computed style of the page as text, and the injection of values for tokens */
      const install = () =>
        frame.locator('body').evaluate(() => {
          const props = [...getComputedStyle(document.documentElement)].filter((p) => !p.startsWith('--'));
          // The pseudo-elements are read in Chromium only: WebKit answers getComputedStyle(el, '::before') with another
          // `display` (inline, then block) once any rule is written for that pseudo-element, which the injection below is, so
          // the answer moves for a token that nothing reads (seen with `--accent-1` on Radix's button: 3 stories, every
          // difference was `display` of a pseudo-element)
          const pseudos = /Chrome\//.test(navigator.userAgent) ? [null, '::before', '::after'] : [null];
          const elements = () => [...document.querySelectorAll('*')].filter((el) => !el.closest('[data-se-ui]') && el.id !== 'cc-oracle');
          const snapshot = () => {
            const parts = [];
            for (const el of elements()) {
              for (const pseudo of pseudos) {
                const cs = getComputedStyle(el, pseudo);
                let text = '';
                for (const p of props) text += `${p}:${cs.getPropertyValue(p)};`;
                parts.push(text);
              }
            }
            return parts;
          };
          const inject = (names, value) => {
            document.getElementById('cc-oracle')?.remove();
            const style = document.createElement('style');
            style.id = 'cc-oracle';
            style.textContent = names.length ? `*, *::before, *::after { ${names.map((n) => `${n}: ${value} !important;`).join(' ')} }` : '/* nothing */';
            document.head.append(style);
          };
          let before = snapshot();
          window.__oracle = {
            props: props.length,
            elements: () => elements().length,
            rebase: () => (before = snapshot()),
            /** Whether setting these tokens to this value changes the page */
            changes: (names, value) => {
              inject(names, value);
              const after = snapshot();
              document.getElementById('cc-oracle')?.remove();
              return after.length !== before.length || after.some((text, i) => text !== before[i]);
            },
            same: () => {
              const after = snapshot();
              return after.length === before.length && after.every((text, i) => text === before[i]);
            },
          };
          return props.length;
        });
      const SENTINELS = ['1234.5px', 'rgb(1, 2, 3)', '0.4321', 'notavalue-7q'];
      const changes = (names) =>
        frame.locator('body').evaluate((_, args) => args.sentinels.some((value) => window.__oracle.changes(args.names, value)), { names, sentinels: SENTINELS });
      /** The tokens of a list that change the page, found by halving it */
      const culprits = async (names) => {
        if (names.length === 0 || !(await changes(names))) return [];
        if (names.length === 1) return names;
        const middle = names.length >> 1;
        const found = [...(await culprits(names.slice(0, middle))), ...(await culprits(names.slice(middle)))];
        // Together they change it and none alone does: the whole list is named
        return found.length ? found : names;
      };

      const open = async (story) => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root *, #cc-stage').first().waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForTimeout(2500);
      };

      const stories = [
        'screens-csscoveragetemp--default',
        'screens-csscoveragetemp--other',
        'radix-button--solid',
        'radix-card--default',
        'radix-callout-text--default',
        'radix-heading--default',
        'radix-text--default',
        'screens-welcome--default',
      ];
      let controlsWithTeeth = 0;
      for (const story of stories) {
        await open(story);
        const answer = await ask(story);
        expect(`${story}: the preview answers`, answer.ok === true && answer.report, answer.error);
        if (!answer.report) continue;
        const { tokens } = answer.report;
        await install();
        // The page is the same text twice: nothing in what is compared moves by itself
        const steady = await frame.locator('body').evaluate(() => window.__oracle.same());
        expect(`${story}: control, the page is the same twice`, steady === true);

        const found = await culprits(tokens.unused);
        expect(`${story}: no token that is called not used is read (${tokens.unused.length} tried)`, found.length === 0, found.slice(0, 12));

        // The control with teeth: the tokens that are used, one by one, some of them change the page
        let moved = 0;
        // Spread over the list (the first ones are one family)
        const step = Math.max(1, Math.floor(tokens.used.length / 30));
        const tried = tokens.used.filter((_, i) => i % step === 0).slice(0, 30);
        for (const name of tried) if (await changes([name])) moved++;
        out.data[story] = { used: tokens.used.length, unused: tokens.unused.length, elements: await frame.locator('body').evaluate(() => window.__oracle.elements()), props: await frame.locator('body').evaluate(() => window.__oracle.props), usedTried: tried.length, usedMoved: moved, culprits: found.slice(0, 12) };
        if (story !== 'screens-csscoveragetemp--other') {
          expect(`${story}: the oracle sees something (used tokens change the page)`, moved >= 2, { moved, tried: tried.length });
          if (moved >= 2) controlsWithTeeth++;
        } else {
          // Nothing is rendered that reads a token, so a used token (a keyframe, a body color) may change nothing but the body's
          expect(`${story}: the answer has used tokens to try`, tokens.used.length > 0);
        }
      }
      expect('the oracle had teeth on every story that renders something', controlsWithTeeth === stories.length - 1, controlsWithTeeth);

      // The oracle names a token that is read: a token that the fixture's rule reads, called unused by hand
      await open('screens-csscoveragetemp--default');
      await install();
      // (not `--cc-direct`: the color it sets loses to the `color: red` of the container rule after it, so changing it changes nothing)
      const hand = await culprits(['--cc-via-inline', '--cc-unread', '--cc-alias-top']);
      expect('the oracle names the tokens that are read among a list that has some', hand.length === 2 && hand.includes('--cc-via-inline') && hand.includes('--cc-alias-top'), hand);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
