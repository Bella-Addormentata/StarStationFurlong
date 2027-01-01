/**
 * ✏️ Where the player writes something longer with TYPE on the desk computer: a letter (crtLetter.ts), or a page of a story (crtStory.ts). There is room
 * for so many letters, as a person counts them, and what is over goes off where they are writing.
 *
 * Pinned by letters.test.ts.
 */

import { el } from './crtCad';
import { fitOn } from './letters';

/** `done`: they are through with it. `show`: this is on it, if they aren't writing there just now, or `anyway`. */
export function mountWriting(label: string, most: number, write: (text: string) => void, done: () => void): { text: HTMLTextAreaElement; show(says: string, anyway?: boolean): void } {
  const text = el('textarea');
  text.spellcheck = false;
  text.setAttribute('aria-label', label);
  const typed = (): void => {
    const fits = fitOn(text.value, text.selectionStart, most);
    if (fits.text !== text.value) {
      text.value = fits.text;
      text.setSelectionRange(fits.caret, fits.caret);
    }
    write(fits.text);
  };
  // (What is put together out of several keys isn't touched before it is done.)
  text.addEventListener('input', (e) => { if (!(e as InputEvent).isComposing) typed(); });
  text.addEventListener('compositionend', typed);
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Escape') return;
    e.preventDefault();
    done();
  });
  return {
    text,
    show(says, anyway = false) {
      if ((anyway || document.activeElement !== text) && text.value !== says) text.value = says;
    },
  };
}
