# Calls to computers that are off, 2026-12-28

> **What this is:** how often the node calls a computer that is not online, read from the log of a real one, and what came of calling it less often, in the test network of [the day before](2026-12-27-one-router-three-computers.md) ([#574](https://github.com/Bella-Addormentata/StarStationFurlong/pull/574)).
>
> **Result:** the calls have no pause between them, and it stays that way. They keep a router open toward the computer that is off: when it came back after four or five minutes, it was linked after 0.4 to 20 s. Where there had been pauses it took 45 to 95 s. They cost about 1.1 kB/s for each computer that is off. Only the log is shorter now.
>
> **How to read it:** a call is a dial of the node: eight tries, over after some four and a half minutes where nobody answers. IP addresses and node ids are left out.
>
> **Since then:** the calls go on without a pause for a quarter of an hour after a link was lost, and no longer for as long as the room names the computer. After that the node looks for it on the DHT ([Calls for a while, then looks at the DHT](2026-12-28-calls-then-looks.md)). What was measured here is why the first quarter of an hour was kept.

## 1. What was found

The log of a home computer on which the game (v0.62.0) was open for 3 h 39 min. It called four computers in vain. One of them had last been in the room the day before:

| Called | Tries that failed |
|---|---|
| that one | **488** |
| three others | 8 each |

That is a try every 27 s, without a break. With the 48 knocks that went with them, they were half of the log's lines and two thirds of its size.

A page names up to eight computers of the room's record with every sync message (`src/roomHolders.ts`), and the record keeps each for 30 days after it was last there. The node calls every one that it has no link with, unless a call to it is running. So the next message after a call that nobody answered begins the next one.

What one computer that is off costs, in the test network with its eight DHT nodes: 0.4 kB/s in and 0.75 kB/s out, 4 MB an hour.

## 2. Called less often

What was tried: a minute's pause after the first call that nobody answered, two after the second, then four, eight, and fifteen from then on. In 3 h 39 min that would have been 14 calls in place of 49.

Two computers are in a room, and one goes off. When it comes back, the other one is in such a pause. So its own call has to get in, or its knock through the DHT, or the other one finds it on the room's list. Each time is one run: how long after its start the two were linked, and in brackets for how long it had been off.

| The router of the one that comes back | The router of the one that stayed | Called with pauses | Called without a break (#573) |
|---|---|---|---|
| passes the game's port on | keeps the game's port, lets nobody in | **45 s** (290 s) | 0.4 s (244 s) |
| keeps the game's port, lets nobody in | keeps the game's port, lets nobody in | **45 s** (290 s) | 0.4 s (244 s) |
| passes the game's port on | one outside port per computer, lets nobody in | **95 s** (240 s) | 10 s (245 s) |
| passes the game's port on | another outside port for every destination, lets nobody in | **95 s** (240 s) | 20 s (245 s) |

**What the calls do.** They go out from the router of the one that stayed all the time, so it lets in who is called. Where it keeps the game's port, the first packet of the one that comes back gets in. Where it gives the game another port, nobody can call there, and it is the next try of the one that stayed that lands. That takes half a minute at most.

**Why it took so long with pauses.** A knock stays in the DHT after whoever knocked has gone (TODO, the DHT knock's follow-up (8)), and doesn't say how old it is. So the one that stayed found the knock of the other's first visit, opened its router toward it for three minutes, and nobody came in. After such an opening it leaves that address alone, until ten minutes after the opening began (`OPENING_REST` in `dht_knock.rs`). The knock of the one that came back fell into that time. What linked them was the next look at the room's list, and that comes every five minutes. So it can take as long as that.

Whoever came back sooner, up to some two minutes after the last call, was linked after 0.4 to 10 s. The router was still open to them, or the three minutes weren't over.

## 3. What was done

- **The calls have no pause.** `main.rs` says why where they begin, and a test holds that a computer is called again at once.
- **The log has one line for a call,** once nobody has answered the one before, until there is a link again. The evening of section 1 would have had about 100 lines in place of 560.

Not done: an opening like the one for a knock, a packet every 15 s, would keep the router open too, for about a tenth of the traffic. With 1.1 kB/s it isn't worth a second way of calling.

## 4. Setup

- **The network** of the day before (its section 4), with one computer behind each of the two routers. A router here forgets after half a minute whom a computer sent to (this kernel's own way is two minutes).
- **With pauses,** the one that stayed made calls of two tries, and paused for a quarter of an hour after the first, so that a run was over in six minutes.
- **The one that came back** got the room from its own disk, and its page named nobody.

Not run: two computers in two real homes, and more than one that is off.
