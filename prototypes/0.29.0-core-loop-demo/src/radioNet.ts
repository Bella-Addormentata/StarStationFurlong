/**
 * 📻 The radio of a station as this computer has it open (radio.ts): who else has theirs on and on which channel, the player's own word
 * every two seconds, and the voices on the player's channel, in and out.
 *
 * All of it goes over the media lane of one shared record, from node to node, as the sound of a call does. Nothing is written down.
 * The record is open while the radio is on, and while the player only looks who is there.
 *
 * Pinned by radioNet.test.ts, with a stand-in for the network.
 */

import type { VoiceLine } from './callAudio';
import { ReplayWindow, openVoice, sealVoice } from './callCore';
import {
  GONE_MS, SPEAKS_MS, WORD_MS, Words, channelOf, isChannel, isHeardOn, isWord, newSession, radioVoiceKey, recordOfRadio, shortOf, voiceKind,
  type Light, type Word,
} from './radio';

/** The record, open. (callLink.ts CallLink is one.) */
export interface RadioLink {
  sendMedia(bytes: Uint8Array): void;
  /** What the others sent: [8-byte sender lane][frame]. */
  onMedia(fn: (bytes: Uint8Array) => void): void;
  /** Settles if it goes by itself. */
  lost?: Promise<void>;
  close(): Promise<void>;
}

export interface RadioNetDeps {
  pub(): string;
  name(): string;
  sign(bytes: Uint8Array): string;
  isSigned(pub: string, bytes: Uint8Array, sig: string): Promise<boolean> | boolean;
  isBlocked(pub: string): boolean;
  open(record: { id: string; nodeKeyB64: string }): Promise<RadioLink>;
  now?: () => number;
}

/** Somebody else who has their radio on. */
export interface Person {
  pub: string;
  name: string;
  channel: number;
  isMuted: boolean;
  /** Do they hear the player? */
  hearsUs: boolean;
  isSpeaking: boolean;
}

interface Other {
  word: Word;
  /** When the last word came, and the last of their voice, by our clock. */
  wordAt: number;
  voiceAt: number;
  key: Promise<CryptoKey>;
  played: ReplayWindow;
}

const TICK_MS = 250;
const LANE = 8;
const laneOf = (bytes: Uint8Array): string => String.fromCharCode(...bytes.subarray(0, LANE));
/** One lane says no more than so many words in a second: each is a signature to check. */
const WORDS_A_SECOND = 6;
/** So many others at most, and so many lanes. */
const MOST = 64;
/** A record that didn't open is tried again after so long, and then twice that, ms. */
const [RETRY_MS, RETRY_MOST_MS] = [4_000, 60_000];

export class RadioNet implements VoiceLine {
  private radioKey: string | null = null;
  private words: Words | null = null;
  private link: RadioLink | null = null;
  /** Another number each time that it is tuned to something else: what still comes for the one before is dropped. */
  private turn = 0;
  private retryIn = RETRY_MS;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private clock: ReturnType<typeof setInterval> | null = null;

  private isOn = false;
  private channel = 1;
  private isMuted = false;
  private session = newSession();
  private ownKey: Promise<CryptoKey> | null = null;
  private toldAt = 0;
  private tickedAt = 0;
  private lastAt = 0;

  private readonly others = new Map<string, Other>();
  private readonly lanes = new Map<string, { session: string; since: number; many: number }>();
  /** When the newest word of each session was from, also of those who are gone: none counts twice. */
  private readonly newest = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly voices = new Set<(who: string, counter: number, frame: Uint8Array) => void>();
  /** Told by which session a voice went that is gone. */
  onGone: (who: string) => void = () => {};
  private seen = '';
  /** Why the record isn't open, as whoever opens it says, or ''. */
  problem = '';

  constructor(private readonly deps: RadioNetDeps) {}
  private now = (): number => (this.deps.now ?? Date.now)();

  // ── Tuning ─────────────────────────────────────────────────────────────────

  /** Go over this radio from now on, or over none. */
  tune(radioKey: string | null): void {
    if (radioKey === this.radioKey) return;
    this.leave();
    this.radioKey = radioKey;
    this.problem = '';
    if (radioKey === null) return this.tell();
    this.words = new Words(radioKey);
    this.renew();
    this.retryIn = RETRY_MS;
    this.tickedAt = this.now();
    this.clock = setInterval(() => this.tick(), TICK_MS);
    void this.connect(this.turn);
    this.tell();
  }
  private leave(): void {
    this.turn++;
    if (this.link) this.partWith(this.link);
    this.link = null;
    if (this.retry) clearTimeout(this.retry);
    if (this.clock) clearInterval(this.clock);
    this.retry = this.clock = null;
    for (const who of [...this.others.keys()]) this.drop(who);
    this.lanes.clear();
    this.words = null;
  }
  /** The others hear that the player is off it, before it closes. */
  private partWith(link: RadioLink): void {
    void (this.isOn ? this.sayWord(link, 0) : Promise.resolve()).finally(() => void link.close().catch(() => {}));
  }
  /** (A voice never goes twice under one key.) */
  private renew(): void {
    this.session = newSession();
    this.ownKey = this.radioKey === null ? null : radioVoiceKey(this.radioKey, { pub: this.deps.pub(), session: this.session });
  }
  private async connect(turn: number): Promise<void> {
    try {
      const link = await this.deps.open(recordOfRadio(this.radioKey!));
      if (turn !== this.turn) return void link.close().catch(() => {});
      this.link = link;
      this.problem = '';
      this.retryIn = RETRY_MS;
      link.onMedia((bytes) => { if (turn === this.turn) void this.take(bytes, turn); });
      void link.lost?.then(() => {
        if (turn !== this.turn || this.link !== link) return;
        this.link = null;
        void link.close().catch(() => {});
        this.again(turn);
        this.tell();
      });
      this.say();
    } catch (e) {
      if (turn === this.turn) {
        this.problem = String((e as Error)?.message ?? e).slice(0, 80);
        console.warn('[radio] the record did not open:', e);
        this.again(turn);
      }
    }
    this.tell();
  }
  private again(turn: number): void {
    this.retry = setTimeout(() => { if (turn === this.turn) void this.connect(turn); }, this.retryIn);
    this.retryIn = Math.min(RETRY_MOST_MS, 2 * this.retryIn);
  }

  /** What the player's own is set to. (Off: they only look who is there.) */
  set({ isOn, channel, isMuted }: { isOn: boolean; channel: number; isMuted: boolean }): void {
    if (isOn === this.isOn && channel === this.channel && isMuted === this.isMuted) return;
    if (!isOn && this.isOn && this.link) void this.sayWord(this.link, 0);
    [this.isOn, this.channel, this.isMuted] = [isOn, isChannel(channel) ? channel : 1, isMuted];
    this.say();
    this.tell();
  }

  // ── Words ──────────────────────────────────────────────────────────────────

  private sayIfDue(): void {
    const now = this.now();
    if (now - this.toldAt >= WORD_MS || now < this.toldAt) this.say();
  }
  private say(): void {
    if (!this.isOn || !this.link) return;
    this.toldAt = this.now();
    void this.sayWord(this.link, this.channel);
  }
  private async sayWord(link: RadioLink, channel: number): Promise<void> {
    const words = this.words;
    if (!words) return;
    // (Each is newer than the one before, however fast they come.)
    this.lastAt = Math.max(this.lastAt + 1, this.now());
    const { session, isMuted, lastAt: at } = this;
    const hears = [...new Set([...this.others.values()].map(({ word }) => shortOf(word.pub)))];
    try {
      link.sendMedia(await words.seal({ pub: this.deps.pub(), name: this.deps.name(), channel, isMuted, session, at, hears }, this.deps.sign));
    } catch (e) {
      console.warn('[radio] a word did not go out:', e);
    }
  }
  private tick(): void {
    const now = this.now();
    // (A computer that was busy, or a page that nobody looked at, comes to this late, and to what the others sent meanwhile later still: they
    // are not gone for that.)
    const late = now - this.tickedAt - TICK_MS;
    this.tickedAt = now;
    if (late > TICK_MS) for (const other of this.others.values()) other.wordAt += late;
    this.sayIfDue();
    for (const [who, { wordAt, voiceAt }] of [...this.others]) if (now - Math.max(wordAt, voiceAt) > GONE_MS) this.drop(who);
    this.tell();
  }
  private drop(who: string): void {
    if (this.others.delete(who)) this.onGone(who);
    for (const [lane, { session }] of [...this.lanes]) if (session === who) this.lanes.delete(lane);
  }

  private async take(bytes: Uint8Array, turn: number): Promise<void> {
    if (bytes.length <= LANE) return;
    const [lane, frame] = [laneOf(bytes), bytes.subarray(LANE)];
    if (isWord(frame)) await this.takeWord(lane, frame, turn);
    else await this.takeVoice(lane, frame, turn);
  }
  private async takeWord(lane: string, frame: Uint8Array, turn: number): Promise<void> {
    const now = this.now();
    let from = this.lanes.get(lane);
    if (!from) {
      if (this.lanes.size >= 2 * MOST) return;
      this.lanes.set(lane, (from = { session: '', since: now, many: 0 }));
    }
    if (Math.abs(now - from.since) >= 1000) [from.since, from.many] = [now, 0];
    if (++from.many > WORDS_A_SECOND) return;
    const word = await this.words!.open(frame, now, this.deps.isSigned);
    if (turn !== this.turn) return;
    if (!word || word.pub === this.deps.pub() || this.deps.isBlocked(word.pub) || word.at <= (this.newest.get(word.session) ?? 0)) {
      if (from.session === '') this.lanes.delete(lane);
      return;
    }
    this.newest.delete(word.session);
    this.newest.set(word.session, word.at);
    if (this.newest.size > 4 * MOST) this.newest.delete(this.newest.keys().next().value!);
    if (word.channel === 0) return this.drop(word.session), this.tell();
    const other = this.others.get(word.session);
    if (!other && this.others.size >= MOST) return;
    if (other) Object.assign(other, { word, wordAt: now });
    else this.others.set(word.session, { word, wordAt: now, voiceAt: -Infinity, key: radioVoiceKey(this.radioKey!, word), played: new ReplayWindow() });
    from.session = word.session;
    this.lanes.set(lane, from);
    // (Whoever is new hears of the player at once, and not only with the next word.)
    // (And a page that nobody looks at gets its clock only now and then, but every word that comes.)
    if (!other) this.say();
    else this.sayIfDue();
    this.tell();
  }

  // ── Voices ─────────────────────────────────────────────────────────────────

  private async takeVoice(lane: string, frame: Uint8Array, turn: number): Promise<void> {
    const channel = channelOf(frame);
    const who = this.lanes.get(lane)?.session;
    const other = who ? this.others.get(who) : undefined;
    if (!this.isOn || channel !== this.channel || !other || this.deps.isBlocked(other.word.pub)) return;
    const got = await openVoice(frame, await other.key, voiceKind(channel));
    if (!got || turn !== this.turn || channel !== this.channel || !other.played.accept(got.counter)) return;
    other.voiceAt = this.now();
    for (const fn of [...this.voices]) fn(who!, got.counter, got.frame);
    this.tell();
  }
  onVoice(fn: (who: string, counter: number, frame: Uint8Array) => void): () => void {
    this.voices.add(fn);
    return () => { this.voices.delete(fn); };
  }
  /** (While nobody else is on the channel, nothing is sent.) */
  canSendVoice(): boolean {
    return this.isOn && this.link !== null && [...this.others.values()].some(({ word }) => word.channel === this.channel);
  }
  async sendVoice(frame: Uint8Array, counter: number): Promise<void> {
    const { link, channel, ownKey } = this;
    if (!this.canSendVoice() || !ownKey) return;
    const sealed = await sealVoice(frame, counter, await ownKey, voiceKind(channel));
    if (this.link === link && this.isOn && this.channel === channel) link!.sendMedia(sealed);
  }

  // ── What there is to see ───────────────────────────────────────────────────

  /** Everybody else with their radio on, by name. (One who has it on at two computers is there once.) */
  people(): Person[] {
    const [now, us] = [this.now(), shortOf(this.deps.pub())];
    const people = new Map<string, Person>();
    for (const { word, voiceAt } of [...this.others.values()].sort((a, b) => a.word.at - b.word.at)) {
      const { pub, name, channel, isMuted, hears } = word;
      if (this.deps.isBlocked(pub)) continue;
      people.set(pub, { pub, name, channel, isMuted, hearsUs: hears.includes(us), isSpeaking: channel === this.channel && now - voiceAt < SPEAKS_MS });
    }
    return [...people.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.pub < b.pub ? -1 : 1));
  }
  light(): Light {
    if (!this.isOn) return 'off';
    if (!this.link) return 'looking';
    return isHeardOn(this.channel, this.deps.pub(), [...this.others.values()].map(({ word }) => word)) ? 'linked' : 'alone';
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  /** (Only where there is something else to see.) */
  private tell(): void {
    const seen = JSON.stringify([this.radioKey, this.isOn, this.channel, this.isMuted, this.light(), this.problem, this.people()]);
    if (seen === this.seen) return;
    this.seen = seen;
    for (const fn of [...this.listeners]) fn();
  }
}
