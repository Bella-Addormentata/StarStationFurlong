/**
 * 📞 The call card: a call wherever the player is (Dorkmo 2026-12-19, the
 * plan https://claude.ai/artifact/Lwdvk7T2jbrvi7susdaNPB). The desk's VIDEO
 * CHAT shows a call in full; anywhere else this small card in the corner
 * does, like a phone in the hand: who rings (their fox), ANSWER and
 * DECLINE, and on the call the far fox, the talk time, MUTE and HANG UP.
 * Answered here, it is a phone call: sound and the voice-moved fox, the
 * caller's fox holding a phone to its ear for the far side.
 *
 * It also runs the call's sounds and the microphone: a ring (and a buzz on
 * a phone that can) while someone rings, a soft ringback while we ring out,
 * and the microphone on while a call is up.
 */

import { talkTime } from './callCore';
import { CallFox } from './callFox';
import { callMedia } from './callMedia';
import { callSound } from './callAudio';
import { getCalls, type Calls, type CallView } from './calls';
import { peerWord } from './crtVideoApp';

export interface CallCardDeps {
  /** Is the desk's VIDEO CHAT window up (it shows the call itself)? */
  videoWindowUp(): boolean;
  /** The player's own fox holds a phone to its ear, or puts it away. */
  holdPhone(on: boolean): void;
}

const STYLE_ID = 'call-card-styles';
const STYLE_CSS = `
#call-card { position: fixed; top: 64px; right: 16px; z-index: 9000; width: 248px; padding: 10px; display: none;
  flex-direction: column; gap: 8px; background: rgba(14,9,3,0.94); border: 2px solid #ffb000; border-radius: 10px;
  box-shadow: 0 0 18px rgba(255,150,0,0.35); color: #ffd27a; font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; }
#call-card.on { display: flex; }
#call-card .cc-pic { width: 224px; height: 168px; image-rendering: pixelated; border: 1px solid #7a4a10; background: #0d0904; }
#call-card .cc-title { font-size: 14px; font-weight: 700; letter-spacing: 1px; color: #ffe2a0; }
#call-card .cc-line { color: #e0a040; }
#call-card .cc-row { display: flex; gap: 8px; }
#call-card button { flex: 1; font: inherit; font-weight: 700; letter-spacing: 1px; padding: 7px 6px; cursor: pointer;
  border-radius: 6px; border: 2px solid #ffb000; background: transparent; color: #ffe2a0; }
#call-card button:hover, #call-card button:focus-visible { background: #ffb000; color: #1a1206; outline: none; }
#call-card button.cc-red { border-color: #ff5a3c; color: #ffb4a4; }
#call-card button.cc-red:hover, #call-card button.cc-red:focus-visible { background: #ff5a3c; color: #1a0604; }
#call-card .cc-blink { animation: cc-blink 1s steps(1) infinite; }
@keyframes cc-blink { 50% { opacity: 0.35; } }
`;

// ── Sounds ───────────────────────────────────────────────────────────────────

let tones: AudioContext | null = null;

function beep(freqs: number[], at: number, len: number, gain: number): void {
  if (!tones) return;
  const g = tones.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.02);
  g.gain.setValueAtTime(gain, at + len - 0.03);
  g.gain.linearRampToValueAtTime(0, at + len);
  g.connect(tones.destination);
  for (const f of freqs) {
    const o = tones.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    o.connect(g);
    o.start(at);
    o.stop(at + len);
  }
}

function ensureTones(): boolean {
  try {
    tones ??= new AudioContext();
    if (tones.state === 'suspended') void tones.resume();
    return true;
  } catch {
    return false;
  }
}

/** One ring: two short trills, as an old desk phone. */
function ringOnce(): void {
  if (!ensureTones() || !tones) return;
  const t = tones.currentTime + 0.02;
  for (let i = 0; i < 2; i++) beep([880, 1100], t + i * 0.45, 0.35, 0.05);
  try {
    navigator.vibrate?.([250, 150, 250]);
  } catch {
    /* no buzz here */
  }
}

/** One ringback burp while we ring out. */
function ringbackOnce(): void {
  if (!ensureTones() || !tones) return;
  beep([440, 480], tones.currentTime + 0.02, 1.0, 0.025);
}

// ── The card ────────────────────────────────────────────────────────────────

export interface CallCard {
  refresh(): void;
  dispose(): void;
}

export function mountCallCard(deps: CallCardDeps): CallCard {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_CSS;
    document.head.appendChild(style);
  }
  const card = document.createElement('div');
  card.id = 'call-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Call');
  document.body.appendChild(card);
  let fox: CallFox | null = null;
  let foxFor = '';
  let pic: HTMLCanvasElement | null = null;
  let timerEl: HTMLElement | null = null;
  let sig = '';
  let ringTimer: ReturnType<typeof setInterval> | null = null;
  let ringing: 'in' | 'out' | null = null;
  let micByCall = false;
  let holding = false;
  /** The call the sound was started for (once per call). */
  let soundFor = '';
  let drawTimer: ReturnType<typeof setInterval> | null = null;
  let unsub: (() => void) | null = null;
  let bound: Calls | null = null;

  const setRinging = (r: 'in' | 'out' | null) => {
    if (r === ringing) return;
    ringing = r;
    if (ringTimer) clearInterval(ringTimer);
    ringTimer = null;
    if (r === 'in') {
      ringOnce();
      ringTimer = setInterval(ringOnce, 3000);
    } else if (r === 'out') {
      ringbackOnce();
      ringTimer = setInterval(ringbackOnce, 3500);
    }
  };

  const button = (label: string, on: () => void, red = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (red) b.className = 'cc-red';
    b.addEventListener('click', on);
    return b;
  };

  const line = (text: string, cls = 'cc-line') => {
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = text;
    return d;
  };

  const draw = () => {
    const c = getCalls();
    const v = c?.view();
    if (!v || !fox || !card.classList.contains('on')) return;
    c!.frame();
    const far = c!.view()!.peers.find((p) => p.state === 'here') ?? c!.view()!.peers[0];
    if (far) {
      fox.setFox(far.look, far.outfit);
      fox.draw(far.pose);
      const g = pic?.getContext('2d');
      g?.drawImage(fox.canvas, 0, 0);
    }
    if (timerEl && v.phase === 'live' && v.liveAt) timerEl.textContent = talkTime((Date.now() - v.liveAt) / 1000);
  };

  /** Push-to-talk: sound goes only while this is held. */
  function talkButton(): HTMLButtonElement {
    const b = button('● HOLD TO TALK', () => {});
    const on = (t: boolean) => {
      callSound.talking = t;
      b.style.background = t ? '#ffb000' : '';
      b.style.color = t ? '#1a1206' : '';
    };
    b.addEventListener('pointerdown', () => on(true));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(ev, () => on(false));
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); on(true); } });
    b.addEventListener('keyup', () => on(false));
    return b;
  }

  function build(v: CallView): void {
    card.replaceChildren();
    timerEl = null;
    const names = v.peers.map((p) => p.name.toUpperCase()).join(', ');
    pic = document.createElement('canvas');
    pic.width = 160;
    pic.height = 120;
    pic.className = 'cc-pic';
    card.append(pic);
    const c = getCalls();
    if (v.phase === 'ringing') {
      const caller = v.peers.find((p) => p.state === 'here') ?? v.peers[0];
      card.append(line(`📞 ${caller?.name.toUpperCase() ?? 'A CLONE'} IS CALLING`, 'cc-title cc-blink'));
      if (v.peers.length > 1) card.append(line(`WITH ${v.peers.filter((p) => p !== caller).map((p) => p.name.toUpperCase()).join(', ')}`));
      card.append(line('AT A DESK? VIDEO CHAT ANSWERS WITH YOUR FACE.'));
      const row = document.createElement('div');
      row.className = 'cc-row';
      row.append(button('ANSWER', () => c?.answer({ phone: true })), button('DECLINE', () => c?.decline(), true));
      card.append(row);
    } else if (v.phase === 'calling') {
      card.append(line(`📞 CALLING ${names}…`, 'cc-title cc-blink'));
      for (const p of v.peers) card.append(line(`${p.name.toUpperCase()} · ${peerWord(p, v.phase)}`));
      const row = document.createElement('div');
      row.className = 'cc-row';
      row.append(button('CANCEL', () => c?.hangUp(), true));
      card.append(row);
    } else if (v.phase === 'joining' || v.phase === 'live') {
      card.append(line(v.phase === 'joining' ? '📞 CONNECTING…' : `📞 ${names}`, 'cc-title'));
      timerEl = line('');
      card.append(timerEl);
      if (v.peers.length > 1) for (const p of v.peers) card.append(line(`${p.name.toUpperCase()} · ${peerWord(p, v.phase)}`));
      if (callMedia.micNote) card.append(line(`${callMedia.micNote}.`));
      else if (callSound.note) card.append(line(`${callSound.note}: YOUR FOX STILL MOVES WITH YOUR VOICE.`));
      if (callSound.pushToTalk) card.append(talkButton());
      const row = document.createElement('div');
      row.className = 'cc-row';
      row.append(
        button(callMedia.muted() ? 'UNMUTE' : 'MUTE', () => callMedia.setMuted(!callMedia.muted())),
        button('HANG UP', () => c?.hangUp(), true),
      );
      card.append(row);
    } else {
      card.append(line(`📞 ${v.endText}`, 'cc-title'));
      if (v.liveAt) card.append(line(`TALKED ${talkTime((v.endedAt - v.liveAt) / 1000)}`));
      const row = document.createElement('div');
      row.className = 'cc-row';
      row.append(button('OK', () => c?.dismiss()));
      card.append(row);
    }
  }

  function refresh(): void {
    const c = getCalls();
    if (c !== bound) {
      unsub?.();
      bound = c;
      unsub = c?.onChange(refresh) ?? null;
    }
    const v = c?.view() ?? null;
    // Sounds and the microphone follow the call, wherever it is shown.
    setRinging(v?.phase === 'ringing' ? 'in' : v?.phase === 'calling' ? 'out' : null);
    const up = !!v && (v.phase === 'joining' || v.phase === 'live');
    if (up && !callMedia.micOn() && !micByCall) {
      micByCall = true;
      void callMedia.startMic();
    } else if (!up && micByCall) {
      micByCall = false;
      callMedia.stopMic();
      callMedia.setMuted(false);
    }
    // The call's sound runs while it is live and the microphone is on.
    if (v?.phase === 'live' && callMedia.micOn()) {
      if (soundFor !== v.id) {
        soundFor = v.id;
        void callSound.start().then(() => refresh());
      }
    } else if (soundFor) {
      soundFor = '';
      callSound.stop();
      callSound.talking = false;
    }
    const hold = up && !!v?.phone;
    if (hold !== holding) {
      holding = hold;
      deps.holdPhone(hold);
    }
    const show = !!v && !deps.videoWindowUp();
    card.classList.toggle('on', show);
    if (!show || !v) {
      sig = '';
      if (drawTimer) clearInterval(drawTimer);
      drawTimer = null;
      return;
    }
    if (!fox || foxFor !== v.id) {
      fox?.dispose();
      fox = new CallFox();
      foxFor = v.id;
    }
    const next = `${v.id}|${v.phase}|${v.peers.map((p) => `${p.state}${p.weak}`).join(',')}|${callMedia.muted()}|${callMedia.micNote}|${callSound.note}|${callSound.pushToTalk}`;
    if (next !== sig) {
      sig = next;
      build(v);
    }
    if (!drawTimer) drawTimer = setInterval(draw, 66);
    draw();
  }

  const unsubMedia = callMedia.onChange(refresh);
  refresh();
  return {
    refresh,
    dispose() {
      unsub?.();
      unsubMedia();
      setRinging(null);
      if (drawTimer) clearInterval(drawTimer);
      fox?.dispose();
      card.remove();
    },
  };
}
