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
import { NODES_MAX, addModules, myModule, myModules, ownerChange, sayGone, type ModuleNews, type MyModule } from './myModules';
import type { RoomBootstrap } from './network/protocol';
import { withPassRoutes } from './network/roomCap';
import { homeSeed, type HomePass } from './playerBackup';
import { givenName } from './playerHome';
import { dismantledHere, dismantledRoomIds } from './stationAtlas';
import { moduleLedger, removeFromLedger } from './stationParts';

/** The deeds of the player who is on this computer now. A module that was taken
 *  apart has none. */
export function myDeeds(): DeedEntry[] {
  const all = deedsLedger();
  if (all.length === 0) return all; // asking who they are would mint a newcomer's key
  const pub = getIdentityPub();
  const gone = dismantledRoomIds();
  return all.filter((d) => (d.pub ?? pub) === pub && !gone.has(d.roomId));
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
 *  list: the ones it knew before it had one, and what its robots took apart. */
export function listWhatIsHere(way: (roomId: string) => ModuleWay, now: number): void {
  const pub = getIdentityPub();
  for (const { roomId } of myModules(pub, now)) if (dismantledHere(roomId)) giveUp(roomId, now);
  const mintedAt = new Map(moduleLedger().map((e) => [e.roomId, e.mintedAt]));
  const known = [
    ...myDeeds().map((d) => ({ ...moduleOf(d), at: d.lastSeen })),
    ...keptMints().map(([roomId, minted]) => ({ ...moduleBuilding(roomId, minted), at: mintedAt.get(roomId) ?? 0 })),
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

/** A writer's number, of up to 53 bits (firstVisit.ts), in so many characters. */
const WRITER = 11;
/** Of more changes of owner than this in one room, the first are only counted. */
const WRITERS_MAX = 32;

/** The write that made the owner of the room `doc` who it is, by the name that the
 *  list has for it: the numbers of the writers of all the ones it was made on top
 *  of, the first one first, and its own. Every copy that has the write has those,
 *  so each names it alike, and where copies come together the name that sorts last
 *  is the one of the write that counts there. That is Yjs's own order: a write
 *  counts over the one it was made on top of, and of two made apart from each other
 *  the one by the higher number does, with all that was made on top of it. */
export function ownerWrite(doc: Y.Doc): string | undefined {
  const last = (doc.getMap('roomInfo') as unknown as { _map?: Map<string, Y.Item> })._map?.get('owner');
  const writers: string[] = []; // the last one first
  let writes = 0;
  for (let id = last?.lastId ?? null; id; ) {
    const { id: first, origin } = Y.getItem(doc.store, id); // it can be several in a row by one writer
    writes += id.clock - first.clock + 1;
    while (writers.length < Math.min(writes, WRITERS_MAX)) writers.push(first.client.toString(36).padStart(WRITER, '0'));
    id = origin;
  }
  // This one sorts after every writer's number.
  if (writes > WRITERS_MAX) writers.push(`z${(writes - WRITERS_MAX).toString(36).padStart(WRITER - 1, '0')}`);
  return writers.reverse().join('') || undefined;
}

/** Does the copy `doc` of a room know as much of whose it is as the list does?
 *  Another computer of the player's may have been there since this copy was made,
 *  and the computers that keep the room can all have been off then, like this one:
 *  that they agree says nothing. */
export function copyIsCurrent(doc: Y.Doc, listed: MyModule | null): boolean {
  return !listed || ownerChange(listed) <= (ownerWrite(doc) ?? '');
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

/** The way into a module of the list, as a pass. */
export function listedPass({ roomId, key, nodes = [] }: MyModule): HomePass | null {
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
}

/** What another computer of the player's said first comes about here as well.
 *  Returns the names of the modules this one did not know. */
export function learnModules(news: readonly ModuleNews[], { forgetMinted, file }: LearnDeps): string[] {
  const pub = getIdentityPub();
  const arrived: string[] = [];
  for (const { now: module, before } of news) {
    const { roomId, is, name, venture, pick } = module;
    const minted = keptMint(roomId);
    if (is === 'building') {
      if (pick && !minted) keepMint(roomId, { ...pick, pub, elsewhere: true });
    } else if (is === 'gone') {
      removeDeed(roomId);
      forgetMinted(roomId);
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
