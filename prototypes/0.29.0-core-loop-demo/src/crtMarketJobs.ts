/**
 * 📋 JOBS on the MARKET app (crtMarketApp.ts): what there is to bring at all stations, each with where it
 * stands, where it goes, and what whoever brings it gets (marketJobs.ts). First what is still to be brought, the
 * nearest first; then what somebody has with them already. Two filters say from where, and to where.
 *
 * Nothing is taken on here, and nobody has to say that they will: whoever picks the crate up has the job.
 *
 * Pinned by crtMarketJobs.test.ts.
 */

import { button, el, factsOf, line, listOf, stepper, write, type Page } from './crtMarketParts';
import { blockButton, placeButton, whoWords } from './crtMarketWho';
import { jobsNow, takeOffList } from './jobsHere';
import { getIdentityPub } from './keypair';
import { jobKey, type OpenJob } from './marketJobs';
import { readFilter, setFilter } from './marketFilter';
import { REACHES, REACH_WORDS, WAY_WORDS, agoWords, amount, farther, inReach, placeWords, type Filter, type Reach, type Whereabouts } from './marketList';
import { tripWords, wayReader } from './marketWay';
import { ORES, oreTotal, type OreCount } from './ore';

/** A job, with where it stands and where it goes, as seen from here. */
export interface JobRow extends OpenJob {
  from: Whereabouts;
  to: Whereabouts;
}

// ── What there is to show ────────────────────────────────────────────────────

const isTheirs = ({ job }: OpenJob): boolean => job.owner === getIdentityPub();

/** What is to be brought before what somebody has, then the nearest first; what pays the most of those that are
 *  as near, and the newest. (One that has arrived, as somebody says, is there for whose it is alone.) */
export function jobsInOrder(rows: readonly JobRow[], { from, to, places }: Pick<Filter, 'from' | 'to' | 'places'>): JobRow[] {
  return rows.filter((row) => (isTheirs(row) || !row.has?.came) && inReach(row.from, { reach: from, places }) && inReach(row.to, { reach: to, places })).sort((one, other) =>
    Number(one.has !== null) - Number(other.has !== null)
    || farther(one.from.way, other.from.way)
    || oreTotal(other.job.pays) - oreTotal(one.job.pays)
    || other.job.sent - one.job.sent
    || (jobKey(one.job) < jobKey(other.job) ? -1 : 1));
}

/** Worked out anew where something changed, and every few seconds, as the player and the ferries move. */
let looked: { of: readonly OpenJob[]; at: number; rows: JobRow[] } = { of: [], at: -Infinity, rows: [] };
const LOOK_MS = 5_000;

export function jobRows(now = performance.now()): JobRow[] {
  const of = jobsNow();
  if (of !== looked.of || now - looked.at >= LOOK_MS) {
    const whereIs = wayReader();
    looked = { of, at: now, rows: of.map((one) => ({ ...one, from: whereIs(one.at), to: whereIs(one.job.to) })) };
  }
  return looked.rows;
}

// ── In words ─────────────────────────────────────────────────────────────────

const payList = (pays: OreCount): string => ORES.filter(({ kind }) => pays[kind] > 0).map(({ kind }) => amount(pays[kind], kind)).join(', ');
const whatWords = ({ what }: OpenJob['job']): string => (what === 'can' ? 'GAS CAN' : 'CRATE');

/** One end of the way, in a word or two: the station, or what is nearer. */
export const endWords = ({ way, room, station }: Whereabouts, isFrom: boolean): string =>
  (way === 'here' && isFrom ? 'HERE' : (way === 'here' || way === 'station') && !isFrom ? 'THIS STATION' : (way === 'station' ? room : station) || room || station).toUpperCase();

/** Who has it, and since when. */
const hasWords = ({ has }: OpenJob, now: number): string => (!has ? '' : has.came ? `${has.name.toUpperCase()} SAYS IT IS THERE` : `${has.name.toUpperCase()} TOOK IT ${agoWords(has.entry.from, now)}`);

/** Where it is now, how one gets there, and what to do then. */
export function jobHow(row: JobRow, now = Date.now()): string {
  const { job, has, from, to, at } = row;
  if (has && !has.came) return `${hasWords(row, now)}. IT IS UP AGAIN IF THEY SET IT DOWN ON THE WAY.`;
  if (isTheirs(row)) return has ? `${hasWords(row, now)}. IT IS OFF THE LIST ONCE YOU HAVE BEEN THERE.` : 'IT WAITS FOR SOMEBODY WHO GOES THERE.';
  const isNear = from.way === 'here' || from.way === 'station';
  return [
    from.way === 'here' ? 'IT IS IN THIS ROOM: PICK IT UP.' : from.way === 'station' ? 'IT IS ON THIS STATION. YOU CAN WALK THERE AND PICK IT UP.' : tripWords(at, from.way),
    to.way === 'here' || to.way === 'station' ? 'IT GOES TO THIS STATION: BRING IT HERE.' : isNear && to.way === 'ferry' ? 'A FERRY THAT CALLS HERE GOES WHERE IT IS SENT.' : '',
    oreTotal(job.pays) > 0 ? 'YOU ARE PAID AS SOON AS YOU SET IT DOWN THERE.' : '',
  ].filter(Boolean).join(' ');
}

// ── The pages ────────────────────────────────────────────────────────────────

/** So many are shown at first, and with each MORE. */
const SHOWN = 50;

/** All of them. `open`: one was picked, by its key. `empty`: what the board says of itself while there is nothing. */
export function jobsPage({ open, refresh, empty }: { open: (key: string) => void; refresh: () => void; empty: () => string }): Page {
  const reach = (end: 'from' | 'to', words: string) => stepper<Reach>(
    REACHES, Object.fromEntries(REACHES.map((one) => [one, `${words} ${REACH_WORDS[one]}`])) as Record<Reach, string>, () => readFilter()[end], (one) => { setFilter({ [end]: one }); refresh(); });
  const [from, to] = [reach('from', 'FROM'), reach('to', 'TO')];
  let shown = SHOWN;
  const list = listOf(({ job }: JobRow) => jobKey(job), ({ job: { sent, owner } }) => {
    const [way, pay, sub] = [el('b'), el('span'), el('span', 'sub')];
    const box = button('', () => open(jobKey({ sent, owner })), 'crtk-item');
    box.append(way, pay, sub);
    return {
      box,
      show(row) {
        const [now, { job }] = [Date.now(), row];
        write(way, `${endWords(row.from, true)} ▸ ${endWords(row.to, false)}`);
        write(pay, oreTotal(job.pays) > 0 ? `PAYS ${payList(job.pays)}` : 'NO PAY');
        write(sub, [hasWords(row, now), whatWords(job), row.has ? '' : WAY_WORDS[row.from.way], isTheirs(row) ? 'YOURS' : job.name.toUpperCase(), `SENT ${agoWords(job.sent, now)}`].filter(Boolean).join(' · '));
        box.classList.toggle('gone', row.has !== null);
      },
    };
  });
  const more = button('MORE ▾', () => {
    shown += SHOWN;
    refresh();
  });
  const none = el('div', 'crtk-line');
  const box = el('div', 'crtk');
  box.append(line(from.box, to.box), list.box, more, none);
  return {
    box,
    show() {
      from.show();
      to.show();
      const filter = readFilter();
      const all = jobsInOrder(jobRows(), filter);
      list.show(all.slice(0, shown));
      more.hidden = all.length <= shown;
      write(none, all.length > 0 ? '' : jobRows().length === 0 ? empty() || 'NOTHING IS TO BE BROUGHT NOW. SEND A CRATE OF YOURS SOMEWHERE, AND SAY WHAT YOU PAY FOR IT: THEN IT IS HERE.'
        : (filter.from === 'mine' || filter.to === 'mine') && filter.places.length === 0 ? 'YOU HAVE NO PLACES YET. OPEN A JOB OR A LISTING AND ADD ITS STATION.' : 'NOTHING THAT FITS. TRY EVERYWHERE.');
    },
  };
}

/** One of them, by its key, with all there is to say of it. */
export function jobPage(key: string, { back, refresh }: { back: () => void; refresh: () => void }): Page {
  const rowNow = (): JobRow | undefined => jobRows().find(({ job }) => jobKey(job) === key);
  const [head, facts, how] = [el('div', 'crtk-head'), factsOf(), el('div', 'crtk-say')];
  const [from, to] = [placeButton(() => rowNow()?.from, refresh, 'WHERE IT IS'), placeButton(() => rowNow()?.to, refresh, 'WHERE IT GOES')];
  const block = blockButton(() => rowNow()?.job.owner, back, refresh);
  const off = button('TAKE IT OFF THE LIST', () => {
    const row = rowNow();
    if (row) takeOffList(row.job);
    back();
  });
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), head), facts.box, how, line(from.box, to.box, block.box, off));
  return {
    box,
    show() {
      const row = rowNow();
      for (const one of [facts.box, from.box, to.box, block.box, off]) one.hidden = !row;
      write(head, row ? `${endWords(row.from, true)} ▸ ${endWords(row.to, false)}` : 'NOT ON THE LIST ANY MORE');
      write(how, row ? jobHow(row) : 'IT HAS ARRIVED, OR NOBODY IS TO BRING IT ANY MORE.');
      if (!row) return;
      const [{ job }, now, isOwn] = [row, Date.now(), isTheirs(row)];
      facts.show([
        ['WHAT', whatWords(job)], ['PAYS', payList(job.pays) || 'NOTHING'],
        [row.has ? 'WAS AT' : 'IS AT', placeWords({ ...row.from, way: 'planet' })], ['GOES TO', placeWords({ ...row.to, way: 'planet' })],
        ['WHOSE', isOwn ? 'YOURS' : whoWords(job.owner, job.name)], ['SENT', agoWords(job.sent, now)],
      ]);
      from.show();
      to.show();
      block.show();
      block.box.hidden = isOwn;
      off.hidden = !isOwn;
    },
  };
}
