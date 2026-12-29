// embedStory and webComponents on the shadcn/ui example (port 6008, both features are on there).
// Needs the fixtures e2e/fixtures/ShadcnChipTemp.stories.tsx and ShadcnPageTemp.stories.tsx copied
// into examples/shadcn-ui/src/screens/ (and deleted after; wait ~10 s after the copy). Writes no
// file: the edits stay drafts.
//
// The page has three nodes: an embed of the example's own `shadcn/Card` story with the prop
// `size: 'sm'`, a custom element (a chip with a shadow root, which reads the theme's custom
// properties) and a component node of `shadcn/Button`. What is checked:
//   1. The page as saved: the stamps, no placeholder, the embedded card is what the story's own
//      render makes (the same text, size, colors and radius as `shadcn-card--small` opened on its
//      own), the chip is made with its shadow root and its label, and the colors of the chip and
//      of the button are the ones that the theme's custom properties give (read by a probe)
//   2. The theme: the dark theme changes the card, the chip (through its shadow root) and the
//      button to the colors of the dark properties, and not a pixel of it is a copy of the light ones
//   3. Layers and selection: the layers say which node is an embed and which an element, a click on
//      the canvas selects the node, and the panel shows the props of the node
//   4. Props: a prop set in the panel reaches the element (the attribute and what the chip did with
//      it), the embed (the card's `size`) and the component (the button's `variant`); Undo gives
//      the old one back; the draft holds the node's props
//   5. A class on an embed (Tailwind's `bg-muted`) is the color that the property gives, and is an
//      edit of the node in the draft
//   6. Contrast reads the texts of the light DOM (the card and the button) and not the one inside
//      the chip's shadow root, which the check says it does not enter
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
      const base = 'http://127.0.0.1:6008/';
      const HOST = 'screens-shadcnpagetemp--host';
      const drafts = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const find = (list, id) => {
        for (const n of list ?? []) {
          if (n.id === id) return n;
          const inside = find(n.children, id);
          if (inside) return inside;
        }
        return undefined;
      };
      const draftNode = async (id) => find((await drafts())?.[HOST]?.design?.nodes, id);
      const open = async () => {
        await page.goto(`${base}?path=/story/${HOST}`, { timeout: 60000 });
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await frame.locator('#storybook-root se-chip').waitFor({ state: 'attached', timeout: 60000 });
        await frame.locator('#storybook-root [data-slot="card"]').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(500);
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const setTheme = async (theme) => {
        await page.evaluate(
          (t) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { theme: t } }),
          theme,
        );
        await page.waitForTimeout(1500);
      };
      const layers = () => panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem');
      const selectLayer = async (label) => {
        await layers().filter({ hasText: label }).first().getByRole('button').first().click();
        await page.waitForTimeout(700);
      };
      // What the page looks like, and what the theme's own properties compute to (a probe element
      // that reads them directly is the reference, so the chip is held against the property and
      // not against a number written here)
      const look = () =>
        frame.locator('body').evaluate((body) => {
          const root = document.querySelector('#storybook-root');
          const q = (selector) => root.querySelector(selector);
          const probe = (css, read) => {
            const p = document.createElement('div');
            p.style.cssText = `position:fixed;left:0;top:0;${css}`;
            body.append(p);
            const value = read(getComputedStyle(p));
            p.remove();
            return value;
          };
          const bg = (variable) => probe(`background-color:var(${variable})`, (c) => c.backgroundColor);
          const color = (variable) => probe(`color:var(${variable})`, (c) => c.color);
          const chip = q('se-chip');
          const inChip = chip?.shadowRoot?.querySelector('.chip');
          const card = q('[data-slot="card"]');
          const button = q('[data-se-node="n4"]');
          return {
            dark: document.documentElement.classList.contains('dark'),
            stamps: [...root.querySelectorAll('[data-se-node]')].map(
              (e) => `${e.getAttribute('data-se-node')}:${e.localName}`,
            ),
            placeholders: [...root.querySelectorAll('[data-se-placeholder]')].map((e) => e.textContent),
            card: card && {
              size: card.getAttribute('data-size'),
              text: card.textContent,
              background: getComputedStyle(card).backgroundColor,
              radius: getComputedStyle(card).borderTopLeftRadius,
              fontSize: getComputedStyle(card).fontSize,
              width: card.getBoundingClientRect().width,
              height: card.getBoundingClientRect().height,
            },
            chip: chip && {
              shadow: chip.shadowRoot !== null,
              label: chip.shadowRoot?.querySelector('.label')?.textContent,
              attribute: chip.getAttribute('label'),
              background: inChip && getComputedStyle(inChip).backgroundColor,
              color: inChip && getComputedStyle(inChip).color,
              radius: inChip && getComputedStyle(inChip).borderTopLeftRadius,
            },
            button: button && {
              text: button.textContent,
              variant: button.getAttribute('data-variant'),
              color: getComputedStyle(button).color,
            },
            ref: {
              primary: bg('--primary'),
              primaryForeground: color('--primary-foreground'),
              radius: probe('border-top-left-radius:var(--radius)', (c) => c.borderTopLeftRadius),
              destructive: color('--destructive'),
              card: bg('--card'),
              muted: bg('--muted'),
            },
          };
        });

      await page.setViewportSize({ width: 1440, height: 1000 });

      // ---- 1. The page as saved ---------------------------------------------------------------------
      await open();
      const light = await look();
      out.data.light = light;
      expect(
        'each node has its stamp, an embed and a component on their first element, the element on itself',
        light.stamps.join() === 'n1:div,n2:div,n3:se-chip,n4:button',
        light.stamps,
      );
      expect('no placeholder: the story, the element and the component were all found', light.placeholders.length === 0, light.placeholders);
      expect(
        'the embedded card is the story\'s own render, with the node\'s prop',
        light.card.size === 'sm' &&
          /Project settings/.test(light.card.text) &&
          /Rename the project or change who can see it\./.test(light.card.text) &&
          /Only members of the workspace can open this project\./.test(light.card.text) &&
          /Save/.test(light.card.text),
        light.card,
      );
      // The same card as the story draws it when it is opened on its own
      const own = await page.context().newPage();
      await own.goto(`${base}iframe.html?id=shadcn-card--small&viewMode=story`, { timeout: 60000 });
      await own.locator('#storybook-root [data-slot="card"]').waitFor({ timeout: 60000 });
      await own.waitForTimeout(1500);
      const ownCard = await own.locator('#storybook-root [data-slot="card"]').evaluate((card) => ({
        size: card.getAttribute('data-size'),
        text: card.textContent,
        background: getComputedStyle(card).backgroundColor,
        radius: getComputedStyle(card).borderTopLeftRadius,
        fontSize: getComputedStyle(card).fontSize,
        width: card.getBoundingClientRect().width,
        height: card.getBoundingClientRect().height,
      }));
      await own.close();
      out.data.ownCard = ownCard;
      expect(
        'and it looks like the story opened on its own: the same text, size, colors, radius and box',
        JSON.stringify(light.card) === JSON.stringify(ownCard),
        { onPage: light.card, own: ownCard },
      );
      expect('Tailwind\'s classes reach the embed: the radius is a rounded-xl and the card is not transparent', light.card.radius !== '0px' && light.card.background !== 'rgba(0, 0, 0, 0)', light.card);
      expect(
        'the chip has its shadow root, the label of the node, and the attribute',
        light.chip.shadow && light.chip.label === 'Beta' && light.chip.attribute === 'Beta',
        light.chip,
      );
      expect(
        'the chip\'s colors and radius are the theme\'s properties, through the shadow root',
        light.chip.background === light.ref.primary &&
          light.chip.color === light.ref.primaryForeground &&
          light.chip.radius === light.ref.radius &&
          light.chip.background !== 'rgba(0, 0, 0, 0)',
        { chip: light.chip, ref: light.ref },
      );
      expect(
        'the button is the component with its props: the variant, and the text color of --destructive',
        light.button.text === 'Delete' && light.button.variant === 'destructive' && light.button.color === light.ref.destructive,
        { button: light.button, ref: light.ref.destructive },
      );

      // ---- 2. The theme ---------------------------------------------------------------------------------
      await setTheme('dark');
      const dark = await look();
      out.data.dark = { dark: dark.dark, card: dark.card.background, chip: dark.chip.background, button: dark.button.color };
      expect('the dark theme is on the page', dark.dark === true && light.dark === false, { light: light.dark, dark: dark.dark });
      expect(
        'the card is the dark card color, and not the light one',
        dark.card.background === dark.ref.card && dark.card.background !== light.card.background,
        { dark: dark.card.background, ref: dark.ref.card, light: light.card.background },
      );
      expect(
        'the chip follows through its shadow root: the dark --primary and --primary-foreground',
        dark.chip.background === dark.ref.primary &&
          dark.chip.color === dark.ref.primaryForeground &&
          dark.chip.background !== light.chip.background &&
          dark.chip.color !== light.chip.color,
        { dark: dark.chip, ref: dark.ref, light: light.chip },
      );
      expect(
        'the button text is the dark --destructive',
        dark.button.color === dark.ref.destructive && dark.button.color !== light.button.color,
        { dark: dark.button.color, ref: dark.ref.destructive, light: light.button.color },
      );
      await setTheme('light');
      expect('and the light theme gives the first look back', JSON.stringify((await look()).chip) === JSON.stringify(light.chip));

      // ---- 3. Layers and selection ------------------------------------------------------------------------
      await editMode(true);
      const items = await layers().allInnerTexts();
      out.data.layers = items;
      expect(
        'the layers name the page, the embed, the element and the component, and say which is which',
        items.length === 4 &&
          /^Page\s+element/.test(items[0]) &&
          /^Project card\s+embed/.test(items[1]) &&
          /^Chip\s+element/.test(items[2]) &&
          /^Button\b/.test(items[3]) &&
          !/embed|element/.test(items[3].split('\n')[0]),
        items,
      );
      const fieldsOf = () => panel.locator('[aria-label^="Prop "]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      await frame.locator('se-chip').click();
      await page.waitForTimeout(800);
      expect('a click on the chip selects it, and the panel has its props', (await fieldsOf()).join() === 'Prop label', await fieldsOf());
      await frame.locator('[data-slot="card"] [data-slot="card-content"]').click();
      await page.waitForTimeout(800);
      const afterCard = await fieldsOf();
      out.data.afterCard = afterCard;
      expect('a click on the card selects the embed, and the panel has the story\'s own props', afterCard.join() === 'Prop size', afterCard);
      await frame.locator('[data-se-node="n4"]').click();
      await page.waitForTimeout(800);
      const afterButton = await fieldsOf();
      expect('a click on the button selects it, and the panel has the props of the component', afterButton.includes('Prop variant') && afterButton.includes('Prop disabled'), afterButton);

      // ---- 4. Props -------------------------------------------------------------------------------------------------
      await selectLayer('Chip');
      const label = panel.getByRole('textbox', { name: 'Prop label' });
      expect('the field holds the node\'s prop', (await label.inputValue()) === 'Beta');
      await label.fill('Stable');
      await label.press('Enter');
      await page.waitForTimeout(800);
      const afterLabel = (await look()).chip;
      expect('a prop set in the panel reaches the element: the attribute and what the chip did with it', afterLabel.attribute === 'Stable' && afterLabel.label === 'Stable', afterLabel);
      expect('the draft holds it, on a node that is still an element', (await draftNode('n3'))?.props?.label === 'Stable' && (await draftNode('n3')).element === true, await draftNode('n3'));
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      expect('Undo gives the old label back', (await look()).chip.label === 'Beta');

      await selectLayer('Project card');
      const size = panel.getByRole('combobox', { name: 'Prop size' });
      expect('the select holds the node\'s prop (sm)', (await size.evaluate((e) => e.options[e.selectedIndex].text)) === 'sm');
      await size.selectOption({ label: 'default' });
      await page.waitForTimeout(900);
      const defaultCard = (await look()).card;
      expect(
        'a prop set on an embed reaches the story\'s render: the default card has more space around its text',
        defaultCard.size === 'default' && defaultCard.height > light.card.height,
        { before: light.card.height, after: defaultCard.height, size: defaultCard.size },
      );
      expect('the draft holds it', (await draftNode('n2'))?.props?.size === 'default', await draftNode('n2'));
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      const backCard = (await look()).card;
      expect('Undo gives the small card back, to the pixel', backCard.size === 'sm' && backCard.height === light.card.height, { size: backCard.size, height: backCard.height });

      await selectLayer('Button');
      const variant = panel.getByRole('combobox', { name: 'Prop variant' });
      await variant.selectOption({ label: 'outline' });
      await page.waitForTimeout(900);
      const outline = (await look()).button;
      expect(
        'a prop set on the component reaches it: variant outline, and no longer the color of --destructive',
        outline.variant === 'outline' && outline.color !== light.button.color,
        { before: light.button, after: outline },
      );
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      expect('Undo gives the destructive button back', (await look()).button.variant === 'destructive');

      // ---- 5. A class on an embed --------------------------------------------------------------------------------------
      await selectLayer('Project card');
      await panel.getByRole('button', { name: 'Add a class' }).click();
      await page.getByRole('textbox', { name: 'Search classes' }).fill('bg-muted');
      await page.waitForTimeout(400);
      await page.getByRole('option', { name: /^bg-muted\b/ }).first().click();
      await page.waitForTimeout(900);
      const muted = await look();
      out.data.muted = { card: muted.card.background, ref: muted.ref.muted, before: light.card.background };
      expect(
        'a class added to the embed gives the color of the property: bg-muted is --muted, and it was not the card color',
        muted.card.background === muted.ref.muted && muted.card.background !== light.card.background,
        { card: muted.card.background, muted: muted.ref.muted, before: light.card.background },
      );
      const overrides = (await drafts())?.[HOST]?.overrides ?? [];
      expect(
        'the draft holds the class, as an edit of the embed\'s node',
        overrides.length === 1 && overrides[0].selector === '[data-se-node="n2"]' && overrides[0].classes?.add?.join() === 'bg-muted',
        overrides,
      );
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      expect('Undo takes the class off', (await look()).card.background === light.card.background);
      await editMode(false);

      // ---- 6. Contrast: the light DOM is read, a shadow root is not entered ------------------------
      const counted = await frame.locator('#storybook-root').evaluate((root) => {
        let n = 0;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) if (t.data.trim()) n++;
        return { light: n, inShadow: root.querySelector('se-chip').shadowRoot.querySelector('.label').textContent.trim().length > 0 };
      });
      await panel.getByRole('button', { name: /^Check (contrast|again)/ }).first().click();
      await page.waitForTimeout(2500);
      const summary = (await panel.getByLabel('Summary').innerText()).trim();
      out.data.contrast = { summary, counted };
      expect(
        'contrast counts the texts of the light DOM (the card and the button), and the text in the chip\'s shadow root is a text that exists and is not one of them',
        counted.inShadow && new RegExp(`^${counted.light} texts at AA:`).test(summary),
        { summary, counted },
      );

      expect('no console error', errors.length === 0, errors.slice(0, 3));
    })();
  } catch (e) {
    out.failed.push(`threw: ${String(e.message).split('\n')[0].slice(0, 200)}`);
  }
  out.ok = out.failed.length === 0;
  return out;
}
