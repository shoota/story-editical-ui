// tokensJson (M8), part 2: the file itself (Radix Themes example, port 6007). The dev server reads
// it at each request, so a change shows the next time a list opens; a file that is missing, not JSON,
// too large, a link to a file outside the project, a folder, or not tokens at all is said so in the
// list's status line (with fixed words: the text of the file and its path on this machine are not in
// the message) and the list still shows every token of the page. What the file writes in a
// description is shown as text and does not become markup. Run from the repository root: it
// REPLACES `examples/radix-themes/design/radix.tokens.json` for the time it runs and puts the original back at
// the end (check with `git status`), and makes one file in the system's temporary folder.
async (page) => {
  const out = { failed: [], data: {} };
  const fs = process.getBuiltinModule('node:fs');
  const os = process.getBuiltinModule('node:os');
  const path = process.getBuiltinModule('node:path');
  const FILE = path.resolve(process.env.TOKENS_FLOW_FILE ?? 'examples/radix-themes/design/radix.tokens.json');
  const OUTSIDE = path.join(os.tmpdir(), `story-editor-tokens-flow-${process.pid}.json`);
  const original = fs.readFileSync(FILE, 'utf8');
  // A run that was killed leaves its last file behind: this is the example's, or nothing is touched
  try {
    if (JSON.parse(original).space?.['1']?.$description !== 'Smallest step of the scale') throw new Error();
  } catch {
    return { failed: [`${FILE} is not the example's file (a run that was stopped?): git checkout it first`], data: {} };
  }
  const put = (text) => {
    fs.rmSync(FILE, { force: true, recursive: true });
    fs.writeFileSync(FILE, text);
  };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      // What the manager asks of the dev server and what comes back, from the frames of the socket
      // itself: a list that opens asks again (its last answer is stale), and what it shows is the
      // answer once that has come
      let asked = 0;
      let lastId = null;
      let answered = true;
      page.on('websocket', (ws) => {
        ws.on('framesent', (frame) => {
          const text = String(frame.payload);
          if (!text.includes('"story-editor/tokens-json-request"')) return;
          asked++;
          answered = false;
          lastId = /"requestId":"([^"]+)"/.exec(text)?.[1] ?? null;
        });
        ws.on('framereceived', (frame) => {
          const text = String(frame.payload);
          if (lastId && text.includes('"story-editor/response"') && text.includes(`"${lastId}"`)) answered = true;
        });
      });
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      const popover = page.getByRole('listbox', { name: 'Design tokens' });
      const picker = (property) =>
        panel.getByRole('button', { name: `${property}: choose a token`, exact: true });
      const listing = () =>
        popover.evaluate((pop) => {
          const list = pop.querySelector('input').nextElementSibling;
          return [...list.children].map((el) =>
            el.getAttribute('role') === 'presentation'
              ? { group: el.textContent, title: el.title }
              : {
                  name: el.querySelector('.name')?.textContent,
                  note: el.querySelector('.note')?.textContent ?? null,
                  title: el.title,
                },
          );
        });
      // Closes the list, waits until the answer the manager has is older than it keeps it, opens it
      // again, and reads the status line and the rows
      const reopen = async (property = 'marginTop') => {
        if (await popover.count()) await page.keyboard.press('Escape');
        await page.waitForTimeout(2300);
        const before = asked;
        await picker(property).click();
        await popover.waitFor();
        for (let i = 0; i < 100 && (asked === before || !answered); i++) await page.waitForTimeout(100);
        expect('a list that opens asks for the file once, and its answer comes', asked === before + 1 && answered, [asked - before, answered]);
        await page.waitForFunction(
          () => document.querySelector('[role="listbox"] [data-tokens-json]'),
          null,
          { timeout: 10000 },
        );
        await page.waitForTimeout(300);
        const status = await popover.locator('[data-tokens-json]').allTextContents();
        const rows = await listing();
        return { status: status.join(' | '), rows, groups: rows.filter((r) => r.group).map((r) => r.group) };
      };
      const pageText = async () => `${await page.locator('body').innerText()}\n${await frame.locator('body').innerText()}`;
      const pwned = async () => ({
        manager: await page.evaluate(() => window.__pwned ?? null),
        preview: await frame.locator('body').evaluate(() => window.__pwned ?? null),
      });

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

      // (1) The file as it is
      const base = await reopen();
      out.data.base = base.status;
      expect('the file as it is: 40 of 40', base.status === 'design/radix.tokens.json: 40 of 40 tokens are declared in the stylesheets.', base.status);
      expect('the status line is a status, so that a failure to read is announced', (await popover.locator('[role="status"][data-tokens-json]').count()) === 1);
      const everyName = (await listing()).filter((r) => r.name).length;
      expect('the list has the tokens of the page', everyName >= 40, everyName);

      // (2) A change of the file shows at the next open: a group gone, a token added that the
      // stylesheets do not declare, a description changed, a group that extends another
      const edited = JSON.parse(original);
      delete edited.gray;
      edited.space['10'] = { $value: { value: 80, unit: 'px' }, $description: 'Not declared by Radix' };
      edited.space['2'].$description = 'Changed text';
      edited.ext = { $extends: '{space}', a: { $value: 1 } };
      put(JSON.stringify(edited));
      const changed = await reopen();
      out.data.changed = changed.status;
      expect('a change of the file shows at the next open', changed.status === 'design/radix.tokens.json: 28 of 30 tokens are declared in the stylesheets; 1 group(s) use $extends or $ref, which is not read.', changed.status);
      expect('the changed description is the one shown', changed.rows.find((r) => r.name === '--space-2')?.note === 'Changed text', changed.rows.find((r) => r.name === '--space-2'));
      const colors = await (async () => {
        await page.keyboard.press('Escape');
        return reopen('backgroundColor');
      })();
      expect('a group that is gone from the file is gone from the list', !colors.groups.includes('gray') && !colors.rows.some((r) => r.note === 'High-contrast text'), colors.groups);
      await page.keyboard.press('Escape');

      // (2b) A token at the top of the file is under "Ungrouped", written with `$ref` in place of
      // `$value` as the format allows; the token of a group (`$root`) is counted; the others of the
      // page are under "Other tokens"
      const top = JSON.parse(original);
      delete top.space['1'];
      top['space-1'] = { $ref: '#/space/2', $description: 'At the top of the file' };
      top.radius.$root = { $value: { value: 3, unit: 'px' } };
      // A type of the file that disagrees with the value the stylesheet gives the token
      top.space['3'].$type = 'color';
      put(JSON.stringify(top));
      const ungrouped = await reopen();
      out.data.ungrouped = { status: ungrouped.status, groups: ungrouped.groups };
      expect('the status counts the token written with $ref and the one of the group', ungrouped.status === 'design/radix.tokens.json: 40 of 41 tokens are declared in the stylesheets.', ungrouped.status);
      expect('the labels are the groups of the file in its order, "Ungrouped", and "Other tokens"', JSON.stringify(ungrouped.groups) === JSON.stringify(['space', 'radius', 'font-size', 'Ungrouped', 'Other tokens']), ungrouped.groups);
      const at = ungrouped.rows.findIndex((r) => r.group === 'Ungrouped');
      expect('the token at the top is the one under "Ungrouped", with its description', ungrouped.rows[at + 1]?.name === '--space-1' && ungrouped.rows[at + 1].note === 'At the top of the file' && ungrouped.rows[at + 2]?.group === 'Other tokens', ungrouped.rows.slice(at, at + 3));
      const clash = ungrouped.rows.find((r) => r.name === '--space-3');
      expect(
        'a type of the file that disagrees with the page is said in the tooltip, and the kind of value stays the stylesheet\'s',
        clash?.title.includes("The file says color, the stylesheet's value is a length") === true,
        clash,
      );
      await page.keyboard.press('Escape');

      // (3) What a description holds is text: markup is shown as it was written, a control or a
      // direction character is not kept, a long one is cut, a type that is not a name is not kept
      const hostile = JSON.parse(original);
      hostile.space['1'].$description = `<img src=x onerror="window.__pwned='description'">\u202e hidden\n${'x'.repeat(400)}`;
      hostile.space.$description = '<b onmouseover="window.__pwned=\'group\'">bold</b> group';
      hostile.space['2'].$type = 'color; background: red';
      hostile.space['3'].$description = 7;
      const text = JSON.stringify(hostile).replace('"space":{', '"__proto__":{"$value":1},"space":{');
      put(text);
      const hostileAnswer = await reopen();
      const first = hostileAnswer.rows.find((r) => r.name === '--space-1');
      out.data.hostile = { status: hostileAnswer.status, noteLength: first?.note?.length, noteHead: first?.note?.slice(0, 40), group: hostileAnswer.rows[0] };
      expect('a description with markup is shown as text', first?.note?.startsWith('<img src=x onerror=') && (await popover.locator('img, b').count()) === 0, out.data.hostile);
      expect('it is one line, without the direction character, and cut', first?.note?.length === 300 && first.note.endsWith('\u2026') && !/[\u202e\n]/.test(first.note), first?.note?.length);
      expect('the tooltip has no control or direction character either', !/[\u202e\u0000-\u0009\u000b-\u001f]/.test(first?.title ?? ''), first?.title);
      expect('a group description is text too', hostileAnswer.rows[0]?.title === '<b onmouseover="window.__pwned=\'group\'">bold</b> group', hostileAnswer.rows[0]);
      expect('a description that is not a string is not kept', hostileAnswer.rows.find((r) => r.name === '--space-3')?.note === null);
      expect('a key named __proto__ is a name like any other and the file still reads', /^design\/radix\.tokens\.json: 40 of 41 tokens/.test(hostileAnswer.status), hostileAnswer.status);
      const bad = await pwned();
      expect('nothing ran', bad.manager === null && bad.preview === null, bad);
      await page.keyboard.press('Escape');

      // (4) Not JSON: said so, the text of the file is not in the message, the list is still there
      put('{"a": hunter2-secret nope');
      const notJson = await reopen();
      out.data.notJson = notJson.status;
      expect('a file that is not JSON is said so', notJson.status === 'design/radix.tokens.json is not valid JSON', notJson.status);
      expect('its text is nowhere on the page', !(await pageText()).includes('hunter2-secret'));
      const plain = notJson.rows.filter((r) => r.name);
      // (the list shows 60 at most, as it always did)
      expect('the list still has the tokens of the page, under no group', plain.length === 60 && notJson.groups.length === 0 && plain.every((r) => r.note === null), [plain.length, notJson.groups]);
      expect('the path on this machine is not in the message', !notJson.status.includes(path.dirname(FILE)));
      await page.keyboard.press('Escape');

      // (5) Missing, a folder, too large, a link out of the project, JSON that is not tokens
      fs.rmSync(FILE, { force: true, recursive: true });
      const missing = await reopen();
      out.data.missing = missing.status;
      expect('a file that is not there is said so', missing.status === 'design/radix.tokens.json was not found', missing.status);
      await page.keyboard.press('Escape');

      fs.mkdirSync(FILE);
      const folder = await reopen();
      out.data.folder = folder.status;
      expect('a folder is not a file', folder.status === 'design/radix.tokens.json is not a file', folder.status);
      await page.keyboard.press('Escape');

      put(`{"a":{"$value":1}}${' '.repeat(2_100_000)}`);
      const large = await reopen();
      out.data.large = large.status;
      expect('a file over 2 MB is refused, not cut', large.status === 'design/radix.tokens.json is too large (max 2 MB)', large.status);
      await page.keyboard.press('Escape');

      fs.writeFileSync(OUTSIDE, JSON.stringify({ space: { 1: { $value: 1, $description: 'OUTSIDE-SECRET' } } }));
      fs.rmSync(FILE, { force: true, recursive: true });
      fs.symlinkSync(OUTSIDE, FILE);
      const link = await reopen();
      out.data.link = link.status;
      expect('a link to a file outside the project is not followed', link.status === 'design/radix.tokens.json is outside the project', link.status);
      expect('what is in that file is nowhere on the page', !(await pageText()).includes('OUTSIDE-SECRET'));
      await page.keyboard.press('Escape');

      put(JSON.stringify({ name: 'x', version: '1.0.0', scripts: { build: 'vite build' }, dependencies: { react: '1' } }));
      const notTokens = await reopen();
      out.data.notTokens = notTokens.status;
      expect('JSON that is not tokens has none', notTokens.status === 'design/radix.tokens.json: 0 of 0 tokens are declared in the stylesheets.', notTokens.status);
      await page.keyboard.press('Escape');

      // (6) More tokens than are read: the first 6,000, and it says so
      const many = {};
      for (let i = 0; i < 7000; i++) many[`t${i}`] = { $value: i };
      put(JSON.stringify(many));
      const cut = await reopen();
      out.data.cut = cut.status;
      expect('a file with 7,000 tokens is read up to 6,000 and says so', cut.status === 'design/radix.tokens.json: 0 of 6000 tokens are declared in the stylesheets; only part of the file was read.', cut.status);
      await page.keyboard.press('Escape');

      // (7) Back to the file as it was
      put(original);
      const back = await reopen();
      out.data.back = back.status;
      expect('the original file reads again', back.status === 'design/radix.tokens.json: 40 of 40 tokens are declared in the stylesheets.' && back.groups.slice(0, 3).join() === 'space,radius,font-size', [back.status, back.groups]);

      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  } finally {
    fs.rmSync(FILE, { force: true, recursive: true });
    fs.writeFileSync(FILE, original);
    fs.rmSync(OUTSIDE, { force: true });
  }
  return out;
}
