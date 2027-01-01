/**
 * 📇 TYPE's page for business cards on the computer desk (cards.ts): what the player does, one more line, and an ink. Their name is on it by itself.
 */

import { button, el, nameInput, pane } from './crtCad';
import { MAX_CARD_LINE, MAX_TRADE } from './cards';
import { NEW_CARD, cardDraft, cardNow, keepCard, type CardDraft } from './cardsHere';
import { press } from './crtPhotos';
import { inkName, mountSheet, type SheetPage, type SheetPageDeps } from './crtPoster';
import { INKS } from './posters';

export function mountCardPage({ changed, told, done }: SheetPageDeps): SheetPage {
  const change = (part: Partial<CardDraft>): void => {
    if (!keepCard({ ...cardDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const does = nameInput('What you do', MAX_TRADE, (title) => change({ title }), done);
  const more = nameInput('One more line', MAX_CARD_LINE, (line) => change({ line }), done);
  [does.placeholder, more.placeholder] = ['WHAT YOU DO', 'WHERE TO FIND YOU'];
  does.style.cssText = 'flex: 1 1 8em; width: 0; text-transform: none;';
  more.style.cssText = 'flex: 2 1 12em; width: 0; text-transform: none;';
  const anew = button('A NEW ONE', () => {
    change(NEW_CARD);
    does.focus({ preventScroll: true });
  });
  const inks = el('div', 'crtt-list');
  const inked = INKS.map((ink) => ({ ink, b: button(inkName(ink), () => change({ ink })) }));
  inks.append(...inked.map(({ b }) => b));
  const { sheet, show } = mountSheet();
  return {
    file: [does, more, anew],
    left: [pane('INK', inks)],
    sheet,
    refresh() {
      const draft = cardDraft();
      for (const [input, says] of [[does, draft.title], [more, draft.line]] as const) if (document.activeElement !== input) input.value = says;
      for (const { ink, b } of inked) press(b, ink === draft.ink);
      show(cardNow(draft));
    },
    unmount() {},
  };
}
