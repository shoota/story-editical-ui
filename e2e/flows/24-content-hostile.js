// Content stress (M8, `contentStress`), part 2: pages that are hostile, or only unusual, to a view
// that replaces their text. The preview answers nothing in this feature, so the only input the
// manager does not trust is the text of the page itself. Needs the fixture story in the Radix
// example (see 24-content-radix.js; port 6007). Checked: a story whose content is in a portal (a
// page whose root is empty altogether is 24-content-portal.js); 60,000 text nodes (the first 50,000 are handled, and the label says
// so, and the last text is as it was); a text of 100,000 characters (left as it is) and one of
// 15,000 letters (replaced); markup written as text (it stays text: no element, nothing runs); an
// emoji and a combining mark; a page that rewrites 5,000 texts every 100 ms (the view stops
// following it and says so, and the page stays responsive); a `play` function that looks for the
// story's own text (Storybook logs its failure in the frame, and the frame keeps the story).
// Writes no file.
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
      await page.setViewportSize({ width: 1440, height: 1000 });
      const dialog = page.getByRole('dialog', { name: 'Content' });
      const labelsOf = () =>
        dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      const inFrame = async (index, fn, arg) =>
        await (await (await dialog.locator('iframe').nth(index).elementHandle()).contentFrame()).evaluate(fn, arg);
      const open = async (id, ready) => {
        await page.goto(`http://127.0.0.1:6007/?path=/story/screens-contenttemp--${id}`, { timeout: 60000 });
        await page.frameLocator('#storybook-preview-iframe').locator(ready).waitFor({ timeout: 60000, state: 'attached' });
        await page.waitForTimeout(2500);
        await page.getByRole('button', { name: 'Show the story with stressed text' }).click();
        await dialog.waitFor({ timeout: 10000 });
      };
      const close = async () => {
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      };
      const responsive = async () => {
        const started = Date.now();
        await page.evaluate(() => 1);
        return Date.now() - started;
      };

      // ---- A story whose content is in a portal --------------------------------------------------------------------------------------
      await open('in-portal', '#ct-in-portal');
      expect('its text is outside the root, in the body', (await page.frameLocator('#storybook-preview-iframe').locator('#storybook-root #ct-in-portal').count()) === 0);
      await page.waitForTimeout(7000);
      const portalLabels = await labelsOf();
      expect('then each frame has replaced the one text of the portal', portalLabels.slice(1).every((t) => t.endsWith(': 1 text replaced')), portalLabels);
      const portalText = [];
      for (let i = 0; i < 6; i++) portalText.push(await inFrame(i, () => document.getElementById('ct-in-portal').textContent));
      expect('Default: as it is', portalText[0] === 'Only in a portal', portalText[0]);
      expect('Long, Empty, Pseudo-localized', portalText[1].startsWith('Only in a portal and then') && portalText[2] === '' && portalText[3] === '[\u00d6\u00f1\u013c\u00fd \u00ee\u00f1 \u00e5 \u00fe\u00f6\u0155\u0163\u00e5\u013c ~~~~~~~]', portalText.slice(1, 4));
      expect('CJK and right-to-left are of their scripts', /^[\u3041-\u3093\u4e00-\u56cf]{4} [\u3041-\u3093\u4e00-\u56cf]{2} [\u3041-\u3093\u4e00-\u56cf] [\u3041-\u3093\u4e00-\u56cf]{6}$/u.test(portalText[4]) && /^[\u0627-\u0648]{4} [\u0627-\u0648]{2} [\u0627-\u0648] [\u0627-\u0648]{6}$/u.test(portalText[5]), portalText.slice(4));
      await close();

      // ---- More text nodes than are handled -------------------------------------------------------------------------------------------
      await open('many', '#ct-many');
      await page.waitForTimeout(11000);
      const manyLabels = await labelsOf();
      out.data.many = manyLabels;
      for (const [index, mode] of [[1, 'Long'], [3, 'Pseudo-localized'], [4, 'CJK'], [5, 'Right-to-left']]) {
        const match = new RegExp(`^${mode}: (\\d+) texts replaced \\(the first 50,000 text nodes only\\)$`).exec(manyLabels[index] ?? '');
        expect(`${mode}: the label says that only the first 50,000 text nodes were handled`, Boolean(match) && Number(match[1]) > 16000 && Number(match[1]) <= 16667, manyLabels[index]);
      }
      expect('Empty says it as well', /^Empty: \d+ texts replaced \(the first 50,000 text nodes only\)$/.test(manyLabels[2] ?? ''), manyLabels[2]);
      expect('the default frame has no such label', manyLabels[0] === 'Default: The page as it loads', manyLabels[0]);
      const ends = [];
      for (let i = 1; i < 6; i++) {
        ends.push(await inFrame(i, () => {
          const spans = document.querySelectorAll('#ct-many span');
          return { first: spans[0].textContent, last: spans[spans.length - 1].textContent, count: spans.length };
        }));
      }
      expect('the last text is as it was in every frame, and the first is not', ends.every((e) => e.last === 'Item 19999 ' && e.first !== 'Item 0 ' && e.count === 20000), ends);
      const slow = await responsive();
      expect('the page is responsive', slow < 2000, slow);
      await close();

      // ---- Texts that are huge, and text that is written like markup --------------------------------------------------------
      await open('huge', '#ct-huge');
      await page.waitForTimeout(9000);
      const huge = [];
      for (let i = 0; i < 6; i++) {
        huge.push(await inFrame(i, () => ({
          huge: document.getElementById('ct-huge').textContent,
          unbroken: document.getElementById('ct-unbroken').textContent,
          markupText: document.getElementById('ct-markup').textContent,
          markupChildren: document.getElementById('ct-markup').children.length,
          images: document.querySelectorAll('#ct-markup img, #ct-markup b').length,
          pwned: window.__pwned ?? null,
          emoji: document.getElementById('ct-emoji').textContent,
          combining: document.getElementById('ct-combining').textContent,
        })));
      }
      expect('a text of 100,000 characters is left as it is, in every frame', huge.every((h) => h.huge.length === 100000 && /^a+$/.test(h.huge)), huge.map((h) => h.huge.length));
      expect('a text of 15,000 letters: Long keeps it (it is long already), Empty empties it', huge[1].unbroken === huge[0].unbroken && huge[2].unbroken === '', [huge[1].unbroken.length, huge[2].unbroken.length]);
      expect('Pseudo-localized grows it by 40% and brackets it', huge[3].unbroken.length === 15000 + 6000 + 3 && huge[3].unbroken.startsWith('[') && huge[3].unbroken.endsWith('~]'), huge[3].unbroken.length);
      expect('CJK and right-to-left keep its length, in their scripts', huge[4].unbroken.length === 15000 && /^[\u3041-\u3093\u4e00-\u56cf]+$/u.test(huge[4].unbroken) && huge[5].unbroken.length === 15000 && /^[\u0627-\u0648]+$/u.test(huge[5].unbroken), [huge[4].unbroken.length, huge[5].unbroken.length]);
      expect('markup written as text stays text: no element, nothing ran', huge.every((h) => h.markupChildren === 0 && h.images === 0 && h.pwned === null), huge.map((h) => [h.markupChildren, h.images, h.pwned]));
      expect('and Long keeps what it was written as, at its start', huge[1].markupText.startsWith('<img src=x onerror="window.__pwned=1"> and <b>bold</b>'), huge[1].markupText);
      expect('an emoji is not a letter, and stays', huge.slice(1).every((h, i) => i === 1 || h.emoji.includes('\u{1f389}')) && huge[2].emoji.trim() === '', huge.map((h) => h.emoji));
      expect('a combining mark stays with its letter, so the letters are four and the mark is one', huge[4].combining.length === 5 && huge[4].combining.endsWith('\u0301'), huge[4].combining);
      expect('the main preview has no such element either', (await page.frameLocator('#storybook-preview-iframe').locator('#ct-markup img').count()) === 0 && (await page.evaluate(() => window.__pwned ?? null)) === null);
      await close();

      // ---- A page that rewrites 5,000 texts every 100 ms ---------------------------------------------------------------------------
      await open('churn', '#ct-churn');
      // A frame stops when it is written to more than 20,000 times in two windows of 2 s in a row, which takes the
      // browser as long as it takes to do that many writes (six frames share one process): the time is waited for, not
      // fixed. Chromium 160 stopped every frame within 8 s in one of three runs and not in two, so it is the time that
      // varies; what is held is that every frame stops
      const began = Date.now();
      let churn = [];
      while (Date.now() - began < 45000) {
        await page.waitForTimeout(1000);
        churn = await labelsOf();
        if (churn.length === 6 && churn.slice(1).every((t) => t.endsWith(': Stopped: the page changes its text too fast'))) break;
      }
      out.data.churn = churn;
      out.data.stoppedAfterMs = Date.now() - began;
      expect('every frame says that it stopped following the page', churn.slice(1).every((t) => t.endsWith(': Stopped: the page changes its text too fast')) && churn.length === 6, churn);
      expect('the default frame is not stopped', churn[0] === 'Default: The page as it loads', churn[0]);
      const busy = await responsive();
      expect('the page is responsive', busy < 1500, busy);
      const run = [];
      for (const delay of [0, 600]) {
        if (delay) await page.waitForTimeout(delay);
        run.push(await inFrame(3, () => document.querySelector('#ct-churn span').textContent));
      }
      expect('the page itself still runs in its frame', run[0] !== run[1], run);
      await close();

      // ---- A `play` function that looks for its own text ------------------------------------------------------------------------------
      const quiet = errors.length;
      await open('play', '#ct-play');
      await page.waitForTimeout(7000);
      const play = [];
      for (let i = 0; i < 6; i++) {
        play.push(await inFrame(i, () => ({
          body: document.body.className,
          text: document.getElementById('ct-play')?.textContent ?? null,
        })));
      }
      const playErrors = errors.slice(quiet).filter((e) => /play function did not find its text/.test(e));
      out.data.play = { errors: playErrors.length, frames: play.map((p) => p.text) };
      expect('Storybook logs the failure of the play function in a frame whose text it looked for', playErrors.length >= 1, errors.slice(quiet, quiet + 3));
      expect('and every frame keeps showing its story', play.every((p) => p.body.includes('sb-show-main') && !p.body.includes('sb-show-errordisplay') && p.text !== null), play);
      expect('Long keeps the start of the text, so its play function finds it', play[1].text.startsWith('Needs this text'), play[1].text);
      await close();
      const unexpected = errors.slice(0, quiet);
      expect('no console errors apart from the play function\'s', unexpected.length === 0, unexpected.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
