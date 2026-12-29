/**
 * 🏠 MODULES on the MARKET app (crtMarketApp.ts): those that companies sell to whoever bids most, each with where it
 * is and what is asked for it, the nearest first (marketHomes.ts). They are one line among the GOODS.
 *
 * What was bid so far is in the company's own book. Until the player's game has that, they can have it looked up here,
 * and then bid. Whoever has bid most pays in the module itself, on the company's page (companyView.ts).
 *
 * Pinned by crtMarketHomes.test.ts.
 */

import { BIDS_LATE, MOST_BID, TURN } from './companyBook';
import { lookedFor } from './companyBooks';
import { button, el, factsOf, line, listOf, stepper, write, type Page } from './crtMarketParts';
import { blockButton, placeButton, whoWords } from './crtMarketWho';
import { bidOn, homesNow, lookUp } from './homesHere';
import { getIdentityPub } from './keypair';
import type { GoodKind } from './market';
import { homeKey, type ForSale } from './marketHomes';
import { readFilter, setFilter } from './marketFilter';
import { REACHES, REACH_WORDS, WAY_WORDS, amount, codeOf, farther, inReach, leftWords, placeWords, span, type Filter, type Whereabouts } from './marketList';
import { tripWords, wayReader } from './marketWay';
import { getPlayerName } from './identity';

/** One of them, with where it is as seen from here. */
export interface HomeRow {
  home: ForSale;
  at: Whereabouts;
}

// ── What there is to show ────────────────────────────────────────────────────

/** The nearest first, and of those that are as near the one whose bids are over first. */
export const homesInOrder = (rows: readonly HomeRow[], filter: Pick<Filter, 'reach' | 'places'>): HomeRow[] =>
  rows.filter(({ at }) => inReach(at, filter)).sort((one, other) =>
    farther(one.at.way, other.at.way) || one.home.until - other.home.until || (homeKey(one.home) < homeKey(other.home) ? -1 : 1));

export function homeRows(): HomeRow[] {
  const all = homesNow();
  const whereIs = all.length ? wayReader() : null;
  return all.map((home) => ({ home, at: whereIs!(home.at) }));
}

// ── In words ─────────────────────────────────────────────────────────────────

const units = (n: number, { good }: ForSale): string => amount(n, good as GoodKind);
const bestOf = ({ known }: ForSale) => known?.sale.bids[0];
const isMine = (home: ForSale): boolean => bestOf(home)?.by === getIdentityPub();

/** What it stands at: "BID 55 FE-ORE", or what one has to bid at least. */
export const standsAt = (home: ForSale): string => {
  const best = bestOf(home);
  return best ? `${isMine(home) ? 'YOU BID' : 'BID'} ${units(best.units, home)}` : `FROM ${units(home.least, home)}`;
};
/** The least that one can bid now. */
export const leastNow = (home: ForSale): number => Math.max(home.least, (bestOf(home)?.units ?? 0) + 1);

/** Where it is: the station, as the room is what is for sale. */
export const whereWords = (at: Whereabouts): string => placeWords({ ...at, room: at.station ? '' : at.room });

/** How one gets it. */
export function homeHow({ home, at }: HomeRow): string {
  const [starts, lasts] = [span(BIDS_LATE), span(TURN)];
  return [
    !home.known ? 'THE BIDS ARE IN THE BOOK OF THE COMPANY. LOOK THAT UP TO SEE THEM, AND TO BID.'
      : isMine(home) ? `YOURS IS THE HIGHEST BID. IF NOBODY BIDS MORE, IT IS YOUR TURN ${starts} AFTER THE BIDS END: BRING WHAT YOU BID THERE IN CRATES WITHIN ${lasts}, AND TAKE THE MODULE OVER UNDER VENTURES ON YOUR PHONE.`
        : `WHOEVER BIDS MOST CAN HAVE IT. THEIR TURN STARTS ${starts} AFTER THE BIDS END: THEY BRING WHAT THEY BID THERE IN CRATES WITHIN ${lasts}, AND TAKE THE MODULE OVER UNDER VENTURES ON THE PHONE.`,
    at.way === 'here' ? 'IT IS THE MODULE YOU ARE IN.' : at.way === 'station' ? 'IT IS ON THIS STATION. YOU CAN WALK THERE.' : tripWords(home.at, at.way),
  ].join(' ');
}

// ── The pages ────────────────────────────────────────────────────────────────

/** All of them. `open`: one was picked, by its key. */
export function homesPage({ open, back, refresh }: { open: (key: string) => void; back: () => void; refresh: () => void }): Page {
  const place = stepper(REACHES, REACH_WORDS, () => readFilter().reach, (reach) => { setFilter({ reach }); refresh(); });
  const list = listOf(({ home }: HomeRow) => homeKey(home), ({ home }) => {
    const [name, bid, sub] = [el('b'), el('span'), el('span', 'sub')];
    const box = button('', () => open(homeKey(home)), 'crtk-item');
    box.append(name, bid, sub);
    return {
      box,
      show(row) {
        write(name, row.home.module.toUpperCase());
        write(bid, standsAt(row.home));
        write(sub, [WAY_WORDS[row.at.way], whereWords(row.at), row.home.company.toUpperCase(), leftWords(row.home.until, Date.now())].filter(Boolean).join(' · '));
      },
    };
  });
  const none = el('div', 'crtk-line');
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), el('span', 'crtk-head', 'MODULES FOR SALE')), line(place.box), list.box, none);
  return {
    box,
    show() {
      place.show();
      const all = homeRows();
      const there = homesInOrder(all, readFilter());
      list.show(there);
      write(none, there.length ? '' : all.length ? 'NOTHING THAT FITS. TRY EVERYWHERE.' : 'NO COMPANY SELLS A MODULE NOW.');
    },
  };
}

/** One of them, by its key, with all there is to say of it. (What it says may become better known while it is open: so
 *  it goes by the company and what that decided.) */
export function homePage(key: string, { back, refresh }: { back: () => void; refresh: () => void }): Page {
  let of = homesNow().find((home) => homeKey(home) === key);
  let row: HomeRow | undefined;
  const look = (): void => {
    const rows = homeRows();
    row = rows.find(({ home }) => of && homeKey(home) === homeKey(of)) ?? rows.find(({ home }) => home.known && home.co === of?.co && home.ask === of.ask);
    of = row?.home ?? of;
  };
  const [head, facts, how, said] = [el('div', 'crtk-head'), factsOf(), el('div', 'crtk-say'), el('div', 'crtk-line')];
  const place = placeButton(() => row?.at, refresh, 'WHERE IT IS');
  const block = blockButton(() => row?.home.who, back, refresh);
  let note = '';
  const find = button('LOOK UP ITS BOOK', () => {
    if (of) lookUp(of);
    refresh();
  });
  const input = el('input');
  input.type = 'number';
  input.setAttribute('aria-label', 'YOUR BID');
  /** The bid that they pressed BID for once: nobody can take one back, so it takes another press. */
  let sure = 0;
  input.addEventListener('input', () => {
    [sure, note] = [0, ''];
    refresh();
  });
  const bid = button('', () => {
    const n = Number(input.value);
    if (!of) return;
    if (!Number.isInteger(n) || n < leastNow(of) || n > MOST_BID) note = `BID ${units(leastNow(of), of)} AT LEAST, AND ${MOST_BID.toLocaleString('en-US')} AT MOST.`;
    else if (sure !== n) {
      sure = n;
      note = `YOU CANNOT TAKE A BID BACK. PRESS AGAIN TO BID ${units(n, of)}.`;
    } else {
      sure = 0;
      note = bidOn(of, n, getPlayerName())?.toUpperCase() ?? '';
      if (!note) input.value = '';
    }
    refresh();
  });
  const bidding = line(input, bid);
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), head), facts.box, how, bidding, said, line(find, place.box, block.box));
  return {
    box,
    show() {
      look();
      const [home, isKnown] = [row?.home, !!row?.home.known];
      for (const one of [facts.box, place.box]) one.hidden = !home;
      write(head, home ? home.module.toUpperCase() : 'NOT FOR SALE ANY MORE');
      write(how, row ? homeHow(row) : 'THE BIDS ARE OVER, OR ITS COMPANY DOES NOT SELL IT.');
      find.hidden = !home || isKnown;
      bidding.hidden = !home || !isKnown || isMine(home);
      block.box.hidden = !home || isKnown || home.who === getIdentityPub();
      const isLooking = !!home && !isKnown && lookedFor().includes(home.co);
      find.disabled = isLooking;
      write(said, note || (isLooking ? 'LOOKING FOR IT. IT COMES ONCE SOMEBODY WHO HAS IT PLAYS AT THE SAME TIME AS YOU.' : ''));
      said.hidden = !said.textContent;
      if (!home) return;
      write(bid, `${sure ? 'YES, BID' : 'BID'} ${codeOf(home.good as GoodKind)}`);
      input.placeholder = String(leastNow(home));
      const best = bestOf(home);
      facts.show([
        ['COMPANY', home.company.toUpperCase()],
        ['BIDS', !isKnown ? `FROM ${units(home.least, home)} ON` : best ? `${units(best.units, home)}, ${isMine(home) ? 'YOURS' : `OF ${home.known!.sale.bids.length}`}` : `NONE YET, FROM ${units(home.least, home)} ON`],
        ['UNTIL', leftWords(home.until, Date.now())],
        ['WHERE', whereWords({ ...row!.at, way: 'planet' })],
        ...(isKnown ? [] : [['SAYS', whoWords(home.who, home.name)] as const]),
      ]);
      place.show();
      block.show();
    },
  };
}
