/**
 * 👥 Whom something is for that the player makes with TYPE on the desk computer: a letter (crtLetter.ts) or a diploma (crtDiploma.ts). Somebody in this
 * room, a friend or another contact, as a list of buttons.
 *
 * Pinned by letters.test.ts.
 */

import { listContacts } from './contacts';
import { button, el } from './crtCad';
import { press } from './crtPhotos';
import { toPickFrom, type Named } from './crates';
import { getIdentityPub } from './keypair';

/** Whom it is for, by the name that they have now, if anybody here knows that: on paper there it stays. */
export const nowCalled = (to: Named | null, known: readonly Named[]): Named | null => (to && (known.find(({ key }) => key === to.key) ?? to));

/** `people`: who is in this room, and the player's friends. `nobody`: what it says if there is nobody to pick. `show` says whom it is for, by the name
 *  that they have now. */
export function mountPeople(people: () => readonly Named[], nobody: string, pick: (one: Named) => void): { list: HTMLElement; show(to: Named | null): Named | null } {
  const list = el('div', 'crtt-list');
  let shown = '';
  let all: Array<{ key: string; b: HTMLButtonElement }> = [];
  return {
    list,
    show(to) {
      // (Who it is for is on the list for as long as they are that, wherever they went.)
      const known = toPickFrom(people(), [...listContacts().map(({ pub, name }) => ({ key: pub, name })), ...(to ? [to] : [])], getIdentityPub());
      const now = JSON.stringify(known);
      if (now !== shown) {
        shown = now;
        all = known.map((one) => ({ key: one.key, b: button(one.name.toUpperCase(), () => pick(one)) }));
        list.replaceChildren(...(all.length > 0 ? all.map(({ b }) => b) : [el('span', 'crtd-dim', nobody)]));
      }
      for (const { key, b } of all) press(b, key === to?.key);
      return nowCalled(to, known);
    },
  };
}
