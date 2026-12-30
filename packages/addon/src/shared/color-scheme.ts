/** The color scheme a document or an element is drawn with */
export type Scheme = 'light' | 'dark';

/**
 * What a computed `color-scheme` (`normal`, `light`, `dark`, `light dark`, `only dark`, ...) comes to,
 * given whether the system prefers dark. `normal` is light, and a list that offers both takes the
 * system's choice.
 */
export function usedScheme(value: string, prefersDark: boolean): Scheme {
  const words = value.toLowerCase().split(/\s+/);
  const light = words.includes('light');
  const dark = words.includes('dark');
  if (light && dark) return prefersDark ? 'dark' : 'light';
  return dark ? 'dark' : 'light';
}

/**
 * Whether the screen shows the page's own canvas. A browser paints a page's canvas opaque only when the
 * page's color scheme is not the one of the iframe element that holds it; when the two are the same the
 * canvas is transparent and what shows is what is behind the iframe.
 */
export function showsOwnCanvas(page: Scheme, frame: Scheme): boolean {
  return page !== frame;
}
