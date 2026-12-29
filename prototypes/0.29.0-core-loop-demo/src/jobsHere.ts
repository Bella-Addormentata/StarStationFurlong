/**
 * 📋 The player's part in the list of all that is to be brought (marketJobs.ts), which their game does by itself
 * as it sees what is going on around them, once a second:
 *
 * What they send somewhere from this room is on the list for as long as it stands here, if it pays something, or
 * if they said so at the crate; and it is off it once they no longer send it, or their game knows that it has
 * arrived. What they pick up that is on the list, theirs or not, they sign that they have; and as soon as they
 * set it down, that it stands there, or has arrived.
 *
 * All of that is kept on their own computer until the board is open (marketBoard.ts). Nothing of what is not on
 * the list is told to anybody.
 *
 * Pinned by jobsHere.test.ts, with several games.
 */

import { cargo } from './arms';
import type { Crate, CrateLabel } from './crates';
import { crateOf, crates, isOnItsWay, writeCrate } from './cratesDoc';
import { isMine } from './cratesHere';
import { roomStateHere } from './croupier';
import { goesTo, paysNow, wayOf, whoEnded } from './freight';
import { getIdentityPub } from './keypair';
import { MOST_OPEN, aboutOf, type Signed, type Where } from './market';
import { boardView, myEntries, onBoardChange, tellBoard } from './marketBoard';
import { CAME, OFF, asBrought, asJob, bringsIn, isOnList, isSameJob, jobIn, jobKey, jobOf, jobsOn, withList, type Brought, type Job, type OpenJob } from './marketJobs';
import { placeName } from './marketList';
import { spotAt, spotHere } from './marketWay';
import { buildRoomId } from './moduleBuildDoc';
import { inArms, waysOver } from './orePack';

/** All that is on the board of that now, but for what is by players who are BLOCKed. */
export const jobsNow = (): OpenJob[] => jobsOn(boardView());

const isInTime = (entry: Signed): boolean => entry.until > Date.now();
/** The player's own that are on the list… */
export const myJobs = (): Job[] => myEntries().filter(isInTime).flatMap((entry) => asJob(entry) ?? []);
/** …and what they said of any that they took along. */
const myWords = (): Brought[] => myEntries().filter(isInTime).flatMap((entry) => asBrought(entry) ?? []);

/** Off the list with it. */
export function endJob({ sent, entry }: Job, state = 'back'): void {
  tellBoard({ job: { sent } }, { last: entry, state });
}

/** When they last took what they had sent at that time off it, wherever they were, or 0. */
const takenOff = (sent: number): number =>
  Math.max(0, ...myEntries().filter((entry) => isInTime(entry) && aboutOf(entry) === 'job' && entry.state === OFF && (Object(entry.job) as Partial<Job>).sent === sent).map(({ from }) => from));

/** The player's own crate, 🛢️ or gas can, is on the list from now on, or is not. */
export function setOnList(id: string, list: boolean): void {
  const crate = crateOf(id);
  if (!crate?.stands || !isMine(crate) || !roomStateHere() || !goesTo(crate.label) || isOnList(crate.label) === list) return;
  writeCrate(id, withList(crate.label, list, Math.max(Date.now(), takenOff(crate.label.to!.at))));
}

/** Is this one on it, or are as many of the player's on it as can be? */
export function listOf({ label }: Pick<Crate, 'label'>): 'on' | 'off' | 'full' {
  if (!isOnList(label)) return 'off';
  const mine = myJobs();
  return mine.length < MOST_OPEN || mine.some((job) => jobKey(job) === wayOf(label)) ? 'on' : 'full';
}

/** Take one of theirs off it, wherever they are. (At the crate it says so as well, if that is here, or once they
 *  come to it; or it would be back on the list the next moment.) */
export function takeOffList(job: Job): void {
  const here = crates().find((crate) => crate.stands && isMine(crate) && crate.label.to?.at === job.sent);
  if (here) setOnList(here.id, false);
  endJob(job, OFF);
}

// ── Once a second ────────────────────────────────────────────────────────────

/** Somebody says that they have brought this of the player's. */
export interface JobNews {
  job: Job;
  by: Brought;
}

export const jobWords = ({ job, by }: JobNews): string => `📮 ${by.name} says that your ${job.what === 'can' ? 'gas can' : 'crate'} has come to ${placeName(job.to.place)}.`;

const told = new Set<string>();

/** …of each of them once, for as long as the game runs. (Once they were there themselves, it is no longer on
 *  the list.) */
function newsOf(all: readonly OpenJob[]): JobNews[] {
  const me = getIdentityPub();
  return all.flatMap(({ job, has }) => {
    const which = `${jobKey(job)} ${job.again}`;
    if (job.owner !== me || !has?.came || told.has(which)) return [];
    told.add(which);
    return [{ job, by: has }];
  });
}

/** What was so when it was last looked at, … */
let looked = { about: '', at: -Infinity };
let isNews = true;
onBoardChange(() => { isNews = true; });
/** …and it is looked at so often anyway, ms. */
const AGAIN_MS = 15_000;

/** Looked at once a second (main.ts tendBuilds): the list hears what is new here, and the player what is new for
 *  them there. */
export function tendJobs(now = Date.now()): JobNews[] {
  noteJobs(now);
  return newsOf(jobsNow());
}

/** …and the list also right after they picked something up, or set it down (armsUI.ts), as they may be gone the
 *  next moment. */
export function noteJobs(now = Date.now()): void {
  const here = spotHere();
  if (!roomStateHere() || here?.place.room !== buildRoomId()) return;
  const held = cargo(inArms())?.crate?.label;
  const sent = crates().filter(({ label }) => label.to);
  const about = JSON.stringify([here.place.room, held?.to && wayOf(held), sent.map((crate) => [crate.id, crate.label, crate.stands, isOnItsWay(crate), paysNow(crate)])]);
  if (!isNews && about === looked.about && Math.abs(now - looked.at) < AGAIN_MS) return;
  isNews = false;
  looked = { about, at: now };
  const seen: Seen = { here, sent, held: held && isOnList(held) ? held : null, all: jobsNow(), now };
  if (held || sent.length > 0) tellWords(seen);
  tellOwn(seen);
}

/** What there is to go by. */
interface Seen {
  here: Where;
  /** All crates, 🛢️ and gas cans, of this room that were sent somewhere, those too that somebody took along. */
  sent: readonly Crate[];
  /** What it says on the one that the player has with them, if that is on the list. */
  held: CrateLabel | null;
  all: readonly OpenJob[];
  now: number;
}

const onBoard = ({ all }: Seen, key: string): OpenJob | undefined => all.find(({ job }) => jobKey(job) === key);

/** What became of what they took along. */
function tellWords(seen: Seen): void {
  const { here, held, sent } = seen;
  const words = myWords().filter(({ came }) => !came);
  const way = held ? wayOf(held) : '';
  const after = (key: string): number | undefined => onBoard(seen, key)?.last;
  if (held) {
    const last = words.find((one) => jobKey(one) === way);
    if (!last || last.at) tellBoard(bringsIn({ owner: held.by.key, sent: held.to!.at }), { last: last?.entry, after: after(way) });
  }
  for (const word of words) {
    const key = jobKey(word);
    const crate = key === way || word.at ? undefined : sent.find(({ label, stands }) => stands && wayOf(label) === key);
    if (crate) tellBoard(bringsIn({ owner: word.owner, sent: word.sent, at: here }), { last: word.entry, after: after(key), state: crate.label.came ? CAME : 'open' });
  }
}

/** Others say of a crate that stands here that it doesn't: since when, by its way. The room may be the last to
 *  hear of it, so that counts for a while. */
const doubts = new Map<string, number>();
const DOUBT_MS = 60_000;

/** Does that hold no longer? */
function isWrong(isDoubted: boolean, key: string, now: number): boolean {
  if (!isDoubted) return doubts.delete(key) && false;
  const since = doubts.get(key) ?? now;
  doubts.set(key, since);
  return Math.abs(now - since) >= DOUBT_MS;
}

/** What is theirs, and stands here to be brought somewhere, is on the list as it is now; and what no longer is to
 *  be brought is off it. */
function tellOwn(seen: Seen): void {
  const { here, sent, held, now } = seen;
  const over = waysOver();
  // (Two who are out of touch may both take it along, and one of them has brought it then.)
  const standing = sent.filter((crate) => crate.stands && isMine(crate) && isOnList(crate.label) && !whoEnded(crate.label, over));
  const mine = myJobs();
  if (standing.length + mine.length === 0) return;
  const isElsewhere = (key: string): boolean => {
    const { at, has } = onBoard(seen, key) ?? {};
    return !!has || (!!at && at.place.room !== here.place.room);
  };
  let left = MOST_OPEN - mine.length;
  for (const crate of standing) {
    const key = wayOf(crate.label);
    const terms = jobOf(crate, paysNow(crate), here, spotAt(goesTo(crate.label)!));
    const [own, ...more] = mine.filter((job) => jobKey(job) === key);
    more.forEach((job) => endJob(job));
    const { at, again = 0, list } = crate.label.to!;
    // (This room hasn't heard yet that it was taken along: they have seen it further on since.)
    if (own && own.again > again) continue;
    if (!own && takenOff(at) > (list?.at ?? at)) {
      setOnList(crate.id, false);
      continue;
    }
    const isOff = isWrong(!!own && isElsewhere(key), key, now);
    if (own ? isSameJob(own, terms) && !isOff : left < 1) continue;
    if (!own) left -= 1;
    tellBoard(jobIn(terms), { last: own?.entry, after: onBoard(seen, key)?.last });
  }
  const goesOn = new Set([...standing.map(({ label }) => wayOf(label)), ...(held ? [wayOf(held)] : [])]);
  for (const job of mine) {
    const key = jobKey(job);
    if (goesOn.has(key)) continue;
    const wasHere = job.from.place.room === here.place.room;
    const isAway = isElsewhere(key) || sent.some((crate) => wayOf(crate.label) === key && isOnItsWay(crate));
    if ((over.get(key)?.again ?? -1) >= job.again || (wasHere && !isAway)) endJob(job);
  }
}

export function forgetJobsForTest(): void {
  told.clear();
  doubts.clear();
  [looked, isNews] = [{ about: '', at: -Infinity }, true];
}
