// tokensJson (M8), part 4: the feature is off (the first example, port 6006, does not turn it on).
// The token picker is what it was: no group, no description, no status line, and the manager never
// asks for the tokens file. A forged request to the dev server is refused and the answer has nothing
// of the file, even when there is one. Run from the repository root: it makes
// `examples/react-vite/tokens.json` (a file with a description that must not be seen) and removes it
// at the end. Writes no story file.
async (page) => {
  const out = { failed: [], data: {} };
  const fs = process.getBuiltinModule('node:fs');
  const path = process.getBuiltinModule('node:path');
  const FILE = path.resolve(process.env.TOKENS_OFF_FILE ?? 'examples/react-vite/tokens.json');
  if (fs.existsSync(FILE)) return { failed: [`${FILE} exists: not overwritten`], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      let asked = 0;
      page.on('websocket', (ws) =>
        ws.on('framesent', (frame) => {
          if (String(frame.payload).includes('story-editor/tokens-json-request')) asked++;
        }),
      );
      fs.writeFileSync(
        FILE,
        JSON.stringify({ color: { $type: 'color', primary: { $value: '#000', $description: 'LEAK-DESCRIPTION' } } }),
      );
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const popover = page.getByRole('listbox', { name: 'Design tokens' });
      const picker = (property) =>
        panel.getByRole('button', { name: `${property}: choose a token`, exact: true });

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('.card').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
      await page.waitForTimeout(500);
      const box = await frame.locator('.card').boundingBox();
      await page.mouse.click(box.x + 4, box.y + 4);
      await picker('backgroundColor').waitFor({ timeout: 15000 });

      // (1) The pickers, opened one after the other, over more than the time an answer is kept
      const seen = [];
      for (const property of ['backgroundColor', 'paddingLeft', 'boxShadow']) {
        await picker(property).click();
        await popover.waitFor();
        await page.waitForTimeout(2300);
        seen.push(
          await popover.evaluate((pop) => {
            const list = pop.querySelector('input').nextElementSibling;
            return {
              options: list.querySelectorAll('[role="option"]').length,
              groups: list.querySelectorAll('[role="presentation"]').length,
              notes: list.querySelectorAll('.note').length,
              status: pop.querySelectorAll('[data-tokens-json]').length,
              names: [...list.querySelectorAll('.name')].map((e) => e.textContent),
            };
          }),
        );
        await page.keyboard.press('Escape');
      }
      out.data.pickers = seen.map((s) => ({ ...s, names: s.names.slice(0, 3) }));
      expect(
        'the lists are the page\'s tokens, as they were',
        seen[0].names.includes('--color-accent-strong') && seen[1].names.includes('--font-size-md') && JSON.stringify(seen[2].names) === JSON.stringify(['--shadow-1', '--shadow-2']),
        seen.map((s) => s.names.slice(0, 4)),
      );
      expect('no group label, no description, no status line', seen.every((s) => s.groups === 0 && s.notes === 0 && s.status === 0), seen.map((s) => [s.groups, s.notes, s.status]));
      expect('the text of the file is nowhere on the page', !((await page.locator('body').innerText()) + (await frame.locator('body').innerText())).includes('LEAK-DESCRIPTION'));
      const askedByPickers = asked;
      expect('the manager never asked for the file', askedByPickers === 0, askedByPickers);

      // (2) A forged request: the dev server refuses, and its answer has nothing of the file
      out.data.forged = await frame.locator('body').evaluate(async () => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = [];
        channel.on('story-editor/response', (r) => answers.push(r));
        channel.emit('story-editor/tokens-json-request', { requestId: 'forged-1' });
        channel.emit('story-editor/tokens-json-request', { requestId: 'forged-2', file: '../../../etc/hosts', path: '/etc/hosts', tokensFile: 'package.json' });
        await new Promise((r) => setTimeout(r, 2500));
        return answers.filter((a) => String(a.requestId).startsWith('forged-')).map((a) => ({ id: a.requestId, ok: a.ok, error: a.error, keys: Object.keys(a).sort(), text: JSON.stringify(a) }));
      });
      const forged = out.data.forged;
      expect('the socket counter sees a request when there is one (both forged requests were sent)', asked === 2, asked);
      expect('both are answered, and refused', forged.length === 2 && forged.every((a) => a.ok === false && /^Reading a tokens file is turned off \(addon option "features"\)$/.test(a.error ?? '')), forged);
      expect('the answers have no data and nothing of the file', forged.every((a) => !a.keys.includes('data') && !/LEAK|primary|hosts/.test(a.text)), forged);

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  } finally {
    fs.rmSync(FILE, { force: true });
  }
  return out;
}
