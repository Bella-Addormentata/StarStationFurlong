<!-- Written 2027-01-01 against main @ 1b83b6c. The owner, that day: "How do we plan to control material scarcity? After we retire the DEV menu that creates items for free, we want to transition to a method where everything is mined and then crafted." And: "Yes please write up the plan, also consider other catch 22s". And later that day, on the first home: "Players should be assigned a bunkbed and [given] a new storage trunk on SSF station. The bunk should be reserved by the storage trunk that is stored at the bunk. Owning a module will be a big goal and hard to achieve. Players might join someone else's ship and work for them, they can take their trunk with them." -->

# Everything mined, then crafted: the plan for after the DEV menu

**Status:** a plan. §1 is what the code does today, read and partly calculated, not played. Everything from §3 on is proposed. The bunk, the trunk that holds it, the crews and the module as a late goal are the owner's ideas. How they work in detail is mine. What is the owner's to decide is in §8.

## 0. In short

1. **If the DEV menu went today, nobody new could make anything.** Ore takes a ship, a ship takes machines, and machines take ore. It is one chain of circles, and §2 lists all that I found: 12 that are there now, 12 that the new rules would bring if nobody thought of them, and 10 that come with bunks, trunks and crews.
2. **A new player gets a bunk and a trunk, not a module.** The trunk is theirs for good, and the bunk is theirs for as long as the trunk stands at it. Where the trunk stands is home (§3).
3. **They can take it aboard somebody else's ship and work there.** Setting the trunk down at a bunk of the ship is signing on, and picking it up is leaving. A crew digs farther out, where there is more.
4. **A module of one's own is the big goal:** about three weeks alone, or nine days in a crew, for the smallest. It costs ten times what it does now, and grows in a public yard, bit by bit.
5. **Most of it hangs on one machine.** With one public WORKSHOP and some ore, all 51 machines and parts that have a recipe can be made. Without one, none can.
6. **Materials aren't scarce today**, because every ship digs its own copy of the day's rocks, and the DEV menu isn't the only free source (§1).
7. **The plan for ore:** everybody has a small rock of their own each day, which only their own paws can dig. The big rocks are there once, for all players and their robots, and ships stake claims on them (§4).
8. **Order:** the missing recipes, the bunk and the trunk, the public start, crews. Then the free sources are closed, then the DEV menu goes, then the rocks are shared (§7).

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
| The DEV menu | Everything | Only in a test build (§7, step 6) |
| **PROVISION** at a door where you may *not* build ([docking.ts](../prototypes/0.29.0-core-loop-demo/src/docking.ts)) | A furnished standard module. Docked at home and taken apart, it is 200 ore in materials | Closed. A new player gets a bunk (§3), and builds a module in the yard |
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
| 2 | **The first bench.** A WORKSHOP is made at a WORKBENCH, and a WORKBENCH at a WORKSHOP or another WORKBENCH. | A **public hall** at SSF‑WELCOME, with a WORKSHOP and the four benches that an engine takes. |
| 3 | **The helm.** No ship flies without one, and it has no recipe. | A recipe. |
| 4 | **Docking ports.** Ships and ferries dock with two halves of an adapter. Those, and the FLEX and EXTENSION parts of a tube, come out of the DEV menu alone, and are only a number on one computer ([stationParts.ts](../prototypes/0.29.0-core-loop-demo/src/stationParts.ts)). | Recipes, and they become goods that lie in crates. |
| 5 | **The first home.** A module is built at a door where you may build. A new player has no such door. Today PROVISION gets them around that, which is also the free source that has to be closed. | The first home is a **bunk**, which takes no module. The first module is built in the **yard** at SSF‑WELCOME, where everybody may. |
| 6 | **Unpacking.** A machine comes in a box, and the box can be opened only in a room that you may edit. | Nobody needs a machine of their own before they have a module. Until then there is the public hall, or the benches of the ship they work on. |
| 7 | **Getting things home.** From January 11 only the player beams, and what they carry stays behind. So nothing that was made at SSF‑WELCOME gets to a home that has no door or dock to it. | The bunk, the hall, the yard and the ferry are all **at SSF‑WELCOME**. Whoever moves out does it by ship, with the trunk. |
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
| 19 | **One free trunk each.** A new player key costs nothing, so "one each" can be had many times. | A trunk is worth nothing: nothing comes of it when it is taken apart, and it holds a bunk only until somebody needs that more (circle 31). |
| 20 | **Full floors.** A room takes 24 crates on its floor, and a WORKSHOP asks a guest for a crate of their own there. So 24 forgotten crates close it for everybody. | At SSF‑WELCOME a crate that nobody touched for a day is put away. Its owner gets it back from the PACK page. Trunks at a bunk don't count among the 24. |
| 21 | **A full yard.** A frame that grows for weeks can't block a door all that time, and a finished module needs a dock. | Until it is finished, a frame takes no door. It is an entry in the yard's list, and some of them can be seen outside. Then it has a dock for a month. After that it pays, leaves, or casts off as a small station of its own, with everything in it. |
| 22 | **Too little power.** A 12 × 12 m ferry has 10 kW to spare. An ORE CUTTER takes 8, the helm 1 and the robot pilot's dock 1.5, so the cutter would stay off for want of 500 W. And a 6 × 6 m module has 2.5 kW, while the benches for an engine take 2.9 and a WORKSHOP 5, so one couldn't build an engine in a first home. | A solar panel on the ferry. All five stand in the public hall, which needs 7.9 kW of a standard module's 10. |
| 23 | **Copper.** It is 24 % of what the smallest ship takes (§3), and 9 % of what the rocks hold. | The mix in everybody's own rock goes by what is needed. |
| 24 | **What was made for free.** If it all stays, its owners have no need to mine for a long time. If it goes, half-built homes stand still. | The owner's choice (§8). |

### What bunks, trunks and crews would bring

| | The circle | What breaks it |
|---|---|---|
| 25 | **Saving up.** The first module takes 750 ore. A trunk and a drawer hold 100 together. | The frame in the yard is the savings box. It takes materials as they come, as a building job does already, and waits for the rest. |
| 26 | **Nobody hires.** At the start hardly anybody has a ship, and a captain isn't always there. | Going alone always works, only slower: public ferry, near rock, public hall. And a captain can leave a berth open for whoever comes. |
| 27 | **A crew that pays less than going alone.** With the same rock for everybody, a ship's share would only make one poorer. | The rock of your own is three times as big in the far fields, where the public ferry doesn't go (§4.1). |
| 28 | **The ship is gone, with your trunk.** It left while you were on the station, or you beamed somewhere. | START AT HOME takes you to where your trunk stands, for nothing, as it does now with a module of your own. Your computer has the ship's rooms as you last saw them, so nobody else has to be online. |
| 29 | **The ship never comes back**, or you can't get in any more. | You can **call the trunk back**. If you weren't where it is for seven days, it stands in the dormitory again with everything in it. Only you can take things out of it, so your own computer knows for certain what you have in it, and nothing is there twice. |
| 30 | **Two trunks at one bunk**, set down by players whose computers hadn't heard from each other yet. | The first one counts, by the rule that drawers under bunks have today. The other goes to the next free bunk. |
| 31 | **A full dormitory**, with the trunks of players who stopped playing. | Only when nobody finds a free bunk, the trunk of whoever was away longest is put away, and only after 14 days. They get it back at the next free bunk, with everything in it. If all 24 are in use, a new player's trunk waits on the PACK page and they wake up at the vat, as now. So nobody is kept out until there is a second dormitory. |
| 32 | **Empty stores.** A wage that the ship can't pay. | The usual pay is a share of what you dig, which is yours as you dig it. A wage comes out of the ship's stores, and the plate at the berth shows what is in them. |
| 33 | **What you bring aboard becomes the ship's.** A machine that is unpacked belongs to the room. | Your trunk and crates stay yours wherever they are. A machine stays in its box, or the captain buys it. |
| 34 | **A small module made long.** If only building costs more, everybody builds 6 × 6 m and has it lengthened. | Every metre of hull costs the same, whichever way it gets there. |

### Looked like circles, and aren't

- **Power and air.** Each module comes with both.
- **Air for a crew.** A module comes with air for two. Each one more takes 2 kW of the ship, or a small share of two machines. Nobody is ever harmed.
- **Tools.** A WORKBENCH asks for a hex wrench, but makes the trunk that has one in it without.
- **Skills.** They lock nothing, and what comes out broken can always be repaired.
- **Robots.** A charging dock builds the first one by itself.
- **Starting the game.** That never takes anything out of a clone vat's stores.

**So that none comes back:** a test that plays it through on paper, `reachable.test.ts`. It starts with a new player, the public hall and a rock, and fails if there is anything in the game that they can never make. I ran a first version of it for this plan. Every new recipe is then checked by itself.

## 3. A bunk, a trunk, a crew, a module

Three stages: a bunk, a crew, a module. Nobody has to go on to the next. The design document has them already: a shared dormitory that is free, a small capsule that one earns, and rent for staying at the station ([02-Core-Gameplay](../docs/GDD/02-Core-Gameplay.md)). New is that the trunk ties them together.

### 3.1 The bunk

- A **DORMITORY** at SSF‑WELCOME: a standard module with twelve bunk beds, so 24 berths. At each end of a bed is a place for a trunk, one for the upper berth and one for the lower.
- A new player steps out of the vat and is told which bunk is theirs. A new trunk with their name on it stands there already.
- **No trunk, no bunk.** A berth belongs to whoever's trunk stands at it, and only they can lie down in it. So everybody can see whose it is, also while they are away. This goes for every bunk bed in the game, on a ship or in a friend's station too.
- **Home is where your trunk stands.** START AT HOME goes there. Today it only knows modules of one's own.
- The **drawer** under the berth goes with it. Today it is claimed by itself. Together they hold 100 units.

### 3.2 The trunk

- It is yours for good, whatever you do and whoever you work for. It holds 50 units, and your clothes and tools besides. Only you can open it. Others can put something in for you, as with a drawer now.
- It is carried as crates are: in the arms while it is no more than half full, on a pallet jack when it is fuller, through doors and aboard ships. Like all that you carry, it stays behind when you beam.
- Tools in it count for you at the benches of the station or ship where it stands.
- There is one for each player. If it is ever lost, the dormitory gives a new one, and the old one holds no bunk any more.
- In the new one are work clothes, the tools that every trunk has today, and a **book with the first steps**, now that there are books.
- The storage trunk that we have is another thing: it is the room's, with tools and a tray for everybody. It stays, and is called SHARED TRUNK, so that nobody mixes them up.

### 3.3 Alone at SSF‑WELCOME

The **FIRST FERRY** goes to the Silent Ring, home, to the moon and home again, flown by a robot and with an ORE CUTTER aboard. It waits ten minutes at a stop. That is 40 ore by hand, which is as much as a rock of your own holds there (§4.1).

In the **public hall** stand a WORKSHOP, a WORKBENCH, an ELECTRONICS BENCH, a LATHE and a MILL. What comes out is yours. You can wear it, swap it, sell it, or put it into your frame in the yard. Delivery jobs pay as well, as they do now.

### 3.4 In a crew

A captain puts a bunk bed aboard and a **plate** on a berth. It says what the work is, what it pays, and what you may do there.

**Setting your trunk down at that berth is signing on, and picking it up is leaving.** The captain has signed the plate, and your game signs that you took it. So neither has to be online for the other, and nobody hosts anything.

| The plate says | What it is | What there is already |
|---|---|---|
| **A share** | Of every four units that you dig, one goes into the ship's stores and three are yours. The captain sets how many. | The racks of a warehouse keep one unit in ten or twenty for the room |
| **A wage** | So many units a day out of the ship's stores, for work that isn't digging. You take it yourself. | STORES, a right that companies give, with a limit for each day |
| **Shares** | A part of the company that the ship belongs to. So one owns a tenth of a ship long before one owns a ship. | A company's 100 shares |
| **What you may do** | FLY, BUILD | The same two rights of companies |
| **Who may come** | Anybody, or only those that the captain names | As with crates |

Nobody can owe anybody anything: the share goes off as you dig, and a wage is only taken if it is there.

**HANDS WANTED** on the market's board lists the open berths of all stations, as it lists delivery jobs now: which ship, what it pays, and where it docks next.

**Why both sides want it.** Only a player's own paws can dig their rock. So a ship with four people aboard has four of them in reach each day, where a captain alone has one. And a newcomer gets to the far fields, where their rock is three times as big and the public ferry doesn't go. They keep 90 ore a day there instead of 40, and the captain gets 30 for the fuel, the bunk and the air.

A captain can free a berth at any time. The trunk is put away then, and stays shut. It is its owner's to take along, or to call back (circle 29).

### 3.5 A module of one's own

- **The yard** at SSF‑WELCOME holds one frame for each player. It is the building job that we have: it takes beams, plates, insulation and copper as they come, and the work goes as far as they reach. What isn't used yet can be taken out again. Friends and crewmates can put something in, and everybody can see how far it is.
- **Hull costs ten times what it does now**, in materials and not in working time.
- When it is finished it gets a dock at SSF‑WELCOME, free for the first month. Or it goes to a door where you may build. Or you put an engine on it, and it is a ship.

| Goal | Ore | Alone, 40 a day | In a crew, 90 a day |
|---|---|---|---|
| **The first module**, 6 × 6 m | 750 | 19 days | 9 days |
| **…made into the smallest ship**, with a robot that digs | 903 in all | 23 days | 10 days |
| **A standard module**, 12 × 12 m | 2,000 | 50 days | 22 days |

A day is ten minutes of digging alone, and half an hour in a crew. Whoever plays three days a week needs more than twice as long. The helm and the docking adapters come on top, once they have recipes. After that it goes faster, as it should: a captain with three hands and their own rock gets about 320 ore a day with robots on claims (§4.2), so a standard module a week.

There are two more ways to a module, and both are there already. Companies sell theirs on the market to whoever bids most. And whoever has shares in a company owns a part of all its modules.

To stop giving modules away, a module that is taken apart gives back **what its building record says went into it** (§5). One without such a record gives nothing.

## 4. Where ore comes from

### 4.1 Your own rock

- Each day there is one **for each player**, whichever ship they come in: a small one at the Silent Ring or on the moon, or a big one in the far fields (§4.3). You dig one of them a day.
- The small one holds the same for everybody: 9 iron ore, 17 anorthite, 5 silica and 9 copper ore, so 40. The big one holds three times that. It is the mix that the smallest ship takes.
- **Only paws dig it.** Robots leave it alone, as they do the rare rocks today. So it is worth a player's time, and somebody with five player keys has to dig for five times as long.
- Nobody else sees it as theirs, so there is nothing to share and nothing to quarrel about, also without a connection.

### 4.2 The big rocks, once for everybody

- They hold what they do now: 485 ore a day on average, in 54 seams. But there is one of each, and not one for each ship.
- **A ship stakes a claim on a seam**, and then it alone digs there that day, by hand and with robots. It gets at most 12 seams a day, which is about what a standard ship can carry.
- A claim is a short line signed by the ship's owner: this day, this seam, this ship. All the day's claims are one small shared list. The computers that are at the rocks, or were there that day, keep it and hand it on, as is done for the rooms. Nobody hosts it.
- The helm shows how many seams are still free at each place, before you fly.
- **Rare ore** is claimed by the unit, two at most for each player. So on a rare day it pays to come, and not to be the first by a second.

Keeping that list among many computers is the one part that needs a study of its own first. In rooms of more than nine computers they hand things on through their neighbors already, but the Ring could have far more of them than any room.

### 4.3 Farther out

Two or three more fields, each with as much ore as the Silent Ring or more, and more of it copper. They are farther than 100 fuel reaches, so a trip there takes ice, tanks and time. Everybody's own rock is big there, which is what makes a crew worth it (§3.4). Claims work the same way. When the near seams are taken, players spread out by themselves, and a station out there becomes worth something. If there are more players one day, a field is added.

That makes distance the price of ore, and no number has to be changed in secret.

## 5. Where it goes

- **Furniture costs something.** One rule for all pieces without a recipe: beams and plates by the floor that it takes up, and copper by the power that it uses. A lamp is one or two units, a craps table about ten. Later the soft ones can take fabric.
- **Taking apart gives back three quarters** of what went in, and everything within the first hour, for whoever made a mistake. A module built at the old price gives back three quarters of that.
- **Wear, lightly, as the last step.** A machine that is used a lot asks for one unit of what it was made of: an ORE CUTTER after 500 units dug, say. Until it gets that, it works at half speed. Life support, the helm, clone vats and charging docks never wear.

Nothing was ever lost in this game so far, so wear is a change of its spirit. The limit on ore does most of the work without it.

## 6. What can be checked, and what can't

There is no server. A player's pack is what their own game says, and a changed game can say more.

- **Can be checked by everybody:** which rocks there are and how much is in them, who staked which seam, what went into a module, who made a machine (the signed maker's plates that the new version of the [NFT plan](room-modules-as-chia-nfts.md) proposes).
- **Can't be checked:** how much ordinary ore somebody has. That stays on trust. Somebody who cheats there takes nothing away from anybody, and you choose whom you trade with.
- **Nor can a crew be checked:** whether somebody gives the ship its share, or takes more than their wage. Both are written down aboard, as with the stores of companies now, and a captain chooses whom they name on a berth.
- **Rare ore can carry its origin**, as there is so little of it: "gold, unit 3 of 9, Crown Jewel, January 8", signed by who dug it. Two players with the same unit are found out at once. That needs rare ore to be single pieces, not a count, so it is a later step.
- **Chia** only where something is sold for coins. Whoever does that has a wallet already.

So the plan makes materials scarce for everybody who plays the game as it is. It can't make them scarce for a changed game, and the screens shouldn't claim that.

## 7. The steps

Each can be merged by itself. Rules that all games have to agree on begin on a set day, as clones do (`CLONE_DAY`), some time after the release that brings them.

| Step | What | Done when |
|---|---|---|
| **1. What has no recipe** | Helm, adapter, FLEX, EXTENSION, pallet jack. The rule for furniture, bunk beds among it. The PLACE list in EDIT ROOM. `reachable.test.ts`. | The test finds nothing in the game that can't be made. |
| **2. Bunk and trunk** | §3.1 and §3.2: a trunk of one's own, no trunk no bunk, home is where it stands, the drawer that goes with it, calling it back. The owner docks the DORMITORY. | Two new installs each find their bunk. One takes the trunk aboard a friend's ship and wakes up there. |
| **3. The public start** | The yard, jobs out of one's own crates, crates that are put away after a day. Then the owner sets up the ferry and the hall. | A fresh install gets from its bunk to a module of its own without the DEV menu. |
| **4. Crews** | §3.4: the plate at a berth, signing on and leaving, share and wage, HANDS WANTED. | A newcomer signs on while the captain is offline, digs, and has three quarters of it in their trunk. |
| **5. Free sources closed** | PROVISION, templates, blueprints, a ferry's refill, and what taking apart gives back (§1, §5). The new price of hull, which the yard needs to be worth anything. | Each row of the table in §1 does what its last column says. |
| **6. The DEV menu goes** | Into a test build, with a player and rooms of its own, whose goods can't be carried out. | The installers don't have it, and the checks on the TODO list still can be done. |
| **7. Your own rock** | §4.1, next to the rocks as they are, with the first far field. | Two players on one ship each find their own, and robots pass it by. A day out there with a crew pays more than a day at the Ring. |
| **8. Claims** | The study of the list, then §4.2. | Two ships that never met share one Ring. Two that staked the same seam without a connection both keep what they dug. |
| **9. More far fields** | §4.3. | A trip there and back takes ice, and pays. |
| **10. Wear** | §5, if the owner wants it. | A month away costs nothing. A busy workshop asks for a part now and then. |

Steps 1 to 4 are good for new players even if the DEV menu stays for a while. Step 2 can be played as soon as it is built, and needs nothing of the rest. Between steps 6 and 8 each ship still digs its own copy, so ore is plentiful then. That is a gentle start, and no harm.

## 8. For the owner to decide

Each has what this plan goes by until the owner says otherwise.

1. **How hard is the first module?** Ten times today's price. This is the one number that sets the pace of the whole game:

   | Price of hull | First module, alone | …in a crew | Standard module, alone | …in a crew |
   |---|---|---|---|---|
   | 5 times | 10 days | 5 days | 25 days | 11 days |
   | **10 times** | **19 days** | **9 days** | **50 days** | **22 days** |
   | 20 times | 38 days | 17 days | 100 days | 44 days |

2. **What about modules and things that were made for free?** They stay. At the new price they are worth ten times as much, so it is a real head start. But somebody has to have the first ships, or nobody can hire. A reset can't be undone.
3. **Can a bunk be lost?** Only if the dormitory is full, and only after 14 days away. The trunk and what is in it never.
4. **What does a captain keep?** One unit in four, as a suggestion on the plate. Each captain sets their own.
5. **Does a module pay rent at SSF‑WELCOME?** The first month is free. Then a high rent in ore, as in the design document, so that players move on.
6. **Does plain furniture cost anything?** Yes, a little. Otherwise a home is furnished for nothing, and only machines are crafted.
7. **Do machines wear out?** Yes, lightly, and last of all.
8. **When does the DEV menu go?** When step 5 has been played through on two computers.

All other numbers in here are opening guesses, to be tuned after some play.
