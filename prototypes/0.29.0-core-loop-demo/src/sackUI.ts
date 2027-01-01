/**
 * 🎁 A click on a sack (sacksHere.ts): the fox goes there, and what is in it and fits is in the
 * player's pack, if it is for them, or theirs. ✈️ And so it picks up a paper plane, whoever threw that,
 * 📠 and takes a fax out of a printer.
 *
 * Pinned by sackUI.test.ts.
 */

import * as THREE from 'three';
import { pieceBox, standBy } from './armsFloor';
import { moveRefusal } from './cratePanel';
import { isFax, isPlane, mayOpen } from './crates';
import { crateOf } from './cratesDoc';
import { isMine } from './cratesHere';
import { faxTaken } from './faxPanel';
import { FURNITURE } from './furniture';
import { showHint } from './hud';
import { getIdentityPub } from './keypair';
import { noOre } from './ore';
import { packRoom } from './orePack';
import { pickedUpWords } from './planes';
import type { Player } from './player';
import { notForYou, tookWords } from './sacks';
import { takeOut } from './sacksHere';

export function goToSack(id: string, player: Player): void {
  const sack = crateOf(id);
  if (!sack) return;
  const { label, ore } = sack;
  // (📠 A fax lies in the printer on a desk. If that is gone, it is at hand.)
  const item = FURNITURE.find((one) => one.id === (isFax(id) ? label.tray : id));
  if (!item && !isFax(id)) return;
  if (!mayOpen(label, getIdentityPub())) return showHint(notForYou(label));
  const words = isPlane(id) ? pickedUpWords : isFax(id) ? faxTaken : tookWords;
  const take = async (): Promise<void> => {
    const out = await takeOut(id);
    showHint(typeof out === 'string' ? moveRefusal(out) : words(out, label, isMine(sack)), 4000);
  };
  // (There is no use in going there.)
  if (packRoom() < 1) return showHint(words({ took: noOre(), rest: ore }, label, isMine(sack)), 4000);
  if (!item) return void take();
  const stand = standBy(pieceBox(item), player.getPosition());
  if (!stand) return showHint('There is no way to get to it.');
  const { x, z } = item.pos;
  player.navigateToDevice({
    id, kind: 'giftSack', front: { x: stand.x, z: stand.z }, faceAngle: stand.faceAngle,
    eye: new THREE.Vector3(stand.x, 1.6, stand.z), anchor: new THREE.Vector3(x, 0.3, z),
  }, {
    onArrived: async () => {
      player.releaseDevice();
      await take();
    },
    requestRelease: () => player.releaseDevice(),
  });
}
