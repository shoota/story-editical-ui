// embedStory, part 1: what an embedded story shows on a design page, and what can be done to it.
// Radix Themes example (port 6007, the feature is on there). Needs the fixtures
// e2e/fixtures/EmbedTemp.stories.tsx and EmbedNoComponent.stories.tsx copied into
// examples/radix-themes/src/screens/ (and deleted after). Writes nothing: edits stay drafts.
//
// The fixture's stories are made so that "the story's own render" and "the story's component" look
// different for the same args: Compose renders <section class="emb-render"> with a counter (a
// hook), the component of its meta (Box) renders <div class="emb-component">.
async (page) => {
  const out = { failed: [] };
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
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const HOST = 'screens-embedtemp--host';
      const drafts = () =>
        page.evaluate(() => JSON.parse(sessionStorage.getItem('story-editor:drafts') ?? 'null'));
      const editorTab = async () => {
        const tab = page.getByRole('tab', { name: 'Story Editor' });
        if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
        await page.waitForTimeout(400);
      };
      const open = async (story, ready) => {
        await page.goto(`${base}${story}`, { timeout: 60000 });
        await frame.locator(ready).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2000);
        await editorTab();
      };
      const editMode = async (on) => {
        if (((await tool.getAttribute('aria-pressed')) === 'true') !== on) await tool.click();
        await page.waitForTimeout(500);
      };
      const layer = (label) =>
        panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem').filter({ hasText: label });
      const selectLayer = async (label) => {
        await layer(label).first().getByRole('button').first().click();
        await page.waitForTimeout(700);
      };
      const insert = async (filter, name, embed) => {
        await panel.getByRole('textbox', { name: 'Filter components' }).fill(filter);
        const box = panel.getByRole('checkbox', { name: /Embed the story as it renders/ });
        if ((await box.count()) > 0 && (await box.isChecked()) !== embed) await box.click();
        await panel.getByRole('button', { name: `+ ${name}`, exact: true }).click();
        await page.waitForTimeout(900);
      };
      const snapshot = () =>
        frame.locator('#storybook-root').evaluate((root) => {
          const text = (selector) => [...root.querySelectorAll(selector)].map((e) => e.textContent);
          return {
            stamps: [...root.querySelectorAll('[data-se-node]')].map(
              (e) => `${e.getAttribute('data-se-node')}:${e.localName}`,
            ),
            titles: text('.emb-title'),
            counts: text('.emb-count'),
            components: text('.emb-component'),
            placeholders: [...root.querySelectorAll('[data-se-placeholder]')].map((e) => e.textContent),
          };
        });

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());

      // (1) The saved page: the embed is what the story's own render makes, not its component
      await open(HOST, '#storybook-root .emb-render');
      out.page = await frame.locator('#storybook-root').evaluate((root) => {
        const page = root.querySelector('[data-se-node="n1"]');
        return [...page.children].map((c) => c.localName + (c.className ? `.${c.className}` : ''));
      });
      expect(
        'the page is one div with a component, two embeds and a paragraph, and no wrapper',
        out.page.join() === 'div.emb-component,section.emb-render,section.emb-render,p',
        out.page,
      );
      out.first = await snapshot();
      expect('each node has its stamp, the embeds on their first element', out.first.stamps.join() === 'n1:div,n2:div,n3:section,n6:section,n4:p', out.first.stamps);
      expect('the embedded story renders its own markup, not its component', out.first.components.join('|') === 'component as a component', out.first.components);
      expect('props over the story\'s own args, and the story\'s own where no prop is set', out.first.titles.join('|') === 'On the page|From the host arg' && out.first.counts.join('|') === 'count 5|count 2', out.first);
      expect('no placeholder', out.first.placeholders.length === 0, out.first.placeholders);
      // The story's own hooks run (a counter), one state for each embed
      await frame.locator('.emb-count').first().click();
      await frame.locator('.emb-count').first().click();
      out.afterClicks = (await snapshot()).counts;
      expect('a hook in the story\'s render works, per embed', out.afterClicks.join('|') === 'count 7|count 2', out.afterClicks);

      // (2) The layers and the props inspector: an embed is a node like the others
      await editMode(true);
      out.layers = await panel.getByRole('tree', { name: 'Page layers' }).getByRole('treeitem').allInnerTexts();
      expect('the layers say which nodes are embeds', out.layers.some((t) => /^Composed\s+embed/.test(t)) && out.layers.some((t) => /^Bound\s+embed/.test(t)) && out.layers.some((t) => /^Box\n/.test(t)), out.layers);
      await selectLayer('Composed');
      const title = panel.getByRole('textbox', { name: 'Prop title' });
      const start = panel.getByRole('spinbutton', { name: 'Prop start' });
      await title.waitFor({ timeout: 10000 });
      out.fields = { title: await title.inputValue(), start: await start.inputValue() };
      expect('the fields hold the node\'s props', out.fields.title === 'On the page' && out.fields.start === '5', out.fields);
      await title.fill('Changed title');
      await title.press('Enter');
      await page.waitForTimeout(800);
      out.edited = await snapshot();
      expect('a prop set in the panel reaches the story\'s render', out.edited.titles[0] === 'Changed title', out.edited.titles);
      let draft = (await drafts())?.[HOST];
      const n3 = () => draft.design.nodes[0].children.find((n) => n.id === 'n3');
      expect('the draft node is still an embed with its props', n3().embed === true && n3().props.title === 'Changed title' && n3().props.start === 5 && !n3().children, n3());
      await start.fill('');
      await start.press('Enter');
      await page.waitForTimeout(800);
      draft = (await drafts())?.[HOST];
      expect('a prop taken off is gone from the draft node', n3().props.start === undefined && n3().props.title === 'Changed title', n3());
      // The counter of the story keeps its state while the page is up, so the story's own `start`
      // (2) shows after the page is opened again with the draft
      await open(HOST, '#storybook-root .emb-render');
      out.afterClear = (await snapshot()).counts;
      expect('a prop taken off falls back to the story\'s own arg', out.afterClear.join('|') === 'count 2|count 2', out.afterClear);
      await editMode(true);

      // (3) An element inside an embed: selected by its path from the node, edited, and it follows
      // the node when a sibling moves
      await frame.locator('[data-se-node="n3"] .emb-title').click();
      await page.waitForTimeout(800);
      await panel.getByRole('button', { name: 'marginLeft: choose a token', exact: true }).click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('--space-3');
      await page.getByRole('option', { name: /--space-3/ }).click();
      await page.waitForTimeout(700);
      draft = (await drafts())?.[HOST];
      out.override = draft.overrides.map((o) => ({ selector: o.selector, style: o.style }));
      expect('the edit inside the embed is anchored to its node', out.override.length === 1 && out.override[0].selector.startsWith('[data-se-node="n3"] > ') && /var\(--space-3\)/.test(JSON.stringify(out.override[0].style)), out.override);
      out.margin = await frame.locator('[data-se-node="n3"] .emb-title').evaluate((e) => getComputedStyle(e).marginLeft);
      expect('and applied', out.margin === '12px', out.margin);
      await selectLayer('Composed');
      await panel.getByRole('button', { name: 'Move Composed up' }).click();
      await page.waitForTimeout(800);
      out.order = await frame.locator('#storybook-root [data-se-node="n1"]').evaluate((e) => [...e.children].map((c) => c.getAttribute('data-se-node')));
      out.marginAfterMove = await frame.locator('[data-se-node="n3"] .emb-title').evaluate((e) => getComputedStyle(e).marginLeft);
      expect('the embed moved, and the edit inside it moved with it', out.order.join() === 'n3,n2,n6,n4' && out.marginAfterMove === '12px' && (await frame.locator('[data-se-node="n6"] .emb-title').evaluate((e) => getComputedStyle(e).marginLeft)) === '0px', { order: out.order, margin: out.marginAfterMove });

      // (4) Duplicate, wrap and delete work on an embed, and undo takes them back
      await selectLayer('Composed');
      await panel.getByRole('button', { name: 'Duplicate Composed' }).click();
      await page.waitForTimeout(800);
      out.afterDuplicate = await snapshot();
      expect('a copy of an embed is an embed (a counter of its own, at the story\'s start)', out.afterDuplicate.stamps.join() === 'n1:div,n3:section,n7:section,n2:div,n6:section,n4:p' && out.afterDuplicate.counts.join('|') === 'count 2|count 2|count 2', out.afterDuplicate);
      await panel.getByRole('button', { name: 'Wrap Composed in a container' }).click();
      await page.waitForTimeout(800);
      // The copy (n7) is what is selected after the duplicate, so it is what gets wrapped
      out.wrapped = await frame.locator('[data-se-node="n7"]').evaluate((e) => [e.parentElement?.getAttribute('data-se-node'), e.parentElement?.parentElement?.getAttribute('data-se-node')]);
      expect('wrapped: the embed\'s section is inside a new div, which is inside the page\'s div', /^n\d+$/.test(out.wrapped[0] ?? '') && out.wrapped[0] !== 'n1' && out.wrapped[1] === 'n1', out.wrapped);
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await panel.getByRole('button', { name: 'Undo' }).first().click();
      await page.waitForTimeout(800);
      out.afterUndo = await snapshot();
      expect('two undos bring the page back', out.afterUndo.stamps.join() === 'n1:div,n3:section,n2:div,n6:section,n4:p', out.afterUndo.stamps);

      // (5) A story used both ways on one page: Compose as a component and as an embed
      await page.evaluate(() => sessionStorage.clear());
      await open(HOST, '#storybook-root .emb-render');
      await editMode(true);
      await insert('EmbedTemp', 'Compose', false);
      await insert('EmbedTemp', 'Compose', true);
      out.both = await snapshot();
      expect(
        'the same story is a component (its meta\'s Box) and an embed (its own render) on one page',
        out.both.components.length === 2 && out.both.counts.length === 3 && out.both.placeholders.length === 0,
        out.both,
      );
      draft = (await drafts())?.[HOST];
      const added = draft.design.nodes.slice(-2);
      out.added = added.map((n) => ({ story: n.story, embed: n.embed ?? false, props: n.props ?? null }));
      expect(
        'the component node has the story\'s args as props, the embed has none (it follows the story)',
        out.added[0].embed === false && out.added[0].props?.title === 'Embedded title' && out.added[1].embed === true && out.added[1].props === null,
        out.added,
      );
      expect('the embed that follows the story shows the story\'s own args', out.both.titles.includes('Embedded title') && out.both.counts.includes('count 2'), out.both);

      // (6) A story with no component: refused as a component, shown as an embed
      await insert('EmbedNoComponent', 'Render', false);
      out.noComponent = {
        status: await panel.getByText('This story does not belong to a component').count(),
        nodes: (await drafts())?.[HOST].design.nodes.length,
      };
      expect('as a component it is refused with a message', out.noComponent.status >= 1 && out.noComponent.nodes === draft.design.nodes.length, out.noComponent);
      await insert('EmbedNoComponent', 'Render', true);
      out.noComponentShown = await frame.locator('.emb-nocomp').allInnerTexts();
      expect('as an embed it shows the story\'s render', out.noComponentShown.join() === 'No component here', out.noComponentShown);

      // (7) Stories that cannot be embedded, or that fail, show what is wrong and leave the rest
      expect('no error in the console up to here', errors.length === 0, errors);
      await insert('EmbedTemp', 'Page', true);
      out.pageRefused = await panel.getByText('This story is a design page, which cannot be embedded').count();
      expect('a design page cannot be embedded', out.pageRefused >= 1);
      for (const name of ['Throws', 'Needs Context', 'Meta Wrapped', 'Uses Args']) {
        await insert('EmbedTemp', name, true);
      }
      out.failures = (await snapshot()).placeholders;
      const has = (re) => out.failures.filter((t) => re.test(t)).length;
      expect('a story that throws shows its message and says that decorators set on the story or its meta are not applied', has(/boom from the story \(decorators set on the story or its meta are not applied here\)/) === 1, out.failures);
      expect('a story that needs the context of its own decorator says so', has(/Needs the context its own decorator gives \(decorators set on the story or its meta are not applied here\)/) === 1, out.failures);
      expect('a story that needs the context of its meta\'s decorator says so', has(/Needs the context the meta decorator gives \(decorators set on the story or its meta are not applied here\)/) === 1, out.failures);
      expect('a story that uses Storybook\'s own hook says what it is', has(/Storybook preview hooks can only be called inside decorators and story functions/) === 1, out.failures);
      expect('a long message is cut, with a mark', out.failures.some((t) => t.includes('\u2026') && t.length < 330), out.failures.map((t) => t.length));
      expect('and the rest of the page still renders', (await snapshot()).counts.length === 3 && (await snapshot()).components.length === 2, await snapshot());

      // (8) A story with no render of its own: the default render shows its component
      await insert('EmbedTemp', 'Plain', true);
      out.plain = await snapshot();
      expect('a story with no render embeds as its component renders it', out.plain.components.length === 3, out.plain.components);

      // (9) A story that renders two elements: only the first can carry the node's stamp
      await page.evaluate(() => sessionStorage.clear());
      await open(HOST, '#storybook-root .emb-render');
      await editMode(true);
      await page.evaluate(() => {
        window.__selected = [];
        window.__STORYBOOK_ADDONS_CHANNEL__.on('story-editor/element-selected', (info) =>
          window.__selected.push(info && { selector: info.selector, node: info.node ?? null }),
        );
      });
      await insert('EmbedTemp', 'Two Roots', true);
      out.roots = await frame.locator('#storybook-root').evaluate((root) => ({
        a: root.querySelector('.emb-a')?.getAttribute('data-se-node') ?? null,
        b: root.querySelector('.emb-b')?.getAttribute('data-se-node') ?? null,
        parent: root.querySelector('.emb-a')?.parentElement?.className ?? null,
      }));
      expect('the first element carries the stamp, the second has none', /^n\d+$/.test(out.roots.a ?? '') && out.roots.b === null, out.roots);
      await frame.locator('.emb-a').click();
      await page.waitForTimeout(500);
      await frame.locator('.emb-b').click();
      await page.waitForTimeout(500);
      out.selected = await page.evaluate(() => window.__selected);
      out.selectors = out.selected.map((s) => s?.selector);
      expect('the first element is selected as its node', out.selected[0]?.node === out.roots.a && out.selected[0].selector === `[data-se-node="${out.roots.a}"]`, out.selected[0]);
      expect('the second is selected by a path of its own, with no node', out.selected[1]?.node === null && !/data-se-node/.test(out.selected[1].selector), out.selected[1]);
      await panel.getByRole('button', { name: 'marginLeft: choose a token', exact: true }).click();
      await page.getByRole('textbox', { name: 'Search tokens' }).fill('--space-3');
      await page.getByRole('option', { name: /--space-3/ }).click();
      await page.waitForTimeout(700);
      draft = (await drafts())?.[HOST];
      out.rootOverride = draft.overrides.map((o) => o.selector);
      out.rootMargin = await frame.locator('.emb-b').evaluate((e) => getComputedStyle(e).marginLeft);
      expect('an edit on the second element is applied, anchored by its position from the story root', out.rootMargin === '12px' && out.rootOverride.join() === '> div:nth-of-type(1) > p:nth-of-type(2)', { margin: out.rootMargin, selectors: out.rootOverride });
      // The node goes into the page's div: the path from the story root no longer finds it
      await frame.locator('body').evaluate((_, ids) => {
        window.__STORYBOOK_ADDONS_CHANNEL__.emit('story-editor/design-move', { storyId: 'screens-embedtemp--host', id: ids.node, target: 'n1', position: 'inside' });
      }, { node: out.roots.a });
      await page.waitForTimeout(1000);
      out.afterMove = {
        parent: await frame.locator('.emb-b').evaluate((e) => e.parentElement?.getAttribute('data-se-node')),
        margin: await frame.locator('.emb-b').evaluate((e) => getComputedStyle(e).marginLeft),
        selectors: ((await drafts())?.[HOST].overrides ?? []).map((o) => o.selector),
      };
      expect('after the node moves, the edit of its second element is not applied (it is kept in the draft), and the first element still follows the node', out.afterMove.parent === 'n1' && out.afterMove.margin === '0px' && out.afterMove.selectors.length === 1, out.afterMove);

      // (10) A node that names another story, or other props, without the page being opened again:
      // what the manager does when a node id is handed out again after a delete, or an undo
      const KEY = 'story-editor:drafts';
      const write = (nodes) =>
        page.evaluate(([key, id, nodes]) => sessionStorage.setItem(key, JSON.stringify({ [id]: { overrides: [], design: { version: 1, nodes } } })), [KEY, HOST, nodes]);
      const embedNode = (story, props) => ({ id: 'n1', kind: 'component', story, embed: true, ...(props ? { props } : {}) });
      const wait = async (selector) => frame.locator(selector).first().waitFor({ timeout: 15000 });
      await open(HOST, '#storybook-root .emb-render');
      await write([embedNode('screens-embedtemp--own-hook')]);
      await wait('.emb-own');
      await frame.locator('.emb-own').click();
      await frame.locator('.emb-own').click();
      out.ownHook = await frame.locator('.emb-own').innerText();
      expect('a story whose render calls a hook itself works, and keeps its state', out.ownHook === 'own 2', out.ownHook);
      await write([embedNode('screens-embedtemp--compose')]);
      await wait('.emb-render');
      out.swapped = await snapshot();
      expect('the node now names a story with fewer hooks: it renders, with no placeholder and no state of the other', out.swapped.placeholders.length === 0 && out.swapped.counts.join() === 'count 2', out.swapped);
      await write([embedNode('screens-embedtemp--own-hook')]);
      await wait('.emb-own');
      out.swappedBack = await frame.locator('.emb-own').innerText();
      expect('and back: the first story starts again, it does not get its old state', out.swappedBack === 'own 0', out.swappedBack);
      // An effect that depends on `args`: it settles, the args are one object while nothing changes
      await write([embedNode('screens-embedtemp--effect-args')]);
      await wait('.emb-effect');
      await page.waitForTimeout(1500);
      const renders = () => frame.locator('body').evaluate(() => window.__embRenders);
      out.effect = { shown: await frame.locator('.emb-effect').innerText(), first: await renders() };
      await page.waitForTimeout(700);
      out.effect.second = await renders();
      expect('an effect that depends on the story\'s args settles (they are one object)', out.effect.shown === 'derived 6' && out.effect.first === out.effect.second && out.effect.first <= 6, out.effect);
      await write([embedNode('screens-embedtemp--picky')]);
      await wait('[data-se-placeholder]');
      out.picky = (await snapshot()).placeholders;
      expect('a story that throws shows a placeholder', out.picky.length === 1 && /not ok yet/.test(out.picky[0]), out.picky);
      await write([embedNode('screens-embedtemp--picky', { ok: true })]);
      await wait('.emb-picky');
      expect('an edit that mends it is tried again', (await snapshot()).placeholders.length === 0);

      // (11) The story at its own initial args, whatever they were left at elsewhere
      await write([embedNode('screens-embedtemp--compose')]);
      await wait('.emb-render');
      await page.evaluate(() => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: 'screens-embedtemp--compose', updatedArgs: { title: 'Left elsewhere' } }));
      await page.waitForTimeout(800);
      await write([embedNode('screens-embedtemp--compose'), { id: 'n2', kind: 'element', tag: 'p', children: [{ id: 'n3', kind: 'text', text: 'again' }] }]);
      await page.waitForTimeout(1000);
      out.elsewhere = (await snapshot()).titles;
      expect('args the story was left with in the store do not reach the embed', out.elsewhere.join() === 'Embedded title', out.elsewhere);

      // (12) The story's own args as Storybook computes them for it: a mapping applied, and a
      // condition on a global (an arg that is let through only in the dark theme) that follows it
      await write([embedNode('screens-embedtemp--conditional')]);
      await wait('.emb-cond');
      const cond = async () => frame.locator('.emb-cond').innerText();
      const setAppearance = async (appearance) => {
        await page.evaluate((value) => window.__STORYBOOK_ADDONS_CHANNEL__.emit('updateGlobals', { globals: { appearance: value } }), appearance);
        await page.waitForTimeout(1500);
      };
      out.cond = [await cond()];
      await setAppearance('dark');
      out.cond.push(await cond());
      await setAppearance('light');
      out.cond.push(await cond());
      expect('the story\'s args are mapped, and follow a global that lets one through (and back)', out.cond.join('|') === 'no label BIG|shown in dark BIG|no label BIG', out.cond);

      // (13) The page is drawn again with the embed's props the same: the story's effects do not run again
      const withText = (text) => [embedNode('screens-embedtemp--effect-args'), { id: 'n2', kind: 'element', tag: 'p', children: [{ id: 'n3', kind: 'text', text }] }];
      await write(withText('one'));
      await wait('.emb-effect');
      await page.waitForTimeout(1200);
      const effects = () => frame.locator('body').evaluate(() => window.__embEffects);
      out.rerender = { before: await effects() };
      await write(withText('two'));
      await frame.locator('#storybook-root p:not(.emb-effect)').filter({ hasText: 'two' }).waitFor({ timeout: 15000 });
      await page.waitForTimeout(1200);
      out.rerender.after = await effects();
      expect('the page changed around the embed, and the story\'s effect did not run again', out.rerender.before >= 1 && out.rerender.after === out.rerender.before, out.rerender);

      // (14) A node id that is handed out again does not inherit a failure of the node before it
      await write([embedNode('screens-embedtemp--throws')]);
      await wait('[data-se-placeholder]');
      await write([embedNode('screens-embedtemp--compose')]);
      await wait('.emb-render');
      out.reuseStory = (await snapshot()).placeholders;
      expect('another story at the id of a story that failed renders', out.reuseStory.length === 0, out.reuseStory);
      const asComponent = (story, props) => ({ id: 'n1', kind: 'component', story, props });
      await write([asComponent('screens-embedtemp--compose', { label: 'explode' })]);
      await wait('[data-se-placeholder]');
      out.explode = (await snapshot()).placeholders;
      expect('a component that fails says why, and carries no word about decorators', out.explode.length === 1 && /boom from the component/.test(out.explode[0]) && !/decorators/.test(out.explode[0]), out.explode);
      await write([embedNode('screens-embedtemp--compose', { label: 'explode' })]);
      await wait('.emb-render');
      out.reuseKind = (await snapshot()).placeholders;
      expect('the same story and props as an embed, at the id of the component that failed, renders', out.reuseKind.length === 0, out.reuseKind);

      // (15) A message of several lines is shown on one line
      await write([embedNode('screens-embedtemp--multi')]);
      await wait('[data-se-placeholder]');
      out.multi = (await snapshot()).placeholders;
      expect('the message of a failure is one line', out.multi.length === 1 && /first line second line/.test(out.multi[0]), out.multi);

      // The stories that fail on purpose make React log; nothing else may
      const unexpected = errors.filter(
        (e) => !/boom from the story|boom from the component|first line|Needs the context|Storybook preview hooks|not ok yet|above error occurred|Invalid hook call/.test(e),
      );
      expect('no error in the console but the ones the failing stories cause', unexpected.length === 0, unexpected);
      out.errors = errors.length;
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`THREW ${String(error).slice(0, 400)}`);
  }
  return out;
}
