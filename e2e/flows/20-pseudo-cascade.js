// Pseudo-class states (M8, `pseudoStates`), part 2: the cases where a copy of a rule could go
// wrong, each on its own element with its own rule, forced and then really entered and compared.
// The copy of a rule has to keep the rule's place in the cascade (a later rule of the same
// specificity still wins, as it does for a real hover), inside `@media`, `@layer`, `:where()` and
// nesting, and an ancestor of the element has to be hovered too. Also: a state inside `:not()` is a
// limit (the rule still applies to the forced element), the copies stay out of the token and class
// catalogs, and "Copy as HTML" has no mark. Writes no file. Port 6007, as part 1.
async (page) => {
  const out = { failed: [] };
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
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const open = async (story, ready) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const park = async () => {
        await page.mouse.move(2, 2);
        await page.waitForTimeout(450);
      };
      const toggle = (name) => panel.getByRole('button', { name: `:${name}`, exact: true });
      const countRules = () =>
        frame.locator('body').evaluate(() => {
          let n = 0;
          const walk = (rules) => {
            for (const rule of rules) {
              n++;
              if (rule.cssRules) walk(rule.cssRules);
            }
          };
          for (const sheet of document.styleSheets) {
            try {
              walk(sheet.cssRules);
            } catch {
              // unreadable
            }
          }
          return n;
        });
      const clear = async () => {
        const button = panel.getByRole('button', { name: 'Clear', exact: true });
        if (await button.count()) await button.click();
        await page.waitForTimeout(600);
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await open('radix-button--solid', '#storybook-root button');
      await editMode(true);

      // The fixtures: elements next to the story, each with a rule of its own. The colors are told
      // apart so that the rule that applies can be read from the computed color
      await frame.locator('head').evaluate((head) => {
        const style = document.createElement('style');
        style.id = 'fx-style';
        style.textContent = `
          @layer fx-base, fx;
          @layer fx-base { .fx { color: rgb(0, 0, 0); background-color: rgb(255, 255, 255); } }
          .fx { position: fixed; left: 20px; width: 220px; height: 24px; margin: 0; padding: 0; border: 0; font: 14px sans-serif; }
          .fx-early:hover { color: rgb(1, 1, 1); background-color: rgb(1, 1, 1); }
          .fx-early[data-fx] { color: rgb(2, 2, 2); }
          .fx-late[data-fx] { color: rgb(2, 2, 2); }
          .fx-late:hover { color: rgb(1, 1, 1); background-color: rgb(1, 1, 1); }
          @media (min-width: 1px) { .fx-media:hover { color: rgb(3, 3, 3); background-color: rgb(3, 3, 3); } }
          @layer fx { .fx-layer:hover { color: rgb(4, 4, 4); background-color: rgb(4, 4, 4); } }
          :where(.fx-where):where(:hover) { color: rgb(5, 5, 5); background-color: rgb(5, 5, 5); }
          .fx-not:not(:hover) { color: rgb(6, 6, 6); background-color: rgb(6, 6, 6); }
          .fx-parent:hover .fx-child { color: rgb(7, 7, 7); background-color: rgb(7, 7, 7); }
          .fx-nest { &:hover { color: rgb(8, 8, 8); background-color: rgb(8, 8, 8); } }
          .fx-nest2 { &:hover { &:focus { color: rgb(14, 14, 14); background-color: rgb(14, 14, 14); } } }
          .fx-nest3 { @media (min-width: 1px) { &:hover { @media (min-width: 1px) { &:focus { color: rgb(15, 15, 15); background-color: rgb(15, 15, 15); } } } } }
          .fx-combo:hover:focus { color: rgb(9, 9, 9); background-color: rgb(9, 9, 9); }
          .fx-list-a, .fx-list:hover { color: rgb(10, 10, 10); background-color: rgb(10, 10, 10); }
          .fx-dis:disabled { color: rgb(11, 11, 11); background-color: rgb(11, 11, 11); }
          .fx-class\\:hover { color: rgb(12, 12, 12); background-color: rgb(12, 12, 12); }
          .fx-focus:focus-visible { color: rgb(13, 13, 13); background-color: rgb(13, 13, 13); }
          @supports (display: block) { .fx-supports:hover { color: rgb(16, 16, 16); background-color: rgb(16, 16, 16); } }
          .fx-cwrap { container-type: inline-size; }
          @container (min-width: 1px) { .fx-container:hover { color: rgb(17, 17, 17); background-color: rgb(17, 17, 17); } }
          @scope (.fx-scope-root) { .fx-scoped:hover { color: rgb(18, 18, 18); background-color: rgb(18, 18, 18); } }
          @starting-style { .fx-starting:hover { color: rgb(19, 19, 19); background-color: rgb(19, 19, 19); } }
        `;
        head.append(style);
        const add = (html) => {
          const holder = document.createElement('div');
          holder.innerHTML = html;
          document.body.append(...holder.children);
        };
        let top = 100;
        const at = () => `style="top:${(top += 30)}px"`;
        add(`<div id="fx-early" class="fx fx-early" data-fx ${at()}>early</div>`);
        add(`<div id="fx-late" class="fx fx-late" data-fx ${at()}>late</div>`);
        add(`<div id="fx-media" class="fx fx-media" ${at()}>media</div>`);
        add(`<div id="fx-layer" class="fx fx-layer" ${at()}>layer</div>`);
        add(`<div id="fx-where" class="fx fx-where" ${at()}>where</div>`);
        add(`<div id="fx-not" class="fx fx-not" ${at()}>not</div>`);
        add(`<div id="fx-parent" class="fx fx-parent" ${at()}><span id="fx-child" class="fx-child">child</span></div>`);
        add(`<div id="fx-nest" class="fx fx-nest" ${at()}>nest</div>`);
        add(`<div id="fx-combo" class="fx fx-combo" tabindex="0" ${at()}>combo</div>`);
        add(`<div id="fx-nest2" class="fx fx-nest2" tabindex="0" ${at()}>nest2</div>`);
        add(`<div id="fx-nest3" class="fx fx-nest3" tabindex="0" ${at()}>nest3</div>`);
        add(`<div id="fx-list" class="fx fx-list" ${at()}>list</div>`);
        add(`<button id="fx-dis" class="fx fx-dis" ${at()}>disabled</button>`);
        add(`<div id="fx-class" class="fx fx-class:hover" ${at()}>class</div>`);
        add(`<div id="fx-focus" class="fx fx-focus" tabindex="0" ${at()}>focus</div>`);
        add(`<div id="fx-supports" class="fx fx-supports" ${at()}>supports</div>`);
        add(`<div id="fx-cwrap" class="fx fx-cwrap" ${at()}><div id="fx-container" class="fx-container">container</div></div>`);
        add(`<div id="fx-scope" class="fx fx-scope-root" ${at()}><div id="fx-scoped" class="fx-scoped">scope</div></div>`);
        add(`<div id="fx-starting" class="fx fx-starting" ${at()}>starting</div>`);
      });
      await page.waitForTimeout(1500);

      /** The color and the background of an element, which every rule of the fixtures sets */
      const colorOf = (id) =>
        frame.locator(`#${id}`).evaluate((e) => {
          const style = getComputedStyle(e);
          return `${style.color}|${style.backgroundColor}`;
        });
      const pair = (n) => `rgb(${n}, ${n}, ${n})|rgb(${n}, ${n}, ${n})`;
      const matches = (id) =>
        frame.locator(`#${id}`).evaluate((e) =>
          ['hover', 'focus', 'focus-visible', 'active', 'disabled'].filter((s) => e.matches(`:${s}`)),
        );
      const pick = async (id) => {
        await frame.locator(`#${id}`).click({ position: { x: 4, y: 4 } });
        await page.waitForTimeout(800);
        await park();
      };
      const rules0 = await countRules();

      /**
       * Selects the element, enters the real state, reads the color; then forces the same states
       * from the panel and reads it again
       */
      const compare = async (name, id, enter, leave, expected) => {
        await pick(id);
        const rest = await colorOf(id);
        await enter();
        await page.waitForTimeout(450);
        const states = await matches(id);
        const real = await colorOf(id);
        await leave();
        await park();
        for (const state of states) await toggle(state).click();
        await page.waitForTimeout(800);
        const forced = await colorOf(id);
        await clear();
        const after = await colorOf(id);
        out[name] = { rest, real, forced, states };
        expect(`${name}: the real state has the color of its rule`, real === expected.real, { real, expected: expected.real });
        expect(`${name}: forced is ${expected.forced ?? 'the real one'}`, forced === (expected.forced ?? real), { forced, real });
        expect(`${name}: cleared is rest again`, after === rest, { after, rest });
        expect(`${name}: the rule is told apart from rest`, real !== rest || expected.same === true, { real, rest });
      };
      const hoverOver = (id) => () => frame.locator(`#${id}`).hover();
      const unhover = park;

      // A later rule of the same specificity wins over the state's rule in the real cascade, and so
      // it has to for the copy: the copy is where the rule is, not at the end of the page
      await compare('early', 'fx-early', hoverOver('fx-early'), unhover, {
        // The color is the later rule's; the background is the state's rule, the only one that sets it
        real: 'rgb(2, 2, 2)|rgb(1, 1, 1)',
      });
      await compare('late', 'fx-late', hoverOver('fx-late'), unhover, { real: pair(1) });
      await compare('media', 'fx-media', hoverOver('fx-media'), unhover, { real: pair(3) });
      await compare('layer', 'fx-layer', hoverOver('fx-layer'), unhover, { real: pair(4) });
      // Rules inside the other at-rules that can hold a style rule: the copy is inserted into whatever holds the original
      await compare('@supports', 'fx-supports', hoverOver('fx-supports'), unhover, { real: pair(16) });
      await compare('@container', 'fx-container', hoverOver('fx-container'), unhover, { real: pair(17) });
      await compare('@scope', 'fx-scoped', hoverOver('fx-scoped'), unhover, { real: pair(18) });
      // `@starting-style` holds the style an element has before its first update, not one for a state: the rule is not
      // met by a real hover, and a copy of it is not either (nothing changes in either way)
      await compare('@starting-style', 'fx-starting', hoverOver('fx-starting'), unhover, {
        real: 'rgb(0, 0, 0)|rgb(255, 255, 255)',
        same: true,
      });
      await compare('where', 'fx-where', hoverOver('fx-where'), unhover, { real: pair(5) });
      await compare('nesting', 'fx-nest', hoverOver('fx-nest'), unhover, { real: pair(8) });
      await compare('list', 'fx-list', hoverOver('fx-list'), unhover, { real: pair(10) });
      await compare('class named like a state', 'fx-class', hoverOver('fx-class'), unhover, {
        real: pair(12),
        // The class `fx-class:hover` has the state in its name: a rule for that class applies at
        // rest, and forcing a hover must not break it (that no copy is made of it is a unit test of
        // the rewriter: this only shows that the page keeps working)
        forced: pair(12),
        same: true,
      });
      // Two states at once, as the rule needs both
      await compare(
        'combo',
        'fx-combo',
        async () => {
          await frame.locator('#fx-combo').evaluate((e) => e.focus());
          await frame.locator('#fx-combo').hover();
        },
        async () => {
          await frame.locator('#fx-combo').evaluate((e) => e.blur());
          await park();
        },
        { real: pair(9) },
      );
      // Two states that are written one inside the other (`&:hover { &:focus { … } }`), also with an
      // `@media` between them: the copy of the outer rule has to have the inner one rewritten too
      const focusAndHover = (id) => async () => {
        await frame.locator(`#${id}`).evaluate((e) => e.focus());
        await frame.locator(`#${id}`).hover();
      };
      const blurAndLeave = (id) => async () => {
        await frame.locator(`#${id}`).evaluate((e) => e.blur());
        await park();
      };
      await compare('nested rules', 'fx-nest2', focusAndHover('fx-nest2'), blurAndLeave('fx-nest2'), {
        real: pair(14),
      });
      await compare('nested through @media', 'fx-nest3', focusAndHover('fx-nest3'), blurAndLeave('fx-nest3'), {
        real: pair(15),
      });
      // A state that the element has when something inside it has it: select the child, force hover
      await pick('fx-child');
      const childRest = await colorOf('fx-child');
      await frame.locator('#fx-child').hover();
      await page.waitForTimeout(450);
      const childReal = await colorOf('fx-child');
      await park();
      await toggle('hover').click();
      await page.waitForTimeout(800);
      const childForced = await colorOf('fx-child');
      out.ancestor = {
        rest: childRest,
        real: childReal,
        forced: childForced,
        parentMark: await frame.locator('#fx-parent').getAttribute('data-se-force'),
        childMark: await frame.locator('#fx-child').getAttribute('data-se-force'),
      };
      expect('the ancestor rule applies to a really hovered child', childReal === pair(7), childReal);
      expect('and to a forced one: the parent is hovered too', childForced === childReal, out.ancestor);
      expect('the parent carries the inherited state, and `focus` would not be inherited', out.ancestor.parentMark === 'hover');
      await clear();
      expect('and the parent has no mark after it', (await frame.locator('#fx-parent').getAttribute('data-se-force')) === null);

      // `:disabled` on an element that is not disabled
      await compare(
        'disabled',
        'fx-dis',
        () => frame.locator('#fx-dis').evaluate((e) => (e.disabled = true)),
        () => frame.locator('#fx-dis').evaluate((e) => (e.disabled = false)),
        { real: pair(11) },
      );
      // `:focus-visible`, entered by the keyboard
      await compare(
        'focus-visible',
        'fx-focus',
        async () => {
          await frame.locator('#fx-focus').evaluate((e) => e.focus());
          if (!(await frame.locator('#fx-focus').evaluate((e) => e.matches(':focus-visible')))) {
            await page.keyboard.press('ArrowDown');
          }
        },
        () => frame.locator('#fx-focus').evaluate((e) => e.blur()),
        { real: pair(13) },
      );

      // The limit: a rule that needs the state to be absent still applies to a forced element, the
      // copy cannot take it away. (It is why the panel says so.)
      await pick('fx-not');
      const notRest = await colorOf('fx-not');
      await frame.locator('#fx-not').hover();
      await page.waitForTimeout(450);
      const notReal = await colorOf('fx-not');
      await park();
      await toggle('hover').click();
      await page.waitForTimeout(800);
      const notForced = await colorOf('fx-not');
      await clear();
      out.not = { rest: notRest, real: notReal, forced: notForced };
      expect(':not(:hover): at rest the rule applies', notRest === pair(6), notRest);
      expect(':not(:hover): really hovered it does not', notReal === 'rgb(0, 0, 0)|rgb(255, 255, 255)', notReal);
      expect(':not(:hover): forced, it still does (the documented limit)', notForced === pair(6), notForced);

      // Everything is put back
      const rulesEnd = await countRules();
      expect('the sheets have the rules they had', rulesEnd === rules0, { rules0, rulesEnd });
      expect('no mark is left', (await frame.locator('[data-se-force]').count()) === 0);

      // The copies are not the page's: the catalogs of tokens and classes do not read them, and
      // "Copy as HTML" has no mark
      await pick('fx-early');
      await toggle('hover').click();
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        window.__seen = [];
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        channel.on('story-editor/classes', (catalog) => window.__seen.push(JSON.stringify(catalog)));
        channel.on('story-editor/tokens', (catalog) => window.__seen.push(JSON.stringify(catalog)));
        channel.emit('story-editor/request-catalogs', { tokens: true, classes: true });
      });
      // A new sheet makes both catalogs read the page again, while the copies are there
      await frame.locator('head').evaluate((head) => {
        const style = document.createElement('style');
        style.id = 'fx-dummy';
        style.textContent = '.fx-dummy { color: red; --fx-dummy: 1px; } .fx-dummy:hover { color: blue; }';
        head.append(style);
      });
      await page.waitForTimeout(1500);
      const seen = await page.evaluate(() => window.__seen);
      out.catalogs = { events: seen.length, sawDummy: seen.some((text) => text.includes('fx-dummy')) };
      expect('the catalogs were read again (the check is not vacuous)', out.catalogs.sawDummy, out.catalogs);
      expect('the copies are not in the catalogs', !seen.some((text) => text.includes('data-se-force')), seen.filter((t) => t.includes('data-se-force')).map((t) => t.slice(0, 200)));
      // "Copy as HTML" reads the story's own markup, so the state is forced on the story's button
      // (the fixtures are outside the story's root and would never be in it)
      await clear();
      await frame.locator('#storybook-root button').first().click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(800);
      await park();
      await toggle('hover').click();
      await page.waitForTimeout(800);
      const html = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
            const requestId = 'flow-html';
            const done = (answer) => {
              if (answer.requestId !== requestId) return;
              channel.off('story-editor/export-html-done', done);
              resolve(answer);
            };
            channel.on('story-editor/export-html-done', done);
            channel.emit('story-editor/export-html', { requestId, storyId: 'radix-button--solid' });
          }),
      );
      expect('"Copy as HTML" has an answer', html.ok === true && html.html.includes('rt-Button'), html.error);
      expect('and the story\'s own button has the mark at that moment', (await frame.locator('#storybook-root button[data-se-force]').count()) > 0);
      expect('but the HTML does not', !html.html.includes('data-se-force'));
      await clear();
      await frame.locator('#fx-dummy').evaluate((e) => e.remove());

      await editMode(false);
      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
