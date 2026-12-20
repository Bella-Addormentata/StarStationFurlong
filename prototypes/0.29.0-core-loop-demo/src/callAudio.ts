/**
 * 🔊 A call's sound (the plan's slice 4): the microphone, through the voice
 * change picked in the avatar menu (voiceChange.ts), encoded as Opus in the
 * browser (WebCodecs), sealed for the call (calls.ts sendVoice) and sent on
 * the node's media lane; the far voices decoded and played through a small
 * buffer. Mute and push-to-talk stop frames at the source.
 *
 * Browsers without WebCodecs' audio encoder (Firefox on Android, older
 * Safari) still make and take calls: the fox moves with the face and the
 * voice's loudness, and the screen says sound is not in this browser.
 */

import { getCalls, type Calls } from './calls';
import { callMedia } from './callMedia';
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

interface Far {
  dec: AudioDecoder;
  broken: boolean;
}

export class CallSound {
  private calls: Calls | null = null;
  private changer: AudioWorkletNode | null = null;
  private tap: AudioWorkletNode | null = null;
  private player: AudioWorkletNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private enc: AudioEncoder | null = null;
  private far = new Map<string, Far>();
  private unVoice: (() => void) | null = null;
  private frameNo = 0;
  private running = false;
  private starting: Promise<void> | null = null;
  private voice: VoiceId = 'tuned';
  /** Push-to-talk: frames go only while `talking`. */
  pushToTalk = false;
  talking = false;
  /** Why sound is off, for the screen ('' while it runs). */
  note = '';

  isRunning(): boolean {
    return this.running;
  }

  /** Start sound for the call on now (the microphone must be on). */
  start(): Promise<void> {
    if (this.running) return Promise.resolve();
    if (!this.starting) this.starting = this.begin().finally(() => (this.starting = null));
    return this.starting;
  }

  private async begin(): Promise<void> {
    if (!soundSupported()) {
      this.note = 'SOUND IS NOT IN THIS BROWSER';
      return;
    }
    const calls = getCalls();
    const ctx = callMedia.audioContext();
    const mic = callMedia.micStream();
    if (!calls || !ctx || !mic) return;
    try {
      await loadVoiceWorklets(ctx);
    } catch (e) {
      console.warn('[callAudio] worklets failed:', e);
      this.note = 'SOUND COULD NOT START';
      return;
    }
    this.calls = calls;
    this.voice = loadVoice();
    const src = ctx.createMediaStreamSource(mic);
    const changer = new AudioWorkletNode(ctx, 'ssf-voice-changer', { processorOptions: voiceSettings(this.voice), numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    const tap = new AudioWorkletNode(ctx, 'ssf-voice-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
    const player = new AudioWorkletNode(ctx, 'ssf-voice-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    src.connect(changer);
    changer.connect(tap);
    player.connect(ctx.destination);
    this.src = src;
    this.changer = changer;
    this.tap = tap;
    this.player = player;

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
      this.stop();
      return;
    }
    this.enc = enc;
    // Frames start counting from a random place: counters never repeat a
    // frame of an earlier call under the same key.
    this.frameNo = Math.floor(Math.random() * 1e6);
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const samples = e.data;
      const n = this.frameNo++;
      if (!this.enc || this.enc.state !== 'configured') return;
      if (callMedia.muted() || (this.pushToTalk && !this.talking)) return;
      if (!this.calls?.canSendVoice()) return;
      const data = new AudioData({ format: 'f32-planar', sampleRate: ctx.sampleRate, numberOfFrames: samples.length, numberOfChannels: 1, timestamp: n * FRAME_US, data: samples as Float32Array<ArrayBuffer> });
      try {
        this.enc.encode(data);
      } finally {
        data.close();
      }
    };
    this.unVoice = calls.onVoice((pub, counter, frame) => this.hear(pub, counter, frame));
    this.running = true;
    this.note = '';
  }

  private hear(pub: string, counter: number, frame: Uint8Array): void {
    if (!this.running || !this.player) return;
    let f = this.far.get(pub);
    if (!f) {
      const player = this.player;
      const far: Far = {
        broken: false,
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
      this.far.set(pub, (f = far));
    }
    if (f.broken || f.dec.state !== 'configured') {
      // A decoder that failed is made again on the next frame.
      this.far.delete(pub);
      try {
        f.dec.close();
      } catch {
        /* already closed */
      }
      return;
    }
    f.dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: counter * FRAME_US, data: frame }));
  }

  /** The avatar menu changed the voice: the changer follows at once. */
  setVoice(v: VoiceId): void {
    this.voice = v;
    this.changer?.port.postMessage(voiceSettings(v));
  }

  stop(): void {
    this.running = false;
    this.unVoice?.();
    this.unVoice = null;
    if (this.tap) this.tap.port.onmessage = null;
    try {
      this.src?.disconnect();
      this.changer?.disconnect();
      this.tap?.disconnect();
      this.player?.disconnect();
    } catch {
      /* already apart */
    }
    try {
      if (this.enc && this.enc.state !== 'closed') this.enc.close();
    } catch {
      /* already closed */
    }
    for (const f of this.far.values()) {
      try {
        if (f.dec.state !== 'closed') f.dec.close();
      } catch {
        /* already closed */
      }
    }
    this.far.clear();
    this.enc = null;
    this.src = this.changer = this.tap = this.player = null;
    this.calls = null;
  }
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
