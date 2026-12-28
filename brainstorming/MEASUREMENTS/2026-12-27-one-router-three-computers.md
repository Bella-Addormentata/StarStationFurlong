# Three computers behind one router, dialed by a newcomer, 2026-12-27

> **What this is:** the record of a fault that a real newcomer's log showed, and of the runs in a small network on one machine that reproduced it and tried its repair ([#570](https://github.com/Bella-Addormentata/StarStationFurlong/pull/570), `meant_for.rs`).
>
> **Result:** three computers of one home hold a room, and somebody comes in from outside. With v0.62.0's node on all of them, one of the three was never reached. With the repair on all of them, all three were, within 25 s. With it on the newcomer's side alone all three are reached as well, the last one after up to two and a half minutes.
>
> **How to read it:** times count from when the newcomer's page opened. "Old" is the node of v0.62.0, "new" the one of #570. Computer names, IP addresses and room keys are left out, and node ids are cut short.

## 1. What the newcomer's log said

A brand-new player with v0.61.0 came into SSF-WELCOME by the room's list alone (TODO, "No host for the welcome room"). The list named three computers, all behind one public address. Two let it in after 48 and 53 s. Its dial to the third went to the two ports that the openings of the other two had come from, and six of its eight attempts ended at once with `invalid peer certificate: UnknownIssuer`.

Three things came together:

- **An opening does not say whose it is.** The knocker dials back every address an opening came in from, if it is on the IP it dials (#465). Behind one IP there can be several computers.
- **The first answer decides a dial.** It goes to every address known for the computer at once. Another computer answers too, proves another node id, and that ends the attempt, however good the other addresses are. The endpoint (iroh 1.0.1) keeps an address it was given for a node until it has had nothing to do with that node for a minute, so the next attempt goes there again.
- **Eight such attempts are over in half a minute.** The holder looks for knocks every half a minute, and may open its router only after that.

A second fault showed as the code was read: a node took one dial after another. While one hung whose caller had gone away in the middle, nobody else was answered, for up to half a minute.

## 2. The runs, in one table

Each cell: when the newcomer was linked with the first, the second and the third of the three computers. The newcomer's router passes the game's port on, as with UPnP.

| What the three computers' router does | All old | Newcomer new, the three old | All new |
|---|---|---|---|
| **One outside port per computer**, the same toward everybody | 28.6 s, 28.6 s, **never** (100 s) | 4.6 s, 4.6 s, 24.2 s; the third in other runs after 18 to 87 s, and once after 151 s | 4.4 s, 4.5 s, 24.0 s |
| **Another outside port for every destination** | 28.5 s, 28.7 s, **never** (100 s) | 4.5 s, 4.5 s, 24.0 s; the third in other runs after 82, 87 and 151 s | 4.4 s, 4.4 s, 24.0 s |
| **Passes the game's port on to one of the three** | 0.5 s, 8.1 s, **never** (100 s) | 0.5 s, 4.5 s, 4.5 s; the third in other runs after 68 and 131 s | 0.5 s, 4.5 s, 4.5 s |

The middle column is of 19 runs. The first computer was linked after 20 s at the latest. In two runs the third was not when the run was broken off, after 75 and 130 s; in the 17 others it was.

An old newcomer and three new computers: 31 s, 32 s, never, as between old ones. It does not say whom it means, so they have to answer it.

And where **neither router passes anything on**, and each lets in only an address and port that was sent to before:

| What the routers do with the game's port | All old | Newcomer new, the three old | All new |
|---|---|---|---|
| Both keep it. The three share one address, so that is one of the three | 6.5 s for that one | – | 4.3 s for that one |
| The newcomer's keeps it, the other gives each computer another one | – | **none** (100 s) | – |

## 3. What it shows

- **Who is not meant keeps silent now.** A dial names the computer it means in its first packet. With that on all sides, whose port an opening came from makes no difference: the third computer lands as soon as it opens. The 24 s are its half-minute look for knocks.
- **It pays before everybody has it.** A newcomer's dial that an old computer ends does not use its attempts up. It goes on at once when somebody opens, and otherwise after 62 s, when the endpoint has forgotten the wrong address. Who opens first decides how long that takes in all. Where one computer opens ten seconds before the two others, both dials that are left have its address among theirs, and wait. Then each goes to two addresses that may be either one's, the same one answers both dials first, and the dial it wasn't for waits once more: 151 s. In this network there is no delay and nothing is lost, so the wrong computer is first every time or never. Between real homes that changes from try to try, and one of the tries in between can land.
- **Two routers that both let nobody in** are the case that stays open, as on 2026-11-16 (`2026-11-16-hole-punch-github.md`), but it is wider than that run showed. A router need not pick another port for every destination: one that gives the game one other port, the same toward everybody, is enough, since nobody tells the newcomer which. The computer behind it cannot know either. Whoever is linked with it can see it (TODO, the DHT knock's follow-up (9)).

## 4. Setup

- **One Linux machine**, 15 network namespaces per run: 8 DHT nodes with a public address each, two routers (`iptables`: what comes in from outside is dropped unless it was asked for), one computer behind the first and three behind the second. No way to the real internet.
- **The routers:** "one outside port per computer" is an `SNAT` to a fixed port, "another for every destination" is `MASQUERADE --random-fully`, "keeps it" is plain `MASQUERADE`, "passes on" is a `DNAT` of UDP 44442.
- **The computers:** the node as it is built from the source, on its default ports, Chia off, nothing else set but the DHT's way in. The page is a stand-in: `tests/dial_landed.rs` with one more test in it, which plays one computer.
- **In every run** the first of the three opened the room, and the two others came by the list. The three did not link with each other here, as they do at home over multicast DNS: their dials to one another timed out. So a newcomer has the room only once the first one is reached, which is the third in most runs.

Not run: a delay or loss on the way (this machine's kernel has no `netem`), and three real computers in one home.
