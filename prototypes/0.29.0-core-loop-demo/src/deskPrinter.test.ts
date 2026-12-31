/**
 * 🖨 The computer desk's printer: where it goes on the desk and in the drawer (deskItems.ts), what it does as it prints (deskPrinterBuild.ts), and that
 * the room is told of it (deskGearDoc.ts).
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindDeskGearDoc, deskPrintKey, readDeskPlaces, readPrinting, resetDeskGearForTest, setDeskPlace, stopPrinting, tellPrinting } from './deskGearDoc';
import { DEFAULT_PLACES, ITEM_SHAPE, deskPress, spotFree } from './deskItems';
import { LINES, LINE_S, buildDeskPrinter, printAt } from './deskPrinterBuild';

const DESK = 'desk-1';
let doc: Y.Doc;
beforeEach(() => {
  resetDeskGearForTest();
  doc = new Y.Doc();
  bindDeskGearDoc(doc);
});

it('waits in the drawer of every desk, and there is room for it on a new one', () => {
  expect([readDeskPlaces(DESK).printer, spotFree('printer', -0.62, -0.2, DEFAULT_PLACES), spotFree('printer', 0.05, -0.14, DEFAULT_PLACES)]).toEqual([{ at: 'drawer' }, true, false]);
  expect([deskPress(null, { what: 'item', item: 'printer' }, DEFAULT_PLACES), deskPress('printer', { what: 'drawer' }, DEFAULT_PLACES)]).toEqual([{ act: 'take', item: 'printer' }, { act: 'put-away', item: 'printer', to: 'drawer' }]);
  expect([setDeskPlace(DESK, 'printer', { at: 'desk', x: -0.62, z: -0.2 }), readDeskPlaces(DESK).printer]).toEqual([null, { at: 'desk', x: -0.62, z: -0.2 }]);
});

describe('what the room is told of it', () => {
  it('is what it prints, till that is over or was stopped', () => {
    expect(readPrinting(DESK)).toBeNull();
    const t = tellPrinting(DESK, 8000, 2, 1000);
    expect([t, readPrinting(DESK), readPrinting('desk-2')]).toEqual([1000, { t: 1000, ms: 8000, sheets: 2 }, null]);
    // It moves nothing on the desk.
    expect(readDeskPlaces(DESK)).toEqual(DEFAULT_PLACES);
    // Somebody else has begun something on it since.
    tellPrinting(DESK, 5500, 1, 2000);
    stopPrinting(DESK, 1000);
    expect(readPrinting(DESK)?.t).toBe(2000);
    stopPrinting(DESK, 2000);
    expect(readPrinting(DESK)).toBeNull();
  });
  it('is nothing if it makes no sense', () => {
    for (const odd of [7, null, { itemId: 'x', t: 1, ms: 5, sheets: 1 }, { itemId: DESK, t: '1', ms: 5, sheets: 1 }, { itemId: DESK, t: 1, ms: 0, sheets: 1 }, { itemId: DESK, t: 1, ms: 1e9, sheets: 1 }, { itemId: DESK, t: 1, ms: 5, sheets: 0.5 }, { itemId: DESK, t: 1, ms: 5, sheets: 500 }]) {
      doc.getMap('deskGear').set(deskPrintKey(DESK), odd);
      expect(readPrinting(DESK)).toBeNull();
    }
  });
});

describe('as it prints', () => {
  it('the paper comes out line by line, sheet after sheet, and the head goes to and fro', () => {
    expect([printAt(-1, 8000, 2), printAt(8000, 8000, 2), printAt(0, 8000, 2)]).toEqual([null, null, { sheet: 0, out: 0, head: 0 }]);
    const outs = Array.from({ length: 80 }, (_, i) => printAt(i * 100, 8000, 2)!);
    expect([outs[39].sheet, outs[40].sheet, outs[39].out, outs[40].out, outs[20].out]).toEqual([0, 1, (LINES - 1) / LINES, 0, 0.5]);
    for (const { out, head } of outs) expect([Number.isInteger(out * LINES), head >= 0 && head <= 1]).toEqual([true, true]);
    const line = LINE_S * 1000;
    expect([printAt(line * 0.25, 8000, 1)!.head, printAt(line * 1.25, 8000, 1)!.head]).toEqual([expect.closeTo(0.25), expect.closeTo(0.75)]);
  });

  it('is seen on it, and there is nothing in it afterwards', () => {
    const m = (color: number, roughness?: number, metalness?: number, emissive?: number, emissiveIntensity?: number): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });
    const { group, show } = buildDeskPrinter(m as never, 0xe6dcc1, 0xc6bb9d);
    const seen = (): number => { let n = 0; group.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n++; }); return n; };
    const idle = seen();
    show({ out: 0.5, head: 0.3 });
    expect(seen()).toBe(idle + 1);
    show({ out: 0, head: 0.3 });
    expect(seen()).toBe(idle);
    show(null);
    expect(seen()).toBe(idle);
    // It is no bigger than the room that it takes on the desk.
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    const shape = ITEM_SHAPE.printer as { hw: number; hd: number };
    expect([size.x <= 2 * shape.hw + 0.02, size.y < 0.35]).toEqual([true, true]);
  });
});
