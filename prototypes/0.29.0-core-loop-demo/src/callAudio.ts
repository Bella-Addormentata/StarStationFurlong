/**
 * 🔊 A call's sound (the plan's slice 4): the microphone, through the voice
 * change picked in the avatar menu (voiceChange.ts), encoded as Opus in the
 * browser (WebCodecs), sealed for the call (calls.ts sendVoice) and sent on
 * the node's media lane; the far voices decoded and played through a small
 * buffer. Mute and push-to-talk stop frames at the source.
 *
 * 📻 The radio of a station (radioHere.ts) goes the same way, over a line of its
 * own, with an open microphone behind a voice gate (voiceGate.ts).
 *
 * Browsers without WebCodecs' audio encoder (Firefox on Android, older
 * Safari) still make and take calls: the fox moves with the face and the
 * voice's loudness, and the screen says sound is not in this browser.
 */

import { getCalls } from './calls';
import { callMedia } from './callMedia';
import { EARLY_FRAMES, VoiceGate, loudnessDb } from './voiceGate';
import { loadVoice, loadVoiceWorklets, voiceSettings, type VoiceId } from './voiceChange';

/** Opus at this rate: a clear voice in about 24 kbit/s. */
const BITRATE = 24_000;
const RATE = 48_000;
/** Microseconds in one frame. */
const FRAME_US = 20_000;

/** Can this browser send and play a call's sound? */
export function soundSupported(): boolean {
  return typeof AudioEncoder !== 'undefined' && typeof AudioDecoder !== 'undefined' && typeof AudioWorkletNode !== 'undefined';
}

/** A frame missing from a far voice is waited for this long, then skipped. */
const HOLD_MS = 40;
/** A frame this far ahead of the one awaited starts a new burst of speech
 *  (frames stop while someone is silent, muted or not holding to talk). */
const NEW_BURST = 10;

/** What the sound goes over: a call (calls.ts), or the radio (radioNet.ts). */
export interface VoiceLine {
  canSendVoice(): boolean;
  /** One encoded frame of the player's voice to the others. */
  sendVoice(frame: Uint8Array, counter: number): Promise<void>;
  /** Theirs, by who says it. */
  onVoice(fn: (who: string, counter: number, frame: Uint8Array) => void): () => void;
}

export interface CallSoundKind {
  /** The line there is now. */
  line(): VoiceLine | null;
  /** Is the player's own voice held back? */
  isMuted(): boolean;
  /** Where the far voices come out; the speakers if it says nothing. */
  out?(ctx: AudioContext): AudioNode;
  /** An open microphone sends only what is loud enough to be a voice (while `isOpen`). */
  gate?: { isOpen(): boolean; othersSpeak(): boolean };
}

interface Far {
  dec: AudioDecoder;
  broken: boolean;
  /** The next frame to decode, or null before the first. */
  next: number | null;
  /** Frames come out of order now and then: Opus decodes them in order. */
  held: Map<number, Uint8Array>;
  holdTimer: ReturnType<typeof setTimeout> | null;
}

export class CallSound {
  private calls: VoiceLine | null = null;
  private ctx: AudioContext | null = null;
  private changer: AudioWorkletNode | null = null;
  private tap: AudioWorkletNode | null = null;
  private player: AudioWorkletNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private sendingFrom: MediaStream | null = null;
  private enc: AudioEncoder | null = null;
  private far = new Map<string, Far>();
  private unVoice: (() => void) | null = null;
  /** Counts every 20 ms frame this page ever sends, from a random place, and
   *  never goes back: a call's sound key never seals two frames under one
   *  counter, even when the microphone stops and starts mid-call. */
  private frameNo = Math.floor(Math.random() * 1e6);
  private running = false;
  private starting: Promise<void> | null = null;
  /** Bumped by stop(): a start still loading when the call ended gives up. */
  private gen = 0;
  private voice: VoiceId = 'tuned';
  /** Push-to-talk: frames go only while `talking`. */
  pushToTalk = false;
  talking = false;
  /** Why sound is off, for the screen ('' while it runs). */
  note = '';
  private readonly gate = new VoiceGate();
  /** What came while the gate was shut, the last few frames of it. */
  private early: { n: number; samples: Float32Array }[] = [];
  private sentAt = -Infinity;

  constructor(private readonly kind: CallSoundKind = { line: getCalls, isMuted: () => callMedia.muted() }) {}

  /** Did some of the player's own voice go out just now? */
  isSending(): boolean {
    return performance.now() - this.sentAt < 250;
  }
  /** Somebody is gone: what plays their voice isn't needed any more. */
  forget(who: string): void {
    const far = this.far.get(who);
    if (far) this.dropFar(who, far);
  }

  isRunning(): boolean {
    return this.running;
  }

  /** Start sound for the call on now: the far voices always, our own voice
   *  too once the microphone is on (syncMic follows it after). */
  start(): Promise<void> {
    if (this.running) {
      this.syncMic();
      return Promise.resolve();
    }
    if (!this.starting) {
      const p: Promise<void> = this.begin(this.gen).finally(() => {
        if (this.starting === p) this.starting = null;
      });
      this.starting = p;
    }
    return this.starting;
  }

  private async begin(gen: number): Promise<void> {
    if (!soundSupported()) {
      this.note = 'SOUND IS NOT IN THIS BROWSER';
      return;
    }
    const calls = this.kind.line();
    const ctx = callMedia.ensureAudioContext();
    if (!calls || !ctx) return;
    try {
      await loadVoiceWorklets(ctx);
    } catch (e) {
      console.warn('[callAudio] worklets failed:', e);
      if (gen === this.gen) this.note = 'SOUND COULD NOT START';
      return;
    }
    // Hung up while the worklets loaded: nothing is made.
    if (gen !== this.gen || this.kind.line() !== calls) return;
    this.calls = calls;
    this.ctx = ctx;
    this.voice = loadVoice();
    const player = new AudioWorkletNode(ctx, 'ssf-voice-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    player.connect(this.kind.out?.(ctx) ?? ctx.destination);
    this.player = player;
    this.unVoice = calls.onVoice((pub, counter, frame) => this.hear(pub, counter, frame));
    this.running = true;
    this.note = '';
    this.syncMic();
  }

  /** Send our voice while the microphone is on, and stop when it goes. */
  syncMic(): void {
    if (!this.running || !this.ctx) return;
    const mic = callMedia.micStream();
    if (mic === this.sendingFrom) return;
    this.stopSending();
    if (mic) this.startSending(this.ctx, mic);
  }

  private startSending(ctx: AudioContext, mic: MediaStream): void {
    const enc = new AudioEncoder({
      output: (chunk) => {
        if (chunk.byteLength < 3) return; // silence (DTX): nothing to send
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        void this.calls?.sendVoice(bytes, Math.round(chunk.timestamp / FRAME_US) >>> 0);
      },
      error: (e) => {
        console.warn('[callAudio] encoder:', e);
        this.note = 'SOUND STOPPED';
      },
    });
    try {
      enc.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: BITRATE });
    } catch (e) {
      console.warn('[callAudio] no opus encoder:', e);
      this.note = 'SOUND IS NOT IN THIS BROWSER';
      try {
        enc.close();
      } catch {
        /* already closed */
      }
      return;
    }
    const src = ctx.createMediaStreamSource(mic);
    const changer = new AudioWorkletNode(ctx, 'ssf-voice-changer', { processorOptions: voiceSettings(this.voice), numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const tap = new AudioWorkletNode(ctx, 'ssf-voice-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
    src.connect(changer);
    changer.connect(tap);
    this.src = src;
    this.changer = changer;
    this.tap = tap;
    this.enc = enc;
    this.sendingFrom = mic;
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const samples = e.data;
      const n = this.frameNo++;
      if (!this.enc || this.enc.state !== 'configured') return;
      if (this.kind.isMuted() || (this.pushToTalk && !this.talking) || !this.calls?.canSendVoice()) {
        this.early = [];
        this.gate.shut();
        return;
      }
      if (this.kind.gate?.isOpen() && !this.gate.hears(loudnessDb(samples), this.kind.gate.othersSpeak())) {
        this.early.push({ n, samples });
        if (this.early.length > EARLY_FRAMES) this.early.shift();
        return;
      }
      for (const one of [...this.early.splice(0), { n, samples }]) this.encode(this.enc, ctx.sampleRate, one.n, one.samples);
      this.sentAt = performance.now();
    };
  }

  private encode(enc: AudioEncoder, sampleRate: number, n: number, samples: Float32Array): void {
    const data = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: samples.length, numberOfChannels: 1, timestamp: n * FRAME_US, data: samples as Float32Array<ArrayBuffer> });
    try {
      enc.encode(data);
    } finally {
      data.close();
    }
  }

  private stopSending(): void {
    this.early = [];
    this.gate.shut();
    if (this.tap) this.tap.port.onmessage = null;
    try {
      this.src?.disconnect();
      this.changer?.disconnect();
      this.tap?.disconnect();
    } catch {
      /* already apart */
    }
    try {
      if (this.enc && this.enc.state !== 'closed') this.enc.close();
    } catch {
      /* already closed */
    }
    this.enc = null;
    this.src = this.changer = this.tap = null;
    this.sendingFrom = null;
  }

  private newFar(pub: string, player: AudioWorkletNode): Far {
    const far: Far = {
      broken: false,
      next: null,
      held: new Map(),
      holdTimer: null,
      dec: new AudioDecoder({
        output: (data) => {
          const n = data.numberOfFrames;
          const samples = new Float32Array(n);
          try {
            data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
          } catch {
            data.close();
            return;
          }
          const no = Math.round(data.timestamp / FRAME_US);
          data.close();
          player.port.postMessage({ from: pub, counter: no, samples }, [samples.buffer]);
        },
        error: (e) => {
          console.warn('[callAudio] decoder:', e);
          far.broken = true;
        },
      }),
    };
    try {
      far.dec.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
    } catch {
      far.broken = true;
    }
    return far;
  }

  private dropFar(pub: string, f: Far): void {
    this.far.delete(pub);
    if (f.holdTimer) clearTimeout(f.holdTimer);
    try {
      if (f.dec.state !== 'closed') f.dec.close();
    } catch {
      /* already closed */
    }
  }

  private hear(pub: string, counter: number, frame: Uint8Array): void {
    if (!this.running || !this.player) return;
    let f = this.far.get(pub);
    if (f && (f.broken || f.dec.state !== 'configured')) {
      // A decoder that failed is made again.
      this.dropFar(pub, f);
      f = undefined;
    }
    if (!f) this.far.set(pub, (f = this.newFar(pub, this.player)));
    if (f.next !== null && counter < f.next) return; // late, or already played
    if (f.next === null || counter - f.next >= NEW_BURST) {
      // The first frame, or a new burst after a silence: start from it.
      if (f.next !== null) for (const [n, b] of [...f.held].sort((x, y) => x[0] - y[0])) if (n < counter) this.decode(f, n, b);
      f.held.clear();
      f.next = counter;
    }
    f.held.set(counter, frame);
    this.drain(f);
  }

  /** Decode the held frames in order. A gap is waited for HOLD_MS from when
   *  it became the next frame (the player keeps 80 ms in hand), then skipped. */
  private drain(f: Far): void {
    let moved = false;
    while (f.next !== null && f.held.has(f.next)) {
      const n = f.next;
      this.decode(f, n, f.held.get(n)!);
      f.held.delete(n);
      f.next = n + 1;
      moved = true;
    }
    if (moved || !f.held.size) {
      if (f.holdTimer) clearTimeout(f.holdTimer);
      f.holdTimer = null;
    }
    if (!f.held.size || f.holdTimer) return;
    f.holdTimer = setTimeout(() => {
      f.holdTimer = null;
      if (!f.held.size) return;
      // The missing frame is lost: go on from the next one there is.
      f.next = Math.min(...f.held.keys());
      this.drain(f);
    }, HOLD_MS);
  }

  private decode(f: Far, n: number, frame: Uint8Array): void {
    if (f.broken || f.dec.state !== 'configured') return;
    try {
      f.dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: n * FRAME_US, data: frame }));
    } catch (e) {
      console.warn('[callAudio] decode:', e);
      f.broken = true;
    }
  }

  /** The avatar menu changed the voice: the changer follows at once. */
  setVoice(v: VoiceId): void {
    this.voice = v;
    this.changer?.port.postMessage(voiceSettings(v));
  }

  stop(): void {
    this.gen++;
    this.starting = null;
    this.running = false;
    this.unVoice?.();
    this.unVoice = null;
    this.stopSending();
    try {
      this.player?.disconnect();
    } catch {
      /* already apart */
    }
    for (const [pub, f] of [...this.far]) this.dropFar(pub, f);
    this.player = null;
    this.ctx = null;
    this.calls = null;
  }
}

/** Hold-to-talk on a button: talking while it is held, by pointer or by
 *  Space or Enter, and stopped by the release wherever it lands, so a
 *  button redrawn or taken away mid-hold cannot leave the voice going. */
export function bindHoldToTalk(b: HTMLElement, show: (on: boolean) => void, sound: CallSound = callSound): void {
  const release = () => {
    window.removeEventListener('pointerup', release, true);
    window.removeEventListener('pointercancel', release, true);
    window.removeEventListener('keyup', keyUp, true);
    window.removeEventListener('blur', release);
    sound.talking = false;
    show(false);
  };
  const keyUp = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') release();
  };
  const press = () => {
    if (sound.talking) return;
    sound.talking = true;
    show(true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('keyup', keyUp, true);
    window.addEventListener('blur', release);
  };
  b.addEventListener('pointerdown', press);
  b.addEventListener('pointerleave', () => {
    if (sound.talking) release();
  });
  b.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) press();
  });
}

/** The page's one call sound. */
export const callSound = new CallSound();

/** 🎙️ TEST VOICE (the avatar menu): three seconds of the microphone through
 *  a voice, then played back as a friend would hear it. `say` shows how it
 *  goes on the button. */
export async function testVoice(v: VoiceId, say: (state: string) => void): Promise<void> {
  const media = navigator.mediaDevices;
  if (!media?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
    say('NOT IN THIS BROWSER');
    return;
  }
  say('… MICROPHONE');
  const stream = await media.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
  try {
    await loadVoiceWorklets(ctx);
    const src = ctx.createMediaStreamSource(stream);
    const changer = new AudioWorkletNode(ctx, 'ssf-voice-changer', { processorOptions: voiceSettings(v), numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const tap = new AudioWorkletNode(ctx, 'ssf-voice-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
    const frames: Float32Array[] = [];
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => frames.push(e.data);
    src.connect(changer);
    changer.connect(tap);
    for (let left = 3; left > 0; left--) {
      say(`● SPEAK NOW… ${left}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    stream.getTracks().forEach((t) => t.stop());
    src.disconnect();
    changer.disconnect();
    tap.port.onmessage = null;
    const total = frames.reduce((n, f) => n + f.length, 0);
    if (!total) {
      say('NOTHING HEARD');
      return;
    }
    const buf = ctx.createBuffer(1, total, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let at = 0;
    for (const f of frames) {
      ch.set(f, at);
      at += f.length;
    }
    say('▸ PLAYING…');
    const play = ctx.createBufferSource();
    play.buffer = buf;
    play.connect(ctx.destination);
    await new Promise<void>((r) => {
      play.onended = () => r();
      play.start();
    });
    say('✓ AS FRIENDS HEAR IT');
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  }
}
