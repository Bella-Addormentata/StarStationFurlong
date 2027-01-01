/**
 * 📷 The pictures in a story or a photo album (stories.ts), in the dots that they were printed in: on the page that somebody reads (readingBar.ts), on the
 * cover (coverPaint.ts), and on the screen of TYPE as the player puts them there (crtStory.ts).
 *
 * Pinned by stories.test.ts.
 */

import { DOTS } from './posters';
import { penOn, type Colours } from './sheetKit';

/** So many pixels to a dot: it stays sharp as it is made bigger. */
const DOT = 2;
/** Black ink on the paper of a page. */
export const PAGE: Colours = { paper: '#f4efe2', ink: '#2b2a30' };

/** On a canvas, which is made as big as it takes. False where none can be drawn on. */
export function paintPhoto(canvas: HTMLCanvasElement, picture: string, colours: Colours = PAGE): boolean {
  [canvas.width, canvas.height] = [DOTS.w * DOT, DOTS.h * DOT];
  const c2d = canvas.getContext('2d');
  if (c2d) penOn(c2d).photo(picture, colours, 0, 0, DOT);
  return c2d !== null;
}

const urls = new Map<string, string>();
const MOST_URLS = 24;
/** …as the address of an image; '' where none can be drawn. */
export function photoUrl(picture: string): string {
  const had = urls.get(picture);
  if (had !== undefined || typeof document === 'undefined') return had ?? '';
  const canvas = document.createElement('canvas');
  if (!paintPhoto(canvas, picture)) return '';
  if (urls.size >= MOST_URLS) urls.clear();
  const made = canvas.toDataURL();
  urls.set(picture, made);
  return made;
}
