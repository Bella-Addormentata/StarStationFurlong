/**
 * 👤 What the pages of the MARKET app have for whoever listed something (crtMarketApp.ts), 📋 or sent it
 * (crtMarketJobs.ts), and for where it is: who that is, a button that hides all of theirs, and one that puts a
 * station into MY PLACES.
 */

import { setBlocked } from './chatRooms';
import { contactFingerprint, getContact } from './contacts';
import { button, write } from './crtMarketParts';
import { readFilter, togglePlace } from './marketFilter';
import type { Whereabouts } from './marketList';

/** Who that is, by their key: what they call themselves is anybody's to pick. */
export function whoWords(key: string, name: string): string {
  const contact = getContact(key);
  return `${(contact?.name ?? name).toUpperCase()} · ${contact ? 'YOUR CONTACT' : `KEY ${contactFingerprint(key)}`}`;
}

export interface Shown {
  box: HTMLButtonElement;
  show(): void;
}

/** Hide all of theirs, once they said so twice. */
export function blockButton(who: () => string | undefined, back: () => void, refresh: () => void): Shown {
  let sure = false;
  const box = button('', () => {
    const key = who();
    if (!sure || !key) sure = true;
    else {
      setBlocked(key, true);
      back();
    }
    refresh();
  });
  return { box, show: () => write(box, sure ? 'SURE? HIDE ALL OF THEIRS, AND THEIR CHAT' : 'BLOCK THEM') };
}

/** `of`: which of two places it is about. */
export function placeButton(where: () => Whereabouts | undefined, refresh: () => void, of = ''): Shown {
  const box = button('', () => {
    const id = where()?.placeId;
    if (id) togglePlace(id);
    refresh();
  });
  return {
    box,
    show() {
      const isIn = readFilter().places.includes(where()?.placeId ?? '');
      write(box, `${isIn ? '★ TAKE' : '☆ ADD'}${of && ` ${of}`} ${isIn ? 'OUT OF' : 'TO'} MY PLACES`);
    },
  };
}
