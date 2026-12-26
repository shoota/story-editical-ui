// Radix Themes example (M7), part 3: a design page exported as a component renders what the page
// renders, on a design system that comes as a package. Writes no story file. Run it twice.
//
// First run: builds the page (a prop of a component, and a token and a class on the page's own
// element; also a token and a class on two components, which the export names and does not carry),
// exports it and returns `code`. Put the code in
//   examples/radix-themes/src/screens/ExportTemp.tsx          the `code`, as it is
//   examples/radix-themes/src/screens/ExportTemp.stories.tsx  title 'Temp/ExportTemp', story Default
//                                                             with `render: () => <Welcome />`
// and check that `npm run typecheck` passes with them. Second run (the files are there): builds the
// same page again (without the edits the export does not carry), and checks that the file holds the
// code of the panel and that the story that renders it has the markup of the page. Remove both
// files afterwards.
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
      const origin = 'http://127.0.0.1:6007';
      const STORY = 'screens-welcome--default';
      const EXPORTED = 'temp-exporttemp--default';
      const open = async (id, ready) => {
        await page.goto(`${origin}/?path=/story/${id}`, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
      };
      // The markup of the canvas as a page shows it: no marks of the editor, no `style` attributes
      // (the page puts an edit in a stylesheet rule, the exported code in `style`), and the classes
      // of an element sorted (a component puts the class it is given where it likes)
      const markup = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const copy = root.cloneNode(true);
          for (const element of copy.querySelectorAll('*')) {
            element.removeAttribute('style');
            for (const name of element.getAttributeNames()) {
              if (name.startsWith('data-se-')) element.removeAttribute(name);
            }
            if (element.hasAttribute('class')) {
              element.setAttribute('class', element.getAttribute('class').split(/\s+/).sort().join(' '));
            }
          }
          return copy.innerHTML;
        });
      const look = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const at = (selector, ...props) => {
            const style = getComputedStyle(root.querySelector(selector));
            return Object.fromEntries(props.map((p) => [p, style[p]]));
          };
          return {
            page: at('.radix-themes > div', 'paddingTop', 'textAlign'),
            badge: at('.rt-Badge', 'height', 'backgroundColor'),
            button: at('.rt-Button', 'height', 'fontSize'),
            callout: at('.rt-CalloutRoot', 'backgroundColor'),
          };
        });
      const select = async (selector) => {
        await frame.locator(selector).first().click({ position: { x: 3, y: 3 } });
        await page.waitForTimeout(900);
      };

      await page.setViewportSize({ width: 1440, height: 1000 });
      const present = (await page.request.get(`${origin}/src/screens/ExportTemp.tsx`)).ok();
      out.mode = present ? 'compare' : 'export';
      await page.goto(`${origin}/?path=/story/${STORY}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await open(STORY, '#storybook-root button');
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(500);

      const token = async (property, name) => {
        await panel.getByRole('button', { name: `${property}: choose a token`, exact: true }).click();
        await page.getByRole('textbox', { name: 'Search tokens' }).fill(name);
        await page.getByRole('option', { name: new RegExp(name) }).click();
        await page.waitForTimeout(600);
      };
      const addClass = async (name) => {
        await panel.getByRole('button', { name: 'Add a class' }).click();
        await page.getByRole('textbox', { name: 'Search classes' }).fill(name);
        await page.getByRole('option', { name: new RegExp(`^${name}\\b`) }).first().click();
        await page.waitForTimeout(700);
      };

      // The edits that are carried: a select prop of the badge, and a token and a class on the
      // page's own element (a `div`, so the export gives it `style` and `className`)
      await select('#storybook-root span[data-se-node="n9"]');
      await panel.getByRole('group', { name: 'Props' }).getByLabel('Prop color', { exact: true }).selectOption('amber');
      await page.waitForTimeout(500);
      await panel
        .getByRole('tree', { name: 'Page layers' })
        .getByRole('treeitem')
        .filter({ hasText: 'Page' })
        .getByRole('button')
        .first()
        .click();
      await page.waitForTimeout(700);
      await token('paddingTop', '--space-4');
      await addClass('rt-r-ta-center');
      // The edits of the element a component renders: named in the notes, not in the code
      if (!present) {
        await select('#storybook-root span[data-se-node="n9"]');
        await token('marginLeft', '--space-3');
        await select('#storybook-root button[data-se-node="n7"]');
        await addClass('xs:rt-r-size-3');
      }
      await tool.click();
      await page.waitForTimeout(500);

      const pageMarkup = await markup();
      const pageLook = await look();
      expect('the edits are on the page', pageLook.page.paddingTop === '16px' && pageLook.page.textAlign === 'center' && (present || pageLook.button.height === '40px'), pageLook);

      await panel.getByRole('button', { name: 'Copy as component' }).click();
      await panel.getByLabel('Exported text').waitFor({ timeout: 15000 });
      const code = await panel.getByLabel('Exported text').inputValue();
      const notes = await panel.getByRole('list', { name: 'Not exported' }).getByRole('listitem').allInnerTexts().catch(() => []);
      out.imports = code.split('\n').filter((line) => /^import /.test(line));
      expect('the four components come from the package, in one import', out.imports.length === 1 && /^import \{ [A-Za-z, ]*Callout[A-Za-z, ]* \} from "@radix-ui\/themes";$/.test(out.imports[0]), out.imports);
      expect('parts of a component are members of its name', /<Callout\.Root\b/.test(code) && /<Callout\.Text\b/.test(code), code.slice(0, 600));
      expect('the prop is in the code', /<Badge color="amber"/.test(code), code);
      expect('the token and the class of the page element are in the code', /<div className="rt-r-ta-center" style=\{\{ paddingTop: "var\(--space-4\)" \}\}>/.test(code), code.slice(0, 700));
      if (!present) {
        expect('the edits of the elements the components render are not in the code', !/marginLeft|xs:rt-r-size-3/.test(code), code);
        expect('and are named in the notes', notes.some((n) => /^Badge: edits to the element it renders/.test(n)) && notes.some((n) => /^Button: edits to the element it renders/.test(n)), notes);
      }

      if (!present) {
        out.code = code;
        out.notes = notes;
        out.markupLength = pageMarkup.length;
      } else {
        // The code in the file is the code of the panel (Vite serves a file's text with `?raw`)
        const file = await page.request.get(`${origin}/src/screens/ExportTemp.tsx?raw`);
        const fileText = await file.text().then((text) => {
          const match = /^export default (".*");?\s*$/m.exec(text);
          return match ? JSON.parse(match[1]) : undefined;
        });
        expect('the file holds the exported code', fileText === code, { file: fileText?.slice(0, 120), code: code.slice(0, 120) });
        await page.evaluate(() => sessionStorage.clear());
        await open(EXPORTED, '#storybook-root button');
        const exportedMarkup = await markup();
        const exportedLook = await look();
        expect('the exported component has the markup of the page', exportedMarkup === pageMarkup, [exportedMarkup.slice(0, 400), pageMarkup.slice(0, 400)]);
        expect('and looks the same', JSON.stringify(exportedLook) === JSON.stringify(pageLook), [exportedLook, pageLook]);
        out.look = exportedLook;
      }
      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
