/**
 * 🏠 Deeds — the personal real-estate ledger (Ventures app REAL ESTATE section)
 *
 * There is no global ownership registry: `roomInfo.owner` lives inside each
 * room's own doc and the client holds ONE doc at a time. So the deeds list
 * accumulates the way the venture ledger and the station atlas do — by
 * VISITATION: every room you join that names YOU its personal owner upserts a
 * deed entry here (localStorage); a recorded room seen with a DIFFERENT owner
 * drops out (you handed its deed over, or a peer claimed it). Complete in
 * practice, not just best-effort: you can only ever have BECOME an owner while
 * standing in the room, so every deed passed through a harvest moment. The V3
 * Registry anchor (#68) replaces walk-to-learn with shared truth.
 *
 * PERSONAL ownership only — venture property is deliberately NOT mirrored
 * here (it lists under each venture's PROPERTY section); a module both
 * personally owned AND venture-linked carries its venture tag on the deed.
 */

export interface DeedEntry {
  roomId: string;
  name: string;
  /** Venture this module was assigned to at harvest (office or property link). */
  ventureId?: string;
  ventureName?: string;
  /** True when the venture record here was the OFFICE — the charter holds the
   *  office's deed, so personal hand-over is refused there. */
  isOffice?: boolean;
  lastSeen: number;
  /** 🏠 Whose deed it is: the owner's public key (#79). Absent on an entry
   *  from before it was kept, which is the player's who is on this computer
   *  (stampDeeds). */
  pub?: string;
}

const DEEDS_KEY = 'ssf-deeds-ledger';
/** The whole lists of two players (myModules.ts MODULES_MAX): one that did not
 *  fit would be missing from VENTURES, and not be learned again. */
const MAX_DEEDS = 400;

export function deedsLedger(): DeedEntry[] {
  try {
    const raw = localStorage.getItem(DEEDS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((e): e is DeedEntry =>
      !!e && typeof e.roomId === 'string' && !!e.roomId && typeof e.name === 'string');
  } catch { return []; }
}

function writeDeeds(entries: DeedEntry[]): void {
  try {
    localStorage.setItem(DEEDS_KEY, JSON.stringify(entries.slice(0, MAX_DEEDS)));
  } catch { /* privacy mode — the list degrades to the current room only */ }
}

export function upsertDeed(entry: DeedEntry): void {
  const rest = deedsLedger().filter((e) => e.roomId !== entry.roomId);
  writeDeeds([entry, ...rest]);
}

/** 🏘️ A deed another computer of the player's knows of (myModules.ts). One that
 *  is new here goes to the end: the order says which module was visited last on
 *  this computer. */
export function learnDeed(entry: DeedEntry): void {
  const all = deedsLedger();
  const held = all.find((e) => e.roomId === entry.roomId);
  const known = held && { ...entry, lastSeen: Math.max(entry.lastSeen, held.lastSeen) };
  writeDeeds(known ? all.map((e) => (e === held ? known : e)) : [...all, entry]);
}

export function removeDeed(roomId: string): void {
  const all = deedsLedger();
  const rest = all.filter((e) => e.roomId !== roomId);
  if (rest.length !== all.length) writeDeeds(rest);
}

/** 🏠 This computer is about to become another player (#79): the deeds that
 *  name nobody yet are the one's who leaves. */
export function stampDeeds(pub: string): void {
  const all = deedsLedger();
  if (all.some((e) => e.pub === undefined)) writeDeeds(all.map((e) => (e.pub === undefined ? { ...e, pub } : e)));
}
