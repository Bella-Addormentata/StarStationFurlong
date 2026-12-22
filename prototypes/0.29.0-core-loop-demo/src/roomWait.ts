/**
 * The room the player is taken into as soon as it is here: a pass just pasted
 * into ACCESS, or the home the SpacePhone looks for (🧬 vatTrip.ts). One at a
 * time, and who asked and the time limit go with the room: whatever is asked
 * for next takes the place of all three.
 *
 * `picks` counts what was asked for and called off. A trip that has to look
 * something up before it leaves reads it before and after: another number means
 * that the player chose something else meanwhile.
 */
export class RoomWait {
  private wait: { roomId: string; forVat: boolean; limit?: ReturnType<typeof setTimeout> } | null = null;

  picks = 0;

  /** The room waited for, or null. */
  get roomId(): string | null {
    return this.wait?.roomId ?? null;
  }

  /** It is the player's home, asked for on the phone. */
  get forVat(): boolean {
    return this.wait?.forVat ?? false;
  }

  /** A pass was pasted. It has no limit of its own: MY ROOMS gives one that
   *  does not answer up (roomPasses.ts). */
  forPass(roomId: string): void {
    this.set({ roomId, forVat: false });
  }

  /** The phone looks for the player's home, for `limitMs` from the press at
   *  most. `silent` is called when that runs out, the wait being over then. */
  forHome(roomId: string, limitMs: number, silent: (roomId: string) => void): void {
    const limit = setTimeout(() => {
      this.wait = null;
      silent(roomId);
    }, limitMs);
    this.set({ roomId, forVat: true, limit });
  }

  /** Over: the room is entered or gave no answer, or the player chose another. */
  clear(): void {
    this.set(null);
  }

  /** The player goes somewhere by another way (a door), or has another home now:
   *  a look for the home is over, and so is a trip that is still looking
   *  something up. A pasted pass is waited for as before. True: a look was on. */
  endLook(): boolean {
    this.picks++;
    const looked = this.forVat;
    if (looked) this.clear();
    return looked;
  }

  private set(next: RoomWait['wait']): void {
    this.picks++;
    clearTimeout(this.wait?.limit);
    this.wait = next;
  }
}
