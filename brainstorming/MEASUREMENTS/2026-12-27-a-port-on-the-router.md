# A port on the router, asked for until there is one, 2026-12-27

> **What this is:** why a computer whose router speaks UPnP had no port on it, and the runs in a small network on one machine that show the old way and the new one ([#571](https://github.com/Bella-Addormentata/StarStationFurlong/pull/571), `port_map.rs`).
>
> **Result:** the node of v0.62.0 asks the router once, as it starts, and gives it one second to answer. With a slower router, or one that refuses then, it has no port until it is started again. The new one asks until it has one, takes up the rule that an earlier run left, and gives the port back as it stops. Three computers behind such a router were all linked with a newcomer after half a second. With v0.62.0 none was within a minute.
>
> **How to read it:** times count from the node's start, and in section 3 from when the newcomer's page opened. IP addresses and node ids are left out.

## 1. What was found

On 2026-12-27 a computer's node had no port on its router, though that router had given it one earlier that day and still had the rule. Why the router gave none that time was not looked into. That the node never asked again is iroh's doing (1.0.1, with `portmapper` 0.19.1 and `igd-next` 0.17.1):

- **It asks as it binds its socket, and never again.** The later askings belong to its look at the network, and that ends before it asks the router where no relay is set (`DirectAddrUpdateState::run`). This node has none.
- **It gives the router one second.** The search says that a router may take three (`MX: 3`).
- **By UPnP alone.** NAT-PMP and PCP are only tried where an earlier look has found them, and without a relay there is none.
- **For another outside port at every start**, and never gives one back. A rule stands for two hours, so a computer that starts the game again soon has two rules, or none where the router allows a computer's port no second one.

## 2. One computer and its router

The router answers searches as a home router does and opens its ports with `iptables`. Each row is one run.

| The router | v0.62.0's way | The new way |
|---|---|---|
| answers at once | a port after 0.3 s, another one at every start | after 0.1 s, the same one at every start |
| answers after 2 s | **none** (70 s) | after 2.1 s, though this router also refused twice first |
| has the rule of an earlier run, and allows a computer's port no second one | **none** (70 s): 20 ports refused at the start, and none asked for after the old rule had run out | after 0.2 s, by the old rule |
| passes the game's port (44442) on to this computer by a rule made by hand, and shows that rule | another port beside it | goes by that rule, and leaves it as it is, also at the stop |
| the same, but it doesn't show that rule | not run | the computer's own port beside it after 0.1 s, and others are told both |
| passes the game's port on to another computer by hand, and shows that rule | not run | the computer's own port after 0.1 s, and others are told that one alone |

And while the node runs:

| | v0.62.0's way | The new way |
|---|---|---|
| The app stops the node, or a signal does | the rule stays, for two hours | the rule is gone before the node is |
| The computer gets another address at home, and the router shows nobody its rules | not run | another port a second and a half later, since its own still leads to the old address |

## 3. Three computers behind one router, and a newcomer

The setup of [the day's other runs](2026-12-27-one-router-three-computers.md): three computers of one home hold a room. Their router lets nobody in by itself and gives the game another port for every computer, the newcomer's lets nobody in either. That is the case which stayed open there. Now the three computers' router speaks UPnP, and answers after 2 s. The last column: when the newcomer was linked with one, with two and with all three of them.

| The three computers | The newcomer | Linked |
|---|---|---|
| v0.62.0 | v0.62.0 | **none** (60 s) |
| #570 | #570 | **none** (60 s) |
| #571 | v0.62.0 | 0.4 s, 0.5 s, 0.5 s |
| #571 | #571 | 0.4 s, 0.5 s, 0.5 s |

So it is enough that the computers in the room have it.

The same home, where somebody has the game's port passed on to one of the three by hand. The router doesn't show that by UPnP, and answers at once:

| The three computers | The newcomer | Linked |
|---|---|---|
| v0.62.0 | v0.62.0 | 0.4 s, 0.4 s, and with the one that has the port **not at all** (60 s) |
| #571 | v0.62.0 | 0.4 s, 0.9 s, 1.8 s |
| #571 | #571 | 0.4 s, 0.4 s, 0.4 s |

**Why each asks for a port of its own, and not for the game's.** An earlier version of #571 asked for 44442 first, the number that people forward by hand. In a home where that leads to one computer, the router may take a second rule for it from another one, and then go by the first: that second computer would take itself for reachable, and not be. So nobody asks for it now.

**What others are told.** The computers of one home share one internet address, and the DHT tells each of them that address. Each tells others that it is there at the game's port, in case somebody forwards it or the router keeps it. Where the router says that this port leads to another computer, it doesn't any more.

## 4. A real router's list, and the ports that earlier versions left open

On 2026-12-28 the list of rules of one home router was read, by UPnP. It has the rule that somebody made by hand there, with no end and with a name that is not the node's, so the node goes by that rule and leaves it as it is. It also has rules named `iroh-portmap`, of the node that was running (v0.62.0) and of earlier starts, and shows two hours to go for each of them, however old it is. One whose node had been stopped two hours and two minutes before was still there. So a router may keep a rule for longer than it was asked to, and up to v0.62.0 the game left one there at every start.

Since [#573](https://github.com/Bella-Addormentata/StarStationFurlong/pull/573) the node closes them: once in a run, after it has its port, all that have the name of its own rules and lead to its port on this computer. Section 2's router, with the rules of earlier starts:

| The router | What the node does |
|---|---|
| has three, and one made by hand | goes by the one made by hand, and has closed the three 0.3 s after its start |
| has three | gets its own port, and has closed the three 0.3 s after its start. As it stops it gives its own back, and the router has none left |
| has one, and allows a computer's port no second one | is refused its own port and takes the old one up. As it stops it gives that back |
| has three, and shows nobody its rules | gets its own port. The three stay, since the node can't know of them |

## 5. Not covered

- **Routers with UPnP switched off**, and those that speak only NAT-PMP or PCP. There the DHT knock has to do it, as before.
- **A router behind another router** (carrier-grade NAT, or two in one home): the port leads into the network between them, and the node says so in its log.
- **Real routers.** They differ in what they refuse and how they number their errors. The node goes by whether it got a port, not by the error.
