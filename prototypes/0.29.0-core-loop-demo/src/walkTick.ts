/**
 * 👩‍🚀 Where somebody is who is outside in a suit, for the others in the room: it goes where the ticks of those in the room go (network/protocol.ts),
 * each with both the bits for sitting and for diving set, which nobody in a room has. A tick has room for x, z and one more number: that is
 * y in one of them and which way they look in the next.
 *
 * Pure. Pinned by walkTick.test.ts.
 */

import type { Line } from './airlock';
import type { MovementTick } from './network/protocol';

const OUTSIDE = 2 | 32;
const [TURN, ROPE, HOSE, BURNS] = [1, 4, 8, 16];
const ROUND = 2 * Math.PI;
/** y from −this to this, m, and how far up or down one looks at most. */
const HIGH = 200;
const PITCH = 1.4;
const [YAWS, PITCHES] = [512, 127];

export interface WalkSeen { x: number; y: number; z: number; yaw: number; pitch: number; line: Line; burns: boolean }

export const isWalkTick = (flags: number): boolean => flags >> 6 === 0 && (flags & OUTSIDE) === OUTSIDE;

/** The next tick of somebody out there: by its number it is one kind or the other. */
export function walkTick({ x, y, z, yaw, pitch, line, burns }: WalkSeen, seq: number): MovementTick {
  const turn = seq % 2 === 1;
  const around = Math.round((((yaw % ROUND) + ROUND) % ROUND / ROUND) * YAWS) % YAWS;
  const up = Math.round(((Math.max(-PITCH, Math.min(PITCH, pitch)) / PITCH + 1) / 2) * (PITCHES - 1));
  const share = turn ? (around * (PITCHES + 1) + up + 0.5) / 65536 : (Math.max(-HIGH, Math.min(HIGH, y)) + HIGH) / (2 * HIGH + 1);
  return { flags: OUTSIDE | (turn ? TURN : 0) | (line === 'rope' ? ROPE : line === 'hose' ? HOSE : 0) | (burns ? BURNS : 0), x, z, yaw: share * ROUND, seq };
}

/** What one says, and nothing of the other kind. */
export function readWalkTick({ flags, x, z, yaw }: MovementTick): Omit<WalkSeen, 'y' | 'yaw' | 'pitch'> & Partial<Pick<WalkSeen, 'y' | 'yaw' | 'pitch'>> {
  const seen = { x, z, line: flags & ROPE ? 'rope' as const : flags & HOSE ? 'hose' as const : 'free' as const, burns: (flags & BURNS) !== 0 };
  const share = yaw / ROUND;
  if (!(flags & TURN)) return { ...seen, y: share * (2 * HIGH + 1) - HIGH };
  const all = Math.floor(share * 65536 + 0.01);
  return { ...seen, yaw: (Math.floor(all / (PITCHES + 1)) / YAWS) * ROUND, pitch: (((all % (PITCHES + 1)) / (PITCHES - 1)) * 2 - 1) * PITCH };
}

/** Where the player is out there, for main.ts to say so, or null while they are in the room. (walkSession.ts) */
let own: WalkSeen | null = null;
export const ownWalk = (): WalkSeen | null => own;
export function setOwnWalk(walk: WalkSeen | null): void {
  own = walk;
}
