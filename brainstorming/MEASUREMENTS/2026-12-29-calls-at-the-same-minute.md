# A moment that two computers have in common, 2026-12-29

> **What this is:** the runs behind the change that gives every pair of computers one moment in each hour at which both dial (`calls.rs`, `minute_of`; [#596](https://github.com/Bella-Addormentata/StarStationFurlong/pull/596)). 28 runs with the rule's times four or twelve times as fast, so that its hour is a quarter of an hour or five minutes, and 5 runs with the real times. Each is one room of two computers, behind routers that let nobody in.
>
> **Result:** two computers that had both stopped calling each other were linked within a second of their moment in every run in which their clocks agreed (14 of 14), also where one of them or both had started anew since they were last linked. The node of before linked such a pair in two runs of five: once because both had lost the link in the same second, once by the DHT knock, eleven minutes in. A computer that is off gets 45 packets at its router once an hour, for as long as an address record of it stands on the DHT, and none after.
>
> **How to read it:** a call is a dial of the node of eight attempts: 271.5 s and 114 packets where nobody answers. A try is one of three attempts: 91.5 s and 45 packets. Neither is changed by the speed of a run. A look is one question to the DHT for a computer's address record, and no packet to the computer. "The way is cut" means that the two homes cannot reach each other while both reach the DHT. Times count from when the way was open again. IP addresses and node ids are left out.

## 1. Two computers that had both stopped calling

A computer that nobody answers for is called for a quarter of an hour, and after that only its address record on the DHT is looked at ([2026-12-28-calls-then-looks.md](2026-12-28-calls-then-looks.md)). A look finds a computer that has started anew or moved. It finds nothing where both computers are on and neither has changed: each has the record it had. Three ways into that were run. At the end of each, both computers are on, both have the room open, they are not linked, and neither sends the other a packet:

- **Both stayed on.** The way between them is cut. Each calls for its quarter of an hour and stops.
- **One came back.** One is turned off, and the other calls for its quarter of an hour and stops. Then the way is cut and the first is started again. The other's look sees its new record, and the call that brings goes unanswered, as do the calls of its own first quarter of an hour.
- **Both started anew.** The way is cut, and both are turned off and started again. Neither has been linked with the other since it started.

Then the way is opened. Nothing tells either computer that it is.

The node of this pull request, clocks that agree, the rule four times as fast (its hour is 15 minutes):

| Before | The pages | DHT knock | At the moment | The moment came after | Linked after |
|---|---|---|---|---|---|
| Both stayed on | write every 20 s | off | a call, a call | 448.9 s | **449.0 s** |
| Both stayed on | say nothing | off | a call, a call | 205.5 s | **205.8 s** |
| One came back | write every 20 s | off | a call, a try | 20.7 s | **20.9 s** |
| One came back | say nothing | off | a call, a try | 17.9 s | **18.0 s** |
| One came back | write every 20 s | on | a call, a try | 572.3 s | **572.6 s** |
| Both started anew | write every 20 s | off | a try, a try | 764.1 s | **764.4 s** |
| Both started anew | write every 20 s | on | a try, a try | 50.5 s | **50.5 s** |

- **Each was linked by its first attempt**, 0.0 to 0.3 s after the moment that the driver of the runs had worked out from the two node ids by itself. No link was lost in the 95 s that each was watched after.
- **A computer that was linked with the other since it started calls, and one that was not tries.** The one that stayed says `is called for room … at the moment of every 15 min that it and this computer have in common: it was linked with this computer before`. The one that started anew says `is tried for room … with 3 attempts: its address record is on the DHT`.
- **The knock brought nothing sooner.** A knock through the DHT goes out beside a dial, and nobody dialed before the moment.
- **How long the wait is** is a matter of where in the hour the way opens: the moment of a pair comes once in every hour, at a place in it that follows from their two node ids. Half an hour on average with the real times, an hour at the most.

## 2. The node of before, in the same runs

Main at `e18c6f41`, which has the node as it was before this pull request, the rule four times as fast. It calls a computer once an hour too, counted from the end of its own last call, and only one that it was linked with since it started.

| Before | DHT knock | Linked after | What happened |
|---|---|---|---|
| Both stayed on | off | **599.1 s** | Both had lost the link in the same second, so their last calls ended together and their hourly calls began 2.5 s apart |
| One came back | off | **not** in 1305 s | The one that stayed called once, 114 packets to the other's router. The other one had started anew and has no such call |
| One came back | on | **669.4 s** | The one that stayed called at 605.9 s. Its knock got the other to open 64 s into that call |
| Both started anew | off | **not** in 1305 s | Neither has a call for the other. Not one packet passed between the two homes |

## 3. Clocks that differ

Each computer counts the moment by its own clock. One of the two had its clock put ahead (`SSF_CALLS_TEST_CLOCK`), so that it dialed that much before the other. Rule four times as fast, DHT knock off.

| What each does at the moment | The clocks differ by | Linked |
|---|---|---|
| A try, a try (both started anew) | 30 s, 60 s, 90 s | **yes**, each 0.1 to 0.2 s after the later one's moment |
| | 120 s | **no**: the first try was over, 45 packets each way and none met |
| A call first, then a try (one came back) | 120 s, 240 s | **yes**, 0.2 s after the try's moment |
| A try first, then a call | 60 s | **yes**, 0.1 s after the call's moment |
| | 120 s | **no** |
| A call, a call (both stayed on) | 120 s, 240 s | **yes**, 0.1 and 0.3 s after the later one's moment |
| | 300 s | **no** |

- **The later one has to begin while the earlier one still dials**: within a minute and a half of a try, four and a half minutes of a call. That is the dial's own time, which the speed of a run does not change, so it holds for the real times.
- **A clock that is whole hours off changes nothing**: the moment is at the same place in every hour (a unit test holds that, no run).

## 4. A computer that is off

One of the two is turned off for good. The other is started anew after that, so that it has not been linked with it since, and its page names it as before. The off one's address record stayed on the DHT of the runs for all of each watch (on one or two of its eight nodes). What came to the router of the computer that is off, the rule twelve times as fast (its hour is 5 minutes), after the calls of the other's first quarter of an hour had ended:

| The page of the one that is on | Watched for | At the router of the one that is off |
|---|---|---|
| writes every 20 s | 5 moments | **45 packets at each**, 300.0 s apart, and none between: 225 in all |
| says nothing (the mended node of section 6) | 6 moments | **45 packets at each**, 300.0 s apart, and none between: 270 in all |

- **A try is 45 packets in 91.5 s.** The node says `is tried for room … with 3 attempts: its address record is on the DHT`, and 91.5 s later `Nobody answered … this time either: 3 × timed out`.
- **Before** [#579](https://github.com/Bella-Addormentata/StarStationFurlong/pull/579) the same router got about 2,200 packets an hour from each computer that named it, for as long as it was named.
- **A computer with no record is not tried.** `tests/dial_landed.rs` (`a_computer_that_is_on_is_tried_at_the_moment_that_the_two_have_in_common`) plays one with a record and one without: nothing comes to the second, at its moment or after.
- **For how long a record stands after its computer went off was not measured**, and the DHT of the runs says nothing on it. A node puts its record again every hour for as long as it runs. BEP 44 lets a DHT node drop an item two hours after it was last put. `n0-mainline` 0.5.0 keeps the thousand that were last put or asked for, with no time limit, and libtorrent keeps 700 and by default drops none for its age. On the real DHT the nodes nearest a key also come and go.

## 5. With the real times

The node of this pull request and main's, nothing set but the DHT's way in: calls for 15 minutes, an hour between the moments.

| Before | DHT knock | Node | The moment came after | Linked after |
|---|---|---|---|---|
| Both stayed on, pages write | off | this pull request | 21 min 16.4 s | **21 min 17.0 s** (a call, a call) |
| One came back, pages say nothing | off | this pull request | 54 min 50.6 s | **54 min 51.3 s** (a call, a try) |
| Both started anew, pages write | off | this pull request | 56 min 59.9 s | **57 min 0.5 s** (a try, a try) |
| One came back, pages write | on | this pull request | 54 min 49.9 s | **54 min 50.9 s** (a call, a try) |
| One came back, pages write | off | main | – | **not** in 66 min 45 s. The one that stayed called once, 44 min 16 s after the way was open: 114 packets to the other's router, and none came back |

## 6. A room in which nothing is said for two hours

A page says nothing for as long as nothing in its room changes, and two hours after a computer was last named the node's looks for it stop. One of the fast runs of section 1 went that far: both stayed on, the pages said nothing, and the way was opened only after 37 minutes, which is two and a half of that run's hours. The two were linked 0.1 s after their moment (587.3 s, 587.4 s). But each made a whole call there and no try, and said `no call to it has gone unanswered since its address record on the DHT was new`. Once the looks have stopped, the node owes a computer one call for when it is named again, and the moment had taken that call for its own. It would have done so at every moment after, so a computer that is off would have got a whole call an hour from every room that stands still.

The mend, in this pull request: the moment makes a call of a try only for a record that no look had seen. `tests/dial_landed.rs` now goes on until the looks have stopped and holds every moment to a try of three attempts. Against the node as it was, it fails. Four more runs, the rule twelve times as fast (its hour is 5 minutes, and the looks stop after 10), the pages say nothing:

| Before | Node | Result |
|---|---|---|
| Both stayed on, the way opened 18 min later, when the looks had stopped | mended | Linked **164.5 s** after, 0.1 s after their moment: a try, a try |
| Both started anew, the way opened 14 min later | mended | Linked **156.0 s** after, 0.2 s after their moment: a try, a try |
| One is off for good, six moments | mended | A try at each moment, also at the five after the looks had stopped: **45 packets** each time at the router of the one that is off |
| The same, seven moments | as it was | A try at the first moment. At each of the six after the looks had stopped a whole call: **114 packets** each time (the last one still ran when the watch ended) |

## 7. Setup

- **The network** is the one of the day before ([2026-12-28-calls-then-looks.md](2026-12-28-calls-then-looks.md), section 3): one Linux machine, network namespaces, 8 DHT nodes with a public address each (`n0-mainline` 0.5.0), and 58 homes. A home is a router that lets nobody in and forgets after half a minute whom its computer sent to, and one computer behind it. No way to the real internet.
- **The way between two homes is cut** where their routers meet: what goes from the one's address to the other's is dropped and counted, in both directions. Both go on reaching the DHT. A run goes on once that count has stood still for 45 s, and not before the rule's quarter of an hour and one call are over.
- **The moment** of a pair is worked out by the driver of the runs from the two node ids, in Python, as `minute_of` works it out. The times above are measured against that, and against the lines of the two nodes' logs.
- **The computers:** the node on its default ports, Chia off, multicast DNS off, the room's list off, the DHT knock off where the tables do not say otherwise. The page is the stand-in of the day before. It names the other computer with every message, every 20 s, or only once, when it opens the room ("say nothing").
- **Speed:** `SSF_CALLS_TEST_SPEED=4` or `12` makes the times of the rule that many times as fast: the quarter of an hour of calls, the looks, their two hours, and the hour of the moment. The times of a dial are its own and stay.
- **A computer that is off:** its node and page are ended, and its router drops and counts what comes for it.
- **The nodes:** sections 1, 3, 4 (first row) and 5 ran the node of this pull request as it was first built, which section 6 calls "as it was". Three changes came after: the mend of section 6, the try that is no longer told to the room's pages, and one more line in the log. The mended node of section 6 has the first and the last of them. None of the three changes when a dial begins or what it sends, save in the state that section 6 is about, which no other run reached. Section 2 and the last row of section 5 ran main at `e18c6f41`.

Not run: two computers in two real homes, real routers, and the real DHT, where a look is a lookup among millions of nodes and took 1 to 4 s when it was last measured, so that a try begins that much after its moment. For how long a record outlives its computer there. Chia on, with which a try can go on to the chain for a room that the player waits for. A pair of which one has the node of before: the two meet by chance, as before. Rooms of more than two. A computer that sleeps through its moment, or whose clock is set while it runs (unit tests hold what the node does then).
