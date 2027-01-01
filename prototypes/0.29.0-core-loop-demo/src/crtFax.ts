/**
 * 📠 The part of TYPE (crtTypeApp.ts) next to the printer that sends what is on the page to another room (faxHere.ts), and gives out what came in on this desk.
 *
 * What it says is pinned by faxes.test.ts.
 */

import { button, el, pane } from './crtCad';
import type { Print } from './books';
import { callUp, faxLine, faxesOn, numbers, pickedNumber, sendFax } from './faxHere';
import { NO_NUMBERS, faxWords, lineWords, sentWords } from './faxPanel';
import { getIdentityPub } from './keypair';
import { moveRefusal } from './cratePanel';
import { oreTotal, type SomeOre } from './ore';
import { takeOut } from './sacksHere';

/** What would go out now. */
export interface ToFax { is: Print; takes: SomeOre; many: number; ms: number; sheets: number }
export interface FaxPane {
  all: HTMLElement[];
  /** `now`: null for nothing that could go out just now. */
  refresh(now: ToFax | null): void;
  unmount(): void;
}

export function mountFaxPane(desk: string, { told, sent }: { told(words: string): void; sent(is: Print, many: number): void }): FaxPane {
  const [line, list] = [el('span'), el('div', 'crtt-list')];
  let [now, busy, shown, gone]: [ToFax | null, boolean, string, boolean] = [null, false, '', false];
  const nameOf = (room: string | null): string => numbers().find((one) => one.room === room)?.name ?? '';
  const send = button('FAX IT', () => {
    if (busy || !now || faxLine() !== 'ready') return;
    const [{ is, takes, many, ms, sheets }, name] = [now, nameOf(pickedNumber())];
    busy = true;
    told('');
    void sendFax(is, takes, many, { ms, sheets }).then((out) => {
      busy = false;
      if (out === 'sent' || out === 'later') sent(is, many);
      if (!gone) told(sentWords(out, name));
    });
  });
  const out = pane('FAX', line, list, send);
  const came = el('div', 'crtt-list');
  const tray = pane('IN THE PRINTER', came);
  /** The same buttons for as long as nothing about them changes. */
  const fill = (to: HTMLElement, all: ReadonlyArray<{ says: string; on?: boolean; press(): void }>): void => {
    const at = to.contains(document.activeElement) ? [...to.children].indexOf(document.activeElement!) : -1;
    to.replaceChildren(...all.map(({ says, on, press }) => {
      const b = button(says, press);
      if (on !== undefined) {
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', `${on}`);
      }
      return b;
    }));
    (to.children[at] as HTMLElement | undefined)?.focus({ preventScroll: true });
  };
  return {
    all: [tray, out],
    refresh(next) {
      now = next;
      const [all, to, faxes] = [numbers(), pickedNumber(), faxesOn(desk)];
      const is = JSON.stringify([all, to, faxes.map(({ id, ore, label }) => [id, label.at, oreTotal(ore)])]);
      if (is !== shown) {
        shown = is;
        fill(list, all.map(({ room, name }) => ({ says: name.toUpperCase(), on: room === to, press: () => { callUp(room === to ? null : room); told(''); } })));
        fill(came, faxes.map((fax) => ({
          says: `TAKE ${faxWords(fax, getIdentityPub()).toUpperCase()}`,
          press: () => void takeOut(fax.id).then((got) => {
            if (!gone) told(typeof got === 'string' ? moveRefusal(got).toUpperCase() : oreTotal(got.took) === 0 ? (oreTotal(got.rest) > 0 ? 'YOUR PACK IS FULL' : 'SOMEBODY ELSE HAS TAKEN IT') : 'YOU HAVE IT IN YOUR PACK');
          }),
        })));
      }
      tray.style.display = faxes.length > 0 ? '' : 'none';
      line.textContent = all.length === 0 ? NO_NUMBERS : busy ? `SENDING IT TO ${nameOf(to).toUpperCase()}…` : lineWords(faxLine(), nameOf(to));
      send.style.display = to === null ? 'none' : '';
      send.disabled = busy || !now || faxLine() !== 'ready';
    },
    unmount() {
      gone = true;
      callUp(null);
    },
  };
}
