// shadcn/ui example (the third example), part 4: a copy as styled HTML of a page whose CSS reset makes
// a button, a field and a select take the color, font and letter spacing of what they are in, takes
// the markers off the lists and makes a `mark` inherit its color. Those tags have rules of their own
// in the browser (a button's text is black, a nested list has circles), so a copy that leaves out a
// value because the parent has it shows the browser's value in a page that has no reset. Needs
// e2e/fixtures/ShadcnReset.stories.tsx copied into examples/shadcn-ui/src/screens/ (and deleted
// after) and the dev server of `examples/shadcn-ui` on port 6008, started after the copy (Tailwind
// writes the classes of a file that was there when the server started, and the page's reset is
// what the flow is about). Writes no file.
//
// The oracle shares no code with the feature: for every element of the canvas, the computed values
// of the properties below are read; the copy is put in a blank page and the same values are read
// from it, element by element, in the same order.
async (page) => {
  const out = { failed: [], data: {} };
  let context;
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      context = await page.context().browser().newContext({
        viewport: { width: 1600, height: 1100 },
        deviceScaleFactor: 1,
      });
      // (WebKit has no such permission names, and nothing here reads the clipboard)
      if (page.context().browser().browserType().name() === 'chromium') {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: 'http://127.0.0.1:6008',
        });
      }
      const chromium = page.context().browser().browserType().name() === 'chromium';
      const p = await context.newPage();
      const errors = [];
      p.on('console', (m) => {
        if (m.type() === 'error' && !/favicon\.ico/.test(m.location().url ?? ''))
          errors.push(m.text().slice(0, 200));
      });
      p.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = p.frameLocator('#storybook-preview-iframe');
      const panel = p.getByRole('tabpanel', { name: 'Story Editor' });
      await p.goto('http://127.0.0.1:6008/?path=/story/screens-resettemp--default', { timeout: 60000 });
      await p.evaluate(() => sessionStorage.clear());
      await p.reload();
      await frame.locator('#storybook-root button').first().waitFor({ timeout: 60000 });
      await p.waitForTimeout(2500);
      const tab = p.getByRole('tab', { name: 'Story Editor' });
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await p.waitForTimeout(800);

      // What each element has, as the browser computed it: the properties that a reset decides (the border's width, not its style: a border of no width has no look, and the copy leaves its style out)
      const looks = () => {
        const names = ['color', 'letter-spacing', 'word-spacing', 'text-transform', 'text-indent', 'text-shadow', 'line-height', 'font-size', 'font-weight', 'font-family', 'list-style-type', 'border-top-width', 'white-space', 'direction', 'text-align', 'border-collapse', 'border-top-style', 'outline-width', 'outline-style', 'column-rule-width', 'column-rule-style', 'text-underline-offset'];
        const root = document.querySelector('#storybook-root') ?? document.body.firstElementChild;
        return [...root.querySelectorAll('*')].map((e) => {
          const s = getComputedStyle(e);
          const text = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('').slice(0, 24);
          const values = Object.fromEntries(names.map((n) => [n, s.getPropertyValue(n)]));
          // A border of no width has no look, and the copy leaves out its style and color (only `hidden`, which takes the place of the borders next to it in a collapsed table, is kept)
          // (an outline or a column rule of no width is written as it is: their width is 3px when they have no style, so they are not the border's case)
          if (values['border-top-width'] === '0px' && values['border-top-style'] !== 'hidden') values['border-top-style'] = '(none)';
          // The border widths the layout used (what a collapsed table decides), independent of the font
          if (/^(table|td|th)$/.test(e.localName)) values['used-border'] = `${e.offsetWidth - e.clientWidth}x${e.offsetHeight - e.clientHeight}`;
          // A formula: how it is laid out (the attributes that lay one out, `display` among them, are kept in the copy)
          if (e.namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
            values['math-style'] = s.getPropertyValue('math-style');
            values['math-depth'] = s.getPropertyValue('math-depth');
            values.display = s.getPropertyValue('display');
            const box = e.getBoundingClientRect();
            values.box = `${Math.round(box.width)}x${Math.round(box.height)}`;
          }
          return { tag: e.localName, text, values };
        });
      };

      await panel.getByRole('button', { name: 'Copy as styled HTML' }).click();
      const area = panel.getByLabel('Exported text');
      await area.waitFor({ timeout: 30000 });
      await p.waitForTimeout(300);
      const rich = await area.inputValue();
      const status = await panel.getByText(/^(Copied the styled HTML|Select the text below)/).first().textContent();
      expect('the status says it was copied', status === 'Copied the styled HTML', status);
      out.data.richChars = rich.length;
      out.data.formula = (/<math[\s\S]*?<\/math>/.exec(rich) ?? [''])[0].slice(0, 700);

      const original = await frame.locator('#storybook-root').evaluate(looks);
      const rootBox = await frame.locator('#storybook-root').evaluate((e) => { const r = e.getBoundingClientRect(); return { w: Math.ceil(r.width), h: Math.ceil(r.height) }; });
      const blank = await context.newPage();
      await blank.setViewportSize({ width: rootBox.w, height: rootBox.h });
      await blank.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">${rich}</body></html>`);
      await blank.waitForTimeout(400);
      const copy = await blank.evaluate(looks);
      expect('the copy has as many elements as the canvas', copy.length === original.length && original.length > 15, [original.length, copy.length]);

      // The comparison can see a difference: the canvas has values that a blank page does not give
      // these tags. (Read from the canvas, not from the copy.)
      const find = (list, tag, text) => list.find((e) => e.tag === tag && (text === undefined || e.text.startsWith(text)));
      const parentColor = find(original, 'p').values.color;
      const spacing = find(original, 'p').values['letter-spacing'];
      expect('(the canvas: a button has its parent\'s color)', find(original, 'button').values.color === parentColor && parentColor !== 'rgb(0, 0, 0)', [find(original, 'button').values.color, parentColor]);
      expect('(the canvas: a button, a field and a select have their parent\'s letter spacing)', ['button', 'input', 'select', 'textarea'].every((t) => find(original, t).values['letter-spacing'] === spacing) && spacing !== 'normal', spacing);
      expect('(the canvas: a mark has its parent\'s color)', find(original, 'mark').values.color === parentColor, find(original, 'mark').values.color);
      expect('(the canvas: the lists have no marker, nested or not)', original.filter((e) => /^(ul|ol|menu|dir)$/.test(e.tag)).every((e) => e.values['list-style-type'] === 'none') && original.filter((e) => e.tag === 'ul').length === 4 && original.filter((e) => e.tag === 'ol').length === 2 && original.filter((e) => e.tag === 'menu').length === 1 && original.filter((e) => e.tag === 'dir').length === 1, original.filter((e) => /^(ul|ol|menu|dir)$/.test(e.tag)).map((e) => e.tag + ':' + e.values['list-style-type']));

      // Each tag of the contrived part has taken what it is in (its own rules in the browser would give another value)
      const indent = find(original, 'table').values['text-indent'];
      expect('(the canvas: a table has its parent\'s indent and borders collapsed)', indent !== '0px' && find(original, 'td', 'A cell').values['text-indent'] === indent && find(original, 'table').values['border-collapse'] === 'collapse', [indent, find(original, 'table').values['border-collapse']]);
      expect('(the canvas: an optgroup has the white space of the select it is in, which the select\'s own rules decide)', find(original, 'optgroup').values['white-space'] === 'pre' && find(original, 'select').values['white-space'] === 'pre', find(original, 'optgroup').values['white-space']);
      expect('(the canvas: a dialog has its parent\'s color)', find(original, 'dialog').values.color === parentColor && parentColor !== 'rgb(0, 0, 0)', [find(original, 'dialog').values.color, parentColor]);
      expect('(the canvas: a bdi has its parent\'s direction)', find(original, 'bdi').values.direction === 'rtl', find(original, 'bdi').values.direction);
      // (WebKit reads `start` for the marquee's alignment, and `3px` for the underline offset of an SVG text, where Chromium reads
      // what the page says and `auto`: in WebKit those two places do not have the difference that these two lines look for)
      if (chromium) expect('(the canvas: a marquee has its parent\'s alignment)', find(original, 'marquee').values['text-align'] === 'right', find(original, 'marquee').values['text-align']);
      else out.data.webkitReads = { marquee: find(original, 'marquee').values['text-align'], svgText: find(original, 'text', 'x').values['text-underline-offset'] };
      expect('(the canvas: an rt has its parent\'s line height and alignment)', find(original, 'rt').values['line-height'] === '33px' && find(original, 'rt').values['text-align'] === 'right', [find(original, 'rt').values['line-height'], find(original, 'rt').values['text-align']]);
      expect('(the canvas: a ruby has its parent\'s indent)', find(original, 'ruby').values['text-indent'] === indent, find(original, 'ruby').values['text-indent']);
      expect('(the canvas: a cell has a hidden border next to a solid one, and the layout used less than a border for the solid one\'s edge)', find(original, 'td', 'Hidden').values['border-top-style'] === 'hidden' && find(original, 'td', 'Left').values['border-top-style'] === 'solid', [find(original, 'td', 'Hidden').values['border-top-style'], find(original, 'td', 'Left').values['border-top-style']]);

      const letter = find(original, 'math').values['letter-spacing'];
      expect('(the canvas: a formula has its parent\'s letter spacing, line height and direction)', letter === spacing && find(original, 'math').values['line-height'] === '33px' && find(original, 'math').values.direction === 'rtl', [letter, find(original, 'math').values['line-height'], find(original, 'math').values.direction]);
      if (chromium) expect('(the canvas: an SVG text reads `auto` for the underline offset whatever the page says, where the parent has 3px)', find(original, 'text', 'x').values['text-underline-offset'] === 'auto' && find(original, 'table').values['text-underline-offset'] === '3px', [find(original, 'text', 'x').values['text-underline-offset'], find(original, 'table').values['text-underline-offset']]);
      const noOutline = find(original, 'div', 'No outline').values;
      expect('(the canvas: an outline and a column rule of no width have a style that is not none)', noOutline['outline-width'] === '0px' && noOutline['outline-style'] === 'solid' && original.some((e) => e.values['column-rule-width'] === '0px' && e.values['column-rule-style'] === 'solid'), [noOutline['outline-width'], noOutline['outline-style']]);

      // A formula is made in its own namespace in the copy, so that its tags' own display is not written (as `display:block math` on a tag that an HTML element of that name would not have)
      const formula = String(out.data.formula);
      expect('the formula is copied as a MathML element: no `display` written for its own tags', formula.startsWith('<math') && !/display:/.test(formula), formula.slice(0, 200));

      // The comparison itself
      const round = (v) => String(v).replace(/-?\d+\.\d+/g, (n) => String(Math.round(parseFloat(n) * 100) / 100));
      const differences = [];
      original.forEach((entry, i) => {
        const other = copy[i];
        if (!other || other.tag !== entry.tag) {
          differences.push(`${entry.tag} #${i} is ${other?.tag} in the copy`);
          return;
        }
        for (const [name, value] of Object.entries(entry.values)) {
          // The web font is used by name and a copy is set in another face where it is not loaded
          // (the family is still written, and is the same string)
          // (WebKit reads 19.999994px for a line height of 20px, in the canvas and in the copy alike: a value is compared to two decimals there)
          if (!chromium) { if (round(other.values[name]) !== round(value)) differences.push(`${entry.tag}|${entry.text}|${name}|${value}|${other.values[name]}`); continue; }
          if (other.values[name] !== value) differences.push(`${entry.tag}|${entry.text}|${name}|${value}|${other.values[name]}`);
        }
      });
      out.data.differences = differences.slice(0, 12);
      expect('every element has the computed values the canvas has (text, spacing, font, case, indent, shadow, marker, white space, direction, alignment, borders, outline, column rule)', differences.length === 0, differences.slice(0, 8));
      await blank.close();

      out.errors = errors;
      expect('no console errors', errors.length === 0, errors);
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  } finally {
    await context?.close().catch(() => {});
  }
  return out;
}
