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
import { NODES_MAX, addModules, myModule, myModules, sayGone, type ModuleNews, type MyModule } from './myModules';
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

/** The write that made the owner of the room `doc` who it is, for the list: how
 *  many there were with it, the number of its writer, and which of theirs it was.
 *  Yjs keeps the place of each one before, and every copy of the room comes to
 *  have them all: the copy with more of them has seen more. What the list says so
 *  far, `listed`, is known here too, so another write than the one it goes by
 *  counts for more, also in a copy that lacks some of those before it. */
export function ownerWrite(doc: Y.Doc, listed: MyModule | null): string | undefined {
  const last = (doc.getMap('roomInfo') as unknown as { _map?: Map<string, Y.Item> })._map?.get('owner');
  if (!last) return undefined;
  let writes = 0;
  for (let item: Y.Item | null = last; item; item = item.left) writes += item.length;
  const write = `.${last.id.client.toString(36)}.${last.id.clock.toString(36)}`;
  const known = parseInt(listed?.by ?? '', 36) || 0;
  return `${Math.max(writes, listed?.by?.endsWith(write) ? known : known + 1).toString(36)}${write}`;
}

/** Does the copy `doc` of a room have what the list's word on it goes by? Another
 *  computer of the player's may have been there since this copy was made, and the
 *  computers that keep the room can all have been off then, like this one: that
 *  they agree says nothing. */
export function copyIsCurrent(doc: Y.Doc, listed: MyModule | null): boolean {
  if (!listed?.by) return listed?.is !== 'gone'; // no copy says that it was taken apart
  const [, writer, nth] = listed.by.split('.').map((n) => parseInt(n, 36));
  return (Y.decodeStateVector(Y.encodeStateVector(doc)).get(writer) ?? 0) > nth;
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
