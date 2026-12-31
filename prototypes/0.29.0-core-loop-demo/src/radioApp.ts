/**
 * 📻 The RADIO page of the SpacePhone: turning the radio on, the nine channels with who is on each, and the button that one holds to talk
 * while the phone is in one's hand (radioHere.ts). By keyboard: phoneKeys.ts, the radio's own keys, and Space or Enter held down on the
 * button.
 */

import { bindHoldToTalk, type CallSound } from './callAudio';
import { showLive } from './machinePanel';
import { onScreen, wireButtonKeys } from './phoneKeys';
import type { RadioHere } from './radioHere';
import { pressRadioKey, radioStyle, toggleMute } from './radioReadout';
import { radioNotesHtml, radioPageHtml, radioWithHtml } from './radioPanel';

let host: HTMLElement | null = null;
/** Draw it as things stand now. (It isn't, while nobody sees it.) */
let redraw = (): void => {};
/** Is it to be seen? */
export const isRadioPageUp = (): boolean => host !== null && onScreen(host);

export function renderRadioApp(on: HTMLElement, radio: RadioHere, sound: CallSound): void {
  if (host) {
    radio.tend();
    return redraw();
  }
  host = on;
  on.style.cssText += 'display:none; flex-direction:column; gap:9px; padding:12px; color:#e0e2ee;';
  on.style.removeProperty('display');
  wireButtonKeys(on);
  radioStyle();
  on.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !pressRadioKey(e, radio)) return;
    e.preventDefault();
    e.stopPropagation();
  });
  const [page, others, notes] = Array.from({ length: 3 }, () => document.createElement('div'));
  others.style.cssText = 'flex:none; font-size:11px; line-height:1.5; color:#e8d5a3; overflow-wrap:anywhere;';
  for (const part of [page, notes]) part.style.cssText = 'display:flex; flex-direction:column; gap:9px; flex:none;';
  // (It stays the same one while the rest is drawn anew: somebody may be holding it.)
  const talk = document.createElement('button');
  talk.type = 'button';
  talk.id = 'radio-talk';
  talk.style.cssText = 'flex:none; min-height:50px; border-radius:10px; font:inherit; font-size:13px; font-weight:800; letter-spacing:1px; cursor:pointer; touch-action:none; user-select:none; -webkit-user-select:none;';
  const look = (): void => {
    const { isOn, isHandsFree, why } = radio.view();
    // (Taken out, and not only hidden: ↑/↓ go from button to button.)
    if (!isOn || isHandsFree || why !== null) talk.remove();
    else if (!talk.isConnected) others.before(talk);
    const isHeld = sound.talking;
    talk.textContent = isHeld ? '● TALKING' : 'HOLD TO TALK';
    talk.setAttribute('aria-pressed', String(isHeld));
    talk.style.border = `2px solid ${isHeld ? '#39ff6a' : 'rgba(255,178,62,0.8)'}`;
    talk.style.background = isHeld ? '#123d1f' : '#2c2213';
    talk.style.color = isHeld ? '#b9ffca' : '#ffcf86';
  };
  bindHoldToTalk(talk, () => {
    radio.held();
    look();
  }, sound);
  on.append(page, others, notes);
  const showPage = showLive(page, {
    html: () => radioPageHtml(radio.view()),
    press: (what) => {
      if (what === 'on' || what === 'off') radio.turn(what === 'on');
      else if (what === 'mute') toggleMute(radio);
      else radio.pick(Number(what.slice(3)));
    },
  });
  const shown = new Map<HTMLElement, string>();
  redraw = () => {
    showPage();
    for (const [part, html] of [[others, radioWithHtml(radio.view())], [notes, radioNotesHtml(radio.view())]] as const) {
      if (html === shown.get(part)) continue;
      shown.set(part, html);
      part.innerHTML = html;
      part.hidden = html === '';
    }
    look();
  };
  radio.onChange(() => { if (isRadioPageUp()) redraw(); });
  radio.tend();
  redraw();
}
