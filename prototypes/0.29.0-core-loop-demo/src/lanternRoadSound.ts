/**
 * 🏮🔊 Lantern Road's sound chip: the effects and the music, rendered as
 * samples for the cabinet's speaker (arcadeSpeaker.ts) the way the NES
 * cabinet's emulator feeds it, so the double-wide cabinet sounds for the
 * page at it and nowhere else, through the same volume, queue and gesture
 * gate as a ROM.
 *
 * The chip is a small software APU in the 8-bit manner: pulse waves with a
 * duty, a triangle for the bass, a 15-bit shift-register noise for drums,
 * whooshes and smoke, and no samples or files to load, so the game carries
 * its sound the way it carries its art: in code, under the app's licence.
 * Nothing here touches the AudioContext or the game's state; frame() is a
 * pure function of what it has rendered so far, and a test can listen.
 *
 * EFFECTS come from the game's cues (games/lanternRoad.ts LrCue): a frame
 * that was stepped with a cue list says what happened in it, and each kind
 * of cue is a little program of stages, a tone or a noise sliding from one
 * pitch to another over so many frames, on up to two channels at once.
 * One of each kind a frame: four players jumping together is one jump,
 * panned to the first of them. Cues carry where they happened along the
 * road, and the chip pans them across the two tubes: a coin on the left
 * tube rings in the left speaker.
 *
 * MUSIC is read off the state, not the cues, so a page that comes to the
 * cabinet mid-game plays the right tune: the stage's theme while the group
 * walks or rides (looped), the boss's while it is coming or fighting,
 * silence while it goes down and the gate stands open, and the STAGE CLEAR
 * jingle once through on the card (THE END's tune on the last stage's). The
 * castle's last guard, the Wind-up Samurai, has a tune of its own; every
 * other boss fights to the Great Lantern's. A stage's theme keeps the game's frame
 * count and the jingle the card's, so every page at the cabinet is on the
 * same bar, and a page that gets its speaker late comes in where the tune
 * is rather than at bar one. The tunes are data (LR_TUNES), each a few
 * tracks of [note, sixteenths] pairs, written for the game around D minor
 * (the river's in its relative F major), the tuned effects in the same key.
 * Music is on by default and can be left out (createLanternRoadSound's
 * `music`), which a cabinet switch can use later.
 */

import {
  CLEAR_FRAMES, END_FRAMES, LR_VIEW_W, isTheEnd, levelOf, type LrCue, type LrCueKind, type LrStageId, type LrState,
} from './games/lanternRoad';

/** The game's frames a second: a frame of sound is this long. */
export const LR_SOUND_FPS = 60;

export interface LrSoundChip {
  /**
   * Render the sound of one frame, just stepped: the state after it and the
   * cues it collected, as stereo samples (−1..1) into `push`. Every frame
   * must come through here, cues or none: the music runs on it.
   */
  frame(s: LrState, cues: readonly LrCue[], push: (left: number, right: number) => void): void;
}

export interface LrSoundOptions {
  /** Play the tunes as well as the effects (default on). */
  music?: boolean;
}

// ── Waves ────────────────────────────────────────────────────────────────────

type Wave = 'pulse' | 'tri' | 'noise';

/** An oscillator's state: the phase of a tone, the shift register of a noise. */
interface Osc {
  phase: number;
  lfsr: number;
  acc: number;
}

/** The noise's shift register at rest: a mixed word, so a noise doesn't open
 *  on a run of one level (seeded with 1 it gives fourteen alike: a thump). */
const LFSR_SEED = 0x2d5a;

const newOsc = (): Osc => ({ phase: 0, lfsr: LFSR_SEED, acc: 0 });

function resetOsc(o: Osc): void {
  o.phase = 0;
  o.lfsr = LFSR_SEED;
  o.acc = 0;
}

/** The next sample (−1..1) of a wave at `hz` (a noise's shifts a second). */
function osc(o: Osc, wave: Wave, duty: number, hz: number, sampleRate: number): number {
  if (wave === 'noise') {
    o.acc += hz / sampleRate;
    while (o.acc >= 1) {
      o.acc -= 1;
      const bit = (o.lfsr ^ (o.lfsr >> 1)) & 1;
      o.lfsr = (o.lfsr >> 1) | (bit << 14);
    }
    return o.lfsr & 1 ? 1 : -1;
  }
  o.phase += hz / sampleRate;
  if (o.phase >= 1) o.phase -= Math.floor(o.phase);
  // A pulse up for `duty` of its cycle, its two levels set so it carries no
  // offset: a narrow one would otherwise sit below zero and step on every gap.
  if (wave === 'pulse') return o.phase < duty ? 2 * (1 - duty) : -2 * duty;
  return 4 * Math.abs(o.phase - 0.5) - 1;
}

const midiHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

// ── Effects ──────────────────────────────────────────────────────────────────

/** One stage of an effect: a wave sliding from one pitch to another. */
export interface LrFxStage {
  wave: Wave;
  /** Pulse width, 0..1 (pulse only). */
  duty: number;
  /** Hz at the start and the end (a noise's shifts a second); the slide between is exponential. */
  from: number;
  to: number;
  /** Frames. */
  len: number;
  /** Level, 0..1: the wave's half swing (a narrow pulse peaks above it). */
  vol: number;
  /** The level over the stage: fading out, held (with a short fade at the end), or fading with a flutter. */
  env: 'fade' | 'hold' | 'flutter';
  /** Semitones added to the pitch, one every other frame round the list (a sparkle). */
  arp?: readonly number[];
}

/** An effect: layers, each a run of stages on a channel of its own. */
export type LrFx = readonly (readonly LrFxStage[])[];

const pulse = (from: number, to: number, len: number, vol: number, duty = 0.25, env: LrFxStage['env'] = 'fade', arp?: readonly number[]): LrFxStage =>
  ({ wave: 'pulse', duty, from, to, len, vol, env, arp });
const tri = (from: number, to: number, len: number, vol: number, env: LrFxStage['env'] = 'fade'): LrFxStage =>
  ({ wave: 'tri', duty: 0.5, from, to, len, vol, env });
const noise = (from: number, to: number, len: number, vol: number, env: LrFxStage['env'] = 'fade'): LrFxStage =>
  ({ wave: 'noise', duty: 0.5, from, to, len, vol, env });

/** The sound of each cue. `clear` has none of its own: the music plays its
 *  jingle. The tuned ones (coin, heal, bonus, gate) sit in the road's D
 *  minor, so a coin never argues with the bass. */
export const LR_FX: Readonly<Record<LrCueKind, LrFx>> = {
  jump: [[pulse(260, 880, 9, 0.16)]],
  drop: [[pulse(520, 180, 7, 0.12)]],
  swing: [[noise(14000, 3000, 6, 0.1)]],
  hit: [[pulse(200, 90, 6, 0.2, 0.125, 'hold')], [noise(9000, 3000, 3, 0.1)]],
  beaten: [[noise(7000, 1500, 14, 0.16)], [pulse(440, 110, 12, 0.08, 0.5)]],
  // A5 up to D6.
  coin: [[pulse(880, 880, 4, 0.14, 0.5, 'hold'), pulse(1175, 1175, 12, 0.14, 0.5)]],
  // D5 F5 A5 D6.
  heal: [[
    pulse(587, 587, 3, 0.12, 0.25, 'hold'), pulse(698, 698, 3, 0.12, 0.25, 'hold'), pulse(880, 880, 3, 0.12, 0.25, 'hold'),
    pulse(1175, 1175, 12, 0.12, 0.25),
  ]],
  // A5 C6 D6 F6, sparkling over F, Bb and C.
  bonus: [[
    pulse(880, 880, 3, 0.13, 0.5, 'hold'), pulse(1047, 1047, 3, 0.13, 0.5, 'hold'), pulse(1175, 1175, 3, 0.13, 0.5, 'hold'),
    pulse(1397, 1397, 16, 0.13, 0.5, 'fade', [0, 5, 7]),
  ]],
  hurt: [[pulse(420, 140, 14, 0.18, 0.5, 'flutter')]],
  ko: [[pulse(660, 80, 36, 0.18, 0.25)], [noise(4000, 1000, 10, 0.08)]],
  fall: [[pulse(700, 120, 26, 0.14, 0.25, 'hold'), noise(6000, 1500, 12, 0.14)]],
  splash: [[noise(9000, 1200, 16, 0.15)], [tri(180, 60, 10, 0.12)]],
  puff: [[noise(3000, 800, 10, 0.11)]],
  'boss-enter': [[tri(90, 36, 100, 0.3, 'flutter')], [pulse(110, 55, 70, 0.1, 0.125)]],
  'boss-fire': [[noise(12000, 2500, 16, 0.15)], [pulse(900, 260, 12, 0.09, 0.25)]],
  'boss-shake': [[noise(2500, 2500, 40, 0.09, 'flutter')]],
  'boss-slam': [[noise(1800, 400, 24, 0.26)], [tri(80, 24, 30, 0.3)]],
  'boss-hit': [[pulse(280, 120, 7, 0.2, 0.125, 'hold')], [noise(9000, 2000, 4, 0.1)]],
  'boss-down': [[noise(10000, 600, 100, 0.2)], [pulse(880, 55, 100, 0.12, 0.25)]],
  // D6 F#6 A6 D7 over D5: the one bright chord, with the street silent.
  gate: [
    [
      pulse(1175, 1175, 6, 0.14, 0.5, 'hold'), pulse(1480, 1480, 6, 0.14, 0.5, 'hold'), pulse(1760, 1760, 6, 0.14, 0.5, 'hold'),
      pulse(2349, 2349, 30, 0.14, 0.5),
    ],
    [tri(587, 587, 40, 0.12)],
  ],
  // D6 A6, then D7 sparkling: the Outfitter's till.
  buy: [
    [pulse(1175, 1175, 3, 0.13, 0.5, 'hold'), pulse(1760, 1760, 3, 0.13, 0.5, 'hold'), pulse(2349, 2349, 14, 0.12, 0.5, 'fade', [0, 7, 12])],
    [noise(12000, 9000, 6, 0.06)],
  ],
  // Two low notes: not enough mon, or nothing doing.
  nope: [[pulse(220, 220, 6, 0.12, 0.5, 'hold'), pulse(165, 165, 10, 0.12, 0.5)]],
  // Iron ringing as the helmet takes the blow.
  clang: [[pulse(1900, 1500, 18, 0.14, 0.125, 'flutter')], [noise(12000, 4000, 8, 0.14)]],
  // A wood block: the daruma turns round (and a racer is off).
  turn: [[tri(1000, 800, 5, 0.25)], [noise(6000, 6000, 2, 0.08)]],
  caught: [[pulse(660, 220, 18, 0.14, 0.25)], [noise(3000, 800, 10, 0.08)]],
  // F5 A5 C6, then F6 sparkling: a race won, a great blessing.
  win: [[
    pulse(698, 698, 3, 0.13, 0.5, 'hold'), pulse(880, 880, 3, 0.13, 0.5, 'hold'), pulse(1047, 1047, 3, 0.13, 0.5, 'hold'),
    pulse(1397, 1397, 20, 0.13, 0.5, 'fade', [0, 4, 7]),
  ]],
  // D6 then A6 ringing over D5: a stone lantern lit in the dark.
  light: [[pulse(1175, 1175, 3, 0.12, 0.5, 'hold'), pulse(1760, 1760, 24, 0.11, 0.5)], [tri(587, 587, 20, 0.1)]],
  // Pon! A puff of smoke and a cheeky slide up: a tanuki's trick.
  trick: [[noise(4000, 900, 12, 0.13)], [pulse(330, 990, 10, 0.12, 0.25)]],
  // The Old Tanuki's belly: a deep, round drum.
  drum: [[tri(110, 55, 18, 0.32)], [noise(900, 300, 8, 0.16)]],
  // A gust coming over the pass (and the Snow Daruma's blizzard): a rising howl.
  gust: [[noise(1200, 5000, 50, 0.08, 'flutter')], [tri(220, 330, 40, 0.06, 'flutter')]],
  // A snow spirit's breath: a cold hiss.
  breath: [[noise(12000, 7000, 20, 0.08)], [pulse(1760, 2349, 14, 0.04, 0.125)]],
  // Frozen solid: a glassy sparkle, D7 over A6.
  freeze: [[pulse(2349, 2349, 20, 0.1, 0.125, 'fade', [0, 7, 12])], [pulse(1760, 1760, 12, 0.06, 0.5)]],
  // The ice breaks.
  thaw: [[noise(10000, 2000, 16, 0.16)], [pulse(1760, 880, 10, 0.1, 0.25)]],
  // An icicle or a snowball shatters.
  shatter: [[noise(14000, 4000, 10, 0.12)], [pulse(2637, 1760, 6, 0.06, 0.125)]],
  // A shuriken: shing!
  star: [[pulse(1400, 2800, 8, 0.1, 0.125)], [noise(15000, 12000, 4, 0.05)]],
  // The paper scoop goes in: plip.
  dip: [[tri(800, 300, 8, 0.2)], [noise(5000, 2000, 4, 0.05)]],
  // A crow turns at someone: caw, caw.
  caw: [[pulse(950, 620, 7, 0.11, 0.125, 'flutter'), pulse(880, 560, 9, 0.1, 0.125, 'flutter')], [noise(7000, 3500, 6, 0.05)]],
  // A tengu's fan: a whoosh of wind.
  fan: [[noise(2500, 9000, 18, 0.11)], [tri(260, 520, 14, 0.05)]],
  // Lightning: a crack, then the rumble.
  thunder: [[noise(11000, 400, 44, 0.24)], [tri(72, 30, 40, 0.28)]],
  // The Thunder Drummer's beam: a buzzing crackle the length of it.
  zap: [[pulse(1480, 1320, 60, 0.07, 0.125, 'flutter')], [noise(13000, 8000, 60, 0.06, 'flutter')]],
  // A turning wall going round: wood creaking on its pin, and the draught.
  spin: [[tri(150, 95, 22, 0.16, 'flutter')], [noise(1500, 4500, 18, 0.08)]],
  // A plate going down underfoot: a stone clunk.
  plate: [[tri(520, 330, 5, 0.22)], [noise(4000, 2500, 3, 0.07)]],
  // A portcullis dropping shut: iron on stone.
  shut: [[noise(1800, 450, 20, 0.22)], [tri(95, 40, 22, 0.28)]],
  // Spears thrusting up out of the floor: schwing.
  spear: [[noise(9000, 4000, 8, 0.12)], [pulse(700, 1400, 6, 0.08, 0.125)]],
  // The Wind-up Samurai's footstep: a heavy, hollow clank.
  clank: [[tri(75, 45, 10, 0.28)], [noise(2200, 900, 6, 0.12)]],
  // Its key winding it back up: a ratchet clicking round.
  wind: [[noise(3200, 3200, 14, 0.09, 'flutter')], [pulse(300, 380, 14, 0.06, 0.125, 'flutter')]],
  // Its blade: a long steel sweep, sharper than a staff's.
  slash: [[noise(15000, 2500, 12, 0.16)], [pulse(1250, 420, 10, 0.08, 0.125)]],
  clear: [],
  end: [],
};

/** Effects sounding at once (a two-layer effect takes two): four players'
 *  doings and the Great Lantern's besides. */
const FX_CHANNELS = 8;

interface FxChannel {
  stages: readonly LrFxStage[] | null;
  stage: number;
  /** Frames into the stage. */
  f: number;
  /** Frames since it was struck: one struck this frame is never given up. */
  age: number;
  left: number;
  right: number;
  osc: Osc;
}

/** Frames a channel has left to play. */
function framesLeft(ch: FxChannel): number {
  if (!ch.stages) return 0;
  let left = ch.stages[ch.stage]!.len - ch.f;
  for (let i = ch.stage + 1; i < ch.stages.length; i++) left += ch.stages[i]!.len;
  return left;
}

/** The level of a stage `f` frames in. */
function stageLevel(st: LrFxStage, f: number): number {
  const t = f / st.len;
  switch (st.env) {
    case 'hold':
      return st.vol * Math.min(1, (st.len - f) / 2);
    case 'flutter':
      return st.vol * (1 - t) * (f & 2 ? 0.45 : 1);
    default:
      return st.vol * (1 - t);
  }
}

/** The pitch of a stage `f` frames in. */
function stageHz(st: LrFxStage, f: number): number {
  let hz = st.from * Math.pow(st.to / st.from, f / st.len);
  if (st.arp) hz *= Math.pow(2, st.arp[(f >> 1) % st.arp.length]! / 12);
  return hz;
}

// ── Music ────────────────────────────────────────────────────────────────────

export interface LrTrack {
  wave: Wave;
  /** Pulse width (pulse only). */
  duty?: number;
  vol: number;
  /** [note, sixteenths] pairs: a MIDI number, 0 for a rest; on a noise track a drum (LR_DRUMS). */
  notes: readonly (readonly [number, number])[];
}

export interface LrTune {
  /** Frames a sixteenth lasts. */
  step: number;
  /** Round again at the end, or stop. */
  loop: boolean;
  /**
   * Where a page comes in: 'game' on the game's frame count (a stage's
   * theme, the same bar on every page), 'card' on the clear card's clock,
   * 'top' from bar one when the tune starts (a boss coming).
   */
  clock: 'game' | 'card' | 'top';
  tracks: readonly LrTrack[];
}

export type LrTuneId =
  | 'road' | 'town' | 'river' | 'grove' | 'spring' | 'snow' | 'kites' | 'castle' | 'boss' | 'samurai' | 'clear' | 'end';

/** Each stage's theme (and each town's). */
export const LR_STAGE_THEMES: Readonly<Record<LrStageId, LrTuneId>> = {
  road: 'road', 'post-town': 'town', river: 'river', grove: 'grove', 'hot-spring': 'spring', snow: 'snow', kites: 'kites',
  castle: 'castle',
};

/** A noise track's notes. */
export const LR_DRUMS = { kick: 1, snare: 2, hat: 3 } as const;
const { kick: K, snare: S, hat: H } = LR_DRUMS;

/** Each drum: the noise's shifts a second at the start and the end, frames, and its level against the track's. */
const DRUM: Readonly<Record<number, { from: number; to: number; len: number; gain: number }>> = {
  [K]: { from: 1200, to: 300, len: 5, gain: 1.4 },
  [S]: { from: 5000, to: 2500, len: 7, gain: 1 },
  [H]: { from: 15000, to: 12000, len: 2, gain: 0.6 },
};

type Notes = readonly (readonly [number, number])[];

const bar = (...notes: Notes): Notes => notes;
/** A bar of eighths. */
const eighths = (...notes: number[]): Notes => notes.map((n) => [n, 2] as const);
/** A bar of offbeat eighths: a rest, then the note, four times. */
const offbeats = (...notes: number[]): Notes => notes.flatMap((n) => [[0, 2], [n, 2]] as const);
const BEAT = eighths(K, H, S, H, K, H, S, H);
const FILL = eighths(K, H, S, S, K, S, S, S);
const DRIVE = eighths(K, H, K, H, S, H, K, H);
/** A bar of six-eight: the water running under a chord, up and back. */
const ripple = (root: number, third: number, fifth: number): Notes => eighths(root, third, fifth, root + 12, fifth, third);
/** A bar of six-eight in the bass: the root, then its fifth, a stroke of the oar each. */
const sway = (root: number): Notes => bar([root, 6], [root + 7, 6]);
const ROW = eighths(K, H, H, S, H, H);
const ROW_FILL = eighths(K, H, S, K, S, S);
/** A bar of a koto's slow rolls: two chords, each up from its root. */
const roll = (a: number, b: number, c: number): Notes => bar([a, 1], [b, 1], [c, 6], [a, 1], [b, 1], [c, 6]);
/** A bar of the bass in halves: the root, then its fifth. */
const halves = (root: number): Notes => bar([root, 8], [root + 7, 8]);
const STROLL = eighths(K, 0, H, 0, 0, 0, H, 0);
/** Footsteps in the dark: a low drum on the one, a tap or two after. */
const CREEP = eighths(K, 0, 0, H, 0, 0, H, 0);
const CREEP_FILL = eighths(K, 0, H, 0, K, H, S, H);
/** Kite Flight's beat: light, the hats like wind in the strings. */
const SKY = eighths(K, 0, H, H, S, 0, H, H);
const SKY_FILL = eighths(K, H, S, H, S, S, K, S);
/** The castle's: a clock's tick and tock. */
const TICK = eighths(K, H, 0, H, S, H, 0, H);
const TICK_FILL = eighths(K, H, S, H, S, S, S, S);
/** THE END's: a slow march home. */
const MARCH = eighths(K, 0, S, H, K, 0, S, H);
/** A bar of sixteenths, two notes ticking in turn: gears in a clock. */
const ticks = (a: number, b: number, pairs = 8): Notes => Array.from({ length: pairs }, () => [[a, 1], [b, 1]] as const).flat();
/** A bar of eighths in the bass, a pendulum from the root to its fifth and back. */
const pendulum = (root: number): Notes => eighths(root, root + 7, root, root + 7, root, root + 7, root, root + 7);

// D minor pentatonic with the festival's flattened second and sixth where
// the Great Lantern wants them. D4 = 62.
export const LR_TUNES: Readonly<Record<LrTuneId, LrTune>> = {
  // The road: a walking tune, eight bars at 150 to the beat, round and round.
  road: {
    step: 6,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.25, vol: 0.1,
        notes: [
          ...bar([74, 3], [74, 1], [72, 2], [69, 2], [67, 4], [69, 2], [72, 2]),
          ...bar([74, 3], [74, 1], [77, 2], [74, 2], [72, 6], [0, 2]),
          ...bar([69, 3], [69, 1], [67, 2], [65, 2], [62, 4], [65, 2], [67, 2]),
          ...bar([69, 6], [72, 2], [69, 4], [67, 2], [65, 2]),
          ...bar([74, 3], [74, 1], [72, 2], [69, 2], [67, 4], [69, 2], [72, 2]),
          ...bar([74, 3], [74, 1], [77, 2], [79, 2], [81, 6], [0, 2]),
          ...bar([79, 3], [79, 1], [77, 2], [74, 2], [72, 4], [74, 2], [77, 2]),
          ...bar([74, 4], [72, 2], [69, 2], [67, 2], [65, 2], [62, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.05,
        notes: [
          ...offbeats(65, 69, 65, 69),
          ...offbeats(65, 69, 64, 67),
          ...offbeats(62, 65, 60, 65),
          ...offbeats(60, 64, 59, 62),
          ...offbeats(65, 69, 65, 69),
          ...offbeats(65, 69, 64, 67),
          ...offbeats(62, 65, 60, 65),
          ...offbeats(60, 64, 62, 65),
        ],
      },
      {
        wave: 'tri', vol: 0.14,
        notes: [
          ...eighths(38, 38, 45, 38, 38, 45, 38, 45),
          ...eighths(38, 38, 45, 38, 36, 36, 43, 36),
          ...eighths(34, 34, 41, 34, 41, 41, 48, 41),
          ...eighths(45, 45, 52, 45, 43, 43, 50, 43),
          ...eighths(38, 38, 45, 38, 38, 45, 38, 45),
          ...eighths(38, 38, 45, 38, 36, 36, 43, 36),
          ...eighths(34, 34, 41, 34, 41, 41, 48, 41),
          ...eighths(45, 45, 52, 45, 38, 38, 45, 38),
        ],
      },
      {
        wave: 'noise', vol: 0.07,
        notes: [...BEAT, ...BEAT, ...BEAT, ...FILL, ...BEAT, ...BEAT, ...BEAT, ...FILL],
      },
    ],
  },
  // The post town at night: slow, plucked, the stalls open. D minor
  // pentatonic over Dm, F, C, Dm, Bb, C, Gm, Dm.
  town: {
    step: 7,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.125, vol: 0.09,
        notes: [
          ...bar([74, 2], [0, 2], [72, 2], [69, 2], [67, 4], [69, 4]),
          ...bar([72, 2], [0, 2], [69, 2], [67, 2], [65, 8]),
          ...bar([67, 2], [0, 2], [69, 2], [72, 2], [74, 4], [77, 4]),
          ...bar([74, 2], [72, 2], [69, 4], [0, 8]),
          ...bar([77, 2], [0, 2], [79, 2], [77, 2], [74, 4], [72, 4]),
          ...bar([74, 2], [0, 2], [72, 2], [69, 2], [67, 8]),
          ...bar([65, 2], [67, 2], [69, 2], [72, 2], [69, 4], [67, 4]),
          ...bar([62, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.25, vol: 0.04,
        notes: [
          ...roll(62, 65, 69), ...roll(60, 65, 69), ...roll(60, 64, 67), ...roll(62, 65, 69),
          ...roll(58, 62, 65), ...roll(60, 64, 67), ...roll(55, 58, 62), ...roll(62, 65, 69),
        ],
      },
      {
        wave: 'tri', vol: 0.12,
        notes: [
          ...halves(38), ...halves(41), ...halves(36), ...halves(38), ...halves(34), ...halves(36), ...halves(43), ...halves(38),
        ],
      },
      {
        wave: 'noise', vol: 0.05,
        notes: [...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL],
      },
    ],
  },
  // The river: a boat song in six-eight, sixteen bars, the second eight
  // higher as the sun comes up. F major, the road's relative key.
  river: {
    step: 6,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.09,
        notes: [
          ...bar([72, 4], [74, 2], [72, 4], [69, 2]),
          ...bar([67, 4], [65, 2], [67, 6]),
          ...bar([69, 4], [72, 2], [74, 4], [77, 2]),
          ...bar([74, 6], [72, 6]),
          ...bar([74, 4], [77, 2], [74, 4], [72, 2]),
          ...bar([69, 4], [67, 2], [65, 6]),
          ...bar([67, 4], [69, 2], [72, 4], [67, 2]),
          ...bar([65, 9], [0, 3]),
          ...bar([81, 4], [79, 2], [77, 4], [74, 2]),
          ...bar([77, 4], [74, 2], [72, 6]),
          ...bar([72, 4], [74, 2], [77, 4], [79, 2]),
          ...bar([81, 6], [79, 6]),
          ...bar([81, 4], [84, 2], [81, 4], [79, 2]),
          ...bar([77, 4], [79, 2], [74, 6]),
          ...bar([72, 4], [74, 2], [67, 4], [69, 2]),
          ...bar([65, 9], [0, 3]),
        ],
      },
      {
        // F, C, Dm, Bb, Gm, F, C, F; then Dm, Bb, F, C, Dm, Bb, C, F.
        wave: 'pulse', duty: 0.125, vol: 0.04,
        notes: [
          ...ripple(65, 69, 72), ...ripple(60, 64, 67), ...ripple(62, 65, 69), ...ripple(58, 62, 65),
          ...ripple(55, 58, 62), ...ripple(65, 69, 72), ...ripple(60, 64, 67), ...ripple(65, 69, 72),
          ...ripple(62, 65, 69), ...ripple(58, 62, 65), ...ripple(65, 69, 72), ...ripple(60, 64, 67),
          ...ripple(62, 65, 69), ...ripple(58, 62, 65), ...ripple(60, 64, 67), ...ripple(65, 69, 72),
        ],
      },
      {
        wave: 'tri', vol: 0.13,
        notes: [
          ...sway(41), ...sway(36), ...sway(38), ...sway(34), ...sway(43), ...sway(41), ...sway(36), ...sway(41),
          ...sway(38), ...sway(34), ...sway(41), ...sway(36), ...sway(38), ...sway(34), ...sway(36), ...sway(41),
        ],
      },
      {
        wave: 'noise', vol: 0.06,
        notes: [
          ...ROW, ...ROW, ...ROW, ...ROW, ...ROW, ...ROW, ...ROW, ...ROW_FILL,
          ...ROW, ...ROW, ...ROW, ...ROW, ...ROW, ...ROW, ...ROW, ...ROW_FILL,
        ],
      },
    ],
  },
  // The bamboo grove at midnight: slow and hushed, on the in scale (D Eb
  // G A Bb), a breathy lead over open fifths plucked like a koto.
  grove: {
    step: 8,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.25, vol: 0.08,
        notes: [
          ...bar([74, 6], [75, 2], [74, 4], [70, 4]),
          ...bar([69, 8], [0, 4], [67, 4]),
          ...bar([69, 4], [70, 4], [74, 6], [75, 2]),
          ...bar([74, 12], [0, 4]),
          ...bar([79, 6], [81, 2], [79, 4], [75, 4]),
          ...bar([74, 8], [70, 4], [69, 4]),
          ...bar([67, 4], [69, 4], [70, 4], [69, 4]),
          ...bar([62, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.035,
        notes: [
          ...roll(62, 69, 74), ...roll(63, 70, 75), ...roll(62, 69, 74), ...roll(55, 62, 67),
          ...roll(67, 74, 79), ...roll(63, 70, 75), ...roll(55, 62, 70), ...roll(62, 69, 74),
        ],
      },
      {
        wave: 'tri', vol: 0.12,
        notes: [
          ...halves(38), ...halves(39), ...halves(38), ...halves(43),
          ...halves(43), ...halves(39), ...halves(43), ...halves(38),
        ],
      },
      {
        wave: 'noise', vol: 0.05,
        notes: [...CREEP, ...CREEP, ...CREEP, ...CREEP, ...CREEP, ...CREEP, ...CREEP, ...CREEP_FILL],
      },
    ],
  },
  // Hot Spring Village: unhurried, in G major's pentatonic (the yo scale's
  // brightness), a flute over koto rolls, the drums barely there.
  spring: {
    step: 7,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.25, vol: 0.085,
        notes: [
          ...bar([74, 4], [76, 2], [74, 2], [71, 4], [69, 4]),
          ...bar([67, 6], [69, 2], [71, 8]),
          ...bar([74, 4], [76, 2], [79, 2], [76, 4], [74, 4]),
          ...bar([71, 12], [0, 4]),
          ...bar([76, 4], [79, 2], [76, 2], [74, 4], [71, 4]),
          ...bar([69, 6], [71, 2], [74, 8]),
          ...bar([71, 4], [69, 2], [67, 2], [64, 4], [67, 4]),
          ...bar([67, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.035,
        notes: [
          ...roll(55, 62, 67), ...roll(55, 62, 67), ...roll(48, 55, 64), ...roll(52, 59, 64),
          ...roll(48, 55, 60), ...roll(50, 57, 62), ...roll(52, 59, 64), ...roll(55, 62, 67),
        ],
      },
      {
        wave: 'tri', vol: 0.11,
        notes: [
          ...halves(43), ...halves(43), ...halves(36), ...halves(40), ...halves(36), ...halves(38), ...halves(40), ...halves(43),
        ],
      },
      {
        wave: 'noise', vol: 0.035,
        notes: [...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL, ...STROLL],
      },
    ],
  },
  // The Snow Pass: brisk, in A minor, the wind in a fast pulse under it.
  snow: {
    step: 6,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.085,
        notes: [
          ...bar([76, 2], [76, 2], [74, 2], [72, 2], [69, 4], [72, 4]),
          ...bar([74, 6], [72, 2], [69, 8]),
          ...bar([76, 2], [76, 2], [79, 2], [81, 2], [79, 4], [76, 4]),
          ...bar([74, 12], [0, 4]),
          ...bar([81, 2], [79, 2], [76, 2], [79, 2], [81, 4], [84, 4]),
          ...bar([83, 6], [79, 2], [76, 8]),
          ...bar([76, 2], [74, 2], [72, 2], [71, 2], [69, 4], [71, 2], [72, 2]),
          ...bar([69, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.03,
        notes: [
          ...offbeats(64, 69, 64, 69), ...offbeats(65, 69, 65, 69), ...offbeats(64, 69, 64, 69), ...offbeats(67, 71, 67, 71),
          ...offbeats(64, 69, 64, 69), ...offbeats(64, 67, 64, 67), ...offbeats(65, 69, 65, 69), ...offbeats(64, 69, 64, 69),
        ],
      },
      {
        wave: 'tri', vol: 0.13,
        notes: [
          ...eighths(45, 45, 52, 45, 45, 45, 52, 45), ...eighths(41, 41, 48, 41, 41, 41, 48, 41),
          ...eighths(45, 45, 52, 45, 45, 45, 52, 45), ...eighths(43, 43, 50, 43, 43, 43, 50, 43),
          ...eighths(45, 45, 52, 45, 45, 45, 52, 45), ...eighths(40, 40, 47, 40, 40, 40, 47, 40),
          ...eighths(41, 41, 48, 41, 41, 41, 48, 41), ...eighths(45, 45, 52, 45, 45, 45, 52, 45),
        ],
      },
      {
        wave: 'noise', vol: 0.05,
        notes: [...BEAT, ...BEAT, ...BEAT, ...FILL, ...BEAT, ...BEAT, ...BEAT, ...FILL],
      },
    ],
  },
  // Kite Flight: bright and soaring, in G major, the wind in the hats.
  kites: {
    step: 6,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.085,
        notes: [
          ...bar([74, 2], [79, 2], [81, 4], [79, 2], [76, 2], [74, 4]),
          ...bar([76, 2], [79, 2], [74, 8], [71, 4]),
          ...bar([74, 2], [79, 2], [81, 4], [83, 2], [81, 2], [79, 4]),
          ...bar([81, 12], [0, 4]),
          ...bar([83, 2], [86, 2], [83, 4], [81, 2], [79, 2], [76, 4]),
          ...bar([79, 4], [81, 2], [79, 2], [76, 8]),
          ...bar([74, 2], [76, 2], [79, 4], [81, 2], [83, 2], [81, 4]),
          ...bar([79, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.03,
        notes: [
          ...offbeats(71, 74, 71, 74), ...offbeats(72, 76, 72, 76), ...offbeats(71, 74, 71, 74), ...offbeats(69, 74, 69, 78),
          ...offbeats(71, 76, 71, 76), ...offbeats(72, 76, 72, 79), ...offbeats(69, 74, 69, 78), ...offbeats(71, 74, 79, 74),
        ],
      },
      {
        wave: 'tri', vol: 0.13,
        notes: [
          ...eighths(43, 50, 55, 50, 43, 50, 55, 50), ...eighths(48, 55, 60, 55, 48, 55, 60, 55),
          ...eighths(43, 50, 55, 50, 43, 50, 55, 50), ...eighths(50, 57, 62, 57, 50, 57, 62, 57),
          ...eighths(40, 47, 52, 47, 40, 47, 52, 47), ...eighths(48, 55, 60, 55, 48, 55, 60, 55),
          ...eighths(50, 57, 62, 57, 50, 57, 62, 57), ...eighths(43, 50, 55, 50, 43, 50, 43, 50),
        ],
      },
      {
        wave: 'noise', vol: 0.045,
        notes: [...SKY, ...SKY, ...SKY, ...SKY_FILL, ...SKY, ...SKY, ...SKY, ...SKY_FILL],
      },
    ],
  },
  // Clockwork Castle: a stately march in E minor, the gears ticking in
  // sixteenths under it and the bass swinging like a pendulum. Em, G, C, B,
  // Em, G, C to B, Em.
  castle: {
    step: 6,
    loop: true,
    clock: 'game',
    tracks: [
      {
        wave: 'pulse', duty: 0.25, vol: 0.085,
        notes: [
          ...bar([76, 4], [71, 2], [76, 2], [78, 2], [79, 2], [78, 4]),
          ...bar([76, 4], [74, 2], [71, 2], [74, 8]),
          ...bar([76, 4], [71, 2], [76, 2], [78, 2], [79, 2], [81, 4]),
          ...bar([79, 4], [78, 2], [76, 2], [75, 8]),
          ...bar([83, 4], [81, 2], [79, 2], [78, 2], [79, 2], [81, 4]),
          ...bar([79, 4], [78, 2], [76, 2], [74, 8]),
          ...bar([72, 4], [74, 2], [76, 2], [78, 2], [76, 2], [75, 4]),
          ...bar([76, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.03,
        notes: [
          ...ticks(71, 76), ...ticks(71, 74), ...ticks(72, 76), ...ticks(71, 75),
          ...ticks(71, 76), ...ticks(71, 74), ...ticks(72, 76, 4), ...ticks(71, 75, 4), ...ticks(71, 76),
        ],
      },
      {
        wave: 'tri', vol: 0.13,
        notes: [
          ...pendulum(40), ...pendulum(43), ...pendulum(36), ...pendulum(35),
          ...pendulum(40), ...pendulum(43), ...eighths(36, 43, 36, 43, 35, 42, 35, 42), ...pendulum(40),
        ],
      },
      {
        wave: 'noise', vol: 0.05,
        notes: [...TICK, ...TICK, ...TICK, ...TICK_FILL, ...TICK, ...TICK, ...TICK, ...TICK_FILL],
      },
    ],
  },
  // The Great Lantern: faster, on the festival scale, a pulse under it.
  boss: {
    step: 5,
    loop: true,
    clock: 'top',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.1,
        notes: [
          ...bar([74, 2], [75, 2], [74, 2], [70, 2], [67, 4], [70, 2], [74, 2]),
          ...bar([75, 2], [74, 2], [70, 2], [67, 2], [69, 8]),
          ...bar([74, 2], [75, 2], [74, 2], [70, 2], [67, 4], [70, 2], [74, 2]),
          ...bar([79, 2], [75, 2], [74, 2], [70, 2], [69, 4], [62, 4]),
          ...bar([81, 2], [82, 2], [81, 2], [77, 2], [74, 4], [77, 2], [81, 2]),
          ...bar([82, 2], [81, 2], [77, 2], [74, 2], [76, 8]),
          ...bar([81, 2], [82, 2], [81, 2], [77, 2], [74, 4], [77, 2], [81, 2]),
          ...bar([86, 2], [82, 2], [81, 2], [77, 2], [75, 4], [74, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.25, vol: 0.05,
        notes: [
          ...Array.from({ length: 4 * 8 }, () => [[62, 1], [0, 1]] as const).flat(),
          ...Array.from({ length: 4 * 8 }, () => [[69, 1], [0, 1]] as const).flat(),
        ],
      },
      {
        // The flattened step comes on the third beat, except under the held
        // notes of bars 2 and 6, where it waits for the last eighth.
        wave: 'tri', vol: 0.15,
        notes: [
          ...eighths(38, 38, 38, 38, 39, 39, 38, 38),
          ...eighths(38, 38, 38, 38, 38, 38, 39, 38),
          ...eighths(38, 38, 38, 38, 39, 39, 38, 38),
          ...eighths(38, 38, 34, 34, 45, 45, 43, 41),
          ...eighths(45, 45, 45, 45, 46, 46, 45, 45),
          ...eighths(45, 45, 45, 45, 45, 45, 46, 45),
          ...eighths(45, 45, 45, 45, 46, 46, 45, 45),
          ...eighths(45, 45, 41, 41, 39, 39, 38, 38),
        ],
      },
      {
        wave: 'noise', vol: 0.07,
        notes: [...DRIVE, ...DRIVE, ...DRIVE, ...FILL, ...DRIVE, ...DRIVE, ...DRIVE, ...FILL],
      },
    ],
  },
  // The Wind-up Samurai, the castle's last guard: hard and driving, in E
  // phrygian (the flattened second, F, grinding against E), the gears
  // whirring and the bass hammering eighths like a piston.
  samurai: {
    step: 5,
    loop: true,
    clock: 'top',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.09,
        notes: [
          ...bar([64, 2], [64, 2], [65, 2], [64, 2], [71, 4], [69, 2], [67, 2]),
          ...bar([65, 2], [64, 2], [62, 2], [64, 2], [64, 8]),
          ...bar([64, 2], [64, 2], [65, 2], [64, 2], [72, 4], [71, 2], [69, 2]),
          ...bar([71, 2], [72, 2], [71, 2], [69, 2], [71, 8]),
          ...bar([76, 2], [76, 2], [77, 2], [76, 2], [83, 4], [81, 2], [79, 2]),
          ...bar([77, 2], [76, 2], [74, 2], [76, 2], [76, 8]),
          ...bar([72, 2], [71, 2], [69, 2], [67, 2], [65, 4], [67, 2], [69, 2]),
          ...bar([71, 4], [65, 4], [64, 8]),
        ],
      },
      {
        wave: 'pulse', duty: 0.125, vol: 0.04,
        notes: [
          ...ticks(71, 76), ...ticks(71, 76), ...ticks(72, 76), ...ticks(71, 74),
          ...ticks(71, 76), ...ticks(71, 76), ...ticks(72, 77), ...ticks(71, 76),
        ],
      },
      {
        wave: 'tri', vol: 0.15,
        notes: [
          ...eighths(40, 40, 40, 40, 41, 41, 40, 40),
          ...eighths(40, 40, 40, 40, 40, 40, 41, 40),
          ...eighths(36, 36, 36, 36, 38, 38, 36, 36),
          ...eighths(35, 35, 35, 35, 36, 36, 35, 35),
          ...eighths(40, 40, 40, 40, 41, 41, 40, 40),
          ...eighths(40, 40, 40, 40, 40, 40, 41, 40),
          ...eighths(36, 36, 38, 38, 41, 41, 43, 43),
          ...eighths(35, 35, 41, 41, 40, 40, 40, 40),
        ],
      },
      {
        wave: 'noise', vol: 0.07,
        notes: [...DRIVE, ...DRIVE, ...DRIVE, ...FILL, ...DRIVE, ...DRIVE, ...DRIVE, ...FILL],
      },
    ],
  },
  // STAGE CLEAR: a fanfare, once, inside the card's time (CLEAR_FRAMES).
  clear: {
    step: 6,
    loop: false,
    clock: 'card',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.12,
        notes: [
          ...bar([62, 2], [65, 2], [69, 2], [74, 2], [0, 2], [74, 2], [77, 2], [81, 2]),
          ...bar([81, 4], [79, 2], [77, 2], [81, 8]),
          ...bar([0, 16]),
        ],
      },
      {
        wave: 'pulse', duty: 0.25, vol: 0.06,
        notes: [
          ...bar([0, 8], [69, 2], [0, 2], [72, 2], [74, 2]),
          ...bar([77, 4], [74, 2], [74, 2], [77, 8]),
          ...bar([0, 16]),
        ],
      },
      {
        wave: 'tri', vol: 0.14,
        notes: [
          ...bar([38, 4], [41, 4], [45, 4], [50, 4]),
          ...bar([38, 4], [43, 4], [38, 8]),
          ...bar([0, 16]),
        ],
      },
      {
        wave: 'noise', vol: 0.07,
        notes: [...eighths(K, H, S, H, K, H, S, H), ...bar([K, 4], [S, 4], [K, 8]), ...bar([0, 16])],
      },
    ],
  },
  // THE END: the road home, once, in D major at last (every stage before
  // it sat around D minor), inside the last card's time (END_FRAMES). D,
  // G to D, G, D, A, D.
  end: {
    step: 6,
    loop: false,
    clock: 'card',
    tracks: [
      {
        wave: 'pulse', duty: 0.5, vol: 0.11,
        notes: [
          ...bar([62, 2], [66, 2], [69, 2], [74, 6], [73, 2], [74, 2]),
          ...bar([76, 4], [74, 2], [71, 2], [69, 8]),
          ...bar([67, 2], [69, 2], [71, 2], [74, 6], [76, 2], [78, 2]),
          ...bar([79, 4], [78, 2], [76, 2], [78, 8]),
          ...bar([81, 4], [79, 2], [78, 2], [76, 4], [73, 4]),
          ...bar([74, 12], [0, 4]),
        ],
      },
      {
        wave: 'pulse', duty: 0.25, vol: 0.05,
        notes: [
          ...roll(62, 66, 69), ...bar([59, 1], [62, 1], [67, 6], [62, 1], [66, 1], [69, 6]), ...roll(59, 62, 67),
          ...roll(62, 66, 69), ...roll(61, 64, 69), ...bar([62, 1], [66, 1], [69, 1], [74, 9], [0, 4]),
        ],
      },
      {
        wave: 'tri', vol: 0.13,
        notes: [
          ...halves(38), ...bar([43, 8], [38, 8]), ...halves(43), ...halves(38), ...halves(45), ...bar([38, 12], [0, 4]),
        ],
      },
      {
        wave: 'noise', vol: 0.06,
        notes: [...MARCH, ...MARCH, ...MARCH, ...MARCH, ...FILL, ...bar([K, 4], [S, 4], [K, 4], [0, 4])],
      },
    ],
  },
};

/** How many sixteenths a tune lasts (its first track's; the tests check they all agree). */
export function tuneSteps(tune: LrTune): number {
  return tune.tracks[0]?.notes.reduce((n, [, steps]) => n + steps, 0) ?? 0;
}

/** Which tune the state calls for, or none. */
export function tuneFor(s: LrState): LrTuneId | null {
  if (s.phase === 'clear') return isTheEnd(s) ? 'end' : 'clear';
  const stage = s.boss.stage;
  if (stage === 'enter' || stage === 'fight') return s.boss.kind === 'samurai' ? 'samurai' : 'boss';
  if (stage === 'dying' || stage === 'done') return null;
  return LR_STAGE_THEMES[levelOf(s).id];
}

/** A note as the sequencer plays it: when it starts, in frames, and for how long. */
interface NoteEvent {
  at: number;
  len: number;
  note: number;
}

interface TrackState {
  track: LrTrack;
  events: NoteEvent[];
  /** Frames the track lasts. */
  length: number;
  /** The event at or before the position. */
  cursor: number;
  osc: Osc;
}

function trackStates(tune: LrTune): TrackState[] {
  return tune.tracks.map((track) => {
    const events: NoteEvent[] = [];
    let at = 0;
    for (const [note, steps] of track.notes) {
      const len = steps * tune.step;
      events.push({ at, len, note });
      at += len;
    }
    return { track, events, length: at, cursor: 0, osc: newOsc() };
  });
}

/** Frames into a note before its vibrato comes in. */
const VIBRATO_FROM = 12;

/** The pitch and level of a track at `pos` frames into its tune, or null for silence. */
function trackVoice(t: TrackState, pos: number): { hz: number; level: number } | null {
  const { events } = t;
  if (events.length === 0 || pos >= t.length) return null;
  if (pos < events[t.cursor]!.at) t.cursor = 0;
  while (t.cursor + 1 < events.length && events[t.cursor + 1]!.at <= pos) t.cursor++;
  const ev = events[t.cursor]!;
  if (ev.note === 0) return null;
  const f = pos - ev.at;
  if (t.track.wave === 'noise') {
    const drum = DRUM[ev.note];
    if (!drum || f >= drum.len) return null;
    const hz = drum.from * Math.pow(drum.to / drum.from, f / drum.len);
    return { hz, level: t.track.vol * drum.gain * (1 - f / drum.len) };
  }
  // The last frame is a gap, so a repeated note is heard twice.
  if (f >= ev.len - 1) return null;
  let hz = midiHz(ev.note);
  if (t.track.wave === 'pulse' && f >= VIBRATO_FROM) {
    hz *= 1 + 0.004 * Math.sin(((f - VIBRATO_FROM) * 2 * Math.PI * 5.5) / LR_SOUND_FPS);
  }
  return { hz, level: t.track.vol * (1 - 0.35 * (f / ev.len)) };
}

// ── The chip ─────────────────────────────────────────────────────────────────

/** Keep the mix inside −1..1: untouched up to the knee, squeezed above it. */
function limit(x: number): number {
  const a = Math.abs(x);
  if (a <= 0.7) return x;
  const over = a - 0.7;
  return Math.min(1, 0.7 + over / (1 + over * 3)) * Math.sign(x);
}

/** A voice this frame: its wave, pitch and level on each side. */
interface Voice {
  osc: Osc;
  wave: Wave;
  duty: number;
  hz: number;
  left: number;
  right: number;
}

export function createLanternRoadSound(sampleRate: number, opts: LrSoundOptions = {}): LrSoundChip {
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
  const music = opts.music ?? true;
  const perFrame = rate / LR_SOUND_FPS;
  /** Samples owed: a rate that doesn't divide by 60 (22050) renders 367 or 368 a frame and keeps time over a second. */
  let owed = 0;

  const channels: FxChannel[] = Array.from({ length: FX_CHANNELS }, () => ({
    stages: null, stage: 0, f: 0, age: 0, left: 0, right: 0, osc: newOsc(),
  }));
  let tune: LrTuneId | null = null;
  let tracks: TrackState[] = [];
  let pos = 0;
  const voices: Voice[] = [];

  const strike = (c: LrCue, cam: number): void => {
    const fx = LR_FX[c.kind];
    if (!fx || fx.length === 0) return;
    // Across the two tubes: constant power, scaled so the middle of the
    // picture is the table's level and a side is 3 dB over it.
    const pan = Math.max(-1, Math.min(1, ((c.x - cam) / LR_VIEW_W) * 2 - 1));
    const angle = ((pan + 1) * Math.PI) / 4;
    const left = Math.cos(angle) * Math.SQRT2;
    const right = Math.sin(angle) * Math.SQRT2;
    for (const layer of fx) {
      let ch = channels.find((k) => k.stages === null);
      if (!ch) {
        // All busy: the one nearest its end gives way, never one struck this
        // frame (then the layer is dropped instead).
        let nearest: FxChannel | null = null;
        for (const k of channels) if (k.age > 0 && (!nearest || framesLeft(k) < framesLeft(nearest))) nearest = k;
        if (!nearest) continue;
        ch = nearest;
      }
      ch.stages = layer;
      ch.stage = 0;
      ch.f = 0;
      ch.age = 0;
      ch.left = left;
      ch.right = right;
      resetOsc(ch.osc);
    }
  };

  return {
    frame(s, cues, push): void {
      // The music: which tune, and where in it.
      const want = music ? tuneFor(s) : null;
      if (want !== tune) {
        tune = want;
        tracks = want ? trackStates(LR_TUNES[want]) : [];
        // Where to come in: a stage's theme keeps the game's clock and the
        // fanfare the card's (CLEAR_FRAMES down to 0, END_FRAMES on THE
        // END's), so a page that first sees the card late never has it cut
        // off; a boss's starts as it comes.
        const length = tracks[0]?.length ?? 0;
        const clock = want ? LR_TUNES[want].clock : 'top';
        const card = isTheEnd(s) ? END_FRAMES : CLEAR_FRAMES;
        pos = clock === 'game' && length > 0 ? s.frame % length : clock === 'card' ? Math.max(0, card - s.phaseT) : 0;
      }
      // The effects: one of each kind a frame, the first of them.
      const seen = new Set<LrCueKind>();
      for (const c of cues) {
        if (seen.has(c.kind)) continue;
        seen.add(c.kind);
        strike(c, s.cam);
      }

      // This frame's voices.
      voices.length = 0;
      for (const t of tracks) {
        const v = trackVoice(t, pos);
        if (v) voices.push({ osc: t.osc, wave: t.track.wave, duty: t.track.duty ?? 0.5, hz: v.hz, left: v.level, right: v.level });
      }
      for (const ch of channels) {
        if (!ch.stages) continue;
        const st = ch.stages[ch.stage]!;
        const level = stageLevel(st, ch.f);
        voices.push({ osc: ch.osc, wave: st.wave, duty: st.duty, hz: stageHz(st, ch.f), left: level * ch.left, right: level * ch.right });
      }

      // The samples.
      owed += perFrame;
      const n = Math.floor(owed);
      owed -= n;
      for (let i = 0; i < n; i++) {
        let left = 0;
        let right = 0;
        for (const v of voices) {
          const x = osc(v.osc, v.wave, v.duty, v.hz, rate);
          left += x * v.left;
          right += x * v.right;
        }
        push(limit(left), limit(right));
      }

      // On to the next frame.
      if (tune) {
        const length = tracks[0]?.length ?? 0;
        pos++;
        if (LR_TUNES[tune].loop && length > 0 && pos >= length) pos -= length;
      }
      for (const ch of channels) {
        if (!ch.stages) continue;
        ch.age++;
        if (++ch.f >= ch.stages[ch.stage]!.len) {
          ch.f = 0;
          if (++ch.stage >= ch.stages.length) ch.stages = null;
        }
      }
    },
  };
}

/** Frames the STAGE CLEAR jingle lasts: it must finish inside the card (CLEAR_FRAMES), which the tests check. */
export const LR_CLEAR_JINGLE_FRAMES = tuneSteps(LR_TUNES.clear) * LR_TUNES.clear.step;

/** Frames THE END's tune lasts: inside its card (END_FRAMES), which the tests check. */
export const LR_END_TUNE_FRAMES = tuneSteps(LR_TUNES.end) * LR_TUNES.end.step;
