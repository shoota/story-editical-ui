import { pngSize, type Snapshot, svgImageSource } from '../shared/snapshot.ts';

/** How long the browser may take to draw the image */
const DRAW_MS = 15_000;

/**
 * The PNG of a snapshot, drawn here from its text. The text is parsed into a document of its own
 * (nothing in it runs or loads), written out again as XML, and used only as the source of an
 * image: an SVG with the markup in a `foreignObject`. An image that is an SVG runs no script and
 * does not fetch what the markup names (a PNG has no images that are not in the page itself, and
 * no web fonts that are not installed here)
 */
export async function renderPng(snapshot: Snapshot): Promise<Blob> {
  const size = pngSize(snapshot.width, snapshot.height);
  if ('error' in size) throw new Error(size.error);
  const parsed = new DOMParser().parseFromString(
    `<!doctype html><html><body>${snapshot.html}</body></html>`,
    'text/html',
  );
  const top = parsed.body.firstElementChild;
  if (!top) throw new Error('The snapshot has nothing to draw');
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('The browser could not draw the snapshot'));
  });
  image.src = svgImageSource(
    new XMLSerializer().serializeToString(top),
    snapshot.width,
    snapshot.height,
    size,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      loaded,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Drawing the snapshot took too long')), DRAW_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser has no canvas to draw on');
  context.drawImage(image, 0, 0, size.width, size.height);
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The browser gave no image'))),
        'image/png',
      );
    } catch {
      // A canvas that the browser will not read (it treats the drawing as from another origin)
      reject(new Error('The browser would not give the pixels of the drawing'));
    }
  });
}
