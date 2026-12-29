/**
 * 📋 What there is to bring, at all stations: one list of it, on the market's board (step 4 of the market; the
 * plan of 2026-12-28: "Show open delivery jobs of all stations as one list, which the game doesn't have yet").
 *
 * A job is an entry on the board (market.ts Entry) that whose crate it is, 🛢️ or gas can, signed: where it
 * stands, where it goes (freight.ts), and what whoever brings it gets. It names no crate, as that is called
 * something else in every room, but the moment that it was sent, which stays the same all the way.
 *
 * Whoever takes it along signs what became of it: that they have it, that they set it down somewhere on the
 * way, and that it is there. By that everybody can tell what is still to be brought, and from where. The last
 * word counts, whoever's it is, and all of it is only what somebody says: nobody gets anything by it. What a
 * crate pays, it pays as it is set down where it goes, whatever the list says.
 *
 * Pure: no DOM, no docs. Pinned by marketJobs.test.ts. (jobsHere.ts signs these things for the player.)
 */

import { CRATE_LIMIT, isCan, type Crate, type CrateLabel } from './crates';
import { goesTo } from './freight';
import { aboutOf, hasJust, isName, isOpen, named, playerName, saysWhere, type Board, type Entry, type Signed, type Where } from './market';
import { ORES, eachOre, oreTotal, type OreCount } from './ore';

/** What its owner says of it. */
export interface JobTerms {
  /** When it was sent, by its owner's clock (crates.ts CrateLabel `to`). */
  sent: number;
  /** How often it had arrived before, and who brought it took it up again. */
  again: number;
  what: 'crate' | 'can';
  /** Where it stands, and where it goes. */
  from: Where;
  to: Where;
  /** What whoever brings it gets. */
  pays: OreCount;
}

type Head = Pick<Entry, 'id' | 'rev' | 'from' | 'until'>;

export interface Job extends JobTerms {
  /** Whose it is, and what they were called. */
  owner: string;
  name: string;
  entry: Head;
}

/** What somebody who took it along says of that. */
export interface Brings {
  owner: string;
  sent: number;
  /** Where they set it down, if they did: it is there now… */
  at?: Where;
}
export interface Brought extends Brings {
  who: string;
  name: string;
  /** …and has arrived with that. */
  came: boolean;
  entry: Head;
}

/** Which way of whose crate that is, as freight.ts wayOf has it. */
export const jobKey = ({ owner, sent }: Pick<Job, 'owner' | 'sent'>): string => `${sent} ${owner}`;

/** Is it on the list? Its owner says so on the crate, or else it is if it pays something. */
export const isOnList = (label: CrateLabel): boolean => goesTo(label) !== null && (label.to!.list?.on ?? label.pays !== undefined);

/** …and with this it is, or is not, as they said then. */
export const withList = (label: CrateLabel, on: boolean, at: number): CrateLabel => (label.to ? { ...label, to: { ...label.to, list: { on, at } } } : label);

// ── On the board ─────────────────────────────────────────────────────────────

const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isKey = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const kinds = ORES.map(({ kind }) => kind);

/** That much ore, by its kinds, each of them only where there is any. */
const asPay = (value: unknown): OreCount | null => {
  const ore = Object(value) as Record<string, unknown>;
  if (!Object.entries(ore).every(([kind, n]) => (kinds as string[]).includes(kind) && isTime(n) && n <= CRATE_LIMIT)) return null;
  const pays = eachOre((kind) => (ore[kind] as number | undefined) ?? 0);
  return oreTotal(pays) <= CRATE_LIMIT ? pays : null;
};

const asWhere = (value: unknown): Where | null => (hasJust(value, ['region', 'place']) && saysWhere(value as { region: unknown; place: unknown })
  ? { region: value.region as string, place: named(value.place as Where['place']) } : null);

/** What an entry has of these terms… */
export function jobIn({ sent, again, what, from, to, pays }: JobTerms): Record<string, unknown> {
  const spot = ({ region, place }: Where): Where => ({ region, place: named(place) });
  return { job: { sent, ...(again > 0 && { again }), what, from: spot(from), to: spot(to), pays: Object.fromEntries(kinds.filter((kind) => pays[kind] > 0).map((kind) => [kind, pays[kind]])) } };
}
/** …and of what became of it. */
export const bringsIn = ({ owner, sent, at }: Brings): Record<string, unknown> => ({ brings: { owner, sent, ...(at && { at: { region: at.region, place: named(at.place) } }) } });

const HEAD = ['v', 'seller', 'id', 'rev', 'from', 'until', 'state', 'sig', 'name'];
const headOf = ({ id, rev, from, until }: Entry): Head => ({ id, rev, from, until });

/** The job in an entry, or null for none that is open, or that this version of the game can read. */
export function asJob(entry: Signed): Job | null {
  if (!hasJust(entry, [...HEAD, 'job']) || entry.v !== 1 || !isOpen(entry) || !isName(entry.name)) return null;
  const { again = 0, ...job } = Object(entry.job) as Record<string, unknown>;
  if (!hasJust(job, ['sent', 'what', 'from', 'to', 'pays']) || !(again === 0 || isTime(again))) return null;
  const [from, to, pays] = [asWhere(job.from), asWhere(job.to), asPay(job.pays)];
  if (!isTime(job.sent) || (job.what !== 'crate' && job.what !== 'can') || !from || !to || !pays) return null;
  return { sent: job.sent, again, what: job.what, from, to, pays, owner: entry.seller, name: playerName(entry.name), entry: headOf(entry) };
}

/** …and what became of one, if that is in it. */
export function asBrought(entry: Signed): Brought | null {
  if (!hasJust(entry, [...HEAD, 'brings']) || entry.v !== 1 || (!isOpen(entry) && entry.state !== CAME) || !isName(entry.name)) return null;
  const { at: where, ...brings } = Object(entry.brings) as Record<string, unknown>;
  const at = where === undefined ? undefined : asWhere(where);
  if (!hasJust(brings, ['owner', 'sent']) || !isKey(brings.owner) || !isTime(brings.sent) || at === null) return null;
  return { owner: brings.owner, sent: brings.sent, ...(at && { at }), who: entry.seller, name: playerName(entry.name), came: entry.state === CAME, entry: headOf(entry) };
}
/** How an entry ends with which it has arrived, and one that its owner took off the list. */
export const CAME = 'came';
export const OFF = 'off';

// ── What there is to bring ───────────────────────────────────────────────────

/** A job, and what became of it as far as anybody says. */
export interface OpenJob {
  job: Job;
  /** Where it stands, by the last word on that; or where it was before somebody took it along, or brought it. */
  at: Where;
  /** Who has it with them, or says that it has arrived. */
  has: Brought | null;
  /** When the last word on it was signed, by whichever clock. */
  last: number;
}

/** What is on the board of that, each once. (A second computer of its owner's may have signed another.) */
export function openJobs(entries: readonly Signed[]): OpenJob[] {
  const jobs = new Map<string, Job>();
  /** The last word on each, and the last that says where on the way it is. */
  const [words, places] = [new Map<string, Brought>(), new Map<string, Brought>()];
  const isLater = (one: { entry: Head }, other: { entry: Head } | undefined): boolean =>
    !other || one.entry.from > other.entry.from || (one.entry.from === other.entry.from && one.entry.id > other.entry.id);
  for (const entry of entries) {
    const job = aboutOf(entry) === 'job' ? asJob(entry) : null;
    if (job && isLater(job, jobs.get(jobKey(job)))) jobs.set(jobKey(job), job);
    const brought = aboutOf(entry) === 'brings' ? asBrought(entry) : null;
    for (const last of brought ? (brought.at && !brought.came ? [words, places] : [words]) : []) if (isLater(brought!, last.get(jobKey(brought!)))) last.set(jobKey(brought!), brought!);
  }
  return [...jobs].map(([key, job]) => {
    // (Its owner has seen it since where they say that it is.)
    const [last, place] = [words, places].map((all) => all.get(key)).map((word) => (word && word.entry.from > job.entry.from ? word : null));
    return { job, at: place?.at ?? job.from, has: last && (last.came || !last.at) ? last : null, last: (last ?? job).entry.from };
  });
}

let shown: { of: Board | null; jobs: OpenJob[] } = { of: null, jobs: [] };
/** …of this board: worked out once, as it stays the same until something changes. */
export function jobsOn(board: Board | null): OpenJob[] {
  if (shown.of !== board) shown = { of: board, jobs: board ? openJobs(board.jobs) : [] };
  return shown.jobs;
}

/** Do these two say the same, whatever the places are called? */
export const isSameJob = (one: JobTerms, other: JobTerms): boolean =>
  one.sent === other.sent && one.again === other.again && one.what === other.what && one.from.place.room === other.from.place.room && one.to.place.room === other.to.place.room && kinds.every((kind) => one.pays[kind] === other.pays[kind]);

/** What there is to say of a crate, 🛢️ or a gas can, that stands here. */
export const jobOf = ({ id, label }: Pick<Crate, 'id' | 'label'>, pays: OreCount, from: Where, to: Where): JobTerms =>
  ({ sent: label.to!.at, again: label.to!.again ?? 0, what: isCan(id) ? 'can' : 'crate', from, to, pays });
