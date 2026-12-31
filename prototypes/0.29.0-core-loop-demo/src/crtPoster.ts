/**
 * 🖼️ TYPE's page for posters on the computer desk (posters.ts; Dorkmo, 2026-12-31: "Perhaps we could also print posters to stick in the wall?"):
 * big letters, a smaller line, a picture from the CAMERA of the player's phone, an ink, and a frame. The sheet in the middle is how it comes
 * out of the printer, in the amber of the screen.
 *
 * It is made in no time, so there is nothing to wait for as there is with a book (crtTypeApp.ts, which prints it).
 *
 * What it says is pinned by crtPoster.test.ts.
 */

import { button, el, nameInput, pane } from './crtCad';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { listShots, onRollChange, shotLabel, type FilmShot } from './filmRoll';
import { listed, oreInfo, oreName } from './ore';
import { PIXEL_ADVANCE, drawPixelText } from './pixelFont';
import { NEW, drafted, keepPoster, posterDraft, type PosterDraft } from './posterDraft';
import { SHEET, paintPoster, posterCanvas, type Colours } from './posterPaint';
import { DOTS, INKS, LOOKS, MAX_HEADLINE, MAX_LINE, inDots, pictureOf } from './posters';
import { dyeOf, type DyeId } from './yarn';

/** Paper and ink as an amber screen has them. */
const ON_SCREEN: Colours = { paper: AMBER.hot, ink: AMBER.black };

/** What the button of an ink says: its colour, and what it is made of. */
export function inkName(id: DyeId): string {
  const { names, ores } = dyeOf(id);
  return `${names.normal}${ores.length > 0 ? `: ${listed(ores.map((ore) => oreName(oreInfo(ore), 1)))}` : ''}`.toUpperCase();
}
/** What the button of a photo says. */
export const photoWords = (shot: Pick<FilmShot, 'caption' | 'ts' | 'roomName'>, locale?: string): string => (shot.caption || shotLabel(shot, locale)).toUpperCase();
export const NO_PHOTOS = 'YOU HAVE NONE YET. TAKE SOME WITH THE CAMERA OF YOUR PHONE.';
export const EMPTY_SHEET = 'WRITE SOMETHING IN BIG LETTERS, OR PICK A PICTURE.';

/** Where on a photo the picture is taken from: the middle of it, as wide or as high as it can be. */
export function cropOf(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const by = Math.min(w / DOTS.w, h / DOTS.h);
  const [wide, high] = [DOTS.w * by, DOTS.h * by];
  return { x: (w - wide) / 2, y: (h - high) / 2, w: wide, h: high };
}

/** A photo in dots; null for one that can't be read. */
async function pictureFrom(jpeg: Blob): Promise<string | null> {
  let photo: ImageBitmap | null = null;
  try {
    photo = await createImageBitmap(jpeg);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [DOTS.w, DOTS.h];
    const c2d = canvas.getContext('2d', { willReadFrequently: true })!;
    c2d.imageSmoothingQuality = 'high';
    const { x, y, w, h } = cropOf(photo.width, photo.height);
    c2d.drawImage(photo, x, y, w, h, 0, 0, DOTS.w, DOTS.h);
    const { data } = c2d.getImageData(0, 0, DOTS.w, DOTS.h);
    return pictureOf(inDots(Array.from({ length: DOTS.w * DOTS.h }, (_, i) => (0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2]) / 255)));
  } catch {
    return null;
  } finally {
    photo?.close();
  }
}

let tube: { of: string; canvas: HTMLCanvasElement | null } | null = null;
/** It on the desk's tube in the room, in the middle of its window. */
export function paintPosterOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const poster = drafted(posterDraft());
  const of = JSON.stringify(poster);
  if (tube?.of !== of) tube = { of, canvas: poster && posterCanvas(poster, ON_SCREEN) };
  if (tube.canvas && ctx.drawImage) {
    const high = rect.h - 8;
    const wide = Math.round((high * SHEET.w) / SHEET.h);
    ctx.drawImage(tube.canvas, rect.x + Math.round((rect.w - wide) / 2), rect.y + 4, wide, high);
    return;
  }
  const words = (poster && (poster.title || poster.line)) || 'A POSTER';
  drawPixelText(ctx, [...words.toUpperCase()].slice(0, Math.floor((rect.w - 8) / PIXEL_ADVANCE)).join(''), rect.x + 4, rect.y + 3, AMBER.white);
}

export interface PosterPage {
  /** What goes over it, beside it, and into the middle of the window. */
  file: HTMLElement[];
  left: HTMLElement[];
  sheet: HTMLElement;
  /** Bring it up to date. */
  refresh(): void;
  unmount(): void;
}

/** `changed`: there is something else on it. `told`: say this. `done`: they are through with writing. */
export function mountPosterPage({ changed, told, done }: { changed(): void; told(words: string): void; done(): void }): PosterPage {
  let gone = false;
  const change = (part: Partial<PosterDraft>): void => {
    if (!keepPoster({ ...posterDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const big = nameInput('Big letters', MAX_HEADLINE, (title) => change({ title }), done);
  const small = nameInput('A smaller line under them', MAX_LINE, (line) => change({ line }), done);
  [big.placeholder, small.placeholder] = ['BIG LETTERS', 'A SMALLER LINE'];
  // (It is on the poster as it is written here.)
  big.style.cssText = 'flex: 1 1 8em; width: 0; text-transform: none;';
  small.style.cssText = 'flex: 2 1 12em; width: 0; text-transform: none;';
  const anew = button('A NEW ONE', () => {
    picks++;
    change({ ...NEW, picture: undefined, photo: undefined });
    big.focus({ preventScroll: true });
  });

  // ── The picture ──
  const [photos, looks, inks] = [el('div', 'crtt-list'), el('div', 'crtt-list'), el('div', 'crtt-list')];
  let picks = 0;
  async function pickPhoto(shot: FilmShot): Promise<void> {
    const pick = ++picks;
    const picture = await pictureFrom(shot.jpeg);
    if (gone || pick !== picks) return;
    if (!picture) return told('THAT PICTURE CAN’T BE READ');
    told('');
    change({ picture, photo: shot.id });
  }
  const none = button('NO PICTURE', () => {
    picks++;
    change({ picture: undefined, photo: undefined });
  });
  const looked = LOOKS.map(({ look, name }) => ({ look, b: button(name, () => change({ look })) }));
  const inked = INKS.map((ink) => ({ ink, b: button(inkName(ink), () => change({ ink })) }));
  looks.append(...looked.map(({ b }) => b));
  inks.append(...inked.map(({ b }) => b));
  let photoed: Array<{ id: string; b: HTMLButtonElement }> = [];
  async function showPhotos(): Promise<void> {
    const shots = await listShots();
    if (gone) return;
    photoed = shots.map((shot) => ({ id: shot.id, b: button(photoWords(shot), () => void pickPhoto(shot)) }));
    photos.replaceChildren(none, ...photoed.map(({ b }) => b), ...(shots.length === 0 ? [el('span', 'crtd-dim', NO_PHOTOS)] : []));
    refresh();
  }

  // ── The sheet ──
  const sheet = el('div', 'crtt-sheet');
  const [canvas, empty] = [el('canvas'), el('span', 'crtd-dim', EMPTY_SHEET)];
  [canvas.width, canvas.height] = [SHEET.w, SHEET.h];
  canvas.setAttribute('role', 'img');
  sheet.append(canvas, empty);
  let painted = '';
  function refresh(): void {
    const draft = posterDraft();
    for (const [input, is] of [[big, draft.title], [small, draft.line]] as const) if (document.activeElement !== input) input.value = is;
    const press = (b: HTMLButtonElement, on: boolean): void => {
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', `${on}`);
    };
    press(none, !draft.picture);
    for (const { id, b } of photoed) press(b, draft.picture !== undefined && draft.photo === id);
    for (const { look, b } of looked) press(b, look === draft.look);
    for (const { ink, b } of inked) press(b, ink === draft.ink);
    const poster = drafted(draft);
    const is = JSON.stringify(poster);
    if (is === painted) return;
    painted = is;
    canvas.style.display = poster ? '' : 'none';
    empty.style.display = poster ? 'none' : '';
    const c2d = canvas.getContext('2d');
    if (!poster || !c2d) return;
    paintPoster(c2d, poster, ON_SCREEN);
    canvas.setAttribute('aria-label', `Your poster${poster.title ? `: ${poster.title}` : ''}`);
  }
  const stop = onRollChange(() => void showPhotos());
  photos.append(none);
  void showPhotos();

  return {
    file: [big, small, anew],
    left: [pane('PICTURE', photos), pane('LOOK', looks), pane('INK', inks)],
    sheet,
    refresh,
    unmount() {
      gone = true;
      stop();
    },
  };
}
