// The props inspector with args switched off (M5b): a prop that follows an arg cannot be edited
// (nothing would set the arg), and "Unlink" in its row is the way out. Before running:
//   cp e2e/fixtures/PropsTemp.stories.tsx examples/react-vite/src/screens/
// and add `features: { args: false }` to the addon options of examples/react-vite/.storybook/main.ts
// (then restart the dev server). Does not write story files. Afterwards:
//   rm examples/react-vite/src/screens/PropsTemp.stories.tsx
//   git checkout -- examples/react-vite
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
      const STORY = 'screens-propstemp--page-bound';
      const props = panel.getByRole('group', { name: 'Props' });
      const field = (name) => props.getByLabel(`Prop ${name}`, { exact: true });
      const draft = () =>
        page.evaluate(
          (story) =>
            JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null')?.[story] ?? null,
          STORY,
        );

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/' + STORY, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      const meter = frame.locator('#storybook-root [role="meter"]');
      await meter.waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      await page.getByRole('tab', { name: 'Story Editor' }).click();
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(500);
      await meter.click({ position: { x: 4, y: 4 } });
      await field('label').waitFor({ timeout: 10000 });

      expect(
        'the page shows the arg’s value',
        (await meter.innerText()).startsWith('Bound:'),
        await meter.innerText(),
      );
      expect(
        'there is no Controls links group with args off',
        (await panel.getByRole('group', { name: 'Controls links' }).count()) === 0,
      );
      expect(
        'the row says the prop follows an arg and that args are off',
        (await props.getByText(/Follows arg/).count()) === 1 &&
          (await props.getByText(/args are turned off/).count()) === 1,
        await props.innerText(),
      );
      expect('it can be unlinked from the row', (await props.getByRole('button', { name: 'Unlink label' }).count()) === 1);
      expect('and has no Reset', (await props.getByRole('button', { name: 'Reset label' }).count()) === 0);

      await field('label').fill('Edited');
      await field('label').press('Enter');
      await page.waitForTimeout(600);
      expect(
        'an edit is refused and says why',
        (await props.getByText(/turned off/).count()) >= 2 && (await draft()) === null,
        [await props.innerText(), await draft()],
      );

      await props.getByRole('button', { name: 'Unlink label' }).click();
      await page.waitForTimeout(900);
      const after = await draft();
      const node = after?.design?.nodes?.[0];
      expect(
        'unlinking drops the link and keeps the value the page showed',
        node && node.bind?.label === undefined && node.props?.label === 'Bound',
        node,
      );
      expect(
        'the page still shows it',
        (await meter.innerText()).startsWith('Bound:'),
        await meter.innerText(),
      );
      expect(
        'the row is a plain prop now',
        (await props.getByText(/Follows arg/).count()) === 0 &&
          (await props.getByRole('button', { name: 'Reset label' }).count()) === 1,
      );
      await field('label').fill('Edited');
      await field('label').press('Enter');
      await page.waitForTimeout(900);
      expect(
        'and can be edited',
        (await meter.innerText()).startsWith('Edited:') &&
          (await draft())?.design?.nodes?.[0]?.props?.label === 'Edited',
        await meter.innerText(),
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
