/**
 * 🔑🏠 A player's backup (#79): the recovery key with the name, the fox and
 * the way home behind it. A key alone still reads, the first 43 characters
 * are always the key, with a check of it behind, and a text that lost a piece
 * on its way is refused.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as ed from '@noble/ed25519';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomBootstrap } from './network/protocol';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const { BACKUP_HOLDERS, backupInWords, backupPass, backupProblem, homePass, homeSeed, ownBackupInWords, readBackup, writeBackup } = await import('./playerBackup');
const { exportRecoveryKey, getIdentityFingerprint, getIdentityPub, importRecoveryKey } = await import('./keypair');
const { cleanLook } = await import('./foxLook');
const { contactCardSignBytes } = await import('./network/roomCap');

const seed = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const nodeId = (n: number): string => n.toString(16).padStart(64, '0');

/** A pass as a computer mints it: its own address, and `holders` computers. */
function boot(holders = 1): RoomBootstrap {
  return {
    v: 2,
    roomId: 'home-8286bf3718e1',
    roomKeyB64: seed(9),
    wtUrl: 'https://127.0.0.1:4443',
    certHashesB64: ['Y2VydA=='],
    memberHints: Array.from({ length: holders }, (_, i) => ({
      irohNodeId: nodeId(i + 1),
      irohRelayUrls: ['https://relay-1.example/', 'https://relay-2.example/', 'https://relay-3.example/'],
      irohDirectAddrs: ['192.168.1.4:44442', '10.0.0.4:44442', '198.51.100.7:44442', '[2001:db8::1]:44442', '203.0.113.9:1'],
    })),
    issuedAt: 1_766_000_000_000,
  };
}

/** A computer's hint with the contact card it signed. */
function carded(fill: number) {
  const sk = new Uint8Array(32).fill(fill);
  const id = ed.etc.bytesToHex(ed.getPublicKey(sk));
  const card = { nodeId: id, ck: 'Y2s=', kxPk: 'ab', issuedAt: 100 };
  return { irohNodeId: id, nodeCard: { ...card, sig: ed.etc.bytesToHex(ed.sign(contactCardSignBytes(card), sk)) } };
}

const look = cleanLook({ fur: 2, eyes: 1 });
const full = () => ({ name: 'Robin', look, outfit: 'cowboy', home: { pass: homePass(boot())!, name: "Robin's Den", vat: 'vat-1' } });

beforeEach(() => { importRecoveryKey(seed(1)); });
const me = () => ({ pub: getIdentityPub(), fingerprint: getIdentityFingerprint() });

describe('a backup of a player', () => {
  it('brings back the key, the name, the fox and the way home', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    expect(readBackup(text)).toEqual({ ok: true, key: exportRecoveryKey(), who: me(), extras: full() });
  });

  it('is one line a chat or a password manager keeps whole, the recovery key first', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    expect(text).toMatch(/^[\w-]{43}\.[\w-]{4}\.[\w-]+\.[\w-]{8}$/);
    expect(text.slice(0, 43)).toBe(exportRecoveryKey());
    expect(text.length).toBeLessThan(1_200);
    expect(writeBackup(exportRecoveryKey(), { ...full(), home: { ...full().home, pass: homePass(boot(40))! } }).length).toBeLessThan(4_000);
  });

  it('reads through line breaks and the characters a chat slips in', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    const wrapped = `\n  ${text.match(/.{1,64}/g)!.join('\r\n')}\u200b \n`;
    expect(readBackup(wrapped)).toEqual(readBackup(text));
  });

  it('keeps names in any script', () => {
    const extras = { name: 'Zoë 🦊 雪', home: { pass: homePass(boot())!, name: 'Łódź – 北' } };
    const read = readBackup(writeBackup(exportRecoveryKey(), extras));
    expect(read).toEqual({ ok: true, key: exportRecoveryKey(), who: me(), extras });
  });

  it('is the player alone where only the first 48 characters are left, as on paper, or the bare key from before backups', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    const alone = { ok: true, key: exportRecoveryKey(), who: me(), extras: null };
    expect(readBackup(text.slice(0, 48))).toEqual(alone);
    expect(readBackup(text.slice(0, 43))).toEqual(alone);
    expect(readBackup(`${exportRecoveryKey()}\n`)).toEqual(alone);
  });

  it('refuses a text that was cut short, at any length past the key and its check', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    for (let n = 49; n < text.length; n++) expect(readBackup(text.slice(0, n)), String(n)).toEqual({ ok: false, why: 'cut' });
    expect(readBackup(`${text}.more`)).toEqual({ ok: false, why: 'cut' });
    // Within the check nothing tells whether the key is whole.
    for (let n = 44; n < 48; n++) expect(readBackup(text.slice(0, n)), String(n)).toEqual({ ok: false, why: 'broken' });
  });

  it('refuses a mistyped character, and says where the key itself is not to be used: any 32 bytes are some other player', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    const typo = (at: number, whole = text) => whole.slice(0, at) + (whole[at] === 'x' ? 'y' : 'x') + whole.slice(at + 1);
    for (let at = 0; at < 48; at++) {
      if (at === 43) continue; // the dot: the next test
      expect(readBackup(typo(at)), String(at)).toEqual({ ok: false, why: 'broken' });
      expect(readBackup(typo(at, text.slice(0, 48))), `on paper, ${at}`).toEqual({ ok: false, why: 'broken' });
    }
    for (const at of [49, 60, text.length - 10, text.length - 1]) {
      expect(readBackup(typo(at)), String(at)).toEqual({ ok: false, why: 'cut' });
    }
  });

  it('loads nobody where a character is lost or one too many in the key', () => {
    const text = writeBackup(exportRecoveryKey(), full());
    for (const whole of [text, text.slice(0, 48), text.slice(0, 43)]) {
      expect(readBackup(whole.slice(1)).ok).toBe(false);
      expect(readBackup(`${whole.slice(0, 20)}AA${whole.slice(20)}`).ok).toBe(false);
    }
    expect(readBackup(text.slice(0, 43) + text.slice(44)).ok).toBe(false); // the dot
  });

  it('is no backup without a key in front', () => {
    for (const bad of ['', '   ', 'hello', 'hello.there.friend', seed(1).slice(1), 'x'.repeat(40_000)]) {
      expect(readBackup(bad), bad.slice(0, 20)).toEqual({ ok: false, why: 'key' });
    }
  });

  it('is only read: the player who is asked stays who they are', () => {
    const other = writeBackup(seed(2), full());
    const before = { pub: getIdentityPub(), stored: [...stored] };
    expect(readBackup(other).ok).toBe(true);
    expect(getIdentityPub()).toBe(before.pub);
    expect([...stored]).toEqual(before.stored);
  });

  it('is refused whole by a game from before backups, which looks for a bare key', () => {
    expect(importRecoveryKey(writeBackup(seed(2), full()))).toBeNull();
  });
});

describe('what the boxes say of a pasted text', () => {
  const read = (text: string) => {
    const r = readBackup(text);
    if (!r.ok) throw new Error(r.why);
    return r;
  };

  it('is whose it is and where they start, before anybody is replaced', () => {
    const key = exportRecoveryKey();
    const mine = `🔑 ${getIdentityFingerprint()}`;
    expect(backupInWords(read(writeBackup(key, full())), 'SSF-WELCOME')).toBe(`This is Robin, ${mine}. Home: Robin's Den.`);
    expect(backupInWords(read(writeBackup(key, { ...full(), home: { ...full().home, name: '' } })), 'SSF-WELCOME'))
      .toBe(`This is Robin, ${mine}. The way home is in it.`);
    expect(backupInWords(read(key), 'SSF-WELCOME'))
      .toBe(`This is player ${mine}. No home is in it, so you start at SSF-WELCOME.`);
    // The phone's box, where a player with no home in it stays in the room.
    expect(backupInWords(read(key), null)).toBe(`This is player ${mine}.`);
    const { home: _home, ...homeless } = full();
    const last = { at: 1_766_000_000_000, name: 'Casino Royale', pass: homePass(boot())! };
    expect(backupInWords(read(writeBackup(key, { ...homeless, last })), 'SSF-WELCOME'))
      .toBe(`This is Robin, ${mine}. No home is in it, so you start where you were last, at Casino Royale.`);
    expect(backupInWords(read(writeBackup(key, { ...homeless, last: { ...last, name: '' } })), null))
      .toBe(`This is Robin, ${mine}. No home is in it, so you start where you were last.`);
  });

  it('is what loading it sets, for a backup of the player who is here already', () => {
    const key = exportRecoveryKey();
    const mine = `🔑 ${getIdentityFingerprint()}`;
    const { home: _home, ...homeless } = full();
    expect(ownBackupInWords(read(writeBackup(key, full())))).toBe(
      `This is Robin, ${mine}. Home: Robin's Den. It is your own backup. ` +
        'Loading it sets your name, your fox and your home on this computer to the ones in it.',
    );
    expect(ownBackupInWords(read(writeBackup(key, homeless)))).toBe(
      `This is Robin, ${mine}. It is your own backup. ` +
        'Loading it sets your name and your fox on this computer to the ones in it.',
    );
  });

  it('is what to paste instead, for one that lost a piece', () => {
    expect(backupProblem('cut')).toContain('only its first 48 characters');
    // …and never the start of it, where that is what was mistyped.
    expect(backupProblem('broken')).toContain('would load somebody else');
    expect(backupProblem('broken')).not.toContain('only');
    expect(backupProblem('key')).not.toContain('48');
  });
});

describe('the way home in a backup', () => {
  it('leaves behind what only the computer that wrote it can use', () => {
    const pass = homePass(boot())!;
    expect(Object.keys(pass).sort()).toEqual(['memberHints', 'roomId', 'roomKeyB64', 'v']);
    expect(JSON.stringify(pass)).not.toContain('127.0.0.1');
  });

  it('names a handful of computers that keep the room, the pass\'s own first', () => {
    const hints = homePass(boot(20))!.memberHints!;
    expect(hints).toHaveLength(BACKUP_HOLDERS);
    expect(hints[0].irohNodeId).toBe(nodeId(1));
    expect(hints[0].irohRelayUrls).toHaveLength(2);
    expect(hints[0].irohDirectAddrs).toHaveLength(4);
  });

  it('carries the first computer\'s contact card alone, and only a card that computer signed', () => {
    const [a, b] = [carded(3), carded(4)];
    const pass = homePass({ ...boot(), memberHints: [a, b] })!;
    expect(pass.memberHints).toEqual([a, { irohNodeId: b.irohNodeId }]);
    const home = { pass, name: '' };
    expect(readBackup(writeBackup(seed(1), { home }))).toMatchObject({ extras: { home } });
    const forged = { ...a, nodeCard: { ...a.nodeCard, ck: 'Zm9yZ2Vk' } };
    const read = readBackup(writeBackup(seed(1), { home: { ...home, pass: { ...pass, memberHints: [forged] } } }));
    expect(read).toMatchObject({ extras: { home: { pass: { memberHints: [{ irohNodeId: a.irohNodeId }] } } } });
    expect(JSON.stringify(read)).not.toContain('Zm9yZ2Vk');
  });

  it('has this computer\'s card by the switch as it stands now, whichever of the two passes the card is in', () => {
    const [self, other] = [carded(3), carded(4)];
    const bare = { irohNodeId: self.irohNodeId };
    const [withCard, without] = [{ ...boot(), memberHints: [self] }, { ...boot(), memberHints: [bare] }];
    const hints = (fresh: RoomBootstrap | null, held: RoomBootstrap | null, shareOwnCard: boolean, publicRoom = false) =>
      backupPass(fresh, held, { publicRoom, shareOwnCard, selfNodeId: self.irohNodeId })?.memberHints;
    for (const [fresh, held] of [[withCard, null], [withCard, without], [without, withCard], [null, withCard]] as const) {
      expect(hints(fresh, held, true)).toEqual([self]);
      // Share Card went off, or the room was opened to everybody, since the pass on file was made.
      expect(hints(fresh, held, false)).toEqual([bare]);
      expect(hints(fresh, held, true, /* publicRoom */ true)).toEqual([bare]);
    }
    // Another computer's card is there by that computer's own switch.
    expect(hints(null, { ...boot(), memberHints: [other] }, false)).toEqual([other]);
  });

  it('names the computers of the pass on file behind this one, by this one\'s key', () => {
    const fresh = { ...boot(), roomKeyB64: seed(8) };
    const cards = { publicRoom: false, shareOwnCard: true, selfNodeId: nodeId(1) };
    const pass = backupPass(fresh, boot(3), cards)!;
    expect(pass.roomKeyB64).toBe(seed(8));
    expect(pass.memberHints!.map((h) => h.irohNodeId)).toEqual([nodeId(1), nodeId(2), nodeId(3)]);
    expect(backupPass(null, boot(3), cards)).toEqual(homePass(boot(3)));
    expect(backupPass(null, null, cards)).toBeNull();
  });

  it('is never made from a pass with no room key: the key would be invented and open another room', () => {
    expect(homePass({ ...boot(), roomKeyB64: undefined })).toBeNull();
    expect(homePass({ ...boot(), roomId: '' })).toBeNull();
  });

  it('comes out as the seed every pass box reads', () => {
    const pass = homePass(boot(2))!;
    expect(JSON.parse(atob(homeSeed(pass)))).toEqual(pass);
  });

  it('is dropped, and the player kept, when the values in it are not what they should be', () => {
    const withHome = (home: unknown) => readBackup(writeBackup(seed(1), { name: 'Robin', home: home as never }));
    for (const bad of [{ pass: null }, { pass: { roomId: 7, roomKeyB64: seed(9) } }, { pass: { roomId: 'home-1' } }]) {
      expect(withHome({ name: 'x', ...bad })).toEqual({ ok: true, key: seed(1), who: me(), extras: { name: 'Robin' } });
    }
    const odd = readBackup(writeBackup(seed(1), { name: '  A   very long name for a small fox  ', look: { fur: 99 } as never, home: { ...full().home, name: 5 as never, vat: {} as never } }));
    expect(odd).toEqual({ ok: true, key: seed(1), who: me(), extras: { name: 'A very long name for a s', look: cleanLook({}), home: { pass: full().home.pass, name: '' } } });
  });

  it('leads a player without a home to the room they were in, and when that was', () => {
    const withLast = (last: unknown) => readBackup(writeBackup(seed(1), { name: 'Robin', last: last as never }));
    const last = { at: 1_766_000_000_000, name: 'Casino Royale', pass: homePass(boot())! };
    expect(withLast(last)).toEqual({ ok: true, key: seed(1), who: me(), extras: { name: 'Robin', last } });
    for (const bad of [{ ...last, at: 0 }, { ...last, at: '5' }, { ...last, pass: null }]) {
      expect(withLast(bad)).toEqual({ ok: true, key: seed(1), who: me(), extras: { name: 'Robin' } });
    }
  });
});

describe('the backup in the game (main.ts)', () => {
  const read = (file: string): string => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
  const main = read('./main.ts');
  const bodyOf = (from: string, to = '\n}\n', source = main): string => {
    const at = source.indexOf(from);
    expect(at, from).toBeGreaterThan(0);
    return source.slice(at, source.indexOf(to, at));
  };

  it('reads the player at one moment, the fox they never chose included, before it waits for the way home', () => {
    const make = bodyOf('async function makeBackup(');
    const waits = make.indexOf('await ');
    for (const read of ['homeNow()', 'exportRecoveryKey()', 'getPlayerName()', 'loadSavedLook() ?? { ...DEFAULT_LOOK }', 'loadSavedOutfitId() ?? "default"']) {
      expect(make.indexOf(read), read).toBeGreaterThan(0);
      expect(make.indexOf(read), read).toBeLessThan(waits);
    }
  });

  it('finds the way into a module of their own that the player came to by a link, too', () => {
    // A bare key on a new computer, then a link to the module: its pass is in
    // no list of this computer, but the page came by it, or the last start did.
    expect(bodyOf('function homeNow(')).toContain('passFor: wayInto,');
    expect(bodyOf('function wayInto(')).toContain('return heldSeed(roomId) ?? cameBySeed(roomId) ?? listedSeed(roomId, Date.now());');
    const by = bodyOf('function cameBySeed(');
    expect(by).toContain('if (suppliedUrlPass?.roomId === roomId) return suppliedUrlPass.seed;');
    expect(by).toContain('decodeBootstrapSeed(last)?.roomId === roomId ? last : null;');
  });

  it('carries a pass to the home and to no other room, wherever the player walks while it is made', () => {
    expect(bodyOf('async function homePassNow(')).toMatch(/await mintBootstrapLink\(\);\s+if \(boot\?\.roomId === home\.roomId\) fresh = boot;/);
    // The pass kept on file for the next start, too.
    expect(bodyOf('function keepHomeFresh(')).toContain('(minted.boot?.roomId === roomId && minted.link) || null;');
    // …and the one a picked tank keeps, whether the room's own state is here yet or not.
    expect(bodyOf('function makeThisHome(')).toContain('if (link && home && boot?.roomId === home.roomId) refreshHome(pub, { ...home, pass: link });');
  });

  it('keeps this computer\'s contact card in a backup copied away from a home it keeps, by the switch of now', () => {
    const now = bodyOf('async function homePassNow(');
    expect(now).toContain('if (hint) fresh.memberHints = [hint];');
    expect(now).toMatch(
      /return backupPass\(fresh, held, \{\s+publicRoom: roomPostureNow\(home\.roomId\) === true,\s+shareOwnCard: readShareCard\(home\.roomId\) && nodeSharesCard\(node\),/,
    );
    // The card's own id where the node is off: a pass on file may hold the card.
    expect(now).toContain('selfNodeId: node?.iroh_node_id ?? (localNodeCard ?? readNodeCard())?.nodeId,');
  });

  it('leaves nothing of the player who was here: not their fox, nor their tank in the home', () => {
    const become = bodyOf('function becomePlayer(');
    expect(become).toContain('saveLook(extras.look ?? { ...DEFAULT_LOOK });');
    expect(become).toContain('saveOutfitId(extras.outfit && getOutfitById(extras.outfit) ? extras.outfit : "default");');
    expect(become).toContain('setPreferredSpawnVat(pass.roomId, vat ?? null);');
  });

  it('puts the home in MY ROOMS under its name, which the room itself cannot say before it answers', () => {
    expect(bodyOf('function fileHomePass(')).toContain('fileInMyRooms(home);');
    expect(bodyOf('function fileInMyRooms(')).toContain('passSeed(roomId) === null) addPass(pass, name, { byItself: true });');
  });

  it('goes by what the player did on this computer only where it is the same player', () => {
    const become = bodyOf('function becomePlayer(');
    const asks = become.indexOf('const another = !hasStoredIdentity() || getIdentityPub() !== who.pub;');
    expect(asks).toBeGreaterThan(0);
    expect(become.indexOf('importRecoveryKey(key)')).toBeGreaterThan(asks);
    // The page is loaded anew after this, and must not write the time back as it closes.
    expect(become).toMatch(/if \(another\) \{\s+(?:\/\/[^\n]*\s+)*lastRoomKeeper\.stop\(\);\s+putLastRoomAt\(0\);/);
    // Nor are the modules theirs that the one who leaves was going to furnish.
    expect(become.indexOf('stampMints(getIdentityPub())')).toBeLessThan(become.indexOf('importRecoveryKey(key)'));
    expect(become).toMatch(/moduleExchange\.stop\(\);\s+mintedRoomIds\.clear\(\);\s+mintedRoomTemplates\.clear\(\);\s+\}/);
  });

  it('starts the game afresh, a key alone too: contacts, rooms and what is open are still the other player\'s', () => {
    for (const [from, to] of [['  restoreYes?.addEventListener("click", () => {', '\n  });\n'], ['        yes.addEventListener("click", (ev) => {', '\n        });\n']]) {
      const box = bodyOf(from, to);
      expect(box).toMatch(/const home = becomePlayer\((?:read|asked)\);/);
      expect(box.slice(box.indexOf('becomePlayer('))).not.toMatch(/\b(?:if|return)\b/);
      expect(box).toContain('setTimeout(() => window.location.reload(), 700);');
    }
  });

  it('is loaded over an older one of the same player; only their bare key has nothing new in it', () => {
    const box = bodyOf('  restoreBtn?.addEventListener("click", () => {', '\n  });\n');
    expect(box).toMatch(/const own = read\.who\.pub === getIdentityPub\(\);\s+if \(own && !read\.extras\) \{[^}]*return;\s+\}/);
    expect(box.match(/return;/g)).toHaveLength(3); // nothing pasted, not a backup, that bare key
    expect(box).toContain('ownBackupInWords(read)');
  });

  it('has the home the clone vat\'s panel speaks of set for the room the panel was opened in', () => {
    // A slow jump leaves the panel up while the page already calls the next
    // room the current one: the home follows the tank, which is kept by room.
    const panel = bodyOf('if (device.kind === "cloneVat") {', '\n    }\n', read('./world.ts'));
    expect(panel).toMatch(/const roomId = World\.activeRoomId\(\);\s+const home = this\.playerHome\?\.\(roomId\) \?\? null;/);
    expect(panel).toMatch(/setPreferredSpawnVat\(roomId, on \? deviceId : null\);\s+home\?\.tankPicked\(on\);/);
    const vat = bodyOf('  world.playerHome = (roomId) => {', '\n  };\n');
    expect(vat).toContain('if (roomId === getDefaultRoomId() && !ownModuleMade()) return null;');
    expect(vat).toContain('activeBootstrap?.roomId === roomId && currentRoomDeedIsMine()');
    expect(vat).not.toContain('__ssfRoomId');
    // The home it names is the one the title and a backup lead to, picked or
    // not; a tank in a friend's module takes it from no module of their own.
    expect(vat).toContain('here: () => homeAtVat()?.roomId === roomId,');
    expect(vat).toContain('const home = homeAtVat();');
    expect(vat).toContain('else if (mine || !homeAtVat()) makeThisHome(roomId, way);');
    expect(bodyOf('function homeAtVat(')).toContain('return picked && !isDismantled(picked.roomId) ? picked : homeNow();');
    expect(bodyOf('function makeThisHome(')).toContain('activeBootstrap?.roomId === roomId ? yjsSync?.doc.getMap("roomInfo") : undefined;');
  });

  it('is picked with the way into it, also once the next room has taken the place of the last one', () => {
    // A friend's module that MY ROOMS has no pass to: the record of the last
    // room is all there is, and a jump under the open panel replaces it.
    const vat = bodyOf('  world.playerHome = (roomId) => {', '\n  };\n');
    expect(vat).toMatch(/\n    const way = wayInto\(roomId\);\n    return \{/);
    expect(vat).toContain('set: () => makeThisHome(roomId, way),');
    expect(vat.match(/wayInto|heldSeed|cameBySeed/g)).toHaveLength(1);
    expect(bodyOf('function makeThisHome(')).toContain('saveHome(pub, { roomId, name: name || knownRoomName(roomId), pass: way });');
  });
});
