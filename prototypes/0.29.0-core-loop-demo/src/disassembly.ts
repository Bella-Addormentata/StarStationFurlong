/**
 * 🔧 Which modules can come off the station, and what holds one on it
 *
 * Disconnecting a module is quick (UNDOCK on its door's panel). Taking one
 * apart takes the construction robots' labor, and at the end the module is
 * off the station and out of every map, its materials in the room it hung on
 * (moduleBuild.ts has the job, disassemblyDoc.ts starts and ends it). It can't
 * be put back, so what may come off is decided here, as the work starts and
 * again as it ends.
 *
 * Pure: no DOM, no docs. Pinned by disassembly.test.ts.
 */

import type { AtlasEntry, AtlasOwner, NamingRoom } from './stationAtlas';
import { MAX_DOORS_PER_ENTRY, berthDoorIds, dimsBehind, ownValue, roomIdFromSeed } from './stationAtlas';
import type { DoorPairing, DoorRecord } from './doorsDoc';
import { DEFAULT_DIMS, isRoomDims, type RoomDims } from './floorPlanDoc';
import { isDockChain } from './adapter';
import { fittingsOf, type HullFitting } from './hullFitting';
import type { BuildKind } from './moduleBuild';
import { cleanPower } from './power';
import { isMadeRoomId, type Deed } from './roomDeed';
import { isDeedHolder, legacyOwnerMarker } from './roomOwner';

const MAX_NAME = 64;

/** A module joined to this room, which its robots could take apart. */
export interface DisassemblyCandidate {
  /** The module's room id. */
  roomId: string;
  name: string;
  /** This room's door to it, where the robots work… */
  doorId: string;
  /** …and every door of this room joined to it: all are sealed at the end. */
  doorIds: string[];
  /** Its size; the standard one while nobody knows it. */
  dims: RoomDims;
  /** The fuel tanks and solar panels on its outside, as far as known: they
   *  come off with it. */
  outside: readonly HullFitting[];
  /** 💧 How much ice went in there whose water has not been taken out again
   *  (water.ts), as far as known: that goes with it. */
  ice: number;
  /** 📦 How many units there are in the crates in it, as far as known: they go with it. */
  crated: number;
  /** Why it can't be taken apart now, or null. */
  blocked: string | null;
}

export interface CandidateInput {
  /** The station atlas as the maps see it (readAtlas). */
  atlas: Record<string, AtlasEntry>;
  /** The room the robots are in. */
  hereRoomId: string;
  /** That room's door records (doorsDoc readAllDoors). */
  doors: ReadonlyMap<string, DoorRecord>;
  /** True when `doors` may leave a door out: the room holds more records
   *  than a snapshot keeps (doorsDoc readAllDoorsIfComplete read null), which
   *  a peer could have flooded. A door to the module could be among those
   *  left out, so nothing comes off until the doors read whole. */
  doorsPartial?: boolean;
  /** True when the room's building records can't all be read in one walk
   *  (moduleBuildDoc readRoomBuilds): no job is opened or ended on what was
   *  read. */
  jobsPartial?: boolean;
  /** The local player's id (roomInfo.owner's vocabulary). */
  playerId: string;
  /** The local identity key (keypair getIdentityPub), which still names an
   *  owner back on a fresh player id (ownerIsMe). */
  identityPub?: string;
  /** 🔏 A module's signed deed as this game remembers it (roomDeedDoc
   *  keptDeed), null for one it has not seen. Absent: it has seen none. */
  deedOf?: (roomId: string) => Deed | null;
  /** The station's welcome room: its front door, never taken apart. */
  welcomeRoomId?: string | null;
  /** The rooms whose records in this room doc's shared atlas name a module
   *  by a door (stationAtlas sharedRoomsNaming): the atlas keeps only so
   *  many rooms, and one it let go of may hold the module's other joint.
   *  Null when they can't all be read. Absent: none besides the atlas's. */
  namedBy?: (roomId: string) => NamingRoom[] | null;
}

/** A door of this room with a module behind it. */
interface JoinedDoor {
  doorId: string;
  record: DoorPairing;
}

/** Joined by a docking port: a ship at its berth, or a module built there. */
const isBerth = (rec: DoorPairing): boolean => rec.transient === true || isDockChain(rec.segments);

/** The modules joined to this room, by room id, each with this room's doors
 *  to it in door order. */
function joinedModules({ doors, hereRoomId }: Pick<CandidateInput, 'doors' | 'hereRoomId'>): Map<string, JoinedDoor[]> {
  const out = new Map<string, JoinedDoor[]>();
  for (const [doorId, record] of doors) {
    if (record.paired !== true || !record.connectedRoomAddress) continue;
    let roomId = '';
    try { roomId = roomIdFromSeed(record.connectedRoomAddress); } catch { /* names no room */ }
    if (!roomId || roomId === hereRoomId) continue;
    out.set(roomId, [...(out.get(roomId) ?? []), { doorId, record }]);
  }
  for (const list of out.values()) list.sort((a, b) => a.doorId.localeCompare(b.doorId));
  return out;
}

/** This room's doors joined to `roomId` now, with their addresses: what the
 *  end of a job seals. */
export function doorsJoinedTo(input: Pick<CandidateInput, 'doors' | 'hereRoomId'>, roomId: string): Array<{ doorId: string; address: string }> {
  return (joinedModules(input).get(roomId) ?? []).map(({ doorId, record }) => ({ doorId, address: record.connectedRoomAddress }));
}

/**
 * Is a module's owner (its atlas entry's) the local player? By the deed
 * check's rule (roomOwner.ts isDeedHolder): the owner id is our player id, or
 * the owner's players entry carried our identity key when the module was
 * harvested, so an owner back on a fresh player id still owns their modules.
 * Never the legacy marker: isDeedHolder refuses it before reading the key.
 */
export function ownerIsMe(owner: AtlasOwner, me: { playerId: string; identityPub?: string }): boolean {
  return isDeedHolder(owner.id, {
    playerId: me.playerId,
    identityPub: me.identityPub ?? '',
    ownerKeyB64: () => owner.key || undefined,
  });
}

/** What the robots of a module are at on its own outside. */
const AT_ITSELF: Partial<Record<BuildKind, string>> = {
  tanks: 'tanks are being built on it', tanksOff: 'its tanks are being taken off',
  panels: 'solar panels are being built on it', panelsOff: 'its solar panels are being taken off',
};

/**
 * Why `roomId` can't come off the station now, or null. Checked when the
 * robots are put to it and again when their labor is done:
 *  - the station's welcome room stays (the station is known by it);
 *  - its own doors must be known (the atlas has its layout, seen from inside
 *    or gossiped): a stub, named only by a neighbour's door and never seen
 *    from inside, says nothing of what else it is joined to. A module seen
 *    from inside with no doors of its own is known: it is joined only by
 *    doors other rooms recorded;
 *  - only its owner takes a module apart (yours as the deed check reads it:
 *    ownerIsMe). One with no verified owner may be taken apart by this room's
 *    deed holder, who alone puts robots to it, but never a ship that is only
 *    docked here.
 *    One whose owner the atlas never learned waits for someone to step
 *    inside: having minted it is no proof it is still ours, as its deed may
 *    have changed hands since;
 *  - its signed deed, as this game remembers it (deedOf), must bear that out:
 *    the atlas's owner is what anybody in the station wrote there, or the one
 *    from before a line this game can't read. A module that was made with a deed
 *    waits for someone to step inside and read it;
 *  - it must hang only off this room: a module still joined to another, or
 *    with a ship docked at it, would leave that one cut off. That is read
 *    from its own record and every record naming it, in the atlas and in
 *    this room doc's shared atlas (namedBy), which keeps rooms the atlas
 *    let go of; a record of its own that fills the doors the atlas keeps
 *    (MAX_DOORS_PER_ENTRY) may have left one out, and holds it;
 *  - all of this room's doors must be read to seal every one joined to it: a
 *    capped read (doorsPartial) holds it, and so does one of the room's
 *    building records (jobsPartial), whose jobs and labor can't be told then.
 */
export function removalBlocker(input: CandidateInput, roomId: string): string | null {
  const { atlas } = input;
  if (input.welcomeRoomId && roomId === input.welcomeRoomId) return "it is the station's welcome room";
  const entry = ownValue(atlas, roomId);
  const stub = !!entry && Object.keys(entry.doors ?? {}).length === 0 && entry.localSeenAt === undefined;
  if (!entry || stub) return "its layout isn't known yet; step inside it once";
  const owner = entry.owner;
  if (owner === undefined) return "its owner isn't known yet; step inside it once";
  const verified = owner !== null && !legacyOwnerMarker(owner.id);
  if (verified && !ownerIsMe(owner, input)) return `it belongs to ${owner.name || 'someone else'}`;
  const deed = input.deedOf?.(roomId) ?? null;
  if (!deed && isMadeRoomId(roomId)) return "its deed isn't known here yet; step inside it once";
  if (deed?.co) return 'it belongs to a company, whose shareholders can only sell it';
  if (deed?.owner === null) return deed.lacks ? "the book of the company that had it isn't known here yet; step inside it once" : 'a newer version of the game wrote in its deed whose it is';
  if (deed && deed.owner !== input.identityPub) return 'it belongs to someone else';
  // What its own robots are at on the module itself.
  const own = entry.builds?.find((b) => b.roomId === roomId);
  if (own) return AT_ITSELF[own.kind] ?? 'its end cap is off';
  // A door to it left out of a capped read would stay unsealed.
  if (input.doorsPartial) return "this room's doors can't all be read; it has too many door records";
  if (input.jobsPartial) return "this room's building records can't all be read; it has too many";
  if (!verified && joinedModules(input).get(roomId)?.every((d) => isBerth(d.record))) {
    return "it is only docked here, and its owner can't be told";
  }
  // Its other connections, as the atlas knows them: its own records and any
  // record pointing at it, berths included.
  const berths = berthDoorIds(atlas);
  const nameOf = (rid: string) => ownValue(atlas, rid)?.name || 'another module';
  for (const [doorId, door] of Object.entries(entry.doors)) {
    const other = door?.targetRoomId;
    if (!other || other === input.hereRoomId || other === roomId) continue;
    return berths.get(roomId)?.has(doorId) ? 'a ship is docked at it' : `it is still joined to ${nameOf(other)}`;
  }
  // Its own record holds as many doors as the atlas keeps of a room's: a
  // joint to another room could be among those left out.
  if (Object.keys(entry.doors).length >= MAX_DOORS_PER_ENTRY) return "its doors can't all be read; it has too many";
  for (const e of Object.values(atlas)) {
    if (!e?.roomId || e.roomId === roomId || e.roomId === input.hereRoomId) continue;
    for (const [doorId, door] of Object.entries(e.doors ?? {})) {
      if (door?.targetRoomId !== roomId) continue;
      return berths.get(e.roomId)?.has(doorId) ? 'a ship is docked at it' : `it is still joined to ${nameOf(e.roomId)}`;
    }
  }
  // …and as this room's visitors published them: the record of a room the
  // atlas let go of may be the only one of its other joint.
  const named = input.namedBy ? input.namedBy(roomId) : [];
  if (named === null) return "this room's shared atlas can't all be read; it has too many records";
  for (const n of named) {
    if (n.roomId === input.hereRoomId || n.roomId === roomId) continue;
    return n.berth ? 'a ship is docked at it' : `it is still joined to ${(n.name || 'another module').slice(0, MAX_NAME)}`;
  }
  return null;
}

/** The modules this room's robots could take apart: every one joined to this
 *  room, each with its size and what blocks it. Of the ships docked here only
 *  the local player's own, and a module that was built at its port. */
export function disassemblyCandidates(input: CandidateInput): DisassemblyCandidate[] {
  const out: DisassemblyCandidate[] = [];
  for (const [roomId, doors] of joinedModules(input)) {
    const entry = ownValue(input.atlas, roomId);
    const [{ doorId, record }] = doors;
    const mine = !!entry?.owner && ownerIsMe(entry.owner, input);
    if (!mine && doors.every((d) => isBerth(d.record) && !d.record.farDims)) continue;
    const dims = dimsBehind(input.atlas, { targetRoomId: roomId, farDims: record.farDims });
    const news = cleanPower(entry?.power);
    out.push({
      roomId,
      name: (entry?.name || 'Module').slice(0, MAX_NAME),
      doorId,
      doorIds: doors.map((d) => d.doorId),
      dims: isRoomDims(dims) ? { cols: dims.cols, rows: dims.rows } : DEFAULT_DIMS,
      outside: fittingsOf(entry ?? {}),
      ice: news?.water?.brought ?? 0,
      crated: news?.crated ?? 0,
      blocked: removalBlocker(input, roomId),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.roomId.localeCompare(b.roomId));
}
