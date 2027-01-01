/**
 * 🎟️ TYPE's page for tickets on the computer desk (tickets.ts): what one is called, where and when, what it is good for, and an ink. They come out of the
 * printer on a strip, and each is good once.
 *
 * What it says is pinned by tickets.test.ts.
 */

import { button, el, nameInput, pane } from './crtCad';
import { press } from './crtPhotos';
import { inkName, mountSheet, type SheetPage, type SheetPageDeps } from './crtPoster';
import { INKS } from './posters';
import { GOOD_FOR, MAX_TICKET, MAX_TICKET_LINE } from './tickets';
import { NEW_TICKET, keepTicket, ticketDraft, ticketNow, type TicketDraft } from './ticketsHere';

export const EMPTY_TICKET = 'SAY WHAT IT IS CALLED, AND IT IS A TICKET.';

export function mountTicketPage({ changed, told, done }: SheetPageDeps): SheetPage {
  const change = (part: Partial<TicketDraft>): void => {
    if (!keepTicket({ ...ticketDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const big = nameInput('What the ticket is called', MAX_TICKET, (title) => change({ title }), done);
  const small = nameInput('Where and when', MAX_TICKET_LINE, (line) => change({ line }), done);
  [big.placeholder, small.placeholder] = ['MIDNIGHT DISCO', 'WHERE AND WHEN'];
  big.style.cssText = 'flex: 1 1 8em; width: 0; text-transform: none;';
  small.style.cssText = 'flex: 2 1 12em; width: 0; text-transform: none;';
  const anew = button('A NEW ONE', () => {
    change(NEW_TICKET);
    big.focus({ preventScroll: true });
  });
  const [goods, inks] = [el('div', 'crtt-list'), el('div', 'crtt-list')];
  const is = GOOD_FOR.map(({ good, name }) => ({ good, b: button(name, () => change({ good })) }));
  const inked = INKS.map((ink) => ({ ink, b: button(inkName(ink), () => change({ ink })) }));
  goods.append(...is.map(({ b }) => b));
  inks.append(...inked.map(({ b }) => b));
  const { sheet, show } = mountSheet(EMPTY_TICKET);
  return {
    file: [big, small, anew],
    left: [pane('GOOD FOR', goods), pane('INK', inks)],
    sheet,
    refresh() {
      const draft = ticketDraft();
      for (const [input, says] of [[big, draft.title], [small, draft.line]] as const) if (document.activeElement !== input) input.value = says;
      for (const { good, b } of is) press(b, good === draft.good);
      for (const { ink, b } of inked) press(b, ink === draft.ink);
      show(ticketNow());
    },
    unmount() {},
  };
}
