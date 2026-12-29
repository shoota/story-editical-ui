// shadcn/ui example, part 4: what is drawn in a portal. A dialog, a popover, a select, a tooltip and a
// dropdown menu (Radix, through shadcn/ui) are drawn on the body, beside the story's root and not in
// it. The stories `shadcn/<Component> > Open` keep each one open (the `open` prop, so that nothing
// closes it). The dev server of `examples/shadcn-ui` must be running on port 6008. Needs nothing
// copied in. Writes `src/components/Popover.stories.tsx` (the last part saves an edit to it): put it
// back with `git checkout examples/shadcn-ui/src/components/Popover.stories.tsx` after.
// For each of the five:
//   - the content is outside `#storybook-root`, a child of the body or of what the body holds
//   - contrast reads its texts (the numbers are what the page has: a text under a scrim, or under
//     a list that opens over it, or that takes no pointer in a modal, cannot be told)
//   - the accessibility check reads it (the dialog's heading and its buttons, with the places that
//     start at the body)
//   - the styled HTML copy says that it is not in the copy, with how many
//   - a click in edit mode selects it, and the panel names it
//   - it is not in the Layers list (a stated limit: the list is the story's root)
//   - a class removed from it changes how it looks, and Undo takes that back
// And for the popover, an edit saved to the story file is applied again after a reload.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && !/favicon\.ico|Failed to load resource/.test(m.text()))
          errors.push(m.text().slice(0, 200));
      });
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      await page.setViewportSize({ width: 1440, height: 1000 });
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const base = 'http://127.0.0.1:6008/?path=/story/';

      const CASES = [
        {
          name: 'Dialog',
          kept: 'Edit profile',
          only: 'Make changes to your profile',
          inLayers: 'h2.font-heading',
          id: 'shadcn-dialog--open',
          slot: 'dialog-title',
          trigger: 'dialog-trigger',
          label: /^h2\.font-heading\.leading-none "Edit profile"/,
          text: 'Edit profile',
          remove: 'leading-none',
          prop: 'lineHeight',
          outside: 2,
          contrast: /^4 texts at AA: 3 pass, 0 fail, 1 cannot be told\./,
          untold: 'Edit profile',
        },
        {
          name: 'Popover',
          kept: 'Open popover',
          only: 'Dimensions',
          inLayers: 'Dimensions',
          id: 'shadcn-popover--open',
          slot: 'popover-title',
          trigger: 'popover-trigger',
          label: /^div\.font-medium "Dimensions"/,
          text: 'Dimensions',
          remove: 'font-medium',
          prop: 'fontWeight',
          outside: 1,
          contrast: /^3 texts at AA: 3 pass, 0 fail\./,
        },
        {
          name: 'Select',
          kept: 'Banana',
          only: 'Apple',
          inLayers: 'Apple',
          id: 'shadcn-select--open',
          slot: 'select-item',
          trigger: 'select-trigger',
          label: /^div\.relative\.flex "Apple"/,
          text: 'Apple',
          remove: 'text-sm',
          prop: 'fontSize',
          outside: 1,
          contrast: /^5 texts at AA: 4 pass, 0 fail, 1 cannot be told\./,
          untold: 'Banana',
        },
        {
          name: 'Tooltip',
          kept: 'Hover',
          only: 'Add to library',
          inLayers: 'Add to library',
          id: 'shadcn-tooltip--open',
          slot: 'tooltip-content',
          trigger: 'tooltip-trigger',
          label: /^div\.z-50\.inline-flex "Add to library"/,
          text: 'Add to library',
          remove: 'text-xs',
          prop: 'fontSize',
          outside: 1,
          contrast: /^2 texts at AA: 2 pass, 0 fail\./,
        },
        {
          name: 'Dropdown Menu',
          kept: 'Open menu',
          only: 'Log out',
          inLayers: 'ProfileShift',
          id: 'shadcn-dropdown-menu--open',
          slot: 'dropdown-menu-item',
          trigger: 'dropdown-menu-trigger',
          label: /^div\.group\/dropdown-menu-item\.relative "ProfileShift\+P"/,
          text: 'Profile',
          remove: 'text-sm',
          prop: 'fontSize',
          outside: 1,
          contrast: /^7 texts at AA: 6 pass, 0 fail, 1 cannot be told\./,
          untold: 'Open menu',
        },
      ];

      const open = async (id, slot) => {
        await page.goto(`${base}${id}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator(`[data-slot="${slot}"]`).first().waitFor({ timeout: 60000 });
        // A portal's content animates in
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      // What the three checks that read the whole page say about a story: the accessibility check (its
      // report), CSS coverage (how many elements it read) and the styled HTML copy (its notes and its text)
      const measure = async (id, slot) => {
        await open(id, slot);
        await page.evaluate(() => {
          window.__a11y = [];
          window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/a11y-done', (m) => window.__a11y.push(m));
        });
        await panel.getByRole('button', { name: 'Check accessibility', exact: true }).click();
        await page.waitForFunction(() => window.__a11y.length > 0, null, { timeout: 20000 });
        const a11y = await page.evaluate(() => window.__a11y[0]);
        await panel.getByRole('button', { name: 'Check coverage', exact: true }).click();
        await page.waitForTimeout(3500);
        const m = /Read (\d+) elements/.exec(await panel.innerText());
        await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
        const area = panel.getByLabel('Exported text');
        await area.waitFor({ timeout: 30000 });
        return {
          ok: a11y.ok,
          report: a11y.report,
          read: m ? Number(m[1]) : NaN,
          markup: await area.inputValue(),
          notes: await panel.getByRole('list', { name: 'Not exported' }).locator('li').allTextContents(),
        };
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const looks = (slot, prop) =>
        frame.locator(`[data-slot="${slot}"]`).first().evaluate((e, p) => getComputedStyle(e)[p], prop);
      // The list of layers: what the panel says between its heading and the next section
      const layersText = async () => {
        const text = await panel.innerText();
        const start = text.indexOf('Layers');
        const ends = ['Properties', 'Component clipboard']
          .map((word) => text.indexOf(word, start))
          .filter((index) => index > start);
        return text.slice(start, Math.min(...ends));
      };

      await page.goto(`${base}shadcn-dialog--open`, { timeout: 60000 });
      for (const c of CASES) {
        await open(c.id, c.slot);
        const mine = {};
        out.data[c.name] = mine;

        // ---- where it is drawn ---------------------------------------------------------------
        const where = await frame.locator(`[data-slot="${c.slot}"]`).first().evaluate((e) => ({
          inRoot: e.closest('#storybook-root') !== null,
          underBody: document.body.contains(e),
          visible: e.getBoundingClientRect().width > 0,
        }));
        expect(`${c.name}: it is on the body, outside the story's root`, !where.inRoot && where.underBody && where.visible, where);

        // ---- contrast ------------------------------------------------------------------------
        await panel.getByRole('button', { name: /^Check (contrast|again)/ }).first().click();
        await page.waitForTimeout(2500);
        const summary = (await panel.getByLabel('Summary').innerText()).trim();
        mine.contrast = summary;
        expect(`${c.name}: contrast reads the texts in the portal`, c.contrast.test(summary), summary);
        // The one text that cannot be told is the trigger, which the open content is drawn over (and
        // not one of the texts in the portal, which sit on a layer of their own that is opaque)
        const details = panel.locator('details').filter({ hasText: 'Not checked' });
        const untold = [];
        if (await details.count()) {
          if (!(await details.evaluate((d) => d.open))) await details.locator('summary').click();
          untold.push(
            ...(await panel
              .getByLabel('Texts not checked')
              .locator('li button')
              .evaluateAll((items) => items.map((item) => item.textContent ?? ''))),
          );
        }
        mine.untold = untold;
        expect(
          `${c.name}: what contrast cannot tell is the trigger and nothing in the portal`,
          c.untold === undefined ? untold.length === 0 : untold.length === 1 && untold[0].includes(`"${c.untold}"`),
          untold,
        );
        await panel.getByRole('button', { name: 'Clear', exact: true }).first().click().catch(() => {});

        // ---- accessibility, CSS coverage and the copy, with it open and with it closed ------------
        const closed = await measure(c.id.replace('--open', '--closed'), c.trigger);
        const opened = await measure(c.id, c.slot);
        const a11y = opened.report;
        mine.a11y = {
          ok: opened.ok,
          scanned: a11y?.scanned,
          scannedClosed: closed.report?.scanned,
          headings: a11y?.headings.map((h) => [h.name, h.target.selector]),
          tabs: a11y?.tabs.map((t) => [t.name, t.target.selector.slice(0, 20)]),
        };
        expect(`${c.name}: the accessibility check answers, and reads more than the closed story has`, opened.ok === true && closed.ok === true && a11y.scanned > closed.report.scanned, mine.a11y);
        if (c.name === 'Dialog') {
          const heading = a11y.headings.find((h) => h.name === 'Edit profile');
          expect('Dialog: its heading is read, at a place that starts at the body', heading !== undefined && heading.target.selector.startsWith('body > '), a11y.headings);
          const save = a11y.tabs.find((t) => t.name === 'Save changes');
          const close = a11y.tabs.find((t) => t.name === 'Close');
          expect('Dialog: its buttons are in the tab order, the one that only a screen reader has a name for too', save?.target.selector.startsWith('body > ') && close?.target.selector.startsWith('body > '), a11y.tabs.map((t) => t.name));
        }
        // CSS coverage reads the whole document, so it reads the elements of the portal too
        mine.coverage = { readOpen: opened.read, readClosed: closed.read };
        expect(`${c.name}: CSS coverage reads more elements with it open (${opened.read}) than closed (${closed.read})`, opened.read > closed.read && closed.read > 50, mine.coverage);
        // The copy has the story and not the portal, and says that there is a portal
        mine.notes = opened.notes;
        const note = opened.notes.find((n) => n.startsWith('Drawn in the body beside the story, not copied'));
        expect(`${c.name}: the copy says what is not in it (${c.outside})`, note !== undefined && note.endsWith(`: ${c.outside}`), opened.notes);
        expect(`${c.name}: with the story's own text in it (${c.kept}), and the portal's (${c.only}) not`, opened.markup.includes(c.kept) && !opened.markup.includes(c.only), opened.markup.length);
        expect(`${c.name}: the closed story's copy has no such note`, !closed.notes.some((n) => n.startsWith('Drawn in the body')), closed.notes);
        // (back on the open story, in the state that the next part needs)

        // ---- selecting it, and Layers --------------------------------------------------------
        await editMode(true);
        const layersBefore = await layersText();
        await frame.locator(`[data-slot="${c.slot}"]`).first().click({ position: { x: 4, y: 4 } });
        await page.waitForTimeout(900);
        const text = (await panel.innerText()).replace(/\n+/g, ' | ');
        const properties = text.slice(text.indexOf('Properties | ') + 13);
        mine.selected = properties.slice(0, 80);
        expect(`${c.name}: a click on it selects it, and the panel names it`, c.label.test(properties), mine.selected);
        const layersAfter = await layersText();
        mine.layers = layersAfter.replace(/\n+/g, ' | ').slice(0, 120);
        expect(`${c.name}: it is not in Layers (the list is the story's root)`, !layersBefore.includes(c.inLayers) && !layersAfter.includes(c.inLayers), { layersBefore, layersAfter });

        // ---- an edit, and taking it back -----------------------------------------------------
        const before = await looks(c.slot, c.prop);
        await panel.getByRole('button', { name: `Remove class ${c.remove}`, exact: true }).click();
        await page.waitForTimeout(600);
        const changed = await looks(c.slot, c.prop);
        mine.edit = { remove: c.remove, prop: c.prop, before, changed };
        expect(`${c.name}: removing ${c.remove} changes ${c.prop}`, changed !== before, mine.edit);
        await panel.getByRole('button', { name: 'Undo', exact: true }).click();
        await page.waitForTimeout(600);
        const undone = await looks(c.slot, c.prop);
        mine.edit.undone = undone;
        expect(`${c.name}: Undo takes it back`, undone === before, mine.edit);
        await editMode(false);
      }

      // ---- an edit saved to the story file is applied again after a reload ----------------------
      const popover = CASES[1];
      await open(popover.id, popover.slot);
      await editMode(true);
      const weightBefore = await looks(popover.slot, 'fontWeight');
      await frame.locator(`[data-slot="${popover.slot}"]`).first().click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(900);
      await panel.getByRole('button', { name: 'Remove class font-medium', exact: true }).click();
      await page.waitForTimeout(600);
      const weightEdited = await looks(popover.slot, 'fontWeight');
      await panel.getByRole('button', { name: 'Save to this story' }).click();
      await panel.getByText('Saved to the story file').waitFor({ timeout: 20000 });
      await page.waitForTimeout(1500);
      await open(popover.id, popover.slot);
      await page.waitForTimeout(1500);
      const weightReloaded = await looks(popover.slot, 'fontWeight');
      out.data.saved = { weightBefore, weightEdited, weightReloaded };
      expect('Popover: an edit saved to the story file is there after a reload', weightBefore === '500' && weightEdited === '400' && weightReloaded === '400', out.data.saved);

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
