/**
 * 🏘️🖥️ What a computer puts on the list of the player's modules by itself, and
 * what comes about on it by what another one of theirs said first.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { asWriter, firstVisitWriter } from './firstVisit';
import { ownerWrite } from './ownerWrites';

/** What each computer keeps; `at` is the one that is played on now. */
const computers = new Map<string, Map<string, string>>();
let at = 'desktop';
const here = (): Map<string, string> => {
  if (!computers.has(at)) computers.set(at, new Map());
  return computers.get(at)!;
};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => here().get(k) ?? null,
  setItem: (k: string, v: string) => void here().set(k, v),
  removeItem: (k: string) => void here().delete(k),
});

const { deedsLedger, stampDeeds, upsertDeed } = await import('./deeds');
const { getIdentityPub, importRecoveryKey } = await import('./keypair');
const { dropMint, keepMint, keptMint, keptMints } = await import('./mintedModules');
const { hearOfModules, myModule, myModules, sayOfModule } = await import('./myModules');
const { becameTheirs, copyIsCurrent, giveUp, hasDeedHere, learnModules, listWhatIsHere, listedSeed, moduleOf, myDeeds, nodesHere, theirsByList, withListedRoutes } =
  await import('./myModulesHere');
const { collectMemberHints } = await import('./network/roomCap');
const { dismantleInAtlas } = await import('./stationAtlas');
const { addToLedger, moduleLedger } = await import('./stationParts');
type MyModule = import('./myModules').MyModule;

const NOW = 1_797_000_000_000;
const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const nodeId = (n: number): string => n.toString(16).padStart(64, 'a');
const own = (roomId: string, over: Partial<MyModule> = {}): MyModule => ({
  roomId, at: NOW, is: 'own', name: 'The Den', key: key(9), nodes: [nodeId(1)], ...over,
});
const pick = { templateId: 'casino', birthWall: 'x-' as const, birthDoorId: 'd1', dims: { cols: 3, rows: 5 } };
const way = (roomId: string) => ({ key: `key of ${roomId}`, nodes: [nodeId(1)] });
const deedOf = (roomId: string, over = {}) => ({ roomId, name: 'The Den', lastSeen: NOW, pub: getIdentityPub(), ...over });

/** One exchange, as the computers of the player's have it: the list of one is
 *  heard of on another, which does what it says. */
const over = (from: string, to: string, file = (_module: MyModule, _first: boolean): boolean => true, unfile = (_roomId: string): void => {}): string[] => {
  at = from;
  listWhatIsHere(way, NOW);
  const list = myModules(getIdentityPub(), NOW);
  at = to;
  return learnModules(hearOfModules(getIdentityPub(), list, NOW), { forgetMinted: dropMint, file, unfile });
};

beforeEach(() => {
  computers.clear();
  for (const name of ['laptop', 'desktop']) {
    at = name;
    importRecoveryKey(key(1));
  }
});

describe('the deeds of the player who is here', () => {
  it('are not those of another one on this computer, nor of what was taken apart', () => {
    for (const roomId of ['den', 'shed']) upsertDeed(deedOf(roomId));
    upsertDeed(deedOf('theirs', { pub: 'another-key' }));
    upsertDeed(deedOf('old', { pub: undefined }));
    dismantleInAtlas('shed', NOW);
    expect(myDeeds().map((d) => d.roomId)).toEqual(['old', 'den']);
    stampDeeds(getIdentityPub());
    importRecoveryKey(key(2));
    expect(myDeeds()).toEqual([]);
  });

  it('are none for a newcomer, who gets no key by the question', async () => {
    at = 'fresh';
    vi.resetModules(); // …nor is one in memory
    const fresh = await import('./myModulesHere');
    expect(fresh.myDeeds()).toEqual([]);
    expect(fresh.listedSeed('den', NOW)).toBeNull();
    expect([...here().keys()]).toEqual([]);
    expect((await import('./keypair')).hasStoredIdentity()).toBe(false);
  });
});

describe('a room of the player\'s own', () => {
  it('is one by its deed, also where another computer of theirs made it, and until it is given up', () => {
    addToLedger('den', 'seed');
    upsertDeed(deedOf('den'));
    over('desktop', 'laptop');
    // The laptop hosts nothing: it knows the module by the list alone, and has its key from there.
    expect(moduleLedger()).toEqual([]);
    expect(['den', 'kims'].map(hasDeedHere)).toEqual([true, false]);
    giveUp('den', NOW + 5);
    expect(hasDeedHere('den')).toBe(false);
    upsertDeed(deedOf('kims', { pub: 'another-key' }));
    expect(hasDeedHere('kims')).toBe(false);
  });
});

describe('what a computer knows goes on the list', () => {
  it('the modules from before there was one, as of when the player was there', () => {
    upsertDeed(deedOf('den', { lastSeen: NOW - 5, ventureId: 'v', ventureName: 'Foxes Ltd', isOffice: false }));
    upsertDeed(deedOf('module-0a0b0c', { name: 'module-0a0b0c', lastSeen: NOW - 9 }));
    keepMint('ship', { ...pick, parts: [], pub: getIdentityPub() });
    addToLedger('ship', 'seed');
    const mintedAt = moduleLedger()[0].mintedAt;
    listWhatIsHere(way, NOW);
    expect(myModules(getIdentityPub(), NOW)).toEqual([
      { roomId: 'den', at: NOW - 5, is: 'own', name: 'The Den', ...way('den'), venture: { id: 'v', name: 'Foxes Ltd' } },
      { roomId: 'module-0a0b0c', at: NOW - 9, is: 'own', name: '', ...way('module-0a0b0c') }, // it has no name of its own
      { roomId: 'ship', at: mintedAt, is: 'building', name: '', ...way('ship'), pick }, // …the parts are this computer's
    ].sort((a, b) => b.at - a.at));
  });

  it('and what was taken apart here goes off it, on every computer', () => {
    upsertDeed(deedOf('den'));
    over('desktop', 'laptop');
    expect(myDeeds()).toHaveLength(1);
    at = 'desktop';
    dismantleInAtlas('den', NOW);
    expect(over('desktop', 'laptop')).toEqual([]);
    expect([myDeeds(), myModule(getIdentityPub(), 'den', NOW)?.is]).toEqual([[], 'gone']);
  });

  it('…also what came apart before there was a list for it to be on', () => {
    at = 'laptop';
    upsertDeed(deedOf('den'));
    at = 'desktop';
    upsertDeed(deedOf('den'));
    upsertDeed(deedOf('booth', { pub: 'another-key' })); // of a player who was on this computer before
    keepMint('ship', { ...pick, pub: getIdentityPub() });
    for (const roomId of ['den', 'booth', 'ship', 'kiosk']) dismantleInAtlas(roomId, NOW);
    expect(over('desktop', 'laptop')).toEqual([]);
    expect(myDeeds()).toEqual([]);
    expect(myModules(getIdentityPub(), NOW).map((m) => [m.roomId, m.is])).toEqual([['den', 'gone'], ['ship', 'gone']]);
    at = 'desktop';
    expect(deedsLedger().map((d) => d.roomId)).toEqual(['booth']);
  });

  it('…but nothing by what others say was taken apart', () => {
    for (const roomId of ['den', 'shed']) upsertDeed(deedOf(roomId));
    sayOfModule(getIdentityPub(), own('den'), NOW);
    const said = (roomId: string) => [roomId, { roomId, name: 'Module', doors: {}, dismantledAt: NOW, lastSeen: NOW, localSeenAt: NOW }];
    here().set('ssf-station-atlas', JSON.stringify(Object.fromEntries(['den', 'shed'].map(said))));
    listWhatIsHere(way, NOW);
    expect(myModules(getIdentityPub(), NOW).map((m) => [m.roomId, m.is])).toEqual([['den', 'own']]);
    expect([myDeeds(), deedsLedger().length]).toEqual([[], 2]); // it shows none, and keeps them
  });

  it('…with one look at the station, however many modules there are', () => {
    const looks = (): number => {
      const read = vi.spyOn(localStorage, 'getItem');
      listWhatIsHere(way, NOW);
      const times = read.mock.calls.filter(([k]) => k === 'ssf-station-atlas').length;
      read.mockRestore();
      return times;
    };
    upsertDeed(deedOf('den'));
    listWhatIsHere(way, NOW);
    const one = looks();
    for (let i = 0; i < 30; i++) upsertDeed(deedOf(`den-${i}`));
    listWhatIsHere(way, NOW);
    expect([myModules(getIdentityPub(), NOW).length, one > 0, looks()]).toEqual([31, true, one]);
  });

  it('…for good, also where it went to somebody else before', () => {
    giveUp('den', NOW, '2.a1.2');
    dismantleInAtlas('den', NOW);
    const [once, again] = [1, 2].map(() => {
      listWhatIsHere(way, NOW);
      return myModule(getIdentityPub(), 'den', NOW);
    });
    expect([once, again]).toEqual([{ roomId: 'den', at: NOW + 1, is: 'gone', name: '' }, once]);
  });

  it('names a computer first when it is new, and leaves the order alone from then on', () => {
    expect(nodesHere(['a', 'b'], 'c', ['d'])).toEqual(['c', 'a', 'b', 'd']);
    expect(nodesHere(['c', 'a', 'b'], 'b', ['a', 'd', 'e'])).toEqual(['c', 'a', 'b', 'd']); // four at most
    expect(nodesHere(['a'], undefined, [])).toEqual(['a']);
  });
});

describe('what another computer said comes about here', () => {
  it('a module of theirs: its deed, and its way in for MY ROOMS, once', () => {
    upsertDeed(deedOf('den', { ventureId: 'v', ventureName: 'Foxes Ltd', isOffice: true }));
    const filed: [string, boolean][] = [];
    const file = (module: MyModule, first: boolean): boolean => {
      filed.push([module.roomId, first]);
      return true;
    };
    expect(over('desktop', 'laptop', file)).toEqual(['The Den']);
    expect(myDeeds()).toEqual([deedOf('den', { ventureId: 'v', ventureName: 'Foxes Ltd', isOffice: true })]);
    // Renamed there: the deed follows, and nothing new arrived.
    at = 'desktop';
    sayOfModule(getIdentityPub(), { ...own('den'), name: 'The Lair' }, NOW + 1);
    expect(over('desktop', 'laptop', file)).toEqual([]);
    expect(myDeeds().map((d) => d.name)).toEqual(['The Lair']);
    expect(filed).toEqual([['den', true], ['den', false]]);
  });

  it('…is not said to have come over where the player has it already, or no way in came with it', () => {
    upsertDeed(deedOf('den'));
    at = 'laptop';
    upsertDeed(deedOf('den', { lastSeen: NOW - 1 }));
    expect(over('desktop', 'laptop')).toEqual([]);
    at = 'desktop';
    upsertDeed(deedOf('shed'));
    expect(over('desktop', 'laptop', () => false)).toEqual([]);
  });

  it('keeps the order of the deeds: the first is where the player was last on this computer', () => {
    upsertDeed(deedOf('den'));
    at = 'laptop';
    upsertDeed(deedOf('shed', { lastSeen: NOW - 50 }));
    over('desktop', 'laptop');
    expect(deedsLedger().map((d) => d.roomId)).toEqual(['shed', 'den']);
  });

  it('a module given away is off this one too, whoever hears of it when', () => {
    upsertDeed(deedOf('den'));
    over('desktop', 'laptop');
    over('laptop', 'desktop');
    giveUp('den', NOW + 5);
    expect(myDeeds()).toEqual([]);
    over('desktop', 'laptop');
    expect(myDeeds()).toEqual([]);
    expect(listedSeed('den', NOW)).toBeNull();
    // The older word of a computer that has not heard does not bring it back.
    at = 'tablet';
    importRecoveryKey(key(1));
    upsertDeed(deedOf('den'));
    over('tablet', 'desktop');
    expect(myDeeds()).toEqual([]);
    over('desktop', 'tablet');
    expect(myDeeds()).toEqual([]);
  });

  it('no way leads into one that was taken apart, while one that was given away can still be visited', () => {
    for (const roomId of ['den', 'shed']) upsertDeed(deedOf(roomId));
    over('desktop', 'laptop');
    at = 'desktop';
    dismantleInAtlas('den', NOW);
    giveUp('shed', NOW + 5, '2.a1.2');
    const unfiled: string[] = [];
    over('desktop', 'laptop', undefined, (roomId) => void unfiled.push(roomId));
    expect([myDeeds(), unfiled]).toEqual([[], ['den']]);
  });

  it('a module under construction can be furnished by whichever computer they walk into it on', () => {
    keepMint('ship', { ...pick, parts: [], pub: getIdentityPub() });
    addToLedger('ship', 'seed');
    expect(over('desktop', 'laptop')).toEqual([]); // it is no room to go to yet
    expect(keptMint('ship')).toEqual({ ...pick, pub: getIdentityPub(), elsewhere: true });
    expect(myDeeds()).toEqual([]);
    // They walk in on the laptop. The desktop does not furnish it again, and
    // goes to it as to any room that another computer keeps.
    upsertDeed(deedOf('ship'));
    dropMint('ship');
    sayOfModule(getIdentityPub(), { ...moduleOf(deedOf('ship')), ...way('ship') }, NOW + 9);
    expect(over('laptop', 'desktop')).toEqual([]);
    expect([keptMint('ship'), moduleLedger(), myDeeds().map((d) => d.roomId)]).toEqual([null, [], ['ship']]);
  });

  it('as many modules under construction as a list takes keep what was picked for them', () => {
    keepMint('ship', { ...pick, pub: getIdentityPub() });
    at = 'laptop';
    for (let i = 0; i < 199; i++) keepMint(`module-${i}`, { ...pick, pub: getIdentityPub() });
    over('laptop', 'desktop');
    expect(keptMints()).toHaveLength(200);
    expect(keptMint('ship')).toEqual({ ...pick, pub: getIdentityPub() });
  });

  it('a build that could not be started is forgotten everywhere', () => {
    keepMint('ship', { ...pick, pub: getIdentityPub() });
    over('desktop', 'laptop');
    at = 'desktop';
    dropMint('ship');
    giveUp('ship', NOW + 5);
    over('desktop', 'laptop');
    expect(keptMint('ship')).toBeNull();
  });

  it('leaves alone what a newer game says of a module in a word of its own', () => {
    hearOfModules(getIdentityPub(), [own('den')], NOW);
    expect(learnModules([{ now: own('den', { is: 'lent' as 'own' }), before: null }], { forgetMinted: dropMint, file: () => true, unfile: () => {} })).toEqual([]);
    expect(myDeeds()).toEqual([]);
  });
});

describe('the copy of a room, and what another computer said of it since', () => {
  const setOwner = (doc: Y.Doc, who: string): void => void doc.getMap('roomInfo').set('owner', who);
  const copyOf = (doc: Y.Doc): Y.Doc => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    return copy;
  };
  const said = (doc: Y.Doc, is: MyModule['is']) => own('den', { is, by: ownerWrite(doc) });

  it('does not count until it has the hand-over that word goes by', () => {
    const desktop = new Y.Doc();
    asWriter(desktop, firstVisitWriter(NOW), () => setOwner(desktop, 'me'));
    const laptop = copyOf(desktop);
    expect(copyIsCurrent(laptop, said(desktop, 'own'))).toBe(true);
    // Given away on the desktop. The laptop's copy says it is theirs, whichever
    // computers that never heard of it agree.
    setOwner(desktop, 'kim');
    const gone = said(desktop, 'gone');
    expect(copyIsCurrent(laptop, gone)).toBe(false);
    laptop.getMap('roomInfo').set('name', 'Renamed here');
    expect(copyIsCurrent(laptop, gone)).toBe(false);
    Y.applyUpdate(laptop, Y.encodeStateAsUpdate(desktop));
    expect(copyIsCurrent(laptop, gone)).toBe(true);
    // Kim gives it back on the laptop: that is news to the desktop, not from before.
    setOwner(laptop, 'me');
    expect(copyIsCurrent(laptop, gone)).toBe(true);
    expect(copyIsCurrent(desktop, said(laptop, 'own'))).toBe(false);
  });

  it('leaves it to that word whether the room is theirs, where it is from before', () => {
    const desktop = new Y.Doc();
    setOwner(desktop, 'me');
    const [mine, listed] = [copyOf(desktop), said(desktop, 'own')];
    expect([null, listed].map((word) => theirsByList(mine, word))).toEqual([undefined, undefined]);
    setOwner(desktop, 'kim');
    const [kims, gone] = [copyOf(desktop), said(desktop, 'gone')];
    expect([mine, kims].map((copy) => theirsByList(copy, gone))).toEqual([false, undefined]);
    expect(theirsByList(mine, { ...gone, by: undefined })).toBe(false); // taken apart
    // Kim gives it back.
    setOwner(desktop, 'me');
    const back = said(desktop, 'own');
    expect([mine, kims, desktop].map((copy) => theirsByList(copy, back))).toEqual([true, true, undefined]);
    // The list has not heard of that yet, and this copy has.
    expect(theirsByList(desktop, gone)).toBeUndefined();
  });

  it('counts, by the same owner, where two first visits did not hear of each other', () => {
    const [desktop, laptop] = [NOW, NOW + 3_600_000].map((when) => {
      const doc = new Y.Doc();
      asWriter(doc, firstVisitWriter(when), () => setOwner(doc, `on ${when}`));
      return doc;
    });
    expect(copyIsCurrent(laptop, said(desktop, 'own'))).toBe(false);
    Y.applyUpdate(laptop, Y.encodeStateAsUpdate(desktop));
    expect(copyIsCurrent(laptop, said(desktop, 'own'))).toBe(true);
    expect(ownerWrite(laptop)).toBe(ownerWrite(desktop)); // which has not heard of the other visit
    Y.applyUpdate(desktop, Y.encodeStateAsUpdate(laptop));
    expect(ownerWrite(laptop)).toBe(ownerWrite(desktop));
  });

  it('has the last word where a module came back on a computer that never had it', () => {
    const room = new Y.Doc();
    setOwner(room, 'me');
    setOwner(room, 'kim');
    // The desktop, whose clock is fast, saw it go. Then the laptop saw it come back.
    const went = { ...said(room, 'gone'), at: NOW + 3_600_000 };
    setOwner(room, 'me');
    at = 'laptop';
    expect(sayOfModule(getIdentityPub(), said(copyOf(room), 'own'), NOW)).toBe(true);
    const back = myModules(getIdentityPub(), NOW);
    expect(hearOfModules(getIdentityPub(), [went], NOW)).toEqual([]);
    at = 'desktop';
    hearOfModules(getIdentityPub(), [went], NOW);
    expect(hearOfModules(getIdentityPub(), back, NOW)).toHaveLength(1);
    expect(myModules(getIdentityPub(), NOW)).toEqual(back);
  });

  it('has the hand-over that was made in it count as the room will have it, also where it is from before', () => {
    for (const [here, there, before] of [[5, 9, 0], [9, 5, 0], [5, 9, 40], [9, 5, 40]]) {
      computers.clear();
      importRecoveryKey(key(1));
      const laptop = new Y.Doc();
      for (let i = 0; i < before; i++) setOwner(laptop, `${i}`);
      setOwner(laptop, 'me');
      const desktop = copyOf(laptop);
      [laptop.clientID, desktop.clientID] = [here, there];
      for (const who of ['kim', 'me']) setOwner(desktop, who); // there and back
      const listed = said(desktop, 'own');
      hearOfModules(getIdentityPub(), [listed], NOW);
      setOwner(laptop, 'max');
      const stays = here > there;
      expect([copyIsCurrent(laptop, listed), giveUp('den', NOW, ownerWrite(laptop))]).toEqual([stays, stays]);
      Y.applyUpdate(laptop, Y.encodeStateAsUpdate(desktop));
      const word = myModule(getIdentityPub(), 'den', NOW);
      expect([laptop.getMap('roomInfo').get('owner'), word]).toMatchObject(stays ? ['max', { is: 'gone', by: ownerWrite(laptop) }] : ['me', { is: 'own', by: ownerWrite(laptop) }]);
    }
  });

  it('is enough for a computer that knows nothing else of the module to hand it over', () => {
    const laptop = new Y.Doc();
    setOwner(laptop, 'me');
    const desktop = copyOf(laptop);
    [laptop.clientID, desktop.clientID] = [5, 9];
    setOwner(laptop, 'max');
    for (const who of ['kim', 'me']) setOwner(desktop, who);
    // Two changes of owner that did not hear of each other came together, and it is
    // theirs. The desktop knew one of them, then both, and says so on the list.
    at = 'desktop';
    for (const room of [copyOf(desktop), laptop]) {
      Y.applyUpdate(room, Y.encodeStateAsUpdate(desktop));
      sayOfModule(getIdentityPub(), said(room, 'own'), NOW);
    }
    const tablet = copyOf(laptop);
    setOwner(tablet, 'kim');
    at = 'tablet';
    importRecoveryKey(key(1));
    expect(giveUp('den', NOW, ownerWrite(tablet))).toBe(true);
    expect(over('desktop', 'tablet')).toEqual([]);
    expect(over('tablet', 'desktop')).toEqual([]);
    for (const computer of ['desktop', 'tablet']) {
      at = computer;
      expect(myModule(getIdentityPub(), 'den', NOW)).toMatchObject({ is: 'gone', by: ownerWrite(tablet) });
    }
  });

  it('counts where nobody looked in the room, but for one that was taken apart', () => {
    const doc = new Y.Doc();
    expect(ownerWrite(doc)).toBeUndefined();
    setOwner(doc, 'me');
    expect(copyIsCurrent(doc, null)).toBe(true);
    expect((['own', 'building', 'gone'] as const).map((is) => copyIsCurrent(doc, own('den', { is })))).toEqual([true, true, false]);
  });

  it('stays from before, whatever else this computer says of the module', () => {
    const laptop = new Y.Doc();
    setOwner(laptop, 'kim');
    const desktop = copyOf(laptop);
    setOwner(desktop, 'me');
    // Handed over on the desktop. The laptop hears of it, and goes in: it keeps the
    // room from now on, and that is what its list says.
    hearOfModules(getIdentityPub(), [said(desktop, 'own')], NOW);
    expect(sayOfModule(getIdentityPub(), own('den', { nodes: [nodeId(2), nodeId(1)] }), NOW + 5)).toBe(true);
    const listed = myModule(getIdentityPub(), 'den', NOW);
    expect(listed).toMatchObject({ nodes: [nodeId(2), nodeId(1)], by: ownerWrite(desktop) });
    expect([copyIsCurrent(laptop, listed), theirsByList(laptop, listed)]).toEqual([false, true]);
  });

  const [mine, kims] = ['0000000000a', '0000000000a0000000000b'];

  it('leaves the deed where the list has it as theirs by the same write: that copy can\'t tell whose key the owner has', () => {
    upsertDeed(deedOf('den'));
    hearOfModules(getIdentityPub(), [own('den', { by: mine })], NOW);
    expect([giveUp('den', NOW + 5, mine), myDeeds().map((d) => d.roomId)]).toEqual([false, ['den']]);
    expect([giveUp('den', NOW + 5, kims), myDeeds()]).toEqual([true, []]);
    // One that came back on file by itself goes again, with no news in that.
    upsertDeed(deedOf('den'));
    expect([giveUp('den', NOW + 9, kims), myDeeds()]).toEqual([false, []]);
  });

  it('is told by an entry on either way out of the player\'s hands', () => {
    upsertDeed(deedOf('den'));
    giveUp('den', NOW, mine);
    expect(myModule(getIdentityPub(), 'den', NOW)).toEqual({ roomId: 'den', at: NOW, is: 'gone', name: '', by: mine });
    giveUp('shed', NOW);
    expect(myModule(getIdentityPub(), 'shed', NOW)).toEqual({ roomId: 'shed', at: NOW, is: 'gone', name: '' });
  });
});

describe('the way in by the list', () => {
  it('is a pass to the module, by the computers that keep it', () => {
    hearOfModules(getIdentityPub(), [own('den', { nodes: [nodeId(1), nodeId(2)] }), own('shed', { key: undefined })], NOW);
    const pass = JSON.parse(atob(listedSeed('den', NOW)!));
    expect([pass.roomId, pass.roomKeyB64]).toEqual(['den', key(9)]);
    expect(collectMemberHints(pass).map((h) => h.irohNodeId)).toEqual([nodeId(1), nodeId(2)]);
    expect([listedSeed('shed', NOW), listedSeed('attic', NOW)]).toEqual([null, null]);
  });

  it('adds those computers to a door\'s pass, which names only the one that made the module', () => {
    hearOfModules(getIdentityPub(), [own('den', { nodes: [nodeId(2), nodeId(1)] })], NOW);
    const door = { v: 2, roomId: 'den', roomKeyB64: key(9), wtUrl: 'https://127.0.0.1:1', certHashesB64: ['h'], memberHints: [{ irohNodeId: nodeId(1), irohRelayUrls: ['https://relay.example/'] }] };
    const both = withListedRoutes(door as never, NOW);
    expect(both).toMatchObject({ roomKeyB64: key(9), wtUrl: 'https://127.0.0.1:1' });
    expect(collectMemberHints(both).map((h) => [h.irohNodeId, h.irohRelayUrls?.length ?? 0])).toEqual([[nodeId(1), 1], [nodeId(2), 0]]);
    const elsewhere = { ...door, roomId: 'attic' };
    expect(withListedRoutes(elsewhere as never, NOW)).toBe(elsewhere);
  });
});

describe('the modules in the game (main.ts)', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const bodyOf = (from: string, to = '\n}\n'): string => {
    const start = main.indexOf(from);
    expect(start, from).toBeGreaterThan(0);
    return main.slice(start, main.indexOf(to, start));
  };

  it('says a module is theirs no longer only by what was done here, never because this computer does not have it', () => {
    // The room names another owner; a hand-over from afar; a build that never
    // began; what the robots took apart.
    expect(main.match(/\bgiveUpModule\(/g)).toHaveLength(5); // …and the function
    expect(main.match(/\bgiveUp\(/g)).toHaveLength(1);
    expect(bodyOf('world.dockingSystem?.onForgetModule((roomId) => {', '});')).toContain('giveUpModule(roomId);');
    // …the moment it is off the station, by a computer that had not heard of it too.
    const apart = bodyOf('world.dockingSystem?.onTakenApart((roomId) => {', '});');
    expect(apart).toContain('giveUpModule(roomId);');
    expect(apart).toContain('removePass(roomId);');
    expect(main).toContain('learnModules(news, { forgetMinted, file: fileListed, unfile: removePass });');
    expect(bodyOf('function giveUpModule(')).toContain('if (giveUp(roomId, Date.now(), by)) moduleExchange.soon();');
    expect(bodyOf('const moduleExchange = createListExchange(MODULES, {', '\n});\n')).toContain('notice: () => listWhatIsHere(moduleWay, Date.now()),');
  });

  it('lets a copy of the room that may be from before another computer\'s word decide nothing', () => {
    const sync = bodyOf('function syncDeedsLedgerFromCurrentRoom(');
    expect(sync).toContain('const current = copyIsCurrent(yjsSync.doc, listed);');
    const waits = sync.indexOf('if (!current && mine !== (listed?.is !== "gone")) return;');
    expect(waits).toBeGreaterThan(0);
    // Its own word names the write it goes by, and an older copy the one the list has.
    expect(sync).toContain('const by = current ? ownerWrite(yjsSync.doc) : listed?.by;');
    // One that is off the list already is asked too: it may have changed hands since.
    expect(sync).toContain('if (listed || myDeeds().some((d) => d.roomId === roomId)) giveUpModule(roomId, by);');
    expect(sync).toContain('giveUpModule(roomId, by);');
    expect(sync).toContain('listModule({ ...moduleOf(deed), ...way, by });');
    // A hand-over from afar.
    expect(main).toMatch(/by = ownerWrite\(doc\);[^]{0,900}giveUpModule\(moduleId, by\);/);
    // The room the player is in is asked at once when word of it comes.
    expect(main).toContain('if (news.some((one) => one.now.roomId === activeBootstrap?.roomId && changedHands(one))) syncDeedsLedgerFromCurrentRoom();');
    expect(sync.indexOf('giveUpModule(')).toBeGreaterThan(waits);
    expect(sync.indexOf('upsertDeed(')).toBeGreaterThan(waits);
  });

  it('takes no module off where its deed can\'t be read: nobody that this game can tell is not somebody else', () => {
    // A newer game wrote on in the deed, or somebody took it out of the room.
    const sync = bodyOf('function syncDeedsLedgerFromCurrentRoom(');
    const untold = sync.indexOf('if (deedOwnerHere() === null) {');
    expect(untold).toBeGreaterThan(0);
    expect(sync.slice(untold, sync.indexOf('\n  }\n', untold))).toMatch(
      /if \(current && listed\?\.is !== "gone" && roomStateArrivedNow\(\)\) beginDeed\(yjsSync\.doc, roomId, activeBootstrap\?\.roomKeyB64\);\s+return;$/,
    );
    for (const decides of ['if (!current && mine', 'giveUpModule(', 'upsertDeed(']) expect(sync.indexOf(decides)).toBeGreaterThan(untold);
    const files = bodyOf('function categorizeRoom(');
    const byList = files.indexOf('if (signed && !ownerPub) return mine.has(roomId) ? "mine" : "visited";');
    expect(byList).toBeGreaterThan(0);
    expect(files.indexOf('const isMine = ')).toBeGreaterThan(byList);
  });

  it('is asked first once the passes are there: one that is theirs goes into MY ROOMS by it', () => {
    const join = bodyOf('async function joinRoomAtEpoch(');
    const asked = join.indexOf('\n  syncDeedsLedgerFromCurrentRoom();');
    for (const before of ['initRoomPasses({', 'setActivePassRoom(boot.roomId);']) {
      expect(join.indexOf(before)).toBeGreaterThan(0);
      expect(asked).toBeGreaterThan(join.indexOf(before));
    }
  });

  it('files a module that changed hands on another computer by the list, whatever the copy here says', () => {
    const files = bodyOf('function categorizeRoom(');
    expect(files).toContain('if (isMine !== mine.has(roomId)) {');
    expect(files).toContain('const doc = roomId === activeBootstrap?.roomId ? yjsSync?.doc : passDoc(roomId);');
    const byList = files.indexOf('const listed = doc && theirsByList(doc, myModule(getIdentityPub(), roomId, Date.now()));');
    expect(byList).toBeGreaterThan(0);
    expect(files).toContain('if (listed !== undefined) return listed ? "mine" : "visited";');
    for (const byCopy of ['return "mine";', 'return "friend";']) expect(files.indexOf(byCopy)).toBeGreaterThan(byList);
  });

  it('puts a module into MY ROOMS as it becomes theirs, here as on their other computers, and once', () => {
    const [building, theirs, keyless] = [own('den', { is: 'building' }), own('den'), own('den', { key: undefined })];
    expect([null, building, keyless, { ...theirs, is: 'gone' as const }].map((before) => becameTheirs(theirs, before))).toEqual([true, true, true, true]);
    expect([becameTheirs(theirs, theirs), becameTheirs(keyless, null), becameTheirs(building, null)]).toEqual([false, false, false]);
    // Walked into first on this computer, or handed over to them in here: no pass
    // leads to it yet, and the node that made it is another one's.
    const list = bodyOf('function listModule(');
    expect(list.indexOf('const before = myModule(')).toBeLessThan(list.indexOf('sayOfModule('));
    expect(list).toContain('if (now && becameTheirs(now, before)) fileListed(now, true);');
    expect(bodyOf('function fileInMyRooms(')).toContain('!roomHostedHere(roomId) && passSeed(roomId) === null');
    // It goes by its deed there, whatever an older copy of it on this computer says.
    const rooms = bodyOf('function renderPassesList(');
    expect(rooms).toContain('const called = new Map(deeds.map((d) => [d.roomId, givenName(d.roomId, d.name)]));');
    expect(rooms).toContain('name: liveRoomName(p.roomId, called.get(p.roomId) || p.name || p.roomId),');
  });

  it('puts a module on the list as its robots begin, with what was picked for it and the way in', () => {
    const mint = bodyOf('const provisionModuleSeed = ', '\n  };\n');
    expect(mint.indexOf('addToLedger(roomId, minted.link);')).toBeLessThan(mint.indexOf('listModule('));
    expect(mint).toMatch(/if \(birthWall\) \{\s+keepMint\(roomId, born\);[^\n]*\s+(?:\/\/[^\n]*\s+)*listModule\(\{ \.\.\.moduleBuilding\(roomId, born\), \.\.\.moduleWay\(roomId\) \}\);/);
    expect(mint).toContain('pub: getIdentityPub(),');
  });

  it('writes the first visit to a module as one, and any other room under the page\'s own number', () => {
    const join = bodyOf('async function joinRoomAtEpoch(');
    expect(join).toContain('let firstVisit = mintedHere ? firstVisitWriter(Date.now()) : null;');
    expect(join).toMatch(/if \(firstVisit === null\) write\(\);\s+else asWriter\(sync\.doc, firstVisit, write\);/);
    expect(join).toContain('if (claimRoomDefaults && !roomMap.has("owner")) asOwner(claimDefaults);');
    expect(join).toContain('return sync.whenServerSynced.then(() => asOwner(seedDefaults));');
    expect(join).toContain('if (claimRoomDefaults) void furnish();');
  });

  it('asks whether it is a first visit once the join waits for nothing more', () => {
    // Word of the first visit on another computer may come in on the way to the
    // door, and while the node is asked: the module gets no lobby on top then.
    const swap = bodyOf('async function performRoomSwap(');
    expect(swap).toContain('await joinRoom(target, /* claimRoomDefaults */ () => mintedRoomIds.has(target.roomId));');
    expect(swap).toContain('if (mintedRoomIds.delete(target.roomId)) dropMint(target.roomId);');
    expect(bodyOf('function forgetMinted(')).toContain('mintedRoomIds.delete(roomId);');
    const join = bodyOf('async function joinRoomAtEpoch(');
    const asked = join.indexOf('\n  const claimRoomDefaults = claimsDefaults();');
    expect(asked).toBeGreaterThan(0);
    const waits = /\n {2}(?:[^\s/][^\n]*)?\bawait /; // in the join itself, not in what it leaves running
    expect(join.slice(0, asked)).toMatch(waits);
    expect(join.slice(asked)).not.toMatch(waits);
    expect(join.match(/claimsDefaults\(\)/g)).toHaveLength(1);
  });

  it('makes the first visit up where the list came in after the player did', () => {
    // Behind the curtain, before the walk in goes by the module's doors.
    const swap = bodyOf('async function performRoomSwap(');
    const opened = swap.indexOf('await awaitInitialRoomState(SYNC_GATE_MS);');
    expect(swap.slice(opened)).toMatch(/^[^\n]+\n(?:\s+\/\/[^\n]*\n)*\s+await furnishHere\(\);/);
    expect(swap.indexOf('choreography.beforeArrive?.();')).toBeGreaterThan(opened);
    // In the module already: as the list comes in, and at a start straight into it.
    expect(bodyOf('const moduleExchange = createListExchange(MODULES, {', '\n});\n')).toMatch(/learnModules\(news, [^]*void furnishAroundPlayer\(\);/);
    expect(bodyOf('function noteEntered(')).toMatch(/\{\s+void furnishAroundPlayer\(\);/); // whatever the room lacks
    // …and where this computer's own node was slow to answer.
    expect(bodyOf('for (const synced of [sync.whenServerSynced, sync.whenLinkedSynced]) {', '\n  }\n')).toContain('void furnishAroundPlayer();');
    const around = bodyOf('async function furnishAroundPlayer(');
    const steps = ['if (!pickedForHere() || ', 'while (transitInProgress || ', 'if (!pickedForHere()) return;', 'holdTransit()', 'transitFadeTo(true)', 'await furnishHere()', 'world.wakeAtVat()', 'transitFadeTo(false)', 'if (furnished) noteEntered();'].map((step) => around.indexOf(step));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  it('makes it up once, in that room, and where nobody owns it', () => {
    const join = bodyOf('async function joinRoomAtEpoch(');
    const late = join.slice(join.indexOf('visitAsMaker = async (pick) => {'));
    expect(late).toMatch(/^[^\n]+\n\s+if \(yjsSync !== sync \|\| roomMap\.has\("owner"\)\) return false;\s+mintedHere = pick;\s+firstVisit = firstVisitWriter\(Date\.now\(\)\);\s+asOwner\(claimDefaults\);\s+await furnish\(\);\s+return true;/);
    const picked = bodyOf('function pickedForHere(');
    expect(picked).toContain('if (!yjsSync?.serverSynced || yjsSync.doc.getMap("roomInfo").has("owner")) return null;');
    expect(picked).toContain('return keptMint(yjsSync.roomId);');
    expect(bodyOf('async function furnishHere(')).toMatch(/!\(await visitAsMaker\(pick\)\)\) return false;\s+forgetMinted\(roomId\);/);
    // The way in from the other side keeps the name of the module's own door.
    expect(join).toMatch(/hangBirthDoor\([^]*?if \(fix\.targetRoomId === boot\.roomId\) pendingFarDoorFixes\.delete\(key\);/);
  });

  it('furnishes a new module once, on whichever computer it is entered first', () => {
    const join = bodyOf('async function joinRoomAtEpoch(');
    // What was picked for it is read as the join begins: word of a first visit on
    // another computer takes it off file, maybe before the furniture is due.
    expect(join.match(/mintedRoomTemplates\.get\(boot\.roomId\)/g)).toHaveLength(1);
    expect(join.indexOf('let mintedHere = mintedRoomTemplates.get(boot.roomId);')).toBeLessThan(join.indexOf('const claimDefaults = '));
    // One that somebody has been in gets nothing more, and no lobby on top.
    const visited = join.indexOf('if (mintedHere && (!ownsRoom || furnitureDocSize() > 0)) return;');
    expect(visited).toBeGreaterThan(join.indexOf('seedDoorLayoutEmpty();\n        else seedDoorLayoutDefaults();'));
    for (const lobby of ['seedRoomTemplate(', 'seedFurnitureDefaults(', 'migrateDefaultLayout(', 'id: "lobby-chandelier"']) {
      expect(join.indexOf(lobby)).toBeGreaterThan(visited);
    }
  });

  it('takes a start straight into a module of theirs for a visit, and one still to be furnished for none', () => {
    const here = bodyOf('async function listRoomHere(');
    const visited = here.indexOf('if (!mintedRoomIds.has(deed.roomId) && keptMint(deed.roomId)) forgetMinted(deed.roomId);');
    expect(visited).toBeGreaterThan(here.indexOf('if (deed) {'));
    expect(visited).toBeLessThan(here.indexOf('listModule('));
    // The title looks for it on the other computer: it never was on this one.
    expect(bodyOf('function mountReturningTitle(')).toContain('here: roomHostedHere(to.roomId) && !keptMint(to.roomId),');
  });

  it('goes through a door by every computer that keeps the module', () => {
    // …and by the pass their ACCESS list holds for it, whose contact card a door's address does not carry: the node would drop the
    // knock that the pass asked for (chia_rooms.rs may_use_cards), or write it under a key its reader does not look under. An address with
    // the room's own key keeps it against another: a guest's pass may hold one of their own making (keepsRoomKey).
    expect(bodyOf('async function performRoomSwap(')).toContain('const held = decodeBootstrapInput(passSeed(imported.roomId) ?? "");\n    const joined = held ? (keepsRoomKey(imported.roomId, imported.roomKeyB64, held.roomKeyB64) ? withPassRoutes : withPassCards)(imported, held) : imported;\n    const target = await resolveBridgeBootstrap(withListedRoutes(joined, Date.now()));');
  });

  it('asks for a room by its own key, whatever a door brings', () => {
    // A computer without it at hand may have made that one up, and what goes by a room's key is not found by it.
    const best = bodyOf('function roomKeyFor(');
    // Known here: the welcome room's ships with the game, and this computer keeps those of its own room and of the modules it made.
    expect(best).toContain([
      'const known =',
      '    roomId === DEFAULT_STATION.welcomeRoomId',
      '      ? keyIn(DEFAULT_STATION.welcomeRoomLink)',
      '      : roomId === getDefaultRoomId()',
      '        ? keptRoomKey(roomId)',
      '        : byMaker',
      '          ? keyIn(moduleLedger().find((e) => e.roomId === roomId)?.seed)',
      '          : undefined;',
      '  if (known) return known;',
    ].join('\n'));
    expect(best).not.toContain('getOrCreateRoomKeyB64('); // looked up: where nothing can be kept, each asking would make another
    expect(bodyOf('function keptRoomKey(')).toContain('return localStorage.getItem(`${ROOM_KEY_STORAGE_PREFIX}${roomId}`) ?? undefined;');
    // Of any other: one at hand that is proven to be the room's own, and else the one that the way in brings. Their list has the keys of
    // the player's modules alone.
    expect(best).toContain('const session = activeBootstrap?.roomId === roomId ? activeBootstrap.roomKeyB64 : undefined;');
    expect(best).toContain('const [listed, held, cameBy] = [listedSeed(roomId, Date.now()), passSeed(roomId), cameBySeed(roomId)].map(keyIn);');
    expect(best).toContain('const atHand = [listed, made, ...(withCards ? [] : [session, held, cameBy])];');
    // The ledger lets go of a module that was first entered on another computer (learnModules): the key it was made with is kept, and proven by
    // the module's id. Beside an invite's cards neither counts once the module is somebody else's: whoever made it may have sold it since.
    expect(best).toContain('const made = byMaker ? keptRoomKey(roomId) : undefined;');
    expect(best).toContain('const byMaker = !withCards || hasDeedHere(roomId);');
    expect(best).toContain('return provenKey(roomId, atHand, hasStoredIdentity() ? getIdentityPub() : "") ?? offered;');
    // An invite's contact cards are good for its own key: whoever made it reads the knocks written under that one alone.
    const pass = bodyOf('function byRoomKey(');
    expect(pass).toContain('withCards = collectMemberHints(pass).some((h) => h.nodeCard)');
    expect(pass).toContain('const key = roomKeyFor(pass.roomId, pass.roomKeyB64, withCards);\n  return key && key !== pass.roomKeyB64 ? { ...pass, roomKeyB64: key } : pass;');
    // Every way in by a pass or a door goes through here, also while no node answers yet.
    const wayIn = bodyOf('async function resolveBridgeBootstrap(');
    expect(wayIn).toContain('const imported = byRoomKey(given);\n  if (!localBoot) {\n    return imported;');
    // …and a pass without a key gets none of another room's.
    expect(wayIn).toContain('roomKeyB64:\n      imported.roomKeyB64 ||\n      (localBoot.roomId === roomId ? localBoot.roomKeyB64 : undefined) ||');
    // And so do the ways in that are written down: in a backup, in a door, which leaves the cards out, and in the player's list.
    expect(bodyOf('async function homePassNow(')).toContain('const held = onFile && byRoomKey(onFile);');
    expect(bodyOf('function doorAddress(')).toContain('const address = byRoomKey(pass, false);\n  return address === pass ? seed : passLink(address);');
    expect(bodyOf('async function listRoomHere(')).toContain('key: roomKeyFor(deed.roomId, here.pass.roomKeyB64),');
    // The list goes to all of the player's computers: a key is made up for it on the one that keeps the module, and nowhere else.
    expect(bodyOf('function moduleWay(')).toContain('key: roomKeyFor(roomId, held?.roomKeyB64) ?? (here ? getOrCreateRoomKeyB64(roomId) : undefined),');
  });

  it('writes no key that it made up into a door', () => {
    // The room the player stands in has its key in the session; of the others only this computer's own is made a link to. Before all of
    // them: one entered through another player's computer, which reads the door, and is told no better key than the pass on file has.
    const own = bodyOf('async function resolveOwnRoomAddress(');
    const steps = ['if (activeBootstrap?.roomId === roomId && !sessionOnOwnNode(activeBootstrap.wtUrl)) return heldSeed(roomId);', 'const known = heldSeed(roomId);\n  if (known) return doorAddress(known);', 'if (activeBootstrap?.roomId === roomId) {', 'await mintBootstrapLink()', 'if (link && boot?.roomId === roomId) return doorAddress(link);', 'if (roomHostedHere(roomId)) return (await mintBootstrapLink(undefined, roomId)).link ?? null;', 'const way = cameBySeed(roomId) ?? listedSeed(roomId, Date.now());\n  return way && doorAddress(way);'].map((step) => own.indexOf(step));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(own.match(/mintBootstrapLink\(undefined, /g)).toHaveLength(1);
    // Through a door: asked for while the session is still that of the room the player leaves.
    const walk = bodyOf('async function transitTo(');
    expect(walk.indexOf('await resolveOwnRoomAddress(depRoomId)')).toBeGreaterThan(0);
    expect(walk.indexOf('await resolveOwnRoomAddress(depRoomId)')).toBeLessThan(walk.indexOf('await performRoomSwap('));
    // A DOCK is taken back after the player has left the room: by the address it went out with.
    expect(bodyOf('async function farDockWrite(')).toContain('const address = (roomId !== activeBootstrap?.roomId && dockedFrom.get(roomId)) || (await resolveOwnRoomAddress(roomId));\n  if (!address) return { ok: false, reason: "no-address" };\n  dockedFrom.set(roomId, address);');
  });

  it('shows the player\'s own deeds alone, wherever it shows any', () => {
    // What is left of the ledger as a whole: a module was made here at all, the
    // home's own look at whose they are, a name for a room, and the change of player.
    expect(main.match(/\bdeedsLedger\(\)/g)).toHaveLength(4);
    expect(main.match(/\bmyDeeds\(\)/g)!.length).toBeGreaterThan(5);
  });
});
