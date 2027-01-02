<!-- Written 2027-01-01 against main @ 1b83b6c. The owner, that day: "How do we plan to control material scarcity? After we retire the DEV menu that creates items for free, we want to transition to a method where everything is mined and then crafted." And: "Yes please write up the plan, also consider other catch 22s". And later that day, on the first home: "Players should be assigned a bunkbed and [given] a new storage trunk on SSF station. The bunk should be reserved by the storage trunk that is stored at the bunk. Owning a module will be a big goal and hard to achieve. Players might join someone else's ship and work for them, they can take their trunk with them." And an hour later: "Maybe let's drop the trunk idea. It seems too complicated to carry around, we can just have them available as short term storage for new players. Maybe we could have an NFC style tap on the locker to lock and unlock and also reserve and release the locker. Perhaps we can let new users use one of the SSF modules for storage of materials, this way they can save up materials for a module or other uses and not require an area of their own to store it". Then: "How can we let module owners operate a storage room like this too? Almost like a bank account?" And: "Yes let's make this part of the plan. We want to minimize the number of special rules in place for SSF. People should be able to replicate SSF station and it would work the same way." And: "Let's keep the ssf vat special and continue to make vat cloning cost resources everywhere. In theory we might be able to make ssf large enough to produce enough resources for the cloning vat to operate as a normal vat, it probably not yet, can you see what would be required to this?" And: "Perhaps we could make a highly advanced vat that is much more efficient per clone, but costs substantialy more to construct? Perhaps it might have multiple vats, like 4 vats in a row and machinery on either end?" -->

# Everything mined, then crafted: the plan for after the DEV menu

**Status:** a plan. §1 is what the code does today, read and partly calculated, not played. Everything from §3 on is proposed. The bunk, the locker that one taps, the store for new players, the crews and the module as a late goal are the owner's ideas. How they work in detail is mine.

## 0. In short

1. **If the DEV menu went today, nobody new could make anything.** Ore takes a ship, a ship takes machines, and machines take ore. It is one chain of circles, and §2 lists all that I found: 12 that are there now, 12 that the new rules would bring if nobody thought of them, and 17 that come with bunks, lockers, stores and crews.
2. **A new player gets a bunk and a locker, not a module.** They hold their phone to a free locker at SSF‑WELCOME, and it is theirs, with the bunk of the same number. That bunk is home (§3).
3. **They save up in the store**, one of the station's modules, where each new player has an account for up to 1,000 units of materials. So nobody needs a room of their own to save for one.
4. **They can work on somebody else's ship**, and sign on there with the same tap. A crew digs farther out, where there is more. **A module of one's own is the big goal:** about three weeks alone, or nine days in a crew, for the smallest. It costs ten times what it does now.
5. **Most of it hangs on one machine.** With one public WORKSHOP and some ore, all 51 machines and parts that have a recipe can be made. Without one, none can.
6. **Materials aren't scarce today**, because every ship digs its own copy of the day's rocks, and the DEV menu isn't the only free source (§1).
7. **The plan for ore:** everybody has a small rock of their own each day, which only their own paws can dig. The big rocks are there once, for all players and their robots, and ships stake claims on them (§4).
8. **No special rules for SSF‑WELCOME.** All of this is settings and furniture that any station can have, so whoever builds the same station gets the same (§3.7).
9. **Order:** the missing recipes, then bunks, lockers and the store, the public start, crews. Then the free sources are closed, then the DEV menu goes, then the rocks are shared (§7).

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
| 5 | **The first home.** A module is built at a door where you may build. A new player has no such door. Today PROVISION gets them around that, which is also the free source that has to be closed. | The first home is a **bunk**, which takes no module. What one saves for a module lies in the **store**, and it is built in the **yard** at SSF‑WELCOME, where everybody may. |
| 6 | **Unpacking.** A machine comes in a box, and the box can be opened only in a room that you may edit. | Nobody needs a machine of their own before they have a module. Until then there is the public hall, or the benches of the ship they work on. |
| 7 | **Getting things home.** From January 11 only the player beams, and what they carry stays behind. So nothing that was made at SSF‑WELCOME gets to a home that has no door or dock to it. | The bunk, the store, the hall, the yard and the ferry are all **at SSF‑WELCOME**. |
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
| 19 | **Free bunks for free keys.** A new player key costs nothing, so one player can have many. | A bunk and a locker are worth nothing, and somebody who doesn't come back loses them when they are needed (circle 31). The store holds only what was dug. |
| 20 | **Full floors.** A room takes 24 crates on its floor, and a WORKSHOP asks a guest for a crate of their own there. So 24 forgotten crates close it for everybody. | In the public hall the benches work straight from your account in the store, so nobody needs a crate there. |
| 21 | **A full yard.** A frame blocks a door while it is built, and a finished module needs a dock. | The yard begins only once everything is in your store. Then the smallest frame takes a quarter of an hour of work, and not weeks. Finished, it has a dock for a month. After that it pays, leaves, or casts off as a small station of its own, with everything in it. |
| 22 | **Too little power.** A 12 × 12 m ferry has 10 kW to spare. An ORE CUTTER takes 8, the helm 1 and the robot pilot's dock 1.5, so the cutter would stay off for want of 500 W. And a 6 × 6 m module has 2.5 kW, while the benches for an engine take 2.9 and a WORKSHOP 5, so one couldn't build an engine in a first home. | A solar panel on the ferry. All five stand in the public hall, which needs 7.9 kW of a standard module's 10. |
| 23 | **Copper.** It is 24 % of what the smallest ship takes (§3), and 9 % of what the rocks hold. | The mix in everybody's own rock goes by what is needed. |
| 24 | **What was made for free.** If it all stays, its owners have no need to mine for a long time. If it goes, half-built homes stand still. | The owner's choice (§8). |

### What bunks, lockers, stores and crews would bring

| | The circle | What breaks it |
|---|---|---|
| 25 | **Saving up.** The first module takes 750 ore. A pack and a locker hold 100 together. | The store holds 1,000 units for each new player. |
| 26 | **Nobody hires.** At the start hardly anybody has a ship, and a captain isn't always there. | Going alone always works, only slower: public ferry, near rock, public hall. And a captain can leave a berth open for whoever comes. |
| 27 | **A crew that pays less than going alone.** With the same rock for everybody, a ship's share would only make one poorer. | The rock of your own is three times as big in the far fields, where the public ferry doesn't go (§4.1). |
| 28 | **The ship leaves without you.** You were on the station, or beamed somewhere. | START AT HOME takes you to your bunk aboard, for nothing, as it does now with a module of your own. Your computer has the ship's rooms as you last saw them, so nobody else has to be online. |
| 29 | **The ship never comes back**, or the captain gives your bunk to somebody else. | Your savings are in the store, so at most a locker's 50 units are at stake. If a captain frees your bunk, they go into a crate that is sent to your home, as a delivery is now. |
| 30 | **Two taps on one locker**, by players whose computers hadn't heard from each other yet. | The first one counts, by the rule that the drawers under bunks have today. The other is shown the next free one. |
| 31 | **A full dormitory**, with the lockers of players who stopped playing. | Only when nobody finds a free one, the locker of whoever was away longest is released, and only after as many days as the station's owner sets, 14 say. What was in it waits for them on the PACK page. If all 24 are in use, a new player wakes up at the vat, as now, and has the store all the same. |
| 32 | **A free warehouse for whoever is rich already.** | The owner of a store sets whom it is for and how much each may have. At SSF‑WELCOME that is players without a module of their own, and 1,000 units. Whoever has one can take out as long as they like, but put nothing more in. |
| 33 | **Three weeks of savings in a room that everybody can write to.** | Each account is signed by its owner, so nobody else can change it. If a changed game deletes one, the owner's computer has a copy and puts it back. |
| 34 | **Fifteen walks.** 750 ore through a pack of 50, out of the store to the WORKSHOP and back. | The benches of the hall and the yard take what they need out of your account, and put what you made into it. |
| 35 | **An empty hold.** A wage that the ship can't pay. | The usual pay is a share of what you dig, which is yours as you dig it. A wage comes out of the ship's stores, and the sign at the berth shows what is in them. |
| 36 | **What you bring aboard becomes the ship's.** A machine that is unpacked belongs to the room. | Your locker and crates stay yours wherever they are. A machine stays in its box, or the captain buys it. |
| 37 | **A small module made long.** If only building costs more, everybody builds 6 × 6 m and has it lengthened. | Every metre of hull costs the same, whichever way it gets there. |
| 38 | **Closing a store.** As it is now, whoever takes a module apart does away with the crates in it. And if that weren't allowed while anything of others is there, one customer with three units who never comes back would block it for good. | The owner gives notice. From then on nothing goes in, and for 30 days everybody can fetch theirs. What is left then goes into crates with their names on them, sent to their homes. |
| 39 | **Shut out of your own account**, by a locked door, or because the module has an engine and flew away. | A door lets in whoever has something in the store behind it. A store on a ship says so at the hatch. A changed game can break both, so the hatch also shows how long the store is open and how many use it. |
| 40 | **Paying twice with the same units**, to two players who hadn't heard from each other. | Paying is done at the hatch, and counts once it is in the store's own record. The lines of an account are numbered and signed, so two with one number show who cheated. |
| 41 | **More in the store than fits**, as two players put something in at the same time. | What is in stays in. The hatch takes nothing more until there is room again. |

### Looked like circles, and aren't

- **Power and air.** Each module comes with both.
- **Air for a crew.** A module comes with air for two. Each one more takes 2 kW of the ship, or a small share of two machines. Nobody is ever harmed.
- **Tools.** A WORKBENCH asks for a hex wrench, but makes the trunk that has one in it without.
- **Skills.** They lock nothing, and what comes out broken can always be repaired.
- **Robots.** A charging dock builds the first one by itself.
- **Starting the game.** That never takes anything out of a clone vat's stores.

**So that none comes back:** a test that plays it through on paper, `reachable.test.ts`. It starts with a new player, the public hall and a rock, and fails if there is anything in the game that they can never make. I ran a first version of it for this plan. Every new recipe is then checked by itself.

## 3. A bunk, a store, a crew, a module

Three stages: a bunk, a crew, a module. Nobody has to go on to the next. The design document has them already: a shared dormitory that is free, with a small locker, then a small capsule that one earns, and rent for staying at the station ([02-Core-Gameplay](../docs/GDD/02-Core-Gameplay.md)).

### 3.1 The bunk and its locker

A **DORMITORY** at SSF‑WELCOME: a standard module with twelve bunk beds, so 24 berths, and a numbered locker for each. A new player steps out of the vat and is shown the way to a free one.

**Everything is done by holding the phone to the locker:**

| The light on it | What a tap does |
|---|---|
| **Green:** nobody's | It is yours and opens, and the bunk with its number is reserved for you. |
| **Blue:** yours | It opens. Another tap locks it. If you forget, it locks itself as you walk away. |
| **Blue**, and empty | Keep the phone there for two seconds, and it is released, with the bunk. |
| **Red:** somebody else's | It says that it is taken. |

- **The bunk goes with the locker.** Only you can lie down in it, and **START AT HOME** goes there. Today that only knows modules of one's own.
- You have one at a time. Tap another one, on a ship say, and the one before is released.
- It is for the **short term**: 50 units, and clothes besides, for when you go out digging or beam somewhere, as what you carry stays behind then. In a new player's first one are work clothes and a **book with the first steps**, now that there are books.
- Only its owner can take something out. While it is open, others can put something in for you.

**Most of it is there.** A berth has a drawer already, which goes to whoever claims it first, one for each player in a room, with 50 units that only they can open. The locker is that drawer with a door, a light and a tap, and with the bunk to go with it. So every bunk bed on a ship or in a friend's station works the same way, by its drawer. Nothing has to be carried around, and the storage trunk stays what it is: the room's, with tools for everybody.

### 3.2 The store

One module of SSF‑WELCOME is the **STORE**. Hold your phone to its hatch, and you see your account: what you have there, and how far that gets you ("412 of 750 for a 6 × 6 m module").

- It is for everybody **who has no module of their own**, and each of them may have up to 1,000 units there, of anything that is counted in units: ore, ice, building materials, parts, cotton, yarn. Both are settings of this store (§3.6).
- **It is an account and not a pile of crates.** All iron ore is alike, so what lies on the racks belongs to everybody together, and the accounts say how much of it is whose. Packed like that a rack holds 1,000 units, and not the 200 that fit in four crates of one's own. So a module with 18 racks has room for 18 full accounts, or about 40 that are on their way.
- **It is never cleared.** Whoever comes back after half a year finds all of it. But an account that nobody opened for 90 days doesn't count towards the space any more, so players who stopped don't fill it up for the others.
- You put in and take out only there, in the room. So things still have to be brought home.
- No computer has to be on for it. The accounts are signed lines in the room's shared record, which is with everybody who was in that room lately, as with every room.

The **public hall** is next to it, or in the same module: a WORKSHOP, a WORKBENCH, an ELECTRONICS BENCH, a LATHE and a MILL. They work straight from your account, and what you make goes back into it. A machine comes in its box, as now.

### 3.3 Alone at SSF‑WELCOME

The **FIRST FERRY** goes to the Silent Ring, home, to the moon and home again, flown by a robot and with an ORE CUTTER aboard. It waits ten minutes at a stop. That is 40 ore by hand, which is as much as a rock of your own holds there (§4.1). It fits into a pack, and from the pack into the store.

What you make in the hall you can wear, swap, sell, or save for your module. Delivery jobs pay as well, as they do now.

### 3.4 In a crew

A captain puts a bunk bed aboard and a **sign** on a berth. It says what the work is, what it pays, and what you may do there.

**Hold your phone to that berth and you see the sign. Tap again and you have signed on. Releasing it is leaving.** The captain has signed theirs before, and your game signs that you took it. So neither has to be online for the other, and nobody hosts anything. You come with what is in your pack, and your savings stay in the store.

| The sign says | What it is | What there is already |
|---|---|---|
| **A share** | Of every four units that you dig, one goes into the ship's stores and three are yours. The captain sets how many. | The racks of a warehouse keep one unit in ten or twenty for the room |
| **A wage** | So many units a day out of the ship's stores, for work that isn't digging. You take it yourself. | STORES, a right that companies give, with a limit for each day |
| **Shares** | A part of the company that the ship belongs to. So one owns a tenth of a ship long before one owns a ship. | A company's 100 shares |
| **What you may do** | FLY, BUILD | The same two rights of companies |
| **Who may come** | Anybody, or only those that the captain names | As with crates |

Nobody can owe anybody anything: the share goes off as you dig, and a wage is only taken if it is there. What doesn't fit into your pack and locker goes into a crate of your own in the hold, and into the store the next time the ship docks at SSF‑WELCOME.

**HANDS WANTED** on the market's board lists the open berths of all stations, as it lists delivery jobs now: which ship, what it pays, and when it is back at SSF‑WELCOME.

**Why both sides want it.** Only a player's own paws can dig their rock. So a ship with four people aboard has four of them in reach each day, where a captain alone has one. And a newcomer gets to the far fields, where their rock is three times as big and the public ferry doesn't go. They keep 90 ore a day there instead of 40, and the captain gets 30 for the fuel, the bunk and the air.

### 3.5 A module of one's own

- **The yard** is a module at SSF‑WELCOME whose doors say that everybody may build there, a setting that doors have already. The building job is the one that we have. It begins once all that it takes is in your store on the same station, and takes it from there.
- **Hull costs ten times what it does now**, in materials and not in working time. For the smallest module that is 750 ore, or 300 beams, plates and the like made of it. A standard one takes 2,000, or 800. So both fit into the store.
- When it is finished it can stay docked, as long as that door allows: a month for nothing at SSF‑WELCOME, and then for rent. Or it goes to a door where you may build. Or you put an engine on it, and it is a ship.
- From then on you have a place of your own for racks. The store gives back what you have there, and takes nothing new.

| Goal | Ore | Alone, 40 a day | In a crew, 90 a day |
|---|---|---|---|
| **The first module**, 6 × 6 m | 750 | 19 days | 9 days |
| **…made into the smallest ship**, with a robot that digs | 903 in all | 23 days | 10 days |
| **A standard module**, 12 × 12 m | 2,000 | 50 days | 22 days |

A day is ten minutes of digging alone, and half an hour in a crew. Whoever plays three days a week needs more than twice as long. The helm and the docking adapters come on top, once they have recipes. After that it goes faster, as it should: a captain with three hands and their own rock gets about 320 ore a day with robots on claims (§4.2), so a standard module a week.

There are two more ways to a module, and both are there already. Companies sell theirs on the market to whoever bids most. And whoever has shares in a company owns a part of all its modules.

To stop giving modules away, a module that is taken apart gives back **what its building record says went into it** (§5). One without such a record gives nothing.

### 3.6 A store of one's own, for others

Whoever owns a module, or a company that does, can run a store like the one at SSF‑WELCOME. They need racks, and a **HATCH**. Customers hold their phone to it and have an account there.

| The owner sets | How | What there is already |
|---|---|---|
| **Who may use it** | Everybody, or only those they name | The same, for the racks of a room |
| **How much space there is** | By the racks: 1,000 units each, so 18,000 in a standard module full of them. Whoever wants to offer more builds more. | Racks, with four crates of 50 in each |
| **How much each customer may have** | A number, or no limit | |
| **The fee** | One unit in 10 or 20 of what goes in, or rent: one unit in 100 a week, say | The first of the two. Taking out costs nothing, ever. |

- **The owner can't touch what is in the accounts.** They see who has how much, and the fees go into an account of their own.
- **Rent needs nobody to collect it.** It is worked out from the clock the next time an account is opened.
- **Paying each other.** A customer can move units from their account to another one in the same store: for a purchase, a wage, a delivery. Nothing is carried for that. This is what makes it like a bank.
- **Unlike a bank**, nothing is lent out. What the accounts say is there, so everybody can take out all of theirs on the same day.
- **Each store is a place.** Units in one can't be paid into another, somebody has to bring them there. So ore far out is cheaper than ore at SSF‑WELCOME, and hauling it pays.

The store at SSF‑WELCOME is one like that, with its own settings: no fee, 1,000 units each, only for players without a module. So it doesn't take the customers of the others. What they can offer is space, a place near the far fields, and customers who trade with each other. None of them should be called a bank, as the game has one, for coins.

### 3.7 The same rules for every station

Whoever builds a station like SSF‑WELCOME gets one that works like it. So nothing in §3 asks whether a room belongs to SSF‑WELCOME. Each piece is furniture or a setting that every owner has:

| At SSF‑WELCOME | On any station |
|---|---|
| The dormitory | Bunk beds, and a setting after how many days away a locker may be released |
| The store | A hatch and racks, with the settings of §3.6 |
| The public hall | Benches in a room that guests may enter. In the same module as a hatch, or next to it, they work from the accounts |
| The yard | Doors where everybody may build |
| A free month at a dock, then rent | A setting of the door |
| The first ferry | A ferry, as now. REFUEL up to 100 is free for every ship |
| The new player's clothes and book | They lie in the first locker that a player ever has, wherever that is |

**What is special about it today**, by the code ([defaultStation.ts](../prototypes/0.29.0-core-loop-demo/src/defaultStation.ts)):

| | What | What becomes of it |
|---|---|---|
| 1 | **Its clone vats are free** and use nothing up. Everywhere else a beam takes 5 ice, 8 CO₂ and 5 kWh of hydrogen out of the station's stores, from January 11. | **Stays for now** (decided on 2027-01-01). Everywhere else clones go on taking what they take. What it would need to be like the others is in §3.8. |
| 2 | **What you carried when you beam away is put away**, and doesn't stand on the floor. | Becomes a setting of the room: KEEP THE FLOOR CLEAR. |
| 3 | **New players start there**, and it is always on the list of places to beam to. | Has to stay: a new game must know one place. But whoever follows an invitation starts at that station instead. |
| 4 | **It is always public**, as its key comes with the game. | Any room can be made public. |
| 5 | **It is on every star map** from the start, and so are the plans of its modules. | Others get there as soon as they are heard of. |
| 6 | **The dish in its lobby** pays the small Chia fees of all players, and computers that have the room can announce themselves on Chia, so that new players find a way in. | Has to stay, for the same reason as 3. It changes nothing about how the station is played. |

So two rules of play are special, 1 and 2, and the rest is that every game knows this one door from the start.

**So that it stays like that:** a test, `noSpecialStation.test.ts`, has a list of the places in the code that may ask for the official station, and fails if there is a new one. And the public start (§7, step 3) is played through on a second station that somebody built, not only at SSF‑WELCOME.

To build all of it is a big thing: twelve standard modules are 24,000 ore at the new price, before anything stands in them. That is something for a company.

### 3.8 What SSF‑WELCOME would need for normal vats

A clone takes 5 ice, 8 CO₂ and 5 kWh of hydrogen. That much is used only by players who **beam** in. Starting the game takes nothing, on any station, and so does a new player's first arrival. How many beam to SSF‑WELCOME in a day nobody knows, as free clones aren't counted. So here it is for three sizes:

| A day | 10 clones | 50 clones | 200 clones | How that compares |
|---|---|---|---|---|
| **Ice** | 50 | 250 | 1,000 | The Silent Ring has 63 a day |
| **Power** for the hydrogen, day and night | 4 kW | 21 kW | 83 kW | Twelve standard modules have 120 kW to spare, less what stands in them |
| …full‑size electrolysis machines | 1 | 3 | 11 | 72 ore each |
| **CO₂** | 80 | 400 | 1,600 | A player breathes out 1 an hour |
| …so players aboard, day and night | 3 to 4 | 17 | 67 | |
| …full‑size scrubbers that catch it | 1 | 3 | 9 | 80 ore each |

- **Hydrogen is easy.** It takes power that the station has, and a few machines. For 50 clones a day those, the scrubbers, their racks and three big tanks come to about 800 ore at today's prices.
- **Ice is a matter of hauling.** For 10 a day one robot ferry to the Ring is nearly enough. For more there isn't enough ice: once the rocks are there only once for everybody (§4.2), 63 ice a day are 12 clones in the whole game. And nobody melts it but a player, by hand, out of their pack. Loader robots would have to empty crates of ice into the water tanks.
- **CO₂ is the real obstacle with the vats that we have, and size doesn't help.** It came only from breathing when this was calculated. One clone takes what a player breathes out in eight hours, and hardly anybody stays for eight hours each time that they beam in. A bigger station with more machines has no more of it.

**The way out is an advanced vat: the QUAD VAT** (the owner's idea). Four vats in a row with machinery on either end: 10 by 2 m, so one side of a standard module. One end gets back the water and the CO₂ that a normal vat lets go, the other makes the hydrogen do more.

> **Built** on the branch `claude/quad-vat-co2-ice`, together with CO₂ ice (see below), after the owner said on 2027-01-01: "Let's add your minable co2 idea also. For now we'll use the dev menu to install the quad vat. People on a different station can build it from scratch when they want to." The table shows it as it is built.

| | A normal vat | The quad vat |
|---|---|---|
| **A clone takes** | 5 ice, 8 CO₂, 5 kWh of hydrogen | **1 ice, 1 CO₂, 2 kWh of hydrogen** |
| **At the same time** | one, in 10 seconds | four |
| **Power** while it stands there | 3 kW | 12 kW, more than a standard module has to spare. So it takes a station, and not a lone module. |
| **To build** | 96 ore | **4,000 ore**, as beams, plates, pipes and insulation. That is two standard modules at the new price. The 10 gold of this plan's first version are left out: robots build out of building materials only, and gold isn't one. |
| **Built by** | Robots, in the room | The same: 480 minutes for one robot, 120 for four. For now the DEV menu has it as well, for SSF‑WELCOME. |

Of the three amounts the CO₂ counts most. **One unit is what a player breathes out in an hour. So whoever beams in and stays for an hour has paid for it.**

| SSF‑WELCOME with a quad vat, a day | 10 clones | 50 clones | 200 clones |
|---|---|---|---|
| Ice | 10 | 50, a pack | 200 |
| CO₂, as players aboard day and night | less than 1 | 2 | 8 |
| Power for the hydrogen | 2 kW | 8 kW | 33 kW |

So up to about 50 clones a day SSF‑WELCOME could run by the normal rules, with one pack of ice a day and no new kinds of rocks. That is most of the 63 ice that the Ring has in a day, so beyond that there have to be more ice rocks (§4.3).

- **It pays only where many come.** It saves 11 units of ice and CO₂ a clone, so it has made up for its price after about 360 clones: a week at 50 a day, half a year at two a day. A small station is better off with a normal vat, and cloning stays dear there.
- **Any station can have one.** Its owner can ask a price for a clone, as now. So big stations become the places that one can beam to, and everything else takes a ship.
- **Goods still don't beam.** It makes players travel more easily, and takes nothing from haulers.
- **It could be the first thing that all build together.** The yard at SSF‑WELCOME shows how much is there and how much is missing, and everybody can put something in.

So that normal vats aren't short of CO₂ everywhere, there is **CO₂ ice in the ice rocks**, as in real comets (built with the quad vat). From January 4, 2027 the two ice rocks at the Ring have about 27 units of it a day. One unit is one CO₂: enough for 3 clones a day out of a normal vat, or for 27 out of a quad vat. It is dug and hauled like any ore, and a player puts it into the CO₂ tanks at a wall computer, out of their pack.

If SSF‑WELCOME outgrows even that, **loader robots** could empty crates of both kinds of ice into the tanks. They aren't needed for the start.

**How to know when it is time:** the vats of SSF‑WELCOME stay free, but count. Their panel shows how many clones came out today, what they would have taken, and what the station made and brought in. Once that came out even for 30 days in a row, the special rule can go. Nobody gets stuck by it: where a vat lacks something, one stays where one is, and starting the game at one's own bunk is free all the same.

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
- **Nor can a crew be checked:** whether somebody gives the ship its share, or takes more than their wage. Both are written down aboard, as with the stores of companies now, and a captain can keep a berth for people they know.
- **Rare ore can carry its origin**, as there is so little of it: "gold, unit 3 of 9, Crown Jewel, January 8", signed by who dug it. Two players with the same unit are found out at once. That needs rare ore to be single pieces, not a count, so it is a later step.
- **Chia** only where something is sold for coins. Whoever does that has a wallet already.

So the plan makes materials scarce for everybody who plays the game as it is. It can't make them scarce for a changed game, and the screens shouldn't claim that.

## 7. The steps

Each can be merged by itself. Rules that all games have to agree on begin on a set day, as clones do (`CLONE_DAY`), some time after the release that brings them.

| Step | What | Done when |
|---|---|---|
| **1. What has no recipe** | Helm, adapter, FLEX, EXTENSION, pallet jack. The rule for furniture, bunk beds among it. The PLACE list in EDIT ROOM. `reachable.test.ts` and `noSpecialStation.test.ts`. | The test finds nothing in the game that can't be made. |
| **2. Bunk, locker, store** | §3.1 and §3.2: the tap, the bunk that goes with the locker, home at the bunk, the accounts, all of it as furniture and settings for every station. The owner picks which modules of SSF‑WELCOME are the DORMITORY and the STORE. | Two new installs each reserve a bunk with a tap, and wake up there. One puts ore into the store, and finds it again the next day with the other one offline. |
| **3. The public start** | Benches and the yard that work from the store, jobs out of one's own crates. Then the owner sets up the ferry and the hall. | A fresh install gets from its bunk to a module of its own without the DEV menu, at SSF‑WELCOME and on a second station. |
| **4. Crews** | §3.4: the sign at a berth, signing on and leaving, share and wage, HANDS WANTED. | A newcomer signs on while the captain is offline, digs, and has three quarters of it in the store in the end. |
| **5. Free sources closed** | PROVISION, templates, blueprints, a ferry's refill, and what taking apart gives back (§1, §5). The new price of hull. | Each row of the table in §1 does what its last column says. |
| **6. The DEV menu goes** | Into a test build, with a player and rooms of its own, whose goods can't be carried out. | The installers don't have it, and the checks on the TODO list still can be done. |
| **7. Your own rock** | §4.1, next to the rocks as they are, with the first far field. | Two players on one ship each find their own, and robots pass it by. A day out there with a crew pays more than a day at the Ring. |
| **8. Claims** | The study of the list, then §4.2. | Two ships that never met share one Ring. Two that staked the same seam without a connection both keep what they dug. |
| **9. More far fields** | §4.3. | A trip there and back takes ice, and pays. |
| **10. Wear** | §5, if the owner wants it. | A month away costs nothing. A busy workshop asks for a part now and then. |
| **Any time after 2: stores of players** | What §3.6 has beyond step 2: fee, rent and notice. Then paying each other. | A store with two customers works while its owner is offline. One pays the other. The owner gives notice, and nobody loses anything. |
| **The quad vat and CO₂ ice** | Built (§3.8). What is left: a count at the vats of SSF‑WELCOME, and the quad vat out of the DEV menu with everything else. More ice and loader robots that fill tanks only if they are needed. | Four players come out at once. The panel shows a day's clones, what they took, and what the station made and brought in. |

Steps 1 to 4 are good for new players even if the DEV menu stays for a while. Step 2 can be played as soon as it is built, and needs nothing of the rest. Between steps 6 and 8 each ship still digs its own copy, so ore is plentiful then. That is a gentle start, and no harm.

## 8. For the owner to decide

Each has what this plan goes by until the owner says otherwise. (Decided on 2027-01-01: stores of players are part of the plan, and customers can pay each other out of their accounts.)

1. **How hard is the first module?** Ten times today's price. This is the one number that sets the pace of the whole game:

   | Price of hull | First module, alone | …in a crew | Standard module, alone | …in a crew |
   |---|---|---|---|---|
   | 5 times | 10 days | 5 days | 25 days | 11 days |
   | **10 times** | **19 days** | **9 days** | **50 days** | **22 days** |
   | 20 times | 38 days | 17 days | 100 days | 44 days |

2. **What about modules and things that were made for free?** They stay. At the new price they are worth ten times as much, so it is a real head start. But somebody has to have the first ships, or nobody can hire. A reset can't be undone.
3. **How long is short term?** A locker stays yours until somebody needs one and finds none free, and then only if you were away for 14 days. What is in the store stays for good.
4. **What does a captain keep?** One unit in four, as a suggestion on the sign. Each captain sets their own.
5. **Who may use the store at SSF‑WELCOME?** Whoever has no module of their own, up to 1,000 units. Other stores set that themselves.
6. **Does a module pay rent at SSF‑WELCOME?** The first month is free. Then a high rent in ore, as in the design document, so that players move on.
7. **Does plain furniture cost anything?** Yes, a little. Otherwise a home is furnished for nothing, and only machines are crafted.
8. **Do machines wear out?** Yes, lightly, and last of all.
9. **What does a quad vat cost, and what does it save?** 4,000 ore, and a clone takes 1 ice, 1 CO₂ and 2 kWh. So it is built. Until SSF‑WELCOME has one and pays for its clones, its vats stay free (§3.8).
10. **When does the DEV menu go?** When step 5 has been played through on two computers.

All other numbers in here are opening guesses, to be tuned after some play.
