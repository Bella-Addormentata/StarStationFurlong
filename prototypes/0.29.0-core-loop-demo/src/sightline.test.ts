/**
 * 🦊👁 #345: four players at the double-wide arcade cabinet. A fox is far
 * wider than the 0.4 m between the cabinet's panels, so its stands are a
 * metre apart (closing up at the panels only where the floor is short), and
 * while you play, a fox across your line of sight to the screens is hidden.
 * And the casino's own layout: no piece of it stands between a player and the
 * table they play at.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FOX_HALF_WIDTH_M, FOX_HEIGHT_M, SIGHT_CLEAR_M, blocksSight } from './sightline';

/** A canvas whose 2-D context draws nothing: the fox's face and the
 *  cabinet's screens paint through one. */
function fakeCanvas() {
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 40 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => undefined;
    },
    set: (target, key, value) => { target[key] = value; return true; },
  });
  return { width: 0, height: 0, style: {}, getContext: () => ctx };
}
vi.stubGlobal('document', { createElement: fakeCanvas });
vi.stubGlobal('window', { location: { search: '' } });
const {
  ARCADE_WIDE_STAND_GAP, CASINO_FURNITURE, FURNITURE_DEFS, arcadeSeatEye, arcadeWidePanels, buildItemGroup, buildStandList, tableStandView,
} = await import('./furniture');
const { VoxelCharacter } = await import('./voxelCharacter');
const { PLAYER_R, playerFitsAt } = await import('./obstacles');
const { standCrowded } = await import('./arcadeStations');

type Xz = { x: number; z: number };

describe('blocksSight', () => {
  // A focus camera's eye and what it looks at: lower than a fox is tall.
  const eye = { x: 0, y: 1.5, z: 2 };
  const anchor = { x: 0, y: 1.3, z: 0 };
  const fox = (x: number, z: number) => ({ x, y: 0, z });
  it('hides a fox on the line, or close enough for its body to reach across it', () => {
    expect(blocksSight(eye, anchor, fox(0, 1))).toBe(true);
    expect(blocksSight(eye, anchor, fox(SIGHT_CLEAR_M - 0.01, 1))).toBe(true);
    expect(blocksSight(eye, anchor, fox(-(SIGHT_CLEAR_M - 0.01), 0.5))).toBe(true);
  });
  it('leaves a fox clear of the line in sight', () => {
    expect(blocksSight(eye, anchor, fox(SIGHT_CLEAR_M + 0.01, 1))).toBe(false);
    expect(blocksSight(eye, anchor, fox(-1.5, 1.9))).toBe(false);
  });
  it('measures behind the eye from the eye, and beyond what it looks at from that', () => {
    // At your shoulder, just behind the camera: its head is in your face.
    expect(blocksSight(eye, anchor, fox(0.3, 2.4))).toBe(true);
    expect(blocksSight(eye, anchor, fox(0, 2 + SIGHT_CLEAR_M + 0.01))).toBe(false);
    // Across the table, beyond its middle: an opponent stays in sight.
    expect(blocksSight(eye, anchor, fox(0, -1.5))).toBe(false);
  });
  it('copes with an eye right over what it looks at', () => {
    expect(blocksSight(anchor, anchor, fox(0.2, 0))).toBe(true);
    expect(blocksSight(anchor, anchor, fox(2, 0))).toBe(false);
  });
  it('lets a camera high above look over foxes below its line, until it comes down to them (#347)', () => {
    // The fly-in starts at the room view, far up over the player at the
    // origin, looking down at them.
    const high = { x: 10, y: 26, z: 10 };
    const player = { x: 0, y: 0.6, z: 0 };
    // Under the line most of the way up it: the camera looks over them.
    expect(blocksSight(high, player, fox(7, 7))).toBe(false);
    expect(blocksSight(high, player, fox(2.5, 2.5))).toBe(false);
    // Right by the player, where the line comes down through a fox's head.
    expect(blocksSight(high, player, fox(0.7, 0.7))).toBe(true);
    // On a top bunk, higher up, the line reaches them further out.
    expect(blocksSight(high, player, { x: 2.5, y: 2.5, z: 2.5 })).toBe(true);
    // Level with the eye, a fox is only in the way if it is on the line.
    expect(blocksSight({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 1.5, z: 0 }, fox(0, 1))).toBe(true);
    expect(blocksSight({ x: 0, y: 4, z: 2 }, { x: 0, y: 4, z: 0 }, fox(0, 1))).toBe(false);
  });
});

describe('the fox the rule is measured for', () => {
  it('is no wider than FOX_HALF_WIDTH_M either side nor taller than FOX_HEIGHT_M, and not much less', () => {
    const rig = new VoxelCharacter(new THREE.Scene());
    rig.masterGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.masterGroup);
    const half = Math.max(-box.min.x, box.max.x);
    expect(half).toBeLessThanOrEqual(FOX_HALF_WIDTH_M);
    expect(half).toBeGreaterThan(FOX_HALF_WIDTH_M - 0.05);
    expect(box.min.y).toBeGreaterThan(-0.05);
    expect(box.max.y).toBeLessThanOrEqual(FOX_HEIGHT_M);
    expect(box.max.y).toBeGreaterThan(FOX_HEIGHT_M - 0.1);
  });
});

/** The double-wide cabinet's stands, at the origin facing +z, on a floor
 *  that is walkable wherever `open` says. */
function wideStands(open: (x: number, z: number) => boolean = () => true, rot: 0 | 1 | 2 | 3 = 0) {
  return buildStandList([{ id: 'wide-1', kind: 'arcade-cabinet-wide', pos: { x: 0, z: 0 }, rot, movable: true }], open);
}

describe("the double-wide cabinet's four stands (#345)", () => {
  it('stand a metre apart a pace back, player 1 on the left, the outer two turned in to the screens', () => {
    const stands = wideStands();
    expect(stands.map((s) => s.id)).toEqual(['wide-1:s0', 'wide-1:s1', 'wide-1:s2', 'wide-1:s3']);
    stands.forEach((s, n) => {
      expect(s.front.x).toBeCloseTo((n - 1.5) * ARCADE_WIDE_STAND_GAP, 6);
      expect(s.front.z).toBeGreaterThan(FURNITURE_DEFS['arcade-cabinet-wide'].footprint!.d / 2 + 0.5);
    });
    // Facing the screens (π, toward −z); player 1 turned toward +x, player 4 toward −x.
    expect(stands[0]!.faceAngle).toBeCloseTo((3 * Math.PI) / 4, 6);
    expect(stands[1]!.faceAngle).toBeCloseTo(Math.PI, 6);
    expect(stands[2]!.faceAngle).toBeCloseTo(Math.PI, 6);
    expect(stands[3]!.faceAngle).toBeCloseTo((-3 * Math.PI) / 4, 6);
  });

  /** The closest two of `stands` are this far apart. */
  const closest = (stands: Array<{ front: Xz }>) => {
    let min = Infinity;
    for (let a = 0; a < stands.length; a++) {
      for (let b = a + 1; b < stands.length; b++) {
        min = Math.min(min, Math.hypot(stands[a]!.front.x - stands[b]!.front.x, stands[a]!.front.z - stands[b]!.front.z));
      }
    }
    return min;
  };

  it('close up together, only as far as the floor makes them, in the same order', () => {
    // A wall just past the cabinet's left end: no room for player 1 a metre
    // out, nor three quarters or half of the way there.
    const stands = wideStands((x) => x > -1.0);
    for (const s of stands) expect(s.front.x).toBeGreaterThan(-1.0);
    expect(stands.map((s) => s.front.x)).toEqual([...stands.map((s) => s.front.x)].sort((a, b) => a - b));
    // Still wider apart than their panels, and evenly: nobody on anybody.
    expect(closest(stands)).toBeGreaterThan(0.5);
    expect(stands[0]!.faceAngle).toBeCloseTo((3 * Math.PI) / 4, 6);
    // Even a little room is used: a quarter of the way out.
    expect(stands[0]!.front.x).toBeLessThan(arcadeWidePanels({ pos: { x: 0, z: 0 }, rot: 0 })[0]!.x);
  });

  it('stand right at their own panels, facing the screens, when that is all the floor has', () => {
    const stands = wideStands((x) => x > -0.7);
    const panels = arcadeWidePanels({ pos: { x: 0, z: 0 }, rot: 0 });
    stands.forEach((s, n) => {
      expect(s.front.x).toBeCloseTo(panels[n]!.x, 6);
      expect(s.front.z).toBeCloseTo(1.05, 6);
      expect(s.faceAngle).toBeCloseTo(Math.PI, 6);
    });
    expect(closest(stands)).toBeGreaterThan(0.39);
  });

  it('go only where a player can stand, their collision radius clear of furniture behind them (#347)', () => {
    // A sofa's back edge 0.3 m behind the spread stands: the walk grid (cell
    // centres against the raw box, as pathfinding bakes it) has z 1.2 free,
    // but collision keeps a player PLAYER_R from the box, 0.08 m short of it.
    const behind = [{ x0: -3, z0: 1.5, x1: 3, z1: 2.5 }];
    const centre = (w: number) => (Math.floor(w / 0.5) + 0.5) * 0.5;
    const grid = (x: number, z: number) =>
      !behind.some((b) => centre(x) > b.x0 && centre(x) < b.x1 && centre(z) > b.z0 && centre(z) < b.z1);
    expect(wideStands(grid).every((s) => !playerFitsAt(s.front.x, s.front.z, behind))).toBe(true);
    const stands = buildStandList(
      [{ id: 'wide-1', kind: 'arcade-cabinet-wide', pos: { x: 0, z: 0 }, rot: 0, movable: true }],
      grid,
      (x, z) => grid(x, z) && playerFitsAt(x, z, behind),
    );
    for (const s of stands) {
      expect(playerFitsAt(s.front.x, s.front.z, behind)).toBe(true);
      expect(s.front.z).toBeLessThanOrEqual(behind[0]!.z0 - PLAYER_R);
    }
    // Closed up only as far as that takes, still wider apart than the panels.
    expect(closest(stands)).toBeGreaterThan(0.5);
  });

  it('are not walked onto when they spread out round a player who played on where they had closed up (#347)', () => {
    // A sofa by the cabinet closed the stands up; player 1 took theirs.
    // Then the sofa went: the stands spread, but player 1 plays on where
    // they stood, right beside player 2's new stand.
    const before = wideStands((x) => x > -0.7);
    const after = wideStands();
    const playing = [before[0]!.front];
    expect(Math.hypot(after[1]!.front.x - playing[0]!.x, after[1]!.front.z - playing[0]!.z)).toBeLessThan(0.3);
    expect(standCrowded(after, after[1]!, playing)).toBe(true);
    // The stands nobody is beside stay open, a metre or more from them.
    for (const s of [after[2]!, after[3]!]) {
      expect(standCrowded(after, s, playing)).toBe(false);
      expect(Math.hypot(s.front.x - playing[0]!.x, s.front.z - playing[0]!.z)).toBeGreaterThan(1);
    }
  });

  it('each look at the screens from in front of their own controls, toward the middle (#345)', () => {
    const item = { kind: 'arcade-cabinet-wide' as const, pos: { x: 0, z: 0 }, rot: 0 as const };
    const def = FURNITURE_DEFS['arcade-cabinet-wide'].device!;
    const panels = arcadeWidePanels(item);
    panels.forEach((p, seat) => {
      const eye = arcadeSeatEye(item, seat)!;
      expect(eye.x).toBeCloseTo(p.x, 9);
      expect(eye.y).toBeCloseTo(def.eye.y, 9);
      expect(eye.z).toBeCloseTo(def.eye.z, 9);
      // Turned only slightly toward the middle: under a third of a right angle.
      const turn = Math.abs(Math.atan2(def.anchor.x - eye.x, eye.z - def.anchor.z));
      expect(turn).toBeLessThan(Math.PI / 6);
      expect(turn).toBeGreaterThan(0.1);
    });
    expect(arcadeSeatEye(item, 4)).toBeNull();
    // The two-player cabinet's players at theirs too; a one-player cabinet has none.
    const two = { kind: 'arcade-cabinet-2p' as const, pos: { x: 0, z: 0 }, rot: 0 as const };
    expect(arcadeSeatEye(two, 0)!.x).toBeCloseTo(0.34, 9);
    expect(arcadeSeatEye(two, 1)!.x).toBeCloseTo(-0.34, 9);
    expect(arcadeSeatEye({ kind: 'arcade-cabinet', pos: { x: 0, z: 0 }, rot: 0 }, 0)).toBeNull();
    // It turns with the cabinet: rot 1 turns local +x to world −z.
    const turned = arcadeSeatEye({ ...item, pos: { x: 2, z: 3 }, rot: 1 }, 0)!;
    const panel = arcadeWidePanels({ pos: { x: 2, z: 3 }, rot: 1 })[0]!;
    expect(turned.z).toBeCloseTo(panel.z, 9);
  });

  it('turn with the cabinet, and so do its panels', () => {
    const stands = wideStands(() => true, 1);
    const panels = arcadeWidePanels({ pos: { x: 0, z: 0 }, rot: 1 });
    // rot 1 turns local +z to world +x: the players stand on the +x side.
    for (const s of stands) expect(s.front.x).toBeGreaterThan(1);
    for (const p of panels) expect(p.x).toBeGreaterThan(0);
    // Player 1 is still on the players' left: local −x is world +z at rot 1.
    expect(stands[0]!.front.z).toBeGreaterThan(stands[3]!.front.z);
    expect(panels[0]!.z).toBeGreaterThan(panels[3]!.z);
  });
});

describe('nobody stands in your view of an arcade screen (#345)', () => {
  /** The view of the screens from the eye: the triangle eye, left edge,
   *  right edge, at the screens' faces as built. The double-wide's two
   *  tubes span 1.2 m; the two-player cabinet's one screen 0.86 m, facing −z. */
  const screens: Record<string, [Xz, Xz]> = {
    'arcade-cabinet-wide': [{ x: -0.6, z: 0.06 }, { x: 0.6, z: 0.06 }],
    'arcade-cabinet-2p': [{ x: 0.43, z: 0.01 }, { x: -0.43, z: 0.01 }],
  };
  /** Whether a fox at `at` (a disc FOX_HALF_WIDTH_M across) reaches into
   *  the triangle a–b–c. */
  const reaches = (at: Xz, [a, b, c]: [Xz, Xz, Xz]) => {
    const side = (p: Xz, q: Xz, r: Xz) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
    const s1 = side(a, b, at), s2 = side(b, c, at), s3 = side(c, a, at);
    if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return true;
    const toSegment = (p: Xz, q: Xz) => {
      const dx = q.x - p.x, dz = q.z - p.z;
      const t = Math.max(0, Math.min(1, ((at.x - p.x) * dx + (at.z - p.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(at.x - (p.x + t * dx), at.z - (p.z + t * dz));
    };
    return Math.min(toSegment(a, b), toSegment(b, c), toSegment(c, a)) < FOX_HALF_WIDTH_M;
  };

  for (const kind of ['arcade-cabinet-wide', 'arcade-cabinet-2p'] as const) {
    const floors = [
      ['spread out', () => true],
      ['three quarters out', (x: number) => x > -1.4],
      ['half out', (x: number) => x > -1.2],
      ['a quarter out', (x: number) => x > -1.0],
      ['closed up', (x: number) => x > -0.7],
    ] as const;
    for (const [layout, open] of floors) {
      it(`${kind}, ${layout}: from every station, every other player is hidden or out of the way`, () => {
        const def = FURNITURE_DEFS[kind];
        const anchor = def.device!.anchor;
        const item = { id: 'c', kind, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true };
        const stands = buildStandList([item], open);
        expect(stands.length).toBeGreaterThan(1);
        const [left, right] = screens[kind]!;
        stands.forEach((me, seat) => {
          // Each player looks from in front of their own controls.
          const eye = arcadeSeatEye(item, seat)!;
          expect(eye, me.id).not.toBeNull();
          for (const s of stands) {
            if (s === me || blocksSight(eye, anchor, { ...s.front, y: 0 })) continue;
            expect(reaches(s.front, [eye, left!, right!]), `from ${me.id}: ${s.id} at ${s.front.x}, ${s.front.z}`).toBe(false);
          }
        });
      });
    }
  }
});

describe("the casino's wheels and craps table", () => {
  const tables = CASINO_FURNITURE.filter((i) => i.kind === 'roulette-table' || i.kind === 'craps-table');

  it('show whole from every place at them: no other piece of the room stands in front', () => {
    const pieces = CASINO_FURNITURE.map((item) => {
      const group = buildItemGroup(item);
      group.updateMatrixWorld(true);
      return group;
    });
    expect(tables.map((t) => t.kind).sort()).toEqual(['craps-table', 'roulette-table', 'roulette-table']);
    const ray = new THREE.Raycaster();
    const hidden: string[] = [];
    for (const table of tables) {
      const { stands, footprint } = FURNITURE_DEFS[table.kind];
      const others = pieces.filter((g) => g.name !== table.id);
      stands!.forEach((_, n) => {
        const { eye } = tableStandView(table, n)!;
        const inFront = new Set<string>();
        // (The table's top, edge to edge, its rail of chips too.)
        for (let i = -8; i <= 8; i++) {
          for (let j = -4; j <= 4; j++) {
            const to = new THREE.Vector3(table.pos.x + (i / 16) * footprint!.w, 0.88, table.pos.z + (j / 8) * footprint!.d);
            ray.set(eye, to.clone().sub(eye).normalize());
            ray.far = eye.distanceTo(to);
            for (const g of others) if (ray.intersectObject(g, true).length > 0) inFront.add(g.name);
          }
        }
        for (const id of inFront) hidden.push(`${table.id} stand ${n}: ${id}`);
      });
    }
    expect(hidden).toEqual([]);
  });

  it('are looked at from behind the player, over their own rail, whichever way the table is turned', () => {
    const [table] = tables;
    const at = { ...table!, pos: { x: 2, z: 3 } };
    // The far side's left stand (0.7 m off the middle, 1.5 m back), and the same with the table a quarter turned.
    const { eye, anchor } = tableStandView({ ...at, rot: 0 }, 4)!;
    expect(eye.toArray().map((v) => +v.toFixed(3))).toEqual([1.405, 1.9, 4.275]);
    expect(anchor.toArray().map((v) => +v.toFixed(3))).toEqual([1.755, 0.8, 3.225]);
    const turned = tableStandView({ ...at, rot: 1 }, 4)!;
    expect(turned.eye.toArray().map((v) => +v.toFixed(3))).toEqual([3.275, 1.9, 3.595]);
    expect(turned.anchor.toArray().map((v) => +v.toFixed(3))).toEqual([2.225, 0.8, 3.245]);
    expect(tableStandView(at, 6)).toBeNull();
    expect(tableStandView({ ...at, kind: 'casino-orb-lamp' }, 0)).toBeNull();
  });
});
