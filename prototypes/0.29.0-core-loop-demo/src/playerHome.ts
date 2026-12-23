/**
 * 🏠 Where a player's home is (#79).
 *
 * Home is the module of theirs where the player last pressed ⭐ WAKE UP HERE on
 * a clone vat (spawnPoint.ts keeps which tank), or any module they made it on
 * the vat's panel. Until they do either, it is the module of theirs visited
 * last, one with a tank they picked before homes existed ahead of the rest. The
 * loading screen offers it (titleStart.ts) and a backup of the player carries
 * it (playerBackup.ts).
 *
 * Kept on this computer under the player's key, so a computer that becomes
 * another player does not send them to this one's home.
 */
import type { DeedEntry } from './deeds';
import { plainRoomName } from './roomDeed';
import { preferredSpawnVat } from './spawnPoint';

const KEY = 'ssf-home';

export interface PlayerHome {
  roomId: string;
  /** The room's name; '' while it has none of its own. */
  name: string;
  /** The way in: a room link or seed. Null for a room only this computer's
   *  own node has been asked for so far, which needs none here. */
  pass: string | null;
}

interface SavedHome extends PlayerHome {
  v: 1;
  /** Whose home it is: the player's public key. */
  pub: string;
  /** The player came with a backup and has not been home on this computer
   *  yet: the next start goes there. */
  going?: boolean;
  /** The pass was handed on to MY ROOMS (homeToFile). */
  filed?: boolean;
}

function read(pub: string): SavedHome | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SavedHome> | null;
    if (!raw || raw.pub !== pub || typeof raw.roomId !== 'string' || !raw.roomId) return null;
    return {
      v: 1,
      pub,
      roomId: raw.roomId,
      name: typeof raw.name === 'string' ? raw.name : '',
      pass: typeof raw.pass === 'string' && raw.pass ? raw.pass : null,
      ...(raw.going === true ? { going: true } : {}),
      ...(raw.filed === true ? { filed: true } : {}),
    };
  } catch {
    return null;
  }
}

function write(saved: SavedHome): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* privacy mode: home is looked for again at the next start */
  }
}

/** A room's name, or '' where it is only the room's id (a room is born with
 *  its id for a name, or the beginning of it). */
export function givenName(roomId: string, name: string | null | undefined): string {
  return name && name !== roomId && name !== plainRoomName(roomId) ? name : '';
}

/** The home this player chose, by a tank or with a backup. */
export function savedHome(pub: string): PlayerHome | null {
  const saved = read(pub);
  return saved && { roomId: saved.roomId, name: saved.name, pass: saved.pass };
}

/** This is home from now on. `going` for a player who has yet to get there. */
export function saveHome(pub: string, home: PlayerHome, going = false): void {
  write({ v: 1, pub, ...home, ...(going ? { going } : {}) });
}

/** No longer home, if it was. */
export function forgetHome(pub: string, roomId: string): void {
  if (read(pub)?.roomId !== roomId) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* privacy mode */
  }
}

/** The player is home, and these are its name and the way in now. */
export function refreshHome(pub: string, home: PlayerHome): void {
  const saved = read(pub);
  if (!saved || saved.roomId !== home.roomId) return;
  if (saved.name === home.name && saved.pass === (home.pass ?? saved.pass)) return;
  write({ ...saved, name: home.name, pass: home.pass ?? saved.pass });
}

/** Whether the next start goes home: a player loaded from a backup who has
 *  not been there on this computer yet. */
export function goingHome(pub: string): boolean {
  return read(pub)?.going === true;
}

/** They got there, or chose to start elsewhere. */
export function doneGoingHome(pub: string): void {
  const saved = read(pub);
  if (!saved?.going) return;
  const { going: _going, ...rest } = saved;
  write(rest);
}

/** The home, once, for its pass to be kept in MY ROOMS as well: null from then
 *  on, so a pass the player removes there stays removed. */
export function homeToFile(pub: string): PlayerHome | null {
  const saved = read(pub);
  if (!saved?.pass || saved.filed) return null;
  write({ ...saved, filed: true });
  return savedHome(pub);
}

/** What this computer knows of the player's modules (main.ts hands it in). */
export interface HomeFacts {
  pub: string;
  /** The deeds on this computer, the one visited last first (deeds.ts). */
  deeds: readonly DeedEntry[];
  /** The pass this computer holds to a room. */
  passFor(roomId: string): string | null;
  /** This computer's own node keeps the room (main.ts roomHostedHere). */
  hostedHere(roomId: string): boolean;
  /** The module was taken apart (stationAtlas.ts isDismantled). */
  gone(roomId: string): boolean;
}

/** The player's home, or null when they have none this computer can reach. */
export function homeOf(f: HomeFacts): PlayerHome | null {
  const saved = savedHome(f.pub);
  if (saved && !f.gone(saved.roomId)) {
    const pass = saved.pass ?? f.passFor(saved.roomId);
    if (pass || f.hostedHere(saved.roomId)) return { ...saved, pass };
  }
  const own = f.deeds.filter((d) => (d.pub ?? f.pub) === f.pub && !f.gone(d.roomId));
  for (const d of [...own.filter((e) => preferredSpawnVat(e.roomId) !== null), ...own]) {
    const pass = f.passFor(d.roomId);
    if (pass || f.hostedHere(d.roomId)) return { roomId: d.roomId, name: givenName(d.roomId, d.name), pass };
  }
  return null;
}
