/**
 * ⛓️🔎 What this game has read on Chia of the companies that it knows. It asks its node for what their books say is still
 * to be asked (companyOnChia.ts), one thing after another, and keeps the answers on this computer.
 *
 * It asks for nothing before the shares of a company are to go there, and then
 *
 *  - every twenty seconds as long as something is on its way there: the shares, a decision, some that the player sent;
 *  - every minute while the company's page is open;
 *  - else every ten minutes.
 *
 * What lies deep in the chain is never asked for again.
 *
 * Pinned by companyChain.test.ts.
 */

import type { Company, Line } from './companyBook';
import { ON_ITS_WAY, nameOf, type Answer, type Answers, type Mark, type Question } from './companyOnChia';
import { paysOn } from './pay';
import { storageOf } from './playersHere';
import { MOST_HOMES, askShares, type SharesAsk, type SharesReply } from './shares';

const SOON_MS = 20_000;
const OPEN_MS = 60_000;
const ELSE_MS = 10 * 60_000;
/** What the node has no answer to is asked again after so long, and then less and less often. */
const REST_MS = 30_000;
/** So many things are asked for about one company in one go, and then the others have their turn: anybody can write into a
 *  book, and give the game something to ask for. */
const MOST_STEPS = 20;
/** …and after so many without an answer it waits. */
const MOST_FAILED = 3;
/** Such a block is never taken back. (ssf-p2p-node/src/chia_shares/desk.rs KEPT_BLOCKS) */
const DEEP = 32;

/** What the player's own wallet holds of a company's shares, in units. */
export interface Mine {
  asset: string;
  units: number;
  /** …of which so many lie in no offer, and in nothing that is on its way. */
  free: number;
  home: string;
  /** …and the same as people pass it on. */
  address: string;
  at: number;
}
type Said = Answer[Question['op']];
interface Kept extends Answers {
  net: string;
  said: Map<string, Said>;
  /** When each of these was asked for, but for those that never change any more. */
  asked: Map<string, number>;
  mine?: Mine;
}
/** …and what is only for as long as the game runs. */
interface Now {
  /** What had no answer: how many times, and when it is asked for again. */
  failed: Map<string, { times: number; again: number }>;
  /** Something of the player's is on its way there until then. */
  soon: number;
  /** What is in the wallets, as far as it is read: that takes several questions where there are many. */
  part?: NonNullable<Answers['held']>;
}

const STORE_KEY = 'ssf-company-chia'; // [[company, { net, marks, held, said, asked }], …]
const storage = storageOf();
let all: Map<string, Kept> | null = null;
const running = new Map<string, Now>();

function known(): Map<string, Kept> {
  if (all) return all;
  all = new Map();
  try {
    for (const [co, { held, said, asked, ...kept }] of JSON.parse(storage.getItem(STORE_KEY) ?? '[]')) {
      all.set(co, { ...kept, ...(held && { held: { ...held, units: new Map(held.units) } }), said: new Map(said), asked: new Map(asked) });
    }
  } catch {
    all.clear(); // (it is asked for again)
  }
  return all;
}
/** Keep what their books go by now. */
function keep(cos: readonly string[], books: Books): void {
  const rows = cos.flatMap((co) => {
    const kept = known().get(co);
    if (!kept) return [];
    const { net, marks, held } = kept;
    const names = new Set(books.read(co)?.asked.map(nameOf));
    for (const map of [kept.said, kept.asked]) for (const name of map.keys()) if (!names.has(name)) map.delete(name);
    return [[co, { net, marks, held: held && { ...held, units: [...held.units] }, said: [...kept.said], asked: [...kept.asked] }]];
  });
  try {
    storage.setItem(STORE_KEY, JSON.stringify(rows));
  } catch {
    /* full, or off: for this session only */
  }
}
function runningOf(co: string): Now {
  if (!running.has(co)) running.set(co, { failed: new Map(), soon: 0 });
  return running.get(co)!;
}

/** What was read of this company so far. */
export const answersOf = (co: string): Answers | undefined => known().get(co);
/** What the player's wallet holds of its shares, as of not long ago. */
export const mineOf = (co: string): Mine | undefined => known().get(co)?.mine;

/** The company whose page is open; '' for none. */
let looksAt = '';
export function lookAt(co: string): void {
  looksAt = co;
}
/** The player sent something of this company's there. */
export function sentOff(co: string): void {
  runningOf(co).soon = Date.now() + ON_ITS_WAY;
  delete known().get(co)?.mine;
}

export interface Books {
  read(co: string): Company | null;
  line(co: string, id: string): Line | undefined;
  /** Something new is known of it. */
  changed(co: string): void;
}

/** Something to ask for, and what to do with the answer: whether it says anything, all of it, and anything new. */
interface Step {
  name: string;
  ask: SharesAsk;
  take(reply: SharesReply): 'nothing' | 'part' | 'same' | 'new';
}

function everyOf({ id, moving, asks }: Company, now: number): number {
  const isRecent = (at: number | undefined): boolean => at !== undefined && now - at < ON_ITS_WAY;
  if (now < runningOf(id).soon || isRecent(moving?.moved?.at) || asks.some(({ waits }) => waits?.some(({ at }) => isRecent(at)))) return SOON_MS;
  return id === looksAt ? OPEN_MS : ELSE_MS;
}
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What there is to ask for now, in the order in which it matters. */
function* stepsFor(co: string, books: Books, net: string, now: number): Generator<Step> {
  const company = books.read(co);
  if (!company) return;
  const { chia, mayBeThere, asked } = company;
  if (!mayBeThere && !asked.length) return;
  if (known().get(co)?.net !== net) known().set(co, { net, said: new Map(), asked: new Map() });
  const [kept, its, every] = [known().get(co)!, runningOf(co), everyOf(company, now)];
  const isOld = (at: number): boolean => Math.abs(now - at) >= every;
  const asset = chia?.asset;

  if (mayBeThere && (!kept.marks || kept.marks.more || kept.marks.asset !== asset || isOld(kept.marks.at))) {
    yield {
      name: 'marks', ask: { op: 'marks', company: co, by: company.founder, ...(asset && { asset }) },
      take({ marks, more, height }) {
        if (!marks || height === undefined) return 'nothing';
        const before = kept.marks;
        const read: Mark[] = marks.map(({ units: _, ...mark }) => mark);
        // Where the node came through a part of them alone, what was there before is there still, and goes on being good for
        // as long as it would have been.
        const isGood = ({ asset: made }: Mark): boolean => before!.asset === asset || made !== undefined;
        const others = more && before ? before.all.filter((mark) => isGood(mark) && !read.some(({ line, asset: made }) => line === mark.line && !made === !mark.asset)) : [];
        const all = [...others, ...read].sort((a, b) => a.height - b.height);
        kept.marks = more && before && !before.more && before.asset === asset ? { ...before, all } : { all, more: more === true, height, at: now, ...(asset && { asset }) };
        return before && isSame({ ...before, at: 0, height: 0 }, { ...kept.marks, at: 0, height: 0 }) ? 'same' : 'new';
      },
    };
  }

  const open = asked.filter((question) => {
    const at = kept.asked.get(nameOf(question));
    return !kept.said.has(nameOf(question)) || (at !== undefined && isOld(at));
  });
  /** `height`: of the block that this is about. */
  const say = (question: Question, answer: Said, height?: number): 'same' | 'new' => {
    const name = nameOf(question);
    const is = kept.said.has(name) && isSame(kept.said.get(name), answer) ? 'same' : 'new';
    kept.said.set(name, answer);
    if (question.op === 'proven' || (height !== undefined && height + DEEP <= (kept.marks?.height ?? 0))) kept.asked.delete(name);
    else kept.asked.set(name, now);
    return is;
  };
  const words = open.flatMap((question) => {
    const line = question.op === 'proven' ? books.line(co, question.line) : undefined;
    return line?.k === 'goes' || line?.k === 'speaks' ? [{ question, claim: { who: line.by, key: line.key, sig: line.word } }] : [];
  }).slice(0, MOST_HOMES);
  if (words.length) {
    yield {
      name: 'proven', ask: { op: 'proven', company: co, claims: words.map(({ claim }) => claim) },
      take({ proven }) {
        if (proven?.length !== words.length) return 'nothing';
        words.forEach(({ question }, i) => say(question, proven[i]));
        return 'new';
      },
    };
  }
  for (const question of open) {
    const name = nameOf(question);
    if (question.op === 'founded') {
      const { line, code, hands } = question;
      yield {
        name, ask: { op: 'founded', company: co, line, by: company.founder, code, hands: hands.map(([to, shares]) => ({ to, shares })) },
        take: ({ founding, first }) => say(question, founding ? { ...founding, isFirst: first?.asset === founding.asset } : null, founding?.height),
      };
    }
    if (question.op === 'decided') {
      const { line, by, asset: of, homes } = question;
      yield {
        name, ask: { op: 'decided', company: co, line, by, asset: of, homes },
        take({ mark, held }) {
          if (mark && held?.length !== homes.length) return 'nothing';
          return say(question, mark ? { height: mark.height, at: mark.at, units: held!.reduce((sum, units) => sum + units, 0) } : null, mark?.height);
        },
      };
    }
  }

  if (chia) {
    const homes = chia.wallets.map(({ home }) => home);
    const isGood = (read: Answers['held']): boolean => read?.asset === chia.asset && !isOld(read.at);
    const lacks = (read: Answers['held']): string[] => homes.filter((home) => !read?.units.has(home));
    if (!isGood(kept.held) || lacks(kept.held).length) {
      // (All of them as of one block: what goes from one to another meanwhile is counted once. Where one question can name
      // them all, that is the last one there is.)
      const part = isGood(its.part) ? its.part : homes.length > MOST_HOMES && isGood(kept.held) ? kept.held : undefined;
      const some = lacks(part).slice(0, MOST_HOMES);
      yield {
        name: 'wallets', ask: { op: 'held', asset: chia.asset, homes: some, ...(part && { at: part.height }) },
        take({ held, height }) {
          if (held?.length !== some.length || height === undefined) return 'nothing';
          its.part = { asset: chia.asset, units: new Map([...(part?.units ?? []), ...some.map((home, i): [string, number] => [home, held[i]])]), height, at: part?.at ?? now };
          if (lacks(its.part).length) return 'same';
          const before = kept.held;
          kept.held = its.part;
          delete its.part;
          return before && isSame([...before.units], [...kept.held.units]) ? 'same' : 'new';
        },
      };
    }
    if (co === looksAt && (kept.mine?.asset !== chia.asset || isOld(kept.mine.at))) {
      yield {
        name: 'mine', ask: { op: 'have', assets: [chia.asset] },
        take({ have, home, address }) {
          if (have?.length !== 1 || !home || !address) return 'nothing';
          kept.mine = { asset: chia.asset, ...have[0], home, address, at: now };
          return 'new';
        },
      };
    }
  }
  const then = open.flatMap((question) => (question.op === 'held' ? [question] : [])).slice(0, MOST_HOMES);
  if (then.length) {
    yield {
      name: 'was', ask: { op: 'was', asset: then[0].asset, homes: then.map(({ home }) => home), ats: then.map(({ height }) => height) },
      take({ was }) {
        if (was?.length !== then.length) return 'nothing';
        const says = then.flatMap((question, i) => {
          const units = was[i];
          return units === null ? [] : [say(question, units, question.height)];
        });
        return !says.length ? 'nothing' : says.length < then.length ? 'part' : says.includes('new') ? 'new' : 'same';
      },
    };
  }
}

let isAsking = false;
let restUntil = 0;

/** Ask for what is still to be known of these companies, those that matter most first. Called every now and then. */
export async function tendChain(cos: readonly string[], books: Books): Promise<void> {
  if (isAsking || Date.now() < restUntil) return;
  isAsking = true;
  try {
    let isNew = false;
    const steps = new Map<string, number>();
    const hadTheirs = (co: string): boolean => steps.get(co) === MOST_STEPS;
    for (let failed = 0; ;) {
      const [net, now] = [paysOn(), Date.now()];
      const next = net && firstStep(cos.filter((co) => !hadTheirs(co)), books, net.id, now);
      if (!next || failed >= MOST_FAILED) {
        if (next || cos.some(hadTheirs)) restUntil = now + REST_MS;
        break;
      }
      const { co, step } = next;
      steps.set(co, (steps.get(co) ?? 0) + 1);
      const reply = await askShares(step.ask);
      const said = reply.ok ? step.take(reply) : 'nothing';
      const tries = runningOf(co).failed;
      if (said === 'nothing') {
        const times = (tries.get(step.name)?.times ?? 0) + 1;
        tries.set(step.name, { times, again: Date.now() + Math.min(REST_MS * 2 ** (times - 1), ELSE_MS) });
        failed += 1;
        continue;
      }
      failed = 0;
      // (Where the node came through a part of it alone, the rest is asked for soon.)
      if (reply.more || said === 'part') tries.set(step.name, { times: 0, again: Date.now() + REST_MS });
      else tries.delete(step.name);
      isNew = true;
      // (What was read long ago says as much again once it is read anew.)
      if (said === 'new' || said === 'part' || books.read(co)?.unread) books.changed(co);
    }
    if (isNew) keep(cos, books);
  } finally {
    isAsking = false;
  }
}
function firstStep(cos: readonly string[], books: Books, net: string, now: number): { co: string; step: Step } | null {
  for (const co of cos) {
    for (const step of stepsFor(co, books, net, now)) if (now >= (runningOf(co).failed.get(step.name)?.again ?? 0)) return { co, step };
  }
  return null;
}
