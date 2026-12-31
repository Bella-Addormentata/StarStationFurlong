/**
 * 📻 The radio in words and small pictures: the RADIO page of the phone (radioApp.ts), and the readout with the channel and its light, that
 * is in the visor of a space suit, on the phone's dock at a helm, and in a corner of the screen while the radio is on (radioReadout.ts).
 *
 * Pure: strings in, HTML out. Pinned by radioPanel.test.ts.
 */

import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelButton, panelChip, panelLine } from './machinePanel';
import { upper } from './ore';
import { ALL_CHANNELS, LIGHTS, type Light } from './radio';
import type { RadioView } from './radioHere';
import type { ChestRadio } from './suitBuild';

// ── The digit ────────────────────────────────────────────────────────────────

/** Which of its seven bars are lit: top, the two on the right, bottom, the two on the left, middle. */
const BARS: readonly string[] = ['', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const BAR_AT: Readonly<Record<string, string>> = {
  a: '3,1 11,1 9.4,2.8 4.6,2.8', b: '12,2 12,9.4 10.9,10.5 10,9.6 10,3.8', c: '12,12 12,19.6 10,17.8 10,12 10.9,11.1', d: '3,20.6 11,20.6 9.4,18.8 4.6,18.8',
  e: '2,12 2,19.6 4,17.8 4,12 3.1,11.1', f: '2,2 2,9.4 3.1,10.5 4,9.6 4,3.8', g: '4.4,9.9 9.6,9.9 10.5,10.8 9.6,11.7 4.4,11.7 3.5,10.8',
};
/** A digit as such a readout shows it, or a dash for none. */
export function digitSvg(digit: number | null, color: string, height: number): string {
  const lit = digit === null ? 'g' : BARS[digit] ?? '';
  return `<svg aria-hidden="true" width="${((height * 14) / 22).toFixed(1)}" height="${height}" viewBox="0 0 14 22" style="display:block; transform:skewX(-6deg);">${Object.entries(BAR_AT)
    .map(([bar, points]) => `<polygon points="${points}" fill="${color}" opacity="${lit.includes(bar) ? 1 : 0.1}"/>`).join('')}</svg>`;
}

// ── The readout ──────────────────────────────────────────────────────────────

const names = (all: readonly string[]): string => (all.length > 2 ? `${all.slice(0, 2).join(', ')} +${all.length - 2}` : all.join(', '));

/** What stands beside the light: who speaks, or who is there. */
export function readoutWords(view: RadioView): string {
  const { isOn, why, light, people, channel, note, isMuted, isSending } = view;
  if (!isOn) return 'RADIO OFF';
  if (why === 'key') return 'NO KEY';
  if (why === 'call') return 'ON A CALL';
  const here = people.filter((one) => one.channel === channel);
  const speaking = here.filter((one) => one.isSpeaking).map(({ name }) => upper(name || 'SOMEBODY'));
  if (speaking.length > 0) return `◂ ${names(speaking)}`;
  if (note) return 'NO MICROPHONE';
  if (isMuted) return 'MUTED';
  if (isSending) return '▸ YOU';
  if (light === 'looking') return 'LOOKING…';
  return here.length > 0 ? names(here.map(({ name }) => upper(name || 'SOMEBODY'))) : 'NOBODY ELSE';
}
/** …and what somebody hears who can't see it. */
export function readoutSays(view: RadioView): string {
  const { isOn, channel, light } = view;
  return isOn ? `Radio, channel ${channel}. ${{ linked: 'Others hear you.', alone: 'Nobody hears you there.', looking: 'Looking for the others.', off: 'No radio here.' }[light]}` : 'The radio is off.';
}
export function readoutHtml(view: RadioView): string {
  const { isOn, channel, light } = view;
  const color = isOn ? '#ffb23e' : '#6b5533';
  const lamp = LIGHTS[isOn ? light : 'off'];
  return `<span class="radio-ch" style="color:${color};">CH</span>${digitSvg(isOn ? channel : null, color, 22)}<span class="radio-lamp${isOn && light === 'looking' ? ' blinks' : ''}" style="background:${lamp};${isOn && light !== 'off' ? ` box-shadow:0 0 7px ${lamp};` : ''}"></span>`
    + `<span class="radio-who">${esc(readoutWords(view))}</span>`;
}

/** …and what the phone on the chest of the suit shows of it. */
export const chestOf = ({ isOn, channel, light }: RadioView): ChestRadio => ({ channel: isOn ? channel : null, light: isOn ? light : 'off' });

// ── The page of the phone ────────────────────────────────────────────────────

const WHY: Readonly<Record<NonNullable<RadioView['why']>, (view: RadioView) => string>> = {
  key: ({ place }) => `Your phone has no key to the radio of ${place || 'this station'} yet. You get it as you go aboard, from anybody there who has it.`,
  call: () => 'You are on a call: the radio waits until that is over.',
  link: ({ problem }) => `There is no way to the others: ${problem.toLowerCase()}.`,
};
const LIGHT_WORDS: Readonly<Record<Light, string>> = {
  linked: 'Others are on it, and hear you.', alone: 'Nobody else is on it.', looking: 'Looking for the others…', off: '',
};

function channelKey(view: RadioView, channel: number): string {
  const here = view.people.filter((one) => one.channel === channel);
  const isIt = channel === view.channel;
  const who = here.map(({ name }) => upper(name || 'SOMEBODY'));
  const says = who.length > 0 ? `: ${who.join(', ')}` : isIt && view.isOn ? ': only you' : ': nobody';
  return `<button type="button" data-press="ch:${channel}" aria-pressed="${isIt}" aria-label="${esc(`Channel ${channel}${says}`)}" title="${esc(who.join(', '))}" style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; min-width:0; height:50px; padding:4px 5px; border:1px solid ${isIt ? 'rgba(255,178,62,0.95)' : 'rgba(212,168,75,0.22)'}; border-radius:8px; background:${isIt ? 'rgba(255,178,62,0.16)' : 'rgba(212,168,75,0.05)'}; color:${who.length > 0 ? '#e8d5a3' : '#7d6c48'}; font:inherit; font-size:9px; font-weight:700; cursor:pointer;">${digitSvg(channel, isIt ? '#ffb23e' : who.length > 0 ? '#c79a4a' : '#7d6c48', 20)}<span style="max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(who.length > 1 ? `${who.length}: ${who.join(', ')}` : who[0] ?? (isIt && view.isOn ? 'YOU' : '·'))}</span></button>`;
}

/** Who is on the player's channel, and speaks. (By itself: it changes with every word, and a button that is drawn anew under a finger is not
 *  pressed.) */
export function radioWithHtml({ isOn, people, channel }: RadioView): string {
  const others = people.filter((one) => one.channel === channel).map(({ name, isSpeaking, isMuted: isHushed }) =>
    `<span style="${isSpeaking ? 'color:#39ff6a;' : ''}">${isSpeaking ? '◂ ' : isHushed ? '🔇 ' : ''}${esc(upper(name || 'SOMEBODY'))}</span>`);
  return isOn && others.length > 0 ? `On channel ${channel} with you: ${others.join(', ')}` : '';
}
/** What is above that: whether it is on, and the channels. */
export function radioPageHtml(view: RadioView): string {
  const { isOn, isHandsFree, light, why, note, isMuted } = view;
  return [
    `<div style="display:flex; align-items:center; gap:8px; min-height:30px; font-size:11px; color:#e8d5a3;"><span class="radio-lamp${light === 'looking' ? ' blinks' : ''}" style="background:${LIGHTS[light]};"></span><span role="status" style="flex:1;">${isOn ? (why === null ? LIGHT_WORDS[light] : '') : 'It is off.'}</span>${isOn
      ? `${isHandsFree ? panelChip(isMuted || note ? '🔇 MUTED' : '🎙️ MUTE', 'mute', isMuted, '#e8d5a3') : ''}${panelChip('TURN IT OFF', 'off')}` : ''}</div>`,
    isOn ? '' : panelButton('TURN THE RADIO ON', 'on'),
    why && (isOn || why === 'key') ? panelLine(esc(WHY[why](view)), PANEL_BAD) : '',
    note ? panelLine(`${esc(note)}. You hear the others all the same.`, PANEL_BAD) : '',
    `<div role="group" aria-label="Channels" style="display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px;">${ALL_CHANNELS.map((one) => channelKey(view, one)).join('')}</div>`,
  ].join('');
}
/** …and below the button to talk. */
export function radioNotesHtml({ place, isOn, isInSuit, isHandsFree }: RadioView): string {
  return [
    isOn && isHandsFree ? panelLine(`Your hands are free: the phone is ${isInSuit ? 'on the chest of your suit' : 'in its dock'}, and the others hear you when you speak.${isInSuit ? ' Keys 1 to 9 pick a channel, 0 turns it off, and M mutes you.' : ''}`)
      : isInSuit ? '' : panelLine('With the phone in a dock, or on the chest of a space suit, your hands are free and you need no button.'),
    // (On the chest of a suit the phone is this and nothing else, but for the room's chat: main.ts showPhoneView.)
    isInSuit ? '<button type="button" data-phone-app="chat" style="min-height:34px; border:1px solid rgba(212,168,75,0.35); border-radius:7px; background:rgba(212,168,75,0.08); color:#e8d5a3; font:inherit; font-size:11px; font-weight:700; cursor:pointer;">💬 WRITE TO THE ROOM INSTEAD</button>' : '',
    panelLine(`This is the radio of ${esc(place || 'this station')}, for whoever is aboard or docked at it. It is open: anybody there can listen. What is private belongs in a call.`),
  ].join('');
}
