/**
 * 📒 At a guest book: a panel beside it with what guests wrote, the last first, and a field to write in it. What it says is guestsPanel.ts's, and guestsHere.ts
 * does it.
 *
 * Pinned by guestBook.test.ts.
 */

import type { PageKind } from './bookKinds';
import { mountWriting } from './crtWriting';
import { me } from './cratesHere';
import type { DeviceUI } from './devices';
import { MAX_ENTRY } from './guestBook';
import { guestsHeadHtml, guestsListHtml, roomLeft, tearRefusal, writeRefusal } from './guestsPanel';
import { guestsRoom } from './guestsDoc';
import { guestBookIn, guestsOf, guestsSaid, noteSeen, ownToday, tearOut, writeIn } from './guestsHere';
import { PANEL_CSS, panelButton, showLive } from './machinePanel';
import type { PosterUIDeps } from './posterUI';
import { downRefusal, posterAwayWords } from './posterPanel';
import { posterAt, takeDown } from './postersHere';

/** What they began to write in one, and haven't put in it yet: the same book in another room is another one. */
const begun = new Map<string, string>();
const draftOf = (kind: PageKind): string => `${guestsRoom()} ${kind}`;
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
      const book = (): PageKind | null => at()?.kind ?? null;
      const field = mountWriting('What you write in it', MAX_ENTRY, (text) => {
        const kind = book();
        if (kind) begun.set(draftOf(kind), text);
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
      // (From one button here to the next, and back to the field: elsewhere this key is the phone's.)
      panel.addEventListener('keydown', (e) => { if (e.key === 'Tab') e.stopPropagation(); });
      panel.append(head, form, list);
      host.appendChild(panel);
      /** What they began to write, or else what they wrote in it today. */
      const fill = (anyway = false): void => {
        const kind = book();
        if (kind) field.show(begun.get(draftOf(kind)) ?? ownToday(kind)?.text ?? '', anyway);
      };
      let said = '';
      // (What book that is, and what stands in it, may be on its way here for a while yet.)
      shows = [
        () => {
          fill();
          const kind = book();
          if (!kind || said === (said = guestsSaid())) return;
          noteSeen(kind);
        },
        showLive(head, {
          html() {
            const kind = book();
            return guestsHeadHtml({ crate: at()?.crate ?? null, book: kind && guestBookIn(kind), entries: kind ? guestsOf(kind).length : 0, now: Date.now() });
          },
          press() {},
        }),
        showLive(under, {
          html() {
            const kind = book();
            form.style.display = kind && guestBookIn(kind) ? 'flex' : 'none';
            return `<span style="font-size:11px; color:#b8a57a;">${roomLeft(field.text.value)}</span>${panelButton(kind && ownToday(kind) ? 'CHANGE IT' : 'WRITE IT IN', 'write')}`;
          },
          press() {
            const kind = book();
            if (!kind) return;
            const why = writeIn(kind, field.text.value);
            refused = why ? writeRefusal(why) : '';
            if (why) return;
            begun.delete(draftOf(kind));
            fill(true);
          },
        }),
        showLive(list, {
          html() {
            if (Date.now() > until) sure = '';
            const kind = book();
            return guestsListHtml({ crate: at()?.crate ?? null, entries: kind ? guestsOf(kind) : [], me: me().key, edits: editsRoom(), sure, refused, now: Date.now() });
          },
          async press(what) {
            const [does, key, kind] = [what.slice(0, 5), what.slice(5), book()];
            if (does === 'tear:' && kind) {
              if (sure !== key) [sure, until] = [key, Date.now() + SURE_MS];
              else {
                const why = tearOut(kind, key, editsRoom());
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
      fill(true);
      shows.forEach((show) => show());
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
