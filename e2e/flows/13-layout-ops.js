// Structure and layout operations on a design page (M4). Writes no files: everything stays a
// draft in sessionStorage. Needs the committed example page `Screens/Welcome`.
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
      const base = 'http://127.0.0.1:6006/?path=/story/';
      const STORY = 'screens-welcome--default';
      const tree = () => panel.getByRole('tree', { name: 'Page layers' });
      const layerButtons = (name) => tree().getByRole('button', { name });
      const rows = () => tree().getByRole('treeitem').allInnerTexts();
      const draft = () =>
        page.evaluate(
          (id) => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null')?.[id] ?? null,
          STORY,
        );
      const ids = (list) => (list ?? []).map((node) => node.id);
      // The children of the example's "Page" node, and the nodes at the top level
      const pageIds = async () => ids((await draft())?.design?.nodes?.[0]?.children);
      const rootNodes = async () => (await draft())?.design?.nodes ?? [];
      const root = () =>
        frame
          .locator('#storybook-root')
          .evaluate((e) => e.innerHTML.replace(/ data-se-loc="[^"]*"/g, ''));
      const open = async () => {
        await page.goto(base + STORY, { timeout: 60000 });
        await frame.locator('#storybook-root h2').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(1500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(300);
      };
      const press = async (name) => {
        await panel.getByRole('button', { name, exact: true }).click();
        await page.waitForTimeout(1000);
      };
      const selectedRows = () => tree().locator('[aria-selected="true"]').allInnerTexts();
      const buttonTexts = () => frame.locator('#storybook-root button').allInnerTexts();
      const look = () =>
        frame.locator('#storybook-root').evaluate((e) =>
          [...e.querySelectorAll('button')].map((b) => ({
            text: b.textContent,
            width: Math.round(b.getBoundingClientRect().width),
            upper: getComputedStyle(b).textTransform === 'uppercase',
          })),
        );
      const centre = async (sel) => {
        const b = await frame.locator(sel).first().boundingBox();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(base + 'example-button--primary', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await open();
      const initialRoot = await root();
      // The page after each undoable step (the first is the saved page), to walk back and forth over
      const snapshots = [initialRoot];
      const snap = async () => snapshots.push(await root());

      // (1) Reorder with the buttons: a node goes down, and the page follows
      await layerButtons(/^Button/)
        .nth(0)
        .click(); // "Continue"
      await page.waitForTimeout(500);
      await press('Move Button down');
      out.afterDown = { ids: await pageIds(), buttons: await buttonTexts() };
      expect(
        'down moves the node after its sibling',
        JSON.stringify(out.afterDown.ids) === JSON.stringify(['n2', 'n4', 'n7', 'n5']) &&
          out.afterDown.buttons.at(-1)?.includes('Continue'),
        out.afterDown,
      );
      await snap();
      expect(
        'down is disabled at the end',
        await panel.getByRole('button', { name: 'Move Button down', exact: true }).isDisabled(),
      );

      // (2) Edits follow a node: a width and a class on "Continue", then it moves
      await tool.click();
      await page.waitForTimeout(500);
      const continueAt = await centre('#storybook-root > div > button.button-primary');
      await page.mouse.click(continueAt.x, continueAt.y);
      await page.waitForTimeout(600);
      const width = panel.getByRole('textbox', { name: 'width', exact: true });
      await width.fill('222');
      await width.blur();
      await page.waitForTimeout(700);
      await snap();
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await page.getByRole('textbox', { name: 'Search classes' }).fill('u-uppercase');
      await page
        .getByRole('option', { name: /u-uppercase/ })
        .first()
        .click();
      await page.waitForTimeout(700);
      await snap();
      const marked = (list) => list.filter((b) => b.width === 222 || b.upper);
      const edited = await look();
      expect(
        'the class and the width are on Continue only',
        marked(edited).length === 1 && marked(edited)[0].text.includes('Continue'),
        edited,
      );
      await tool.click();
      await page.waitForTimeout(300);

      await layerButtons(/^Button/)
        .nth(1)
        .click(); // "Continue" again
      await page.waitForTimeout(400);
      await press('Move Button up');
      const afterUp = await look();
      expect(
        'the edits follow the node up',
        marked(afterUp).length === 1 &&
          marked(afterUp)[0].width === 222 &&
          marked(afterUp)[0].upper,
        afterUp,
      );
      await snap();

      // A new container at the end of the page, and the node dragged onto it from the layers
      await press('+ Container');
      await snap();
      const tops = await rootNodes();
      const container = tops.at(-1);
      expect(
        'the container is at the top level and empty',
        container?.kind === 'element' && container.tag === 'div' && !container.children,
        container,
      );
      const continueRow = tree()
        .getByRole('treeitem')
        .filter({ hasText: /^Button/ })
        .nth(0);
      const containerRow = tree()
        .getByRole('treeitem')
        .filter({ hasText: /^div element/ })
        .last();
      await continueRow.dragTo(containerRow);
      await page.waitForTimeout(1200);
      const inside = (await rootNodes()).find((n) => n.id === container.id);
      expect(
        'dragging a layer onto a container puts it inside',
        JSON.stringify(ids(inside?.children)) === JSON.stringify(['n5']) &&
          !(await pageIds()).includes('n5'),
        { inside: ids(inside?.children), page: await pageIds() },
      );
      const afterMove = await look();
      expect(
        'the edits went with it into the other parent, and the sibling has none',
        marked(afterMove).length === 1 &&
          marked(afterMove)[0].width === 222 &&
          marked(afterMove)[0].upper,
        afterMove,
      );
      await snap();

      // (3) Duplicate: a copy of a node with no edits has none, a copy of an edited node has the same
      await layerButtons(/^Button/)
        .nth(0)
        .click(); // "Not now"
      await page.waitForTimeout(400);
      await press('Duplicate Button');
      out.afterPlainDuplicate = { page: await pageIds(), selected: await selectedRows() };
      expect(
        'a copy of a node without edits has none',
        marked(await look()).length === 1,
        await look(),
      );
      await snap();
      const rowsOfButtons = layerButtons(/^Button/);
      await rowsOfButtons.nth((await rowsOfButtons.count()) - 1).click(); // the edited one, in the container
      await page.waitForTimeout(400);
      await press('Duplicate Button');
      const both = await look();
      expect(
        'a copy of an edited node has the same edits',
        marked(both).length === 2 && marked(both).every((b) => b.width === 222 && b.upper),
        both,
      );
      const edits = (await draft()).overrides.map((o) => o.selector);
      expect(
        'the copy has an edit of its own, anchored to its own id',
        edits.length === 2 &&
          new Set(edits).size === 2 &&
          edits.includes('[data-se-node="n5"]') &&
          edits.every((sel) => /^\[data-se-node="n\d+"\]$/.test(sel)),
        edits,
      );
      await snap();

      // (4) Wrap and unwrap are inverse
      const beforeWrap = await root();
      await layerButtons(/^h2/).nth(0).click();
      await page.waitForTimeout(400);
      await press('Wrap h2 in a container');
      expect(
        'wrapping changes the page and selects the wrapper',
        (await root()) !== beforeWrap && /^div/.test((await selectedRows())[0] ?? ''),
        await selectedRows(),
      );
      await snap();
      await press('Unwrap div');
      expect('unwrap gives back the page it was', (await root()) === beforeWrap);
      await snap();

      // (5) A row is a container with its layout, in one step; selected, it can become a column
      await press('+ Row');
      const rowDraft = await draft();
      const rowNode = rowDraft.design.nodes.at(-1);
      const rowOverride = rowDraft.overrides.find(
        (o) => o.selector === `[data-se-node="${rowNode.id}"]`,
      );
      out.row = { name: rowNode.name, style: rowOverride?.style };
      expect(
        'a row is a node with its layout',
        rowNode.name === 'Row' &&
          rowOverride?.style?.display === 'flex' &&
          rowOverride.style.flexDirection === 'row',
        out.row,
      );
      await snap();
      await layerButtons(/^Row/).click();
      await page.waitForTimeout(500);
      await press('Lay out in a column');
      const direction = await frame
        .locator(`[data-se-node="${rowNode.id}"]`)
        .evaluate((e) => getComputedStyle(e).flexDirection);
      expect('the row became a column', direction === 'column', direction);
      await snap();

      // (6) Rename
      const nameField = panel.getByRole('textbox', { name: 'Name of the selected layer' });
      await nameField.fill('Actions');
      await nameField.press('Enter');
      await page.waitForTimeout(800);
      expect(
        'rename shows in the layers',
        (await rows()).some((r) => r.startsWith('Actions')),
        await rows(),
      );
      await snap();

      // (7) A drag on the canvas
      await tool.click();
      await page.waitForTimeout(500);
      const orderBefore = await pageIds();
      const draftBeforeClick = JSON.stringify(await draft());
      const h2At = await centre('#storybook-root h2');
      await page.mouse.click(h2At.x, h2At.y);
      await page.waitForTimeout(500);
      expect(
        'a click without a drag changes no document',
        JSON.stringify(await draft()) === draftBeforeClick,
      );
      expect('a click selects', (await selectedRows()).length === 1, await selectedRows());
      // Letting go over the node that is dragged is not a move (nor a move into its parent)
      await page.mouse.move(h2At.x - 40, h2At.y);
      await page.mouse.down();
      await page.mouse.move(h2At.x - 20, h2At.y + 2, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(800);
      expect(
        'letting go over the dragged node changes nothing',
        JSON.stringify(await draft()) === draftBeforeClick,
        await pageIds(),
      );
      const card = await centre('#storybook-root article');
      const heading = await frame.locator('#storybook-root h2').first().boundingBox();
      const dragToHeading = async (release) => {
        await page.mouse.move(card.x, card.y);
        await page.mouse.down();
        await page.mouse.move(card.x + 12, card.y - 12, { steps: 3 });
        await page.mouse.move(heading.x + heading.width / 2, heading.y + 2, { steps: 8 });
        await release();
      };
      let shown = 0;
      await dragToHeading(async () => {
        shown = await frame.locator('html > [data-se-drop]').count();
        // Escape goes to the manager, which clears the selection; that also stops the drag
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await page.mouse.up();
      });
      await page.waitForTimeout(800);
      expect('a line shows where it would land', shown === 1, shown);
      expect(
        'Escape cancels a drag',
        JSON.stringify(await pageIds()) === JSON.stringify(orderBefore),
        await pageIds(),
      );
      expect('and the line is gone', (await frame.locator('html > [data-se-drop]').count()) === 0);
      // Escape went to the drag, not to the selection: the heading is still the selected layer
      const keptSelection = await selectedRows();
      expect(
        'the selection is kept',
        keptSelection.length === 1 && keptSelection[0].startsWith('h2'),
        keptSelection,
      );
      await dragToHeading(async () => page.mouse.up());
      await page.waitForTimeout(1200);
      const orderAfter = await pageIds();
      expect(
        'dragging the card above the heading moves it',
        orderAfter.indexOf('n4') < orderAfter.indexOf('n2') &&
          orderAfter.length === orderBefore.length &&
          orderAfter.length > 0,
        { orderBefore, orderAfter },
      );
      expect(
        'the release of a drag does not select what is under it',
        JSON.stringify(await selectedRows()) === JSON.stringify(keptSelection),
        await selectedRows(),
      );
      await snap();

      // A press that is not yet a drag does not outlive edit mode
      await page.keyboard.press('Escape'); // clears the selection
      await page.waitForTimeout(400);
      const beforeOff = JSON.stringify(await draft());
      const cardNow = await centre('#storybook-root article');
      const headingNow = await frame.locator('#storybook-root h2').first().boundingBox();
      await page.mouse.move(cardNow.x, cardNow.y);
      await page.mouse.down();
      await page.keyboard.press('Escape'); // nothing is selected: leaves edit mode
      await page.waitForTimeout(500);
      expect(
        'Escape left edit mode',
        (await tool.getAttribute('aria-pressed')) === 'false',
        await tool.getAttribute('aria-pressed'),
      );
      await page.mouse.move(cardNow.x + 12, cardNow.y - 12, { steps: 3 });
      await page.mouse.move(headingNow.x + headingNow.width / 2, headingNow.y + 2, { steps: 6 });
      expect(
        'a press from before does not start a drag once edit mode is off',
        (await frame.locator('html > [data-se-drop]').count()) === 0,
      );
      await page.mouse.up();
      await page.waitForTimeout(800);
      expect('and nothing moved', JSON.stringify(await draft()) === beforeOff);
      await tool.click();
      await page.waitForTimeout(500);

      // A row that runs the other way: "before" is the right edge of the box
      await frame.locator('[data-se-node="n1"]').evaluate((e) =>
        Object.assign(e.style, {
          display: 'flex',
          flexDirection: 'row-reverse',
          alignItems: 'flex-start',
        }),
      );
      await page.waitForTimeout(300);
      const target = await frame.locator('[data-se-node="n2"]').boundingBox();
      const dragged = await centre('#storybook-root article');
      await page.mouse.move(dragged.x, dragged.y);
      await page.mouse.down();
      await page.mouse.move(dragged.x + 12, dragged.y - 12, { steps: 3 });
      await page.mouse.move(target.x + target.width * 0.92, target.y + target.height / 2, {
        steps: 8,
      });
      const geometry = await frame.locator('html').evaluate((h) => ({
        line: h.querySelector(':scope > [data-se-drop]').getBoundingClientRect().left,
        right: h.querySelector('[data-se-node="n2"]').getBoundingClientRect().right,
      }));
      expect(
        'in a reversed row the line for "before" is on the right of the box',
        Math.abs(geometry.line - (geometry.right - 1)) < 3,
        geometry,
      );
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await page.mouse.up();
      await frame.locator('[data-se-node="n1"]').evaluate((e) => e.removeAttribute('style'));
      await page.waitForTimeout(500);
      expect('and cancelling it changes nothing', JSON.stringify(await draft()) === beforeOff);

      await tool.click();
      await page.waitForTimeout(300);

      // (8) Forged moves from inside the preview change nothing
      const stored = JSON.stringify(await draft());
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const send = (move) => channel.emit('story-editor/design-move', move);
        const ok = {
          storyId: 'screens-welcome--default',
          id: 'n2',
          target: 'n7',
          position: 'after',
        };
        send(null);
        send('x');
        send({});
        send({ ...ok, id: '__proto__' });
        send({ ...ok, target: 'constructor' });
        send({ ...ok, id: 'n99999' });
        send({ ...ok, target: 'n99999' });
        send({ ...ok, position: 'sideways' });
        send({ ...ok, position: undefined });
        send({ ...ok, storyId: 'example-button--primary' });
        send({ ...ok, storyId: 5 });
        send({ ...ok, id: 'n1', target: 'n2', position: 'inside' }); // into itself
        send({ ...ok, id: 'n7', target: 'n5', position: 'inside' }); // into a component
        send({ ...ok, id: { toString: () => 'n2' } });
      });
      await page.waitForTimeout(800);
      expect('forged moves change nothing', JSON.stringify(await draft()) === stored);

      // (9) Undo and redo over every step, comparing the page with what it was after each
      const mismatches = [];
      const firstDifference = (a, b) => {
        let i = 0;
        while (i < a.length && a[i] === b[i]) i++;
        return `at ${i}: ...${a.slice(Math.max(0, i - 40), i + 80)} | ...${b.slice(Math.max(0, i - 40), i + 80)}`;
      };
      out.diffs = [];
      const undoButton = panel.getByRole('button', { name: 'Undo', exact: true });
      const redoButton = panel.getByRole('button', { name: 'Redo', exact: true });
      for (let i = snapshots.length - 1; i >= 1; i--) {
        if (await undoButton.isDisabled()) {
          mismatches.push(`undo ran out at ${i}`);
          break;
        }
        await undoButton.click();
        await page.waitForTimeout(700);
        const now = await root();
        if (now !== snapshots[i - 1]) {
          mismatches.push(`undo to ${i - 1}`);
          if (out.diffs.length < 3) out.diffs.push(firstDifference(now, snapshots[i - 1]));
        }
      }
      expect('undo walks back over every step', mismatches.length === 0, mismatches);
      expect('nothing is left to undo', await undoButton.isDisabled());
      for (let i = 1; i < snapshots.length; i++) {
        if (await redoButton.isDisabled()) {
          mismatches.push(`redo ran out at ${i}`);
          break;
        }
        await redoButton.click();
        await page.waitForTimeout(700);
        if ((await root()) !== snapshots[i]) mismatches.push(`redo to ${i}`);
      }
      expect('redo walks forward over every step', mismatches.length === 0, mismatches);
      out.history = { steps: snapshots.length - 1 };

      // (10) A selection that an undo takes away is cleared
      await layerButtons(/^Button/)
        .nth(0)
        .click();
      await page.waitForTimeout(400);
      await press('Duplicate Button');
      expect('the copy is selected', (await selectedRows()).length === 1, await selectedRows());
      await undoButton.click();
      await page.waitForTimeout(800);
      expect(
        'undoing the duplicate leaves no selection on the copy',
        (await selectedRows()).length === 0,
        await selectedRows(),
      );

      expect('no console errors', errors.length === 0, errors);
      out.consoleErrors = errors;
      await page.evaluate(() => sessionStorage.clear());
    })();
  } catch (error) {
    out.crash = String(error).slice(0, 600);
  }
  return out;
}
