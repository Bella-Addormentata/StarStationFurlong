/**
 * 🏬 The stores of companies: crates that belong to one (crates.ts `co`), wherever they stand.
 *
 * A player makes a crate of theirs the company's, with what is in it, and can't take that back. From
 * then on the company's book says who may open it (companyBook.ts): its managers, who may also
 * carry it somewhere else, and whoever they give the right STORES, for so many units a day of
 * whatever is in there. Everybody may put something in, as with any crate.
 *
 * How much somebody took out within a day is counted by their own game, over all crates of a company
 * and all rooms. What went in and out is written down in the room beside that (as for racks,
 * warehouseDoc.ts), for everybody in the company to see. Neither is proof against a game that somebody
 * has changed, no more than whose a crate is: anybody in a room can write into its records.
 *
 * Pinned by companyStores.test.ts, and with several games by storesRandom.test.ts.
 */

import type { Crate, CrateLabel } from './crates';
import { isCrate } from './crates';
import { crates } from './cratesDoc';
import { isIn, managerOf, mayTakeADay, type Company } from './companyBook';
import { companyBook, myCompanies } from './companyBooks';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { storageOf } from './playersHere';
import { newest, noted, type Line, type Log } from './warehouse';
import { logsOf, noteLog } from './warehouseDoc';

/** The company that it belongs to, as far as this game knows its book. */
const ownerOf = ({ id, label }: Pick<Crate, 'id' | 'label'>): Company | null => (label.co && isCrate(id) ? companyBook(label.by.key) : null);

/** The companies that the player can make one of their crates over to. */
export const companiesToGive = (): Company[] => myCompanies().filter((company) => isIn(company, getIdentityPub()));

/** What it says on a crate once it is the company's: nobody is named on it any more, and it goes nowhere. */
export const companysLabel = ({ id, name }: Pick<Company, 'id' | 'name'>, at: number, tag?: CrateLabel['tag']): CrateLabel => ({ by: { key: id, name }, at, opens: [], co: true, ...(tag && { tag }) });

/** Does the player manage the company that it belongs to? Those carry it, and take out what they like. */
export function managesIt(crate: Pick<Crate, 'id' | 'label'>, now = Date.now()): boolean {
  const company = ownerOf(crate);
  return company !== null && managerOf(company, getIdentityPub(), now) !== undefined;
}

// ── So much a day ────────────────────────────────────────────────────────────

const HOUR = 60 * 60_000;
/** What was taken out counts for so many hours, with the one that it was in. */
const COUNTS_FOR = 24;
const TOOK_KEY = 'ssf-company-took'; // [[company, hour, units], …]
const storage = storageOf();

type Took = [co: string, hour: number, units: number];
const isTook = (value: unknown): value is Took => Array.isArray(value) && typeof value[0] === 'string' && Number.isSafeInteger(value[1]) && Number.isSafeInteger(value[2]);
/** What this player took out of the stores of companies lately. */
function tookLately(now: number): Took[] {
  try {
    const all: unknown = JSON.parse(storage.getItem(TOOK_KEY) ?? '[]');
    return Array.isArray(all) ? all.filter(isTook).filter(([, hour]) => hour > Math.floor(now / HOUR) - COUNTS_FOR) : [];
  } catch {
    return [];
  }
}

/** How many units the player may take out of the company's crates in a day, and how many of those are left. */
export interface Allowance {
  day: number;
  left: number;
}
const NOTHING: Allowance = { day: 0, left: 0 };

export function allowanceOf(crate: Pick<Crate, 'id' | 'label'>, now = Date.now()): Allowance {
  const company = ownerOf(crate);
  return company ? allowanceIn(company, now) : NOTHING;
}
export function allowanceIn(company: Company, now = Date.now()): Allowance {
  const day = mayTakeADay(company, getIdentityPub(), now);
  if (day === 0 || day === Infinity) return { day, left: day };
  const took = tookLately(now).filter(([co]) => co === company.id).reduce((sum, [, , units]) => sum + units, 0);
  return { day, left: Math.max(0, day - took) };
}

/** So much of that is used up. */
export function noteTaken({ label }: Pick<Crate, 'label'>, units: number, now = Date.now()): void {
  if (!label.co) return;
  const hour = Math.floor(now / HOUR);
  const lately = tookLately(now);
  const same = lately.find(([co, at]) => co === label.by.key && at === hour);
  if (same) same[2] += units;
  else lately.push([label.by.key, hour, units]);
  try {
    storage.setItem(TOOK_KEY, JSON.stringify(lately));
  } catch {
    /* full: the pack is kept in the same place, so nothing was taken out then */
  }
}

// ── What went in and out ─────────────────────────────────────────────────────

/** Where the room keeps what was done with the crates of a company, beside its racks. */
const logOf = (co: string): string => `stores-${co}`;

/** Note what the player did with a crate, if it is a company's. */
export function noteInStores({ id, label }: Pick<Crate, 'id' | 'label'>, did: Line['did'], what: Line['what'], at = Date.now()): void {
  if (!label.co) return;
  const [key, log] = [getIdentityPub(), logOf(label.by.key)];
  const was = logsOf(log).find(({ by }) => by.key === key)?.lines ?? [];
  noteLog(log, { by: { key, name: getPlayerName() }, lines: noted(was, { did, at, crate: id, no: 0, what, share: 0 }) });
}

/** What was done here with the crates of a company last, the newest first. */
export const storesLog = (co: string): Array<Line & Pick<Log, 'by'>> => newest(logsOf(logOf(co)));

/** The crates of a company that stand in this room. */
export const storesHere = (co: string): Crate[] => crates().filter(({ id, label, stands }) => label.co === true && label.by.key === co && isCrate(id) && stands);
