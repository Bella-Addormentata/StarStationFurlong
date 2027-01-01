/**
 * ✉️ TYPE's page for a letter on the computer desk (letters.ts): whom it is for, somebody in this room, a friend or another contact; and the sheet in the
 * middle of the window, on which the player writes. The printer puts it into an envelope and seals it: then only who it is for can open it.
 *
 * What it says is pinned by letters.test.ts.
 */

import { listContacts } from './contacts';
import { button, el, pane } from './crtCad';
import { press } from './crtPhotos';
import type { SheetPage, SheetPageDeps } from './crtPoster';
import { toPickFrom, type Named } from './crates';
import { getIdentityPub } from './keypair';
import { MAX_LETTER, fitOn, howLong } from './letters';
import { NO_LETTER, keepLetter, letterDraft, letterNow, type LetterDraft } from './lettersHere';

export const NOBODY_TO_WRITE_TO = 'NOBODY YET. YOU CAN WRITE TO WHOEVER IS IN THIS ROOM, AND TO YOUR CONTACTS, FROM ANYWHERE.';
/** What there is to say under it. */
export const letterWords = ({ to, text }: LetterDraft, isSealed: boolean): string => {
  const left = MAX_LETTER - howLong(text);
  if (!to) return 'PICK WHOM IT IS FOR.';
  const name = to.name.toUpperCase();
  return text.trim() === '' ? `WRITE TO ${name} UP HERE.` : isSealed ? `ONLY ${name} CAN OPEN IT. ${left === 0 ? 'THE SHEET IS FULL.' : `ROOM FOR ${left} MORE ${left === 1 ? 'LETTER' : 'LETTERS'}.`}` : `YOUR GAME HAS NO GOOD KEY OF ${name}, SO IT CAN'T BE SEALED FOR THEM.`;
};

/** `people`: who is in this room, and the player's friends. */
export function mountLetterPage({ changed, told, done }: SheetPageDeps, people: () => readonly Named[]): SheetPage {
  const change = (part: Partial<LetterDraft>): void => {
    if (!keepLetter({ ...letterDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const head = el('span', 'crtt-to');
  const anew = button('A NEW ONE', () => {
    change(NO_LETTER);
    text.focus({ preventScroll: true });
  });
  const list = el('div', 'crtt-list');
  const sheet = el('div', 'crtt-write');
  const [text, foot] = [el('textarea'), el('div', 'crtt-foot')];
  text.spellcheck = false;
  text.setAttribute('aria-label', 'The letter');
  const typed = (): void => {
    const fits = fitOn(text.value, text.selectionStart);
    if (fits.text !== text.value) {
      text.value = fits.text;
      text.setSelectionRange(fits.caret, fits.caret);
    }
    change({ text: fits.text });
  };
  // (A letter that is put together out of several keys isn't touched before it is done.)
  text.addEventListener('input', (e) => { if (!(e as InputEvent).isComposing) typed(); });
  text.addEventListener('compositionend', typed);
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Escape') return;
    e.preventDefault();
    done();
  });
  sheet.append(text, foot);

  let shown = '';
  let all: Array<{ key: string; b: HTMLButtonElement }> = [];
  function showPeople(to: Named | null): void {
    // (Who it is for is on the list for as long as they are that, wherever they went.)
    const known = toPickFrom(people(), [...listContacts().map(({ pub, name }) => ({ key: pub, name })), ...(to ? [to] : [])], getIdentityPub());
    const now = JSON.stringify(known);
    if (now !== shown) {
      shown = now;
      all = known.map((one) => ({ key: one.key, b: button(one.name.toUpperCase(), () => {
        change({ to: one });
        // (The arrow keys go from button to button: this is their way onto the sheet.)
        text.focus({ preventScroll: true });
      }) }));
      list.replaceChildren(...(all.length > 0 ? all.map(({ b }) => b) : [el('span', 'crtd-dim', NOBODY_TO_WRITE_TO)]));
    }
    for (const { key, b } of all) press(b, key === to?.key);
  }
  return {
    file: [head, anew],
    left: [pane('WHOM IS IT FOR', list)],
    sheet,
    refresh() {
      const draft = letterDraft();
      if (document.activeElement !== text && text.value !== draft.text) text.value = draft.text;
      head.textContent = draft.to ? `A LETTER FOR ${draft.to.name.toUpperCase()}` : 'A LETTER';
      showPeople(draft.to);
      foot.textContent = letterWords(draft, letterNow() !== null);
    },
    unmount() {},
  };
}
