// Redlines (M8, `redlines`), part 1: what is drawn, and where. The story has boxes at known places
// (e2e/fixtures/RedlinesTemp.stories.tsx, copied into examples/radix-themes/src/screens/ for the
// run). With an element selected and the switch on, the pointer is moved over other boxes and what
// the overlay holds is read back: the numbers must be the ones the fixture's literal px give
// (50, 40, 180 and 120, the four insets 25, 155, 30 and 80, 60.25 written 60.3, 100 as it looks
// for a box moved by a transform) AND the ones the browser's own boxes give; each segment must
// start and end where it says, a pixel in the middle of a segment must be the segment's color, the
// labels must not cover each other, and while distances are drawn the size and name labels are
// not. Boxes that cross, a box over itself, and the pointer leaving the page give nothing. Port 6007.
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
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('http://127.0.0.1:6007/?path=/story/screens-redlinestemp--default', { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await frame.locator('#rl-a').waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      const tab = page.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(500);

      // ---- what the page holds, and what the overlay holds -------------------------------------
      const boxOf = (id) =>
        frame.locator(`#rl-${id}`).evaluate((e) => {
          const b = e.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
        });
      const drawn = () =>
        frame.locator('body').evaluate(() => {
          const shown = [...document.querySelectorAll('[data-se-redline]')].filter((e) => e.style.display === 'block');
          const rect = (e) => {
            const b = e.getBoundingClientRect();
            return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
          };
          const kind = (name) => shown.filter((e) => e.dataset.seRedline === name);
          const pills = [...document.querySelectorAll('[data-se-ui] > div')]
            .filter((e) => !e.hasAttribute('data-se-redline') && e.style.display === 'block' && e.textContent)
            .map((e) => e.textContent);
          const sizePill = [...document.querySelectorAll('[data-se-ui] > div')].find(
            (e) => !e.hasAttribute('data-se-redline') && e.style.display === 'block' && /^\d+ × \d+$/.test(e.textContent || ''),
          );
          return {
            size: sizePill ? rect(sizePill) : null,
            lines: kind('line').map(rect),
            caps: kind('cap').map(rect),
            guides: kind('guide').map(rect),
            labels: kind('label').map((e) => ({ text: e.textContent, hidden: e.getAttribute('aria-hidden'), ...rect(e) })),
            pills,
            made: document.querySelectorAll('[data-se-redline]').length,
            container: document.querySelector('[data-se-ui]')?.getAttribute('aria-hidden') ?? null,
          };
        });
      const texts = (d) => d.labels.map((l) => l.text).sort();
      const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
      const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const disjoint = (labels) => labels.every((a, i) => labels.every((b, j) => i >= j || !overlap(a, b)));
      const at = async (id, position) => {
        await frame.locator(`#rl-${id}`).hover({ force: true, position });
        await page.waitForTimeout(250);
        return drawn();
      };
      const pick = async (id) => {
        await frame.locator(`#rl-${id}`).click({ force: true });
        await page.waitForTimeout(400);
      };
      // What the overlay holds is in the preview's own coordinates; a screenshot is of the whole page
      const pixelAt = async (x, y) => {
        const frameBox = await page.locator('#storybook-preview-iframe').boundingBox();
        const buffer = await page.screenshot({
          clip: { x: Math.floor(frameBox.x + x) - 1, y: Math.floor(frameBox.y + y) - 1, width: 3, height: 3 },
        });
        return await page.evaluate(async (b64) => {
          const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
          const bitmap = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const g = canvas.getContext('2d');
          g.drawImage(bitmap, 0, 0);
          const d = g.getImageData(1, 1, 1, 1).data;
          return [d[0], d[1], d[2]];
        }, buffer.toString('base64'));
      };
      const TEAL = [11, 114, 133];
      const isTeal = (p) => p.every((v, i) => Math.abs(v - TEAL[i]) <= 3);
      const centre = (r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });

      // ---- edit mode, the switch, an element selected --------------------------------------------
      if (((await tool.getAttribute('aria-pressed')) === 'true') !== true) await tool.click();
      await page.waitForTimeout(600);
      await pick('a');
      const toggle = panel.getByRole('button', { name: 'Show distances' });
      expect('the switch is there with an element selected in edit mode', (await toggle.count()) === 1);
      expect('and it starts off', (await toggle.getAttribute('aria-pressed')) === 'false');
      let d = await at('b');
      expect('with the switch off, hovering another element draws no distance', d.labels.length === 0 && d.lines.length === 0, d);
      expect('and the preview has not even made a piece of one', d.made === 0, d.made);
      expect('the size label and the name label are there, as always', d.pills.length === 2, d.pills);
      await toggle.click();
      expect('the switch is on', (await toggle.getAttribute('aria-pressed')) === 'true');

      // ---- a row: a to b, 50 apart ---------------------------------------------------------------
      const A = await boxOf('a');
      const B = await boxOf('b');
      d = await at('b');
      out.data.row = d;
      expect('a to b (a row) is 50, as the fixture says', JSON.stringify(texts(d)) === '["50"]', texts(d));
      expect('and as the browser\'s own boxes say', String(B.left - A.right) === '50', { A, B });
      expect('one segment, two ticks, no guide', d.lines.length === 1 && d.caps.length === 2 && d.guides.length === 0, d);
      if (d.lines[0]) {
        const line = d.lines[0];
        expect('the segment runs from the right edge of a to the left edge of b', near(line.left, A.right) && near(line.right, B.left), { line, A, B });
        const middleOfSharedRows = (Math.max(A.top, B.top) + Math.min(A.bottom, B.bottom)) / 2;
        expect('at the middle of the rows they share', near(line.top, middleOfSharedRows, 1) && line.height === 1, { line, middleOfSharedRows });
        const pixel = await pixelAt(centre(line).x, line.top + 0.5);
        expect('the pixel in the middle of the segment is its color', isTeal(pixel), pixel);
        const above = await pixelAt(centre(line).x, line.top - 4);
        const below = await pixelAt(centre(line).x, line.top + 5);
        expect('and the pixels beside it are not', !isTeal(above) && !isTeal(below), { above, below });
        const label = d.labels[0];
        expect('the label is above the segment, centered on it', label.bottom <= line.top && near(centre(label).x, centre(line).x, 2), { label, line });
        expect('the label is hidden from assistive tech', d.labels.every((l) => l.hidden === 'true'), d.labels);
        // Not what the label holds, but how it is drawn: its pixel is the segment's color, behind the text
        const edge = await pixelAt(label.left + 1.5, label.top + 1.5);
        expect('the label is the same color as the segment', isTeal(edge), edge);
      }
      expect('while a distance is drawn, the size label and the name label are not', d.pills.length === 0, d.pills);
      expect('the overlay\'s own container is not hidden from assistive tech (the text editor lives in it)', d.container === null, d.container);

      // ---- a column: a to c, 40 apart ------------------------------------------------------------
      const C = await boxOf('c');
      d = await at('c', { x: 75, y: 30 });
      out.data.column = d;
      expect('a to c (a column) is 40', JSON.stringify(texts(d)) === '["40"]', texts(d));
      expect('as the browser\'s own boxes say', String(C.top - A.bottom) === '40', { A, C });
      if (d.lines[0]) {
        const line = d.lines[0];
        expect('the segment is vertical, from the bottom of a to the top of c', line.width === 1 && near(line.top, A.bottom) && near(line.bottom, C.top), { line, A, C });
        const middleOfSharedColumns = (Math.max(A.left, C.left) + Math.min(A.right, C.right)) / 2;
        expect('at the middle of the columns they share', near(line.left, middleOfSharedColumns, 1), { line, middleOfSharedColumns });
        expect('the label is to the right of the segment', d.labels[0].left >= line.right, { label: d.labels[0], line });
      }

      // ---- a diagonal: a to d, 180 across and 120 down -------------------------------------------
      const D = await boxOf('d');
      d = await at('d');
      out.data.diagonal = d;
      expect('a to d (a diagonal) is 180 across and 120 down', JSON.stringify(texts(d)) === '["120","180"]', texts(d));
      expect('as the browser\'s own boxes say', D.left - A.right === 180 && D.top - A.bottom === 120, { A, D });
      expect('two segments, each with a guide', d.lines.length === 2 && d.guides.length === 2 && d.caps.length === 4, d);
      const across = d.lines.find((line) => line.height === 1);
      const down = d.lines.find((line) => line.width === 1);
      const ac = centre(A);
      if (across && down) {
        expect('the horizontal one leaves a at the middle of its right side and ends at the left of d', near(across.left, A.right) && near(across.right, D.left) && near(across.top, ac.y, 1), { across, A, D });
        expect('the vertical one leaves a at the middle of its bottom and ends at the top of d', near(down.top, A.bottom) && near(down.bottom, D.top) && near(down.left, ac.x, 1), { down, A, D });
        const upright = d.guides.find((g) => g.width <= 1.5);
        const flat = d.guides.find((g) => g.height <= 1.5);
        expect('one guide runs up the left edge of d to the horizontal segment', upright && near(upright.left, D.left, 1) && near(upright.top, ac.y, 1) && near(upright.bottom, D.top, 1), { upright, D });
        expect('the other runs along the top edge of d to the vertical segment', flat && near(flat.top, D.top, 1) && near(flat.left, ac.x, 1) && near(flat.right, D.left, 1), { flat, D });
        const label180 = d.labels.find((l) => l.text === '180');
        const label120 = d.labels.find((l) => l.text === '120');
        expect('the 180 label is by the horizontal segment, and 120 by the vertical one', label180 && label120 && centre(label180).x >= across.left && centre(label180).x <= across.right && centre(label120).y >= down.top && centre(label120).y <= down.bottom, { label180, label120, across, down });
      } else expect('both segments are there', false, d.lines);
      expect('the labels do not cover each other', disjoint(d.labels), d.labels);

      // The same pair from the other side: d selected, a hovered (a is up and to the left of d)
      await pick('d');
      d = await at('a');
      out.data.diagonalBack = d;
      expect('d to a is 180 across and 120 down as well', JSON.stringify(texts(d)) === '["120","180"]', texts(d));
      const across2 = d.lines.find((line) => line.height === 1);
      const down2 = d.lines.find((line) => line.width === 1);
      const dc = centre(D);
      if (across2 && down2) {
        expect('the horizontal one leaves d at the middle of its left side and ends at the right of a', near(across2.left, A.right) && near(across2.right, D.left) && near(across2.top, dc.y, 1), { across2, A, D });
        expect('the vertical one leaves d at the middle of its top and ends at the bottom of a', near(down2.top, A.bottom) && near(down2.bottom, D.top) && near(down2.left, dc.x, 1), { down2, A, D });
        const upright2 = d.guides.find((g) => g.width <= 1.5);
        const flat2 = d.guides.find((g) => g.height <= 1.5);
        expect('one guide runs down the right edge of a to the horizontal segment', upright2 && near(upright2.left, A.right, 1) && near(upright2.top, A.bottom, 1) && near(upright2.bottom, dc.y, 1), { upright2, A });
        expect('the other runs along the bottom edge of a to the vertical segment', flat2 && near(flat2.top, A.bottom, 1) && near(flat2.left, A.right, 1) && near(flat2.right, dc.x, 1), { flat2, A });
      } else expect('both segments are there (the other way)', false, d.lines);

      // ---- a resize that starts takes them off, and the end of it does not bring them back ------------------------
      // (d is selected and a is hovered, with the distances drawn; a press with no move changes nothing in the story)
      const handleBox = await frame.locator('[data-se-handle="se"]').boundingBox();
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
      await page.waitForTimeout(200);
      d = await drawn();
      expect('(the pointer is on a handle of d, and the distances to a are still there)', d.labels.length === 2, d.labels);
      await page.mouse.down();
      await page.waitForTimeout(250);
      d = await drawn();
      expect('pressing a resize handle takes the distances off', d.labels.length === 0 && d.lines.length === 0, d);
      await page.mouse.up();
      await page.waitForTimeout(400);
      d = await drawn();
      expect('and when it ends they are not drawn again to the element that was pointed at before', d.labels.length === 0 && d.lines.length === 0, d);

      // ---- one inside the other: e in p -------------------------------------------------------------
      await pick('e');
      d = await at('p', { x: 250, y: 120 });
      out.data.insets = d;
      expect('e in p has the four insets 25, 155, 30 and 80', JSON.stringify(texts(d)) === '["155","25","30","80"]', texts(d));
      const E = await boxOf('e');
      const P = await boxOf('p');
      expect('as the browser\'s own boxes say', E.left - P.left === 25 && P.right - E.right === 155 && E.top - P.top === 30 && P.bottom - E.bottom === 80, { E, P });
      expect('four segments', d.lines.length === 4 && d.caps.length === 8, d);
      expect('the labels do not cover each other', disjoint(d.labels), d.labels);
      const ec = centre(E);
      const insetSegments = {
        25: { axis: 'x', from: P.left, to: E.left, at: ec.y },
        155: { axis: 'x', from: E.right, to: P.right, at: ec.y },
        30: { axis: 'y', from: P.top, to: E.top, at: ec.x },
        80: { axis: 'y', from: E.bottom, to: P.bottom, at: ec.x },
      };
      for (const [text, want] of Object.entries(insetSegments)) {
        const line = d.lines.find((l) => (want.axis === 'x' ? l.height === 1 && Math.round(l.width) === Number(text) : l.width === 1 && Math.round(l.height) === Number(text)));
        const label = d.labels.find((l) => l.text === text);
        const onIt = line && (want.axis === 'x' ? near(line.left, want.from) && near(line.right, want.to) && near(line.top, want.at, 1) : near(line.top, want.from) && near(line.bottom, want.to) && near(line.left, want.at, 1));
        const byIt = label && line && (want.axis === 'x' ? centre(label).x >= line.left && centre(label).x <= line.right : centre(label).y >= line.top && centre(label).y <= line.bottom);
        expect(`the ${text} inset is a segment between the right edges, with its label by it`, Boolean(onIt && byIt), { text, want, line, label });
      }
      const wide = d.lines.filter((line) => line.height === 1).map((line) => [Math.round(line.left), Math.round(line.right)]).sort((x, y) => x[0] - y[0]);
      expect('the two horizontal ones span the left and the right inset', JSON.stringify(wide) === JSON.stringify([[Math.round(P.left), Math.round(E.left)], [Math.round(E.right), Math.round(P.right)]]), wide);
      // The same pair from the other side: p selected, e hovered
      await pick('p');
      const flip = await at('e');
      expect('with p selected and e hovered, the same four', JSON.stringify(texts(flip)) === '["155","25","30","80"]', texts(flip));

      // ---- a fraction: f to g, 60.25 written 60.3 ---------------------------------------------------
      await pick('f');
      d = await at('g');
      out.data.fraction = d;
      const F = await boxOf('f');
      const G = await boxOf('g');
      expect('f to g is 60.25 px in the browser', Math.abs(G.left - F.right - 60.25) < 0.02, { F, G });
      expect('and is written 60.3', JSON.stringify(texts(d)) === '["60.3"]', texts(d));

      // ---- touching, flush, and sticking out ------------------------------------------------------------------------
      await pick('tz1');
      d = await at('tz2');
      out.data.touching = d;
      const Z1 = await boxOf('tz1');
      expect('two boxes that touch are 0 apart: the tick and its label', JSON.stringify(texts(d)) === '["0"]' && d.lines.length === 1 && d.lines[0].width === 0 && d.caps.length === 2 && near(d.lines[0].left, Z1.right), d);
      await pick('fc');
      d = await at('fp', { x: 80, y: 40 });
      out.data.flush = d;
      expect('a box flush with its container on the left has 0 there: 0, 10, 20 and 60', JSON.stringify(texts(d)) === '["0","10","20","60"]', texts(d));
      await pick('sc');
      d = await at('sp', { x: 80, y: 10 });
      expect('a box that sticks out of its container: nothing is measured', d.labels.length === 0 && d.lines.length === 0 && d.pills.length === 2, d);

      // ---- half a pixel: h to i, with the middle of the shared rows at 620.5 ------------------------------------------
      await pick('h');
      d = await at('i');
      out.data.half = d;
      expect('h to i is 40', JSON.stringify(texts(d)) === '["40"]', texts(d));
      expect('and its segment sits on a whole pixel row, not smeared over two', d.lines.length === 1 && Number.isInteger(d.lines[0].top) && d.lines[0].height === 1, d.lines);
      const H = await boxOf('h');
      expect('(the middle of the rows they share is at a half pixel, so the snap is what is tested)', Math.abs(((H.top + H.bottom) / 2) % 1) === 0.5, H);

      // ---- a transform: d to t counts as it looks ---------------------------------------------------
      await pick('d');
      d = await at('t');
      out.data.transform = d;
      const T = await boxOf('t');
      const Dd = await boxOf('d');
      expect('d to t is the distance of what is drawn, 100 (the layout says 70)', JSON.stringify(texts(d)) === '["100"]' && near(T.left - Dd.right, 100, 0.01), { texts: texts(d), T, Dd });

      // ---- nothing to measure ----------------------------------------------------------------------
      await pick('b');
      d = await at('c', { x: 20, y: 20 });
      expect('b and c cross: nothing is drawn', d.labels.length === 0 && d.lines.length === 0, d);
      expect('the size label and the name label are back', d.pills.length === 2, d.pills);
      const Bb = await boxOf('b');
      // b was selected while distances (d to t) were drawn and the size label was hidden: it must still be centered under b
      expect('the size label is centered under the selected box, though it was selected while it was hidden', d.size && near(centre(d.size).x, centre(Bb).x, 1) && near(d.size.top, Bb.bottom + 8, 1), { size: d.size, Bb });
      await pick('a');
      d = await at('a');
      expect('a box over itself: nothing', d.labels.length === 0 && d.lines.length === 0, d);

      // ---- the preview scaled from outside: the numbers are the page's CSS px, not screen px ---------------------------
      // (Storybook's own zoom tool is not in this toolbar, so the iframe is scaled from the manager the way a zoom would.
      // This guards against measuring in the manager's coordinates; it does not test a zoom inside the page itself)
      await pick('a');
      await page.evaluate(() => {
        const iframe = document.getElementById('storybook-preview-iframe');
        iframe.style.transformOrigin = '0 0';
        iframe.style.transform = 'scale(0.5)';
      });
      await page.waitForTimeout(300);
      d = await at('b');
      expect('with the preview scaled to half, a to b is still 50 (CSS px of the page)', JSON.stringify(texts(d)) === '["50"]' && d.lines.length === 1 && d.lines[0].width === 50, { texts: texts(d), lines: d.lines });
      await page.evaluate(() => {
        document.getElementById('storybook-preview-iframe').style.transform = '';
      });
      await page.waitForTimeout(300);

      // ---- the pointer leaves the page --------------------------------------------------------------
      d = await at('b');
      expect('(a to b is drawn again)', JSON.stringify(texts(d)) === '["50"]', texts(d));
      await page.mouse.move(60, 400);
      await page.waitForTimeout(300);
      d = await drawn();
      expect('with the pointer out of the page, nothing is drawn and the size label is back', d.labels.length === 0 && d.lines.length === 0 && d.pills.length === 1, d);

      // ---- what a forged message does ----------------------------------------------------------------
      const send = (payload) =>
        page.evaluate((p) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/set-redlines', p), payload);
      d = await at('b');
      expect('(drawn)', d.labels.length === 1, d);
      for (const forged of [{ enabled: false }, { enabled: 'true' }, { enabled: 1 }, {}, null, 'on', { enabled: ['true'] }]) {
        await send({ enabled: false });
        await page.waitForTimeout(150);
        d = await drawn();
        expect(`off: ${JSON.stringify(forged)} starts from nothing drawn`, d.labels.length === 0, d.labels);
        await send(forged);
        await frame.locator('#rl-c').hover({ force: true, position: { x: 140, y: 30 } });
        await frame.locator('#rl-b').hover({ force: true });
        await page.waitForTimeout(200);
        d = await drawn();
        expect(`a message that says ${JSON.stringify(forged)} does not turn it on`, d.labels.length === 0 && d.lines.length === 0, d);
      }
      await send({ enabled: true });
      await frame.locator('#rl-c').hover({ force: true, position: { x: 140, y: 30 } });
      await frame.locator('#rl-b').hover({ force: true });
      await page.waitForTimeout(200);
      d = await drawn();
      expect('true does', d.labels.length === 1, d);

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (e) {
    out.failed.push(`threw: ${String(e).slice(0, 500)}`);
  }
  return out;
}
