/**
 * 📻 The player's radio (radio.ts): whether it is on, which of the nine channels it is on, and who can hear them.
 *
 * One rule for the microphone, wherever the player is: **with the phone in a dock, their hands are free**, and it goes out when they speak
 * (voiceGate.ts). That is so in a space suit, which has the phone on its chest, at a helm and at a computer desk (phoneDock.ts). **With the
 * phone in their hand they hold a button to talk.** Once it is on they go on hearing the others with the phone put away.
 *
 * A space suit has it on as one gets in, on the channel that was picked last, unless the player turned it off in a suit before. What they do
 * with it in a suit says nothing about the phone in their hand.
 *
 * A call goes first: while there is one the radio is silent both ways, and the others see that the player is off it.
 *
 * Pinned by radioHere.test.ts.
 */

import { isChannel, type Light } from './radio';
import type { Person } from './radioNet';

/** The radio of the station that the player is at, or of the ship if that is at none. */
export interface RadioPlace {
  name: string;
  /** Null: this game has not got its key yet. */
  key: string | null;
}

export interface RadioDeps {
  /** What goes over it (radioNet.ts RadioNet). */
  net: {
    tune(key: string | null): void;
    set(own: { isOn: boolean; channel: number; isMuted: boolean }): void;
    people(): Person[];
    light(): Light;
    readonly problem: string;
    onChange(fn: () => void): () => void;
  };
  /** Its sound (callAudio.ts CallSound). */
  sound: {
    start(): Promise<void>;
    stop(): void;
    syncMic(): void;
    isSending(): boolean;
    pushToTalk: boolean;
    talking: boolean;
    note: string;
  };
  /** The microphone (callMedia.ts). */
  media: { startMic(who: string): Promise<void>; stopMic(who: string): void; micOn(): boolean; micNote: string; onChange(fn: () => void): () => void };
  place(): RadioPlace;
  isInSuit(): boolean;
  isDocked(): boolean;
  isOnCall(): boolean;
  /** Is the RADIO page of the phone to be seen? */
  isPageUp(): boolean;
  /** It was turned to another channel, on or off. */
  click?(): void;
  now?: () => number;
  store?: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface RadioView {
  place: string;
  isOn: boolean;
  isInSuit: boolean;
  /** The phone is in a dock. */
  isHandsFree: boolean;
  channel: number;
  light: Light;
  isMuted: boolean;
  /** The player's own voice goes out right now. */
  isSending: boolean;
  /** Who else has theirs on, on all the channels. */
  people: readonly Person[];
  /** Why it doesn't work: the station's key is missing, a call has the microphone, or there is no way to the others. */
  why: 'key' | 'call' | 'link' | null;
  /** What whoever opens the way to the others says about it. */
  problem: string;
  /** What is wrong with the microphone or the sound, or ''. */
  note: string;
}

interface Kept { channel: number; isOn: boolean; suitIsOn: boolean; isMuted: boolean }
const KEPT = 'ssf-radio';
/** It stays open so long after the player last looked at who is there, ms. */
const LINGER_MS = 30_000;
/** Who has the microphone on (callMedia.ts). */
const US = 'radio';

export class RadioHere {
  private kept: Kept = { channel: 1, isOn: false, suitIsOn: true, isMuted: false };
  /** Which radio, as of the last time that it was seen to. */
  private at: RadioPlace = { name: '', key: null };
  private pageAt = -Infinity;
  private hasMic = false;
  /** They have held the button before, so the microphone may be on as soon as the page is up: the first word is not lost then. */
  private hasTalked = false;
  private sounds = false;
  private readonly listeners = new Set<() => void>();
  private seen = '';

  constructor(private readonly deps: RadioDeps) {
    try {
      const { channel, isOn, suitIsOn, isMuted } = Object(JSON.parse(deps.store?.getItem(KEPT) ?? '{}')) as Record<string, unknown>;
      this.kept = { channel: isChannel(channel) ? channel : 1, isOn: isOn === true, suitIsOn: suitIsOn !== false, isMuted: isMuted === true };
    } catch {
      /* as it comes */
    }
    deps.net.onChange(() => this.tell());
    deps.media.onChange(() => this.tend());
  }
  private keep(): void {
    try {
      this.deps.store?.setItem(KEPT, JSON.stringify(this.kept));
    } catch {
      /* for this visit only */
    }
  }

  // ── What the player does ───────────────────────────────────────────────────

  isOn(): boolean {
    return this.deps.isInSuit() ? this.kept.suitIsOn : this.kept.isOn;
  }
  turn(on: boolean): void {
    if (on === this.isOn()) return;
    if (this.deps.isInSuit()) this.kept.suitIsOn = on;
    else this.kept.isOn = on;
    this.changed();
  }
  /** To that channel. (In a suit that turns it on, too: there is nothing else to press.) */
  pick(channel: number): void {
    if (!isChannel(channel)) return;
    if (this.deps.isInSuit()) this.kept.suitIsOn = true;
    this.kept.channel = channel;
    this.changed();
  }
  /** The next one up or down, around the nine. */
  step(by: 1 | -1): void {
    this.pick(((this.kept.channel - 1 + by + 9) % 9) + 1);
  }
  /** Hold the open microphone back, or let it go again. That asks for one that was not allowed, once more. */
  mute(is = !this.kept.isMuted): void {
    this.kept.isMuted = is;
    if (!is && this.hasMic && !this.deps.media.micOn()) this.letGoOfMic();
    this.changed();
  }
  /** They hold the button to talk, or have let go of it. (callAudio.ts bindHoldToTalk has the microphone wait for that.) */
  held(): void {
    if (this.hasTalked) return;
    this.hasTalked = true;
    this.tend();
  }
  private changed(): void {
    this.keep();
    this.deps.click?.();
    this.tend();
  }

  // ── Seeing to it ───────────────────────────────────────────────────────────

  /** Twice a second, and whenever something changes. */
  tend(): void {
    const { net, sound, media } = this.deps;
    const now = (this.deps.now ?? Date.now)();
    if (this.deps.isPageUp()) this.pageAt = now;
    this.at = this.deps.place();
    const { key } = this.at;
    const isOn = this.isOn();
    net.tune(isOn || now - this.pageAt < LINGER_MS ? key : null);
    const goes = isOn && key !== null && !this.deps.isOnCall();
    const handsFree = this.isHandsFree();
    net.set({ isOn: goes, channel: this.kept.channel, isMuted: this.isHeldBack() });

    sound.pushToTalk = !handsFree;
    if (goes !== this.sounds) {
      this.sounds = goes;
      if (goes) void sound.start().then(() => this.tell());
      else {
        sound.stop();
        sound.talking = false;
      }
    }
    const needsMic = goes && (handsFree ? !this.kept.isMuted || this.hasMic : this.hasTalked && this.deps.isPageUp());
    if (needsMic && !this.hasMic) {
      this.hasMic = true;
      void media.startMic(US);
    } else if (!needsMic) this.letGoOfMic();
    if (goes) sound.syncMic();
    this.tell();
  }
  private letGoOfMic(): void {
    if (!this.hasMic) return;
    this.hasMic = false;
    this.deps.media.stopMic(US);
  }
  private isHandsFree(): boolean {
    return this.deps.isInSuit() || this.deps.isDocked();
  }
  /** Is the open microphone held back? (Whoever holds a button doesn't need that.) */
  isHeldBack(): boolean {
    return this.isHandsFree() && this.kept.isMuted;
  }

  view(): RadioView {
    const { net, sound, media } = this.deps;
    const { name, key } = this.at;
    const isOn = this.isOn();
    return {
      place: name, isOn, isInSuit: this.deps.isInSuit(), isHandsFree: this.isHandsFree(), channel: this.kept.channel,
      light: isOn && key !== null ? net.light() : 'off',
      isMuted: this.isHeldBack(), isSending: isOn && sound.isSending(), people: key === null ? [] : net.people(),
      why: key === null ? 'key' : isOn && this.deps.isOnCall() ? 'call' : net.problem ? 'link' : null,
      problem: net.problem,
      note: isOn ? sound.note || (this.hasMic && !media.micOn() ? media.micNote : '') : '',
    };
  }
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  private tell(): void {
    const seen = JSON.stringify(this.view());
    if (seen === this.seen) return;
    this.seen = seen;
    for (const fn of [...this.listeners]) fn();
  }
}
