/**
 * 🚏🤖 The gate's own room, as its keeper reads and writes it (gateKeeper.ts):
 * the docs bound for the room a game stands in (main.ts), or for the copy of
 * it that the background program's keeper stands in (ferryNodeEntry.ts). One
 * wiring for both, so the two never read a gate differently.
 */

import type * as Y from 'yjs';
import { dockChain, projectionPoseFromWall } from './adapter';
import { applyDeparturesPublish, readDepartureFerries } from './departuresDoc';
import { halfAlongWall } from './doorMatch';
import { readAutoFerryGates } from './doorPolicy';
import { readAllDoorsIfComplete, readDoor, writeDoorRecordTo } from './doorsDoc';
import { ferryBerthIn, noteFerryBerth } from './ferryBerths';
import type { GateKeeperDeps } from './gateKeeper';
import { siteOfModule } from './outpost';
import { sameStationReader } from './routeKeeper';
import { releasePlaceOf } from './shipArrival';
import { pairingAllowedByFlight } from './shipDoc';
import { readResolvedFlight } from './shipRoute';
import { moduleOverlapAt, readAtlas } from './stationAtlas';
import { dockLockedByMove, towHoldsDock } from './stationMove';

export type GateRoom = Pick<GateKeeperDeps,
  | 'roomId' | 'gates' | 'doors' | 'door' | 'ferries' | 'noted' | 'noteBerth' | 'doorPose' | 'overlap' | 'writeDoor'
  | 'dockLocked' | 'stationPlace' | 'mayPair' | 'sameStation' | 'towing' | 'publishHere' | 'doc' | 'site'>;

export function gateRoom(o: {
  /** The room's id ('' when none) and its doc, the one that is bound. */
  roomId: () => string;
  doc: () => Y.Doc | null | undefined;
  /** A gate's wall and along-wall centre there. */
  doorPose: GateKeeperDeps['doorPose'];
}): GateRoom {
  const { roomId, doorPose } = o;
  return {
    roomId,
    // 📦 For the robots that load at its gates (gateLoader.ts).
    doc: o.doc,
    // ⛏️ A ferry that comes to the rocks docks at an outpost that is there.
    site: (now) => {
      const doc = o.doc();
      return doc ? siteOfModule(doc, now) : null;
    },
    // 🚏🤖 Bounded reads of peer-written maps, null when a peer flooded one:
    // the keeper then does nothing.
    gates: () =>
      readAutoFerryGates()?.map(({ doorId, policy }) => ({
        doorId,
        ...(policy.gate !== undefined ? { gate: policy.gate } : {}),
        ...(policy.gateAccess ? { access: policy.gateAccess } : {}),
        ...(policy.reservedFor ? { reservedFor: policy.reservedFor } : {}),
        record: readDoor(doorId),
      })) ?? null,
    doors: readAllDoorsIfComplete,
    door: readDoor,
    ferries: readDepartureFerries,
    noted: (ship) => {
      const doc = o.doc();
      return doc ? ferryBerthIn(doc, ship) : undefined;
    },
    noteBerth: (ship, dock) => {
      const calls = new Set(readDepartureFerries().map(({ shipRoomId }) => shipRoomId));
      const doc = o.doc();
      if (doc) noteFerryBerth(doc, ship, dock, (id) => calls.has(id));
    },
    doorPose,
    // 🛰️ As a DOCK checks (docking.ts redockPortAnswer): the ferry, docked at
    // this gate, must not land on another module of the station. Only the
    // ferry's own module may sit there: the candidate is the ferry, so no
    // module of the station near it counts as the berth being joined.
    overlap: (doorId, ferry) => {
      const pose = doorPose(doorId);
      if (!pose) return null;
      const dims = readAtlas()[ferry.roomId]?.dims;
      const at = projectionPoseFromWall(
        pose.wall,
        pose.lateral,
        dockChain(),
        ferry.farWall ?? null,
        ferry.farLateral ?? 0,
        ferry.farWall ? halfAlongWall(dims, ferry.farWall) : undefined,
      );
      return moduleOverlapAt(roomId(), { ...at, dims }, { joining: ferry.roomId })?.name ?? null;
    },
    writeDoor: (doorId, rec) => {
      const doc = o.doc();
      if (doc) writeDoorRecordTo(doc, doorId, rec);
    },
    // 🚚 A station between planets, or a tug's tow, holds its docks.
    dockLocked: dockLockedByMove,
    // 🚚 …and a dock made over the ferry's room rechecks where this station
    // orbits once that room's moves are learned (gateKeeper.stationDock).
    stationPlace: releasePlaceOf,
    mayPair: () => pairingAllowedByFlight(readResolvedFlight()).ok,
    sameStation: sameStationReader,
    towing: (shipRoomId, now) => towHoldsDock([shipRoomId], now),
    publishHere: (pub) => {
      const doc = o.doc();
      if (doc) applyDeparturesPublish(doc, pub);
    },
  };
}
