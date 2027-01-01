/**
 * 🗒️ All that TYPE on the desk computer (crtTypeApp.ts) makes that is one sheet, and in no time: what its button says, the page on which the player makes
 * it, and what there is to say of it once it is printed. What they give away comes out as a strip of several, from one stack of paper. 📔 And a story, which
 * is a bundle of pages, and bound then, but they write it themselves, too.
 *
 * What it says is pinned by crtTypeApp.test.ts.
 */

import { isSingle, nameOfSingle, type Print, type Single } from './books';
import { planNow } from './blueprintsHere';
import { cardNow } from './cardsHere';
import type { Named } from './crates';
import { mountCardPage } from './crtCard';
import { mountDiplomaPage } from './crtDiploma';
import { mountLetterPage } from './crtLetter';
import { mountNewsPage } from './crtNews';
import { mountPlanPage } from './crtPlan';
import { mountPosterPage, type SheetPage, type SheetPageDeps } from './crtPoster';
import { mountBannerPage, mountGuestsPage, mountMenuPage, mountSignPage, mountTagPage } from './crtSigns';
import { mountStoryPage } from './crtStory';
import { mountTicketPage } from './crtTicket';
import { diplomaNow } from './diplomasHere';
import { guestsNow } from './guestsHere';
import { letterNow } from './lettersHere';
import { newsNow } from './newsHere';
import { drafted, posterDraft } from './posterDraft';
import { bannerNow, menuNow, signNow, tagNow } from './signsHere';
import { storyNow } from './storiesHere';
import { A_STRIP } from './tickets';
import { ticketNow, ticketsPrinted } from './ticketsHere';

export type SheetOn = Single['what'] | 'story';
interface OneSheet {
  button: string;
  /** What it is called on the line at the bottom. */
  called: string;
  /** What there is to do with one later. */
  then: string;
  /** It as it would be printed now. */
  now(): Print | null;
  mount(deps: SheetPageDeps, people: () => readonly Named[]): SheetPage;
  /** So many come out of one stack of paper, if that isn't one. */
  strip?: number;
  /** Nobody needs several of it at once. */
  one?: true;
  /** What there is to do now with so many that were printed… */
  printed(many: number): string;
  /** …and what else there is to do about it. */
  done?(is: Print, many: number): void;
}

const onWall = (many: number): string => `PRINTED. ${many > 1 ? `ALL ${many} ARE` : 'IT IS'} IN YOUR PACK: `;
const PHONE = 'FROM THE PACK PAGE OF YOUR PHONE';

export const SHEETS: Readonly<Record<SheetOn, OneSheet>> = {
  story: {
    button: 'STORY OR PHOTO ALBUM', called: 'STORY', now: () => storyNow(), mount: mountStoryPage,
    then: 'BIND THE PAGES AT A WORKBENCH. WHOEVER HAS IT READS IT PAGE BY PAGE. PUT IT ON A BOOKSHELF, AND EVERYBODY CAN.',
    printed: () => 'PRINTED. THE PAGES ARE IN YOUR PACK: BIND THEM AT A WORKBENCH',
  },
  poster: {
    button: 'POSTER OR CALENDAR', called: 'POSTER', now: () => drafted(posterDraft()), mount: mountPosterPage,
    then: 'HANG IT UP FROM THE PACK PAGE OF YOUR PHONE, IN A ROOM THAT YOU MAY EDIT.',
    printed: (many) => `${onWall(many)}HANG ${many > 1 ? 'THEM' : 'IT'} UP ${PHONE}`,
  },
  news: {
    button: 'NEWSPAPER', called: 'NEWSPAPER', now: () => newsNow(), mount: mountNewsPage,
    then: 'GIVE IT TO THE OTHERS FROM THE PACK PAGE OF YOUR PHONE: THEY READ IT THERE. OR HANG IT UP.',
    printed: (many) => `${onWall(many)}GIVE ${many > 1 ? 'THEM' : 'IT'} AWAY OR HANG ${many > 1 ? 'ONE' : 'IT'} UP ${PHONE}`,
  },
  letter: {
    button: 'LETTER', called: 'LETTER', now: () => letterNow(), mount: mountLetterPage, one: true,
    then: 'ON THE PACK PAGE OF YOUR PHONE YOU GIVE IT TO THEM, OR PUT IT IN A CRATE THAT GOES TO THEIR STATION. WHOEVER BRINGS THAT CAN BE PAID FOR IT.',
    printed: () => `PRINTED AND SEALED. IT IS IN YOUR PACK: GIVE IT TO THEM OR SEND IT ${PHONE}`,
  },
  ticket: {
    button: 'TICKETS', called: 'TICKET', now: () => ticketNow(), mount: mountTicketPage, strip: A_STRIP,
    then: 'GIVE THEM AWAY FROM THE PACK PAGE OF YOUR PHONE, OR SWAP THEM. WHOEVER HAS ONE HANDS IT IN WHERE YOU ARE: THAT PUNCHES IT, AND YOU HEAR OF IT. EACH IS GOOD ONCE.',
    printed: (many) => `PRINTED. ${many} TICKETS ARE IN YOUR PACK, TO GIVE AWAY OR TO SWAP`,
    done: (is, many) => { if (is.what === 'ticket') void ticketsPrinted(is, many); },
  },
  diploma: {
    button: 'DIPLOMA', called: 'DIPLOMA', now: () => diplomaNow(), mount: mountDiplomaPage, one: true,
    then: 'GIVE IT TO THEM FROM THE PACK PAGE OF YOUR PHONE: THEY HANG IT ON THEIR WALL. WHOEVER LOOKS AT IT THERE SEES WHETHER YOU SIGNED IT.',
    printed: () => `PRINTED AND SIGNED. IT IS IN YOUR PACK: GIVE IT TO THEM ${PHONE}`,
  },
  bizcard: {
    button: 'BUSINESS CARDS', called: 'CARD', now: () => cardNow(), mount: mountCardPage, strip: A_STRIP,
    then: 'GIVE THEM AWAY FROM THE PACK PAGE OF YOUR PHONE. WHOEVER HAS ONE ADDS YOU TO THEIR CONTACTS WITH IT THERE, AND CAN SEND YOU LETTERS THEN.',
    printed: (many) => `PRINTED. ${many} CARDS ARE IN YOUR PACK, TO GIVE AWAY`,
  },
  sign: {
    button: 'SIGN', called: 'SIGN', now: () => signNow(), mount: mountSignPage,
    then: 'HANG IT UP FROM THE PACK PAGE OF YOUR PHONE, IN A ROOM THAT YOU MAY EDIT. IN EDIT ROOM YOU MOVE IT TO WHERE IT BELONGS, LIKE BESIDE A DOOR.',
    printed: (many) => `${onWall(many)}HANG ${many > 1 ? 'THEM' : 'IT'} UP ${PHONE}`,
  },
  menu: {
    button: 'MENU', called: 'MENU', now: () => menuNow(), mount: mountMenuPage,
    then: 'HANG IT UP BY THE BAR FROM THE PACK PAGE OF YOUR PHONE. WHAT IT SAYS THAT THINGS COST IS FOR YOU AND YOUR GUESTS TO SETTLE.',
    printed: (many) => `${onWall(many)}HANG ${many > 1 ? 'THEM' : 'IT'} UP ${PHONE}`,
  },
  banner: {
    button: 'BANNER', called: 'BANNER', now: () => bannerNow(), mount: mountBannerPage,
    then: 'HANG IT UP FROM THE PACK PAGE OF YOUR PHONE, IN A ROOM THAT YOU MAY EDIT. IT GOES HIGH UP ON A WALL, OVER ALL THAT IS THERE.',
    printed: (many) => `${onWall(many)}HANG ${many > 1 ? 'THEM' : 'IT'} UP ${PHONE}`,
  },
  guests: {
    button: 'GUEST BOOK', called: 'GUEST BOOK', now: () => guestsNow(), mount: mountGuestsPage, one: true,
    then: 'HANG IT UP FROM THE PACK PAGE OF YOUR PHONE, IN A ROOM THAT YOU MAY EDIT. EVERYBODY WHO COMES BY CAN WRITE IN IT, AND YOU HEAR OF IT.',
    printed: () => `PRINTED. IT IS IN YOUR PACK: HANG IT UP ${PHONE}`,
  },
  plan: {
    button: 'BLUEPRINT OF THIS ROOM', called: 'BLUEPRINT', now: () => planNow(), mount: mountPlanPage,
    then: 'WHOEVER HAS IT BUILDS THE SAME IN A ROOM THAT THEY MAY EDIT, FROM THE PACK PAGE OF THEIR PHONE. IT IS NOT USED UP. OR HANG IT UP.',
    printed: (many) => `${onWall(many)}GIVE ${many > 1 ? 'THEM' : 'IT'} TO WHOEVER IS TO BUILD THE SAME ROOM`,
  },
  tag: {
    button: 'LABELS FOR CRATES', called: 'LABEL', now: () => tagNow(), mount: mountTagPage, strip: A_STRIP,
    then: 'GO TO A CRATE OF YOURS AND STICK ONE ON IT. EVERYBODY SEES IT THERE.',
    printed: (many) => `PRINTED. ${many} LABELS ARE IN YOUR PACK: GO TO A CRATE OF YOURS, AND STICK ONE ON IT`,
  },
};
export const ALL_SHEETS = Object.entries(SHEETS) as ReadonlyArray<[SheetOn, OneSheet]>;
/** So many come out of one stack of paper. */
export const stripOf = (is: Single): number => SHEETS[is.what].strip ?? 1;
/** What the line at the bottom says of it: "TICKET", and what that one is called. */
export const calledNow = (which: SheetOn): [string, string] => {
  const is = SHEETS[which].now();
  return [SHEETS[which].called, is ? (isSingle(is) ? nameOfSingle(is) : is.title).toUpperCase() : 'A NEW ONE'];
};
