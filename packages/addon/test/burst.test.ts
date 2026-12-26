import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createBurstGuard } from '../src/shared/burst.ts';

const LIMIT = 100;
const WINDOW = 2000;

describe('the burst guard', () => {
  test('a quiet page is never stopped', () => {
    const stop = createBurstGuard(LIMIT, WINDOW);
    for (let t = 0; t < 60_000; t += 500) assert.equal(stop(10, t), false, String(t));
  });

  test('one window over the limit is let pass: a page that brings in a great deal at once', () => {
    const stop = createBurstGuard(LIMIT, WINDOW);
    assert.equal(stop(60, 0), false);
    assert.equal(stop(60, 500), false);
    assert.equal(stop(60, 1000), false);
    // The next window is quiet
    assert.equal(stop(10, 2500), false);
    assert.equal(stop(10, 4000), false);
  });

  test('two windows over the limit in a row stop it, in the second, as soon as it is over', () => {
    const stop = createBurstGuard(LIMIT, WINDOW);
    assert.equal(stop(150, 0), false);
    assert.equal(stop(50, 1500), false);
    // A new window: 40 + 70 is over the limit only with the second write
    assert.equal(stop(40, 2100), false);
    assert.equal(stop(70, 2200), true);
  });

  test('a window over the limit and one under it, then one over it, is not a page that keeps going', () => {
    const stop = createBurstGuard(LIMIT, WINDOW);
    assert.equal(stop(500, 0), false);
    assert.equal(stop(10, 2100), false);
    assert.equal(stop(500, 4200), false);
  });

  test('two bursts a quiet window or more apart are two bursts, whatever the time between them', () => {
    // The first window starts at 0 and ends at 2,000; a write that comes more than a window after
    // that is not "right after" it (4,000 is the last moment at which it is)
    for (const gap of [4001, 5000, 60_000, 3_600_000]) {
      const stop = createBurstGuard(LIMIT, WINDOW);
      assert.equal(stop(500, 0), false);
      assert.equal(stop(0, 100), false);
      assert.equal(stop(500, gap), false, `a second burst at ${gap} ms`);
      assert.equal(stop(500, gap + 100), false, `and more of it, at ${gap + 100} ms`);
    }
  });

  test('a burst that comes within a window of the end of the last one is the same page going on', () => {
    for (const at of [2001, 3000, 4000]) {
      const stop = createBurstGuard(LIMIT, WINDOW);
      assert.equal(stop(500, 0), false);
      assert.equal(stop(500, at), true, `at ${at} ms`);
    }
  });

  test('a window of exactly the limit is not over it, and one write more is', () => {
    const stop = createBurstGuard(LIMIT, WINDOW);
    assert.equal(stop(LIMIT, 0), false);
    assert.equal(stop(1, 1), false, 'the first window over the limit is let pass');
    assert.equal(stop(LIMIT, 2500), false, 'the next one has the limit and no more');
    assert.equal(stop(1, 2600), true, 'and one more makes it two in a row');
  });

  test('the answer does not depend on how the writes are split among calls', () => {
    const calls: Array<[number, number]> = [
      [200, 0],
      [7, 1000],
      [300, 3000],
      [1, 4000],
    ];
    for (const split of [1, 5, 50, 1000]) {
      const stop = createBurstGuard(LIMIT, WINDOW);
      let stoppedAt = -1;
      for (const [count, at] of calls) {
        for (let done = 0; done < count && stoppedAt < 0; done += split) {
          if (stop(Math.min(split, count - done), at)) stoppedAt = at;
        }
      }
      assert.equal(stoppedAt, 3000, `split ${split}`);
    }
  });
});
