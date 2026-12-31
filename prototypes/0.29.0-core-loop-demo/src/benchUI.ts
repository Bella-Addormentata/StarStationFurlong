/**
 * 🛠️ At a bench: a panel beside it with what can be made there, and of what. Whoever has begun something
 * is at work on it with their own hands for as long as they stay, and counts as one robot does; so is
 * whoever lends another player a hand.
 *
 * What it says is benchPanel.ts's, and benchHere.ts does it.
 */

import { benchKindOf, callOffMake, materialsAt, mayCallOff, ownMake, startMaking, workOn } from './benchHere';
import { BOOKS, benchPanelHtml, makeRefusal, withHands, type BenchState } from './benchPanel';
import { GROUPS, boxedName, hangsOutside, skillAt, type BenchKind } from './benchRecipes';
import { bookBenchHtml, pressBookBench } from './bookBench';
import { isGadget, unitsWords } from './cargo';
import { boxOf } from './crates';
import { crateOf } from './cratesDoc';
import type { FindSpot } from './cratesHere';
import type { DeviceUI } from './devices';
import { createMachinePanel, type LivePanel } from './machinePanel';
import { jobIdOf, totalHours } from './moduleBuild';
import { makeBuilds, readRoomBuilds } from './moduleBuildDoc';
import { laborMsFor } from './labor';
import { readPack } from './orePack';
import { levelOf, wayToNext } from './skills';
import { piecesOf } from './skillsHere';
import { isMadeTool } from './tools';
import { toolsHere } from './trunksHere';

export interface BenchUIDeps {
  itemId: string;
  kind: BenchKind;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Free floor near the bench. */
  find: FindSpot;
  /** Why the box of something that is done can't be put down yet (docking.ts). */
  blocked(job: string): string | null;
}

/** What a player does with their hands is written down that often, ms. */
export const HANDS_EVERY_MS = 5_000;

/** All that goes on at a bench while a player is at it: for its own panel, and for the workshop's. */
export function workingAt({ itemId, kind, editsRoom, find, blocked }: BenchUIDeps, clock: () => number = Date.now) {
  let helps: string | null = null;
  let refused = '';
  let made: BenchState['made'] = null;
  let sure = false;
  let group: BenchState['group'] = GROUPS[0].group;
  /** 📖 What came of the last button for paper and books. */
  let bookSaid: Awaited<ReturnType<typeof pressBookBench>> = null;
  /** What they have in hand, and since when they are at it without a word of that to the room. */
  let hand: { job: string; since: number } | null = null;
  /** The box that the player's own was to be in, and what that is. */
  let box: { id: string; makes: string } | null = null;

  /** What there is to do for them now: their own, or what they help with. */
  const inHand = () => {
    const own = ownMake(itemId);
    const job = own ?? makeBuilds(itemId).find(({ record }) => jobIdOf(record) === helps) ?? null;
    return job && job.state !== 'built' ? job : null;
  };
  const write = (now: number): void => {
    if (hand && now > hand.since) workOn(hand.job, now - hand.since, now);
    if (hand) hand = { ...hand, since: now };
  };
  const tend = (now = clock()): void => {
    const job = inHand();
    const id = job && jobIdOf(job.record);
    if (hand && hand.job !== id) hand = null;
    if (job && id && !hand) hand = { job: id, since: now };
    if (job && hand) {
      const left = laborMsFor(totalHours(job.record.steps) - job.hours);
      const ms = now - hand.since;
      if (ms >= HANDS_EVERY_MS || ms >= left) write(now);
    }
    // What they made is there.
    const own = ownMake(itemId);
    if (own) box = { id: own.record.box, makes: own.record.makes };
    else if (box) {
      const crate = crateOf(box.id);
      const holds = crate?.stands ? boxOf(crate) : null;
      const loose = crate?.stands && isGadget(box.makes) ? crate.ore[box.makes] ?? 0 : 0;
      if (loose > 0) made = { name: `${unitsWords(box.makes, loose)} ${loose === 1 ? 'is' : 'are'}`, broken: false, loose: true, block: box.makes === 'block' };
      else if (holds) made = { name: boxedName(holds.kind), broken: holds.broken === true, tool: isMadeTool(holds.kind), outside: hangsOutside(holds.kind) };
      box = null;
    }
  };

  const panel: LivePanel = {
    html() {
      const now = clock();
      const bench = benchKindOf(itemId) ?? kind;
      const pieces = piecesOf(skillAt(bench), now);
      const mine = (job: string): number => (hand?.job === job ? now - hand.since : 0);
      const all = makeBuilds(itemId, now).map((one) => withHands(one, mine(jobIdOf(one.record))));
      const own = ownMake(itemId);
      const isOwn = (record: object): boolean => !!own && jobIdOf(own.record) === jobIdOf(record as typeof own.record);
      return benchPanelHtml({
        bench, group, own: all.find(({ record }) => isOwn(record)) ?? null, others: all.filter(({ record }) => !isOwn(record)), helps,
        at: materialsAt(editsRoom), skill: { level: levelOf(pieces), way: wayToNext(pieces) }, tools: toolsHere(), robots: readRoomBuilds(now).robots.length, blocked, sure, made, refused,
        ...(bench === 'workbench' ? { books: bookBenchHtml(readPack(), bookSaid) } : {}),
      });
    },
    async press(what) {
      const cut = what.indexOf(':');
      const [verb, of] = cut < 0 ? [what, ''] : [what.slice(0, cut), what.slice(cut + 1)];
      refused = '';
      const wasSure = sure;
      sure = false;
      if (verb === 'make') {
        made = null;
        const why = await startMaking(itemId, of, editsRoom);
        if (why) refused = makeRefusal(why, kind);
        else helps = null;
      } else if (verb === 'group') {
        group = [...GROUPS, BOOKS].find((one) => one.group === of)?.group ?? group;
        bookSaid = null;
      } else if (verb === 'paper' || verb === 'bind') {
        bookSaid = await pressBookBench(what);
      } else if (verb === 'help') {
        write(clock());
        helps = of || null;
      } else if (verb === 'off') {
        const own = ownMake(itemId);
        if (own && wasSure && mayCallOff(own.record, editsRoom())) {
          box = hand = null;
          callOffMake(own.record, find);
        } else sure = !!own;
      }
      tend();
    },
  };
  return {
    panel, tend,
    /** They step back: what they did up to now counts. */
    leave(): void {
      if (hand && inHand()) write(clock());
      hand = null;
    },
  };
}

export function createBenchUI(deps: BenchUIDeps): DeviceUI {
  const at = workingAt(deps);
  const ui = createMachinePanel({ id: 'device-workbench', ...at.panel });
  return {
    ...ui,
    unmount() {
      at.leave();
      ui.unmount();
    },
    update(dt) {
      at.tend();
      ui.update(dt);
    },
  };
}
