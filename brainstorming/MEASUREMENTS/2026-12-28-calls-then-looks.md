# Calls for a while, then looks at the DHT, 2026-12-28

> **What this is:** the runs behind the change that ends the calls to computers that never answer (`calls.rs`). First 49 runs with throwaway variants of the node, to see what each way of calling less would cost. Then 15 runs with the change itself and its real times.
>
> **Result:** a computer that comes back while the others still call it is linked after 0.4 s, as before. One that comes back later, when they have stopped, is linked after 17 to 30 s: their next look at the DHT sees its new record, or its own knock gets it in. Its router gets about 33 packets a minute for 19 minutes after it went off, and then none. Before, it got them for as long as the room named it.
>
> **How to read it:** a call is a dial of the node: eight attempts, over after some four and a half minutes where nobody answers. A look is one question to the DHT for a computer's address record, and no packet to the computer. Times count from the start of the node that comes back. "Stayed" is the computer that was on all the time. IP addresses and node ids are left out.

## 1. Before the change: four ways of calling less

Two computers in a room, each behind a router that lets nobody in. One goes off and comes back. The other one called it in one of these ways:

| How the one that stayed called | Back after 7 min | Back after 31 min | Back after 70 min |
|---|---|---|---|
| **As it was:** a call follows a call | 0.3 to 0.4 s | 0.3 s | – |
| **Once:** no call after one that nobody answered | 6 s, 4 min | 4 min 45 s, and once **no link** in 25 min | 31 s |
| **Growing waits** of 1, 2, 4, 8, 15 min | 0.4 s | 0.3 s, 3 min 13 s | 31 s |
| **A look** at the other one's record every minute, a call when it is newer | 6 to 33 s | 33 s, 53 s | 15 s |
| **Calls for a quarter of an hour, then looks** every 30 s | 1.1 s | 15 s (after 21 min) | – |

- **The calls are what links at once.** They keep the router of the one that stayed open toward the other. Whoever comes back gets in with its first packet.
- **Without them the knock has to do it, and an old knock is in its way.** A knock stays on the DHT after whoever knocked has gone (TODO, the DHT knock's follow-up (8)). The one that stayed opened its router for the knock of the other's first visit, in vain, and after such an opening it leaves that address alone for ten minutes. The new knock of the one that came back after 7 minutes fell into that time: 4 minutes. By the time the other one came back after 31 minutes, its address had had the three openings that an address gets in an hour: one at its first visit and two for the old knock. Where the room's list was off too, nothing was left: no link in 25 minutes.
- **A look finds it.** A node signs its address record anew when it starts and when its addresses change, and puts that same record again every hour. So a new record says "started or moved", and how old a record is says nothing.
- **A look has to read every answer.** After a restart, five computers had their new record on one of the eight DHT nodes and the old one on the other seven. The DHT library's own "most recent" gives the first answer that arrives, and that was the old one: a link after 4 min in place of 15 s.
- **Three computers:** with no repeat calls the one that came back got in through the member that had no old knock for it (30 s), and was introduced to the other a second later.
- **What the calls cost:** about 37 packets of 1.2 kB a minute at the router of the computer that is off, from each computer that calls it. That is 2.7 MB an hour.

## 2. The change itself

The node as this pull request builds it, with its real times: calls for 15 minutes after a link was lost and for this computer's own first 15 minutes, then looks every 30 s (every 4 min after an hour). Every run is one room, and every computer has a router of its own that lets nobody in.

| Run | Linked again after | How |
|---|---|---|
| Back after **7 min**, room list off | **0.4 s** | The one that stayed was still calling. The first packet of the one that came back got in |
| The same, room list on | **0.4 s** | The same |
| Back after **21 min**, room list off (three runs) | **21.4 s, 25.4 s, 27.4 s** | The calls had stopped two minutes before. The look saw the new record, and that call landed at its first attempt |
| The same, room list on | **24.4 s** | The same |
| Back after 21 min **behind another router** | **23.5 s** | The same, at the new address |
| Back after 21 min, **three computers** | **17.5 s** and **18.4 s** | One of the two that stayed saw the record. The other heard from it that the third is in the room, and dialed: an introduction is not held back |
| Back after 21 min, the one that stayed has the change, the other one **the node as it was** | **26.9 s** | The look |
| Back after 21 min, the one that stayed is **the node as it was** | **0.3 s** | It never stopped calling |
| Back after **45 min** | **24.4 s** | The look. Nothing had come to its router for 26 minutes |
| Back after **75 min**, when the looks come every 4 minutes | **30.4 s** | Its own knock. It calls for its first 15 minutes, as every computer does that has just started, and its call knocked after 3 s. The one that stayed looks for knocks every 30 s: it read this one, opened its router, and the call that was running got in. Its next look at the record had not come yet |
| **No internet for 10 min** at one of two, both games left running | **0.4 s** after it was back | Both were still calling |
| **No internet for 25 min**, room list off | **3.9 s** | The other one had stopped calling. The one that was cut off called all the time, as it does while its DHT is silent. Its knock opened the other's router |
| The same, room list on | **2 min 4 s** | The same. The knock of the call that was running had not been stored, and a call knocks again only after two minutes |

- **The look sees a record that one DHT node holds.** In the seven runs of two computers with a return after 21 minutes, the new record was on one of the eight DHT nodes and the record from before on the other seven, for all of the 90 s that were watched. In the six of them that the look linked, it saw the new one. (After 7, 45 and 75 minutes the new record was on all eight.)
- **What gets to the router of the computer that is off:** about 33 packets a minute (0.66 kB/s) for 19 minutes, 625 packets and 0.75 MB in all, and then nothing: in the run of 45 minutes not one packet in the 26 minutes that were left, and in the run of 75 minutes not one in the 56. The node of before sent the same, and went on (the run in which it stayed: 678 packets in the 21 minutes, and no end).
- **Chia was off in every run.** A computer whose player turned LIST ME on is also sent to by the chain's holds, three minutes in about every ten for as long as its listing stands (`chia_watch.rs`). The rule leaves those alone. They skip a computer that a dial is running for, so by the code the endless calls kept them from running, and they run where the calls have stopped. That was not run.
- **When the calls stop:** the log says `is not called again for now` 15 min 30 s after the computer went off. The call that is running then goes on to its end, so the last packet leaves after 19 minutes.
- **An outage is the slow case.** A computer whose internet was down has the record it had. The others cannot see in a look that it is back, so it has to get to them. Its own calls and their knock do that: within seconds, or after the two minutes that a running call waits before it knocks again.

## 3. Setup

- **One Linux machine**, network namespaces: 8 DHT nodes with a public address each (`n0-mainline` 0.5.0) and up to 32 homes at once. A home is a router (`iptables`: `MASQUERADE` that keeps the game's port, what comes in from outside is dropped unless it was asked for) and one computer behind it. A router forgets after half a minute whom a computer sent to. No way to the real internet.
- **A computer that is off:** its node and page are ended, and its router drops and counts what comes for it before the router's own table sees it. Linux otherwise keeps an opening alive on packets from either side, and the calls of the one that stayed alone would hold the other's router open.
- **The computers:** the node on its default ports, Chia off, multicast DNS off, nothing else set but the DHT's way in. The page is a stand-in that is not in the repository, a test file beside `tests/dial_landed.rs` that plays one page: it brings or asks for the room and then writes every 20 s, naming the others of the room with every message, as the game's page names a room's holders.
- **Section 1:** main at `87ac1f8` with a patch that is not in the repository: one switch for each way of calling.
- **Section 2:** the node of this pull request, unchanged, as it was before the four mends that a reading of its Chia side brought (the pull request names them). They were not run here. Three of them change what a page is told and what the privacy document says, and no call or look. The fourth: a dial that a room's list began and that ends before the chain no longer counts as the call that nobody answered, so it cannot use up the one call that a new record brings. That can add a call and takes none away. "The node as it was" is main at `87ac1f8`.
- **An outage:** the router of one computer drops everything in both directions for the time given.

Not run: two computers in two real homes, a router that changes the game's port, rooms of more than three, a room that the player waits for (the unit tests hold that), the Chia lane, and the real DHT, where a look is a lookup among millions of nodes and not a question to eight.
