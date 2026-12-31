// radioPanel.ts: the radio in words.

import { describe, expect, it } from 'vitest';
import type { RadioView } from './radioHere';
import type { Person } from './radioNet';
import { digitSvg, radioNotesHtml, radioPageHtml, radioWithHtml, readoutHtml, readoutSays, readoutWords } from './radioPanel';

const person = (name: string, channel = 1, more: Partial<Person> = {}): Person => ({ pub: name, name, channel, isMuted: false, hearsUs: true, isSpeaking: false, ...more });
const view = (more: Partial<RadioView> = {}): RadioView => ({
  place: 'HUB', isOn: true, isInSuit: false, isHandsFree: false, channel: 1, light: 'linked', isMuted: false, isSending: false, people: [], why: null, problem: '', note: '', ...more,
});

describe('the readout', () => {
  it('says who speaks, or who is on the channel', () => {
    const people = [person('ada'), person('Bo'), person('Cy'), person('Di', 2)];
    expect(readoutWords(view({ people }))).toBe('Ada, Bo +1');
    expect(readoutWords(view({ people: [...people, person('Ed', 1, { isSpeaking: true })] }))).toBe('◂ Ed');
    expect(readoutWords(view({ light: 'alone' }))).toBe('NOBODY ELSE');
    expect(readoutWords(view({ light: 'looking' }))).toBe('LOOKING…');
    expect(readoutWords(view({ people, isSending: true }))).toBe('▸ YOU');
    expect(readoutWords(view({ people, isMuted: true }))).toBe('MUTED');
    expect(readoutWords(view({ people, note: 'NO MICROPHONE FOUND' }))).toBe('NO MICROPHONE');
    expect(readoutWords(view({ isOn: false }))).toBe('RADIO OFF');
    expect(readoutWords(view({ why: 'call' }))).toBe('ON A CALL');
  });
  it('is green only where others hear the player', () => {
    expect(readoutHtml(view())).toContain('#39ff6a');
    for (const light of ['alone', 'looking', 'off'] as const) expect(readoutHtml(view({ light }))).not.toContain('#39ff6a');
    expect(readoutHtml(view({ isOn: false }))).not.toContain('#39ff6a');
    expect(readoutSays(view({ channel: 3 }))).toBe('Radio, channel 3. Others hear you.');
  });
  it('has the bars of each digit', () => {
    const lit = (digit: number | null): number => digitSvg(digit, 'red', 22).split('opacity="1"').length - 1;
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, null].map(lit)).toEqual([2, 5, 5, 4, 5, 6, 3, 7, 6, 1]);
  });
});

describe('the page of the phone', () => {
  it('has nine channels, with who is on each', () => {
    const people = [person('<b>Ada', 1, { isSpeaking: true }), person('Bo', 5)];
    const page = radioPageHtml(view({ people }));
    expect(page.match(/data-press="ch:\d"/g)).toHaveLength(9);
    expect(page).toContain('&lt;b&gt;Ada');
    expect(page).not.toContain('<b>Ada');
    expect(page).toContain('aria-label="Channel 5: Bo"');
    expect(page).toContain('aria-label="Channel 9: nobody"');
    expect(radioWithHtml(view({ people }))).toContain('On channel 1 with you: ');
    expect(radioWithHtml(view({ people }))).toContain('◂ &lt;b&gt;Ada');
    expect(radioWithHtml(view({ people }))).not.toContain('Bo');
    // (A button that is drawn anew under a finger is not pressed.)
    expect(radioPageHtml(view({ people: people.map((one) => ({ ...one, isSpeaking: !one.isSpeaking })) }))).toBe(page);
  });
  it('turns it on and off, and mutes an open microphone', () => {
    expect(radioPageHtml(view({ isOn: false }))).toContain('data-press="on"');
    expect(radioPageHtml(view())).toContain('data-press="off"');
    expect(radioPageHtml(view())).not.toContain('data-press="mute"');
    expect(radioPageHtml(view({ isHandsFree: true, isInSuit: true }))).toContain('data-press="mute"');
  });
  it('says whose radio it is, and in a suit how to write instead', () => {
    expect(radioNotesHtml(view())).toContain('the radio of HUB');
    expect(radioNotesHtml(view())).not.toContain('data-phone-app');
    expect(radioNotesHtml(view({ isInSuit: true, isHandsFree: true }))).toContain('data-phone-app="chat"');
  });
  it('says why it does not work', () => {
    expect(radioPageHtml(view({ isOn: false, why: 'key' }))).toContain('has no key to the radio of HUB');
    expect(radioPageHtml(view({ why: 'link', problem: 'NO NODE ON THIS COMPUTER' }))).toContain('no node on this computer');
    expect(radioPageHtml(view({ isOn: false, why: 'link', problem: 'X' }))).not.toContain('no way to the others');
  });
});
