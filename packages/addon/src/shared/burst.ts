/**
 * Tells a page that keeps rewriting its text from one that brought in a great deal of it at one
 * moment. The writes are counted in windows of `windowMs`; a window over `limit` is let pass, and a
 * second one over it right after (no quiet window between) is the signal to stop. A window starts
 * with the first write after the last one ended, so a long quiet spell never counts as the window
 * before: two bursts far apart are two bursts, not one page that keeps going.
 *
 * Pure: the caller gives the time, so a test can give any
 */
export function createBurstGuard(limit: number, windowMs: number) {
  let from = Number.NEGATIVE_INFINITY;
  let writes = 0;
  let overBefore = false;
  /** `added` writes were just made at `now` (ms); true when the page is to be let alone */
  return (added: number, now: number): boolean => {
    if (now - from > windowMs) {
      // The window that ended counts as "before" only when this one follows it at once
      overBefore = writes > limit && now - from <= 2 * windowMs;
      from = now;
      writes = 0;
    }
    writes += added;
    return writes > limit && overBefore;
  };
}
