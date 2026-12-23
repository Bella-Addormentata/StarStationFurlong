/**
 * 🔒 roomOwner — the central owner gate (#141)
 *
 * The wildcard cases are the point: `owner === 'Local-Clone'` used to return
 * true for EVERY caller, and every owner-gated surface funnels through this
 * predicate. Each of those cases fails if the clause comes back.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isDeedHolder, isRoomOwner, legacyOwnerMarker, ownerGateRefusal } from './roomOwner';

const ME = 'player-me';
const THEM = 'player-them';

/** The ordinary case: a real player, holding no shares anywhere. */
const plain = { playerId: ME, identityPub: 'key-me', isVentureShareholder: false, ownerHasMyKey: () => false };
/** Same player, holding shares in the venture registered in THIS room. */
const shareholder = { ...plain, isVentureShareholder: true };

describe('isRoomOwner — the retired wildcard (#141)', () => {
  it('grants when the owner is my player id', () => {
    expect(isRoomOwner(ME, plain)).toBe(true);
  });

  it('refuses another player’s room', () => {
    expect(isRoomOwner(THEM, plain)).toBe(false);
  });

  it('REFUSES the legacy Local-Clone marker', () => {
    // The whole of #141. This returned true for everyone.
    expect(isRoomOwner('Local-Clone', plain)).toBe(false);
  });

  it('refuses Local-Clone for EVERY player, not just a stranger', () => {
    // The bug was not "the wrong person passes" — it was "everyone passes".
    for (const playerId of [ME, THEM, 'player-third', '']) {
      expect(isRoomOwner('Local-Clone', { ...plain, playerId })).toBe(false);
    }
  });

  it('refuses an absent owner', () => {
    // An unset field must not be a grant either — several call sites used to
    // substitute the 'Local-Clone' marker for it, which made it one.
    expect(isRoomOwner('', plain)).toBe(false);
  });

  it('still grants to a venture shareholder — #68’s V1 owner rule is intact', () => {
    // Retiring the wildcard must not take joint ownership down with it.
    expect(isRoomOwner(THEM, shareholder)).toBe(true);
  });

  it('refuses a legacy owner EVEN FOR A SHAREHOLDER', () => {
    // Review caught this: the venture branch never consults `owner`, so with
    // the legacy check ordered last a legacy room merely CONTAINING a venture
    // record stayed writable and the read-only guarantee was false.
    expect(isRoomOwner('Local-Clone', shareholder)).toBe(false);
    expect(isRoomOwner('', shareholder)).toBe(false);
  });

  it('a planted venture record cannot buy authority over a legacy room', () => {
    // Why the ordering is security-relevant and not cosmetic. A venture office
    // record is an unauthenticated peer write (#142), so if the shareholder
    // branch were reachable here, planting one would hand the attacker every
    // legacy room — moving the takeover from "walk in" to "plant one record"
    // rather than removing it.
    const attacker = { ...shareholder, playerId: 'player-attacker' };
    expect(isRoomOwner('Local-Clone', attacker)).toBe(false);
  });

  it('grants nothing to a shareholder of a DIFFERENT room’s venture', () => {
    // The flag means "of the venture registered HERE" — the caller resolves it
    // against the current room, so a false flag must not leak a grant.
    expect(isRoomOwner(THEM, plain)).toBe(false);
  });
});

describe('isRoomOwner: the same player on another computer (#79)', () => {
  /** THEM is the id this player had on the computer they made the backup on. */
  const restored = { ...plain, ownerHasMyKey: (owner: string) => owner === THEM };

  it('grants the owner id that signed in with my key', () => {
    expect(isRoomOwner(THEM, restored)).toBe(true);
    expect(isRoomOwner(THEM, plain)).toBe(false);
  });

  it('never looks the legacy marker or an absent owner up: anybody can write that entry', () => {
    const asked: string[] = [];
    const ctx = { ...plain, ownerHasMyKey: (owner: string) => { asked.push(owner); return true; } };
    expect(isRoomOwner('Local-Clone', ctx)).toBe(false);
    expect(isRoomOwner('', ctx)).toBe(false);
    expect(asked).toEqual([]);
  });

  it('is asked by the game with the key this room knows the owner by', () => {
    const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');
    expect(main).toContain('ownerHasMyKey: (id) => playerKey(id) === getIdentityPub(),');
  });
});

describe('🔏 a room with a signed deed', () => {
  const owners = [ME, THEM, 'Local-Clone', ''];

  it('is whose key the deed names, whatever somebody wrote over its owner', () => {
    for (const owner of owners) {
      expect(isRoomOwner(owner, { ...plain, deedOwner: 'key-me' })).toBe(true);
      expect(isRoomOwner(owner, { ...plain, deedOwner: 'key-them', ownerHasMyKey: () => true })).toBe(false);
      expect(isDeedHolder(owner, { ...plain, deedOwner: 'key-me', ownerKeyB64: () => 'key-them' })).toBe(true);
      expect(isDeedHolder(owner, { ...plain, deedOwner: 'key-them', ownerKeyB64: () => 'key-me' })).toBe(false);
    }
  });

  it("is still open to its venture's shareholders, but for what the deed alone allows", () => {
    expect(isRoomOwner(THEM, { ...shareholder, deedOwner: 'key-them' })).toBe(true);
    expect(isDeedHolder(THEM, { ...shareholder, deedOwner: 'key-them', ownerKeyB64: () => undefined })).toBe(false);
  });

  it("is nobody's where this game can't tell whose it is", () => {
    for (const owner of owners) {
      expect(isRoomOwner(owner, { ...shareholder, deedOwner: null, ownerHasMyKey: () => true })).toBe(false);
      expect(isDeedHolder(owner, { ...plain, deedOwner: null, ownerKeyB64: () => 'key-me' })).toBe(false);
    }
  });

  it('says why nobody can change it, then', () => {
    const say = (unread: 'newer' | 'missing') => ownerGateRefusal(ME, 'edit', (o) => o, unread);
    expect(say('newer')).toMatch(/Update yours to edit it/);
    expect(say('missing')).toMatch(/has not come in yet, so no one can edit it/);
  });
});

describe('legacyOwnerMarker — explains, never grants', () => {
  it('recognises the marker and the empty value', () => {
    expect(legacyOwnerMarker('Local-Clone')).toBe(true);
    expect(legacyOwnerMarker('')).toBe(true);
  });

  it('does not claim a real player id is legacy', () => {
    expect(legacyOwnerMarker(ME)).toBe(false);
  });

  it('agrees with isRoomOwner: everything it calls legacy is refused', () => {
    // Both share contexts, so this holds for the shareholder branch too — the
    // gap review found was exactly a legacy owner refused under one context
    // and granted under the other.
    for (const owner of ['Local-Clone', '']) {
      expect(legacyOwnerMarker(owner)).toBe(true);
      for (const ctx of [plain, shareholder]) {
        expect(isRoomOwner(owner, ctx)).toBe(false);
      }
    }
  });
});

describe('ownerGateRefusal — a legacy room reads as legacy', () => {
  const label = (o: string) => `NAME(${o})`;

  it('explains the legacy case instead of naming Local-Clone as the owner', () => {
    const msg = ownerGateRefusal('Local-Clone', 'edit', label);
    // The old text read "Only the owner (Local-Clone) can edit this room."
    expect(msg).not.toContain('Local-Clone');
    expect(msg).toContain('predates room ownership');
    expect(msg).toContain('#141');
  });

  it('names the real owner when there is one', () => {
    expect(ownerGateRefusal(THEM, 'edit', label)).toBe(
      `Only the owner (NAME(${THEM})) can edit this room.`,
    );
  });

  it('carries the action verb through both branches', () => {
    expect(ownerGateRefusal('Local-Clone', 'rename', label)).toContain('rename');
    expect(ownerGateRefusal(THEM, 'rename', label)).toContain('rename');
  });

  it('does not consult the label resolver for a legacy owner', () => {
    // Resolving 'Local-Clone' through the players map yields nothing useful;
    // calling it at all is what produced the baffling old message.
    let called = false;
    ownerGateRefusal('Local-Clone', 'edit', (o) => { called = true; return o; });
    expect(called).toBe(false);
  });
});

/**
 * 🔒 #142 — the destructive room surfaces must gate on the DEED, not on the
 * shareholder-extended predicate above.
 *
 * `isVentureShareholder` reads the current room's own venture map entry, which
 * is shape-checked, peer-written, and tied to nothing about this room or its
 * owner. So a fabricated office record passes `isRoomOwner` — and while that
 * is intended for room edits, docking and door policy, it must not carry the
 * right to lock the room out. The deed hand-over and the croupier election
 * already sit with the raw deed holder; #142 moved the access mode to join
 * them. (Co-host accept/deny/revoke moved with it, and left the game when
 * rooms came to be served by every computer that holds them: roomHolders.ts.)
 *
 * ⚠️ Read what this proves, and no more. Both gates live in `main.ts`, which
 * runs the whole client on import and so cannot be loaded by vitest — this
 * SCANS THE SOURCE for the predicate each one calls. It catches the regression
 * that matters (someone widening the gate back to `isLocalPlayerRoomOwner`)
 * and nothing else: it cannot tell you the gate is reached, or that the UI
 * agrees with it.
 *
 * What it no longer has to cover is whether the predicate itself is right.
 * `currentRoomDeedIsMine` is now a thin wrapper over `isDeedHolder` above,
 * which has real cases — including the one that matters most, that a legacy
 * marker is never RESOLVED through the peer-written `players` map. The
 * remaining owner paths (`categorizeRoom` / `roomOwnerInfo`,
 * `resolveOwnerLabel`, and the two-step confirm guards) are still
 * main.ts-only, and finishing them is its own critical-path TODO item.
 */
describe('#142 — destructive surfaces gate on the deed (source scan)', () => {
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');

  /** The body of a named top-level function, up to the next one. */
  const bodyOf = (name: string): string => {
    const start = main.indexOf(`function ${name}(`);
    expect(start, `${name} not found in main.ts`).toBeGreaterThan(-1);
    const next = main.indexOf('\nfunction ', start + 1);
    return main.slice(start, next === -1 ? main.length : next);
  };

  it('setRoomAccessMode refuses anyone but the deed holder', () => {
    const body = bodyOf('setRoomAccessMode');
    expect(body).toContain('currentRoomDeedIsMine()');
    // The widening this exists to prevent.
    expect(body).not.toContain('isLocalPlayerRoomOwner');
    expect(body).not.toContain('isLocalOwnerOfCurrentRoom');
  });

  it('the access-mode UI paints from the same predicate as the setter', () => {
    // A selector enabled for someone the setter will refuse is a button that
    // silently does nothing — the failure mode this pairing exists to avoid.
    const body = bodyOf('applyAccessModeUI');
    expect(body).toContain('currentRoomDeedIsMine()');
    // Absence matters as much as presence: `currentRoomDeedIsMine() ||
    // isLocalPlayerRoomOwner(...)` satisfies the line above while handing the
    // selector straight back to shareholders.
    expect(body).not.toContain('isLocalPlayerRoomOwner');
    expect(body).not.toContain('isLocalOwnerOfCurrentRoom');
  });

  it('a deed is handed to the key that CONFIRM showed, or to nobody', () => {
    // The key comes from the peer-written `players` map, where somebody can put
    // another one between the two clicks. A signed hand-over can't be undone.
    const body = bodyOf('executeDeedHandover');
    expect(body).toContain('if (deedRecipientKey(toPlayerId) !== to) return false;');
    expect(body).toContain('giveDeed(doc, roomId, to, ');
    expect(main).toContain('executeDeedHandover(to, shown)');
    expect(main).toMatch(/if \(id === to && key === shown\)\s+armed = `Hand this module to \$\{nm\} \(key \$\{contactFingerprint\(key\)\}\)\?/);
    // Nobody is on the list whose key no deed could be given to.
    expect(bodyOf('deedRecipientKey')).toContain('isDeedKey(key) ? key : undefined');
    expect(bodyOf('renderVenturesApp')).toContain('if (id === getPlayerId() || !key || key === myPub) return;');
  });

  it('a deed that can\'t be read is not called one that is still to be signed, nor the module the player\'s alone', () => {
    expect(bodyOf('renderVenturesApp')).toMatch(/: signedBy === null\s+\? ownerGateRefusal\("", "change"\)\s+: "The deed in this module is not signed yet\./);
    expect(bodyOf('renderVenturesApp')).toContain(': here && signedBy === null ? "" : "Held outright — sole personal owner."');
    for (const unread of ['newer', 'missing'] as const) expect(ownerGateRefusal('', 'change', () => 'nobody', unread)).toMatch(/change it/);
  });

  it('…and to the player who was picked: the list picks nobody by itself, and a repaint keeps the pick', () => {
    // A room's changes repaint the page, also between the pick and the click.
    const body = bodyOf('renderVenturesApp');
    expect(body).toContain('<option value="">Choose who gets it</option>${options.join("")}</select>');
    expect(body).toContain('<option value="${esc(id)}"${id === to ? " selected" : ""}>');
    expect(body).toContain('const { to, key: shown } = deedHandover;');
    // Another pick is not what CONFIRM asked about.
    expect(body).toMatch(/if \(sel\?\.id === "deed-transfer-to"\) \{\s+const \{ key, note \} = deedHandover;\s+deedHandover = \{ to: sel\.value \};/);
  });

  it('the TV has no spare remote to register: any SpacePhone\'s press controls the set (#258)', () => {
    // There is no remote to take from anyone, so nobody is unseated and no
    // owner predicate is owed: the seam is gone, not left open to a gate.
    expect(main).not.toContain('setTvHostPredicate');
  });

  it('the arcade cabinet ejects P1 on the deed predicate and curates on the edit gate', () => {
    // EJECT (and sitting down over a held seat) unseats someone; the shelf
    // does not. Two seams, pinned apart: the eject one must never be the
    // shareholder-extended gate, which a peer-written venture record passes.
    expect(main).toContain('setArcadeEjectPredicate(() => currentRoomDeedIsMine())');
    expect(main).toContain('setArcadeHostPredicate(() => canEditRoom().ok)');
    expect(main).not.toMatch(/setArcadeEjectPredicate\(\(\) => canEditRoom/);
    expect(main).not.toMatch(/setArcadeEjectPredicate\(\(\) => isLocalPlayerRoomOwner/);
  });

  it('the documented authority split still covers every shareholder surface', () => {
    // WHY a bare count: main.ts's isLocalPlayerRoomOwner docblock lists the
    // six surfaces shareholders reach, and that list is hand-maintained.
    // Twice in review it was wrong — first claiming co-hosts after they left,
    // then calling itself exhaustive while omitting the room-name editor. A
    // count cannot check the prose, but it does catch the thing that makes the
    // prose go stale: a SEVENTH caller appearing with nobody revisiting it.
    //
    // If this fails you have added or removed a caller. Update the split in
    // that docblock — it is the single source of truth, roomOwner.ts and
    // ventures.ts both point at it — then change this number.
    const calls = (main.match(/isLocalPlayerRoomOwner\(/g) ?? []).length;
    const declarations = (main.match(/function isLocalPlayerRoomOwner\(/g) ?? []).length;
    expect(declarations).toBe(1);
    expect(calls - declarations).toBe(6);
  });

  it('the owner-dependent ACCESS rows repaint when either map behind the deed check moves', () => {
    // currentRoomDeedIsMine() reads roomInfo.owner AND players[owner].keyB64,
    // and the holders list puts the owner's computer first and names holders
    // from their players entries. updateRoomUI is what both map observers
    // call, so the repaint has to happen there — otherwise a deed hand-over,
    // or the owner's players entry landing late (the ordinary join order),
    // leaves the new holder with no controls and the list in the wrong order.
    const start = main.indexOf('const updateRoomUI = () => {');
    const end = main.indexOf('roomMap.observe(', start);
    expect(start, 'updateRoomUI not found in main.ts').toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const updateRoomUI = main.slice(start, end);
    expect(updateRoomUI).toContain('renderRoomHoldersSection()');
    // The access-mode selector's enabled state is the deed check, repainted
    // through refreshAccessRoomRow -> applyAccessModeUI.
    expect(updateRoomUI).toContain('refreshAccessRoomRow()');
  });

  it('nobody is picked to serve a room: the holders section grants nothing and gates nothing', () => {
    // Co-host request / accept / deny / revoke are gone (roomHolders.ts), so
    // there is no surface left for an owner predicate to guard, and none for
    // a peer-written record to open. Pinned so a later "let the owner remove
    // a holder" arrives as a decision about its gate, not as a stray button.
    expect(main).not.toContain('renderCoHostsSection');
    expect(main).not.toContain('roomRoles');
    expect(main).not.toMatch(/coHostRequests|getMap\(["']coHosts["']\)/);
    const body = bodyOf('renderRoomHoldersSection');
    expect(body).not.toContain('currentRoomDeedIsMine');
    expect(body).not.toContain('isLocalPlayerRoomOwner');
    expect(body).not.toContain('isLocalOwnerOfCurrentRoom');
    // Its one control is the player's own switch.
    const actions = [...body.matchAll(/data-holder-action="([a-z-]+)"/g)].map((m) => m[1]);
    expect(actions).toEqual(['toggle']);
  });
});

/**
 * 🏠 isDeedHolder (#141/#142) — the RAW deed check, extracted so it can be
 * tested.
 *
 * This is the narrower of the two authority predicates and the one that
 * governs everything irreversible: handing the module away, the sole-croupier
 * election, and — since #142 — the room's access mode.
 * Until now it lived in main.ts and had no coverage at all, which is why #148
 * could only pin those gates with a source scan.
 */
describe('isDeedHolder — the deed, not owner-equivalence', () => {
  const ME = 'player-me';
  const MY_PUB = 'pub-me';
  /** No players entry for anyone — the common case. */
  const noEntries = { playerId: ME, identityPub: MY_PUB, ownerKeyB64: () => undefined };

  it('grants when the owner id is my player id', () => {
    expect(isDeedHolder(ME, noEntries)).toBe(true);
  });

  it('refuses another player, when no players entry ties them to me', () => {
    expect(isDeedHolder('player-them', noEntries)).toBe(false);
  });

  it('grants an owner id whose players entry carries MY identity key', () => {
    // The returning-owner case: same person, new player id. This is the only
    // reason the key lookup exists.
    expect(isDeedHolder('player-old-me', {
      playerId: ME, identityPub: MY_PUB, ownerKeyB64: () => MY_PUB,
    })).toBe(true);
  });

  it('refuses when the players entry carries someone else’s key', () => {
    expect(isDeedHolder('player-them', {
      playerId: ME, identityPub: MY_PUB, ownerKeyB64: () => 'pub-them',
    })).toBe(false);
  });

  it('REFUSES the legacy marker and an absent owner', () => {
    for (const owner of ['Local-Clone', '', undefined]) {
      expect(isDeedHolder(owner, noEntries)).toBe(false);
    }
  });

  it('never RESOLVES the legacy marker — the lookup is not called at all', () => {
    // #141's actual invariant, and the reason ownerKeyB64 is a function rather
    // than a resolved value. `players` is peer-written and the marker is a KEY
    // into it: an attacker writing players['Local-Clone'] = {keyB64: theirs}
    // takes the deed to every legacy room the moment anything looks it up.
    // Refusing by equality while still resolving would pass every test above
    // and leave the hole wide open.
    const looked: string[] = [];
    for (const owner of ['Local-Clone', '']) {
      expect(isDeedHolder(owner, {
        playerId: ME,
        identityPub: MY_PUB,
        ownerKeyB64: (o) => { looked.push(o); return MY_PUB; },
      })).toBe(false);
    }
    expect(looked).toEqual([]);
  });

  it('does not consult the lookup when the player id already matches', () => {
    // Not security, just the contract: the cheap branch short-circuits.
    let called = false;
    isDeedHolder(ME, {
      playerId: ME, identityPub: MY_PUB,
      ownerKeyB64: () => { called = true; return undefined; },
    });
    expect(called).toBe(false);
  });

  it('is NARROWER than isRoomOwner — a shareholder holds no deed', () => {
    // The #142 split, stated as a test: a venture shareholder passes the
    // owner-equivalent gate and must not pass this one. A fabricated office
    // record is an unauthenticated peer write, so if the deed followed
    // shareholding, planting one would buy the right to sell the module.
    expect(isRoomOwner('player-them', shareholder)).toBe(true);
    expect(isDeedHolder('player-them', noEntries)).toBe(false);
  });
});

/**
 * Leaving a room hands this client none of it. `leaveRoom` gives up `yjsSync`
 * before it waits for the sync to flush and stop, and both main.ts gates fall
 * back to "offline: this client is alone" when there is no sync. Without the
 * leaving check first, a departing client — a visitor included — ran the old
 * room's croupiers and its owner-gated paths (the manual slot operator among
 * them) while its writes still went out (PR #137 review). A second leave in
 * that wait finds no sync and returns, and its caller may join the next room;
 * the first leave then tears down only what was its own room's (PR #167
 * review).
 *
 * A leave holds the gates only while its room can still send: once its sync's
 * writer is closing, a stalled close must not keep them shut in a room joined
 * meanwhile (PR #167 review).
 *
 * ⚠️ Like the #142 block above, this SCANS the source: main.ts can't be loaded
 * by vitest. It pins the wiring (both gates check the flag before the offline
 * fallback, a leave holds the flag until its sync is closed to new writes and
 * no longer, and a leave claims its room's resources before the wait), not
 * that a frame lands inside the window.
 */
describe('leaving a room hands this client none of it (source scan)', () => {
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');

  /** The body of the predicate registered with `setter(() => { … });`. */
  const gate = (setter: string): string => {
    const start = main.indexOf(`${setter}(() => {`);
    expect(start, `${setter} not found in main.ts`).toBeGreaterThan(-1);
    return main.slice(start, main.indexOf('\n  });', start));
  };

  /** The body of a named top-level (async) function, up to the next one. */
  const bodyOf = (name: string): string => {
    const start = main.indexOf(`function ${name}(`);
    expect(start, `${name} not found in main.ts`).toBeGreaterThan(-1);
    const next = main.slice(start + 1).search(/\n(async )?function /);
    return main.slice(start, next === -1 ? main.length : start + 1 + next);
  };

  it('both gates refuse while a leave is under way, before their offline fallback', () => {
    for (const setter of ['setRoomEditPermission', 'setSoleCroupierPredicate']) {
      const body = gate(setter);
      const leaving = body.indexOf('if (roomLeavesUnderWay > 0)');
      expect(leaving, `${setter} must refuse while leaving`).toBeGreaterThan(-1);
      expect(leaving, `${setter} must refuse before "no sync ⇒ alone"`).toBeLessThan(body.indexOf('if (!yjsSync)'));
    }
  });

  it('a leave holds the flag until its sync is closed to new writes, and no longer', () => {
    // leaveRoom raises it and lowers it once: when the leave says its room can
    // send nothing more, or at the leave's end, whichever comes first.
    expect(bodyOf('leaveRoom')).toMatch(
      /roomLeavesUnderWay\+\+;[\s\S]*if \(!sending\) return;\s*sending = false;\s*roomLeavesUnderWay--;[\s\S]*try \{\s*await leaveRoomNow\(closed\);\s*\} finally \{\s*closed\(\);\s*\}/,
    );
    // Nothing else lowers it.
    expect(main.match(/roomLeavesUnderWay--/g)).toHaveLength(1);
    const now = bodyOf('leaveRoomNow');
    expect(now).toContain('yjsSync = null');
    // Held through the flush wait: the room's last writes still go out then.
    const wait = now.indexOf('sync.flush()');
    const stop = now.indexOf('const stopping = sync.stop();');
    expect(wait).toBeGreaterThan(-1);
    expect(stop, 'stop the sync after the flush wait').toBeGreaterThan(wait);
    // Lowered once stop() has asked the writer to close, before the close is
    // awaited: a stalled transport can hold the close indefinitely.
    const lowered = now.indexOf('closed();');
    expect(lowered, 'lower the flag once the sync is stopping, not before').toBeGreaterThan(stop);
    expect(lowered).toBeLessThan(now.indexOf('await stopping;'));
    // A leave that claimed no sync lowers it before it drops the link.
    const noSync = now.indexOf('closed();', lowered + 1);
    expect(noSync, 'a leave with no sync lowers it too').toBeGreaterThan(now.indexOf('await stopping;'));
    expect(noSync).toBeLessThan(now.indexOf('networkProvider.disconnect()'));
  });

  it('a leave hands back every casino operator lease before the flush wait', () => {
    // Each operator (slots, coin pusher) releases its room lease while the
    // room's doc is still bound, so the flush sends the releases and another
    // device takes over at once. A merge that drops either call leaves that
    // game's lease to lapse (and the split window) instead.
    const now = bodyOf('leaveRoomNow');
    const wait = now.indexOf('sync.flush()');
    for (const release of ['leaveSlotMachineRoom();', 'leaveCoinPusherRoom();']) {
      const at = now.indexOf(release);
      expect(at, `the leave calls ${release}`).toBeGreaterThan(-1);
      expect(at, `${release} before the flush wait`).toBeLessThan(wait);
    }
  });

  it('a leave that a newer leave or join overlaps tears down only its own room', () => {
    const now = bodyOf('leaveRoomNow');
    const wait = now.indexOf('sync.flush()');
    // The room's snapshot writer is claimed with the sync, before the wait…
    const claim = now.indexOf('const cache = roomCacheHandle;');
    expect(claim, 'claim the snapshot writer').toBeGreaterThan(-1);
    expect(claim).toBeLessThan(wait);
    expect(now.indexOf('roomCacheHandle = null;')).toBeGreaterThan(claim);
    expect(now.indexOf('roomCacheHandle = null;')).toBeLessThan(wait);
    // …and only that writer is flushed and detached after it, never whichever
    // one a newer join has attached meanwhile.
    expect(now).toContain('cache?.flushNow()');
    expect(now).toContain('cache?.detach()');
    expect(now).not.toMatch(/roomCacheHandle\?\.(flushNow|detach)\(/);
    // The shared link is dropped only while this leave still owns the session.
    expect(now).toMatch(/const epoch = \+\+sessionEpoch;/);
    const owns = now.indexOf('if (epoch !== sessionEpoch) return;');
    expect(owns, 'drop the link only while this leave owns the session').toBeGreaterThan(wait);
    expect(owns).toBeLessThan(now.indexOf('networkProvider.disconnect()'));
  });
});
