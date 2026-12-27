/**
 * 🦊🎙️ YOUR FOX AND VOICE: the fox chooser again, after the first start
 * (Dorkmo 2026-12-19: the voice change is "set in the avatar editing menu";
 * until now the chooser was only on the first-run title). Opened from the
 * desk's VIDEO CHAT, it shows the chooser over the game with SAVE and
 * CANCEL: SAVE puts the look on the player's fox (main.ts hands in how),
 * CANCEL puts the voice back as it was.
 */

import { mountFoxChooser, type FoxChooser } from './foxChooser';
import { DEFAULT_LOOK, loadSavedLook, type FoxLook } from './foxLook';
import { loadVoice, saveVoice, type VoiceId } from './voiceChange';

export interface FoxEditorHost {
  /** Put a look on the player's fox and save it (main.ts applyOwnLook). */
  applyLook(look: FoxLook): void;
  /** A voice picked: a call on now changes to it at once. */
  voicePicked(v: VoiceId): void;
}

let host: FoxEditorHost | null = null;
let open: { close(): void } | null = null;

export function setFoxEditorHost(h: FoxEditorHost): void {
  host = h;
}

export function foxEditorOpen(): boolean {
  return !!open;
}

/** Open YOUR FOX AND VOICE (once; a second call does nothing). */
export function openFoxEditor(): void {
  if (open) return;
  const voiceAtOpen = loadVoice();
  const back = document.createElement('div');
  back.id = 'fox-editor';
  back.setAttribute('role', 'dialog');
  back.setAttribute('aria-modal', 'true');
  back.setAttribute('aria-label', 'Your fox and voice');
  back.style.cssText =
    'position:fixed; inset:0; z-index:9500; display:flex; align-items:center; justify-content:center; ' +
    'background:rgba(6,4,2,0.72); font-family:ui-monospace, Menlo, Consolas, monospace;';
  const panel = document.createElement('div');
  panel.style.cssText =
    'max-width:min(760px, 96vw); max-height:94vh; overflow:auto; padding:16px 18px; border-radius:14px; ' +
    'background:rgba(16,11,4,0.97); border:2px solid #f0b429; box-shadow:0 0 24px rgba(240,180,41,0.3); color:#f0d090;';
  const title = document.createElement('div');
  title.textContent = 'YOUR FOX AND VOICE';
  title.style.cssText = 'font-size:15px; font-weight:800; letter-spacing:2px; color:#ffd879; text-align:center;';
  const blurb = document.createElement('div');
  blurb.textContent = 'Friends see this fox on a call, and hear this voice.';
  blurb.style.cssText = 'font-size:11px; text-align:center; margin:4px 0 2px; color:rgba(240,208,144,0.8);';
  let chooser: FoxChooser | null = mountFoxChooser(loadSavedLook() ?? { ...DEFAULT_LOOK }, { onVoicePicked: (v) => host?.voicePicked(v) });
  const row = document.createElement('div');
  row.style.cssText = 'display:flex; gap:10px; justify-content:center; margin-top:10px;';
  const mk = (label: string, gold: boolean) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText =
      'padding:8px 22px; font:inherit; font-size:12px; font-weight:700; letter-spacing:1px; border-radius:10px; cursor:pointer; ' +
      (gold ? 'background:linear-gradient(180deg,#ffd879,#f0b429); color:#1a1206; border:none;' : 'background:transparent; color:#f0d090; border:1px solid rgba(240,180,41,0.5);');
    return b;
  };
  const save = mk('✓ SAVE', true);
  const cancel = mk('CANCEL', false);
  row.append(save, cancel);
  panel.append(title, blurb, chooser.element, row);
  back.append(panel);
  document.body.append(back);

  // Keys: Esc and Tab are the menu's wherever focus is (the desk and other
  // windows listen early, on the window, and leave Esc to it while it is
  // up); any other key goes to the menu's own controls and no further, so
  // the game's keys (Tab is the phone, letters walk) stay out of it.
  const onWindowKey = (e: KeyboardEvent) => {
    if (!chooser) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close(false);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      const stops: HTMLElement[] = [...chooser.tabStops(), save, cancel];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const to = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[to]?.focus();
      return;
    }
    if (!back.contains(e.target as Node)) {
      // Focus wandered off the menu: bring it back, and keep the key from the game.
      e.preventDefault();
      e.stopImmediatePropagation();
      chooser.focus();
    }
  };
  const stopHere = (e: KeyboardEvent) => e.stopPropagation();

  const close = (keep: boolean) => {
    if (!chooser) return;
    if (keep) host?.applyLook(chooser.look());
    else if (loadVoice() !== voiceAtOpen) {
      saveVoice(voiceAtOpen);
      host?.voicePicked(voiceAtOpen);
    }
    window.removeEventListener('keydown', onWindowKey, true);
    chooser.dispose();
    chooser = null;
    back.remove();
    open = null;
  };
  save.addEventListener('click', () => close(true));
  cancel.addEventListener('click', () => close(false));
  back.addEventListener('click', (e) => {
    if (e.target === back) close(false);
  });
  window.addEventListener('keydown', onWindowKey, true);
  back.addEventListener('keydown', stopHere);
  back.addEventListener('keyup', stopHere);
  open = { close: () => close(false) };
  chooser.focus();
}

/** Close it without saving (leaving the desk, a room change). */
export function closeFoxEditor(): void {
  open?.close();
}
