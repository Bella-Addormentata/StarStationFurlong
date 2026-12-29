/**
 * 🔒 The room owner gate (#141) — extracted so it can be TESTED.
 *
 * It lived inside main.ts, which runs the whole client on import and so cannot
 * be loaded by a unit test — meaning the single most authority-bearing
 * predicate in the codebase had no coverage at all. It does now.
 *
 * Two predicates. `isRoomOwner` is for what the owner does there and what a
 * company that the module is lent to can let others do as well (companyBook.ts
 * RIGHTS). `isDeedHolder` is for what can hand a room away or lock it out, and
 * stays the owner's alone (#142).
 *
 * Which surface goes by which is documented ONCE, at main.ts's `ownsOrMay` (the
 * wrapper that supplies the live getters). Deliberately not repeated here: a
 * second copy is a second thing to forget when a surface moves.
 *
 * Dependencies arrive as an argument rather than by import, so a test can
 * state "this player, let by the company" directly.
 *
 * ⚠️ WHAT THIS IS NOT. This decides what the LOCAL UI offers. It is not
 * write authorization: a modified client ignores every function in this file
 * and writes the Yjs record anyway. So read every check here as "should this
 * client offer the action", never as "can this peer do it".
 *
 * ✍️ What the others hold it to is roomChanges.ts: whoever may build signs what
 * they change in a room, and every game puts back what nobody signed who could.
 * That covers the furniture, doors, windows and wall coverings, the room's name
 * and theme, the racks' rules and who gets in. Everything else that
 * canEditRoom() opens still rests on this file alone.
 */

/** 🔏 Whose the room is by its signed deed (roomDeedDoc.ts deedOwnerIn), which
 *  decides alone where there is one. */
export interface SignedOwner {
  /** The key that has the room; null for nobody that this game can tell.
   *  Undefined: the room has no deed, and its plain line decides. */
  deedOwner?: string | null;
  /** The local identity public key, base64url: what the deed's owner is, and what
   *  a `players` entry's `keyB64` is compared against when the owner id is not
   *  our player id (an owner who returns on a new player id still holds their
   *  deed). */
  identityPub: string;
}

/** What the predicate needs to know about the local player. */
export interface OwnerContext extends SignedOwner {
  /** The local player id, as written into `roomInfo.owner` since S2. */
  playerId: string;
  /** Does the company that the module is lent to let us do what this is asked
   *  for (companyBooks.ts letHere)? That goes by lines that its managers
   *  signed, and by the word of the deed's owner that it is lent to them. */
  companyLetsMe: boolean;
  /** 🔑 #79: does the owner's `players` entry carry our identity key, so the
   *  owner is this same player under the id of another computer? The deed's
   *  second way (`isDeedHolder`), and like there a FUNCTION: it resolves the
   *  owner through the peer-written `players` map, so it is asked only once
   *  the legacy marker has been refused. */
  ownerHasMyKey: (owner: string) => boolean;
}

/**
 * True when the local player holds owner authority over a room whose
 * `roomInfo.owner` is `owner`.
 *
 * 🔒 #141: there is deliberately NO `owner === 'Local-Clone'` clause.
 *
 * That clause granted owner authority over a room to EVERY peer at once. It
 * was a deliberate S2 convention for pre-identity rooms, not an oversight,
 * which is why removing it is a BREAKING change rather than a pure fix: a
 * room whose owner is the literal `'Local-Clone'` (or unset) now has nobody
 * who passes this check, including whoever built it. Those rooms are
 * read-only.
 *
 * There is no migration, because there is nothing to migrate FROM. The
 * marker records the ABSENCE of an owner — no owner can be recovered from
 * the doc, and picking one by first-claim would just hand the room to
 * whoever raced there. A keyed room id gives these rooms a verifiable owner
 * again; until then the refusal is explained in the UI rather than left to
 * read as a bug (see `ownerGateRefusal`).
 *
 * 🔏 A signed deed comes before all of it: with one the room is not legacy,
 * whatever somebody has written over its owner.
 */
export function isRoomOwner(owner: string, ctx: OwnerContext): boolean {
  if (ctx.deedOwner !== undefined) return ctx.deedOwner !== null && (ctx.deedOwner === ctx.identityPub || ctx.companyLetsMe);
  if (legacyOwnerMarker(owner)) return false;
  return owner === ctx.playerId || ctx.ownerHasMyKey(owner);
}

/**
 * True when `owner` names no verifiable owner: the legacy pre-S2 marker, or
 * a doc that never carried one.
 *
 * Used to REFUSE (the first check in `isRoomOwner`) and to explain a refusal.
 * It must never appear in a condition that GRANTS something — that is
 * precisely the shape of the bug #141 reported.
 */
export function legacyOwnerMarker(owner: string): boolean {
  return !owner || owner === "Local-Clone";
}

/** What the DEED predicate needs. Deliberately not `OwnerContext`: the deed
 *  is a narrower question than owner authority and must not drift into
 *  sharing a shape with it. */
export interface DeedContext extends SignedOwner {
  /** The local player id, as written into `roomInfo.owner` since S2. */
  playerId: string;
  /**
   * `players[owner].keyB64`, looked up on demand.
   *
   * ⚠️ A FUNCTION, not a resolved value, and that is the security contract of
   * this interface rather than a style choice. #141's invariant is that the
   * legacy marker must never be RESOLVED, not merely never compared: the
   * `players` map is peer-written and the marker is used as a KEY into it, so
   * an attacker who writes `players['Local-Clone'] = { keyB64: <their pub> }`
   * takes the deed to every legacy room the moment anything looks the marker
   * up. Passing an already-resolved key would move that lookup into the
   * CALLER, where the legacy check cannot guard it — the hole would reopen
   * with this file still looking correct. `isDeedHolder` calls this only
   * after `legacyOwnerMarker` has refused, and a test pins that it is not
   * called at all for a legacy owner.
   */
  ownerKeyB64: (owner: string) => string | undefined;
}

/**
 * Does the local player hold the DEED to a room whose `roomInfo.owner` is
 * `owner` — the right to hand the module away?
 *
 * Deliberately the RAW owner, not `isRoomOwner`: a company that a module is
 * lent to lets people build and fly there, and doesn't own it. This also
 * decides the room's access mode (#142), so it is the narrower of the two
 * authority predicates and the one that governs everything irreversible.
 *
 * Two ways to hold it, and the second is why `ownerKeyB64` exists: the owner
 * id may be our player id directly, or it may be an id whose `players` entry
 * carries our identity key — an owner who comes back on a fresh player id
 * still holds their deed.
 *
 * 🔒 #141: no `'Local-Clone'` clause, and the marker is refused BEFORE the key
 * lookup. See `DeedContext.ownerKeyB64` for why that ordering is the whole
 * point rather than an optimisation.
 *
 * 🔏 Where the deed is signed, neither the id nor the entry is looked at.
 */
export function isDeedHolder(owner: string | undefined, ctx: DeedContext): boolean {
  if (ctx.deedOwner !== undefined) return ctx.deedOwner === ctx.identityPub;
  if (typeof owner !== 'string' || !owner) return false;
  if (legacyOwnerMarker(owner)) return false;
  if (owner === ctx.playerId) return true;
  const keyB64 = ctx.ownerKeyB64(owner);
  return typeof keyB64 === 'string' && keyB64 === ctx.identityPub;
}

/**
 * The refusal text for an owner-gated action, so every gate says the same
 * thing and a legacy room reads as legacy rather than as the baffling
 * "Only the owner (Local-Clone) can edit this room."
 *
 * `action` is a verb phrase ("edit", "rename"). `unread`: why this game can't
 * tell whose the room is by its deed, where that is so: a `newer` game wrote on
 * in it, the first line is `missing`, or the `book` of the company that has or had it.
 */
export function ownerGateRefusal(
  owner: string,
  action: string,
  resolveOwnerLabel: (owner: string) => string,
  unread?: 'newer' | 'missing' | 'book',
): string {
  if (unread === 'newer') return `A newer version of the game wrote in this module's deed whose it is. Update yours to ${action} it.`;
  if (unread === 'book') return `By its deed this module belongs to a company, whose book has not come in yet. No one can ${action} it until it has.`;
  if (unread === 'missing') return `This module's signed deed has not come in yet, so no one can ${action} it until it has.`;
  return legacyOwnerMarker(owner)
    ? `This module predates room ownership, so no one can ${action} it. Its doc records no owner to check against (#141).`
    : `Only the owner (${resolveOwnerLabel(owner)}) can ${action} this room.`;
}
