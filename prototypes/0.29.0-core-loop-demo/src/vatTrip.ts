/**
 * 🧬 BACK TO MY CLONE VAT, in the SpacePhone's ACCESS app (owner, 2026-12-22:
 * "a button in the space phone to be transported back to your chosen clone
 * vat"; and 2026-12-26: "move the button to the access menu. and add an are you
 * sure menu to the spacephone screen after clicking it").
 *
 * The vat is the one the player chose with ⭐ WAKE UP HERE in the module that is
 * their home (playerHome.ts, spawnPoint.ts), and the trip there is the ACCESS
 * app's beam. It works from any room, also from one the player can't walk out
 * of, and in the home itself it puts them back in the vat.
 *
 * A home that this computer's own node keeps opens at once. Any other is looked
 * for first, as a pasted pass is: an empty copy of it would look like a home
 * that was cleared out, so nobody is taken there before it has answered. READY
 * in MY ROOMS is no answer: the node may have been restarted since. One that is
 * here answers in a third of a second.
 *
 * From the day on that a clone takes anything (cloneCost.ts) the home is asked as
 * the question comes up, whether its vat is ready. If it isn't, the page has the
 * other vats that the player knows (cloneTrip.ts).
 *
 * The rules and the words are here, pure; main.ts has the trip (backToMyVat).
 */

import { askingWords, costWords, isReady, whyNoClone, type VatAnswer } from './cloneTrip';
import { upper } from './ore';
import type { Fee } from './purchases';

/** How long a home may take to answer, from the press: setting up the line to
 *  it has no limit of its own, and once it stands MY ROOMS waits 25 s. */
export const VAT_LOOK_MS = 30_000;

export interface VatTripFacts {
  /** The player's home by its name, '' while it has none; null: no home yet. */
  home: { name: string } | null;
  /** The player is in it. */
  here: boolean;
  /** This computer's own node keeps it. */
  hosted: boolean;
  /** This computer has a pass to it. */
  pass: boolean;
  /** The phone is looking for it now. */
  looking: boolean;
  /** The last look ended without an answer. */
  silent: boolean;
  /** The player waits for a vat, there or in another room (vatLine.ts): what the
   *  notice says. */
  waiting?: string;
}

/** What a press does.
 *  - `none`: nothing leads there (the button is off);
 *  - `stop`: the look, or the wait for a vat, is called off;
 *  - `wake`: the player is home: back into the vat;
 *  - `beam`: straight there;
 *  - `look`: the home is asked for, and the player goes once it answers. */
export type VatTripStep = 'none' | 'stop' | 'wake' | 'beam' | 'look';

export function vatTripStep(f: VatTripFacts): VatTripStep {
  if (f.waiting) return 'stop';
  if (!f.home) return 'none';
  if (f.here) return 'wake';
  if (f.looking) return 'stop';
  if (f.hosted) return 'beam';
  return f.pass ? 'look' : 'none';
}

/** What the phone asks before a trip. */
export interface VatAskView {
  /** What it says over that, if it is no question. */
  title?: string;
  text: string;
  /** Nothing leads there, or not yet: only NO is left… */
  off: boolean;
  /** …or one of the other vats, which the page has then. */
  others?: true;
  /** 🏷️ What YES pays for it. */
  fee?: Fee;
}

/** `vat`: 🧬 what the home says of its vat; undefined while clones take nothing. `slow`: it has
 *  been asked for a while, so the page has something else meanwhile. `stays`: what the player
 *  carries stays here (cloneTrip.ts staysHere), wherever they go. */
export function vatAskView(f: VatTripFacts, vat?: VatAnswer, slow = false, stays = ''): VatAskView {
  const step = vatTripStep(f);
  const view = askView(f, step, vat, slow);
  return { ...view, text: [view.text, step === 'beam' || step === 'look' ? stays : ''].filter(Boolean).join(' ') };
}

function askView(f: VatTripFacts, step: VatTripStep, vat: VatAnswer | undefined, slow: boolean): VatAskView {
  const home = f.home?.name || 'your home';
  if (vat && (step === 'beam' || step === 'look')) {
    const others = { off: true, others: true } as const;
    if (vat === 'asking') return { title: 'ONE MOMENT', text: askingWords(home), ...(slow ? others : { off: true }) };
    if (vat === 'silent') return { title: 'NO ANSWER', text: upper(whyNoClone(vat, home)), ...others };
    if (!isReady(vat)) return { title: vat.unpayable === undefined ? 'YOUR VAT IS NOT READY' : "YOU CAN'T PAY THERE", text: upper(whyNoClone(vat, home)), ...others };
    return { text: `You leave this room and wake up in your clone vat in ${home}.${costWords(vat)}`, off: false, ...(vat.fee && { fee: vat.fee }) };
  }
  switch (step) {
    case 'wake':
      return { text: 'Your clone vat is in this module. You wake up in it again.', off: false };
    case 'beam':
      return { text: `You leave this room and wake up in your clone vat in ${home}.`, off: false };
    case 'look':
      return { text: `The phone looks for ${home}. Once it answers, you leave this room and wake up in your clone vat there.`, off: false };
    default:
      return { text: vatButtonView(f).line, off: true };
  }
}

export interface VatButtonView {
  label: string;
  /** The line under it: where the vat is, or how the look for it stands. */
  line: string;
  off: boolean;
}

export function vatButtonView(f: VatTripFacts): VatButtonView {
  const step = vatTripStep(f);
  const home = f.home?.name || 'your home';
  return {
    label: f.waiting ? '✕ STOP WAITING' : step === 'stop' ? '✕ STOP LOOKING' : '🧬 BACK TO MY CLONE VAT',
    line: ((): string => {
      if (f.waiting) return f.waiting;
      if (!f.home) return 'You have none yet: press WAKE UP HERE on a clone vat.';
      switch (step) {
        case 'none':
          return `This computer has no pass to ${home}.`;
        case 'stop':
          return `Looking for ${home}. You go there once it answers.`;
        case 'wake':
          return 'In this module.';
        default:
          return f.silent && step === 'look'
            ? `No answer from ${home}. A computer that has it must be on.`
            : `In ${home}.`;
      }
    })(),
    off: step === 'none',
  };
}
