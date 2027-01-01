/**
 * 📒 At a guest book: a panel beside it with what guests wrote, the last first, and a field to write in it. What it says is guestsPanel.ts's, and guestsHere.ts
 * does it.
 *
 * Pinned by guestBook.test.ts.
 */

import { mountWriting } from './crtWriting';
import { me } from './cratesHere';
import type { DeviceUI } from './devices';
import { MAX_ENTRY } from './guestBook';
import { guestsHeadHtml, guestsListHtml, roomLeft, tearRefusal, writeRefusal } from './guestsPanel';
import { guestBookIn, guestsOf, noteSeen, ownToday, tearOut, writeIn } from './guestsHere';
import { PANEL_CSS, panelButton, showLive } from './machinePanel';
import type { PosterUIDeps } from './posterUI';
import { downRefusal, posterAwayWords } from './posterPanel';
import { posterAt, takeDown } from './postersHere';

/** What they began to write in one, and haven't put in it yet. */
const begun = new Map<string, string>();
/** So long they have to press for the second time, ms. */
const SURE_MS = 5_000;

export function createGuestBookUI({ itemId, editsRoom, done }: PosterUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let shows: Array<() => void> = [];
  let [refused, sure, until] = ['', '', 0];
  const at = () => posterAt(itemId);
  return {
    mount(host) {
      panel = document.createElement('div');
      panel.id = 'device-guest-book';
      panel.style.cssText = PANEL_CSS;
      const [head, form, list] = [0, 1, 2].map(() => document.createElement('div'));
      for (const part of [head, form, list]) part.style.cssText = 'display:flex; flex-direction:column; gap:12px;';
      // ✏️ The field stays the same one, whatever else there is to say.
      const book = at()?.kind ?? null;
      const field = mountWriting('What you write in it', MAX_ENTRY, (text) => {
        if (book) begun.set(book, text);
        shows.forEach((show) => show());
      }, () => (document.activeElement as HTMLElement | null)?.blur());
      field.text.rows = 3;
      field.text.placeholder = 'It was nice here…';
      field.text.style.cssText = 'box-sizing:border-box; width:100%; resize:vertical; padding:8px 10px; border:1px solid rgba(212,168,75,0.4); border-radius:7px; background:#f4efe2; color:#2c2a33; font:inherit; font-size:12px; line-height:1.5;';
      const under = document.createElement('div');
      under.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:10px;';
      form.append(field.text, under);
      // (A click next to a button, or into the field, is none on the room: that would end it.)
      panel.addEventListener('click', (e) => e.stopPropagation());
      panel.append(head, form, list);
      host.appendChild(panel);
      if (book) field.show(begun.get(book) ?? ownToday(book)?.text ?? '', true);
      shows = [
        showLive(head, { html: () => guestsHeadHtml({ crate: at()?.crate ?? null, book: book && guestBookIn(book), entries: book ? guestsOf(book).length : 0, now: Date.now() }), press() {} }),
        showLive(under, {
          html: () => {
            form.style.display = book && guestBookIn(book) ? 'flex' : 'none';
            return `<span style="font-size:11px; color:#b8a57a;">${roomLeft(field.text.value)}</span>${panelButton(book && ownToday(book) ? 'CHANGE IT' : 'WRITE IT IN', 'write')}`;
          },
          press() {
            if (!book) return;
            const why = writeIn(book, field.text.value);
            refused = why ? writeRefusal(why) : '';
            if (why) return;
            begun.delete(book);
            noteSeen(book);
            field.show(ownToday(book)?.text ?? '', true);
          },
        }),
        showLive(list, {
          html: () => {
            if (Date.now() > until) sure = '';
            return guestsListHtml({ crate: at()?.crate ?? null, entries: book ? guestsOf(book) : [], me: me().key, edits: editsRoom(), sure, refused, now: Date.now() });
          },
          async press(what) {
            const [does, key] = [what.slice(0, 5), what.slice(5)];
            if (does === 'tear:' && book) {
              if (sure !== key) [sure, until] = [key, Date.now() + SURE_MS];
              else {
                const why = tearOut(book, key, editsRoom());
                [refused, sure] = [why ? tearRefusal(why) : '', ''];
              }
            } else if (what === 'down') {
              const by = at()?.crate.label.by;
              const why = await takeDown(itemId, editsRoom());
              refused = why ? downRefusal(why) : '';
              if (!why) done(!by || by.key === me().key ? '📒 You have it in your pack again. What is written in it is there again once it hangs in this room.' : posterAwayWords(by.name));
            }
          },
        }),
      ];
      if (book) noteSeen(book);
    },
    unmount() {
      panel?.remove();
      panel = null;
      shows = [];
    },
    // (Others write in it at the same time.)
    update: () => shows.forEach((show) => show()),
  };
}
