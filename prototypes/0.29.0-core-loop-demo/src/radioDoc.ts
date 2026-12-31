/**
 * 📻🔑 How a game comes by the key to the radio of the station it is at (radio.ts).
 *
 * Every module is a room of its own, with a key of its own, and the radio goes by the key of one of them: the station's welcome room. Who has
 * been in there has that one. Who has not finds the radio's in the `radio` map of the room that they are in, under the welcome room's id, or in
 * that of a room next door: whoever has it at hand writes it there. So on a station that anybody can be let into module by module,
 * whoever is let into one of them is on the radio of all of it, and the crew of a ship on that of the station that it is docked at. This
 * computer keeps what it has come by, for a ship whose crew has only been aboard.
 *
 * Only the radio's own key is written there. It opens no room.
 *
 * Rebinds per join from main.ts. Pinned by radioDoc.test.ts.
 */

import type * as Y from 'yjs';
import { isRadioKey, radioKeyOf } from './radio';

/** The welcome room of the station, and what this computer knows of its key. */
export interface RadioRoom {
  roomId: string;
  /** Proven to be the room's own. */
  sure?: string;
  /** …or what a pass or a door says that it is: a game that hadn't the room's own at hand may have made that one up. */
  offered?: string;
}

const MAP = 'radio';
/** The map holds no more than this: a ship comes to many stations. */
const MOST = 12;

/** What a room says that the radio's key is. */
export function keyIn(doc: Y.Doc, welcomeRoomId: string): string | null {
  const said: unknown = doc.getMap(MAP).get(welcomeRoomId);
  return isRadioKey(said) ? said : null;
}

// ── What this computer has come by ───────────────────────────────────────────

const KEPT = 'ssf-radio-keys';
const MOST_KEPT = 40;
let kept: Map<string, string> | null = null;
function keptKeys(): Map<string, string> {
  if (kept) return kept;
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]');
    kept = new Map((Array.isArray(all) ? all : []).filter((one): one is [string, string] => Array.isArray(one) && typeof one[0] === 'string' && isRadioKey(one[1])));
  } catch {
    kept = new Map();
  }
  return kept;
}
function keep(roomId: string, key: string): string {
  const all = keptKeys();
  if (all.get(roomId) === key) return key;
  all.delete(roomId);
  all.set(roomId, key);
  for (const old of [...all.keys()].slice(0, Math.max(0, all.size - MOST_KEPT))) all.delete(old);
  try {
    localStorage.setItem(KEPT, JSON.stringify([...all]));
  } catch {
    /* for this visit only */
  }
  return key;
}

// ── The room that the player is in ───────────────────────────────────────────

let bound: Y.Doc | null = null;
/** What was written into it from here: each only once, so that no two games go on correcting each other. */
let written = new Set<string>();

export function bindRadioDoc(doc: Y.Doc): void {
  bound = doc;
  written = new Set();
}
const docNow = (): Y.Doc | null => (bound !== null && (bound as { isDestroyed?: boolean }).isDestroyed !== true ? bound : null);

/** The key to the radio of that station, or null if there is no way to know it yet. `nextDoor`: the rooms around this one, as far as they are
 *  open here. */
export function radioKeyFor({ roomId, sure, offered }: RadioRoom, nextDoor: Iterable<Y.Doc>): string | null {
  const proven = sure === undefined ? null : radioKeyOf(roomId, sure);
  if (proven) return keep(roomId, proven);
  const here = docNow();
  const said = here && keyIn(here, roomId);
  if (said) return keep(roomId, said);
  for (const doc of nextDoor) {
    const next = keyIn(doc, roomId);
    if (next) return keep(roomId, next);
  }
  return keptKeys().get(roomId) ?? (offered === undefined ? null : radioKeyOf(roomId, offered));
}

/** Tell the others in the room, if they can't know it from there yet. Only once what they wrote has arrived. */
export function tellRadioKey({ roomId, sure }: RadioRoom, key: string): void {
  const doc = docNow();
  if (!doc || written.has(roomId)) return;
  const said = keyIn(doc, roomId);
  // (What is there already goes before what this game only thinks.)
  if (said === key || (said !== null && sure === undefined)) return;
  written.add(roomId);
  doc.transact(() => {
    const map = doc.getMap(MAP);
    const others = [...map.keys()].filter((id) => id !== roomId);
    for (const id of others.slice(0, Math.max(0, others.length + 1 - MOST))) map.delete(id);
    map.set(roomId, key);
  });
}
