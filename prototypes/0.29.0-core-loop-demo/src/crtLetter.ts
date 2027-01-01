/**
 * ✉️ TYPE's page for a letter on the computer desk (letters.ts): whom it is for, somebody in this room, a friend or another contact; and the sheet in the
 * middle of the window, on which the player writes. The printer puts it into an envelope and seals it: then only who it is for can open it.
 *
 * What it says is pinned by letters.test.ts.
 */

import { button, el, pane } from './crtCad';
import { mountPeople } from './crtPeople';
import type { SheetPage, SheetPageDeps } from './crtPoster';
import type { Named } from './crates';
import { MAX_LETTER, howLong } from './letters';
import { mountWriting } from './crtWriting';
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
  const { list, show: showPeople } = mountPeople(people, NOBODY_TO_WRITE_TO, (to) => {
    change({ to });
    // (The arrow keys go from button to button: this is their way onto the sheet.)
    text.focus({ preventScroll: true });
  });
  const sheet = el('div', 'crtt-write');
  const foot = el('div', 'crtt-foot');
  const { text, show } = mountWriting('The letter', MAX_LETTER, (says) => change({ text: says }), done);
  sheet.append(text, foot);

  return {
    file: [head, anew],
    left: [pane('WHOM IS IT FOR', list)],
    sheet,
    refresh() {
      let draft = letterDraft();
      const to = showPeople(draft.to);
      // (They go by another name since.)
      if (to?.name !== draft.to?.name) keepLetter(draft = { ...draft, to });
      show(draft.text);
      head.textContent = draft.to ? `A LETTER FOR ${draft.to.name.toUpperCase()}` : 'A LETTER';
      foot.textContent = letterWords(draft, letterNow() !== null);
    },
    unmount() {},
  };
}
