/**
 * 📣 OUTSIDE THE GAME on the MARKET app (crtMarketApp.ts): shares can be bought and sold by people who don't play as well,
 * by way of Splash, a program that the player runs beside the game (sharesOutside.ts). What that is, how to start it,
 * whether it runs, and what came in from it. Which of theirs they show there they say under SELL and MINE
 * (crtMarketShares.ts), and what others sell there is among the SHARES.
 *
 * Pinned by crtMarketShares.test.ts.
 */

import type { SplashSeen } from './chiaOffers';
import { button, el, factsOf, line, numberField, write, type Page } from './crtMarketParts';
import { agoWords } from './marketList';
import { paysOn } from './pay';
import { canGo, deals } from './sharesHere';
import { SPLASH_LISTENS_AT, isPort, isSplashAddress, setSplashFriend, setSplashPort, splashCommand, splashFriend, splashNow, splashPort, type Told } from './sharesOutside';

// ── In words ─────────────────────────────────────────────────────────────────

/** Is the player's Splash program there? */
export function splashWords(is: SplashSeen | null | undefined): string {
  if (is === undefined) return 'LOOKING FOR YOUR SPLASH PROGRAM...';
  if (is === null) return 'YOUR NODE DOES NOT ANSWER JUST NOW.';
  if (!is.runs) return 'NO SPLASH PROGRAM ANSWERS ON THIS COMPUTER. UNTIL ONE DOES, NOBODY OUTSIDE HEARS OF THEM.';
  const { peers } = is;
  return peers === undefined ? 'YOUR SPLASH PROGRAM RUNS.' : peers === 0 ? 'YOUR SPLASH PROGRAM RUNS, BUT IT IS LINKED WITH NOBODY YET.' : `YOUR SPLASH PROGRAM RUNS, LINKED WITH ${peers === 1 ? 'ONE OTHER' : `${peers} OTHERS`}.`;
}

/** How it goes with one of theirs that they show there. (Whether anybody heard, nobody can tell.) */
export function toldWords({ at, why, words = '' }: Told, now: number): string {
  switch (why) {
    case 'nosplash':
      return 'NOBODY OUTSIDE HEARS OF IT NOW: NO SPLASH PROGRAM ANSWERS ON THIS COMPUTER.';
    case 'alone':
      return 'NOBODY OUTSIDE HEARS OF IT NOW: YOUR SPLASH PROGRAM IS LINKED WITH NOBODY YET.';
    case 'refused':
      return `NOBODY OUTSIDE HEARS OF IT: ${words.toUpperCase()}.`;
    default:
      return `SHOWN OUTSIDE THE GAME. ${at === undefined ? 'IT GOES TO YOUR SPLASH PROGRAM IN A MOMENT.' : `YOUR SPLASH PROGRAM GOT IT ${agoWords(at, now)}.`}`;
  }
}

/** …and with the program itself. `mine`: so many of the player's are shown there. */
export function splashFacts(is: SplashSeen | null | undefined, mine: number, now: number): [string, string][] {
  const { runs = false, peers, heard = 0, last } = is ?? {};
  return [
    ['SPLASH', is === undefined ? 'LOOKING...' : is === null ? 'YOUR NODE DOES NOT ANSWER' : runs ? 'RUNS' : `NOTHING ANSWERS AT PORT ${splashPort()}`],
    ...(runs ? [['LINKED WITH', peers === undefined ? 'IT DOES NOT SAY' : peers === 0 ? 'NOBODY YET' : `${peers} OTHER${peers === 1 ? '' : 'S'}`] as [string, string]] : []),
    ['HEARD', last === undefined ? 'NOTHING YET' : `${heard.toLocaleString('en-US')} OFFER${heard === 1 ? '' : 'S'} OF ANY KIND, THE LAST ONE ${agoWords(last, now)}`],
    ['YOURS THERE', mine ? `${mine} SALE${mine === 1 ? '' : 'S'}` : 'NONE. YOU SAY WHICH UNDER SELL, OR MINE'],
  ];
}

// ── The page ─────────────────────────────────────────────────────────────────

const WHERE = 'https://github.com/dexie-space/splash/releases';
const portIn = (text: string): number => (/^\d+$/.test(text) ? Number(text) : NaN);
/** Where the node takes in what Splash hears, as long as it hasn't said so itself. */
const USUAL_HOOK = 'http://127.0.0.1:8080/api/splash';

function copyButton(what: () => string): HTMLButtonElement {
  const box = button('COPY', () => {
    const say = (words: string): void => {
      write(box, words);
      setTimeout(() => write(box, 'COPY'), 3_000);
    };
    // (A page may not be allowed to. The words can be marked with the mouse as well.)
    (navigator.clipboard?.writeText(what()) ?? Promise.reject(new Error('there is none'))).then(() => say('COPIED'), () => say('COPY IT BY HAND'));
  });
  return box;
}

export function outsidePage({ back, refresh }: { back: () => void; refresh: () => void }): Page {
  const facts = factsOf();
  /** What is in the fields, until it is something that can be. */
  let [friend, port] = [splashFriend(), String(splashPort())];
  const theirs = numberField('ADDRESS', () => friend, (text) => {
    friend = text.trim();
    setSplashFriend(friend);
    refresh();
  }, { mode: 'text', most: 400 });
  theirs.input.className = 'wide';
  const at = numberField('PORT', () => port, (text) => {
    port = text.trim();
    setSplashPort(portIn(port));
    refresh();
  });
  const hook = (): string => splashNow()?.hook ?? USUAL_HOOK;
  const command = (): string => splashCommand(hook());
  const [says, where, what, friendly, own] = [el('div', 'crtk-code'), el('div', 'crtk-code', WHERE), el('div', 'crtk-line'), el('div', 'crtk-say'), el('div', 'crtk-code', `/ip4/YOUR-ADDRESS/tcp/${SPLASH_LISTENS_AT}/p2p/PEER-ID`)];
  const all = el('div', 'crtk');
  all.append(
    facts.box,
    el('div', 'crtk-line', '1. GET SPLASH, VERSION 0.3.0 OR A LATER ONE, AND UNPACK IT:'), where, line(copyButton(() => WHERE)),
    el('div', 'crtk-line', '2. FILL IN THE ADDRESS OF ANOTHER SPLASH. THE TEST NETWORK HAS NO LIST OF THEM, SO ASK SOMEBODY WHO RUNS ONE. WITHOUT ONE, YOURS WAITS UNTIL SOMEBODY ELSE NAMES IT.'), line(theirs.label, theirs.input), friendly,
    el('div', 'crtk-line', '3. START IT WITH THIS IN A TERMINAL, IN THE FOLDER IT IS IN. LEAVE IT OPEN AS LONG AS IT IS TO RUN:'), says, line(copyButton(command)),
    el('div', 'crtk-line', 'IT SAYS ITS PEER ID THEN. OTHERS REACH IT AT THIS ADDRESS, WITH THE ONE THAT YOUR COMPUTER HAS ON THE INTERNET, IF YOUR ROUTER LETS THEM IN:'), own,
    what, line(at.label, at.input),
  );
  const none = el('div', 'crtk-line', "SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT.");
  const box = el('div', 'crtk');
  box.append(
    line(button('◂ BACK', back), el('div', 'crtk-head', 'OUTSIDE THE GAME')),
    el('div', 'crtk-line', 'PEOPLE WHO DO NOT PLAY CAN BUY SHARES AND SELL THEM AS WELL, WITH A WALLET ON CHIA\'S TEST NETWORK. THEY HEAR OF THEM BY SPLASH, A PROGRAM THAT HANDS OFFERS FROM ONE COMPUTER TO THE NEXT. IT IS NO PART OF THE GAME: YOU GET IT AND START IT YOURSELF. THOSE THAT IT IS LINKED WITH SEE THE INTERNET ADDRESS OF YOUR COMPUTER.'),
    all, none,
  );
  return {
    box,
    show() {
      const [isOn, now] = [paysOn() !== null, Date.now()];
      [all.hidden, none.hidden] = [!isOn, isOn];
      if (!isOn) return;
      facts.show(splashFacts(splashNow(now), deals().filter((deal) => deal.outside && !deal.back && canGo(deal, now)).length, now));
      write(says, command());
      write(friendly, friend === '' || isSplashAddress(friend) ? '' : 'THAT IS NO ADDRESS OF A SPLASH. IT LOOKS LIKE THE ONE BELOW.');
      friendly.hidden = !friendly.textContent;
      write(what, isPort(portIn(port)) ? 'IF ANOTHER PROGRAM HAS THIS PORT ALREADY, PICK ANOTHER ONE, AND START SPLASH AGAIN:' : 'A PORT IS A NUMBER FROM 1 TO 65534:');
      for (const one of [theirs, at]) one.show();
    },
  };
}
