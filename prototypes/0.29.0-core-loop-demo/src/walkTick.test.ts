/** 👩‍🚀 Where somebody is out in space, as the others hear it (walkTick.ts, ropeLine.ts). */
import { expect, it } from 'vitest';
import { packTick, unpackTick } from './network/protocol';
import { RopeLine } from './ropeLine';
import { isWalkTick, readWalkTick, walkTick, type WalkSeen } from './walkTick';

const over = (seen: WalkSeen, seq: number) => readWalkTick(unpackTick(packTick(walkTick(seen, seq))));

it('comes over in two ticks as it was', () => {
  for (const seen of [
    { x: 12.5, y: -33.3, z: -148, yaw: 5.9, pitch: -0.7, line: 'free', burns: true },
    { x: 0, y: 0, z: 4, yaw: 0, pitch: 0, line: 'rope', burns: false },
    { x: -3, y: 199, z: 4, yaw: -1.2, pitch: 1.35, line: 'hose', burns: false },
  ] as const) {
    const [high, turned] = [over(seen, 4), over(seen, 5)];
    expect(high).toMatchObject({ line: seen.line, burns: seen.burns });
    expect([high.x, high.z, high.y]).toEqual([expect.closeTo(seen.x, 3), expect.closeTo(seen.z, 3), expect.closeTo(seen.y, 1)]);
    expect([high.yaw, turned.y]).toEqual([undefined, undefined]);
    expect(Math.cos(turned.yaw! - seen.yaw)).toBeGreaterThan(0.9999);
    expect(Math.abs(turned.pitch! - seen.pitch)).toBeLessThan(0.02);
  }
});

it('is taken for nothing else', () => {
  const { flags } = walkTick({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, line: 'rope', burns: true }, 1);
  expect(isWalkTick(flags)).toBe(true);
  // Sitting, lying up high, swimming, diving, and a game's.
  for (const other of [0, 1, 2, 2 | 4 | 8, 16, 32, 64 | 2 | 32, 192 | 34]) expect(isWalkTick(other)).toBe(false);
});

it('🪢 a rope stays tied at both ends, hangs together, and goes around the station', () => {
  const [reel, hand] = [{ x: 0, y: 1, z: 3.3 }, { x: 0, y: 2, z: 13 }];
  const rope = new RopeLine(reel, hand);
  const far = ({ x, y, z }: typeof reel): number => Math.hypot(Math.max(0, Math.abs(x) - 3), Math.max(0, -1 - y, y - 4.5), Math.max(0, Math.abs(z) - 3));
  for (let t = 0; t < 300; t++) {
    // Over to the other side of the module.
    const k = Math.min(1, t / 200);
    Object.assign(hand, { y: 2 + 8 * Math.sin(k * Math.PI), z: 13 - 26 * k });
    rope.step(reel, hand, 1 / 30, far);
  }
  const at = (i: number) => ({ x: rope.at[i * 3], y: rope.at[i * 3 + 1], z: rope.at[i * 3 + 2] });
  const many = rope.at.length / 3;
  expect([at(0).z, at(many - 1).z]).toEqual([expect.closeTo(3.3, 3), expect.closeTo(-13, 3)]);
  expect([...rope.at].every(Number.isFinite)).toBe(true);
  for (let i = 1; i < many; i++) expect(Math.hypot(at(i).x - at(i - 1).x, at(i).y - at(i - 1).y, at(i).z - at(i - 1).z)).toBeLessThan(2);
  expect(Array.from({ length: many - 2 }, (_, i) => far(at(i + 1))).filter((off) => off <= 0).length).toBeLessThan(3);
});
