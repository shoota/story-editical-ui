// Content stress (M8, `contentStress`), part 1: the text of a story in six frames. Needs the
// fixture story in the Radix example, which has `contentStress` switched on (port 6007):
//   cp e2e/fixtures/ContentTemp.stories.tsx examples/radix-themes/src/screens/   (then wait ~10 s)
//   ... run this flow ...
//   rm examples/radix-themes/src/screens/ContentTemp.stories.tsx
// Each frame is the whole preview of the story with its own text replaced: long, empty,
// pseudo-localized, CJK, right-to-left. Checked: the counts against a count of the text nodes made
// here; the text of each mode; what is left alone (spaces between elements, texts with no letter,
// a textarea, a style, a placeholder, Storybook's own hidden pages); a portal, a text that comes in
// late and one the story rewrites with letters; the story rendering again; no direction change;
// and that the main preview, its markup and its drafts are the same before, during and after. The
// count made here copies the skip list of the view (script, style, noscript, template, textarea,
// title and Storybook's hidden pages), so that it shows the two agree, not that the list is right:
// the fixture checks that each of those is left alone are explicit, further down.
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
      const frame = page.frameLocator('#storybook-preview-iframe');
      const story = 'screens-contenttemp--default';
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`http://127.0.0.1:6007/?path=/story/${story}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#ct-title').waitFor({ timeout: 60000 });
      await frame.locator('#ct-late').waitFor({ timeout: 15000 });
      // The ticks are over (three, 0.7 s apart)
      await page.waitForTimeout(3000);

      const mainState = async () => ({
        body: await frame.locator('body').evaluate((el) => el.innerHTML),
        drafts: await page.evaluate(() => sessionStorage.getItem('story-editor:drafts')),
      });
      const before = await mainState();

      const dialog = page.getByRole('dialog', { name: 'Content' });
      const toolButton = page.getByRole('button', { name: 'Show the story with stressed text' });
      expect('the Content button is in the toolbar', (await toolButton.count()) === 1);
      await toolButton.click();
      await dialog.waitFor({ timeout: 10000 });
      await page.waitForTimeout(7000);
      const inFrame = async (index, fn) =>
        await (await (await dialog.locator('iframe').nth(index).elementHandle()).contentFrame()).evaluate(fn);

      const titles = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.title));
      expect(
        'a frame for the page as it loads and one for each mode, named by the story and the mode',
        titles.join('|') ===
          ['Default', 'Long', 'Empty', 'Pseudo-localized', 'CJK', 'Right-to-left']
            .map((mode) => `${story} in ${mode}`)
            .join('|'),
        titles,
      );

      const sources = await dialog.locator('iframe').evaluateAll((els) => els.map((el) => el.getAttribute('src')));
      expect(
        'every frame is the story itself, by its id',
        sources.length === 6 && sources.every((src) => src === `iframe.html?id=${story}&viewMode=story`),
        sources,
      );

      // ---- The counts: against the text nodes of the page as it loads ---------------------------------------------
      const sourceNodes = await inFrame(0, () => {
        const out = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.data.trim()) continue;
          if (n.parentElement.closest('script, style, noscript, template, textarea, title, .sb-wrapper, #storybook-docs, #storybook-highlights-root')) continue;
          out.push(n.data);
        }
        return out;
      });
      const withLetters = sourceNodes.filter((data) => /\p{L}/u.test(data)).length;
      out.data.nodes = { all: sourceNodes.length, withLetters };
      const labels = await dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')));
      out.data.labels = labels;
      expect('the page as it loads says so', labels[0] === 'Default: The page as it loads', labels[0]);
      for (const [index, mode] of [[1, 'Long'], [3, 'Pseudo-localized'], [4, 'CJK'], [5, 'Right-to-left']]) {
        expect(`${mode}: the texts with letters are counted`, labels[index] === `${mode}: ${withLetters} texts replaced`, [labels[index], withLetters]);
      }
      expect('Empty: every text that is not blank is counted', labels[2] === `Empty: ${sourceNodes.length} texts replaced`, [labels[2], sourceNodes.length]);

      // ---- What each frame holds ----------------------------------------------------------------------------------------
      // Storybook's own pages are blank in this story, so a text is put into each of them, after
      // the first pass: it comes in as a change, and has to be left alone as the rest of the page is not
      for (let i = 0; i < 6; i++) {
        await inFrame(i, () => {
          const add = (tag, attrs, text) => {
            const el = document.createElement(tag);
            for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
            el.setAttribute('data-injected', '');
            el.textContent = text;
            document.body.append(el);
          };
          add('div', { class: 'sb-wrapper' }, 'Wrapper text');
          add('div', { id: 'storybook-docs' }, 'Docs text');
          add('div', { id: 'storybook-highlights-root' }, 'Highlights text');
          add('div', { id: 'ct-injected-control' }, 'Control text');
        });
      }
      await page.waitForTimeout(1200);
      const read = () => ({
        injected: [...document.querySelectorAll('[data-injected]')].map((el) => el.textContent).join('|'),
        title: document.getElementById('ct-title').textContent,
        lead: document.getElementById('ct-lead').textContent,
        hello: document.getElementById('ct-a').textContent,
        world: document.getElementById('ct-b').textContent,
        pairShape: [...document.getElementById('ct-pair').childNodes].map((n) => `${n.nodeType}:${n.nodeType === 3 ? JSON.stringify(n.data) : n.tagName}`),
        count: document.getElementById('ct-count').textContent,
        price: document.getElementById('ct-price').textContent,
        word: document.getElementById('ct-word').textContent,
        late: document.getElementById('ct-late')?.textContent ?? null,
        portal: document.getElementById('ct-portal')?.textContent ?? null,
        area: document.getElementById('ct-area').value,
        plain: document.getElementById('ct-plain').value + '|' + document.getElementById('ct-plain').textContent,
        style: document.getElementById('ct-style').textContent,
        placeholder: document.getElementById('ct-input').getAttribute('placeholder'),
        chrome: [...document.querySelectorAll('.sb-wrapper')].map((el) => el.textContent).join('|'),
        dir: document.documentElement.dir,
      });
      const frames = [];
      for (let i = 0; i < 6; i++) frames.push(await inFrame(i, read));
      const [d, long, empty, pseudo, cjk, rtl] = frames;
      out.data.default = d;
      expect('the default frame is the page as it is', d.title === 'Account settings' && d.word === 'Four' && d.late === 'Late arrival' && d.portal === 'Portal text', d);

      for (let i = 1; i < 6; i++) {
        const f = frames[i];
        expect(`frame ${i}: spaces between elements stay`, JSON.stringify(f.pairShape) === JSON.stringify(d.pairShape), f.pairShape);
        expect(`frame ${i}: a textarea, a style, a placeholder and Storybook's hidden pages are not text to replace`, f.area === d.area && f.plain === d.plain && d.plain === 'Child text that stays|Child text that stays' && f.style === d.style && f.placeholder === d.placeholder && f.chrome === d.chrome && d.chrome.length > 0 && f.injected.startsWith('Wrapper text|Docs text|Highlights text|') && d.injected === 'Wrapper text|Docs text|Highlights text|Control text' && f.injected.split('|')[3] !== 'Control text', [f.injected, f.area, f.plain, f.style, f.placeholder, f.chrome.slice(0, 40)]);
        expect(`frame ${i}: the direction of the page is not changed`, f.dir === d.dir, f.dir);
        expect(`frame ${i}: a portal, a late text and a text the story rewrites are all replaced`, f.portal !== d.portal && f.late !== d.late && f.word !== d.word, [f.portal, f.late, f.word]);
        if (i !== 2) expect(`frame ${i}: a count and a price have no letter, and stay`, f.count === '42' && f.price === '$9.99', [f.count, f.price]);
      }

      // Long: three times as long, at least sixty characters, beginning as it was
      expect('Long: a short text is at least sixty characters and begins as it was', long.title.length === 60 && long.title.startsWith('Account settings and then a good deal'), long.title);
      expect('Long: a longer one is three times as long', long.lead.length === Math.max(60, 3 * d.lead.length) && long.lead.startsWith(d.lead), [long.lead.length, d.lead.length]);
      expect('Long: the late text, the portal and the rewritten word', long.late.startsWith('Late arrival and then') && long.portal.startsWith('Portal text and then') && long.word.startsWith('Four and then') && !long.word.includes('Three'), [long.late, long.portal, long.word]);
      // Empty
      expect('Empty: no text, and not even a count', [empty.title, empty.lead, empty.hello, empty.world, empty.count, empty.price, empty.word, empty.late, empty.portal].every((t) => t === ''), empty);
      // Pseudo-localized
      expect('Pseudo-localized: a word in brackets, accented, with room', pseudo.hello === '[\u0124\u00e9\u013c\u013c\u00f6 ~~]' && pseudo.world === '[\u0175\u00f6\u0155\u013c\u00f0 ~~]', [pseudo.hello, pseudo.world]);
      expect('Pseudo-localized: the rewritten word is its last one', pseudo.word === '[F\u00f6\u00fb\u0155 ~~]', pseudo.word);
      expect('Pseudo-localized: a title is longer by about 40%', /^\[[^\]~]+ ~{7}\]$/.test(pseudo.title) && !/[a-zA-Z]/.test(pseudo.title.replace(/[FMQVXmqvx]/g, '')), pseudo.title);
      // CJK and right-to-left: one character for each letter, the rest kept
      const letters = (text) => [...text].filter((c) => /\p{L}/u.test(c));
      const shape = (text) => [...text].map((c) => (/\p{L}/u.test(c) ? 'L' : c)).join('');
      for (const [mode, f, inRange] of [
        ['CJK', cjk, (cp) => (cp >= 0x3041 && cp <= 0x3093) || (cp >= 0x4e00 && cp <= 0x56cf)],
        ['Right-to-left', rtl, (cp) => cp >= 0x0627 && cp <= 0x0648],
      ]) {
        expect(`${mode}: every letter of the title is one in the script, and the space stays`, shape(f.title) === shape(d.title) && letters(f.title).every((c) => inRange(c.codePointAt(0))), f.title);
        expect(`${mode}: a sentence keeps its spaces and its full stop`, shape(f.lead) === shape(d.lead) && f.lead.endsWith('.'), f.lead);
        expect(`${mode}: the late text and the word`, shape(f.late) === shape(d.late) && shape(f.word) === shape(d.word) && f.word !== d.word, [f.late, f.word]);
      }
      expect('CJK uses kana and ideographs both', letters(cjk.lead).some((c) => c.codePointAt(0) < 0x4e00) && letters(cjk.lead).some((c) => c.codePointAt(0) >= 0x4e00), cjk.lead);

      // ---- The story renders again: the text it does not change stays replaced, the text it does is replaced again --------------
      for (let i = 1; i < 6; i++) {
        await inFrame(i, () => document.getElementById('ct-render').click());
      }
      await page.waitForTimeout(800);
      for (let i = 1; i < 6; i++) {
        const after = await inFrame(i, () => ({
          title: document.getElementById('ct-title').textContent,
          renders: document.getElementById('ct-renders').textContent,
        }));
        expect(`frame ${i}: after a render the title is as it was`, after.title === frames[i].title, after.title);
        const replacedAgain =
          i === 1
            ? after.renders.includes('and then a good deal') && after.renders.includes('1')
            : i === 2
              ? after.renders.trim() === ''
              : !/Rendered|times/.test(after.renders) && after.renders.includes('1');
        expect(`frame ${i}: and the text that changed is replaced too`, replacedAgain, after.renders);
      }

      // ---- A text the story takes out of the page is no longer counted ---------------------------------------------------------
      const countsNow = async () =>
        (await dialog.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title') ?? '').filter((t) => t.includes(': ')))).map((t) =>
          Number(/: (\d+) texts? replaced/.exec(t)?.[1] ?? Number.NaN),
        );
      const countsBefore = await countsNow();
      for (let i = 1; i < 6; i++) await inFrame(i, () => document.getElementById('ct-lead').remove());
      await page.waitForTimeout(1800);
      const countsAfter = await countsNow();
      expect(
        'the lead is gone from every frame, and one text less is counted in each',
        countsBefore.length === 6 && countsAfter.length === 6 && countsAfter.every((n, i) => (i === 0 ? Number.isNaN(n) : n === countsBefore[i] - 1)),
        [countsBefore, countsAfter],
      );

      // A text the page changes into one that is data (no letter) is left as the page has it, and is not counted
      // (Empty empties a text with no letter too, so there it is still counted)
      for (let i = 1; i < 6; i++) await inFrame(i, () => { document.getElementById('ct-word').firstChild.data = '5'; });
      await page.waitForTimeout(1800);
      const countsData = await countsNow();
      const dataTexts = [];
      for (let i = 1; i < 6; i++) dataTexts.push(await inFrame(i, () => document.getElementById('ct-word').textContent));
      expect(
        'a word that the page makes into a number is left as a number, and counted no more (Empty still empties it)',
        dataTexts.join('|') === '5||5|5|5' && countsData.every((n, i) => (i === 0 ? Number.isNaN(n) : i === 2 ? n === countsAfter[i] : n === countsAfter[i] - 1)),
        [dataTexts, countsAfter, countsData],
      );

      // ---- The main preview is the same, in the dialog and after it ------------------------------------------------------------
      const during = await mainState();
      expect('during: the main preview and the drafts are as they were', during.body === before.body && during.drafts === before.drafts, { same: during.body === before.body });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      expect('the frames go with the view', (await page.locator('iframe').count()) === 1, await page.locator('iframe').count());
      const after = await mainState();
      expect('after: the main preview and the drafts are as they were', after.body === before.body && after.drafts === before.drafts, { same: after.body === before.body });
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
