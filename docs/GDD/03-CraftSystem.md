# IDEAS Craft Tree

* Material Input System
  * Items should be built from a small set of core materials such as metal, fuel, plastic, fabric, food, and rare salvaged components.
  * Each recipe should clearly list the required inputs, tools, and station facilities needed to produce an item.
  * Material quality and scarcity should affect the final output, durability, and usefulness of crafted goods.

* Crafting Categories
  * Basic Tools
    * Hammers, cutters, patch kits, portable lights, and simple repair devices.
  * Furniture and Habitat
    * Beds, chairs, storage, walls, workbenches, and small room modules.
  * Ship and Station Parts
    * Engines, thrusters, generators, docking hardware, and maintenance kits.
  * Consumables
    * Food packs, medicine, fuel cells, coolant, and survival supplies.
  * Specialized Goods
    * Trade cargo, custom machines, and luxury or industrial items for colony growth.

* Crafting Flow
  * Players gather raw materials, process them at a workbench or machine shop, and assemble final items.
  * Some crafts require multiple stages, such as refining ore, fabricating parts, and then assembling a complete device.
  * Time, energy, and station capacity should all matter when making valuable items.

* Progression and Quality
  * Better tools and higher skill ranks improve crafting yield, reduce waste, and unlock advanced recipes.
  * Rare materials can create superior versions of items with better stats or longer lifespan.
  * Crafting should support both practical survival needs and trade-driven economy goals.

* Economy Integration
  * Crafted items can be sold, traded, leased, or used to upgrade stations and outposts.
  * Players should be able to specialize in producing high-demand goods for the colony economy.
  * Crafting should connect naturally to the tech tree, markets, and station ownership systems.

* Crafting Recipe Discovery
  * Crafting can follow an EverQuest-like model centered on a permanent player Recipe Book.
  * Players can drop unlisted item combinations into a crafting container and experiment.
  * If an experimental combine yields a viable output, the player discovers the recipe and keeps that knowledge permanently.
  * Standard crafting uses specific ingredients placed into a designated container (for example: Forge, Loom, or Oven) followed by a "Combine" action.
  * Successful experimental combines should automatically register newly discovered recipes in the Recipe Book.
  * Small handmade items can be crafted directly without a container.
  * Players can expand their known recipes through station libraries (limited public selection), paid classes, or purchased Recipe Books.
  * Reading Recipe Books can be done as an AFK activity.
  * Practicing crafting should raise crafting skill level over time and reduce the chance of failed combines.

* What Is Built, and What the Owner Decided
  * The first two benches: the WORKSHOP makes building materials out of ore, at once, and the WORKBENCH ([#604](https://github.com/Bella-Addormentata/StarStationFurlong/pull/604)) makes machines out of building materials, which takes minutes of work by players and robots, and they come out in a box that can be carried, sent and given away.
  * Nothing ever fails (the owner, 2026-12-29). This replaces "the chance of failed combines" above.
  * Instead, what a beginner makes may come out broken: it does nothing until it is repaired, with a third of its materials again, or with a single pipe by a master (the owner, 2026-12-29: "the output is still somewhat salvageable"). Robots, ORE CUTTERS and WORKSHOPS can, and simple things never do ([#606](https://github.com/Bella-Addormentata/StarStationFurlong/pull/606)).
  * Skills grow with every piece that a player makes, from 0 to 100, with no luck in it. METALWORK (at the WORKSHOP) saves ore, up to every fifth piece. ASSEMBLY (at the WORKBENCH and at charging docks) takes up to a third less time, and nothing comes out broken once it is as high as the thing asks for. A skill never opens or pays for anything.
  * No recipe is locked or has to be discovered yet: a bench shows all that can be made at it.
  * Fabric ([#608](https://github.com/Bella-Addormentata/StarStationFurlong/pull/608)): cotton is a crop of the plant rack that takes 4 CO₂ out of the station's tanks (the owner, 2026-12-29). A KNITTING MACHINE makes rolls of fabric out of it, after patterns that players draw with KNIT-CAD on the desk computer (the owner, 2026-12-30). A pattern only says YARN 1 to YARN 4; what color each is, the player chooses as they load the machine (the owner, 2026-12-31, [#618](https://github.com/Bella-Addormentata/StarStationFurlong/pull/618)). Colors are made of ore, so rarer ones can cost rarer things. A roll can lie as a rug.
  * Yarn ([#619](https://github.com/Bella-Addormentata/StarStationFurlong/pull/619)): a SPINNING MACHINE makes spools of it out of cotton and ore, or out of CO₂ and hydrogen from the station's tanks (the owner, 2026-12-31). Its screen has recipes, and says how much of each thing is in of what it takes. Without a recipe the same mix always makes the same yarn, so there are yarns to be found. Nothing goes from a store into a machine by itself: a player carries a spool over in their paws and clicks one of the four numbered places of the KNITTING MACHINE. The synthetic yarn stretches, so clothes fit the fox closely wherever it is in them, and cotton hangs loosely. So the yarn is a choice of how a garment looks and fits, and never a better or a worse one.
  * Rolls of fabric ([#619](https://github.com/Bella-Addormentata/StarStationFurlong/pull/619)) are goods like ore and yarn: they go into crates and the backpack, and lie on one another in piles, on the floor or in the bay of a rack, where everybody sees their patterns (the owner, 2026-12-31). A player carries a roll over to the SEWING BENCH in their paws, as with yarn.
  * Clothes ([#610](https://github.com/Bella-Addormentata/StarStationFurlong/pull/610)): players design them with SEW-CAD on the desk computer, and cut them out of a roll and sew them at a SEWING BENCH, by hand (the owner, 2026-12-30). How steady their hand was is to be seen on the hem, and TAILORING, a skill, makes it steadier. Foxes wear them. They are for looks: nothing is stronger or safer in a sweater.
  * A FABRIC CUTTER ([#611](https://github.com/Bella-Addormentata/StarStationFurlong/pull/611)) cuts the pieces out exactly and by itself. Sewing stays handwork (the owner, 2026-12-30: "cut the fabric by hand, or use a fabric cutting machine if available").
  * Rare resources make special colors (the owner, 2026-12-30): one day a week there is a rock with cobalt ore, gold or willemite in it, for violet, gold thread and yarn that glows. The day is the same for everybody and known beforehand, so that players can meet there. Robots don't dig them.
  * Tools ([#612](https://github.com/Bella-Addormentata/StarStationFurlong/pull/612)): what lies in the trunk of a room counts for everybody who works there, and is never used up. The WORKBENCH asks for the hex wrench that every trunk comes with, and the multitool stands in for a missing tool, only slower. Players make better ones: a POWERED DRIVER (sooner done), a CALIPER GAUGE (less of it broken) and TAILOR'S SHEARS (straighter cuts). A trunk is made without any tool, so nobody is ever held up.
  * A LATHE and a MILL ([#621](https://github.com/Bella-Addormentata/StarStationFurlong/pull/621)) are run by hand (the owner, 2026-12-31): the player holds the cutter to the metal and follows a line, drills, bores, and rolls a glowing end shut. A WORKSHOP casts the metal blocks, which players carry over in their paws, as they do yarn. The LATHE makes thruster nozzles, engine bells and gas cylinders, the MILL valves. A slip is welded up with a copper pipe, so nothing is ever lost, and METALWORK makes the hand steadier. Whoever has made a part once without a slip needn't do all of it by hand again.
  * Rocket engines ([#621](https://github.com/Bella-Addormentata/StarStationFurlong/pull/621)) are put together at the WORKBENCH of the parts that players cut on a LATHE and a MILL (the owner, 2026-12-31: small thrusters first, then the bigger ones that ships fly with). A thruster steers a station: it trims the orbit and changes the altitude. Only a main engine flies a ship, or takes a station to another planet. Both are fitted to the outside of a module straight out of their box, in whichever module that is carried to, and every part that went into one can be seen on it. The fuel tank is made there as well, out of gas cylinders.
  * Space suits ([#624](https://github.com/Bella-Addormentata/StarStationFurlong/pull/624)) are the hardest thing to make (the owner, 2026-12-31: "This should be very hard and time consuming, requiring different skills and mastery"). They need TAILORING for three layers that are cut and sewn by hand, METALWORK at the LATHE and the MILL, ELECTRONICS for motors and boards, and ASSEMBLY 60 to 80 for helmet and packs. A pressure suit takes a roll of nothing but synthetic yarn. The parts are put together on a SUIT STAND from the inside out, by several players if they like. How straight the layers were cut says how long the air lasts. An AIRLOCK HATCH makes an airlock of the smallest module, and the thrusters burn the station's hydrogen. As everywhere in the game, nobody can come to harm: the pumps wait for whoever has no suit on, and a suit always gets its player home. The phone goes into a dock on the suit's chest, where it is a radio with an open microphone ([#631](https://github.com/Bella-Addormentata/StarStationFurlong/pull/631), and Communication in [02-Core-Gameplay](02-Core-Gameplay.md)).
  * An ELECTRONICS BENCH ([#613](https://github.com/Bella-Addormentata/StarStationFurlong/pull/613)) makes motors and control boards, with a skill of its own, ELECTRONICS, by which one more comes out now and then. Machines for a station's air and power are made at the WORKBENCH out of building materials and of those, so that players can specialize and trade: one winds motors, another builds.
  * Skill books ([#629](https://github.com/Bella-Addormentata/StarStationFurlong/pull/629)): players write down what they are good at (the owner, 2026-12-31). TYPE, a program on the desk computer, writes a book by itself for as long as its author sits there, in four volumes a skill, no further than the author's own level. The PRINTER out of the desk's drawer prints it on paper made of cotton, and the pages are bound at the WORKBENCH in card or in the author's own fabric. A fox reads a book while it stands or sits still, in half the time. A book gives no levels: what its reader makes counts twice towards that skill, up to the level that it was written up to. It is never used up, so books are lent, given and swapped like other goods, and only their author can print more of them.
  * Bookshelves and libraries ([#632](https://github.com/Bella-Addormentata/StarStationFurlong/pull/632)): a BOOKSHELF, made at the WORKBENCH, is the room's, as a trunk is (the owner, 2026-12-31: "A big station might have a library?"). Everybody in the room can read what stands on it, several players the same book at once, and the book stays on the shelf. Players take back what they put there themselves, and who may edit the room can let others take any book along. A LIBRARY is a room template: bookshelves along the walls, armchairs and lamps, and a desk to write at.
  * Recipe books ([#633](https://github.com/Bella-Addormentata/StarStationFurlong/pull/633)): the yarns that players found without a recipe, and what they drew with KNIT-CAD and SEW-CAD, go into a book that they write with TYPE (the owner, 2026-12-31: "Also you could write recipies you have discovered"). Up to six things are in one, and each takes its time to write down. Whoever has read it can make all of that, too, under its author's name. What somebody else drew is for that player to print.
  * Posters ([#634](https://github.com/Bella-Addormentata/StarStationFurlong/pull/634)) are printed for the walls (the owner, 2026-12-31: "Perhaps we could also print posters to stick in the wall?"). A page of TYPE makes them of big letters, a smaller line and a photo out of the player's CAMERA, which is printed in coarse dots, so that it is small enough to go along with the poster. The ink is black, made of CO₂, or has the color of an ore out of the player's pack, the same as the dyes for yarn. Who may edit a room hangs posters up there. They stay whose they are, and come off the wall into their pack again.
  * An almanac and a newspaper ([#635](https://github.com/Bella-Addormentata/StarStationFurlong/pull/635)) come out of TYPE as well. The almanac is a month on a poster, with the days of the rare rocks marked. Only the helm and the KNITTING MACHINE told of those before. The newspaper fills its front page by itself with the best prices on the MARKET and the delivery jobs that nobody has yet, as they are when it is printed. The player adds the name of the paper, a headline, a story and a photo, prints one or five at once, and gives them away. Whoever has one reads it on the PACK page of their phone, or on a wall.
