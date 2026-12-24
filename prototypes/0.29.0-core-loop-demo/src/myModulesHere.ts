/**
 * 🏘️🖥️ The list of the player's modules (myModules.ts) and what this computer
 * keeps itself: the deeds of the modules they were in here (deeds.ts), and what
 * was picked for the ones nobody has been in yet (mintedModules.ts). What it
 * knows goes on the list, and what another computer said first comes about
 * here as well.
 */
import * as Y from 'yjs';
import { deedsLedger, learnDeed, removeDeed, type DeedEntry } from './deeds';
import { getIdentityPub, hasStoredIdentity } from './keypair';
import { keepMint, keptMint, keptMints, type MintedModule } from './mintedModules';
import { addModules, compareOwners, myModule, myModules, sayGone, type ModuleNews, type MyModule } from './myModules';
import type { RoomBootstrap } from './network/protocol';
import { withPassRoutes } from './network/roomCap';
import { ownerWrite } from './ownerWrites';
import { homeSeed, type HomePass } from './playerBackup';
import { givenName } from './playerHome';
import { NODES_MAX } from './playerList';
import { dismantledHereIds, dismantledRoomIds } from './stationAtlas';
import { moduleLedger, removeFromLedger } from './stationParts';

/** The player's deeds as this computer keeps them, also of a module that was
 *  taken apart. */
function deedsKept(): DeedEntry[] {
  const all = deedsLedger();
  if (all.length === 0) return all; // asking who they are would mint a newcomer's key
  const pub = getIdentityPub();
  return all.filter((d) => (d.pub ?? pub) === pub);
}

/** The deeds of the player who is on this computer now. A module that was taken
 *  apart has none. */
export function myDeeds(): DeedEntry[] {
  const kept = deedsKept();
  if (kept.length === 0) return kept;
  const gone = dismantledRoomIds();
  return kept.filter((d) => !gone.has(d.roomId));
}

/** Has the player a deed of the room on this computer: they were in it here as
 *  its owner, or another computer of theirs said that it is theirs
 *  ({@link learnModules})? */
export function hasDeedHere(roomId: string): boolean {
  return myDeeds().some((d) => d.roomId === roomId);
}

// ── What this computer knows, for the list ──────────────────────────────────

/** What a deed says. */
export function moduleOf({ roomId, name, ventureId, ventureName, isOffice }: DeedEntry): Omit<MyModule, 'at'> {
  return {
    roomId,
    is: 'own',
    name: givenName(roomId, name),
    venture: ventureId ? { id: ventureId, name: ventureName ?? '', ...(isOffice ? { office: true } : {}) } : undefined,
    pick: undefined,
  };
}

/** A module minted here that nobody has been in yet. */
export function moduleBuilding(roomId: string, minted: MintedModule): Omit<MyModule, 'at'> {
  const { parts: _parts, pub: _pub, elsewhere: _elsewhere, ...pick } = minted;
  return { roomId, is: 'building', name: '', pick };
}

/** The way into a module, as an entry has it. */
export type ModuleWay = Pick<MyModule, 'key' | 'nodes'>;

/** The computers that keep a module, once the player is in it at this one,
 *  `self`: it comes first when it is new. The others stay where they are, or
 *  two computers would go on changing the order for each other. */
export function nodesHere(known: readonly string[], self: string | undefined, others: readonly string[]): string[] {
  return [...new Set([...(self && !known.includes(self) ? [self] : []), ...known, ...others])].slice(0, NODES_MAX);
}

/** What this computer knows of the player's modules by itself goes on their
 *  list: the ones it knew before it had one, and what its robots took apart,
 *  before that too. */
export function listWhatIsHere(way: (roomId: string) => ModuleWay, now: number): void {
  const pub = getIdentityPub();
  const mints = keptMints();
  const apart = dismantledHereIds();
  const theirs = [...myModules(pub, now), ...deedsKept(), ...mints.map(([roomId]) => ({ roomId }))];
  for (const { roomId } of theirs) if (apart.has(roomId)) giveUp(roomId, now);
  const mintedAt = new Map(moduleLedger().map((e) => [e.roomId, e.mintedAt]));
  const known = [
    ...myDeeds().map((d) => ({ ...moduleOf(d), at: d.lastSeen })),
    ...mints.map(([roomId, minted]) => ({ ...moduleBuilding(roomId, minted), at: mintedAt.get(roomId) ?? 0 })),
  ];
  addModules(pub, known.map((m) => ({ ...m, ...way(m.roomId) })), now);
}

/** A module is the player's no longer: it was taken apart, or it has another
 *  owner by the write `by`. Where the list knows better, its deed stays. True when
 *  their other computers have not heard of it. */
export function giveUp(roomId: string, now: number, by?: string): boolean {
  const pub = getIdentityPub();
  const news = sayGone(pub, roomId, now, by);
  if (myModule(pub, roomId, now)?.is === 'gone') removeDeed(roomId);
  return news;
}

// ── Which knows better: the list, or the copy of a room on this computer ────

/** Does the copy `doc` of a room know as much of whose it is as the list does?
 *  Another computer of the player's may have been there since this copy was made,
 *  and the computers that keep the room can all have been off then, like this one:
 *  that they agree says nothing. */
export function copyIsCurrent(doc: Y.Doc, listed: MyModule | null): boolean {
  return !listed || compareOwners(listed, { is: 'own', by: ownerWrite(doc) }) <= 0;
}

/** Is a room theirs by the list, where the copy `doc` of it is from before it
 *  came to them, or went, on another computer? Undefined where the copy knows. */
export function theirsByList(doc: Y.Doc, listed: MyModule | null): boolean | undefined {
  return copyIsCurrent(doc, listed) ? undefined : listed?.is !== 'gone';
}

// ── What the list says, here ────────────────────────────────────────────────

/** Is it theirs, with a way in, and was it not by the list until now? */
export function becameTheirs(module: MyModule, before: MyModule | null): boolean {
  return module.is === 'own' && module.key !== undefined && (before?.is !== 'own' || before.key === undefined);
}

/** The way into a room of a list, as a pass. */
export function listedPass({ roomId, key, nodes = [] }: Pick<MyModule, 'roomId' | 'key' | 'nodes'>): HomePass | null {
  return key ? { v: 2, roomId, roomKeyB64: key, memberHints: nodes.map((irohNodeId) => ({ irohNodeId })) } : null;
}

function passOnList(roomId: string, now: number): HomePass | null {
  if (!hasStoredIdentity()) return null; // a newcomer has no list
  const module = myModule(getIdentityPub(), roomId, now);
  return module && module.is !== 'gone' ? listedPass(module) : null;
}

export function listedSeed(roomId: string, now: number): string | null {
  const pass = passOnList(roomId, now);
  return pass && homeSeed(pass);
}

/** A pass to a room, with the computers that keep it by the list beside its
 *  own: a door's pass names the one that made the module, and no other. */
export function withListedRoutes(boot: RoomBootstrap, now: number): RoomBootstrap {
  const pass = passOnList(boot.roomId, now);
  return pass ? withPassRoutes(boot, { ...pass, wtUrl: '', certHashesB64: [] }) : boot;
}

export interface LearnDeps {
  /** Nobody has to furnish the module any more. */
  forgetMinted(roomId: string): void;
  /** The way into the module goes into MY ROOMS; `first`: it became theirs
   *  just now ({@link becameTheirs}). False where there is no way in. */
  file(module: MyModule, first: boolean): boolean;
  /** There is no module any more: the way into it goes out of the rooms. */
  unfile(roomId: string): void;
}

/** What another computer of the player's said first comes about here as well.
 *  Returns the names of the modules this one did not know. */
export function learnModules(news: readonly ModuleNews[], { forgetMinted, file, unfile }: LearnDeps): string[] {
  const pub = getIdentityPub();
  const arrived: string[] = [];
  for (const { now: module, before } of news) {
    const { roomId, is, name, venture, pick, by } = module;
    const minted = keptMint(roomId);
    if (is === 'building') {
      if (pick && !minted) keepMint(roomId, { ...pick, pub, elsewhere: true });
    } else if (is === 'gone') {
      removeDeed(roomId);
      forgetMinted(roomId);
      if (!by) unfile(roomId); // taken apart: one that somebody else has now can still be visited
    } else if (is === 'own') {
      if (minted) {
        // They walked into it over there first: what is in it is on that
        // computer, and not on the one that started its build.
        forgetMinted(roomId);
        removeFromLedger(roomId);
      }
      const isNew = !minted && !deedsLedger().some((d) => d.roomId === roomId);
      learnDeed({
        roomId,
        name: name || 'Module',
        ventureId: venture?.id,
        ventureName: venture?.name,
        isOffice: venture && venture.office === true,
        lastSeen: module.at,
        pub,
      });
      if (file(module, becameTheirs(module, before)) && isNew) arrived.push(name);
    }
  }
  return arrived;
}
