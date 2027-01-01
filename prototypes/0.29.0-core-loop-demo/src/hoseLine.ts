/**
 * 🪢 A hose that players in space suits fit between two modules (hoseOutside.ts): where it goes on their hulls, how far it reaches, and what is
 * written down of it. Dorkmo, 2026-12-31: "We previously made a way to connect hoses between modules to transfer fluids and gases, should we look
 * into allowing players to install them while on a space walk? What about crafting hoses?"
 *
 * Every module has four hose ports, always in the same places: where the walls meet the roof, two near either end. A hose goes from any port to any
 * port of another module that is no further than HOSE_REACH from it, whether there is a door between the two or not. It carries fuel, water and CO₂,
 * or only one of them, and has a valve at both ends: the one that is open is where it comes out of (hoseFlow.ts lets it flow).
 *
 * 🔗 Two modules that are joined for good have their water and their CO₂ together, and ships fill up out of both, as far as hoses go between them
 * (pipes.ts). Dorkmo, 2027-01-01: "Let's need it for every transfer [...] Running hoses between permanent parts of a station will be a normal part of
 * station building now." Robots run one along the tube to a module as they build it, and every module from before that has such a one, too: nothing is
 * written down of those. Only where players built a module all by hand is there none yet, and that is down in its place (`bareDoor`): they fit one.
 * At a docking port is one that couples by itself (doorHoseLook.ts).
 *
 * What there is of it is in the records of both modules, as whoever changed it last had it. (Two who do that at the same moment without having
 * heard of each other: the later one stands, on both sides.) One that was taken off is kept for a while as just that, so that no older copy brings
 * it back.
 *
 * A ship can leave with a hose on it: that lets go, and hangs on the first of its ports, until both are near each other again.
 *
 * Pure: no DOM, no docs. It imports nothing that loads the atlas, which loads it. Pinned by hoseLine.test.ts.
 */

import { cupolaPlans, cupolaStripRun, type CupolaWall } from './cupola';
import { computeOctagonProfile, sectionToWorld } from './hullSection';
import { peerName } from './peerName';

export interface V3 { x: number; y: number; z: number }

/** How long a hose is, m. */
export const HOSE_REACH = 20;

/** What goes through one: ⛽ hydrogen and as much oxygen, 💧 water, 🌫️ CO₂… */
export type Piped = 'fuel' | 'water' | 'carbondioxide';
/** …or all three, each in a line of its own. */
export type Carries = Piped | 'all';
export const CARRIES: ReadonlyArray<{ kind: Carries; icon: string; name: string; color: number }> = [
  { kind: 'all', icon: '🪢', name: 'fuel, water and CO₂', color: 0xe9eef2 },
  { kind: 'fuel', icon: '⛽', name: 'fuel', color: 0xff9a3c }, { kind: 'water', icon: '💧', name: 'water', color: 0x3f9dff }, { kind: 'carbondioxide', icon: '🌫️', name: 'CO₂', color: 0xc6b2ff },
];
export const carriesInfo = (kind: Carries): (typeof CARRIES)[number] => CARRIES.find((one) => one.kind === kind)!;
export const PIPED: readonly Piped[] = ['fuel', 'water', 'carbondioxide'];
export const kindsOf = (carries: Carries): readonly Piped[] => (carries === 'all' ? PIPED : [carries]);
/** What comes after that, as somebody turns the collar. */
export const nextCarried = (kind: Carries): Carries => CARRIES[(CARRIES.findIndex((one) => one.kind === kind) + 1) % CARRIES.length].kind;

/** One of the ports of a module. */
export interface HoseEnd { room: string; port: number }
export const sameEnd = (a: HoseEnd, b: HoseEnd): boolean => a.room === b.room && a.port === b.port;
export const endKey = ({ room, port }: HoseEnd): string => `${port} ${room}`;

/** One that hangs there. */
export interface HoseOn {
  id: string;
  /** When somebody last had a hand in it, ms. */
  at: number;
  /** The first is the one that it stays on by itself. */
  ends: readonly [HoseEnd, HoseEnd];
  carries: Carries;
  /** Which of its ends it flows to, or null while it is shut. */
  to: 0 | 1 | null;
}
/** One that was taken off. */
export interface HoseOff { id: string; at: number; off: true }
export type HoseWord = HoseOn | HoseOff;
/** In the records of its modules it also says whose it is: who fitted it. */
export type Hose = HoseOn & { by: { key: string; name: string } };
export type HoseRecord = Hose | HoseOff;
export const isOff = (word: HoseWord): word is HoseOff => 'off' in word;

/** Of an open one between these two, what goes through bit by bit, the way that its valve sends it: to a docked ship all that it carries. Modules that
 *  are joined for good have water and CO₂ together over it (pipes.ts), and fuel is there for the ships that fill up: only a hose for nothing but
 *  fuel pumps that over. */
export const pumped = (carries: Carries, joined: boolean): readonly Piped[] => (!joined ? kindsOf(carries) : carries === 'fuel' ? [carries] : []);

// ── Along the tubes ──────────────────────────────────────────────────────────

/** Two numbers out of a text, the same in every game. */
function marksOf(text: string): string {
  let [a, b] = [0x811c9dc5, 0x1b873593];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x5bd1e995) ^ (b >>> 13);
  }
  return [a, b].map((n) => (n >>> 0).toString(36)).join('');
}
const ALONG = 'door-';
/** What the hose along the tube between these two is called, whichever of them is first. */
export const doorHoseId = (a: string, b: string): string => `${ALONG}${marksOf(JSON.stringify([a, b].sort()))}`;
/** What is written down where there is none: as of one that was taken off, but for good. */
export const bareDoor = (a: string, b: string, at: number): HoseOff => ({ id: doorHoseId(a, b), at, off: true });
export const isBare = (word: HoseWord): word is HoseOff => isOff(word) && word.id.startsWith(ALONG);
/** The modules that open hoses for that go between. */
export const links = (hoses: readonly HoseOn[], kind: Piped): Array<readonly [string, string]> =>
  hoses.flatMap(({ ends, carries, to }) => (to !== null && kindsOf(carries).includes(kind) ? [[ends[0].room, ends[1].room] as const] : []));

// ── Where they go ────────────────────────────────────────────────────────────

export const PORTS = 4;
/** So far from where the straight sides end, m. */
const FROM_END = 0.7;
/** How far the end of the pipe is from the hull, to which a hose is screwed. */
export const STUB = 0.46;

/** A place on a hull, and which way is straight out from there. */
export interface PortAt { at: V3; out: V3 }

/** The ports of a module of that size, in its own measure. */
export function portsOf({ halfX, halfZ }: { halfX: number; halfZ: number }, cupolas: readonly CupolaWall[] = []): PortAt[] {
  const { narrowAxis, narrowHalf, longHalf, wallHeight } = computeOctagonProfile({ halfX, halfZ });
  const [from, to] = cupolaStripRun(cupolaPlans({ halfX, halfZ }, cupolas), longHalf);
  // Between the wall and the slope of the roof: straight out is halfway between the two.
  const [aside, up] = [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)];
  return Array.from({ length: PORTS }, (_, port) => {
    const side = port % 2 === 0 ? -1 : 1;
    const along = port < 2 ? from + FROM_END : to - FROM_END;
    return { at: sectionToWorld(narrowAxis, side * narrowHalf, wallHeight, along), out: sectionToWorld(narrowAxis, side * aside, up, 0) };
  });
}

/** …out in the station's measure, for a module that stands there. */
export function placed({ at, out }: PortAt, { x, z, rotY }: { x: number; z: number; rotY: number }): PortAt {
  const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
  const turned = (p: V3): V3 => ({ x: p.x * cos + p.z * sin, y: p.y, z: p.z * cos - p.x * sin });
  const spot = turned(at);
  return { at: { x: x + spot.x, y: spot.y, z: z + spot.z }, out: turned(out) };
}
/** The end of its pipe. */
export const tipOf = ({ at, out }: PortAt, off = STUB): V3 => ({ x: at.x + out.x * off, y: at.y + out.y * off, z: at.z + out.z * off });

const apart = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Does a hose reach from the one to the other? */
export const reaches = (a: PortAt, b: PortAt): boolean => apart(tipOf(a), tipOf(b)) <= HOSE_REACH + 1e-6;

/** Whoever has the end of one in their paws, and its other end on a port there, gets no further than that: they are held back there. */
export function heldBack(walk: { at: V3; v: V3 }, from: V3, reach = HOSE_REACH): boolean {
  const off = apart(walk.at, from);
  if (off <= reach) return false;
  const way = { x: (walk.at.x - from.x) / off, y: (walk.at.y - from.y) / off, z: (walk.at.z - from.z) / off };
  const away = walk.v.x * way.x + walk.v.y * way.y + walk.v.z * way.z;
  walk.at = { x: from.x + way.x * reach, y: from.y + way.y * reach, z: from.z + way.z * reach };
  if (away > 0) walk.v = { x: walk.v.x - way.x * away, y: walk.v.y - way.y * away, z: walk.v.z - way.z * away };
  return true;
}

/** How it lies between two ports: straight out of either, and over in one bow. `far`: how far a spot is from the nearest hull, 0 inside one; it
 *  stays clear of those. */
export function hoseCurve(a: PortAt, b: PortAt, far?: (p: V3) => number, points = 40): V3[] {
  const [from, to] = [tipOf(a), tipOf(b)];
  const bow = Math.min(3.2, Math.max(0.5, apart(from, to) * 0.4));
  const [c, d] = [tipOf(a, STUB + bow), tipOf(b, STUB + bow)];
  const line = Array.from({ length: points }, (_, i): V3 => {
    const t = i / (points - 1);
    const [p, q, r, s] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    return { x: p * from.x + q * c.x + r * d.x + s * to.x, y: p * from.y + q * c.y + r * d.y + s * to.y, z: p * from.z + q * c.z + r * d.z + s * to.z };
  });
  if (!far) return line;
  const free = (p: V3): boolean => apart(p, from) < 0.7 || apart(p, to) < 0.7;
  for (let round = 0; round < 90; round++) {
    let hits = false;
    for (let i = 1; i < points - 1; i++) {
      const p = line[i];
      if (free(p) || far(p) > CLEAR) continue;
      hits = true;
      p.y += p.y > 1.7 ? 0.16 : -0.16;
    }
    if (!hits) break;
    for (let i = 2; i < points - 2; i++) {
      for (const axis of ['x', 'y', 'z'] as const) line[i][axis] += ((line[i - 1][axis] + line[i + 1][axis]) / 2 - line[i][axis]) * 0.35;
    }
  }
  return line;
}
/** So far it stays from a hull, m. */
const CLEAR = 0.15;

// ── What is written down ─────────────────────────────────────────────────────

/** Most of them that one module's records are read for: four can be on it, and the others were taken off. */
const MOST = 32;
/** One that was taken off is forgotten after so long, ms. (But never that a tube has none along it.) */
export const FORGET_MS = 30 * 24 * 3_600_000;
export const isForgotten = (word: HoseWord, now: number): word is HoseOff => isOff(word) && now - word.at > FORGET_MS && !word.id.startsWith(ALONG);
const MAX_NAME = 24;

const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
const isRoom = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
/** An end of one as others wrote it. */
export function asEnd(v: unknown): HoseEnd | null {
  const { room, port } = (typeof v === 'object' && v !== null ? v : {}) as { room?: unknown; port?: unknown };
  return isRoom(room) && Number.isInteger(port) && (port as number) >= 0 && (port as number) < PORTS ? { room, port: port as number } : null;
}

/** One as others wrote it, or null for anything else. */
export function asHoseWord(v: unknown): HoseWord | null {
  if (typeof v !== 'object' || v === null) return null;
  const { id, at, off, ends, carries, to } = v as Record<string, unknown>;
  if (!isId(id) || !isTime(at)) return null;
  if (off === true) return { id, at, off };
  if (!Array.isArray(ends) || ends.length !== 2 || !CARRIES.some(({ kind }) => kind === carries)) return null;
  const [a, b] = ends.map(asEnd);
  return a && b && a.room !== b.room ? { id, at, ends: [a, b], carries: carries as Carries, to: to === 0 || to === 1 ? to : null } : null;
}
/** …with whose it is. */
export function asHoseRecord(v: unknown): HoseRecord | null {
  const word = asHoseWord(v);
  if (!word || isOff(word)) return word;
  const { key, name } = ((v as { by?: unknown }).by ?? {}) as { key?: unknown; name?: unknown };
  return typeof key === 'string' && /^[\w-]{1,128}$/.test(key) ? { ...word, by: { key, name: peerName(name, MAX_NAME, 'Somebody') } } : null;
}

/** What the rest of the station hears of those in a module's records: without whose they are, and those that were taken off last. `beside`: the names
 *  of the hoses along its tubes as they are now. That one of those isn't there comes before all that is over, so that it is never left out. */
export function hoseNews(all: readonly HoseRecord[], beside?: ReadonlySet<string>): HoseWord[] {
  const last = (one: HoseRecord): number => Number(isOff(one) && !(isBare(one) && (beside?.has(one.id) ?? true)));
  return [...all].sort((a, b) => last(a) - last(b) || b.at - a.at).slice(0, MOST).map((one): HoseWord => (isOff(one) ? one : { id: one.id, at: one.at, ends: one.ends, carries: one.carries, to: one.to }));
}
/** …as it is read. */
export const cleanHoses = (v: unknown): HoseWord[] => (Array.isArray(v) ? v.slice(0, MOST).flatMap((one) => asHoseWord(one) ?? []) : []);

/** Is the one a later word than the other? (Of two at the same time every game takes the same.) */
export const isLater = (a: HoseWord, b: HoseWord | undefined): boolean => !b || a.at > b.at || (a.at === b.at && JSON.stringify(a) > JSON.stringify(b));

/** …and the last word of each. */
function lastOf<T extends HoseWord>(said: readonly T[]): Map<string, T> {
  const last = new Map<string, T>();
  for (const one of said) if (isLater(one, last.get(one.id))) last.set(one.id, one);
  return last;
}

/** Of what two copies say of the hoses on a module: what the `newer` one of them has, which was made at `madeAt`, and whatever the older one has a later word
 *  of, as somebody outside in a space suit may have worked at one that the newer one's game had not heard of. What only the older one has at all counts
 *  where it is from after the newer one was made; or else it is long gone and forgotten. */
export function laterHoses(newer: HoseWord[] | undefined, madeAt: number, older: HoseWord[] | undefined): HoseWord[] | undefined {
  if (!newer || !older) return newer ?? older;
  const has = lastOf(newer);
  const more = [...lastOf(older).values()].filter((one) => (has.has(one.id) ? isLater(one, has.get(one.id)) : one.at > madeAt));
  const ids = new Set(more.map(({ id }) => id));
  // (Where that is more than are read, the end goes: hoseNews puts there what matters least.)
  return more.length > 0 ? [...more, ...[...has.values()].filter(({ id }) => !ids.has(id))].slice(0, MOST) : newer;
}

/** Of all that is said of them, by however many, the last of each; and then only those that are on. Where two are on one port, that is the one
 *  that was fitted first. */
export function hangingOf<T extends HoseWord>(...said: ReadonlyArray<readonly T[]>): Array<Exclude<T, HoseOff>> {
  const last = lastOf(said.flat());
  const taken = new Set<string>();
  return [...last.values()].filter((one): one is Exclude<T, HoseOff> => !isOff(one)).sort((a, b) => (a.id < b.id ? -1 : 1)).filter(({ ends }) => {
    const keys = ends.map(endKey);
    if (keys.some((key) => taken.has(key))) return false;
    keys.forEach((key) => taken.add(key));
    return true;
  });
}

/** Which of its ends is on that module, or null. */
export const endOn = ({ ends }: Pick<HoseOn, 'ends'>, room: string): 0 | 1 | null => (ends[0].room === room ? 0 : ends[1].room === room ? 1 : null);
