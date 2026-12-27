// embedStory, part 4: documents and requests that are not what the panel would make. Radix Themes
// example (port 6007, the feature is on there). Needs the fixtures e2e/fixtures/EmbedTemp.stories.tsx
// and EmbedNoComponent.stories.tsx in examples/radix-themes/src/screens/ (deleted after). Writes
// nothing: the documents are drafts in sessionStorage.
async (page) => {
  const out = { failed: [] };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition)
          out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
      page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
      const frame = page.frameLocator('#storybook-preview-iframe');
      const panel = page.getByRole('tabpanel', { name: 'Story Editor' });
      const base = 'http://127.0.0.1:6007/?path=/story/';
      const HOST = 'screens-embedtemp--host';
      const KEY = 'story-editor:drafts';
      const embed = (id, story, extra = {}) => ({ id, kind: 'component', story, embed: true, ...extra });
      const show = async (nodes, ready) => {
        await page.goto(`${base}${HOST}`, { timeout: 60000 });
        await page.evaluate(
          ([key, id, nodes]) =>
            sessionStorage.setItem(key, JSON.stringify({ [id]: { overrides: [], design: { version: 1, nodes } } })),
          [KEY, HOST, nodes],
        );
        await page.goto(`${base}${HOST}`, { timeout: 60000 });
        await frame.locator(ready ?? '#storybook-root').first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(2500);
        return frame.locator('#storybook-root').evaluate((root) => ({
          sections: root.querySelectorAll('.emb-render').length,
          placeholders: [...root.querySelectorAll('[data-se-placeholder]')].map((e) => e.textContent),
          alert: [...root.querySelectorAll('[role="alert"]:not([data-se-placeholder])')].map((e) => e.textContent),
          counters: [...root.querySelectorAll('.emb-count')].map((e) => e.textContent),
        }));
      };

      // (1) Documents with an embed that is not valid never reach the renderer: the draft is dropped
      // and the saved page shows
      const saved = ['count 5', 'count 2'];
      for (const [name, node] of [
        ['embed: "yes"', embed('n1', 'screens-embedtemp--compose', { embed: 'yes' })],
        ['embed: false', embed('n1', 'screens-embedtemp--compose', { embed: false })],
        ['children on an embed', embed('n1', 'screens-embedtemp--compose', { children: [{ id: 'n2', kind: 'text', text: 'x' }] })],
        ['a prop that is a handler', embed('n1', 'screens-embedtemp--compose', { props: { onClick: 'alert(1)' } })],
        ['a story id with a path', embed('n1', '../../etc/passwd')],
      ]) {
        const shown = await show([node]);
        out[`invalid ${name}`] = shown.counters;
        expect(`${name}: the draft is dropped and the saved page shows`, shown.counters.join('|') === saved.join('|') && shown.placeholders.length === 0, shown);
      }

      // (2) A valid document that embeds what cannot be embedded, or what is not there: placeholders
      // that say why, and the rest of the page is untouched
      const cycle = await show([
        embed('n1', 'screens-embedtemp--host'),
        embed('n2', 'screens-embedtemp--page'),
        embed('n3', 'screens-nothing--here'),
        embed('n4', 'screens-embedtemp--compose', { props: { title: 'still here' } }),
      ]);
      out.cycle = cycle;
      expect('a page cannot embed itself or another page: each shows why, and nothing loops', cycle.placeholders.filter((t) => /design page, which cannot be embedded/.test(t)).length === 2, cycle.placeholders);
      expect('a story that does not exist shows the store\'s message', cycle.placeholders.filter((t) => /screens-nothing--here/.test(t)).length === 1, cycle.placeholders);
      expect('and the embed next to them renders', cycle.sections === 1 && cycle.counters.join() === 'count 2', cycle);

      // (3) Many embeds: the node limit bounds the work, and the page comes up
      const many = Array.from({ length: 400 }, (_, i) => embed(`n${i + 1}`, 'screens-embedtemp--compose', { props: { title: `t${i}` } }));
      const started = Date.now();
      const crowded = await show(many, '#storybook-root .emb-render');
      out.many = { sections: crowded.sections, placeholders: crowded.placeholders.length, ms: Date.now() - started };
      expect('400 embeds all render, each with its own counter', crowded.sections === 400 && crowded.counters.length === 400 && crowded.placeholders.length === 0, out.many);

      // (4) The same story embedded and used as a component at once, by hand-made document
      const mixed = await show([
        { id: 'n1', kind: 'component', story: 'screens-embedtemp--compose', props: { title: 'as a component' } },
        embed('n2', 'screens-embedtemp--compose', { props: { title: 'as an embed' } }),
        embed('n3', 'screens-embednocomponent--render'),
        { id: 'n4', kind: 'component', story: 'screens-embednocomponent--render' },
      ]);
      out.mixed = mixed;
      expect('a story with no component: the embed renders, the component use says why not', mixed.sections === 1 && mixed.placeholders.length === 1 && /does not belong to a component/.test(mixed.placeholders[0]), mixed);

      // (5) Asking the preview to describe a story for embedding, with things it should not accept
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await frame.locator('#storybook-root .emb-render').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2000);
      out.described = await page.evaluate(async (stories) => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = new Map();
        channel.on('story-editor/design-described', (a) => answers.set(a.requestId, a));
        const ask = (id, request) => channel.emit('story-editor/design-describe', { requestId: id, ...request });
        ask('embed', { story: stories.compose, embed: true });
        ask('truthy-string', { story: stories.compose, embed: 'true' });
        ask('one', { story: stories.compose, embed: 1 });
        ask('page', { story: stories.page, embed: true });
        ask('brokenpage', { story: stories.brokenPage, embed: true });
        ask('missing', { story: 'screens-nothing--here', embed: true });
        ask('path', { story: '../x', embed: true });
        ask('none', { story: stories.compose });
        await new Promise((r) => setTimeout(r, 2500));
        return Object.fromEntries([...answers].map(([id, a]) => [id, { ok: a.ok, error: a.error, embed: a.node?.embed ?? null, props: a.node?.props ?? null }]));
      }, { compose: 'screens-embedtemp--compose', page: 'screens-embedtemp--page', brokenPage: 'screens-embedtemp--broken-page' });
      const d = out.described;
      expect('describe for an embed gives a node with embed and no props', d.embed?.ok === true && d.embed.embed === true && d.embed.props === null, d.embed);
      expect('only true asks for an embed: a string or a number gives the component', ['truthy-string', 'one', 'none'].every((k) => d[k]?.ok === true && d[k].embed === null && d[k].props?.title === 'Embedded title'), d);
      expect('a story with `design: null` is a page too, as the decorator takes it', d.brokenpage?.ok === false && /design page/.test(d.brokenpage.error), d.brokenpage);
      expect('a page, a missing story and a bad id are refused, with a message', d.page?.ok === false && /design page/.test(d.page.error) && d.missing?.ok === false && d.path?.ok === false && /Not a story id/.test(d.path.error), d);

      // (5b) What the preview checks of a story's own parts: a Storybook, or a framework, that gave a
      // story with no render function, or a store that cannot give a context. The stories were not
      // loaded by the editor yet (the page was opened again above), so its first look is at the
      // patched ones, and what is patched is put back after the answers
      await frame.locator('body').evaluate(async () => {
        const store = window.__STORYBOOK_PREVIEW__.storyStoreValue;
        const story = await store.loadStory({ storyId: 'screens-embedtemp--uses-args' });
        // A `component` that React cannot render (a string, as web components give, or any object)
        const other = await store.loadStory({ storyId: 'screens-embedtemp--needs-context' });
        window.__real = { store, story, other, fn: story.undecoratedStoryFn, component: other.component, context: store.getStoryContext };
        story.undecoratedStoryFn = undefined;
        other.component = { not: 'a component' };
        store.getStoryContext = undefined;
      });
      out.guards = await page.evaluate(async () => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        const answers = new Map();
        channel.on('story-editor/design-described', (a) => answers.set(a.requestId, a));
        for (const [id, story] of [['no-render', 'screens-embedtemp--uses-args'], ['no-store', 'screens-embedtemp--meta-wrapped']]) {
          channel.emit('story-editor/design-describe', { requestId: id, story, embed: true });
        }
        channel.emit('story-editor/design-describe', { requestId: 'no-component', story: 'screens-embedtemp--needs-context' });
        await new Promise((r) => setTimeout(r, 2000));
        return Object.fromEntries([...answers].filter(([id]) => /^no-/.test(id)).map(([id, a]) => [id, { ok: a.ok, error: a.error }]));
      });
      await frame.locator('body').evaluate(() => {
        const real = window.__real;
        real.store.getStoryContext = real.context;
        real.story.undecoratedStoryFn = real.fn;
        real.other.component = real.component;
      });
      expect('a story with no render function says so', out.guards['no-render']?.ok === false && /no render function/.test(out.guards['no-render'].error), out.guards);
      expect('a store that cannot give a context says so', out.guards['no-store']?.ok === false && /store cannot give the context/.test(out.guards['no-store'].error), out.guards);
      expect('a story whose component is not one React can render is not used as a component', out.guards['no-component']?.ok === false && /does not belong to a component/.test(out.guards['no-component'].error), out.guards);

      // (6) A forged answer to the panel's own request: the manager checks what it gets again
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`${base}${HOST}`, { timeout: 60000 });
      await frame.locator('#storybook-root .emb-render').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      await page.getByRole('tab', { name: 'Story Editor' }).click();
      await page.waitForTimeout(500);
      await panel.getByRole('textbox', { name: 'Filter components' }).fill('EmbedTemp');
      await page.evaluate(() => {
        const channel = window.__STORYBOOK_ADDONS_CHANNEL__;
        window.__forged = 0;
        channel.on('story-editor/design-describe', (request) => {
          window.__forged++;
          channel.emit('story-editor/design-described', {
            requestId: request.requestId,
            ok: true,
            node: { id: 'n1', kind: 'component', story: 'screens-embedtemp--compose', embed: 'yes', children: [{ id: 'n2', kind: 'text', text: 'x' }] },
            dropped: [],
          });
        });
      });
      await panel.getByRole('button', { name: '+ Compose', exact: true }).click();
      await page.waitForTimeout(2500);
      out.forged = {
        asked: await page.evaluate(() => window.__forged),
        draft: await page.evaluate((key) => sessionStorage.getItem(key), KEY),
        status: await panel.getByText(/embed must be true|cannot have children/).count(),
        counters: (await frame.locator('#storybook-root .emb-count').allInnerTexts()).length,
      };
      expect('a forged answer that is not a valid document is refused, and the page is as it was', out.forged.asked >= 1 && out.forged.draft === null && out.forged.status === 1 && out.forged.counters === 2, out.forged);

      // The stories that fail on purpose are not on these pages; the page that is not valid is the
      // draft's, and it never reached the console
      const unexpected = errors.filter((e) => !/screens-nothing--here|404|Failed to load resource/.test(e));
      expect('no console error but the ones about the story that is not there', unexpected.length === 0, unexpected);
      await page.evaluate(() => sessionStorage.clear());
      const { failed, ...data } = out;
      out.data = data;
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
