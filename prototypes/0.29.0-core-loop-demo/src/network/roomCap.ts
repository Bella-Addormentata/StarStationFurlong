import * as ed from '@noble/ed25519';
import { blake3 } from '@noble/hashes/blake3';
import { sha512 } from '@noble/hashes/sha512';
import type { ContactCard, RoomBootstrap, RoomMemberHint } from './protocol.ts';

// @noble's synchronous verify needs the hash wired once (keypair.ts does the
// same; whichever module loads first).
if (!ed.etc.sha512Sync) ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

/**
 * The `cap` envelope payload the browser hands its LOCAL node over loopback
 * (ChiaHub Slice 3; #231 N8 + D3). The node needs the room key to derive the
 * room's chain lookup hint and its knock lane; the flags say what it may do
 * with it. Nothing is written under a room key: the Chia Mesh switch that
 * armed a room's own record (`chiaMode`) is gone with that record's writer
 * (stage 4 design §13 row 12), and the payload no longer carries the flag.
 *
 *  - `publicRoom` N8: this room is PUBLIC SPACE — its seed ships inside every
 *                 build (the welcome room) or its passage policy lets anyone walk
 *                 in, so anyone can derive its hint. The node uses and hands
 *                 out no card under such a key and never reads under
 *                 it either (D6). The node also recognises the bundled key on its
 *                 own (`chia_rooms.rs`), so this flag is belt, that is braces.
 *                 `null`: not known YET — the first cap of a join goes out before
 *                 the room's door documents are bound (#272 review round 3); the
 *                 node then hands out no card of ours, as for PUBLIC, but
 *                 may use the cards a private pass brought (`passPrivate`).
 */
export interface RoomCapPayload {
  roomKeyB64: string;
  publicRoom: boolean | null;
  /** Monotonic within a browser session (the ms clock, bumped past the last
   *  one sent). Every cap rides its own stream and streams may land out of
   *  order, so the node keeps the highest `seq` it has seen per room and drops
   *  anything older; a stale PRIVATE can then never overwrite a fresh PUBLIC. */
  seq: number;
  /** #231 P6b: the per-room "share my card in this room" toggle (default on).
   *  Off, the node hands no card to the room's members, files none of theirs
   *  and reads no inbox for the room. */
  shareCard: boolean;
  /** #231 P6b: the node-signed contact cards this room's pass carries for its
   *  members, so the node can find and knock on them by key before it meets
   *  them. Never sent for a public room (N8 extends to `ck`); the node verifies
   *  every card and files them only where the room's posture allows cards. */
  memberCards?: ContactCard[];
  /** #231 P6b (#272 review round 3): this session joined by a pass that
   *  carried member cards. A pass to a public room carries none (its minter
   *  strips them), so while the posture is not yet known the node may USE the
   *  pass's cards — file them, knock on the host — though it hands out none of
   *  its own until the room is known private. Sent only with `memberCards`. */
  passPrivate?: boolean;
  /** #272 review round 9: sent by a background PASS PREFETCH (the room list
   *  warming a room the player holds a pass to, roomPasses.ts), not by the
   *  primary session. The prefetch cannot read the room's posture, so the cap
   *  says unknown: the node may use the pass's cards — file
   *  them, knock on the host when every live route fails, which is what makes
   *  an unreachable room's prefetch ready at all — and knows the room's key
   *  (the bundled one, for the welcome room's beacon fall-through); it
   *  hands out no card of ours. The node lets it replace no cap that the
   *  primary session sent, save one that came under another room key and never
   *  learnt the posture (`gives_way` in chia_rooms.rs). Under the same key the
   *  pass's cards count beside such a cap. */
  prefetch?: boolean;
  /** 🌐 This is no module but a record that is everybody's: the lobby chat, or
   *  the market's board. It has no owner and no name on record, by which the
   *  node tells whether it has the state of a module, so that is not waited
   *  for: whoever has it open is in, and is a way in for others
   *  (`room_list.rs`). Always sent with `publicRoom` true. */
  commons?: boolean;
  /** 📋 The one switch "List my computer in the rooms it holds" (roomHolders.ts)
   *  for the node, which writes the lists a newcomer finds a room by
   *  (`room_list.rs`). It is about the computer, not this room. Left out by a
   *  session that cannot say; the node lists nothing until a page has said on. */
  listed?: boolean;
  /** 🚪 The player waits for this room: they have just pasted its pass, jumped
   *  into it, opened its link, started at home, sent the SpacePhone looking for
   *  it or let friends find them for it, by LET FRIENDS FIND ME or by LIST ME
   *  in the Network rows (roomAsked.ts). It is a word about the moment, not
   *  about the room, so the node keeps it beside the cap and not in it, with the
   *  computers that `memberCards` names: the first of them, the one the pass was
   *  made on, is knocked on first. For half an hour from the cap that says it,
   *  and while a page has the room open and nobody whom the node is linked to
   *  there has brought it, a knock through Chia for this room is written ahead
   *  of the node's other Chia writes (`chia_knock.rs` KnockAsks). A pass prefetch
   *  says it too: that is the session such a player waits on. Left out where
   *  nobody waits, as in the caps of the rooms the game keeps warm by itself; a
   *  cap without it takes nothing back. */
  awaited?: boolean;
}

/** Cards one cap carries at most (a room's roster, not an address book). */
export const MAX_CAP_MEMBER_CARDS = 64;

export function buildRoomCapPayload(
  roomKeyB64: string,
  publicRoom: boolean | null | undefined,
  seq: number,
  shareCard: boolean = true,
  memberCards: readonly ContactCard[] = [],
  prefetch: boolean = false,
): RoomCapPayload {
  const payload: RoomCapPayload = {
    roomKeyB64,
    publicRoom: prefetch || publicRoom === undefined || publicRoom === null ? null : !!publicRoom,
    seq: Math.max(0, Math.floor(seq)) || 0,
    shareCard: shareCard !== false,
  };
  if (prefetch) payload.prefetch = true;
  if (payload.publicRoom !== true && memberCards.length > 0) {
    payload.memberCards = memberCards.slice(0, MAX_CAP_MEMBER_CARDS);
    payload.passPrivate = true;
  }
  return payload;
}

/** A contact card as it may arrive from a pass or from the node: every field
 *  present with its type, the timestamp one the node can read, nothing more
 *  trusted than that (the node verifies the signature). `null` for anything
 *  else. */
export function normalizeContactCard(value: unknown): ContactCard | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as Record<string, unknown>;
  if (typeof c.nodeId !== 'string' || c.nodeId.length === 0) return null;
  if (typeof c.ck !== 'string' || c.ck.length === 0) return null;
  if (typeof c.kxPk !== 'string' || c.kxPk.length === 0) return null;
  if (typeof c.sig !== 'string' || c.sig.length === 0) return null;
  // A timestamp the node reads as a u64: a safe integer. A card saying `1e100`
  // (or anything past 2^53) is left out HERE, since the node refuses a cap it
  // cannot read whole — the room's key and posture, and a later Share Card
  // OFF, with it (#272 review round 13). A fraction is floored, as before.
  const issuedAt = typeof c.issuedAt === 'number' ? Math.floor(c.issuedAt) : Number.NaN;
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) return null;
  return { nodeId: c.nodeId, ck: c.ck, kxPk: c.kxPk, issuedAt, sig: c.sig };
}

/** What a node signs for its contact card (`chia_contact::card_sign_bytes`):
 *  blake3 over a domain prefix and the card's fields, newline-separated. */
export function contactCardSignBytes(card: Pick<ContactCard, 'nodeId' | 'ck' | 'kxPk' | 'issuedAt'>): Uint8Array {
  return blake3(new TextEncoder().encode(`ssf-contact-card:v1\n${card.nodeId}\n${card.ck}\n${card.kxPk}\n${card.issuedAt}`));
}

/** #231 P6b (#272 review round 15): does the card carry a valid Ed25519
 *  signature by the node it names (the node id is the key, hex)? What the
 *  node checks of every card it receives (`chia_contact::verify_card`), done
 *  here for the one card the browser KEEPS — its own node's, off the `card`
 *  lane — because a pre-P6b node does not know that lane and forwards a
 *  peer's envelope of the kind: a forgery naming our node with a far-future
 *  `issuedAt` would otherwise take the slot and defeat every genuine card
 *  after it (`newerCard`), and the passes minted here would carry a card
 *  every recipient rejects. */
export function verifyContactCard(card: ContactCard): boolean {
  // Every hint's card is verified as it is normalized (round 16), and a pass
  // is decoded many times over a session, so each distinct card is checked
  // once: a signature does not change its mind.
  const key = `${card.nodeId}\n${card.ck}\n${card.kxPk}\n${card.issuedAt}\n${card.sig}`;
  const known = verifiedCards.get(key);
  if (known !== undefined) return known;
  let ok = false;
  try {
    ok = /^[0-9a-f]{64}$/i.test(card.nodeId) && /^[0-9a-f]{128}$/i.test(card.sig)
      && ed.verify(ed.etc.hexToBytes(card.sig), contactCardSignBytes(card), ed.etc.hexToBytes(card.nodeId));
  } catch {
    ok = false;
  }
  if (verifiedCards.size >= VERIFIED_CARDS_KEPT) verifiedCards.delete(verifiedCards.keys().next().value!);
  verifiedCards.set(key, ok);
  return ok;
}

/** Verdicts on cards seen this session, oldest out first. */
const VERIFIED_CARDS_KEPT = 512;
const verifiedCards = new Map<string, boolean>();

/** #231 P6b (#272 review round 15): the card to hold once `incoming` arrived
 *  over the `card` lane — `incoming`, when it names `nodeId` (the node we are
 *  connected to), its signature verifies and it is at least as new as the card
 *  held FOR THAT NODE; otherwise `held`, unchanged. The slot is one per
 *  browser, not per node (round 16): after a switch of nodes it still holds
 *  the previous node's card, and dates compare only between cards of one
 *  node — a card held for another node yields whatever its date, else
 *  `getLocalNodeHint` would leave it out and every pass minted here would go
 *  without our card. */
export function acceptNodeCard(held: ContactCard | null, incoming: unknown, nodeId: string | null | undefined): ContactCard | null {
  const card = normalizeContactCard(incoming);
  if (!card || !nodeId || card.nodeId !== nodeId || !verifyContactCard(card)) return held;
  const ours = held && held.nodeId === nodeId ? held : undefined;
  return newerCard(ours, card) ?? card;
}

/** Of two cards for one node, the one issued later (a rotated key wins). */
export function newerCard(a: ContactCard | undefined, b: ContactCard | undefined): ContactCard | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.issuedAt > a.issuedAt ? b : a;
}

/** The cards a room's member hints carry, one per node, for the cap. */
export function memberCardsOf(hints: readonly { irohNodeId: string; nodeCard?: ContactCard }[] | undefined): ContactCard[] {
  const out: ContactCard[] = [];
  const seen = new Set<string>();
  for (const h of hints ?? []) {
    const card = normalizeContactCard(h.nodeCard);
    if (!card || card.nodeId !== h.irohNodeId || seen.has(card.nodeId)) continue;
    seen.add(card.nodeId);
    out.push(card);
  }
  return out;
}

/** The switches flipped THIS session that the browser REFUSED to store, per
 *  room, consulted before storage (#272 review round 6): a browser that refuses
 *  the write (privacy mode, a full quota) must not leave the panel saying OFF
 *  while the cap, the pass builders and the node keep reading the stored ON.
 *  The choice is recorded here first and persisted on top; once stored, the
 *  copy here goes (round 7): storage is the one word every tab of this
 *  station reads, and a copy kept would hide a later OFF another tab stored. */
const sessionFlags = new Map<string, boolean>();

function readFlag(key: string, fromStored: (stored: string | null) => boolean): boolean {
  const live = sessionFlags.get(key);
  if (live !== undefined) return live;
  try {
    return fromStored(localStorage.getItem(key));
  } catch {
    return fromStored(null);
  }
}

function writeFlag(key: string, on: boolean): void {
  sessionFlags.set(key, on);
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    return; /* privacy mode: the choice holds for this session all the same */
  }
  sessionFlags.delete(key); // stored: every tab reads it from there now
}

/** Tests: forget this session's choices. */
export function forgetSessionFlags(): void {
  sessionFlags.clear();
}

const shareCardKey = (roomId: string) => `ssf-chia-share-card-${roomId}`;

/** The per-room "share my card" flag (`ssf-chia-share-card-<roomId>`): on
 *  unless the player turned it off — this session (`setShareCard`) or in a
 *  stored one; tolerant of privacy mode. */
export function readShareCard(roomId: string): boolean {
  return readFlag(shareCardKey(roomId), (stored) => stored !== '0');
}

/** The Share Card switch's word for `roomId`, effective at once for every
 *  reader, persisted when the browser allows. */
export function setShareCard(roomId: string, on: boolean): void {
  writeFlag(shareCardKey(roomId), on);
}

/** #231 P6b: a member hint as a ROUTE alone — node id, relays, direct
 *  addresses — and no contact card. What leaves the room-gated pass builders
 *  (the personal contact card a player hands a friend, and through it the
 *  friend-of-friend introductions it consents to) carries no card: a card is
 *  handed out in a private room's pass, by the room's and the node's switches,
 *  and nowhere else (#272 review round 7). */
export function routeHint(hint: RoomMemberHint): RoomMemberHint {
  const { nodeCard: _card, ...route } = hint;
  return route;
}

/** The non-empty strings of an array-shaped value, nothing else. */
export function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

/** A member hint as a pass or a room doc may spell it: a node id, its routes,
 *  and (#231 P6b) its card only when the card names this very node AND its
 *  signature verifies (#272 review round 16). The node checks every card it is
 *  handed too, but hints MERGE before that, the newer card of two standing
 *  (`mergeMemberHints`): a pass carrying a forged card for a member, dated at
 *  the end of time, would otherwise displace that member's genuine card in
 *  every pass minted from it — our own card, verified off the `card` lane,
 *  among them — and every recipient would reject the forgery and lose the way
 *  to knock. The route stays whatever the card. */
export function normalizeMemberHint(value: unknown): RoomMemberHint | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  if (typeof entry.irohNodeId !== 'string' || entry.irohNodeId.length === 0) {
    return null;
  }
  const relayHints = normalizeStringArray(entry.irohRelayUrls);
  const directHints = normalizeStringArray(entry.irohDirectAddrs);
  const card = normalizeContactCard(entry.nodeCard);
  return {
    irohNodeId: entry.irohNodeId,
    irohRelayUrls: relayHints.length ? relayHints : undefined,
    irohDirectAddrs: directHints.length ? directHints : undefined,
    nodeCard: card && card.nodeId === entry.irohNodeId && verifyContactCard(card) ? card : undefined,
  };
}

/** Every member hint a bootstrap carries: its `memberHints`, then the legacy
 *  single-peer fields as one more. */
export function collectMemberHints(boot: RoomBootstrap | null | undefined): RoomMemberHint[] {
  if (!boot) return [];
  const hints: RoomMemberHint[] = [];
  if (Array.isArray(boot.memberHints)) {
    for (const hint of boot.memberHints) {
      const normalized = normalizeMemberHint(hint);
      if (normalized) {
        hints.push(normalized);
      }
    }
  }
  if (boot.irohNodeId) {
    hints.push({
      irohNodeId: boot.irohNodeId,
      irohRelayUrls: boot.irohRelayUrls ?? boot.relays,
      irohDirectAddrs: boot.irohDirectAddrs,
    });
  }
  return hints;
}

/** One hint per node: routes unioned, and of two cards for one node the
 *  newer stands (#231 P6b) — every card here verified where its hint was
 *  normalized or kept (`normalizeMemberHint`, `acceptNodeCard`). */
export function mergeMemberHints(...hintLists: RoomMemberHint[][]): RoomMemberHint[] {
  const merged = new Map<string, RoomMemberHint>();
  for (const list of hintLists) {
    for (const hint of list) {
      const existing = merged.get(hint.irohNodeId);
      if (!existing) {
        merged.set(hint.irohNodeId, {
          irohNodeId: hint.irohNodeId,
          irohRelayUrls: hint.irohRelayUrls ? [...hint.irohRelayUrls] : undefined,
          irohDirectAddrs: hint.irohDirectAddrs ? [...hint.irohDirectAddrs] : undefined,
          nodeCard: hint.nodeCard,
        });
        continue;
      }
      existing.nodeCard = newerCard(existing.nodeCard, hint.nodeCard);
      const relays = new Set([...(existing.irohRelayUrls ?? []), ...(hint.irohRelayUrls ?? [])]);
      const addrs = new Set([...(existing.irohDirectAddrs ?? []), ...(hint.irohDirectAddrs ?? [])]);
      existing.irohRelayUrls = relays.size ? Array.from(relays) : undefined;
      existing.irohDirectAddrs = addrs.size ? Array.from(addrs) : undefined;
    }
  }
  return Array.from(merged.values());
}

/** #231 P6b (#272 review round 14): the member hints of an imported pass
 *  resolved against the LOCAL node for a bridged join — the pass's own hints,
 *  cards and all, and our node as a ROUTE. Our own card never rides in: the
 *  local bootstrap attaches it by the posture of the room we STAND in, while
 *  the pass is the destination room's word on cards. A cardless pass to a
 *  public room, imported while standing in a private one, would otherwise
 *  reach the node as a private pass (`passPrivate`, our card its only card)
 *  for as long as the posture is unknown — which, for a pass prefetch, is
 *  always — and the node would file contacts and read the inbox for a room
 *  whose pass brought none. A card the pass itself carries for our node stays:
 *  its minter put it there. */
export function bridgeMemberHints(imported: RoomBootstrap, localBoot: RoomBootstrap): RoomMemberHint[] {
  return mergeMemberHints(collectMemberHints(imported), collectMemberHints(localBoot).map(routeHint));
}

/** 🛰️ A pass the player holds with another pass's routes beside its own: one
 *  hint per node, routes unioned, the held pass's first (`mergeMemberHints`).
 *  For a docking where the player supplied a pass to the very room a bundled
 *  pass names (welcomeOnly.ts): the supplied pass stands as it is — its key,
 *  its bridge to the local node, its hints, which may name a holder the
 *  bundled pass does not — and the bundled pass's holders are dialed too.
 *  Routes only: a pass for another room adds nothing. */
export function withPassRoutes(held: RoomBootstrap, extra: RoomBootstrap): RoomBootstrap {
  if (held.roomId !== extra.roomId) return held;
  return { ...held, memberHints: mergeMemberHints(collectMemberHints(held), collectMemberHints(extra)) };
}

/** 🎫 An address to a room with the pass the player holds to that room beside
 *  it, as [`withPassRoutes`] joins them, for an address that is no pass to it
 *  itself: a door's, or a session's that came by one. Where the held pass
 *  brings a contact card, the room key it came with goes along. The computer
 *  the card names reads its knocks under that key, and an address may hold
 *  another: one that was made up on a computer that did not have the room's
 *  own at hand. And its computers come first then, in its own order: the node
 *  knocks on them in the order of the cap's cards, and the one the pass was
 *  made on is the likeliest to be on (chia_knock.rs KnockAsks). */
export function withPassCards(address: RoomBootstrap, held: RoomBootstrap): RoomBootstrap {
  const theirs = collectMemberHints(held);
  if (held.roomId !== address.roomId || memberCardsOf(theirs).length === 0) return withPassRoutes(address, held);
  const memberHints = mergeMemberHints(theirs, collectMemberHints(address));
  return { ...address, ...(held.roomKeyB64 ? { roomKeyB64: held.roomKeyB64 } : {}), memberHints };
}

/** 🏠 A room on this computer's own node, as the record a pass to it holds:
 *  the node by loopback, and the routes everyone else dials it by. For a dock
 *  (main.ts ownHomeSeed), so no contact card: a ship's door carries the pass
 *  of the room it is docked to, for everyone aboard to read. And no mint
 *  time: the same node gives the same record on every read, so a gate looked
 *  up twice is one address. */
export function ownNodeRecord(
  roomId: string,
  roomKeyB64: string,
  node: { port: number; base64: string },
  hint: RoomMemberHint | null,
): RoomBootstrap {
  const route = hint ? routeHint(hint) : null;
  return {
    v: 2,
    roomId,
    roomKeyB64,
    wtUrl: `https://127.0.0.1:${node.port}`,
    certHashesB64: [node.base64],
    ...(route ? {
      memberHints: [route],
      irohNodeId: route.irohNodeId,
      irohRelayUrls: route.irohRelayUrls,
      irohDirectAddrs: route.irohDirectAddrs,
    } : {}),
  };
}

/** #231 P6b: the hints a PASS carries, card-wise. A pass to a PUBLIC room
 *  carries no card at all (N8 extends to `ck`). A pass to a private room
 *  carries every card known — except this station's own while the room's
 *  "Share Card" switch is off (#272 review): the switch is per room, the
 *  cached card is not, so a card received in another room, or before the
 *  switch went off, must not ride out of this one. Other members' cards stay:
 *  each came in with this room's pass, where its owner's own switch put it. */
export function cardsForPass(
  hints: readonly RoomMemberHint[],
  publicRoom: boolean,
  shareOwnCard: boolean,
  selfNodeId: string | null | undefined,
): RoomMemberHint[] {
  return hints.map((hint) => {
    if (!hint.nodeCard) return hint;
    if (publicRoom || (!shareOwnCard && hint.irohNodeId === selfNodeId)) {
      const { nodeCard: _card, ...rest } = hint;
      return rest;
    }
    return hint;
  });
}

/** JSON for `btoa`: every character beyond Latin-1 spelled as the `\\uXXXX`
 *  escape JSON allows, since `JSON.stringify` writes such characters as they
 *  are and `btoa` takes Latin-1 alone (#272 review round 13). Reads back the
 *  same; a surrogate pair becomes two escapes, as JSON spells one. */
export function latin1Json(value: unknown): string {
  return JSON.stringify(value).replace(/[^\u0000-\u00ff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** #231 P6b: a pass seed with every node card struck from its member hints —
 *  what may leave for a PUBLIC audience (#272 review round 11). A seed is the
 *  base64 JSON of a `RoomBootstrap`, bare or in a pass URL's `?seed=` param;
 *  one minted while the room was private carries the members' cards, and the
 *  station atlas publishes the room's stored seed into the room doc once its
 *  passage is public, so a public visitor would have read every member's
 *  contact key out of the older pass. The route stays (node ids, relays,
 *  direct addresses); only the cards go. A seed with no card, or one that is
 *  not such JSON (a bundled station's URL, a bare room fragment), is returned
 *  as it is. A seed whose JSON spells a character beyond Latin-1 is re-encoded
 *  the same way (`latin1Json`, round 13), never handed back with its cards. */
export function seedWithoutCards(seed: string): string {
  const strip = (b64: string): string | null => {
    let boot: unknown;
    try {
      boot = JSON.parse(atob(b64));
    } catch {
      return null;
    }
    if (!boot || typeof boot !== 'object') return null;
    const hints = (boot as { memberHints?: unknown }).memberHints;
    if (!Array.isArray(hints) || !hints.some((h) => !!h && typeof h === 'object' && 'nodeCard' in (h as object))) return null;
    const routes = hints.map((h) => {
      if (!h || typeof h !== 'object') return h;
      const { nodeCard: _card, ...route } = h as { nodeCard?: unknown };
      return route;
    });
    return btoa(latin1Json({ ...(boot as object), memberHints: routes }));
  };
  // A pass URL carries the seed in its `seed` param. Only the URL parse is
  // guarded: a seed that fails to strip is never returned with its cards.
  let url: URL | null = null;
  try {
    url = new URL(seed);
  } catch {
    url = null; // not a URL: a bare seed
  }
  const q = url?.searchParams.get('seed');
  if (url && q) {
    const stripped = strip(q);
    if (stripped === null) return seed;
    url.searchParams.set('seed', stripped);
    return url.toString();
  }
  return strip(seed) ?? seed;
}

/** Where the LOCAL node's own card is kept once it arrives over the `card`
 *  lane, so passes minted later can carry it. */
export const NODE_CARD_KEY = 'ssf-node-card';

export function readNodeCard(): ContactCard | null {
  try {
    const raw = localStorage.getItem(NODE_CARD_KEY);
    const card = raw ? normalizeContactCard(JSON.parse(raw)) : null;
    // A card an older build kept unverified is checked on the way out (#272
    // review round 15): a forgery stored then is dropped here.
    return card && verifyContactCard(card) ? card : null;
  } catch {
    return null;
  }
}

export function writeNodeCard(card: ContactCard): void {
  try {
    localStorage.setItem(NODE_CARD_KEY, JSON.stringify(card));
  } catch {
    /* privacy mode: the card still serves this session from memory */
  }
}

/** The next cap's `seq`: the clock, but never at or below the last one sent,
 *  so two caps in the same millisecond still order. */
export function nextCapSeq(last: number, nowMs: number = Date.now()): number {
  return Math.max(nowMs, last + 1);
}

/** N8's two reasons a room is public space, in one predicate. `bundled` is
 *  "this is the room whose pass ships in the build"; `passagePublic` is the
 *  door-policy reading main.ts already uses to decide whether a room's seed may
 *  ride in the shared atlas. Unknown (undefined) passage counts as PUBLIC: fail
 *  closed — a key is only ever published under once the doc has said it is
 *  private, and a pass minted before then carries no card. */
export function roomIsPublicSpace(bundled: boolean, passagePublic: boolean | undefined): boolean {
  return bundled || passagePublic !== false;
}

/** The posture the CAP carries (#272 review round 3): `true` public, `false`
 *  private, `undefined` not known yet — the bundled room is public whatever its
 *  doors say, any other room's posture is its doors', and until they are bound
 *  there is none. Unlike `roomIsPublicSpace`, which decides what a pass minted
 *  now may carry (nothing, until known), the cap says "unknown" so the node can
 *  tell "not yet" from "public" and let a private pass's cards work before the
 *  door documents have synced; publishing fails closed either way. */
export function roomPosture(bundled: boolean, passagePublic: boolean | undefined): boolean | undefined {
  return bundled ? true : passagePublic;
}

/** What the cap's probe, and the pass minter, read a room's passage from
 *  (#272 review round 4). The door documents are bound per join and, on a
 *  first visit with nothing cached, EMPTY until the room's state arrives — and
 *  empty door documents read as the four cardinal defaults, which are PUBLIC.
 *  So the passage is read only once the documents bound are this room's AND
 *  the room's state is usable: arrived from its host (or from the local node,
 *  for a room hosted here), or seeded from a replica this install kept. Until
 *  then the passage is not known: the cap says so (`roomPosture` → null) and a
 *  private pass's cards stay usable, instead of a public reading nothing backs
 *  overwriting them. main.ts wires the sources. */
export interface PostureSources {
  /** Is `roomId` the room whose pass ships in the build? */
  bundled: (roomId: string) => boolean;
  /** The room whose door documents are the ones bound, or null between a
   *  leave and the next join's binds. */
  docsBoundFor: () => string | null;
  /** Is the bound room's state usable: synced from its host, or seeded from a
   *  cached or warm replica? */
  stateUsable: () => boolean;
  /** The bound door documents' reading: does some door let anyone walk in? */
  passagePublic: () => boolean;
}

/** `roomId`'s passage as the sources allow it to be read: `undefined` until
 *  its own documents are bound and its state is usable. */
export function passageReading(src: PostureSources, roomId: string): boolean | undefined {
  return src.docsBoundFor() === roomId && src.stateUsable() ? src.passagePublic() : undefined;
}

/** The cap's posture probe over `src` — see `roomPosture`. */
export function roomPostureProbe(src: PostureSources): (roomId: string) => boolean | undefined {
  return (roomId) => roomPosture(src.bundled(roomId), passageReading(src, roomId));
}

/** #231 P6b (#272 review round 3): does the local node hand out its contact
 *  card at all? Its fingerprint says (`share_card`); a node that predates the
 *  flag never handed one out, so absent reads as sharing. Off, this station's
 *  cached card rides in no pass, whatever a room's own switch says. */
export function nodeSharesCard(fp: { share_card?: boolean } | null | undefined): boolean {
  return fp?.share_card !== false;
}
