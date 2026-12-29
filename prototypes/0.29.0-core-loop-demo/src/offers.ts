/**
 * 📤 Transfer Offers — Chia-wallet-style offer files for deeds
 * (brainstorming/transfer-offers-deeds-shares.md)
 *
 * A TRANSFER OFFER is a signed, inert, portable artifact: the current holder
 * of a deed signs "I transfer X to Y for price P", copies the string, and
 * shares it ANYWHERE (chat, email, a note). The recipient pastes it and
 * REDEEMS it standing in the module. The maker's signature travels; the
 * taker's feet settle. Verified before apply; one-time (nonce recorded in the
 * doc's `offers` map); dies automatically if the deed moved since issuance.
 *
 * Shares of a company were offered like this too, and deeds to a company. Both
 * went by the company's plain record, which nothing goes by any more: shares
 * are given in the company's signed book (companyBook.ts), and a module is lent
 * to it. Such an old offer is still read, and says so.
 *
 * v1: price MUST be 0 (gift) — there is no settlement rail for value yet.
 * The format is field-compatible with the V3 Chia offer swap (NFT1 deeds /
 * CAT2 shares), which replaces settlement without changing these screens.
 *
 * ONE module-level doc binding (bindOffers at the T0 seam), never a per-call
 * doc parameter — so the nonce burn and the owner rewrite can never land in
 * different docs.
 */
import * as Y from 'yjs';
import { getIdentityPub, signIdentity, verifyIdentity } from './keypair';
import { storageOf } from './playersHere';
import { offerSignBytes } from './offerBytes';
import { deedIn, deedOfferTime, endDeedOffer, giveDeed, ownerKeyIn, takeDeed } from './roomDeedDoc';
import type { OfferAsset, TransferOffer } from './offerBytes';
import { leaveDeedOffer } from './computedFairOnly';
// The offer's shape and the bytes its maker signs live in offerBytes.ts (pure),
// so a module that only recomputes them needn't pull in the doc binding below.
export type { OfferAsset, TransferOffer } from './offerBytes';

export const OFFER_DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// ── Module doc binding ──────────────────────────────────────────────────────

let boundDoc: Y.Doc | null = null;
let offersYMap: Y.Map<unknown> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  // Listener isolation: a throwing repaint must not
  // propagate out of the Y.Map observer emit or starve later listeners.
  for (const l of listeners) {
    try { l(); } catch (e) { console.error('offers listener failed:', e); }
  }
}

/** Bind the current room doc (T0 seam, alongside bindVentures). The `offers`
 *  Y.Map is nonce-keyed bookkeeping: additive, ignored by old clients. */
export function bindOffers(doc: Y.Doc): void {
  boundDoc = doc;
  offersYMap = doc.getMap('offers');
  offersYMap.observe(() => notify());
  notify();
}

export function subscribeOffers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function docAlive(): boolean {
  return boundDoc !== null && !(boundDoc as { isDestroyed?: boolean }).isDestroyed && offersYMap !== null;
}

function mintNonce(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// ── Create ───────────────────────────────────────────────────────────────────

export interface OfferRecipient { toPub?: string }

/** Sign a transfer offer for an asset WE hold. Creation is possible from
 *  anywhere (the ledgers know what we hold); validity is proven at redemption
 *  against the live doc — like a Chia offer, cutting one moves nothing. */
export function makeOffer(
  asset: OfferAsset,
  makerName: string,
  recipient: OfferRecipient,
  opts?: { price?: number; ttlMs?: number },
): TransferOffer {
  const issuedAt = asset.kind === 'deed' ? deedOfferTime(asset.roomId, Date.now()) : Date.now();
  const unsigned: Omit<TransferOffer, 'sig'> = {
    v: 1,
    kind: 'transfer-offer',
    asset,
    makerPub: getIdentityPub(),
    makerName,
    toPub: recipient.toPub,
    price: opts?.price ?? 0,
    issuedAt,
    expiresAt: issuedAt + (opts?.ttlMs ?? OFFER_DEFAULT_TTL_MS),
    nonce: mintNonce(),
  };
  return { ...unsigned, sig: signIdentity(offerSignBytes(unsigned)) };
}

// ── Encode / decode / verify (the contact-card carrier recipe) ───────────────

export function encodeOffer(offer: TransferOffer): string {
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(offer))));
  return `ssf://offer?o=${b64}`;
}

/** Suggested filename for the 💾 SAVE path (Chia-wallet download parity). */
export function offerFileName(offer: TransferOffer): string {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'asset';
  return offer.asset.kind === 'deed'
    ? `deed-${slug(offer.asset.roomName)}.ssfoffer`
    : `shares-${slug(offer.asset.ventureName)}-x${offer.asset.count}.ssfoffer`;
}

/** Parse + VERIFY a pasted offer (ssf:// URL, bare base64, raw JSON, or the
 *  text of a dropped .ssfoffer file). Null on unreadable / bad shape / bad sig. */
export function decodeOffer(input: string): TransferOffer | null {
  let raw = input.trim();
  const m = raw.match(/[?&]o=([^&\s]+)/);
  if (m) raw = decodeURIComponent(m[1]);
  let offer: TransferOffer;
  try {
    const json = raw.startsWith('{') ? raw : decodeURIComponent(escape(atob(raw)));
    offer = JSON.parse(json);
  } catch { return null; }
  return verifyOffer(offer) ? offer : null;
}

export function verifyOffer(o: TransferOffer | null | undefined): boolean {
  // Shape gate covers EVERY field the phone renders or gates on — a hostile
  // maker can self-sign any JSON, so signed-but-wrong-typed values (a numeric
  // toVentureName, a NaN expiresAt that never expires) must die here, not in
  // the redeem screen's template.
  if (!o || o.kind !== 'transfer-offer' || o.v !== 1
    || typeof o.makerPub !== 'string' || !o.makerPub
    || typeof o.makerName !== 'string' || typeof o.sig !== 'string'
    || !Number.isFinite(o.price) || !Number.isFinite(o.issuedAt)
    || !Number.isFinite(o.expiresAt) || typeof o.nonce !== 'string' || !o.nonce
    || (o.toPub !== undefined && typeof o.toPub !== 'string')
    || (o.toVentureId !== undefined && typeof o.toVentureId !== 'string')
    || (o.toVentureName !== undefined && typeof o.toVentureName !== 'string')
    || !o.asset || (o.asset.kind !== 'deed' && o.asset.kind !== 'shares')) return false;
  if (o.asset.kind === 'deed' && (typeof o.asset.roomId !== 'string' || !o.asset.roomId
    || typeof o.asset.roomName !== 'string')) return false;
  if (o.asset.kind === 'shares' && (typeof o.asset.ventureId !== 'string' || !o.asset.ventureId
    || typeof o.asset.ventureName !== 'string' || typeof o.asset.officeRoomId !== 'string'
    || !Number.isInteger(o.asset.count) || o.asset.count <= 0)) return false;
  const { sig, ...unsigned } = o;
  return verifyIdentity(o.makerPub, offerSignBytes(unsigned), sig);
}

// ── The doc-side one-time record (`offers` Y.Map, nonce-keyed) ───────────────

export interface OfferMark {
  status: 'redeemed' | 'revoked';
  byPub: string;
  byName: string;
  at: number;
  /** The offer's expiresAt — lets long-dead marks be pruned on write. */
  exp: number;
  /** Asset kind, for the module's transfer-history row. */
  kind: 'deed' | 'shares';
}

/** Marks older than this past their offer's expiry are GC'd on write. */
const MARK_GC_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

function readMark(raw: unknown): OfferMark | null {
  const m = raw as Partial<OfferMark> | undefined;
  return m && (m.status === 'redeemed' || m.status === 'revoked')
    ? {
      status: m.status,
      byPub: typeof m.byPub === 'string' ? m.byPub : '',
      byName: typeof m.byName === 'string' ? m.byName : '',
      at: typeof m.at === 'number' ? m.at : 0,
      exp: typeof m.exp === 'number' ? m.exp : 0,
      kind: m.kind === 'shares' ? 'shares' : 'deed',
    }
    : null;
}

export function nonceMark(nonce: string): OfferMark | null {
  if (!docAlive()) return null;
  return readMark(offersYMap!.get(nonce));
}

/** All marks in the CURRENT room's doc — the module's free transfer history. */
export function listOfferMarks(): Array<{ nonce: string; mark: OfferMark }> {
  if (!docAlive()) return [];
  const out: Array<{ nonce: string; mark: OfferMark }> = [];
  offersYMap!.forEach((raw, nonce) => {
    const mark = readMark(raw);
    if (mark) out.push({ nonce, mark });
  });
  return out.sort((a, b) => b.mark.at - a.mark.at);
}

/** Write a mark and sweep long-dead ones — append-only bookkeeping, pruned. */
function writeMark(nonce: string, mark: OfferMark): void {
  const cutoff = Date.now() - MARK_GC_GRACE_MS;
  boundDoc!.transact(() => {
    offersYMap!.forEach((raw, key) => {
      const m = readMark(raw);
      if (m && m.exp > 0 && m.exp < cutoff) offersYMap!.delete(key);
    });
    offersYMap!.set(nonce, mark);
  });
}

/** Maker cancels an outstanding offer — standing in the settlement doc, like
 *  every write. (UI gates to the maker; dev-phase LWW as everywhere.) */
export function revokeOffer(offer: TransferOffer, myName: string): boolean {
  if (!docAlive()) return false;
  if (offer.asset.kind === 'deed') endDeedOffer(boundDoc!, offer.asset.roomId, offer); // 🔏 no game takes it after that
  writeMark(offer.nonce, {
    status: 'revoked', byPub: getIdentityPub(), byName: myName,
    at: Date.now(), exp: offer.expiresAt, kind: offer.asset.kind,
  });
  return true;
}

// ── Redemption ───────────────────────────────────────────────────────────────

export type RedeemResult = { ok: true } | { ok: false; error: string };

export interface DeedRedeemCtx {
  currentRoomId: string;
  myPlayerId: string;
  myPub: string;
  myName: string;
}

/** Why an offer is no use any more, whoever has it: it is of a company from before there were signed books. */
export function outdated(o: TransferOffer): string | null {
  if (o.asset.kind === 'shares') return `Shares are given in the company's own book now. Ask ${o.makerName || 'whoever sent this'} to give them to you there, in VENTURES.`;
  return o.toVentureId ? `This is made out to a company, which modules are lent to now. Ask ${o.makerName || 'whoever sent this'} for an offer to you, and then lend it the module in VENTURES.` : null;
}

/** Shared preamble: signature already checked by decodeOffer; re-checked here
 *  so redeem is safe to call with any TransferOffer object. */
function checkCommon(o: TransferOffer, myPub: string): string | null {
  if (!verifyOffer(o)) return 'Offer failed verification.';
  const old = outdated(o);
  if (old) return old;
  if (Date.now() >= o.expiresAt) return 'This offer has expired.';
  if (o.price !== 0) return 'Priced offers arrive with the Registry — only gifts settle today.';
  if (o.toPub && o.toPub !== myPub) return 'This offer is made out to someone else.';
  if (o.makerPub === myPub) return 'This is your own offer — revoke it instead.';
  const mark = offerMark(o);
  if (mark) return mark.status === 'redeemed' ? 'Already redeemed.' : 'The maker revoked this offer.';
  return null;
}

/** Why the room of a deed offer is not the maker's to give any more, or null. */
function deedMoved(doc: Y.Doc, o: TransferOffer): string | null {
  const roomId = o.asset.kind === 'deed' ? o.asset.roomId : '';
  const deed = deedIn(doc, roomId);
  if (deed?.ended.has(o.nonce)) return 'The maker revoked this offer.';
  if (deed?.co) return 'The module belongs to a company now.';
  if (ownerKeyIn(doc, roomId) !== o.makerPub || o.issuedAt <= (deed?.since ?? 0)) return 'The deed has changed hands since this offer was made.';
  return o.issuedAt <= (deed?.over ?? 0) ? 'The maker revoked this offer.' : null;
}

/** What became of an offer, as the doc of its room has it. The marks are not
 *  signed: that somebody took a deed counts only once the deed says so. Until then
 *  they did it with a game from before signed deeds, or only wrote that they did,
 *  and whoever the offer is for can still take it. */
export function offerMark(o: TransferOffer, doc = docAlive() ? boundDoc : null): OfferMark | null {
  const mark = doc && readMark(doc.getMap('offers').get(o.nonce));
  if (!doc || mark?.status !== 'redeemed' || o.asset.kind !== 'deed' || !deedIn(doc, o.asset.roomId)) return mark;
  return deedMoved(doc, o) ? mark : null;
}

/** 🔒 What the casino does as a deed is redeemed on this page, inside the
 *  redemption's transaction (computedTable registers adoptFairOnlyGames: the
 *  maker's FAIR ONLY games move to the redeemer's key with the deed, design
 *  §8.7). A hook, so that this module needs nothing of the tables. */
let deedRedeemed: ((o: TransferOffer) => void) | null = null;
export function setDeedRedeemed(fn: ((o: TransferOffer) => void) | null): void {
  deedRedeemed = fn;
}

/** 🔏 The player's own games stand by their offers. Where the one that an offer
 *  names took it with a game from before signed deeds, there is a mark here and no
 *  line on the deed, so the room still counts as the player's: their signature
 *  gives it now. Anybody can write a mark, with any name and any time on it. So
 *  not once the offer has run out, and not where it is open to anyone.
 *
 *  A changed game can still take one that ran out, by saying that it was earlier.
 *  So a month later the offer is ended for good. Not at once: somebody may have
 *  taken it in time, and their computer has not met this one since. Whichever of
 *  the player's computers they are in the room on does this: each of them knows
 *  all their offers (myThings.ts). */
export function standByOffers(roomId: string): void {
  if (!docAlive()) return;
  for (const { offer } of offersMade()) {
    if (offer.asset.kind !== 'deed' || offer.asset.roomId !== roomId || offer.makerPub !== getIdentityPub()) continue;
    if (!deedIn(boundDoc!, roomId)) continue;
    const moved = deedMoved(boundDoc!, offer) !== null;
    if (Date.now() >= offer.expiresAt) {
      if (Date.now() < offer.expiresAt + MARK_GC_GRACE_MS) continue;
      if (!moved) endDeedOffer(boundDoc!, roomId, offer);
      dropOfferMade(offer.nonce);
      continue;
    }
    const mark = nonceMark(offer.nonce);
    if (moved || mark?.status !== 'redeemed' || mark.byPub !== offer.toPub) continue;
    boundDoc!.transact(() => {
      if (!giveDeed(boundDoc!, roomId, mark.byPub)) return;
      // The plain owner as well, as with every hand-over: the list of the player's
      // modules goes by the last change of that (ownerWrites.ts).
      const room = boundDoc!.getMap('roomInfo');
      room.set('owner', room.get('owner'));
    });
  }
}

/** Redeem a DEED offer — standing in the offered module. Verifies the maker
 *  still holds the deed (owner-match through the players-map key bridge), then
 *  rewrites `roomInfo.owner` to US and burns the nonce — ownership move + burn
 *  in one transact. A company that the module was lent to has it no more: that
 *  went by the old owner's deed (companyBooks.ts). */
export function redeemDeedOffer(o: TransferOffer, ctx: DeedRedeemCtx): RedeemResult {
  if (o.asset.kind !== 'deed') return { ok: false, error: outdated(o) ?? 'Not a deed offer.' };
  if (!docAlive()) return { ok: false, error: 'Room records are not loaded yet.' };
  if (o.asset.roomId !== ctx.currentRoomId)
    return { ok: false, error: `The deed is kept at the module — travel to ${o.asset.roomName || 'it'} to redeem.` };
  const common = checkCommon(o, ctx.myPub);
  if (common) return { ok: false, error: common };

  // Owner-match: the room must be the maker's still, by its signed deed or in
  // an older room by the key in the owner's players entry (the "coin not yet
  // spent" check — a hand-over since issuance kills the offer; legacy unkeyed
  // rooms fail here by design: no provable maker).
  const ownerId = boundDoc!.getMap('roomInfo').get('owner') as string | undefined;
  if (typeof ownerId !== 'string' || !ownerId) return { ok: false, error: 'No owner recorded here yet.' };
  const moved = deedMoved(boundDoc!, o);
  if (moved) return { ok: false, error: moved };

  const cutoff = Date.now() - MARK_GC_GRACE_MS;
  boundDoc!.transact(() => {
    takeDeed(boundDoc!, ctx.currentRoomId, o); // 🔏 before the plain owner, which a room without a deed goes by
    boundDoc!.getMap('roomInfo').set('owner', ctx.myPlayerId);
    offersYMap!.forEach((raw, key) => {
      const m = readMark(raw);
      if (m && m.exp > 0 && m.exp < cutoff) offersYMap!.delete(key);
    });
    offersYMap!.set(o.nonce, {
      status: 'redeemed', byPub: ctx.myPub, byName: ctx.myName,
      at: Date.now(), exp: o.expiresAt, kind: 'deed',
    } satisfies OfferMark);
    // 🔒 The maker's FAIR ONLY games go with the deed, where the offer names
    // its buyer: the offer is left for this key's pages (`do:`), and the
    // games this page can check now are moved here and now.
    leaveDeedOffer(boundDoc!.getMap('casinoComputed'), o, ctx.currentRoomId);
    deedRedeemed?.(o);
  });
  return { ok: true };
}

// ── Co-present settlement: settle a deed into an ARBITRARY module doc ─────────

/** The new owner's portable identity — a keyed players entry copied from the
 *  room where maker + receiver met into the subject module (the name↔key cert
 *  is room-agnostic, so it verifies wherever it lands). */
export interface DocSettleOwner {
  playerId: string;
  name: string;
  keyB64: string;
  keySig?: string;
  outfitId?: string;
  joinedAt?: number;
}

/**
 * Settle a DEED offer into a doc that is NOT the module binding — the co-present
 * path: the maker's client, standing in another room with the receiver, opens
 * the subject module in the background and hands the deed over on their behalf.
 * Everything is verified against the PASSED doc (owner-match, nonce). The
 * receiver's keyed entry is copied in so ownership resolves at the module.
 */
export function settleDeedInDoc(doc: Y.Doc, o: TransferOffer, owner: DocSettleOwner): RedeemResult {
  if (o.asset.kind !== 'deed') return { ok: false, error: 'Not a deed offer.' };
  if ((doc as { isDestroyed?: boolean }).isDestroyed) return { ok: false, error: 'The module records did not load.' };
  if (!verifyOffer(o)) return { ok: false, error: 'Offer failed verification.' };
  const old = outdated(o);
  if (old) return { ok: false, error: old };
  if (Date.now() >= o.expiresAt) return { ok: false, error: 'This offer has expired.' };
  if (o.price !== 0) return { ok: false, error: 'Priced offers arrive with the Registry — only gifts settle today.' };
  if (!owner.keyB64) return { ok: false, error: 'The new owner has no keyed record to carry.' };
  if (o.toPub && o.toPub !== owner.keyB64) return { ok: false, error: 'This offer is made out to someone else.' };
  if (o.makerPub === owner.keyB64) return { ok: false, error: 'The maker cannot accept their own offer.' };

  // Already settled/revoked in the module's own record?
  const offers = doc.getMap('offers');
  const prior = offerMark(o, doc);
  if (prior) return { ok: false, error: prior.status === 'redeemed' ? 'Already redeemed.' : 'The maker revoked this offer.' };

  // Owner-match against THIS doc — the maker must still hold the deed here.
  const ownerId = doc.getMap('roomInfo').get('owner');
  if (typeof ownerId !== 'string' || !ownerId) return { ok: false, error: 'No owner recorded at the module yet.' };
  const moved = deedMoved(doc, o);
  if (moved) return { ok: false, error: moved };

  const cutoff = Date.now() - MARK_GC_GRACE_MS;
  doc.transact(() => {
    // Carry the receiver's keyed entry so owner resolution works at the module.
    doc.getMap('players').set(owner.playerId, {
      name: owner.name || 'Clone',
      joinedAt: typeof owner.joinedAt === 'number' ? owner.joinedAt : Date.now(),
      outfitId: owner.outfitId ?? '',
      keyB64: owner.keyB64,
      ...(owner.keySig ? { keySig: owner.keySig } : {}),
    });
    giveDeed(doc, o.asset.kind === 'deed' ? o.asset.roomId : '', owner.keyB64); // 🔏 the maker's own game does this
    doc.getMap('roomInfo').set('owner', owner.playerId);
    offers.forEach((raw, key) => {
      const m = readMark(raw);
      if (m && m.exp > 0 && m.exp < cutoff) offers.delete(key);
    });
    offers.set(o.nonce, {
      status: 'redeemed', byPub: owner.keyB64, byName: owner.name || 'Clone',
      at: Date.now(), exp: o.expiresAt, kind: 'deed',
    } satisfies OfferMark);
    // 🔒 The offer is left for the buyer's page (`do:`), which moves the
    // maker's FAIR ONLY games to the buyer's key when it is next in the
    // module: only the buyer's key can sign that. Until then the games are
    // the maker's still, and the maker's house serves them.
    leaveDeedOffer(doc.getMap('casinoComputed'), o, o.asset.kind === 'deed' ? o.asset.roomId : '');
  });
  return { ok: true };
}

// ── Personal "offers I made" ledger (for the ✗ REVOKE list) ─────────────────

const MADE_KEY = 'ssf-offers-made';
const storage = storageOf();
const MAX_MADE = 32;

export interface MadeOfferEntry { offer: TransferOffer; encoded: string }

/** Who tells the player's other computers of an offer made here (myThingsHere.ts).
 *  Null: it was taken back, or is over for good. */
let tell: (nonce: string, offer: TransferOffer | null) => void = () => {};
export function onOfferChange(teller: typeof tell): void {
  tell = teller;
}

export function offersMade(): MadeOfferEntry[] {
  try {
    const arr = JSON.parse(storage.getItem(MADE_KEY) ?? '[]');
    return Array.isArray(arr) ? arr.filter((e) => typeof e?.offer?.nonce === 'string') : [];
  } catch { return []; }
}

export function recordOfferMade(offer: TransferOffer): void {
  try {
    let others = offer.asset.kind === 'deed' ? 0 : 1;
    const rest = offersMade().filter(({ offer: o }) => o.nonce !== offer.nonce
      && (o.asset.kind === 'deed' // however many: each until it is ended (standByOffers)
        || (o.expiresAt > Date.now() && ++others <= MAX_MADE)));
    storage.setItem(MADE_KEY, JSON.stringify([{ offer, encoded: encodeOffer(offer) }, ...rest]));
  } catch { /* session-only */ }
  tell(offer.nonce, offer);
}

export function dropOfferMade(nonce: string): void {
  try {
    storage.setItem(MADE_KEY, JSON.stringify(offersMade().filter((e) => e.offer.nonce !== nonce)));
  } catch { /* ignore */ }
  tell(nonce, null);
}
