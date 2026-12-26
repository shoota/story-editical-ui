// Content stress (M8, `contentStress`), part 3b: pages that put pressure on the view without being
// hostile in any other way. Needs the fixture story in the Radix example (see 24-content-radix.js;
// port 6007). Checked: 22,000 texts that are in the page at once (the first pass of every frame
// writes more than a burst of a page that rewrites its text would, and is not taken for one); a
// page that puts its own text back whenever it changes (an observer of its own: the view writes,
// the page restores, and without a limit that goes on for ever, a few hundred writes a second in
// each frame; the text is left alone after a few rounds, and the frame says so); 800 texts of
// 12,000 letters, and 2,000 more that come in later (the writes are made in slices, so the manager
// keeps drawing). Writes no file.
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
      // The longest time between two frames of the manager's own page, since the probe was started
      const startProbe = () =>
        page.evaluate(() => {
          window.__gap = 0;
          let last = performance.now();
          const tick = (now) => {
            window.__gap = Math.max(window.__gap, now - last);
            last = now;
            window.__raf = requestAnimationFrame(tick);
          };
          window.__raf = requestAnimationFrame(tick);
        });
      const stopProbe = () =>
        page.evaluate(() => {
          cancelAnimationFrame(window.__raf);
          return Math.round(window.__gap);
        });
      const responsive = async () => {
        const started = Date.now();
        await page.evaluate(() => 1);
        return Date.now() - started;
      };

      // ---- 22,000 texts that are there at once: the first pass is not a page that rewrites its text -------------------
      await open('fast', '#ct-fast');
      await page.waitForTimeout(7000);
      const fast = await labelsOf();
      out.data.fast = fast;
      expect(
        'every frame wrote them all, and none says it stopped',
        fast.length === 6 && fast.slice(1).every((t) => /: 22000 texts replaced$/.test(t)),
        fast,
      );
      const fastLast = await inFrame(3, () => document.querySelector('#ct-fast span:last-child').textContent);
      expect('and the last of them is replaced', fastLast !== 'Item 21999' && fastLast.startsWith('['), fastLast);
      await close();

      // ---- A page that puts its own text back ---------------------------------------------------------------------------------
      await open('restore', '#ct-restore');
      await page.waitForTimeout(6000);
      const restore = await labelsOf();
      out.data.restore = restore;
      expect(
        'every stressed frame says that it left the text alone, and stressed the other text',
        restore.length === 6 && restore.slice(1).every((t) => t.includes('(1 left alone: the page rewrites it too often)')),
        restore,
      );
      const restored = [];
      for (let i = 0; i < 6; i++) {
        restored.push(await inFrame(i, () => ({ own: document.getElementById('ct-restore').textContent, other: document.getElementById('ct-other').textContent })));
      }
      expect('the page has its own text in every frame', restored.every((r) => r.own === 'The page keeps its own text'), restored.map((r) => r.own));
      expect('the other text is as it is in Default and stressed in the rest', restored[0].other === 'Other text is stressed as usual' && restored.slice(1).every((r) => r.other !== restored[0].other), restored.map((r) => r.other));
      const writesPerSecond = [];
      for (let i = 1; i < 6; i++) {
        writesPerSecond.push(await inFrame(i, () => new Promise((resolve) => {
          let n = 0;
          const observer = new MutationObserver((records) => { n += records.length; });
          observer.observe(document.getElementById('ct-restore'), { subtree: true, characterData: true });
          setTimeout(() => { observer.disconnect(); resolve(n); }, 1000);
        })));
      }
      out.data.restoreWrites = writesPerSecond;
      expect('the tug of war has stopped: no frame is written to in a second', writesPerSecond.every((n) => n === 0), writesPerSecond);
      await close();

      // ---- Texts of 12,000 letters, 800 of them: written in slices, so the manager keeps drawing -----------------------------
      await open('heavy', '#ct-heavy');
      await page.waitForTimeout(12000);
      const heavy = await labelsOf();
      out.data.heavy = heavy;
      expect(
        'every mode has done its 800 texts (Long leaves them: they are long already)',
        heavy.length === 6 && heavy[1] === 'Long: No text to replace' && heavy.slice(2).every((t) => /: 800 texts replaced$/.test(t)),
        heavy,
      );
      // The frames are loaded and quiet now (loading six frames keeps the manager busy for a third of
      // a second, which would hide the writes), so 2,000 more texts of 12,000 letters come into three
      // frames, one after the other: the writes of one frame in one go take most of a second, in
      // slices a frame takes a few tens of milliseconds. The first frame is the warm-up (the first
      // insertion of this size costs the page, and the browser, a good deal that has nothing to do
      // with how the writes are made: 600 ms and more in a measured run), and is not judged
      const gaps = [];
      for (const index of [3, 4, 5]) {
        // The markup is parsed first, apart from the page: that is the flow's own work, not the view's
        await inFrame(index, () => {
          const box = document.createElement('div');
          box.id = 'late-heavy';
          box.style.display = 'none';
          let html = '';
          for (let i = 0; i < 2000; i++) html += `<p>${String.fromCharCode(97 + (i % 26)).repeat(12000)}</p>`;
          box.innerHTML = html;
          window.__box = box;
        });
        await startProbe();
        await inFrame(index, () => document.body.append(window.__box));
        await page.waitForTimeout(10000);
        gaps.push(await stopProbe());
      }
      out.data.lateGaps = gaps;
      expect('the manager kept drawing while they were written: no gap of 300 ms', gaps.slice(1).every((gap) => gap < 300), gaps);
      const late = [];
      for (const index of [3, 4, 5]) late.push(await inFrame(index, () => document.querySelector('#late-heavy p:last-child').textContent.slice(0, 4)));
      expect('and they are written', late.every((t) => !/^[a-z]{4}$/.test(t)) && late[0].startsWith('['), late);
      await close();
      expect('no console errors', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (error) {
    out.failed.push(`threw ${String(error?.message ?? error).slice(0, 300)}`);
  }
  return out;
}
