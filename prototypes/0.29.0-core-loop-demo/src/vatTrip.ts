/**
 * 🧬 BACK TO MY CLONE VAT, on the SpacePhone's home screen (owner, 2026-12-22:
 * "a button in the space phone to be transported back to your chosen clone
 * vat").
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
 * The rules and the words are here, pure; main.ts has the trip (backToMyVat).
 */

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
}

/** What a press does.
 *  - `none`: nothing leads there (the button is off);
 *  - `stop`: the look is called off;
 *  - `wake`: the player is home: back into the vat;
 *  - `beam`: straight there;
 *  - `look`: the home is asked for, and the player goes once it answers. */
export type VatTripStep = 'none' | 'stop' | 'wake' | 'beam' | 'look';

export function vatTripStep(f: VatTripFacts): VatTripStep {
  if (!f.home) return 'none';
  if (f.here) return 'wake';
  if (f.looking) return 'stop';
  if (f.hosted) return 'beam';
  return f.pass ? 'look' : 'none';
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
    label: step === 'stop' ? '✕ STOP LOOKING' : '🧬 BACK TO MY CLONE VAT',
    line: ((): string => {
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
