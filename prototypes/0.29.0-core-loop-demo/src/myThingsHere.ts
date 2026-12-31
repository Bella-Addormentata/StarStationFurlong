/**
 * 👥🖥️ The list of what goes along with the player (myThings.ts) and what this
 * computer keeps itself: their contacts (contacts.ts), the passes in MY ROOMS
 * (roomPasses.ts) and the offers they made (offers.ts). What the player changes
 * here is said on the list, and what the list says comes about here.
 */
import { onBookRead, readHere } from './booksRead';
import { getContact, listContacts, onContactChange, putContact, removeContact, type Contact } from './contacts';
import { getPlayerId } from './identity';
import { getIdentityPub } from './keypair';
import { myModule, type MyModule } from './myModules';
import { NAME_MAX, addThings, myThing, myThings, sayThing, sayThingGone, thingId, type Kind, type Thing, type ThingNews } from './myThings';
import type { RoomBootstrap } from './network/protocol';
import { collectMemberHints } from './network/roomCap';
import type { TransferOffer } from './offerBytes';
import { dropOfferMade, offersMade, onOfferChange, recordOfferMade, verifyOffer } from './offers';
import { givenName } from './playerHome';
import { NODES_MAX } from './playerList';
import { takenOver } from './playersHere';
import { listPasses, onPassChange, passSeed, removePass, type RoomPass } from './roomPasses';
import { onSkillUp, piecesHere } from './skillsHere';

export interface HereDeps {
  /** A pass as the game reads it. */
  decode(seed: string): RoomBootstrap | null;
  isWelcome(roomId: string): boolean;
  /** The way into a room goes into MY ROOMS, or beside the ways that the pass
   *  there has. */
  file(room: Pick<MyModule, 'roomId' | 'name' | 'key' | 'nodes'>): void;
  /** The list says something new, from here. */
  said(): void;
  now(): number;
}

type Said = Omit<Thing, 'at'>;

// ── What is here, as the list has it ────────────────────────────────────────

/** A card or a pass has in it whatever its maker put there. What makes an entry
 *  longer than this stays here: as many as the list takes still go into the home
 *  together (listTravel.ts). */
const SAID_MAX = 1_200;
const fits = (said: Said): boolean => JSON.stringify(said).length <= SAID_MAX;

function contactSaid({ pub, name, friend, hints, discoverable, cardIssuedAt, cardSig, cardName = name }: Contact): Said {
  const known: Said = { thing: thingId('contact', pub), name: name.slice(0, NAME_MAX), friend };
  const node = (hints as { irohNodeId?: unknown } | null | undefined)?.irohNodeId;
  const whole: Said = {
    ...known,
    ...(typeof node === 'string' ? { nodes: [node] } : {}),
    ...(cardIssuedAt !== undefined && cardSig !== undefined
      ? {
          // …unless they went by another name in a room since.
          name: name === cardName ? undefined : known.name,
          card: { issuedAt: cardIssuedAt, name: cardName, sig: cardSig, hints, discoverable: discoverable === true },
        }
      : {}),
  };
  return fits(whole) ? whole : known;
}

/** Null for a pass without the room's key: only the pass itself opens that. */
function passSaid({ roomId, name, seed }: RoomPass, { decode }: HereDeps): Said | null {
  const boot = decode(seed);
  if (!boot?.roomKeyB64) return null;
  const nodes = [...new Set(collectMemberHints(boot).map(({ irohNodeId }) => irohNodeId))].slice(0, NODES_MAX);
  const said: Said = { thing: thingId('room', roomId), name: givenName(roomId, name).slice(0, NAME_MAX), key: boot.roomKeyB64, nodes };
  return fits(said) ? said : null;
}

const offerSaid = (offer: TransferOffer): Said => ({ thing: thingId('offer', offer.nonce), offer });
/** 📈 What the player made on this computer. */
const skillsSaid = (): Said => ({ thing: thingId('skills', getPlayerId()), pieces: piecesHere() });

/** Is it for something else to tell the way into this room? Every game has the
 *  one to the welcome room. For a module of the player's, or one that was taken
 *  apart, the list of these does (myModules.ts); not for one that somebody else
 *  has now. */
function toldElsewhere(roomId: string, { isWelcome, now }: HereDeps): boolean {
  if (isWelcome(roomId)) return true;
  const module = myModule(getIdentityPub(), roomId, now());
  return module !== null && !(module.is === 'gone' && module.by);
}

/** What this computer had of the player's before there was a list goes on it. */
function addWhatIsHere(deps: HereDeps): void {
  const pub = getIdentityPub();
  const known: (Thing | null)[] = [
    { thing: thingId('computer', getPlayerId()), at: deps.now() },
    // Of two computers that had the contact before, one has a friend, and the
    // other did not say that they are none: they are one on both.
    ...listContacts().filter((c) => c.pub !== pub).map((c) => ({ ...contactSaid(c), at: c.friend ? c.addedAt : 0 })),
    ...listPasses().filter(({ roomId }) => !toldElsewhere(roomId, deps)).map((pass) => {
      const said = passSaid(pass, deps);
      return said && { ...said, at: pass.addedAt };
    }),
    ...offersMade().filter(({ offer }) => offer.makerPub === pub).map(({ offer }) => ({ ...offerSaid(offer), at: offer.issuedAt })),
  ];
  addThings(pub, known.filter((thing) => thing !== null), deps.now());
}

// ── What the list says, here ────────────────────────────────────────────────

/** What came over with it, for the phone: the names of contacts and rooms that
 *  were not here before, and how many offers. */
export interface Arrived {
  contacts: string[];
  rooms: string[];
  offers: number;
}

function bringContact(pub: string, { name, friend = false, card, nodes, at }: Thing): boolean {
  const held = getContact(pub);
  const contact: Contact = { ...(held ?? { addedAt: at }), pub, name: name ?? card?.name ?? '', friend };
  if (card && card.issuedAt > (held?.cardIssuedAt ?? 0)) {
    // Without the rest of it there is still the way to them.
    contact.hints = card.sig ? card.hints : nodes && { irohNodeId: nodes[0] };
    contact.discoverable = card.discoverable;
    contact.cardIssuedAt = card.sig ? card.issuedAt : undefined;
    contact.cardSig = card.sig;
    contact.cardName = card.sig ? card.name : undefined;
  } else if (!card && nodes && !held?.hints) {
    contact.hints = { irohNodeId: nodes[0] }; // an older game took their card in and did not keep it
  }
  if (JSON.stringify(contact) !== JSON.stringify(held)) putContact(contact);
  return !held;
}

function bringOffer(nonce: string, offer: TransferOffer | undefined): boolean {
  if (offersMade().some((made) => made.offer.nonce === nonce)) return false;
  if (!verifyOffer(offer) || offer!.nonce !== nonce || offer!.makerPub !== getIdentityPub()) return false;
  recordOfferMade(offer!);
  return true;
}

/** The list is being brought about: that is not the player's word again. */
let bringing = false;

/** What the list says of these things comes about here. What is so already stays
 *  as it is. */
function bringAbout(things: readonly Thing[], deps: HereDeps): Arrived {
  const arrived: Arrived = { contacts: [], rooms: [], offers: 0 };
  bringing = true;
  try {
    for (const thing of things) {
      const { gone, name = '' } = thing;
      const cut = thing.thing.indexOf(':');
      const id = thing.thing.slice(cut + 1);
      const kind = thing.thing.slice(0, cut) as Kind;
      if (kind === 'contact') {
        if (!gone) {
          if (bringContact(id, thing)) arrived.contacts.push(getContact(id)!.name);
        } else if (getContact(id)) removeContact(id);
      } else if (kind === 'room' && !toldElsewhere(id, deps)) {
        const isHere = passSeed(id) !== null;
        if (!gone) {
          deps.file({ roomId: id, name, key: thing.key, nodes: thing.nodes });
          if (!isHere && passSeed(id) !== null) arrived.rooms.push(name);
        } else if (isHere) removePass(id);
      } else if (kind === 'offer') {
        if (!gone) {
          if (bringOffer(id, thing.offer)) arrived.offers++;
        } else if (offersMade().some(({ offer }) => offer.nonce === id)) dropOfferMade(id);
      }
    }
  } finally {
    bringing = false;
  }
  return arrived;
}

// ── While the game runs ─────────────────────────────────────────────────────

/** What this computer has of the player's goes on the list, and what the list says
 *  beside that comes about here. */
export function listThingsHere(deps: HereDeps): void {
  addWhatIsHere(deps);
  // 📈 (Between two levels they made something that the list was not told of.)
  const { pieces } = skillsSaid();
  if (Object.values(pieces as object).some((n) => n > 0)) sayThing(getIdentityPub(), skillsSaid(), deps.now());
  // 📖 (Of one that goes further, on another computer, that one is still the word.)
  for (const said of readHere()) {
    const { to } = myThing(getIdentityPub(), said.thing, deps.now()) ?? {};
    if (!(typeof to === 'number' && to >= said.to)) sayThing(getIdentityPub(), said, deps.now());
  }
  bringAbout(myThings(getIdentityPub(), deps.now()), deps);
}

/** What another computer of the player's said first comes about here as well. */
export const learnThings = (news: readonly ThingNews[], deps: HereDeps): Arrived =>
  bringAbout(news.map((one) => one.now), deps);

/** From now on, what the player changes here is their word on it. */
export function followChanges(deps: HereDeps): void {
  const say = (thing: string, said: Said | null): void => {
    if (bringing || takenOver()) return;
    const pub = getIdentityPub();
    if (said ? sayThing(pub, said, deps.now()) : sayThingGone(pub, thing, deps.now())) deps.said();
  };
  onContactChange((pub, contact) => say(thingId('contact', pub), contact && contactSaid(contact)));
  onOfferChange((nonce, offer) => say(thingId('offer', nonce), offer && offerSaid(offer)));
  onBookRead((said) => say(said.thing, said));
  onSkillUp(() => say(thingId('skills', getPlayerId()), skillsSaid()));
  onPassChange((roomId, pass) => {
    const room = thingId('room', roomId);
    // (The list may have one that is theirs now, from when it was a friend's.)
    if (toldElsewhere(roomId, deps) && !myThing(getIdentityPub(), room, deps.now())) return;
    const said = pass && passSaid(pass, deps);
    if (said || !pass) say(room, said);
  });
}

/** For the phone; '' when nothing came over. */
export function thingsArrivedLine({ contacts, rooms, offers }: Arrived): string {
  const told = (names: readonly string[], one: (name: string) => string, many: string): string[] => {
    if (names.length < 2) return names.map(one);
    const known = names.filter((name) => name);
    return [`${names.length} ${many}${known.length === names.length && names.length <= 4 ? ` (${known.join(', ')})` : ''}`];
  };
  const came = [
    ...told(contacts, (name) => (name ? `your contact ${name}` : 'a contact'), 'contacts'),
    ...told(rooms, (name) => `the way into ${name || 'a room'}`, 'rooms'),
    ...(offers > 0 ? [offers === 1 ? 'an offer you made' : `${offers} offers you made`] : []),
  ];
  if (came.length === 0) return '';
  const all = [came.slice(0, -1).join(', '), came.at(-1)].filter((part) => part).join(' and ');
  return `👥 ${all[0].toUpperCase()}${all.slice(1)} came over from your other computer.`;
}
