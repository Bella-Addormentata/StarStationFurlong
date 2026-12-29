/**
 * 🏠 The player's part in the list of modules that companies sell (marketHomes.ts).
 *
 * What a company of theirs sells, their game puts on the market's board by itself, as soon as that is decided, unless
 * it is there already: at first whoever asked the others to sell it does, and if they aren't there, after a while
 * anybody else of them whose game knows where the module is. It is off the board by itself as the bids are over.
 *
 * Whoever finds one on the list can look up the company's book, and bid. That is the same bid as on the company's page
 * (companyView.ts), and lies in the same book.
 *
 * Pinned by homesHere.test.ts, with several games.
 */

import { bidFor, isIn } from './companyBook';
import { companyBook, lookFor, myCompanies, sign } from './companyBooks';
import { getIdentityPub } from './keypair';
import { boardUnread, boardView, myEntries, tellBoard, wantBoard } from './marketBoard';
import { asHome, forSaleOn, homeIn, homeKey, salesOpen, termsOfSale, type ForSale, type HomeTerms } from './marketHomes';
import { spotIn } from './marketWay';

/** All that is on the board of that now, but for what is by players who are BLOCKed. */
export const homesNow = (now = Date.now()): ForSale[] => forSaleOn(boardView(), companyBook, now);

/** Have the game look for the book of whose it is: it comes once somebody who has it plays at the same time. */
export const lookUp = ({ co }: Pick<ForSale, 'co'>): void => lookFor(co);

/** Bid that much for it. Why that can't be, or null. */
export function bidOn({ co, ask }: Pick<ForSale, 'co' | 'ask'>, units: number, myName: string): string | null {
  const company = companyBook(co);
  const question = company?.asks.find(({ id }) => id === ask);
  if (!company || !question) return 'Your game does not have its book.';
  const done = sign(bidFor(company, { key: getIdentityPub(), now: Date.now() }, myName, question, units));
  return 'error' in done ? done.error : null;
}

// ── Once a second ────────────────────────────────────────────────────────────

/** Whoever asked puts it up that long after their game finds it missing there; any other one of them so much later, by
 *  chance, as they hear of it all at once. */
const MINE_AFTER = 5_000;
const OTHERS_AFTER = 30_000;

/** Since when each has been missing on the board, and how long it may be until somebody else has put it up. */
const missing = new Map<string, { since: number; wait: number }>();

/** Looked at once a second (main.ts tendBuilds). */
export function tendHomes(now = Date.now()): void {
  const me = getIdentityPub();
  const selling = myCompanies().filter((company) => isIn(company, me)).flatMap((company) => salesOpen(company, now).map(([ask, sale]) => ({ company, ask, sale })));
  if (!selling.length) return missing.clear();
  wantBoard(now);
  const board = boardView(now);
  if (!board || boardUnread() > 0) return;
  const there = new Set(board.homes.flatMap((entry) => asHome(entry) ?? []).map(homeKey));
  for (const { company, ask, sale } of selling) {
    const at = spotIn(sale.room); // (their game may never have been there)
    const terms = at && termsOfSale(company, ask, sale, at);
    if (!terms || there.has(homeKey(terms))) {
      missing.delete(ask);
      continue;
    }
    const isMine = company.asks.some(({ id, by }) => id === ask && by === me);
    const { since, wait } = missing.get(ask) ?? { since: now, wait: isMine ? MINE_AFTER : OTHERS_AFTER * (1 + Math.random()) };
    missing.set(ask, { since, wait });
    if (Math.abs(now - since) < wait) continue;
    missing.delete(ask);
    putUp(terms);
  }
}

/** (It may be there by the player already, but with what no longer holds.) */
function putUp(terms: HomeTerms): void {
  const last = myEntries().flatMap((entry) => asHome(entry) ?? []).find(({ co, ask }) => co === terms.co && ask === terms.ask);
  tellBoard(homeIn(terms), { last: last?.entry, until: terms.until });
}

export function forgetHomesForTest(): void {
  missing.clear();
}
