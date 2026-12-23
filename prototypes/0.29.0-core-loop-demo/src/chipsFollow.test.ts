/**
 * 🎰🖥️ The player's chips come to whichever of their computers they play at:
 * all that the room has for them, once, and with a key or a click only.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.stubGlobal('window', { location: { search: '' } });

const TABLE = 'roulette-1';
const [DESKTOP, LAPTOP, KIM] = ['player-at-the-desktop', 'player-at-the-laptop', 'player-Kim'];

/** The game on one computer, with the room `doc` open in it. */
async function computer(me: string, doc = new Y.Doc()) {
  vi.resetModules();
  const casino = await import('./casinoDoc');
  const croupier = await import('./croupier');
  const { createChipsFollow } = await import('./chipsFollow');
  const state = { others: [DESKTOP, LAPTOP].filter((id) => id !== me), room: 'live' as 'live' | 'copy' | null, asked: 0, now: 0 };
  const came: number[] = [];
  const follow = createChipsFollow({
    me: () => me,
    others: () => state.others,
    room: () => { state.asked++; return state.room; },
    came: (chips) => came.push(chips),
    now: () => state.now,
  });
  casino.bindCasinoDoc(doc);
  follow.look();
  return { casino, croupier, follow, state, came, doc, has: (): number[] => [DESKTOP, LAPTOP].map(casino.readChips) };
}
type Computer = Awaited<ReturnType<typeof computer>>;

/** Both are in the room, or somebody is who keeps it. */
function meet(...computers: Computer[]): void {
  for (const a of computers) for (const b of computers) Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)));
}

let desktop: Computer;
let laptop: Computer;
beforeEach(async () => {
  [desktop, laptop] = [await computer(DESKTOP), await computer(LAPTOP)];
});

describe('the player\'s chips', () => {
  it('are at the computer they play at, with the first click there, and go back with them', () => {
    desktop.casino.buyInChips(DESKTOP, 500);
    desktop.casino.buyInChips(KIM, 40);
    meet(desktop, laptop);
    expect(laptop.has()).toEqual([500, 0]);
    laptop.follow.used();
    expect([laptop.has(), laptop.came]).toEqual([[0, 500], [500]]);
    laptop.follow.used();
    laptop.casino.spendChips(LAPTOP, 100);
    meet(desktop, laptop);
    desktop.follow.used();
    meet(desktop, laptop);
    expect([desktop.has(), laptop.has(), desktop.came, laptop.came]).toEqual([[400, 0], [400, 0], [400], [500]]);
    // Nobody else's come along, and the cage has sold as many as before.
    expect(laptop.casino.readChips(KIM)).toBe(40);
    expect(laptop.casino.readCageLedger()).toMatchObject({ issued: 540, cashed: 0 });
  });

  it('stay where they are while nobody presses a key: two computers left on do not take them from each other', () => {
    desktop.casino.buyInChips(DESKTOP, 500);
    for (let i = 0; i < 3; i++) meet(desktop, laptop);
    expect(laptop.has()).toEqual([500, 0]);
  });

  it('are looked for no more until the room counts others for them', () => {
    laptop.follow.used();
    expect(laptop.state.asked).toBe(1);
    laptop.follow.used();
    laptop.casino.buyInChips(LAPTOP, 5);
    laptop.follow.used();
    expect(laptop.state.asked).toBe(1);
    desktop.casino.buyInChips(DESKTOP, 5);
    meet(desktop, laptop);
    laptop.follow.used();
    expect([laptop.state.asked, laptop.came]).toEqual([2, [5]]);
  });

  it('wait until the player is in a room, and count again in the next one', () => {
    desktop.casino.buyInChips(DESKTOP, 500);
    meet(desktop, laptop);
    laptop.state.room = null;
    laptop.follow.used();
    expect(laptop.came).toEqual([]);
    laptop.state.room = 'live';
    laptop.follow.used();
    // Another room, where they have not been at this computer.
    const doc = new Y.Doc();
    desktop.casino.bindCasinoDoc(doc);
    desktop.casino.buyInChips(DESKTOP, 30);
    laptop.casino.bindCasinoDoc(doc);
    laptop.follow.used();
    expect([laptop.has(), laptop.came]).toEqual([[0, 30], [500, 30]]);
  });

  it('come once it is known which computers are theirs', () => {
    desktop.casino.buyInChips(DESKTOP, 500);
    meet(desktop, laptop);
    // As the list comes in, after the first clicks in the room.
    laptop.state.others = [];
    laptop.follow.used();
    expect(laptop.came).toEqual([]);
    laptop.state.others = [DESKTOP];
    laptop.follow.look();
    laptop.follow.used();
    expect(laptop.came).toEqual([500]);
  });

  it('come from a copy of the room once nothing came in for a while, and nobody else answers', () => {
    const at = (now: number): number[] => {
      laptop.state.now = now;
      laptop.follow.used();
      return laptop.came;
    };
    desktop.casino.buyInChips(DESKTOP, 500);
    laptop.state.room = 'copy';
    laptop.state.now = 1_000;
    laptop.follow.look();
    expect([at(5_000), laptop.has()]).toEqual([[], [0, 0]]);
    meet(desktop, laptop);
    expect(at(12_999)).toEqual([]);
    expect(at(13_000)).toEqual([500]);
    // The next room is another matter.
    const next = new Y.Doc();
    desktop.casino.bindCasinoDoc(next);
    desktop.casino.creditChips(DESKTOP, 7);
    laptop.state.now = 60_000;
    laptop.casino.bindCasinoDoc(next);
    expect(at(67_999)).toEqual([500]);
    expect(at(68_000)).toEqual([500, 7]);
  });

  it('leave those on a felt there until the round is over', () => {
    desktop.casino.buyInChips(DESKTOP, 100);
    desktop.croupier.openBetting(TABLE, 1);
    desktop.casino.writeMyBets(TABLE, DESKTOP, 1, [{ type: 'red', amount: 10 }]);
    meet(desktop, laptop);
    laptop.follow.used();
    expect([laptop.has(), laptop.came]).toEqual([[0, 90], [90]]);
    // The table closes, and gives back what lies on it.
    desktop.croupier.closeTable(TABLE, 'local');
    meet(desktop, laptop);
    expect(laptop.has()).toEqual([10, 90]);
    laptop.follow.used();
    expect([laptop.has(), laptop.came]).toEqual([[0, 100], [90, 10]]);
  });

  it('are all there again after both computers spent the same ones apart from each other', () => {
    desktop.casino.buyInChips(DESKTOP, 500);
    meet(desktop, laptop);
    desktop.casino.spendChips(DESKTOP, 400);
    laptop.follow.used();
    laptop.casino.spendChips(LAPTOP, 50);
    expect(laptop.has()).toEqual([0, 450]);
    meet(desktop, laptop);
    laptop.follow.used();
    meet(desktop, laptop);
    expect([laptop.has(), desktop.has(), laptop.came]).toEqual([[0, 50], [0, 50], [500]]);
    // Nothing is owed any more: what the desktop wins next is all theirs.
    desktop.casino.creditChips(DESKTOP, 5);
    expect(desktop.has()).toEqual([5, 50]);
  });

  it('bring the slot machines along that play with them, or are run by them, and no others', () => {
    desktop.casino.writeSlotFundingConfig('slot-1', { mode: 'owner', ownerId: DESKTOP });
    desktop.casino.writeSlotFundingConfig('slot-2', { mode: 'machine', ownerId: DESKTOP });
    desktop.casino.writeSlotFundingConfig('slot-3', { mode: 'owner', ownerId: KIM });
    meet(desktop, laptop);
    desktop.follow.used();
    laptop.follow.used(); // with no chips at all
    expect(['slot-1', 'slot-2', 'slot-3'].map(laptop.casino.readSlotFundingConfig)).toEqual([
      { mode: 'owner', ownerId: LAPTOP }, { mode: 'machine', ownerId: LAPTOP }, { mode: 'owner', ownerId: KIM },
    ]);
    // …and back again, with the first click there after that.
    meet(desktop, laptop);
    desktop.follow.used();
    expect(['slot-1', 'slot-2', 'slot-3'].map((id) => desktop.casino.readSlotFundingConfig(id)?.ownerId)).toEqual([DESKTOP, DESKTOP, KIM]);
    expect([laptop.came, desktop.came]).toEqual([[], []]);
  });

  it('wait for the whole of an update that came in part', () => {
    desktop.casino.buyInChips(DESKTOP, 500);
    meet(desktop, laptop);
    const parts: Uint8Array[] = [];
    desktop.doc.on('update', (update: Uint8Array) => parts.push(update));
    desktop.casino.buyInChips(DESKTOP, 20);
    desktop.casino.buyInChips(DESKTOP, 3);
    Y.applyUpdate(laptop.doc, parts[1]);
    laptop.follow.used();
    expect(laptop.came).toEqual([]);
    Y.applyUpdate(laptop.doc, parts[0]);
    laptop.follow.used();
    expect(laptop.came).toEqual([523]);
    // The same where the part that is missing is of somebody else's chips.
    desktop.casino.creditChips(DESKTOP, 9);
    desktop.casino.buyInChips(KIM, 1);
    desktop.casino.buyInChips(KIM, 2);
    for (const i of [2, 4]) Y.applyUpdate(laptop.doc, parts[i]);
    laptop.follow.used();
    Y.applyUpdate(laptop.doc, parts[3]);
    expect(laptop.came).toEqual([523]);
    laptop.follow.used();
    expect(laptop.came).toEqual([523, 9]);
  });
});

describe('the game', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const bodyOf = (from: string, to: string): string => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));

  it('looks for chips in every room the player comes into, and moves them with a key or a click', () => {
    expect(bodyOf('async function listRoomHere(', '\n}\n')).toContain('\n  chipsFollow.look();');
    expect(bodyOf('const thingsExchange = createListExchange(THINGS, {', '\n});\n')).toContain('\n    chipsFollow.look();');
    expect(bodyOf('const chipsFollow = createChipsFollow({', '\n});\n')).toContain('room: () => (!inRoomNow() || takenOver() ? null : roomStateArrivedNow() ? "live" : "copy"),');
    expect(main).toMatch(/for \(const kind of \["keydown", "pointerdown"\]\) \{\s+window\.addEventListener\(kind, chipsFollow\.used, \{ capture: true, passive: true \}\);/);
  });
});
