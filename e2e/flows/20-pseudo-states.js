// Pseudo-class states (M8, `pseudoStates`), part 1: a forced state looks like the real one. On a real
// design system (Radix Themes, whose rules are `:where(…:hover)` inside `@media (hover: hover)`),
// the computed style of a button in each real state (really hovered, really focused with the
// keyboard, the mouse really down, really disabled) is compared, property by property, with the
// same button with the state forced from the panel. The mouse is parked outside the preview first
// and the rest look is checked to differ from the state's look, so a check cannot pass because the
// pointer is still over the element. Writes no file. The dev server of `examples/radix-themes`
// must be running on port 6007, with `features: { pseudoStates: true }` (it is, in its config).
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
      const btn = frame.locator('#storybook-root button').first();
      const select = async (locator) => {
        await locator.click({ position: { x: 4, y: 4 } });
        await page.waitForTimeout(900);
        await park();
      };
      const park = async () => {
        await page.mouse.move(2, 2);
        await page.waitForTimeout(450);
      };
      const toggle = (name) => panel.getByRole('button', { name: `:${name}`, exact: true });
      const pressed = async () => {
        const names = ['hover', 'focus', 'focus-visible', 'active', 'disabled'];
        const result = [];
        for (const name of names) {
          if ((await toggle(name).getAttribute('aria-pressed')) === 'true') result.push(name);
        }
        return result;
      };
      /** Every computed property of the element, so nothing the state changes can be missed */
      const look = () =>
        btn.evaluate((e) => {
          const style = getComputedStyle(e);
          const all = {};
          for (const property of style) all[property] = style.getPropertyValue(property);
          return all;
        });
      const diff = (a, b) =>
        [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => a[key] !== b[key]);
      /** The states the element really has now */
      const really = () =>
        btn.evaluate((e) =>
          ['hover', 'focus', 'focus-visible', 'active', 'disabled'].filter((s) => e.matches(`:${s}`)),
        );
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
      const marked = () => frame.locator('[data-se-force]').count();
      const clear = async () => {
        const button = panel.getByRole('button', { name: 'Clear', exact: true });
        if (await button.count()) await button.click();
        await page.waitForTimeout(600);
      };
      /**
       * Looks at one state: the look the element has in the real state, then the look with those
       * states forced from the panel, and what differs
       */
      const compareState = async (name, enter, leave, expectStates) => {
        await park();
        const rest = await look();
        await enter();
        await page.waitForTimeout(500);
        const states = await really();
        const real = await look();
        await leave();
        await park();
        const back = await look();
        expect(`${name}: the real state goes away again`, diff(rest, back).length === 0, diff(rest, back));
        expect(`${name}: the state has the states it should (${expectStates})`, expectStates.every((s) => states.includes(s)), states);
        const changed = diff(rest, real);
        expect(`${name}: the real state looks different from rest (the check is not vacuous)`, changed.length > 0);
        const rules0 = await countRules();
        for (const state of states) await toggle(state).click();
        await page.waitForTimeout(800);
        const forced = await look();
        const differences = diff(real, forced);
        expect(`${name}: forced looks like real`, differences.length === 0, {
          differences: differences.map((key) => [key, real[key], forced[key]]).slice(0, 8),
        });
        const rulesForced = await countRules();
        const shown = await pressed();
        expect(`${name}: the buttons show what is forced`, JSON.stringify(shown) === JSON.stringify(states), { shown, states });
        expect(`${name}: the element carries the mark`, (await btn.getAttribute('data-se-force')) === states.join(' '), await btn.getAttribute('data-se-force'));
        await clear();
        const cleared = await look();
        expect(`${name}: cleared looks like rest`, diff(rest, cleared).length === 0, diff(rest, cleared));
        expect(`${name}: no mark is left`, (await marked()) === 0, await marked());
        const rules1 = await countRules();
        expect(`${name}: the copies are taken out again`, rules1 === rules0, { rules0, rulesForced, rules1 });
        out[name] = { states, changed: changed.slice(0, 6), copies: rulesForced - rules0 };
        expect(`${name}: there are copies while it is forced`, rulesForced > rules0, { rules0, rulesForced });
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await open('radix-button--solid', '#storybook-root button');
      await editMode(true);
      await select(btn);
      expect('the States group is shown', (await panel.getByText('States', { exact: true }).count()) === 1);
      expect('the five states are offered', (await panel.getByRole('button', { name: /^:(hover|focus|focus-visible|active|disabled)$/ }).count()) === 5);
      const rest0 = await look();
      const rules0 = await countRules();

      // The pointer over the button (the element stays selected)
      await compareState(
        'hover',
        () => btn.hover(),
        park,
        ['hover'],
      );
      // The keyboard: `:focus-visible` (and `:focus`, which a really focused element has too)
      await compareState(
        'focus-visible',
        async () => {
          await btn.evaluate((e) => e.focus());
          if (!(await btn.evaluate((e) => e.matches(':focus-visible')))) await page.keyboard.press('ArrowDown');
        },
        () => btn.evaluate((e) => e.blur()),
        ['focus', 'focus-visible'],
      );
      // The mouse really down on it (hover as well)
      await compareState(
        'active',
        async () => {
          await btn.hover();
          await page.mouse.down();
        },
        () => page.mouse.up(),
        ['hover', 'active'],
      );
      // `:disabled` is not compared here: Radix's rule for a disabled button changes only the cursor,
      // and in edit mode the editor sets the cursor on everything. Part 2 compares it on a fixture

      // The whole page is as it was when nothing is forced
      await park();
      const restEnd = await look();
      expect('after all of it the button looks as it did', diff(rest0, restEnd).length === 0, diff(rest0, restEnd));
      expect('and the sheets have the rules they had', (await countRules()) === rules0);

      // The marks on `html` and `body` (an ancestor is hovered when something in it is) are not a
      // theme switch: they do not make the sheets be read again and the copies be made again.
      // (The catalogs would not show it, they are not sent twice when they did not change; the
      // copies do: a rebuild would insert them a second time)
      await frame.locator('body').evaluate(() => {
        window.__inserts = 0;
        for (const proto of [CSSStyleSheet.prototype, CSSGroupingRule.prototype]) {
          const original = proto.insertRule;
          proto.insertRule = function (...args) {
            window.__inserts++;
            return original.apply(this, args);
          };
        }
      });
      const before = await countRules();
      await toggle('hover').click();
      await page.waitForTimeout(1800);
      out.marksOnRoots = await frame.locator('html').evaluate((html) => [
        html.getAttribute('data-se-force'),
        document.body.getAttribute('data-se-force'),
      ]);
      out.inserts = {
        made: await frame.locator('body').evaluate(() => window.__inserts),
        copies: (await countRules()) - before,
      };
      expect('html and body carry the inherited state', out.marksOnRoots.every((mark) => mark === 'hover'), out.marksOnRoots);
      expect('the copies were made once, and not again for the marks', out.inserts.copies > 0 && out.inserts.made === out.inserts.copies, out.inserts);
      await clear();

      // A state belongs to the selected element: selecting another one drops it
      await toggle('hover').click();
      await page.waitForTimeout(600);
      expect('hover is forced', (await marked()) > 0);
      await panel.getByRole('button', { name: 'Select parent', exact: true }).click();
      await page.waitForTimeout(900);
      out.afterParent = { marks: await marked(), rules: await countRules() };
      expect('selecting the parent takes the state off the button', out.afterParent.marks === 0 && out.afterParent.rules === rules0, out.afterParent);
      expect('and the parent has none forced', (await pressed()).length === 0);
      await select(btn);
      expect('back on the button nothing is forced', (await pressed()).length === 0 && (await marked()) === 0);

      // Leaving edit mode drops it too
      await toggle('hover').click();
      await page.waitForTimeout(600);
      expect('hover is forced again', (await marked()) > 0);
      await editMode(false);
      out.afterEditOff = { marks: await marked(), rules: await countRules() };
      expect('leaving edit mode takes it off', out.afterEditOff.marks === 0 && out.afterEditOff.rules === rules0, out.afterEditOff);
      // Back in edit mode with the same element still selected (not clicked again), the buttons do
      // not claim a state that is not on the page. (This comes before any request of the flow's own:
      // a request makes the preview report the selection again, which would hide the check)
      await editMode(true);
      out.afterEditOff.backOn = {
        buttons: await panel.getByRole('button', { name: /^:(hover|focus|focus-visible|active|disabled)$/ }).count(),
        pressed: await pressed(),
      };
      expect('the buttons are there again', out.afterEditOff.backOn.buttons === 5, out.afterEditOff.backOn);
      expect('and none shows a state that is not forced', out.afterEditOff.backOn.pressed.length === 0, out.afterEditOff.backOn);
      await editMode(false);

      // Outside edit mode the group is not offered, and a request that arrives anyway is not carried out
      out.afterEditOff.buttons = await panel.getByRole('button', { name: /^:(hover|focus|focus-visible|active|disabled)$/ }).count();
      expect('the States group is not offered outside edit mode', out.afterEditOff.buttons === 0, out.afterEditOff);
      await page.evaluate(() =>
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/set-pseudo', { states: ['hover'] }),
      );
      await page.waitForTimeout(800);
      out.afterEditOff.late = { marks: await marked(), rules: await countRules() };
      expect('and a request that comes anyway forces nothing', out.afterEditOff.late.marks === 0 && out.afterEditOff.late.rules === rules0, out.afterEditOff.late);
      await editMode(true);
      await select(btn);
      expect('and it is not there when the element is selected again', (await pressed()).length === 0);

      // Another story in the same page (no reload): the state goes with the story, and the sheets are
      // as they were. The marks and the copies are in the page's head and on `html`, which a story
      // switch does not replace
      await toggle('hover').click();
      await page.waitForTimeout(600);
      expect('hover is forced before the switch', (await marked()) > 0);
      await page.locator('[data-item-id="radix-button--soft"]').click();
      await frame.locator('#storybook-root .rt-variant-soft').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      out.afterSwitch = { marks: await marked(), rules: await countRules() };
      expect('switching story takes the state off and the copies out', out.afterSwitch.marks === 0 && out.afterSwitch.rules === rules0, out.afterSwitch);
      await page.locator('[data-item-id="radix-button--solid"]').click();
      await frame.locator('#storybook-root .rt-variant-solid').first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(1500);
      await editMode(true);
      await select(btn);
      expect('and back on the first story nothing is forced', (await pressed()).length === 0 && (await marked()) === 0);

      // A render that replaces the element (a remount) keeps the state on the new one
      await park();
      const rest1 = await look();
      await btn.hover();
      await page.waitForTimeout(500);
      const realHover = await look();
      await park();
      await toggle('hover').click();
      await page.waitForTimeout(600);
      // The old element gets a property of its own: a new element will not have it
      await btn.evaluate((e) => {
        e.__beforeRemount = true;
      });
      await page.evaluate(() =>
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('forceRemount', { storyId: 'radix-button--solid' }),
      );
      await page.waitForTimeout(2500);
      expect('the remount replaced the element (the check is not vacuous)', (await btn.evaluate((e) => e.__beforeRemount)) === undefined);
      const afterRemount = await look();
      out.remount = { marked: await btn.getAttribute('data-se-force'), differences: diff(realHover, afterRemount).length };
      expect('after a remount the new element has the mark', out.remount.marked === 'hover', out.remount);
      expect('and looks hovered', diff(realHover, afterRemount).length === 0, diff(realHover, afterRemount));
      expect('the rest look was different (not vacuous)', diff(rest1, realHover).length > 0);

      // A sheet that changes while a state is forced: the copies are made again from the new rules
      await frame.locator('head').evaluate((head) => {
        const style = document.createElement('style');
        style.id = 'flow-late';
        style.textContent = 'button.rt-Button:hover { outline: 5px dotted rgb(9, 9, 9) !important; }';
        head.append(style);
      });
      await page.waitForTimeout(1500);
      out.late = await btn.evaluate((e) => getComputedStyle(e).outlineColor);
      expect('a rule added while the state is forced applies to it', out.late === 'rgb(9, 9, 9)', out.late);
      await clear();
      await park();
      expect('and not any more when it is cleared', (await btn.evaluate((e) => getComputedStyle(e).outlineColor)) !== 'rgb(9, 9, 9)');
      await frame.locator('#flow-late').evaluate((e) => e.remove());

      await editMode(false);
      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
