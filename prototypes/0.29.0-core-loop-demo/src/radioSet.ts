/**
 * 📻 The player's radio, put together: what goes over it (radioNet.ts) through this computer's node, its sound (callAudio.ts) out of a radio's
 * small loudspeaker (radioTone.ts), and what the player does with it (radioHere.ts).
 */

import { CallSound } from './callAudio';
import { getCalls } from './calls';
import { callMedia } from './callMedia';
import type { RoomMemberHint } from './network/protocol';
import { openRecord, type Resolve } from './openRecord';
import { isRadioPageUp } from './radioApp';
import { RadioHere, type RadioPlace } from './radioHere';
import { RadioNet, type RadioNetDeps } from './radioNet';
import { createRadioTone, type RadioTone } from './radioTone';

export interface RadioSetDeps extends Omit<RadioNetDeps, 'open'> {
  resolve: Resolve;
  /** Computers that may have it open: those in the room first. */
  hints(): RoomMemberHint[];
  place(): RadioPlace;
  isInSuit(): boolean;
  isDocked(): boolean;
}

const HINTS_MAX = 8;
const TEND_MS = 500;

let radio: RadioHere | null = null;
let sound: CallSound | null = null;
export const getRadio = (): RadioHere | null => radio;
export const getRadioSound = (): CallSound | null => sound;

export function initRadio({ resolve, hints, place, isInSuit, isDocked, ...own }: RadioSetDeps): RadioHere {
  if (radio) return radio;
  const net = new RadioNet({
    ...own,
    open: async (record) => {
      const nodes = new Map(hints().map((hint) => [hint.irohNodeId, hint]));
      const { provider, lost, close } = await openRecord(resolve, { ...record, hints: [...nodes.values()].slice(0, HINTS_MAX), commons: true });
      return { sendMedia: (bytes) => provider.sendMedia(bytes), onMedia: (fn) => provider.onMedia(fn), lost, close };
    },
  });
  let tone: RadioTone | null = null;
  const speaking = (): boolean => net.people().some(({ isSpeaking }) => isSpeaking);
  const voice: CallSound = new CallSound({
    line: () => net,
    isMuted: () => radio?.isHeldBack() ?? true,
    out: (audio) => (tone ??= createRadioTone(audio)).input,
    gate: { isOpen: () => !voice.pushToTalk, othersSpeak: speaking },
  });
  sound = voice;
  net.onGone = (who) => voice.forget(who);
  const made = new RadioHere({
    net, sound: voice, media: callMedia, place, isInSuit, isDocked, isPageUp: isRadioPageUp,
    isOnCall: () => ['calling', 'joining', 'live'].includes(getCalls()?.view()?.phase ?? ''),
    click: () => tone?.click(),
    store: localStorage,
  });
  radio = made;
  // (A rush of noise as somebody has spoken, as on the real ones: the others know then that it is their turn.)
  let wasSpeaking = false;
  made.onChange(() => {
    const isSpeaking = made.isOn() && speaking();
    if (wasSpeaking && !isSpeaking) tone?.over();
    wasSpeaking = isSpeaking;
  });
  setInterval(() => made.tend(), TEND_MS);
  // (A page may make no sound before the player has done something in it: the radio may still be on from the last time.)
  for (const what of ['pointerdown', 'keydown']) window.addEventListener(what, () => { if (made.isOn()) callMedia.ensureAudioContext(); }, true);
  // (The others hear at once that the player is gone, and not only some seconds later.)
  window.addEventListener('pagehide', () => net.tune(null));
  return made;
}
