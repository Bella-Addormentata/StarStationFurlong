# StarStationFurlong
Decentralized hangout game.

Inspired by:
* Habbo Hotel
* Workadventure
* Star Craft
* EverQuest
* Space Trader - https://en.wikipedia.org/wiki/Space_Trader_(Palm_OS)
* Second Life
* Minecraft
* https://en.wikipedia.org/wiki/Star_Wars_Galaxies
* OpenTTD
* Outpost - https://en.wikipedia.org/wiki/Outpost_(1994_video_game)
* Mystical Ninja SNES https://en.wikipedia.org/wiki/The_Legend_of_the_Mystical_Ninja


opensource tech (current stack — see [STUDY-Architecture v006](brainstorming/AI%20BRAINSTORMING/STUDY-Architecture%20v006.md) and the [Browser Support Matrix](docs/TDD/BrowserSupportMatrix.md)):
* https://github.com/BiagioFesta/wtransport — WebTransport server (browser↔node pipe, cert-hash pinned)
* https://github.com/n0-computer/iroh — QUIC hole-punching, relays, blobs (native swarm)
* https://github.com/p2panda/p2panda — signed append-only logs, groups, encryption (RoomLog)
* https://github.com/y-crdt/y-crdt + https://github.com/yjs/yjs — CRDT room state (yrs on the node, Yjs in the browser)
* https://github.com/xch-dev/chia-wallet-sdk + https://github.com/Chia-Network/chia-gaming — deeds, offers, settlement
* https://github.com/mrdoob/three.js/ — rendering
* https://github.com/tauri-apps/tauri — desktop + Android shell
* https://github.com/yacy

earlier explorations (superseded by the studies in [brainstorming/](brainstorming/AI%20BRAINSTORMING/), kept for the ideas they contributed):
* https://github.com/feross/simple-peer · https://github.com/webtorrent/webtorrent · https://github.com/cabal-club · https://retroshare.cc/ · https://github.com/Tribler/tribler
* https://github.com/Kaetram · https://worldofclaudecraft.com/

## Quickstart: Try the Playable Demo

The current playable prototype is the Phase 1 core loop demo.

```bash
cd prototypes/0.29.0-core-loop-demo
npm install
npm run dev
```

Full setup instructions: [prototypes/0.29.0-core-loop-demo/README.md](prototypes/0.29.0-core-loop-demo/README.md)

> **Which folder is current?** The one named by `RELEASE_FRONTEND` in
> [release.yml](.github/workflows/release.yml) — that is the demo a tagged release
> actually ships as the app. The folder's version prefix is the release line it was
> *started* on, not the current version: `0.29.0-core-loop-demo` is what v0.35.0
> ships. Earlier `0.2x` folders are frozen and kept for reference.

### Default station (where a first run docks)

A brand-new install docks at the **default station's welcome room** and never
mints an empty home module of its own at startup, so a new player's first sight
is a whole station with people in it. The room is one constant — `WELCOME_ROOM_LINK` in
[`prototypes/0.29.0-core-loop-demo/src/defaultStation.ts`](prototypes/0.29.0-core-loop-demo/src/defaultStation.ts)
— and the station's layout ships beside it as
[`defaultStation.atlas.json`](prototypes/0.29.0-core-loop-demo/src/defaultStation.atlas.json),
so the whole station renders from space before the room has even synced. The
file header explains how to point a build at a new station (`exportWelcomeLink()`
in the devtools console of the new welcome room, paste the link, re-export the
atlas the same way). The link names the room and its key and no computer. No
particular computer has to be on, only one that has been in the room: a
newcomer's node reads the room's list in the public DHT and dials the computers
on it. Until an install has reached the welcome room once,
every start with no other room to go back to docks there, and if nobody answers
it stays docked in an empty copy of the room and keeps asking (the rules are in
[`welcomeOnly.ts`](prototypes/0.29.0-core-loop-demo/src/welcomeOnly.ts)). On a
first start the title shows where that search stands, one line per step, and
NEW PLAYER holds the reveal for the room: the station is revealed by itself when
the room answers, BEGIN CLONING lights after 45 seconds without an answer, and is
there throughout
([`firstRunSteps.ts`](prototypes/0.29.0-core-loop-demo/src/firstRunSteps.ts)). A link
to the welcome room that another player hands a newcomer (`?seed=`) is used as
given, so the newcomer's computer also dials the node that link names, and on
arrival it is that pass that MY ROOMS keeps for the room. It no
longer falls back to a module of its own, so a new player's first room depends
on a computer that holds the room being in reach: any one on the room's list
([`room_list.rs`](prototypes/0.29.0-core-loop-demo/ssf-p2p-node/src/room_list.rs)) and,
where that list leads nowhere, one whose beacon is lit (the BEACON row in SpacePhone →
SETTINGS → NETWORK: out on Chia's main network until the player lights it, lit from the
start on a test network; that path has not been run on two real computers yet). Once
reached, the station stays one tap away in SpacePhone → ACCESS → DEFAULT STATION.

### Every other start (back to the last room)

A start takes the player back to the room they were last in
([`lastRoom.ts`](prototypes/0.29.0-core-loop-demo/src/lastRoom.ts)), and keeps
trying while that room or the computer's own node does not answer. For a player
who loaded their backup on several computers it is the room they were last in on
any of them: each computer leaves a sealed note, on the Mainline DHT for about
two hours and in the player's home for two months
([`lastRoomNote.ts`](prototypes/0.29.0-core-loop-demo/src/lastRoomNote.ts),
[`lastRoomKeeper.ts`](prototypes/0.29.0-core-loop-demo/src/lastRoomKeeper.ts)).
Two lists go from computer to computer the same way
([`listTravel.ts`](prototypes/0.29.0-core-loop-demo/src/listTravel.ts)): one of
the player's modules
([`myModules.ts`](prototypes/0.29.0-core-loop-demo/src/myModules.ts)), and one of
their contacts, the keys to friends' rooms and the offers they made
([`myThings.ts`](prototypes/0.29.0-core-loop-demo/src/myThings.ts)). The chips a
room has for them come to the computer they play on, with the first key or click
there ([`chipsFollow.ts`](prototypes/0.29.0-core-loop-demo/src/chipsFollow.ts)).
No start makes a module: a player asks for one at a door's keypad, and one with
neither a last room nor a module docks at the welcome room again.

### The game's log on Windows

What the Windows app and its node print goes to
`%LOCALAPPDATA%\StarStationFurlong\logs`: `game.log` is this run or the last one,
`game-1.log` to `game-5.log` the ones before it
([`log_file.rs`](prototypes/0.29.0-core-loop-demo/src-tauri/src/log_file.rs)). Nothing
sends these files anywhere. They hold no secret keys, but the wallet's address and
internet addresses, the player's own and those of others they were connected with,
so look through one before you hand it on.

---

## Repository Structure

The project is structured according to game development industry standards to maintain a clean separation between design, technical architecture, and implementation:

* **[`TODO.md`](TODO.md)**: The live work tracker — critical path, spike backlog, and a dated Done log.
* **`docs/GDD/` (Game Design Document)**: Contains all high-level game design concepts, storylines, core gameplay loops, crafting systems, and economy balance.
* **`docs/TDD/` (Technical Design Document)**: Contains system architecture, data structures, and technical specifications for how the game operates under the hood.
* **`docs/API/`**: External code references, code links, and API standards.
* **`brainstorming/`**: Unstructured ideation, AI notes, and raw concepts before they are formalized into the GDD or TDD.
* **`src/`**: Source code for the actual game client and server (to be populated).
* **`prototypes/`**: Quick throwaway code, proof-of-concepts, and playable demos to test game mechanics and technical feasibility.

---

## Who serves a room

No machine is picked to host a room, the welcome room included. Every computer
that has loaded a room keeps a copy on its own disk and hands it to visitors, so
a room still loads while its owner's computer is off, as long as one computer
that holds it can be reached
([`roomHolders.ts`](prototypes/0.29.0-core-loop-demo/src/roomHolders.ts)).

A visitor finds one of them without being told of any. Each room has a list, on
the Mainline DHT, of the computers that hold it and are online now, and each of
these writes itself into it every ten minutes
([`room_list.rs`](prototypes/0.29.0-core-loop-demo/ssf-p2p-node/src/room_list.rs)).
A visitor's computer reads the list and dials a few of those on it, picked at
random, so the visitors are shared out among all who are online. Once it has the
room it is on the list too. The lobby chat and the board of the market
([`marketBoard.ts`](prototypes/0.29.0-core-loop-demo/src/marketBoard.ts)) belong to
everybody and have such a list each, so a player who knows nobody finds the
others there.

What that puts on record: once a room has finished loading through the
computer's own node, the game files that node in the room (the node's id and
relay addresses, signed with the player's key), where everyone with a pass to
the room can read it. For a public room such as the welcome room, whose key
ships in every build, that is anyone: the room lists the computers of its most
recent visitors, and a node's id is enough to look up its network addresses,
because a node publishes them under its id by default (the Mainline DHT;
`SSF_NO_DHT=1` turns that off, and the lists above with it). Games count 64
records at most, each for up to 30 days after its last visit, and passes minted
in the room name the owner's computer and the seven most recent others. Those
are limits on what games use, not on what is kept: a record stays in the room's
shared state, readable to whoever has the room's key, until a game that files
its own record clears it (records more than 60 days old and the ones past the
freshest 64, sixteen at a filing). In a room where nobody files any more, old
records stay. Only the owner's record carries direct network addresses itself.

A ferry's room gets such a record from afar as well. While you stand in a room
with a gate that docks ferries by itself (AUTO-DOCK FERRIES), your game writes
the docks of a ferry that calls there, so your computer has the ferry's room
too, and files itself in it, though you never went aboard. It does so while
fewer than eight others are on record there. That way the ferry goes on while
its owner's computer is off.

Ferries go on with nobody in the game, too. Any computer that is on and has a
station's room and that of a ferry which calls there keeps the ferry on its
timetable: its node docks it at the gates that have AUTO-DOCK FERRIES on, casts
it off again, and calls the other computers that have the two rooms, so that all
of them know
([`ferry_keeper.rs`](prototypes/0.29.0-core-loop-demo/ssf-p2p-node/src/ferry_keeper.rs)).
What it goes by is the game's own code
([`ferryNodeEntry.ts`](prototypes/0.29.0-core-loop-demo/src/ferryNodeEntry.ts)), in
a process of its own that has no network, no files and none of the player's keys.
Where several computers are on, one does it and the others see that it is done;
where a player stands at the gate, their game comes first. One that was off or
asleep has the ferry as it was when it went, so it lets the others answer before
it does anything, for two minutes at most. The node runs for as long as the game
is open on that computer, in any room and minimized too, or for as long as
`ssf-p2p-node` does that was started by itself. `SSF_FERRY_KEEPER=0` turns this
off.

The list on the DHT says which of those computers are online now, by node id.
Only someone who has the room's key can find it or read it: in a private room
its members, in the welcome room anyone who has the game. Whoever can read it
can write in it too, made-up computers included. Such an entry leads nowhere,
since a computer proves its id when it is dialed, but enough of them can crowd
the others out: the list has 25 places, and where more computers are online they
take turns. An entry is gone twenty minutes after its computer went off.

One switch keeps a computer off both, in every room: SpacePhone → ACCESS → ROOM
HOLDERS → *List my computer in the rooms it holds*. It is on by default.
Switching it off takes the computer off every room's list on the DHT, within
seconds, or a minute or two where it holds many rooms. It leaves a mark in its
place for twenty minutes, so that an older copy of a list cannot bring it back;
the mark does not name the computer. Its record in a room goes at once in the
room you are in, and in any other room at your next visit there, together with
any record of this same computer filed under another identity that played on it
(before Contacts → Restore identity, for instance). A record of another computer
where the same identity plays is left to that computer's own switch. A record
not refreshed for 30 days stops counting by itself (it is cleared later, as
above). Off, the computer still reads the lists, to find its own way in and the
others in a room you have open, and still keeps and hands on its copies; other
players' games just no longer count a copy that came from it alone as the whole
room. Your own game still does: it keeps a note on this computer of the rooms it
has loaded (which room, on which node; never sent to anyone), so a room your
computer holds still opens for you with nobody else online, listed or not. A
second note is of the rooms it has only had open in the background, such as that
of a ferry that calls. Of those it goes by its own copy once nobody else has
answered for six seconds, since nobody here was in there to see it change.

The computers in a room get to know each other from the ones they are linked
with, and dial each other. As soon as two are linked, each asks the other for
what its own copy lacks, and from then on they hand on only what is new. Every
few minutes each asks one of the others again, in turn, so that nothing it has
missed is missing for good. A visitor's computer, which lacks all of the room,
asks only two at a time. So an arrival costs two of the others a copy of the
room, and the rest about 100 kilobytes each, with nine players there or with
nineteen.

What it does not promise: a holder's copy may be old, and nothing yet proves a
copy is complete or unaltered. Copies merge, so an old one is brought up to
date by the first fresher holder it is linked with.

## Whose a room is

A room has a deed: a few lines in its own data, each signed with a player's key
([`roomDeed.ts`](prototypes/0.29.0-core-loop-demo/src/roomDeed.ts)). The id of a
new room is worked out from its maker's key, so nobody else can sign its first
line. A hand-over adds a line signed by the owner, and an offer that is taken
one signed by the taker, with the owner's signed offer in it. Whoever is in a
room can still write over its data, so every game remembers the deeds it has
seen, goes by them, and puts back what somebody took out
([`roomDeedDoc.ts`](prototypes/0.29.0-core-loop-demo/src/roomDeedDoc.ts)).

There is no server and no blockchain in this, and that is its limit: an owner
who gives one room to two players has signed both, and each game stays with the
one it saw first. A room from before there were deeds gets its first line from
its owner's game at their next visit. Nothing in such a room's id says whose it
is, so there, too, a game stays with the deed it saw first. The deed says whose
a room is. It does not keep a changed game from altering what is in a room that
it has a pass to.

---

## Cutting a release

A `vX.Y.Z` tag triggers [release.yml](.github/workflows/release.yml), which builds the
Tauri app from `RELEASE_FRONTEND` and uploads the `ssf-p2p-node` binaries. Two things
have to be true **before** the tag is pushed. The workflow checks both on the tagged tree
(the *Release guard* step) and stops — no tag created on the manual path, no draft on
either — if one is off; it names the mismatch but does not fix it for you:

1. **`## Unreleased` must already be renamed to `## vX.Y.Z — <date>`.** The release body
   is extracted with `awk '/^## v/{n++; next} n==1{print}'` — the first `## v...`
   section, deliberately skipping `Unreleased`. Tag without doing this and the release
   ships the *previous* version's notes. Leave genuinely unshipped work under a fresh
   `## Unreleased` above it.
2. **The version is bumped in all NINE places.** `grep` for the old version finds seven
   and misses both `Cargo.lock` crate entries.
   [`src/version.ts`](prototypes/0.29.0-core-loop-demo/src/version.ts) carries the
   authoritative list and is itself the ninth — follow the note there, not a blind
   search-and-replace.

Pushing the tag is the usual trigger, not the only one. When `refs/tags` pushes are
refused from where you are (the environment that prepared v0.35.0 could push branches
but 403'd on tags), start the same workflow by hand — **Actions → 🚀 Publish Sovereign
Releases → Run workflow**, or

```bash
gh workflow run release.yml -f tag=vX.Y.Z -f target=<commit sha>
```

`target` is the commit to tag. Name it explicitly whenever `main` has moved past the
commit you smoke-tested; blank means the head of the ref you dispatched from. The
workflow runs the guard on that commit, creates the annotated tag itself, and then runs
the ordinary pipeline. A tag that already exists is reused exactly as it stands — never
moved — which also makes this the way to re-run a release whose earlier run failed.
Dispatch from `main` (the trigger lives there); the built tree still comes from the
tag's commit. The two conditions above are properties of that commit and are guarded
the same way on both paths; release runs are serialized, so a second start for the same
tag queues behind the first rather than disturbing its draft.

### CHANGELOG and TODO entries: add them at merge time

`CHANGELOG.md` and `TODO.md` are both prepend-at-the-top files, so **every** open branch
that edits them collides with whichever one merges first. With a deep PR queue that means
one merge can leave twenty branches conflicting on documentation alone.

So: **don't edit `CHANGELOG.md` or `TODO.md` in a feature branch.** Once the PR lands, add
the entry to `main` in a follow-up commit. The conflicts this avoids are pure overhead —
nobody ever disagreed about the code.

⚠️ **The follow-up commit is mandatory, not optional.** A squash-merge message is good
context and belongs in the history, but it is **not** a substitute: `release.yml` reads
`CHANGELOG.md` and nothing else — there is no step that imports commit messages. An entry
that exists only in a merge message is absent from the release body, which is the exact
failure this whole section exists to prevent. If you skip the follow-up, the change ships
undocumented.

*(If the queue grows enough that even this chafes, the standard fix is changelog
fragments — one `changelog.d/<pr>.md` per PR, concatenated at release. That needs a step
added to the release workflow, so it is a deliberate change rather than a convention.)*

---

## License

StarStationFurlong's own work in this repository is released under the
[Do What The Fuck You Want To Public License, Version 2](LICENSE) (WTFPL, SPDX
`WTFPL`): copy it, change it, share it, do what you want with it. It comes without
any warranty, to the extent permitted by applicable law.

Third-party pieces bundled here keep their own licenses, which the WTFPL does not
replace:

* The arcade's NES homebrew games and the emulators it ships (jsnes, EmulatorJS and
  its cores) are under Apache-2.0, GPL, zlib, CC BY, MPL and non-commercial terms,
  listed game by game and core by core in
  [`public/arcade/README.md`](prototypes/0.29.0-core-loop-demo/public/arcade/README.md),
  with the texts in [`public/arcade/licenses/`](prototypes/0.29.0-core-loop-demo/public/arcade/licenses/).
* The party speaker's recordings are CC BY-SA 3.0 and CC0, credited in
  [`public/audio/LICENSES.md`](prototypes/0.29.0-core-loop-demo/public/audio/LICENSES.md).
* The forked `librqbit-dht` and `librqbit-tracker-comms` crates under
  [`ssf-p2p-node/vendor/`](prototypes/0.29.0-core-loop-demo/ssf-p2p-node/vendor/) are
  Apache-2.0, with each fork's changes in its `SSF-FORK.md`.
* The face tracker's model, `public/models/face_landmarker.task` (MediaPipe Face
  Landmarker, by Google), is Apache-2.0, with its source in
  [`public/models/README.md`](prototypes/0.29.0-core-loop-demo/public/models/README.md).
* The libraries pulled in through npm and Cargo are under their own licenses.
