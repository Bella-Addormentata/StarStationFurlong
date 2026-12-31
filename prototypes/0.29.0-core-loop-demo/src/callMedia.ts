/**
 * 📞 This computer's side of a call: the webcam and the face tracker, the
 * microphone, and the fox pose they make together (callCore.ts FacePose),
 * which calls.ts sends 15 times a second. The camera's picture and the
 * microphone's sound stay here; only the pose (and, with sound, the sealed
 * voice) leaves.
 *
 * With no camera the fox still moves: the voice opens its mouth and it
 * blinks on its own (calls.ts frame does that on the far side).
 */

import { NEUTRAL_POSE, POSE_HZ, mouthFromLoudness, type FacePose } from './callCore';
import { getCalls } from './calls';
import { openDeskCamera, type DeskCamera } from './deskCamera';
import { facePoseFrom, loadFaceTracker, newEyeCalibration, type FaceTracker } from './faceTracker';

type Listener = () => void;

/** Loudness from a block of samples: 0 at about -60 dB, 1 at about -12 dB. */
export function loudnessOf(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  const db = 20 * Math.log10(rms + 1e-9);
  return Math.min(1, Math.max(0, (db + 60) / 48));
}

export class CallMedia {
  private camera: DeskCamera | null = null;
  private cameraAsk = 0;
  private cameraStarting = false;
  private tracker: FaceTracker | null = null;
  private trackerLoading = false;
  private eyes = newEyeCalibration();
  /** Why the camera or the tracker is not on, for the screen. */
  note = '';
  private mic: MediaStream | null = null;
  private micAsk = 0;
  private micStarting = false;
  /** Who needs it: a call, 📻 or the radio (radioHere.ts). It is on for as long as one of them does. */
  private readonly micFor = new Set<string>();
  micNote = '';
  private audio: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;
  private muted_ = false;
  private pose: FacePose = { ...NEUTRAL_POSE };
  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<Listener>();
  private faceSeenAt = 0;

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private tell(): void {
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (e) {
        console.error('[callMedia] listener threw:', e);
      }
    }
  }

  // ── The camera ─────────────────────────────────────────────────────────────

  cameraOn(): boolean {
    return !!this.camera;
  }

  cameraBusy(): boolean {
    return this.cameraStarting;
  }

  /** The private amber preview (never sent). */
  cameraCanvas(): HTMLCanvasElement | null {
    return this.camera?.canvas ?? null;
  }

  /** Whether the tracker sees a face now. */
  faceInView(): boolean {
    return !!this.camera && performance.now() - this.faceSeenAt < 600;
  }

  async startCamera(onFrame?: () => void): Promise<void> {
    if (this.camera || this.cameraStarting) return;
    this.cameraStarting = true;
    this.note = 'ASKING FOR THE CAMERA…';
    this.tell();
    const mine = ++this.cameraAsk;
    try {
      const cam = await openDeskCamera(onFrame);
      if (mine !== this.cameraAsk) {
        cam.stop();
        return;
      }
      this.camera = cam;
      this.note = '';
      this.ensureLoop();
      void this.startTracker();
    } catch (err) {
      if (mine === this.cameraAsk) this.note = `${(err as Error).message}.`;
    } finally {
      if (mine === this.cameraAsk) this.cameraStarting = false;
      this.tell();
    }
  }

  private async startTracker(): Promise<void> {
    if (this.tracker || this.trackerLoading) return;
    this.trackerLoading = true;
    this.note = 'LOADING THE FACE TRACKER…';
    this.tell();
    try {
      const t = await loadFaceTracker();
      this.tracker = t;
      if (this.camera) this.note = '';
    } catch (e) {
      this.note = `${(e as Error).message}. YOUR VOICE STILL MOVES YOUR FOX.`;
    } finally {
      this.trackerLoading = false;
      this.tell();
    }
  }

  stopCamera(): void {
    this.cameraAsk++;
    this.cameraStarting = false;
    if (!this.camera) return;
    this.camera.stop();
    this.camera = null;
    this.eyes = newEyeCalibration();
    this.stopLoopIfIdle();
    this.tell();
  }

  // ── The microphone ─────────────────────────────────────────────────────────

  micOn(): boolean {
    return !!this.mic;
  }

  /** The microphone's stream (the sound sender reads it), or null. */
  micStream(): MediaStream | null {
    return this.mic;
  }

  audioContext(): AudioContext | null {
    return this.audio;
  }

  /** The page's audio, made on first use at 48 kHz (what Opus takes; the
   *  browser resamples the microphone). Far voices play through it whether
   *  or not our microphone is on. */
  ensureAudioContext(): AudioContext | null {
    if (!this.audio) {
      if (typeof AudioContext === 'undefined') return null;
      this.audio = new AudioContext({ latencyHint: 'interactive', sampleRate: 48_000 });
    }
    if (this.audio.state === 'suspended') void this.audio.resume();
    return this.audio;
  }

  async startMic(who = 'call'): Promise<void> {
    this.micFor.add(who);
    if (this.mic || this.micStarting) return;
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.getUserMedia) {
      this.micNote = 'NO MICROPHONE IN THIS BROWSER';
      this.tell();
      return;
    }
    this.micStarting = true;
    const mine = ++this.micAsk;
    try {
      const stream = await media.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      });
      if (mine !== this.micAsk) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.mic = stream;
      this.micNote = '';
      const ctx = this.ensureAudioContext()!;
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      this.analyser = an;
      this.samples = new Float32Array(an.fftSize);
      this.ensureLoop();
    } catch (err) {
      const name = (err as { name?: string })?.name ?? '';
      if (mine === this.micAsk) this.micNote = name === 'NotAllowedError' ? 'THE MICROPHONE WAS NOT ALLOWED' : 'NO MICROPHONE FOUND';
    } finally {
      if (mine === this.micAsk) this.micStarting = false;
      this.tell();
    }
  }

  stopMic(who = 'call'): void {
    this.micFor.delete(who);
    if (this.micFor.size > 0) return;
    this.micAsk++;
    this.micStarting = false;
    if (!this.mic) return;
    this.mic.getTracks().forEach((t) => t.stop());
    this.mic = null;
    this.analyser = null;
    this.samples = null;
    this.stopLoopIfIdle();
    this.tell();
  }

  muted(): boolean {
    return this.muted_;
  }

  setMuted(m: boolean): void {
    this.muted_ = m;
    this.tell();
  }

  // ── The pose ──────────────────────────────────────────────────────────────

  /** Our own fox's pose now (for the self view, and what goes out). */
  localPose(): FacePose {
    return this.pose;
  }

  private ensureLoop(): void {
    if (this.loopTimer) return;
    this.loopTimer = setInterval(() => this.step(), Math.round(1000 / POSE_HZ));
  }

  private stopLoopIfIdle(): void {
    if (this.camera || this.mic) return;
    if (this.loopTimer) clearInterval(this.loopTimer);
    this.loopTimer = null;
    this.pose = { ...NEUTRAL_POSE, muted: this.muted_ };
    getCalls()?.setLocalPose(this.pose);
  }

  private step(): void {
    let loud = 0;
    if (this.analyser && this.samples) {
      this.analyser.getFloatTimeDomainData(this.samples);
      loud = loudnessOf(this.samples);
    }
    if (this.muted_) loud = 0;
    let face: ReturnType<typeof facePoseFrom> | null = null;
    if (this.camera && this.tracker) {
      try {
        const r = this.tracker.track(this.camera.video);
        if (r) {
          face = facePoseFrom(r, this.eyes);
          this.faceSeenAt = performance.now();
        }
      } catch (e) {
        console.warn('[callMedia] tracking failed:', e);
      }
    }
    const base = face ? { ...NEUTRAL_POSE, ...face } : { ...NEUTRAL_POSE, mouth: mouthFromLoudness(loud) };
    this.pose = { ...base, loud, face: !!face, muted: this.muted_, camera: !!this.camera, phone: false };
    getCalls()?.setLocalPose(this.pose);
  }

  /** Everything off (leaving a call, leaving the page). */
  stopAll(): void {
    this.stopCamera();
    this.micFor.clear();
    this.stopMic();
  }
}

/** The page's one camera and microphone. */
export const callMedia = new CallMedia();
