// shadcn/ui example (the third example), part 2: the static build, as GitHub Pages serves it, under
// a sub-path. Writes no file. Before running (the build goes outside the repository; a folder with
// a different name than `story-editical-ui` would test a different path):
//   (cd examples/shadcn-ui && npx storybook build -o /tmp/pages-check/story-editical-ui)
//   (cd /tmp/pages-check && python3 -m http.server 6031 --bind 127.0.0.1)
// Checked, in the browser: the site opens on its landing story from a bare URL; every request goes
// to the site's own origin and none fails; the sidebar is in the order `main.ts` asks for; edit
// mode, a text edit, a class and a token work with no server; what needs the dev server is not
// there (no optional feature, no styled HTML or PNG copy) and the panel says so; the theme toolbar
// switches the dark class; a design page of saved edits renders its layout. No console error.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const origin = 'http://127.0.0.1:6031';
      const base = `${origin}/story-editical-ui/`;
      const errors = [];
      const requests = [];
      const failed = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      page.on('response', (r) => {
        requests.push(r.url());
        if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
      });
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      await page.setViewportSize({ width: 1600, height: 1100 });

      // (1) A bare URL opens the landing story
      await page.goto(base, { timeout: 60000 });
      await frame.locator('#storybook-root h1').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(1500);
      out.data.landing = {
        url: page.url(),
        heading: await frame.locator('#storybook-root h1').allTextContents(),
      };
      expect('the site opens on the introduction', page.url() === `${base}?path=/story/introduction--welcome`, page.url());
      expect('and shows its heading', out.data.landing.heading[0] === 'Story Editor on shadcn/ui', out.data.landing.heading);
      const tree = (await page.locator('#storybook-explorer-tree').innerText()).split('\n');
      out.data.tree = tree;
      const at = (name) => tree.indexOf(name);
      expect('the sidebar has the introduction first, then the screens, then the components', at('Introduction') < at('Screens') && at('Screens') < at('shadcn'), tree);
      // The three screens are there under their titles
      expect('the screens are listed', ['Pricing', 'Settings', 'Sign in'].every((n) => tree.includes(n)), tree);

      // (2) Edit mode with no server
      await page.goto(`${base}?path=/story/screens-pricing--default`, { timeout: 60000 });
      await frame.locator('#storybook-root [data-slot="card"]').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(800);
      // The panel asks the dev server who it is and gives up after 5 s, which is when it says so
      const note = panel.getByText('Saving to files and the AI agent are available only with storybook dev');
      await note.waitFor({ timeout: 15000 });
      expect('the panel says what needs the dev server', (await note.count()) === 1);
      const grid = await frame.locator('.md\\:grid-cols-3').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
      expect('the saved edits are applied: three columns', grid === 3, grid);
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(500);
      await frame.locator('#storybook-root h1').click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(900);
      const text = panel.getByRole('textbox', { name: 'Text content' });
      expect('the heading is selected, with its text', (await text.inputValue()) === 'Pricing');
      await text.fill('Plans');
      await page.waitForTimeout(700);
      expect('a text edit shows on the canvas', (await frame.locator('#storybook-root h1').allTextContents()).join('|') === 'Plans');
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await page.getByRole('textbox', { name: 'Search classes' }).fill('text-3xl');
      await page.waitForTimeout(400);
      await page.getByRole('option', { name: /^text-3xl\b/ }).first().click();
      await page.waitForTimeout(700);
      const size = await frame.locator('#storybook-root h1').evaluate((e) => getComputedStyle(e).fontSize);
      expect('a class of the stylesheet applies (text-3xl is 30px)', size === '30px', size);
      await panel.getByRole('button', { name: 'color: choose a token', exact: true }).click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('destructive');
      await page.waitForTimeout(300);
      await page.getByRole('option', { name: /--destructive/ }).first().click();
      await page.waitForTimeout(700);
      const color = await frame.locator('#storybook-root h1').evaluate((e) => getComputedStyle(e).color);
      // The color is --destructive. Browsers write the same number differently (WebKit says 27.325001), so
      // the three channels are read and compared to 0.001
      const channels = color.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
      expect(
        'a token applies, in its own oklch',
        channels !== null && [0.577, 0.245, 27.325].every((v, i) => Math.abs(Number(channels[i + 1]) - v) < 0.001),
        color,
      );

      // (3) What is not there
      const buttons = await page.getByRole('button').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
      out.data.copyButtons = buttons.filter((t) => /^Copy/.test(t));
      expect('only the plain copy and the prompt copy are there (no styled HTML, no PNG)', JSON.stringify(out.data.copyButtons) === JSON.stringify(['Copy as HTML', 'Copy prompt']), out.data.copyButtons);
      for (const absent of ['Show the story in every theme', 'Show the story at several widths', 'Check contrast', 'Check tokens', 'Check coverage', 'Check accessibility']) {
        expect(`"${absent}" is not offered`, buttons.every((t) => !t.startsWith(absent)), absent);
      }
      expect('the states group of the pseudoStates feature is not offered', (await panel.getByRole('button', { name: ':hover', exact: true }).count()) === 0);
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(400);

      // (4) The theme toolbar
      const dark = async (on) => {
        await page.evaluate((t) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: t } }), on ? 'dark' : 'light');
        await page.waitForTimeout(1200);
        return frame.locator('html').getAttribute('class');
      };
      expect('the dark theme puts the class on <html>', /\bdark\b/.test((await dark(true)) ?? ''));
      expect('and the light one takes it off', !/\bdark\b/.test((await dark(false)) ?? ''));

      // (4b) A portal in the static build: the dialog (which imports the button through the `@/` alias)
      // is drawn on the body, and a click on it selects it
      await page.goto(`${base}?path=/story/shadcn-dialog--open`, { timeout: 60000 });
      await frame.locator('[data-slot="dialog-title"]').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const dialogWhere = await frame.locator('[data-slot="dialog-title"]').first().evaluate((e) => ({
        inRoot: e.closest('#storybook-root') !== null,
        buttons: document.querySelectorAll('[data-slot="dialog-content"] button').length,
      }));
      expect('the open dialog is on the body, outside the root, with its buttons (the alias resolved)', !dialogWhere.inRoot && dialogWhere.buttons >= 2, dialogWhere);
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(500);
      await frame.locator('[data-slot="dialog-title"]').first().click({ position: { x: 4, y: 4 } });
      await page.waitForTimeout(900);
      const dialogPanel = (await panel.innerText()).replace(/\n+/g, ' | ');
      expect('a click on it selects it', /h2\.font-heading\.leading-none "Edit profile"/.test(dialogPanel), dialogPanel.slice(0, 200));
      await page.getByRole('button', { name: 'Edit mode (toolbar)' }).click();
      await page.waitForTimeout(400);

      // (5) Everything came from the site itself
      const foreign = [...new Set(requests.filter((u) => !u.startsWith(origin)).map((u) => new URL(u).origin))];
      out.data.requests = { count: requests.length, foreign, failed };
      expect('every request goes to the site\'s own origin', foreign.length === 0, foreign);
      expect('and none failed', failed.length === 0, failed);
      expect('every request is under the sub-path', requests.every((u) => u.startsWith(base)), requests.filter((u) => !u.startsWith(base)).slice(0, 5));
      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
