// CSS coverage (M8, `cssCoverage`), part 4: the preview is page code, so what it says is checked
// again by the manager. The preview's answer is forged (the editor's own emit is wrapped in the
// preview, so the manager gets the forged one and not the real one): names that are not names of
// classes or tokens (markup, a url, spaces, a `)`, a name of a hundred thousand characters), a
// name in both lists, lists far over their limits, a count that is not a count, a missing field,
// an answer for another story, no report at all, an error of a very long text, an answer to a
// request nobody made, a forged "out of date" for another story, and an answer that never comes.
// Nothing runs, nothing is fetched, the panel stays as it was and says what it could not read.
// The preview is asked wrongly too: a request with no id, with an id that is not text, for a story
// that is not on the page. Writes no file. Port 6007; the fixture is copied into
// examples/radix-themes/src/screens/.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      const requests = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      page.on('request', (r) => /127\.0\.0\.1:9\b/.test(r.url()) && requests.push(r.url().slice(0, 100)));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const story = 'screens-csscoveragetemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#cc-stage').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      const section = panel.locator('section').filter({ has: page.getByRole('heading', { name: 'CSS coverage' }) });
      /** What the preview will answer instead of the real answer. `source` can use `requestId`; `'drop'` says nothing at all */
      const forge = (source) =>
        frame.locator('body').evaluate((_, body) => {
          const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
          window.__pwned = undefined;
          window.__forgeSource = body;
          if (!window.__origEmit) {
            window.__origEmit = channel.emit.bind(channel);
            channel.emit = (name, ...args) => {
              if (name === 'story-editor/csscoverage-done' && window.__forgeSource) {
                if (window.__forgeSource === 'drop') return undefined;
                // The real answer is kept back and can be sent later with `release`
                if (window.__forgeSource === 'hold') {
                  window.__held = args[0];
                  return undefined;
                }
                const make = new Function('requestId', `return (${window.__forgeSource})`);
                return window.__origEmit(name, make(args[0]?.requestId));
              }
              return window.__origEmit(name, ...args);
            };
          }
        }, source);
      const unforge = () => frame.locator('body').evaluate(() => { window.__forgeSource = undefined; });
      const pwned = async () => ({
        preview: await frame.locator('body').evaluate(() => window.__pwned),
        manager: await page.evaluate(() => window.__pwned),
      });
      /** Clicks "Check" and says what the section shows */
      const look = async (wait = 1500) => {
        await section.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
        await page.waitForTimeout(wait);
        return {
          text: await section.innerText(),
          images: await section.locator('img, iframe, script, link, svg').count(),
          scope: await panel.getByLabel('Scope').count(),
          lead: await section.locator('[role=group] > p').allInnerTexts(),
          error: await section.locator('p').filter({ hasText: /The answer could not be read|The page could not be read|No answer|That story is not on the page|Failed|failed|x{20}/ }).allInnerTexts(),
        };
      };
      const names = (n, prefix) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
      const report = (extra = {}) => ({
        storyId: story,
        classes: { used: ['good', 'also-good'], unused: ['nope'] },
        tokens: { used: ['--good'], unused: ['--nope', '--nope-2'] },
        elements: 5,
        rules: 4,
        assumed: 0,
        unreadable: 0,
        shadowRoots: 0,
        lost: 0,
        skipped: 0,
        classesTruncated: false,
        tokensTruncated: false,
        truncated: false,
        ...extra,
      });
      const answer = (rep) => `({ requestId, ok: true, report: ${JSON.stringify(rep)} })`;

      // ---- 1. Names that are not names, among good ones ----
      const evil = '<img src=x onerror="window.__pwned=1">';
      await forge(
        answer(
          report({
            classes: {
              used: ['good', 'also-good', evil, 'has space', 'a"b', "a'b", 'a<b', 'a\\b', 'url(http://127.0.0.1:9/x.png)', '', 3, null, { a: 1 }, 'x'.repeat(100_000), 'good'],
              unused: ['nope', 'good', '<script>window.__pwned=2</script>', '\u0000', 'ok-too'],
            },
            tokens: {
              used: ['--good', evil, 'good', '--', '--a b', '--a)', '--a;b', '--<b>', `--${'x'.repeat(100_000)}`, '--good'],
              unused: ['--nope', '--good', '--also nope', 'url(http://127.0.0.1:9/y.png)', '--ok-too'],
            },
          }),
        ),
      );
      let seen = await look();
      out.data.names = seen.lead;
      // `url(http://127.0.0.1:9/x.png)` is a name that a class may have (Tailwind writes `bg-[url(...)]`): it is text here, like any other
      expect('the names that are names are kept: 3 classes used (good, also-good, the url one), 2 not (nope, ok-too)', seen.lead.some((t) => /^Classes: 60% used \(3 of 5\)/.test(t)), seen.lead);
      expect('and the tokens: 1 used, 2 not (a name in both lists is used)', seen.lead.some((t) => /^Tokens: 33% used \(1 of 3\)/.test(t)), seen.lead);
      expect('nothing of the markup is a part of the page', seen.images === 0, seen.images);
      const ran = await pwned();
      expect('and none of it ran, in the panel or in the preview', ran.preview === undefined && ran.manager === undefined, ran);
      expect('and nothing was fetched from a name that looks like an address', requests.length === 0, requests);

      // ---- 2. Names that are `__proto__` and the like: an object that keys on a name would break ----
      await forge(answer(report({ classes: { used: ['__proto__', 'constructor', 'toString', 'hasOwnProperty'], unused: ['valueOf', 'a'] }, tokens: { used: ['--__proto__', '--constructor'], unused: ['--toString'] } })));
      seen = await look();
      expect('names of an object\'s own properties are names like any other', seen.lead.some((t) => /^Classes: 66% used \(4 of 6\)/.test(t)) && seen.lead.some((t) => /^Tokens: 66% used \(2 of 3\)/.test(t)), seen.lead);

      // ---- 3. Lists over their limits are cut ----
      await forge(answer(report({ classes: { used: names(20_000, 'u'), unused: names(20_000, 'n') }, tokens: { used: names(20_000, '--u'), unused: names(20_000, '--n') } })));
      const t0 = Date.now();
      seen = await look(2500);
      out.data.bigMs = Date.now() - t0;
      expect('20,000 names in each list are cut to the limits (6,000 classes, 3,000 tokens in each)', seen.lead.some((t) => /\(6000 of 12000\)/.test(t)) && seen.lead.some((t) => /\(3000 of 6000\)/.test(t)), seen.lead);
      expect('and the panel did not hang on them', (await section.getByRole('button', { name: 'Check again' }).isEnabled()));

      // ---- 4. An answer that is wrong in a field is not read at all ----
      for (const [label, extra] of [
        ['a negative count', { elements: -1 }],
        ['a count that is a fraction', { rules: 1.5 }],
        ['a count that is text', { assumed: '3' }],
        ['a count over the limit', { skipped: 1e12 }],
        ['no unreadable count', { unreadable: undefined }],
        ['no count of shadow roots', { shadowRoots: undefined }],
        ['a count of lost declarations that is negative', { lost: -1 }],
        ['a list that is not a list shape', { classes: [] }],
        ['tokens that are text', { tokens: 'x' }],
        ['another story', { storyId: 'some--other-story' }],
        ['no story', { storyId: '' }],
      ]) {
        await forge(answer(report(extra)));
        seen = await look(900);
        expect(`${label}: the answer could not be read`, seen.error.some((t) => /The answer could not be read/.test(t)) && seen.scope === 0, { error: seen.error, scope: seen.scope });
      }
      await forge('({ requestId, ok: true })');
      seen = await look(900);
      expect('no report at all: the answer could not be read', seen.error.some((t) => /The answer could not be read/.test(t)), seen.error);
      await forge('({ requestId, ok: true, report: "x" })');
      seen = await look(900);
      expect('a report that is text: the answer could not be read', seen.error.some((t) => /The answer could not be read/.test(t)), seen.error);

      // ---- 5. An error is shown, cut ----
      await forge(`({ requestId, ok: false, error: ${JSON.stringify('x'.repeat(5000))} })`);
      seen = await look(900);
      const long = seen.error.find((t) => /x{20}/.test(t)) ?? '';
      expect('an error of 5,000 characters is cut to 200', long.length > 0 && long.length <= 200, long.length);
      await forge('({ requestId, ok: false, error: { text: 1 } })');
      seen = await look(900);
      expect('an error that is not text is not shown as it is', seen.error.some((t) => /The answer could not be read/.test(t)) && !/object/i.test(seen.text), seen.error);

      // ---- 6. An answer to a request nobody made, and a forged "out of date" ----
      await unforge();
      await section.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
      await panel.getByLabel('Scope').waitFor({ timeout: 15000 });
      const before = await section.innerText();
      await frame.locator('body').evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const base = { storyId: 'screens-csscoveragetemp--default', classes: { used: ['zzz'], unused: [] }, tokens: { used: [], unused: [] }, elements: 1, rules: 1, assumed: 0, unreadable: 0, shadowRoots: 0, lost: 0, skipped: 0, classesTruncated: false, tokensTruncated: false, truncated: false };
        (window.__origEmit ?? channel.emit.bind(channel))('story-editor/csscoverage-done', { requestId: 'nobody-asked', ok: true, report: base });
      });
      await page.waitForTimeout(500);
      expect('an answer to a request nobody made changes nothing', (await section.innerText()) === before);
      await frame.locator('body').evaluate(() => (window.__origEmit ?? window.__STORYBOOK_ADDONS_CHANNEL__.emit.bind(window.__STORYBOOK_ADDONS_CHANNEL__))('story-editor/csscoverage-stale', { storyId: 'some--other-story' }));
      await page.waitForTimeout(400);
      expect('"out of date" for another story changes nothing', (await section.getByText('The page changed since this check').count()) === 0);
      await frame.locator('body').evaluate(() => (window.__origEmit ?? window.__STORYBOOK_ADDONS_CHANNEL__.emit.bind(window.__STORYBOOK_ADDONS_CHANNEL__))('story-editor/csscoverage-stale', { storyId: 'screens-csscoveragetemp--default' }));
      await page.waitForTimeout(400);
      expect('"out of date" for this story does show', (await section.getByText('The page changed since this check').count()) === 1);

      // ---- 7. The preview is asked wrongly ----
      await unforge();
      const heard = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
            const got = [];
            const on = (message) => got.push(message);
            channel.on('story-editor/csscoverage-done', on);
            channel.emit('story-editor/csscoverage', null);
            channel.emit('story-editor/csscoverage', {});
            channel.emit('story-editor/csscoverage', { requestId: 7, storyId: 'screens-csscoveragetemp--default' });
            channel.emit('story-editor/csscoverage', { requestId: '', storyId: 'screens-csscoveragetemp--default' });
            channel.emit('story-editor/csscoverage', { requestId: 'ghost', storyId: 'no--such-story' });
            channel.emit('story-editor/csscoverage', { requestId: 'bad-story', storyId: { toString: () => 'x' } });
            setTimeout(() => {
              channel.off('story-editor/csscoverage-done', on);
              resolve(got);
            }, 1500);
          }),
      );
      const ghost = heard.find((m) => m.requestId === 'ghost');
      expect('a story that is not on the page is answered, with an error and no report', ghost?.ok === false && ghost.report === undefined && /not on the page/.test(ghost.error), ghost);
      const badStory = heard.find((m) => m.requestId === 'bad-story');
      expect('a story id that is not text is answered with an error too', badStory?.ok === false, badStory);
      expect('a request with no usable id is not answered', heard.every((m) => ['ghost', 'bad-story'].includes(m.requestId)), heard.map((m) => m.requestId));

      // ---- 8. An answer that never comes ----
      await forge('drop');
      await section.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
      await page.waitForTimeout(16500);
      expect('an answer that never comes ends in a message and an enabled button', (await section.getByText('No answer from the preview').count()) === 1 && (await section.getByRole('button', { name: /^Check (coverage|again)$/ }).isEnabled()));
      await unforge();
      seen = await look(1500);
      expect('and the next check works', seen.scope === 1 && seen.error.length === 0, seen.error);

      // ---- 9. A real answer that comes late, and an "out of date" while a check is out ----
      await forge('hold');
      await section.getByRole('button', { name: /^Check (coverage|again)$/ }).click();
      await page.waitForTimeout(800);
      expect('the check is waiting for its answer', (await section.getByText('Checking…').count()) === 1);
      await frame.locator('body').evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/csscoverage-stale', { storyId: 'screens-csscoveragetemp--default' }));
      await page.waitForTimeout(500);
      expect('an "out of date" while the check is out changes nothing (there is nothing yet to be out of date)', (await section.getByText('The page changed since this check').count()) === 0 && (await section.getByText('Checking…').count()) === 1);
      // Leave the story and come back: the check that was out is forgotten
      await page.locator('[data-item-id="screens-csscoveragetemp--other"]').first().click();
      await page.waitForTimeout(1500);
      await page.locator('[data-item-id="screens-csscoveragetemp--default"]').first().click();
      await frame.locator('#cc-box').waitFor({ state: 'attached', timeout: 30000 });
      await page.waitForTimeout(1000);
      const release = () => frame.locator('body').evaluate(() => {
        window.__forgeSource = undefined;
        const held = window.__held;
        window.__held = undefined;
        if (held) window.__origEmit('story-editor/csscoverage-done', held);
        return Boolean(held);
      });
      expect('the real answer was kept back and is sent now, to a page that has moved on', await release());
      await page.waitForTimeout(1500);
      expect('and it is not shown: the check it answers was left with the story', (await panel.getByLabel('Scope').count()) === 0 && (await section.getByRole('button', { name: 'Check coverage' }).isEnabled()), await section.innerText());
      seen = await look(1500);
      expect('and a new check works', seen.scope === 1 && seen.error.length === 0, seen.error);

      expect('no error in the console', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`THROW ${String(error).slice(0, 300)}`);
  }
  return out;
}
