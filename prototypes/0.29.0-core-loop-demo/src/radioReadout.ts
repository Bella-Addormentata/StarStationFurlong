/**
 * 📻 The radio's small readout: the channel in a lit digit, a light that is green while others hear the player, and who speaks
 * (radioPanel.ts). It is with the gauges of a space suit, in both views (walkSession.ts), on the phone's dock at a helm
 * (helmPhoneDock.ts), and in a corner of the screen anywhere else for as long as the radio is on.
 *
 * And the keys that go with it in a suit: 1 to 9 pick a channel, 0 turns it off, M mutes.
 */

import type { RadioHere } from './radioHere';
import { readoutHtml, readoutSays } from './radioPanel';
import { getRadio } from './radioSet';

const STYLE = `
.radio-readout { display:flex; align-items:center; gap:7px; min-width:0; font:700 11px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1px; color:#e8d5a3; }
.radio-readout .radio-now { display:flex; align-items:center; gap:7px; min-width:0; flex:1; }
.radio-readout .radio-ch { font-size:10px; }
.radio-readout .radio-who { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.radio-lamp { display:inline-block; flex:none; width:9px; height:9px; border-radius:50%; }
.radio-readout .radio-lamp { margin:0 1px 0 3px; }
.radio-lamp.blinks { animation:radio-blinks 1.1s steps(2, jump-none) infinite; }
@keyframes radio-blinks { from { opacity:1; } to { opacity:.25; } }
@media (prefers-reduced-motion:reduce) { .radio-lamp.blinks { animation:none; } }
.radio-readout button { flex:none; min-width:26px; min-height:26px; padding:0 6px; border-radius:7px; border:1px solid rgba(255,180,84,.45); background:rgba(255,180,84,.12); color:#ffe0ad; font:inherit; cursor:pointer; }
.radio-readout button:hover, .radio-readout button:focus-visible { background:rgba(255,180,84,.3); outline:none; }
.radio-readout .radio-says { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
#radio-corner { position:fixed; left:14px; bottom:12px; z-index:4980; box-sizing:border-box; max-width:min(400px,calc(100vw - 24px)); padding:5px 8px 5px 12px; border-radius:16px; background:rgba(6,9,14,.82); border:1px solid rgba(255,180,84,.35); }
#radio-corner[hidden] { display:none; }
body:has(#walk-ui:not(.at-hatch)) #radio-corner, body:has(#helm-phone-dock.in:not(.compact)) #radio-corner { display:none; }
/* (Before the eyes of a pilot with the flight goggles on, z 6000, that hide the dock.) */
body:has(#ssf-goggles) #radio-corner#radio-corner:not([hidden]) { display:block; z-index:6001; }
body:has(#ssf-goggles) #radio-corner [data-radio=page] { display:none; }
`;
export function radioStyle(): void {
  if (document.getElementById('radio-style')) return;
  const style = document.createElement('style');
  style.id = 'radio-style';
  style.textContent = STYLE;
  document.head.append(style);
}

const BUTTONS: Readonly<Record<string, readonly [sign: string, name: string]>> = {
  down: ['‹', 'The channel below'], up: ['›', 'The channel above'], mute: ['🎙️', 'Mute your microphone, or let it go again'], page: ['📱', 'Open the radio on your phone'],
};
type Button = 'down' | 'up' | 'mute' | 'page';

/** Put one there. It keeps itself up to date until what this returns is called. */
export function mountReadout(host: HTMLElement, buttons: readonly Button[], { radio = getRadio(), openPage }: { radio?: RadioHere | null; openPage?: () => void } = {}): () => void {
  if (!radio) return () => {};
  radioStyle();
  const root = document.createElement('div');
  root.className = 'radio-readout';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Radio');
  root.innerHTML = `<div class="radio-now" aria-hidden="true"></div>${buttons.map((what) => `<button type="button" data-radio="${what}" aria-label="${BUTTONS[what][1]}">${BUTTONS[what][0]}</button>`).join('')}<div class="radio-says" role="status"></div>`;
  const [now, says] = ['radio-now', 'radio-says'].map((name) => root.querySelector<HTMLElement>(`.${name}`)!);
  const [turn, mute] = [[...root.querySelectorAll<HTMLElement>('[data-radio=down], [data-radio=up]')], root.querySelector<HTMLElement>('[data-radio=mute]')];
  root.addEventListener('click', (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>('[data-radio]')?.dataset.radio;
    if (!what) return;
    if (what === 'page') openPage?.();
    else if (what === 'mute') toggleMute(radio);
    else radio.step(what === 'up' ? 1 : -1);
  });
  let [seen, said] = ['', ''];
  const show = (): void => {
    const view = radio.view();
    const html = readoutHtml(view);
    if (html !== seen) now.innerHTML = seen = html;
    const text = readoutSays(view);
    if (text !== said) says.textContent = said = text;
    for (const button of turn) button.hidden = !view.isOn && !view.isInSuit;
    if (mute) {
      mute.hidden = !view.isOn || !view.isHandsFree;
      mute.textContent = view.isMuted || view.note ? '🔇' : '🎙️';
      mute.setAttribute('aria-pressed', String(view.isMuted));
    }
  };
  show();
  host.append(root);
  const off = radio.onChange(show);
  return () => {
    off();
    root.remove();
  };
}

/** (Where the microphone was not allowed, that asks for it once more.) */
export function toggleMute(radio: RadioHere): void {
  radio.mute(radio.view().note ? false : undefined);
}

/** The one in the corner of the screen. */
export function mountRadioCorner(radio: RadioHere, openPage: () => void): void {
  const corner = document.createElement('div');
  corner.id = 'radio-corner';
  // (A click on it is no click on the room.)
  for (const what of ['click', 'pointerdown', 'mousedown']) corner.addEventListener(what, (e) => e.stopPropagation());
  mountReadout(corner, ['down', 'up', 'mute', 'page'], { radio, openPage });
  const show = (): void => { corner.hidden = !radio.isOn(); };
  show();
  radio.onChange(show);
  document.body.append(corner);
}

/** One of the radio's keys? */
export function pressRadioKey({ code, repeat }: Pick<KeyboardEvent, 'code' | 'repeat'>, radio: RadioHere | null = getRadio()): boolean {
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
  if (!radio || (digit === undefined && code !== 'KeyM')) return false;
  if (code === 'KeyM' && !radio.view().isHandsFree) return false;
  if (repeat) return true;
  if (digit === undefined) toggleMute(radio);
  else if (digit === '0') radio.turn(false);
  else radio.pick(Number(digit));
  return true;
}
