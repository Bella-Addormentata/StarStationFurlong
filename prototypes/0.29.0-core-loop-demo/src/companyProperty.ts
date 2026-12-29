/**
 * 🏠 A company's own modules (companyBook.ts), as the player deals with them in the room they are in: they give
 * theirs to a company, for good, and take over one that its shareholders sold them, or that is left as the company is
 * closed.
 *
 * What counts is the module's deed (roomDeedDoc.ts), which lies in that room. Whoever is somewhere else hears of
 * it from the company's book. So each of these is signed in both, at once.
 *
 * What was bid is paid in crates that stand in the module: they are the company's from then on, with what is in them
 * (companyStores.ts). That and the deed are one change of the room's data. A changed game could take a module without
 * paying, as it could take anything else that lies in a room.
 *
 * Pinned by companyProperty.test.ts, and with several games by propertyRandom.test.ts.
 */

import { bring, canBring, isClosed, lend, took, turnAt, type Company, type Me } from './companyBook';
import { companyBook, companyHere, isOwnHere, roomHere, sign } from './companyBooks';
import { cratesToPay, payCompany } from './cratesHere';
import { getPlayerId } from './identity';
import { getIdentityPub } from './keypair';
import { bringToCompany, deedIn, takeFromCompany } from './roomDeedDoc';

const me = (): Me => ({ key: getIdentityPub(), now: Date.now() });

/** The module the player is in, which is theirs, is the company's from now on. False where it can't be. */
export function giveModule(co: string, name: string): boolean {
  const [here, company, lentTo] = [roomHere(), companyBook(co), companyHere()];
  if (!here || !company || !canBring(company, getIdentityPub(), Date.now())) return false; // (its book wouldn't have it)
  const { doc, id } = here;
  const deed = deedIn(doc, id)?.head;
  return doc.transact(() => {
    if (!bringToCompany(doc, id, co)) return false;
    if (lentTo && deed) sign(lend(lentTo, me(), id, name, deed, false)); // it is no longer theirs to lend
    sign(bring(company, me(), id, name, deedIn(doc, id)!.co!.by));
    return true;
  });
}

/** What the player can take over in the module they are in: by which question of whose it is, and what they have to pay. */
export interface ToTake {
  company: Company;
  ask: string;
  deed: string;
  /** Nothing for what is left of a company that is closed. */
  price?: { good: string; units: number; until: number };
}
export function toTakeHere(now = Date.now()): ToTake | null {
  const [here, company, key] = [roomHere(), companyHere(), getIdentityPub()];
  const deed = here && isOwnHere() ? deedIn(here.doc, here.id)?.co?.by : undefined;
  if (!company || !deed) return null;
  if (company.closes?.who === key && isClosed(company, now)) return { company, ask: company.closes.id, deed };
  for (const { id, sale } of company.asks) {
    const turn = sale?.deed === deed && !sale.taken ? turnAt(sale, now) : null;
    if (turn?.by === key) return { company, ask: id, deed, price: { good: sale!.good, units: turn.units, until: turn.until } };
  }
  return null;
}
/** How much of what they have to pay is in their crates here, and how many crates that takes. */
export function toPayWith({ good, units }: { good: string; units: number }): { units: number; crates: number } {
  const pay = cratesToPay(good, units);
  return { units: pay.units, crates: pay.crates.length };
}

/** They take it over, and pay what they bid. Why it didn't come to that, or null. */
export async function takeModule({ company, ask, deed, price }: ToTake): Promise<string | null> {
  const here = roomHere();
  if (!here) return 'You are in no room.';
  const { doc, id } = here;
  const take = (): boolean => doc.transact(() => {
    if (toTakeHere()?.ask !== ask || !takeFromCompany(doc, id, ask)) return false;
    doc.getMap('roomInfo').set('owner', getPlayerId());
    sign(took(company, me(), ask, deed));
    return true;
  });
  if (price) return payCompany(company.id, price.good, price.units, take);
  return take() ? null : 'It is not yours to take any more.';
}
