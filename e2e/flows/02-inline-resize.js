async (page) => {
  const out = {};
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  const frame = page.frameLocator('#storybook-preview-iframe');
  const tool = page.getByRole('button', { name: 'Edit mode (toolbar)' });
  const drafts = () => page.evaluate(() => sessionStorage.getItem('story-editor:drafts'));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:6006/?path=/story/example-profilecard--default', { timeout: 60000 });
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await frame.locator('.card').waitFor({ timeout: 60000 });
  await page.waitForTimeout(1200);

  // A real inline element (added from outside the story): a span inside a p
  await frame.locator('.card p').first().evaluate((p) => {
    const s = document.createElement('span');
    s.id = 'inl';
    s.textContent = 'inline';
    s.style.background = '#ffe066';
    p.append(s);
  });
  const sz = () => frame.locator('#inl').evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), display: getComputedStyle(e).display };
  });
  out.before = await sz();
  await tool.click();
  await page.waitForTimeout(400);
  const b = await frame.locator('#inl').boundingBox();
  await page.mouse.click(b.x + 3, b.y + 3);
  await page.waitForTimeout(500);
  const h = await frame.locator('[data-se-handle="se"]').boundingBox();
  const x = h.x + h.width / 2, y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 16, { steps: 6 });
  out.duringDrag = await sz();
  await page.mouse.up();
  await page.waitForTimeout(600);
  out.after = await sz();
  const d = JSON.parse(await drafts());
  out.style = Object.values(d)[0]?.overrides?.[0]?.style;

  // No hover box over the selected element, and no stale box is left after resizing
  await page.mouse.move(x - 10, y - 10);
  await page.waitForTimeout(200);
  out.hoverBoxShown = await frame.locator('[data-se-ui] > div').evaluateAll(
    (els) => els.filter((e) => e.style.display !== 'none').map((e) => e.style.border || e.textContent),
  );
  out.consoleErrors = errors;
  return out;
}
