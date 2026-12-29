/**
 * 🏬 `racks` map binding: what who may edit this room says about its racks, and what went in
 * and out of each (warehouse.ts).
 *
 *   `who`               → who else may put something in them: 'all', or those named
 *   `share`             → how much of that is for the room: one unit in so many
 *   `out:<rack>`        → 🤖 this one is marked OUT: what is in it goes along with the next ferry
 *                         that unloads everything at one of its stops (loaderDoc.ts)
 *   `log:<rack>:<player>` → what a player did at a rack last
 *
 * `<player>` is short for their key: no two players write to the same one of those. What the room
 * got is in a crate of its own (crates.ts shareIdOf), and of what it got that is counted there and
 * at each crate (CrateCount).
 *
 * Rebinds per join from main.ts, like cratesDoc.
 */

import * as Y from 'yjs';
import { asOpens } from './crates';
import type { CrateLabel } from './crates';
import { hash53 } from './hash53';
import { asLog, asShare } from './warehouse';
import type { Log, Share } from './warehouse';

let boundDoc: Y.Doc | null = null;
/** (Read once, for as long as nothing changes: a panel asks for them in every frame.) */
let logs = new Map<string, Log[]>();
/** 🤖 How often anything in there changed, for whoever draws the racks. */
let changes = 0;
export const racksChanged = (): number => changes;

const racksMap = (): Y.Map<unknown> | null => (boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true ? boundDoc.getMap('racks') : null);

export function bindWarehouseDoc(doc: Y.Doc): void {
  boundDoc = doc;
  logs = new Map();
  changes++;
  const map = doc.getMap('racks');
  doc.on('beforeObserverCalls', ({ changed }: Y.Transaction) => { if ((changed as ReadonlyMap<unknown, unknown>).has(map)) { logs.clear(); changes++; } });
}

/** Who may put something in the racks here, beside who may edit the room: everybody, unless
 *  they say otherwise. */
export function usersNoted(): CrateLabel['opens'] {
  const who = racksMap()?.get('who');
  return who === undefined ? 'all' : asOpens(who);
}
export const noteUsers = (who: CrateLabel['opens']): void => { racksMap()?.set('who', who); };

/** How much of it is for the room. */
export const shareNoted = (): Share => asShare(racksMap()?.get('share'));
export const noteShare = (share: Share): void => { racksMap()?.set('share', share); };

/** 🤖 Is this rack marked OUT, in any room's doc? */
export const isOut = (doc: Y.Doc, rack: string): boolean => doc.getMap('racks').get(`out:${rack}`) === true;
/** …and that of this room. */
export const isMarkedOut = (rack: string): boolean => boundDoc !== null && isOut(boundDoc, rack);
export function markOut(rack: string, out: boolean): void {
  if (out) racksMap()?.set(`out:${rack}`, true);
  else racksMap()?.delete(`out:${rack}`);
}

const logKey = (rack: string, player: string): string => `log:${rack}:${hash53(player)}`;

/** What each player did at a rack last. */
export function logsOf(rack: string): readonly Log[] {
  const map = racksMap();
  const known = logs.get(rack);
  if (known || !map) return known ?? [];
  const all = [...map.entries()].flatMap(([key, value]) => {
    const log = key.startsWith(`log:${rack}:`) ? asLog(value) : null;
    return log && key === logKey(rack, log.by.key) ? [log] : [];
  });
  logs.set(rack, all);
  return all;
}

/** Write down what one did there last. (Kinds that there is nothing of are left out.) */
export function noteLog(rack: string, { by, lines }: Log): void {
  const short = lines.map((line) => ({ ...line, what: Object.fromEntries(Object.entries(line.what).filter(([, units]) => units > 0)) }));
  racksMap()?.set(logKey(rack, by.key), { by, lines: short });
}

/** The log of a rack that is gone goes with it, 🤖 and so does its mark. (What a rack is called may have a colon in it.) */
export function forgetLogs(rack: string): void {
  const map = racksMap();
  const all = [...map?.keys() ?? []].filter((key) => key.slice(0, key.lastIndexOf(':')) === `log:${rack}`);
  if (map?.has(`out:${rack}`)) all.push(`out:${rack}`);
  if (all.length > 0) map!.doc!.transact(() => { for (const key of all) map!.delete(key); });
}
