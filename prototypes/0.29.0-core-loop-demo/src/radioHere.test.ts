// radioHere.ts: when the radio is on, on which channel, and whether the microphone is open.

import { describe, expect, it } from 'vitest';
import type { Light } from './radio';
import { RadioHere } from './radioHere';
import type { Person } from './radioNet';

function setUp(kept?: object) {
  const at = {
    key: 'K' as string | null, isInSuit: false, isDocked: false, isOnCall: false, isPageUp: false, now: 1000,
    tuned: null as string | null, own: { isOn: false, channel: 0, isMuted: false }, people: [] as Person[], light: 'alone' as Light, problem: '',
    mic: false, micAsked: 0, allowed: true, plays: false,
  };
  const store = new Map<string, string>(kept ? [['ssf-radio', JSON.stringify(kept)]] : []);
  const sound = { start: async () => { at.plays = true; }, stop: () => { at.plays = false; }, syncMic: () => {}, isSending: () => false, pushToTalk: false, talking: false, note: '' };
  const make = (): RadioHere => new RadioHere({
    net: { tune: (key) => { at.tuned = key; }, set: (own) => { at.own = own; }, people: () => at.people, light: () => at.light, get problem() { return at.problem; }, onChange: () => () => {} },
    sound,
    media: {
      startMic: async () => { at.micAsked++; at.mic = at.allowed; }, stopMic: () => { at.mic = false; }, micOn: () => at.mic,
      get micNote() { return at.allowed ? '' : 'THE MICROPHONE WAS NOT ALLOWED'; }, onChange: () => () => {},
    },
    place: () => ({ name: 'HUB', key: at.key }), isInSuit: () => at.isInSuit, isDocked: () => at.isDocked, isOnCall: () => at.isOnCall, isPageUp: () => at.isPageUp,
    now: () => at.now, store: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value) },
  });
  const radio = make();
  radio.tend();
  return { at, sound, radio, make };
}

describe('the phone in the hand', () => {
  it('has it off to begin with, on channel 1, and keeps what the player picks', () => {
    const { at, radio, make } = setUp();
    expect(radio.view()).toMatchObject({ isOn: false, channel: 1, light: 'off', isHandsFree: false });
    expect(at.tuned).toBeNull();
    radio.turn(true);
    radio.pick(7);
    radio.pick(12);
    expect(at.own).toEqual({ isOn: true, channel: 7, isMuted: false });
    expect([at.tuned, at.plays]).toEqual(['K', true]);
    expect(make().view()).toMatchObject({ channel: 7 });
    expect(make().isOn()).toBe(true);
  });
  it('goes around the nine channels', () => {
    const { radio } = setUp({ channel: 9 });
    radio.step(1);
    expect(radio.view().channel).toBe(1);
    radio.step(-1);
    expect(radio.view().channel).toBe(9);
  });
  it('holds a button to talk, and asks for the microphone only then', () => {
    const { at, sound, radio } = setUp({ isOn: true });
    at.isPageUp = true;
    radio.tend();
    expect([sound.pushToTalk, at.micAsked]).toEqual([true, 0]);
    radio.held();
    expect(at.mic).toBe(true);
    at.isPageUp = false; // it is put away, and one goes on hearing the others
    radio.tend();
    expect([at.mic, at.plays]).toEqual([false, true]);
  });
  it('shows who is there while it is off, for as long as the player looks', () => {
    const { at, radio } = setUp();
    at.isPageUp = true;
    radio.tend();
    expect([at.tuned, at.own.isOn, at.plays]).toEqual(['K', false, false]);
    at.isPageUp = false;
    at.now += 10_000;
    radio.tend();
    expect(at.tuned).toBe('K');
    at.now += 25_000;
    radio.tend();
    expect(at.tuned).toBeNull();
  });
});

describe('hands free', () => {
  it('is on in a suit, with an open microphone, on the channel that was picked', () => {
    const { at, sound, radio } = setUp({ channel: 4 });
    at.isInSuit = true;
    radio.tend();
    expect(radio.view()).toMatchObject({ isOn: true, isHandsFree: true, channel: 4 });
    expect([sound.pushToTalk, at.mic, at.own.isOn]).toEqual([false, true, true]);
    at.isInSuit = false;
    radio.tend();
    expect([radio.isOn(), at.mic, at.plays, at.tuned]).toEqual([false, false, false, null]);
  });
  it('stays off in a suit for who turned it off in one, until they pick a channel', () => {
    const { at, radio, make } = setUp();
    at.isInSuit = true;
    radio.turn(false);
    expect(make().isOn()).toBe(false);
    radio.pick(2);
    expect(radio.view()).toMatchObject({ isOn: true, channel: 2 });
  });
  it('is so in a dock, but turns nothing on there', () => {
    const { at, radio } = setUp();
    at.isDocked = true;
    radio.tend();
    expect([radio.isOn(), at.mic]).toEqual([false, false]);
    radio.turn(true);
    expect(at.mic).toBe(true);
  });
  it('is held back by a mute, which says nothing about the button in the hand', () => {
    const { at, radio } = setUp({ isOn: true, isMuted: true });
    expect(radio.view().isMuted).toBe(false);
    at.isInSuit = true;
    radio.tend();
    expect([radio.view().isMuted, at.own.isMuted, at.micAsked]).toEqual([true, true, 0]);
    radio.mute();
    expect([radio.isHeldBack(), at.mic]).toEqual([false, true]);
    radio.mute(); // the microphone stays, so that it is there at once
    expect([radio.isHeldBack(), at.mic]).toEqual([true, true]);
  });
  it('asks once for a microphone that is not allowed, and again if the player wants to be heard', () => {
    const { at, radio } = setUp();
    at.allowed = false;
    at.isInSuit = true;
    for (let i = 0; i < 5; i++) radio.tend();
    expect([at.micAsked, radio.view().note]).toEqual([1, 'THE MICROPHONE WAS NOT ALLOWED']);
    at.allowed = true;
    radio.mute(false);
    expect([at.micAsked, at.mic, radio.view().note]).toEqual([2, true, '']);
  });
});

describe('what keeps it silent', () => {
  it('is a call, for as long as there is one', () => {
    const { at, radio } = setUp({ isOn: true });
    at.isDocked = at.isOnCall = true;
    radio.tend();
    expect([at.own.isOn, at.plays, at.mic, radio.view().why]).toEqual([false, false, false, 'call']);
    at.isOnCall = false;
    radio.tend();
    expect([at.own.isOn, at.plays, at.mic, radio.view().why]).toEqual([true, true, true, null]);
  });
  it('is a station whose key is not here, or that nobody can be reached at', () => {
    const { at, radio } = setUp({ isOn: true });
    at.problem = 'NO NODE ON THIS COMPUTER';
    expect(radio.view()).toMatchObject({ why: 'link', problem: 'NO NODE ON THIS COMPUTER' });
    at.key = null;
    radio.tend();
    expect(radio.view()).toMatchObject({ why: 'key', light: 'off', place: 'HUB' });
    expect([at.tuned, at.plays]).toEqual([null, false]);
  });
});
