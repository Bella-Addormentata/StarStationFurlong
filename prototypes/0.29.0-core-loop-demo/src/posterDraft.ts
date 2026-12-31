/**
 * 🖼️ The poster that the player makes with TYPE on the desk computer (crtPoster.ts), as this browser keeps it for each player: it is there again the
 * next time, and as many copies of it as they like come out of the printer.
 *
 * Pinned by posters.test.ts.
 */

import { me } from './cratesHere';
import { storageOf } from './playersHere';
import { MAX_HEADLINE, MAX_LINE, asPoster, type Poster } from './posters';

const KEY = 'ssf-poster';

/** Its big letters and the smaller ones, as the player writes them, and all the rest. `photo`: which one of their shots the picture is. */
export type PosterDraft = Pick<Poster, 'title' | 'ink' | 'look' | 'picture' | 'month'> & { line: string; photo?: string };
export const NEW: PosterDraft = { title: '', line: '', ink: 'black', look: 'frame' };

export function posterDraft(): PosterDraft {
  try {
    const kept = JSON.parse(storageOf().getItem(KEY) ?? 'null') as Partial<Record<keyof PosterDraft, unknown>> | null;
    // (The words are as the player left them. All the rest makes sense, or it is a new one.)
    const is = asPoster({ ...kept, what: 'poster', title: 'X', by: { key: 'me', name: 'Me' } });
    if (!is) return NEW;
    const [{ ink, look, picture, month }, words] = [is, (value: unknown, most: number): string => (typeof value === 'string' ? value.slice(0, most) : '')];
    return { title: words(kept?.title, MAX_HEADLINE), line: words(kept?.line, MAX_LINE), ink, look, ...(picture && { picture, ...(typeof kept?.photo === 'string' && { photo: kept.photo }) }), ...(month !== undefined && { month }) };
  } catch {
    return NEW;
  }
}
/** False if it could not be kept. */
export function keepPoster(draft: PosterDraft): boolean {
  try {
    storageOf().setItem(KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** It as it would be printed, or null for as long as there is nothing on it. */
export const drafted = ({ photo: _, ...draft }: PosterDraft): Poster | null => asPoster({ ...draft, what: 'poster', by: me() });
