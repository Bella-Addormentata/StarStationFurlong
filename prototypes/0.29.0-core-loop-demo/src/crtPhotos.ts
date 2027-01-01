/**
 * 🎞️ Which photo goes on what somebody makes with TYPE: the list of all that they took with the CAMERA of their phone (filmRoll.ts), as buttons, for a
 * poster (crtPoster.ts) and a newspaper (crtNews.ts). One that is picked is made into dots (posters.ts inDots).
 *
 * What it says is pinned by posters.test.ts.
 */

import { button, el } from './crtCad';
import { listShots, onRollChange, shotLabel, type FilmShot } from './filmRoll';
import { DOTS, inDots, pictureOf } from './posters';

/** What the button of a photo says. */
export const photoWords = (shot: Pick<FilmShot, 'caption' | 'ts' | 'roomName'>, locale?: string): string => (shot.caption || shotLabel(shot, locale)).toUpperCase();
export const NO_PHOTOS = 'YOU HAVE NONE YET. TAKE SOME WITH THE CAMERA OF YOUR PHONE.';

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

/** The picture that is on something, and which of their shots it is. */
export interface Picked { picture?: string; photo?: string }
export interface PhotoList {
  list: HTMLElement;
  /** Show which one it is. */
  refresh(is: Picked): void;
  /** Whatever is still being made into dots isn't wanted any more. */
  forget(): void;
  unmount(): void;
}

/** So that a button says whether it is the one. */
export function press(b: HTMLButtonElement, on: boolean): void {
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', `${on}`);
}

export function mountPhotos({ pick, told, is }: { pick(to: Picked): void; told(words: string): void; is(): Picked }): PhotoList {
  const list = el('div', 'crtt-list');
  let [gone, picks] = [false, 0];
  let all: Array<{ id: string; b: HTMLButtonElement }> = [];
  const none = button('NO PICTURE', () => {
    picks++;
    pick({ picture: undefined, photo: undefined });
  });
  async function take(shot: FilmShot): Promise<void> {
    const no = ++picks;
    const picture = await pictureFrom(shot.jpeg);
    if (gone || no !== picks) return;
    if (!picture) return told('THAT PICTURE CAN’T BE READ');
    told('');
    // (What it was for may be gone by now.)
    if (no === picks) pick({ picture, photo: shot.id });
  }
  const refresh = ({ picture, photo }: Picked): void => {
    press(none, !picture);
    for (const { id, b } of all) press(b, picture !== undefined && photo === id);
  };
  async function show(): Promise<void> {
    const shots = await listShots();
    if (gone) return;
    all = shots.map((shot) => ({ id: shot.id, b: button(photoWords(shot), () => void take(shot)) }));
    list.replaceChildren(none, ...all.map(({ b }) => b), ...(shots.length === 0 ? [el('span', 'crtd-dim', NO_PHOTOS)] : []));
    refresh(is());
  }
  const stop = onRollChange(() => void show());
  list.append(none);
  void show();
  return {
    list, refresh,
    forget: () => void picks++,
    unmount() {
      gone = true;
      stop();
    },
  };
}
