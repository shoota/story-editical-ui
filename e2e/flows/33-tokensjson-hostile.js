// tokensJson (M8), part 3: the answer is checked where it is used (Radix Themes example, port
// 6007). Any script in the preview can answer a request of the manager before the dev server does, so
// the manager reads what it gets as data of unknown shape: here the preview answers every request
// for the tokens file with a forged answer (the file's own answer comes later and is ignored). An
// answer that is huge, has entries that are not valid, text with markup and direction characters, or
// counts that are absurd shows as bounded text and nothing in it runs; an answer that is not an
// answer, and an error message that is long or has markup, show as short text; an answer to another
// request is not taken. Writes no file.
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
              : { name: el.querySelector('.name')?.textContent, note: el.querySelector('.note')?.textContent ?? null, title: el.title },
          );
        });
      const reopen = async () => {
        if (await popover.count()) await page.keyboard.press('Escape');
        await page.waitForTimeout(2300);
        const before = asked;
        await picker('marginTop').click();
        await popover.waitFor();
        for (let i = 0; i < 100 && (asked === before || !answered); i++) await page.waitForTimeout(100);
        expect('a list that opens asks for the file once, and its answer comes', asked === before + 1 && answered, [asked - before, answered]);
        await page.waitForFunction(() => document.querySelector('[role="listbox"] [data-tokens-json]'), null, { timeout: 10000 });
        await page.waitForTimeout(300);
        const status = (await popover.locator('[data-tokens-json]').allTextContents()).join(' | ');
        return { status, rows: await listing(), markup: await popover.locator('img, b, i, script, svg, iframe').count() };
      };
      const REAL = 'design/radix.tokens.json: 40 of 40 tokens are declared in the stylesheets.';
      // The preview answers the next request for the file with what `make` returns (a function that
      // runs in the preview); the real answer is the one that says 40 of 40, so an answer with that
      // text means the real one came first, and the same question is asked again (up to four times)
      const forge = async (make, real = false) => {
        await frame.locator('body').evaluate((_, src) => {
          window.__forge = new Function(`return (${src})`)();
        }, make.toString());
        let attempts = 0;
        let seen;
        do {
          attempts++;
          seen = await reopen();
        } while (!real && seen.status === REAL && attempts < 4);
        return { ...seen, attempts };
      };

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
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__asked = [];
        channel.on('story-editor/tokens-json-request', (message) => {
          window.__asked.push(message.requestId);
          const make = window.__forge;
          const answer = make?.(message.requestId);
          if (answer) channel.emit('story-editor/response', { requestId: answer.requestId ?? message.requestId, ...answer.body });
        });
      });
      const pwned = async () => ({
        manager: await page.evaluate(() => window.__pwned ?? null),
        preview: await frame.locator('body').evaluate(() => window.__pwned ?? null),
      });

      // (1) The real file first, as the reference
      const real = await forge(() => null, true);
      expect('with no forged answer the file is read as it is', real.status === REAL, real.status);
      const heard = await frame.locator('body').evaluate(() => window.__asked.length);
      expect('the preview does see the requests (so the forged answers below were possible)', heard >= 1, heard);

      // (2) A huge answer, with entries that are not valid, text with markup, absurd counts
      // Self-contained: the function is sent to the preview as text
      const hugeMake = () => {
        const bad = '<img src=x onerror="window.__pwned=\'entry\'">' + 'x'.repeat(5000) + '\u202e';
        const tokens = [
          { name: '--space-1', group: ['space'], description: bad, dtcgType: 'color; background: red', type: 'color', evil: { deep: true } },
          { name: '--space-2', group: ['space', '<b>'] },
          { name: '--__proto__', group: [] },
          { name: '--a b', group: [] },
          { name: 'constructor', group: [] },
          null,
          5,
          'x',
          { name: '--space-1', group: ['dup'], description: 'second' },
          { name: '--space-3', group: new Array(40).fill('g') },
        ];
        for (let i = 0; tokens.length < 7000; i++) tokens.push({ name: `--t${i}`, group: [] });
        return {
          body: {
            ok: true,
            data: {
              file: `${'F'.repeat(1000)}\u202e`,
              tokens,
              groups: [
                { path: ['space'], description: '<b onmouseover="window.__pwned=\'group\'">bold</b>' },
                ...Array.from({ length: 5000 }, (_, i) => ({ path: [`g${i}`], description: 'd' })),
              ],
              skipped: 1e12,
              extended: -5,
              truncated: 'yes',
            },
          },
        };
      };
      const huge = await forge(hugeMake);
      const space1 = huge.rows.find((r) => r.name === '--space-1');
      out.data.huge = { status: huge.status.slice(0, 40) + ' ... ' + huge.status.slice(-130), length: huge.status.length, attempts: huge.attempts, noteLength: space1?.note?.length, markup: huge.markup };
      const head = huge.status.split(': ')[0];
      expect('the file name is cut to 200 characters, without the direction character', head.length === 200 && head.endsWith('\u2026') && !/\u202e/.test(huge.status), head.length);
      expect(
        'the tokens are cut to 6,000 (of which 5,992 are valid), one is declared, and it says it is cut',
        huge.status.endsWith(': 1 of 5992 tokens are declared in the stylesheets; 1000000 could not be used as a custom property name; only part of the file was read.'),
        huge.status.slice(-160),
      );
      expect('the count that was absurd is capped, and a negative one is not shown', !/\$extends/.test(huge.status));
      expect('the token that was valid is described, as text of at most 300 characters', space1?.note?.startsWith('<img src=x onerror=') && space1.note.length === 300 && space1.note.endsWith('\u2026') && !/\u202e/.test(space1.note), space1?.note?.length);
      expect('markup in an answer is text: no element was made', huge.markup === 0, huge.markup);
      expect('the group description is text too', huge.rows[0]?.group === 'space' && huge.rows[0].title === '<b onmouseover="window.__pwned=\'group\'">bold</b>', huge.rows[0]);
      expect('the second entry with that name was not taken', space1?.title.includes('second') === false);
      const ran = await pwned();
      expect('nothing ran', ran.manager === null && ran.preview === null, ran);

      // (3) What is not an answer
      for (const [label, body] of [
        ['a string', '{ ok: true, data: "tokens" }'],
        ['null', '{ ok: true, data: null }'],
        ['a list', '{ ok: true, data: [] }'],
        ['tokens that are not a list', '{ ok: true, data: { tokens: {} } }'],
      ]) {
        const seen = await forge(new Function(`return () => ({ body: ${body} })`)());
        out.data[label] = seen.status;
        expect(`${label} is not an answer`, seen.status === 'The answer could not be read', [seen.status, seen.attempts]);
        expect(`${label}: the list still has the tokens of the page`, seen.rows.filter((r) => r.name).length === 60 && seen.rows.every((r) => !r.group));
      }

      // (4) Errors: short text, without markup, without the direction character
      const error = await forge(() => ({ body: { ok: false, error: `<b>bold</b>\u202e ${'y'.repeat(1000)}` } }));
      out.data.error = error.status;
      expect('a long error with markup is one short line of text', error.status.length === 200 && error.status.startsWith('<b>bold</b> yyy') && error.status.endsWith('\u2026') && error.markup === 0 && !/\u202e/.test(error.status), [error.status.length, error.markup]);
      const noText = await forge(() => ({ body: { ok: false } }));
      expect('an error with no text says Failed', noText.status === 'Failed', noText.status);
      const object = await forge(() => ({ body: { ok: false, error: { toString: 'x', html: '<i>x</i>' } } }));
      out.data.errorObject = object.status;
      expect('an error that is an object (one whose toString is not a function) says Failed and throws nothing', object.status === 'Failed' && object.markup === 0, object.status);

      // (5) An answer to another request is not taken: the file's own is
      const other = await forge(() => ({ requestId: 'not-this-one', body: { ok: false, error: 'Other' } }), true);
      expect('an answer to another request is not the answer', other.status === REAL, other.status);

      // (6) A request that names another file, or a prefix, is answered with the file of the addon
      // options: what a request says about the file is not read
      await frame.locator('body').evaluate(() => {
        window.__forge = null;
      });
      out.data.payload = await frame.locator('body').evaluate(async () => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = [];
        channel.on('story-editor/response', (r) => String(r.requestId).startsWith('payload-') && answers.push(r));
        channel.emit('story-editor/tokens-json-request', { requestId: 'payload-1', file: '../../../etc/hosts', path: '/etc/hosts', tokensFile: 'package.json', tokensPrefix: 'x', prefix: 'x' });
        await new Promise((r) => setTimeout(r, 2500));
        return answers.map((a) => ({ ok: a.ok, file: a.data?.file, tokens: a.data?.tokens?.length, first: a.data?.tokens?.[0]?.name, leak: JSON.stringify(a).includes('hosts') }));
      });
      expect('the file is the one of the addon options, and has no prefix', out.data.payload.length === 1 && out.data.payload[0].ok === true && out.data.payload[0].file === 'design/radix.tokens.json' && out.data.payload[0].tokens === 40 && out.data.payload[0].first === '--space-1' && out.data.payload[0].leak === false, out.data.payload);

      const last = await pwned();
      expect('nothing ran at the end either', last.manager === null && last.preview === null, last);
      expect('no console error', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`exception: ${String(error).slice(0, 400)}`);
  }
  return out;
}
