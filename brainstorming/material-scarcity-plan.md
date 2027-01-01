<!-- Written 2027-01-01 against main @ 1b83b6c. The owner, that day: "How do we plan to control material scarcity? After we retire the DEV menu that creates items for free, we want to transition to a method where everything is mined and then crafted." And: "Yes please write up the plan, also consider other catch 22s". -->

# Everything mined, then crafted: the plan for after the DEV menu

**Status:** a plan. §1 is what the code does today, read and partly calculated, not played. Everything from §3 on is proposed. What is the owner's to decide is in §8.

## 0. In short

1. **If the DEV menu went today, nobody new could make anything.** Ore takes a ship, a ship takes machines, and machines take ore. It is one chain of circles, and §2 lists all that I found: 12 that are there now, and 12 that the new rules would bring if nobody thought of them.
2. **Most of it hangs on one machine.** With one public WORKSHOP and some ore, all 51 machines and parts that have a recipe can be made. Without one, none can. The rest is a way to the first ore, a first home, and a few missing recipes.
3. **Materials aren't scarce today**, because every ship digs its own copy of the day's rocks, and the DEV menu isn't the only free source (§1).
4. **The plan for ore:** everybody has a small rock of their own each day, which only their own paws can dig. The big rocks are there once, for all players and their robots, and ships stake claims on them. So a beginner always finds something, and the big amounts are limited for everybody together (§4).
5. **Order:** first the missing recipes and the public start, then the free sources are closed, then the DEV menu goes, then the rocks are shared (§7).

## 1. How it is now

### What limits materials

Each day brings new rocks, the same for everybody: six at the Silent Ring and two of ice, and six on the moon ([oreRocks.ts](../prototypes/0.29.0-core-loop-demo/src/oreRocks.ts)). Worked out over a year, that is on average:

| A day | Iron ore | Silica | Copper ore | Anorthite | All ore | Ice |
|---|---|---|---|---|---|---|
| For **each ship** | 144 | 81 | 45 | 216 | **485** | 63 |
| A standard module takes | 48 | 24 | 32 | 96 | 200 | |

So one ship digs enough for 1.4 modules a day, and copper runs out first. But what was dug is written down in the ship's own room ([oreDoc.ts](../prototypes/0.29.0-core-loop-demo/src/oreDoc.ts)). **The next ship finds the same rocks whole.** Ten ships have 4,850 ore a day, and ten times the rare ores.

### What uses them up

Little. Fuel for long trips, clones (from January 11), yarn, paper and ink, and the repair of what a beginner made badly. No machine wears out. A module, a tank or a robot that is taken apart gives everything back.

### What is free

| Source | What it gives | After this plan |
|---|---|---|
| The DEV menu | Everything | Only in a test build (§7, step 4) |
| **PROVISION** at a door where you may *not* build ([docking.ts](../prototypes/0.29.0-core-loop-demo/src/docking.ts)) | A furnished standard module. Docked at home and taken apart, it is 200 ore in materials | One small capsule for each player (§3) |
| Room templates, when a module is built | All the furniture. The data center has machines worth 790 ore in it, the warehouse 18 racks worth 144 | The list of what is left to make, as a blueprint shows it |
| **BUILD IT HERE** with a blueprint | Every piece that has no recipe, also a helm | The same list |
| A ferry's refill at its first stop | Full tanks of any size | 100 fuel at most, as with REFUEL |
| REFUEL, up to 100 | A trip to the Silent Ring and back (70) | **Stays.** See circle 16 |
| A module's own air and power cell, empty crates and gas cans, the vats at SSF‑WELCOME | | **Stay** |

## 2. The catch-22s

### There as soon as the DEV menu goes

| | The circle | What breaks it |
|---|---|---|
| 1 | **The first ore.** Ore is only where a ship goes. The smallest ship that digs takes 228 ore, and the machines to build its engine 149 more. | A **public ferry** from SSF‑WELCOME to the rocks, flown by a robot, with ore cutters aboard (§3). |
| 2 | **The first bench.** A WORKSHOP is made at a WORKBENCH, and a WORKBENCH at a WORKSHOP or another WORKBENCH. | One public WORKSHOP at SSF‑WELCOME. |
| 3 | **The helm.** No ship flies without one, and it has no recipe. | A recipe. |
| 4 | **Docking ports.** Ships and ferries dock with two halves of an adapter. Those, and the FLEX and EXTENSION parts of a tube, come out of the DEV menu alone, and are only a number on one computer ([stationParts.ts](../prototypes/0.29.0-core-loop-demo/src/stationParts.ts)). | Recipes, and they become goods that lie in crates. |
| 5 | **The first home.** A module is built at a door where you may build. A new player has no such door. Today PROVISION gets them around that, which is also the free source that has to be closed. | One free capsule for each player. |
| 6 | **Unpacking.** A machine comes in a box, and the box can be opened only in a room that you may edit. | The same capsule. |
| 7 | **Getting things home.** From January 11 only the player beams, and what they carry stays behind. So nothing that was made at SSF‑WELCOME gets to a home that has no door or dock to it. | The capsule starts out **docked at SSF‑WELCOME**. |
| 8 | **Building at somebody else's door.** What you bring becomes the room's, and the next player's module is built of it. | A job there takes materials only out of the crates of whoever began it, as building by hand does already. |
| 9 | **What was put away.** Furniture that EDIT ROOM takes out can be put back only from the DEV menu. A workshop put away by mistake would be gone. | The PLACE list moves into EDIT ROOM. |
| 10 | **Furniture.** Of 128 kinds, 96 have no recipe. About 80 of those are things that a player would want to place, from sofas to arcade cabinets and the pallet jack. | One rule for all of them (§5), not 80 recipes. |
| 11 | **The owner's own start.** Once the menu is gone, the public ferry, WORKSHOP and docks would have to be mined as well. | They are set up *with* the DEV menu. It is the last thing that it does. |
| 12 | **Testing.** 14 items on the TODO list name the DEV menu, most of them for a hands-on check. | It stays in a test build, with a player and rooms of its own. |

### What the new rules would bring

| | The circle | What breaks it |
|---|---|---|
| 13 | **First come, first served.** A ship may have 16 robots, each digging a unit a minute. If the rocks were simply shared, one big ship could empty the Silent Ring of ore in 17 minutes. Then new players find nothing, so they can't build, so they never catch up. | A rock of your own every day, which robots leave alone (§4.1). |
| 14 | **Robots dig while nobody is on.** Then nobody can tell the others what was dug. | A ship stakes its claims *before* it digs, while somebody is aboard (§4.2). |
| 15 | **Two claims on one seam**, by players whose computers hadn't heard from each other yet. | What was dug is never taken away again. What is left of the seam is split. |
| 16 | **Fuel.** Fuel is made of ice, and ice is where a ship goes. | REFUEL stays free up to 100, which reaches the near rocks and comes home. The ELECTROLYSIS MACHINE for more takes 39 ore, all of it from near rocks. |
| 17 | **Repairs.** A worn machine that is needed to make its own spare part. Or a home that is a ruin after a month away. | Wear comes from use and never from time. A worn machine gets slower and never stops. A repair takes no bench, no tool and no power (§5). |
| 18 | **Rare ore on Chia.** My first idea was a record there for each. That costs a fee, and a new player has no coins. The lobby dish is only for listings and knocks. | A signature is enough. Chia comes in only when somebody sells for coins (§6). |
| 19 | **One free capsule each.** A new player key costs nothing, so "one each" can be had many times. | The capsule is worth nothing: small, and nothing comes of it when it is taken apart. |
| 20 | **Full floors.** A room takes 24 crates on its floor, and a WORKSHOP asks a guest for a crate of their own there. So 24 forgotten crates close it for everybody. | At SSF‑WELCOME a crate that nobody touched for a day is put away. Its owner gets it back from the PACK page. |
| 21 | **Full docks.** SSF‑WELCOME has only so many doors for capsules. | A capsule that nobody visited for 30 days casts off. It is a small station of its own then, with everything in it, and a ferry can still call there. |
| 22 | **Too little power.** A 12 × 12 m ferry has 10 kW to spare. An ORE CUTTER takes 8, the helm 1 and the robot pilot's dock 1.5, so the cutter would stay off for want of 500 W. A 6 × 6 m capsule has 2.5 kW and runs no WORKSHOP, which takes 5. | A solar panel on the ferry. The capsule gets a WORKBENCH, and the WORKSHOP is the public one. |
| 23 | **Copper.** It is 28 % of what a beginner needs (§3), and 9 % of what the rocks hold. | The mix in everybody's own rock goes by what is needed. |
| 24 | **What was made for free.** If it all stays, its owners have no need to mine for a long time. If it goes, half-built homes stand still. | The owner's choice (§8). |

### Looked like circles, and aren't

- **Power and air.** Each module comes with both.
- **Tools.** A WORKBENCH asks for a hex wrench, but makes the trunk that has one in it without.
- **Skills.** They lock nothing, and what comes out broken can always be repaired.
- **Robots.** A charging dock builds the first one by itself.
- **Starting the game.** That never takes anything out of a clone vat's stores.

**So that none comes back:** a test that plays it through on paper, `reachable.test.ts`. It starts with a new player, one public WORKSHOP and a rock, and fails if there is anything in the game that they can never make. I ran a first version of it for this plan. Every new recipe is then checked by itself.

## 3. How a new player starts

Everything public stands at SSF‑WELCOME: a WORKSHOP, a WORKBENCH, a few docks for capsules, and the **FIRST FERRY**, which goes to the Silent Ring, home, to the moon and home again. A ferry can wait ten minutes at a stop. That is 40 ore by hand, and a pack holds 50.

| Step | Ore | Work, in minutes for one |
|---|---|---|
| 0. **A capsule**, 6 × 6 m, docked at SSF‑WELCOME | free | |
| 1. A WORKBENCH and a trunk in it | 27 | 7 |
| 2. A charging dock and a robot | 38 | 12 |
| 3. A module of the standard size | 200 | 48 |
| 4. Their own WORKSHOP, an ELECTRONICS BENCH, a LATHE and a MILL | 122 | 39 |
| 5. The smallest ship, with a robot that digs | 228 | 67 |
| **All of it** | **615** | |

The helm and the docking adapters come on top, once they have recipes. At 120 ore a day from a rock of their own (§4.1) that is five to six days, with half an hour of digging each day. Friends, swaps and delivery jobs make it shorter.

**The capsule** is a module with a deed like any other, with a computer to furnish it. It can't be built onto a station as a room, only docked, and nothing comes of it when it is taken apart. To stop giving modules away in general, a module gives back **what its building record says went into it**, and one without such a record gives nothing.

The design document has the same idea already, as the "private space capsule" that a player earns ([02-Core-Gameplay](../docs/GDD/02-Core-Gameplay.md)). Here it is free, because without it there is no place to unpack the first machine.

## 4. Where ore comes from

### 4.1 Your own rock

- Each day there is one at the Silent Ring and one on the moon **for each player**, whichever ship they come in.
- It holds the same for everybody: 34 iron ore, 34 copper ore, 12 silica, 40 anorthite, and 20 ice. That is the mix of the table in §3.
- **Only paws dig it.** Robots leave it alone, as they do the rare rocks today. So it is worth a player's half hour, and somebody with five player keys has to dig for five times as long.
- Nobody else sees it as theirs, so there is nothing to share and nothing to quarrel about, also without a connection.

### 4.2 The big rocks, once for everybody

- They hold what they do now: 485 ore a day on average, in 54 seams. But there is one of each, and not one for each ship.
- **A ship stakes a claim on a seam**, and then it alone digs there that day, by hand and with robots. It gets at most 12 seams a day, which is about what a standard ship can carry.
- A claim is a short line signed by the ship's owner: this day, this seam, this ship. All the day's claims are one small shared list. The computers that are at the rocks, or were there that day, keep it and hand it on, as is done for the rooms. Nobody hosts it.
- The helm shows how many seams are still free at each place, before you fly.
- **Rare ore** is claimed by the unit, two at most for each player. So on a rare day it pays to come, and not to be the first by a second.

Keeping that list among many computers is the one part that needs a study of its own first. In rooms of more than nine computers they hand things on through their neighbors already, but the Ring could have far more of them than any room.

### 4.3 Farther out

Two or three more fields, each with as much ore as the Silent Ring or more, and more of it copper. They are farther than 100 fuel reaches, so a trip there takes ice, tanks and time. Claims work the same way. When the near seams are taken, players spread out by themselves, and a station out there becomes worth something. If there are more players one day, a field is added.

That makes distance the price of ore, and no number has to be changed in secret.

## 5. Where it goes

- **Furniture costs something.** One rule for all pieces without a recipe: beams and plates by the floor that it takes up, and copper by the power that it uses. A lamp is one or two units, a craps table about ten. Later the soft ones can take fabric.
- **Taking apart gives back three quarters**, and everything within the first hour, for whoever made a mistake.
- **Wear, lightly, as the last step.** A machine that is used a lot asks for one unit of what it was made of: an ORE CUTTER after 500 units dug, say. Until it gets that, it works at half speed. Life support, the helm, clone vats and charging docks never wear.

Nothing was ever lost in this game so far, so wear is a change of its spirit. The limit on ore does most of the work without it.

## 6. What can be checked, and what can't

There is no server. A player's pack is what their own game says, and a changed game can say more.

- **Can be checked by everybody:** which rocks there are and how much is in them, who staked which seam, what went into a module, who made a machine (the signed maker's plates that the new version of the [NFT plan](room-modules-as-chia-nfts.md) proposes).
- **Can't be checked:** how much ordinary ore somebody has. That stays on trust. Somebody who cheats there takes nothing away from anybody, and you choose whom you trade with.
- **Rare ore can carry its origin**, as there is so little of it: "gold, unit 3 of 9, Crown Jewel, January 8", signed by who dug it. Two players with the same unit are found out at once. That needs rare ore to be single pieces, not a count, so it is a later step.
- **Chia** only where something is sold for coins. Whoever does that has a wallet already.

So the plan makes materials scarce for everybody who plays the game as it is. It can't make them scarce for a changed game, and the screens shouldn't claim that.

## 7. The steps

Each can be merged by itself. Rules that all games have to agree on begin on a set day, as clones do (`CLONE_DAY`), some time after the release that brings them.

| Step | What | Done when |
|---|---|---|
| **1. What has no recipe** | Helm, adapter, FLEX, EXTENSION, pallet jack. The rule for furniture. The PLACE list in EDIT ROOM. `reachable.test.ts`. | The test finds nothing in the game that can't be made. |
| **2. The public start** | The capsule and its docks, jobs out of one's own crates, crates that are put away after a day. Then the owner sets up the ferry, the WORKSHOP and the WORKBENCH at SSF‑WELCOME. | A fresh install gets from SSF‑WELCOME to a robot in its own capsule without the DEV menu. |
| **3. Free sources closed** | PROVISION, templates, blueprints, a ferry's refill, and what taking apart gives back (§1, §5). | Each row of the table in §1 does what its last column says. |
| **4. The DEV menu goes** | Into a test build, with a player and rooms of its own, whose goods can't be carried out. | The installers don't have it, and the checks on the TODO list still can be done. |
| **5. Your own rock** | §4.1, next to the rocks as they are. | Two players on one ship each find their own, and robots pass it by. |
| **6. Claims** | The study of the list, then §4.2. | Two ships that never met share one Ring. Two that staked the same seam without a connection both keep what they dug. |
| **7. Farther fields** | §4.3. | A trip there and back takes ice, and pays. |
| **8. Wear** | §5, if the owner wants it. | A month away costs nothing. A busy workshop asks for a part now and then. |

Steps 1 and 2 are good for new players even if the DEV menu stays for a while. Between steps 4 and 6 each ship still digs its own copy, so ore is plentiful then. That is a gentle start, and no harm.

## 8. For the owner to decide

Each has what this plan goes by until he says otherwise.

1. **Do machines wear out?** Yes, lightly, and last of all.
2. **What about things made with the DEV menu?** They stay, loose materials too. A reset can't be undone, and the few who play now become the first traders.
3. **Does plain furniture cost anything?** Yes, a little. Otherwise a home is furnished for nothing, and only machines are crafted.
4. **How long should it take a new player to get their own ship?** Five to six days with half an hour of digging each. The size of their own rock sets that.
5. **Does a capsule pay rent at SSF‑WELCOME?** Not at first. The design document has one free month and then a high rent, which could be paid in ore.
6. **When does the DEV menu go?** When step 3 has been played through on two computers.

All other numbers in here are opening guesses, to be tuned after some play.
