// tokensJson (M8), part 1: a real design system (Radix Themes, port 6007) with the example's
// `design/radix.tokens.json` (named by the addon option `tokensFile`, which is not the default). The token picker lists the tokens the file describes
// first, in the file's order and under the file's groups, with their descriptions, and says how many
// of the file's tokens the stylesheets declare. Choosing a token still writes `var(--name)`. The file
// is asked for when the pickers are drawn and when one opens, not on every render. Writes no file.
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
      // What the manager sends to the dev server, counted from the frames of the socket itself
      let asked = 0;
      page.on('websocket', (ws) =>
        ws.on('framesent', (frame) => {
          if (String(frame.payload).includes('story-editor/tokens-json-request')) asked++;
        }),
      );
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const popover = page.getByRole('listbox', { name: 'Design tokens' });
      const picker = (property) =>
        panel.getByRole('button', { name: `${property}: choose a token`, exact: true });
      const field = (name) => panel.getByRole('textbox', { name, exact: true });
      // The rows of the open list, as they are drawn: a group label, or a token with what it shows
      const listing = () =>
        popover.evaluate((pop) => {
          const list = pop.querySelector('input').nextElementSibling;
          return [...list.children].map((el) =>
            el.getAttribute('role') === 'presentation'
              ? { group: el.textContent, title: el.title }
              : {
                  name: el.querySelector('.name')?.textContent,
                  value: el.querySelector('.value')?.textContent,
                  note: el.querySelector('.note')?.textContent ?? null,
                  swatch: Boolean(el.querySelector('.name')?.previousElementSibling),
                  title: el.title,
                },
          );
        });
      const names = async () => (await listing()).filter((r) => r.name).map((r) => r.name);
      const status = () => popover.getByText(/tokens are declared in the stylesheets/).allTextContents();

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6007/?path=/story/radix-button--solid', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(500);
      await frame.locator('#storybook-root button').click({ position: { x: 4, y: 4 } });
      await picker('marginTop').waitFor({ timeout: 15000 });
      await page.waitForTimeout(1000);
      out.data.askedBeforeOpening = asked;
      // Dozens of pickers are drawn at once and share one request
      expect('the file is asked for once the pickers are drawn', asked === 1, asked);

      // (1) A length field: the file's groups come first, in its order, then the page's other tokens
      await picker('marginTop').click();
      await popover.waitFor();
      await page.waitForTimeout(600);
      const rows = await listing();
      const described = rows.filter((r) => r.name || r.group).slice(0, 27);
      out.data.firstRows = described.map((r) => (r.group ? `[${r.group}]` : r.name));
      expect(
        'the groups of the file come first, in the order of the file, with their names, and then the others under a label of their own',
        JSON.stringify(rows.filter((r) => r.group).map((r) => r.group)) === JSON.stringify(['space', 'radius', 'font-size', 'Other tokens']),
        rows.filter((r) => r.group).map((r) => r.group),
      );
      expect(
        'the first group is the spacing scale, 1 to 9, in order',
        JSON.stringify(described.slice(0, 10).map((r) => r.group ?? r.name)) ===
          JSON.stringify(['space', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `--space-${i}`)]),
        described.slice(0, 10).map((r) => r.group ?? r.name),
      );
      expect('the label of a group carries the description of the group', rows[0]?.title === 'Spacing scale: margins, padding and gaps', rows[0]);
      const other = rows.findIndex((r) => r.group === 'Other tokens');
      const afterGroups = rows.slice(other + 1);
      expect(
        'the label of the others comes right after the nine of the last group, and what follows is the page\'s own, with no description',
        other === rows.findIndex((r) => r.group === 'font-size') + 10 && afterGroups.length > 20 && afterGroups.every((r) => !r.group && r.note === null),
        [other, afterGroups.slice(0, 3)],
      );
      const space1 = rows.find((r) => r.name === '--space-1');
      const space2 = rows.find((r) => r.name === '--space-2');
      expect('a token with a description shows it under its name, and in its tooltip', space1?.note === 'Smallest step of the scale' && space1.title.startsWith('Smallest step of the scale\n'), space1);
      expect('a token without one shows no line, and the value is still the page\'s', space2?.note === null && /^calc\(8px/.test(space2.value) && !/Smallest/.test(space2.title), space2);
      expect('the tooltip still lists where the token is declared', /\.radix-themes \{ --space-1: calc\(4px/.test(space1?.title ?? ''), space1?.title);
      expect('the status line says how many tokens of the file the stylesheets declare', JSON.stringify(await status()) === JSON.stringify(['design/radix.tokens.json: 40 of 40 tokens are declared in the stylesheets.']), await status());

      // (2) The search reads the description and the group too
      const search = page.getByRole('textbox', { name: 'Search tokens' });
      await search.fill('smallest step');
      await page.waitForTimeout(300);
      out.data.byDescription = await names();
      expect('a word of a description finds the token', JSON.stringify(out.data.byDescription) === JSON.stringify(['--space-1']), out.data.byDescription);
      await search.fill('radius');
      await page.waitForTimeout(300);
      const byGroup = await names();
      out.data.byGroupFirst = byGroup.slice(0, 7);
      expect(
        'a word that is in the names of many tokens finds the ones the file describes first, in its order',
        JSON.stringify(byGroup.slice(0, 6)) === JSON.stringify([1, 2, 3, 4, 5, 6].map((i) => `--radius-${i}`)),
        byGroup.slice(0, 7),
      );
      await search.fill('');

      // (3) Choosing a token does what it did: the field holds var(--name) and the page follows
      await page.getByRole('option', { name: /--space-3/ }).first().click();
      await page.waitForTimeout(600);
      out.data.margin = {
        field: await field('margin-top').inputValue(),
        computed: await frame.locator('#storybook-root button').evaluate((e) => getComputedStyle(e).marginTop),
      };
      expect('the field holds var(--space-3)', out.data.margin.field === 'var(--space-3)', out.data.margin);
      expect('and the page follows (12px at the default scaling)', out.data.margin.computed === '12px', out.data.margin);

      // (4) A color field: the gray scale, with a swatch, and the step says what it is for
      await picker('backgroundColor').click();
      await popover.waitFor();
      await page.waitForTimeout(400);
      const colors = await listing();
      out.data.colorFirst = colors.slice(0, 14).map((r) => (r.group ? `[${r.group}]` : `${r.name} ${r.note ?? ''}`));
      expect('the first group of a color field is gray, with its description', colors[0]?.group === 'gray' && /^The neutral scale/.test(colors[0].title), colors[0]);
      expect(
        'its twelve steps follow in order, each with a swatch and a description',
        JSON.stringify(colors.slice(1, 13).map((r) => r.name)) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => `--gray-${i}`)) &&
          colors.slice(1, 13).every((r) => r.swatch && r.note),
        colors.slice(1, 13),
      );
      expect('a step says what it is for', colors[12]?.note === 'High-contrast text', colors[12]);
      expect('the page\'s other colors follow, under a label of their own', colors[13]?.group === 'Other tokens' && colors[14]?.note === null, colors.slice(13, 15));
      expect('a length token is not offered for a color', !(await names()).includes('--space-1'));
      await popover.getByRole('textbox', { name: 'Search tokens' }).fill('high-contrast');
      await page.waitForTimeout(300);
      out.data.byStepWord = await names();
      // The page has tokens of its own that match the word by name, and they follow the described one
      expect('a word of a description finds the step, and the described token is the first', out.data.byStepWord[0] === '--gray-12' && out.data.byStepWord.every((n) => n === '--gray-12' || !/^--gray-/.test(n)), out.data.byStepWord);
      await page.keyboard.press('Escape');

      // (5) A number field: the weights are a group of their own, and their type is the file's $type
      await picker('fontWeight').click();
      await popover.waitFor();
      await page.waitForTimeout(400);
      const weights = await listing();
      out.data.weights = weights.slice(0, 7).map((r) => (r.group ? `[${r.group}]` : `${r.name} = ${r.value}`));
      expect(
        'the weights come as a group, in the order of the file',
        weights[0]?.group === 'font-weight' &&
          JSON.stringify(weights.slice(1, 5).map((r) => r.name)) === JSON.stringify(['--font-weight-light', '--font-weight-regular', '--font-weight-medium', '--font-weight-bold']) &&
          weights[2].note === 'The regular weight',
        weights.slice(0, 6),
      );
      await page.keyboard.press('Escape');

      // (6) The file is not asked for on every render, nor on every open: opening and closing the
      // same list at once asks at most once, and one that opens after the answer has gone stale asks again
      await page.waitForTimeout(2300);
      const before = asked;
      for (let i = 0; i < 4; i++) {
        await picker('marginTop').click();
        await popover.waitFor();
        await page.keyboard.press('Escape');
      }
      out.data.askedByFourOpens = asked - before;
      expect('four opens in a row ask once', asked - before === 1, asked - before);
      const mid = asked;
      await page.waitForTimeout(2300);
      await picker('marginTop').click();
      await popover.waitFor();
      await page.waitForTimeout(500);
      expect('an open after the answer is two seconds old asks again', asked - mid === 1, asked - mid);
      await page.keyboard.press('Escape');

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
