// Export (M6a), part 1: copy a design page as a component and as HTML, with edits on it. Returns the
// code, the notes and what the page looks like, for part 2 (`17-export-compare.js`) to compare with
// what the code renders. Writes no story file. The caller (a person or an agent) puts `code` in
// `examples/react-vite/src/screens/ExportTemp.tsx` and the story that renders it in
// `examples/react-vite/src/screens/ExportTemp.stories.tsx` (see part 2), checks that it compiles
// (`npm run typecheck`), and removes both files afterwards.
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
      const STORY = 'screens-welcome--default';
      const url = `http://127.0.0.1:6006/?path=/story/${STORY}`;
      const draft = () =>
        page.evaluate(
          (id) => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null')?.[id] ?? null,
          STORY,
        );
      const open = async () => {
        await page.goto(url, { timeout: 60000 });
        await frame.locator('#storybook-root h2').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(url, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await open();
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(500);

      // Edits: a row (its layout is an edit of its own element), and edits on a component, which
      // cannot become props
      await panel.getByRole('button', { name: '+ Row' }).click();
      await page.waitForTimeout(800);
      await page.evaluate((id) => {
        const drafts = JSON.parse(sessionStorage.getItem('story-editor:drafts'));
        drafts[id].overrides.push(
          {
            selector: '[data-se-node="n4"]',
            tag: 'article',
            label: 'ProfileCard',
            style: { opacity: '0.9' },
          },
          {
            selector: '[data-se-node="n4"] > header:nth-of-type(1)',
            tag: 'header',
            label: 'header',
            hidden: true,
          },
        );
        sessionStorage.setItem('story-editor:drafts', JSON.stringify(drafts));
      }, STORY);
      await open();
      const row = (await draft()).design.nodes.at(-1);
      expect('the page has a row', row?.name === 'Row', row);

      await panel.getByRole('button', { name: 'Copy as component' }).click();
      await panel.getByLabel('Exported text').waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
      out.code = await panel.getByLabel('Exported text').inputValue();
      out.notes = await panel
        .getByRole('list', { name: 'Not exported' })
        .getByRole('listitem')
        .allInnerTexts();
      out.rowId = row.id;
      expect(
        'the imports are written relative to the story file of the page',
        out.code.startsWith(
          'import { ProfileCard } from "../components/ProfileCard";\nimport { Button } from "../components/Button";\n\n',
        ),
        out.code.slice(0, 200),
      );
      expect('the code is the Welcome function', /export function Welcome\(\) \{/.test(out.code));
      expect('the row’s layout is in it', /style=\{\{ display: "flex"/.test(out.code), out.code);
      expect(
        'no edit of the component, no data-se mark, no override selector',
        !/data-se|opacity|nth-of-type/.test(out.code),
        out.code,
      );
      expect(
        'what is not in the code is named',
        out.notes.length === 2 && out.notes.every((note) => /not in the code/.test(note)),
        out.notes,
      );
      expect(
        'the status says it was copied or why not',
        (await panel.getByText(/^Copied the component$|Select the text below/).count()) === 1,
      );

      // The HTML: the same as the page's own markup, without the editor's marks
      await panel.getByRole('button', { name: 'Copy as HTML' }).click();
      await page.waitForTimeout(1500);
      out.html = await panel.getByLabel('Exported text').inputValue();
      const own = await frame
        .locator('#storybook-root')
        .evaluate((e) => e.innerHTML.replace(/ data-se-[a-z-]+(="[^"]*")?/g, ''));
      expect('the HTML is the page’s markup without the editor’s marks', out.html === own, [
        out.html.slice(0, 200),
        own.slice(0, 200),
      ]);
      expect('and has none of them', !/data-se/.test(out.html));
      expect(
        'and no notes',
        (await panel.getByRole('list', { name: 'Not exported' }).count()) === 0,
      );

      // What the page looks like, for part 2
      out.look = await frame.locator('#storybook-root').evaluate((root, rowId) => {
        const rowElement = root.querySelector(`[data-se-node="${rowId}"]`);
        const rowStyle = rowElement ? getComputedStyle(rowElement) : undefined;
        const card = root.querySelector('[data-se-node="n4"]');
        return {
          row: rowStyle && {
            display: rowStyle.display,
            direction: rowStyle.flexDirection,
            gap: rowStyle.rowGap,
          },
          // Not in the code: the card keeps its own look when exported
          cardOpacity: card && getComputedStyle(card).opacity,
        };
      }, row.id);
      expect('the row is a flex container', out.look.row?.display === 'flex', out.look);

      // A component that is not in the index is drawn as a placeholder (with its story id), and that
      // is not the page: the HTML is refused, and the code says the component is not exported
      await page.evaluate((id) => {
        const drafts = JSON.parse(sessionStorage.getItem('story-editor:drafts'));
        drafts[id].design.nodes[0].children.push({
          id: 'n99',
          kind: 'component',
          story: 'example-nothing--here',
          name: 'Ghost',
        });
        sessionStorage.setItem('story-editor:drafts', JSON.stringify(drafts));
      }, STORY);
      await open();
      await frame.locator('[data-se-placeholder]').first().waitFor({ timeout: 15000 });
      await panel.getByRole('button', { name: 'Copy as HTML' }).click();
      await page
        .getByText(/has not loaded or has failed/)
        .waitFor({ timeout: 15000 })
        .catch(() => {});
      out.placeholderHtml = {
        refused: await panel.getByText(/has not loaded or has failed/).count(),
        text: await panel.getByLabel('Exported text').count(),
      };
      expect(
        'the HTML of a page with a placeholder is refused and nothing is shown',
        out.placeholderHtml.refused === 1 && out.placeholderHtml.text === 0,
        out.placeholderHtml,
      );
      await panel.getByRole('button', { name: 'Copy as component' }).click();
      await panel.getByLabel('Exported text').waitFor({ timeout: 15000 });
      out.ghost = await panel
        .getByRole('list', { name: 'Not exported' })
        .getByRole('listitem')
        .allInnerTexts();
      expect(
        'the component that is not in the index is a note, and a comment in the code',
        out.ghost.some((note) => /^Ghost: not exported/.test(note)) &&
          /\{\/\* Ghost: not exported/.test(await panel.getByLabel('Exported text').inputValue()),
        out.ghost,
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
