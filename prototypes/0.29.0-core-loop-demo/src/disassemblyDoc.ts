/**
 * 🔧 Taking a module off the station, in the docs: what disassembly.ts decides
 * from, read as of now, and the start and the end of the job. While the robots
 * work, moduleBuildDoc.ts keeps it like any other of theirs.
 *
 * Whether the local player may do either is the caller's to ask (docking.ts).
 */

import { disassemblyCandidates, doorsJoinedTo, removalBlocker, type CandidateInput, type DisassemblyCandidate } from './disassembly';
import { readAllDoors, readAllDoorsIfComplete, readDoor, transactDoorWrites, writeDoorTombstone } from './doorsDoc';
import { getPlayerId } from './identity';
import { getIdentityPub } from './keypair';
import { jobIdOf, type DoorBuild } from './moduleBuild';
import { finishModuleBuild, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { apartBill, apartSteps } from './moduleSize';
import { keptDeed } from './roomDeedDoc';
import { dismantleInAtlas, farEndOf, readAtlas, roomIdFromSeed, sharedRoomsNaming } from './stationAtlas';
import { currentStation } from './stations';

/** What every check of what may come off this room reads, as of now. */
function inputAt(hereRoomId: string): CandidateInput {
  // The room's doors read whole, or a capped read flagged as partial: a door
  // to the module it left out would stay unsealed (removalBlocker holds it).
  const whole = readAllDoorsIfComplete();
  return {
    atlas: readAtlas(),
    hereRoomId,
    doors: whole ?? readAllDoors(),
    doorsPartial: !whole,
    jobsPartial: readRoomBuilds().partial,
    playerId: getPlayerId(),
    identityPub: getIdentityPub(),
    deedOf: keptDeed,
    welcomeRoomId: currentStation()?.welcomeRoomId ?? null,
    // What this room's visitors published of the rooms naming a module, past
    // the ones the atlas keeps.
    namedBy: sharedRoomsNaming,
  };
}

/** The modules the robots of this room could take apart. */
export function modulesToTakeApart(hereRoomId: string): DisassemblyCandidate[] {
  return disassemblyCandidates(inputAt(hereRoomId));
}

/** Put the room's robots to taking a module apart, at `at` when that door
 *  leads to it. Why it can't be, or null once the job is theirs. */
export function startTakingApart(hereRoomId: string, roomId: string, at?: string): string | null {
  const module = modulesToTakeApart(hereRoomId).find((m) => m.roomId === roomId);
  const doorId = module?.doorIds.find((id) => id === at) ?? module?.doorId;
  const record = doorId ? readDoor(doorId) : undefined;
  if (!module || !doorId || !record?.paired) return 'it is not joined to this room any more';
  const { name, dims, outside, blocked } = module;
  if (blocked) return blocked;
  // Where it stands is kept as the station's list has it now, for whoever
  // draws it coming down.
  const { farWall, farLateral } = farEndOf(readAtlas(), hereRoomId, { ...record, targetRoomId: roomId });
  return startModuleBuild({
    kind: 'apart', roomId, name, dims, doorId,
    pairing: { ...record, ...(farWall && { farWall, farLateral }), farDims: dims },
    steps: apartSteps(dims, outside), back: apartBill(dims, outside),
  });
}

/** Why nothing can be changed on this room's own module while the robots of the
 *  next one take it apart, or null. */
export function takenApartFrom(roomId: string): string | null {
  const taker = Object.values(readAtlas()).find((e) => e.builds?.some((b) => b.kind === 'apart' && b.roomId === roomId));
  return taker ? `it is being taken apart from ${taker.name}` : null;
}

/** Is the module still joined to the door its job is at? One that was undocked
 *  meanwhile is whole again, and there is nothing left to do here. */
export function stillJoined({ doorId, roomId }: DoorBuild): boolean {
  const record = readDoor(doorId);
  return record?.paired === true && roomIdFromSeed(record.connectedRoomAddress) === roomId;
}

/**
 * The robots are done with it: the module comes off the station. Why it can't
 * yet, or null once it is off.
 *
 * One transaction of the room doc: the doors sealed as UNDOCK seals them, the
 * job done, its materials in the room, and the module's tombstone in the
 * shared atlas land together (dismantleInAtlas publishes it there, and writes
 * our own atlas in the same step), so no reload or visitor ever finds the job
 * ended and the module still mapped.
 */
export function endTakingApart(hereRoomId: string, job: DoorBuild): string | null {
  const input = inputAt(hereRoomId);
  const blocker = removalBlocker(input, job.roomId);
  if (blocker) return blocker;
  // Its own robots may have given it another length, or more outside, before word
  // of this job got there: what comes back is what it was built of by now.
  const module = disassemblyCandidates(input).find(({ roomId }) => roomId === job.roomId);
  transactDoorWrites(() => {
    for (const d of doorsJoinedTo(input, job.roomId)) writeDoorTombstone(d.doorId, d.address);
    finishModuleBuild(jobIdOf(job), Date.now(), module && apartBill(module.dims, module.outside));
    dismantleInAtlas(job.roomId, Date.now());
  });
  return null;
}
