<!-- Rewritten 2027-01-01 (Dorkmo: "Can you study and consider the newest changes, like work benches and yarn and fabric and books etc. can you update the plan with these in mind"), against main @ a3218835. The version before it answered issue #138 in September 2026 and is at https://github.com/Bella-Addormentata/StarStationFurlong/blob/168bf0ed/brainstorming/room-modules-as-chia-nfts.md. §10 says what became of each part of it. -->

# NFTs in Star Station Furlong: the implementation plan

**Status:** a plan. Nothing in the game makes or reads an NFT yet. What §1 says is there is in the code; everything from §3 on is proposed unless it says otherwise. The choices that are the owner's are in §9.

**Words.** On a screen the game never says NFT, token or mint ([#68](https://github.com/Bella-Addormentata/StarStationFurlong/issues/68)). It says **deed** for a module, and this plan proposes **original** for a design. "Chia" and "your wallet" are fine.

## 0. In short

1. **The September plan had one use for NFTs: the deed of a module.** Since then players can draw fabric, clothes and posters, and write books. **Those designs are the better first use.** A design is somebody's work, it is the same wherever it goes, and nobody loses their home if something goes wrong.
2. **What is made at a bench stays an ordinary thing.** Yarn, rolls, machines, engines, suits, hoses and books are never NFTs themselves (§2).
3. **Two things have to come first, and neither needs Chia.** The names of rolls and books can be forged, and the name of whoever drew something is not signed (§3.2). Both are worth fixing even if there is never an NFT.
4. **Much of what September called missing is built:** the wallet, offers, selling in and outside of the game, marks that nobody can backdate, and the sentence that ties a player to a wallet. It runs on Chia's test network only.
5. **A module's NFT is one more line in its signed deed** (§5). The "authority head" of the older design is no longer needed.
6. **On the test network first.** Real coins are a step of their own, at the end (§8).

| What a player has | An NFT? | Why |
|---|---|---|
| A drawing of KNIT-CAD or SEW-CAD, a poster | **Yes, first** | Somebody's own work. Strangers may want to know whose it is and who has the original. |
| A module | **Yes, later, if its owner wants** | Settles quarrels, and lets a stranger buy it with the seller away. |
| A newspaper, a recipe book | Later, if missed | Somebody's work too, but a day's news or a bundle of other drawings. |
| A roll of fabric, a printed poster, a bound book | No | A copy. Two that are alike are counted as two of the same. |
| A sewn garment, a space suit, a machine, an engine, a hose | No: a **signed maker's plate** (§4) | It lies in a crate, and an NFT of it could go one way while the thing goes the other. |
| Ore, cotton, yarn, paper, beams, motors, boards, gas | No | Counted goods. A player's pack is their own game's word, so nobody can prove how much there is. |
| A yarn that somebody found | No | The same mix is the same yarn for everybody. That is a fact, not a work. |
| Skills, skill books | No | A skill is the player's own word (`skills.ts`). An NFT would make a claim look proven. |
| Shares of a company | Already on Chia, as 100 equal shares | Built in [#602](https://github.com/Bella-Addormentata/StarStationFurlong/pull/602) to [#617](https://github.com/Bella-Addormentata/StarStationFurlong/pull/617), for the test network. |
| A sealed letter ([#639](https://github.com/Bella-Addormentata/StarStationFurlong/pull/639), open) | Never | Private. |

## 1. What is there now

**Modules have signed deeds** ([#513](https://github.com/Bella-Addormentata/StarStationFurlong/pull/513), [#515](https://github.com/Bella-Addormentata/StarStationFurlong/pull/515), `roomDeed.ts`). The id of a new module is worked out from its maker's key, and each change of hands is a signed line that names the one before. A game that meets a kind of line it doesn't know says that it can't tell whose the module is, rather than going by an owner from before. That is the place left for an NFT. Since [#595](https://github.com/Bella-Addormentata/StarStationFurlong/pull/595) the games in a room also put back what somebody changed there who may not build (`roomChanges.ts`), though the node itself still stops no write.

**Companies can own modules** ([#594](https://github.com/Bella-Addormentata/StarStationFurlong/pull/594)). Such a module goes by the company's signed book, and only its shareholders can sell it.

**Players make things** ([#604](https://github.com/Bella-Addormentata/StarStationFurlong/pull/604) to [#638](https://github.com/Bella-Addormentata/StarStationFurlong/pull/638)). For this plan they are of four kinds, and the code already treats them so:

| Kind | Examples | How the game keeps it |
|---|---|---|
| **Goods** | ore, cotton, yarn, paper, panels, tubes, valves, motors, boards | A count of a kind (`ore.ts`, `cargo.ts`) |
| **Copies** | rolls of fabric, printed pages, posters, newspapers, bound books | A count too. Its name is made out of what is on it (`rolls.ts`, `books.ts`), and the record of what that is travels beside it (`toldGoods.ts`) |
| **Pieces** | garments, suit parts, machines, tools, engines, hoses | A crate of its own, whose label says what is in it (`crates.ts` `holds`) |
| **Designs** | knits, garment patterns, posters, what is in a book | A small record with a name and who it is `by`. It can be handed on in a recipe book ([#633](https://github.com/Bella-Addormentata/StarStationFurlong/pull/633)) |

Since [#618](https://github.com/Bella-Addormentata/StarStationFurlong/pull/618) a knit is drawn without colors, and whoever loads the KNITTING MACHINE picks the yarns. So the **pattern** is the work, and each roll is a print of it in some yarn. A garment pattern is the same for clothes.

**The Chia side** (`ssf-p2p-node/src`), all of it refused on real coins (`MAINNET_NO_OFFERS`, `MAINNET_NO_SHARES`, `MAINNET_NO_PAY`):

- **Offers** (`chia_offer.rs`): a signed text that anybody can take while the seller is away. Both sides change hands at once, or nothing happens.
- **Marks** (`chia_shares/marks.rs`): tiny coins at an address that nobody has the key to, filed under what they are about. Nobody can get in front of one that is there. A mark carries a player's signature without saying whose it is, so only those who know the thing can tell.
- **Whose a wallet is** (`chia_shares/proof.rs`): a wallet signs a sentence that a player speaks for it.
- **A test chain** (`chia_offer/ledger.rs`) that checks what it is sent by Chia's own rules.
- **The library for NFTs** is in the build already (`chia-sdk-driver` 0.39): making one, handing it on and putting it into an offer.

## 2. What should be an NFT, and what should not

An NFT does one thing that signatures can't: **everybody reads the same answer to "who has it now", also people who have never met, and it can be sold to a stranger in one go.** It takes a fee, it takes minutes, and it is public for good. So something should be one only if all three of these hold:

1. **Strangers care who has it.** Nobody outside the room needs to agree on who has a couch.
2. **It stays what it is.** A design does. A roll is cut up, a garment is unraveled, a machine breaks and is repaired.
3. **The game can hold to what the chain says.** It can show whose an original is. It can't make a crate in somebody's room follow a coin: a changed game could still open the crate, and two who take the last unit at once both have it until the crate is made good (`crates.ts` `owes`).

Designs pass all three. Modules pass the first two, and the third once the gaps in §5.4 are closed. Goods, copies and pieces don't pass.

**What an NFT in this game can't prove**, and no screen may suggest otherwise:

- that there are few copies. Whoever has a roll has its whole pattern, and a recipe book is there to hand patterns on;
- that rare ore is in it. The rare day is worked out from the date, and what somebody dug is their own game's word;
- how good its maker is;
- that nobody drew the same thing before. It proves who **registered** it first.

## 3. Designs: originals

### 3.1 What a player sees

- **REGISTER THIS DESIGN** in KNIT-CAD, SEW-CAD and POSTER, for a design of your own. A question says what it costs, that it is public and for good, and that it shows which wallet made it.
- **On every copy's panel:** "Drawn by Ann ✓", "ORIGINAL, registered 3 January 2027", and who has it, if they want that shown. If somebody else had registered the same drawing earlier, it says that instead.
- **ORIGINALS**, a page with those you have: look at one, hang it up in a frame, put it up for sale, or give it away.
- **A frame** on the wall shows an original while its owner has it. After a sale the old owner's frame says that it was sold.
- **Nothing in the game gets better by it.** No machine runs faster, no door opens, and everybody can go on knitting the pattern. So nobody has to buy one to play.

### 3.2 What has to come first: true names and a signature

**The names can be forged.** The name of a roll or a book comes from `hash53.ts`, 53 bits, which says itself that it is no security hash. `rolls.ts` and `toldGoods.ts` rely on it all the same: "nobody can write down another one for it, and it doesn't matter who says so". On 2027‑01‑01 a small program found two different knits with one name, `rollauygqsuoquiv`, in 28 seconds on a four-core computer. The game's own code took both for the same roll and showed whichever it had heard of first. (Both are called STARS, by key `A` × 43 and name ANN, with stitches `SK` over and over up to 1,531 letters and then `CKokL` or `TDY3N`, in the yarns `yarncwnxx`, `yarncrnxx`, `yarncbnxx` and `yarnckdxx`.) That is two knits of one's own. Matching somebody else's takes far more work, but this kind of hash is not made to prevent it.

**The maker is not signed.** `by` in a knit, a garment, a poster or a book is a key and a name that anybody can write. Nothing checks that the key signed it.

So step 1 is:

- **A work id:** SHA‑256 over what was drawn: a knit's stitches, a garment's shape and how its pieces lie, all that is on a poster. Who it is by is not in it, nor what a knit or a garment is called. `roomDeed.ts` does the same for modules already. The same drawing has the same id whoever claims it.
- **A maker's line:** work id, title, maker's key and date, signed with the key they play under. It travels with the record. Signatures are checked a few at a time, as on the market's board (`signedOnce.ts`).
- **Longer names for goods:** 26 letters (130 bits) out of that hash, where there are 12 now. Rolls and books that players have keep their old names and can still be read. They just can't be registered under those.
- **Panels tell the two apart:** "Drawn by Ann ✓" if it is signed, "says it is by Ann" if not.

### 3.3 What goes on Chia

One transaction out of the player's own wallet makes two things:

1. **The NFT**, in the standard form (NFT1), so that other wallets know it. It has the hash of its picture and the hash of a short text about it, and no link to any website.
2. **A mark**, filed under the work id, with the maker's signature and not their name. It names the line that was signed. Whoever has a copy can find the mark, see that it was signed by the maker the copy names, and follow the NFT from there to who has it now.

**The drawing should go along in the mark.** A room keeps 300 patterns and then forgets those that no roll in it has; a browser keeps 120. An original whose picture is lost is worth nothing, and a knit is only 2 KB. Inside the NFT itself it would be paid for again at each change of hands, as the chain repeats that part every time.

**What it costs**, measured on 2027‑01‑01 with Chia's own rules in a simulator (`chia-sdk-driver` 0.39), at 5 mojos per unit of cost, which is [what Chia advises](https://docs.chia.net/guides/nft-intro). Farmers leave out what pays under 4.

| | Cost | Fee in XCH |
|---|---|---|
| Register, hashes only | 75.8 million | 0.00038 |
| **Register, with a 2 KB drawing in the mark** | **100.4 million** | **0.00050** |
| Hand one on | 61.3 million | 0.00031 |
| Register with picture and text inside the NFT | 134.8 million | 0.00067 |
| Hand that one on | 95.8 million | 0.00048 |
| Ten numbered copies at once | 720.9 million | 0.0036 |

The September plan counted on no fee at all. Since December 2026 a write without one doesn't land. The player's wallet pays. The lobby dish never does: it is for listings and knocks.

**Not known yet:** what Sage and MintGarden show for an NFT that has no link. Step 2 finds out on the test network. If they show nothing useful, its owner can still add a link later, which the standard allows.

### 3.4 Copycats

- **Somebody registers your drawing before you do.** The chain then has their mark first. Your copies still carry your signature, and the game says that the two differ. It can't decide who drew it first. So the page says: register before you give copies away.
- **Somebody changes one stitch.** That is another drawing. No system prevents that, and the game should not pretend to.
- **Somebody puts your name on theirs.** Step 1 ends that: it is not signed by you.

## 4. Things made by hand: a signed plate

Much of the newest work goes into single pieces: a garment whose hem shows how steady the hand was, a suit of six parts by several makers, an engine out of parts turned on a lathe. They deserve their maker's name, and they don't need a coin for it.

- **A plate** is a signed line on the piece: what it is, its crate's id, who made it, when, and what it was made of. The crafting plan has "signed plates on machines" among its later ideas already (TODO, the ELECTRONICS BENCH item, part 4).
- **Garments** name up to three people today: who sewed it, who drew the pattern, and who drew the knit. Each gets a signature.
- **A space suit** has six plates, one for each part.
- **A repair** adds a line. It doesn't take the first one away.
- **Unraveled or taken apart**, the plate is gone with the piece.

A plate says who made something. It doesn't say whose it is now: that stays with the crate's label. If the node one day refuses to let a stranger write into a crate (Slice 6 of the [keyed-identity plan](keyed-identity-contacts-plan.md)), an NFT for a rare piece can be looked at again.

## 5. Modules: the deed as an NFT

### 5.1 When it helps

The signed deed already stops anybody else from taking a module. An NFT adds four things: a sale for coins to somebody who is a stranger or not there; an end to the quarrel when an owner signed one module over to two players; the same for modules from before deeds, whose id says nothing of their maker; and a buyer who doesn't play. Without one of those a player needs none. So it is **always the owner's choice, and a module without one works as it does today.**

### 5.2 How it works

1. The owner signs a line of a new kind, `nft`, with the NFT's id, the network, and the line before it. Nobody else can put an NFT of their own in its place.
2. Their node makes the NFT, with a mark that names that line. **The line counts only once the chain has the mark.** If the transaction never lands, nothing has changed.
3. From then on the module is whose the NFT is. Whoever has it signs that with the key they play under and with their wallet, as shareholders do (`proof.rs`, with a sentence of its own).
4. Six blocks deep is settled (`PAID_BLOCKS`). Until then, and while a player's node can't read the chain, the game goes by the last owner it knew and says so.
5. **The way back:** the holder sends the NFT to the address that nobody has the key to, with a mark that names the next signed line. The module then goes on by signatures alone.

Only an NFT at an ordinary wallet address counts. In anything else (a vault, a lock, a contract) nobody can sign for it, and the game says that it can't tell until it is moved back.

**This replaces the "authority head"** of [chia-authority-architecture.md](chia-authority-architecture.md) §3: a signed record with the owner, the co-hosts and a number that only goes up. Who may build is in signed changes now, which start from the deed's owner. The order of owners is in the deed's chain of lines, and then on Chia. With no head there is nothing to replay and no number to keep.

### 5.3 What goes along, and what doesn't

| Goes with the module | Stays whose it is |
|---|---|
| The hull, its tanks, panels and engines, and what is in the tanks | Crates, piles of fabric, racks' contents that are somebody's, gas cans |
| Furniture and machines that are unpacked, the airlock hatch | Books on a shelf, posters on the walls |
| The bookshelf, the trunk and the desk computer themselves | Suit parts on a stand, garments on a bench, what is in a drawer |
| Doors and the modules they lead to, as far as the next one's owner lets them | A hose: whoever may edit one of the two modules, or fitted it, can take it off |

The buyer sees both lists before they pay, with what is in there at that moment.

- **A company's module gets no NFT.** Its book says whose it is, and the company's shares are what is traded. To give a module that has an NFT to a company, take the way back first.
- **Robots take a module apart** only after the way back. `disassembly.ts` refuses a deed that it can't read already.
- **A module built by hand** ([#628](https://github.com/Bella-Addormentata/StarStationFurlong/pull/628)) can have a plate that names its builders (§4). That changes nothing about its deed.

### 5.4 What is in the way of selling one for coins

- **The seller keeps the key.** Whoever has a module's key can enter it, no code changes the key of a module, and a new module's id is worked out from that key (`roomSalt`). That is so for gifts today. Nobody should pay for a module that its seller can still walk into. It takes either a way to change the key, with a deed line that says so, or a node that turns people away by the deed.
- **The node stops no write** (TODO, "Off-chain ownership root", part 1). Other games put things right, which is enough among friends and thin for a sale.
- **A deed in a wallet can be sold by mistake**, also from another wallet. It may be somebody's home. The game warns before it makes one, and says so when a module's owner has changed without it.
- **Whoever loses their 24 words loses the module.** Today it takes the player's backup. The game has to ask for the words to be saved first, as it does for the wallet.

## 6. Selling

- **With Chia offers, as for shares.** `chia_offer/form.rs` knows coins and units. It gets a third thing: exactly one NFT for test coins, read as strictly as the rest. An NFT isn't sold in parts.
- **On the MARKET app** as a line of its own, with the picture. **SHOW OUTSIDE THE GAME** by Splash goes the same way, once the node reads such offers from there too: it keeps only those of units now.
- **A maker's share of later sales** is part of the NFT standard. This plan leaves it at nothing to begin with (§9).
- **The game itself never takes a cut**, and never asks players for coins. FBNeo's licence rules out commercial use and asking for donations. That also belongs in the check before real coins (§8).
- **Copies are for goods.** Rolls, yarn, books, posters and paper can't be sold on the MARKET yet. An artist would sell copies for ore and one original for coins, so that gap is worth closing alongside step 4. It needs no Chia.

## 7. Privacy, and no websites

- **Registering ties a wallet to a design for good.** Everybody who has a copy then knows one of its maker's wallets, and by that what it did. The game says so before, as it does for shares. [ChiaLanePrivacy.md](../docs/TDD/ChiaLanePrivacy.md) gets its rows in the same pull request.
- **A poster can have a photo on it**, with other players in it. What is on Chia can't be taken back. So a poster's picture goes there only if the player says yes to that question, and otherwise only its hash.
- **A module's NFT says nothing about the module:** no name, no place, no doors, no keys. A list of all deeds must not become a map (appendix).
- **Each module's NFT lies at an address of its own**, as each room's sales do (`chia_pay.rs`). That it was paid for from the same wallet can still be seen.
- **No website anywhere.** No link in the NFT, no gateway, no picture host. Splash stays what it is: a program that the player may run themselves.

## 8. The steps

Each is a pull request or a few, and can be merged without the next. On the test network until step 7. Steps 5 and 6 need step 2, and don't wait for 3 and 4.

| Step | What | Done when |
|---|---|---|
| **1. True names and signatures** (no Chia) | New `works.ts`: work id, the maker's line, checking it. Longer names in `rollKinds.ts` and `bookKinds.ts`. KNIT-CAD, SEW-CAD and TYPE sign what is saved or printed. Plates on pieces (§4). Panels say what is signed. | The two knits of §3.2 get two names. A drawing with somebody else's name on it shows as unsigned. Rolls and books from before are still there, in packs, piles, shelves and frames. |
| **2. NFTs in the node** | New `chia_nfts.rs`: make one with its mark, look one up by work id or by deed line, follow it to who has it, hand it on. Refused on real coins (`MAINNET_NO_NFTS`). | It passes on the test chain with every way to cheat that comes to mind. One is made on testnet11, and looked at in Sage and MintGarden. |
| **3. REGISTER, ORIGINALS and the frame** | The question, the page, the frame, the words on a copy's panel. Rows in the privacy document. | Two players on two computers: one registers a knit, the other sees on a roll of it whose it is, and sees that change after it is given away. |
| **4. Selling originals** | One NFT for test coins in `form.rs`, a line on the MARKET, Splash. Beside it: rolls, yarn, books and paper on the MARKET for goods. | A sale with the seller's game closed. Two buyers at once: one has it, the other paid nothing. |
| **5. The deed of a module** | The `nft` line and the way back in `roomDeed.ts`, what the game remembers in `roomDeedDoc.ts`, and the chain's answer, kept as `companyChain.ts` does. | Games that hear things in any order agree whose it is. A transaction that never lands changes nothing. An NFT somebody else made for your module counts for nothing. |
| **6. Selling modules** | The key problem of §5.4 solved first. Then the two lists of §5.3, and the offer. | After a sale the seller can't get in without being let in, and the buyer has what the list said. |
| **7. Real coins** | See below. | The owner's word. |

**Before real coins**, in this order: offers and payments have been switched on there for themselves; a review of the code by somebody else; a look at what selling means for the licences of the emulator cores and for the law; the 24-words window tried on Windows and macOS, which is still owed; one NFT made and handed on with small change. What was made on the test network stays there.

**Everybody needs the same version** for steps 1 and 5: an earlier game doesn't know the longer names, and says of a module with the new line that it can't tell whose it is.

## 9. For the owner to decide

Each has what this plan goes by until he says otherwise.

1. **Designs first, or modules first?** Designs first. The September plan had modules first.
2. **Which designs?** Knits, garment patterns and posters. Newspapers and recipe books if somebody misses them.
3. **Is the drawing itself written on Chia, or only its hash?** The drawing, for about 0.00012 XCH more. For a poster with a picture the player is asked.
4. **Does a maker get a share when somebody sells their original on?** Not at first. It can only be set as the original is made.
5. **Numbered copies, such as 3 of 10?** Not at first. Each of ten costs about three quarters of what a single one does.
6. **What is an original called on the screen?** ORIGINAL, and REGISTER for making one.

## 10. What became of the September plan

| September | Now |
|---|---|
| §1, no chain code, no signed owner, items owned by nobody | Out of date. See §1. |
| §2, §3: one NFT for each module, for and against | Stands, as the owner's choice for each module. The fee is no longer nothing. |
| §2's warning and §6 item 6: the check of a "head" can't be done, for two of three proposed contracts never | Settled by dropping the head (§5.2). Companies went another way than the contract that was proposed for them, and a module's wallet was never built. The TODO item on it can be closed once the owner agrees to this plan. |
| §4, conditions 1 and 2: keys and checks are in the node, never in the browser | Stands. |
| §4, condition 5: a deed of the test network means nothing on the real one | Stands. The line names its network, and the marks are filed by it. |
| §4, condition 6: a room can't be the one to say which NFT is its deed | Settled by the signed deed: the owner signs which one it is. |
| §4, condition 7: the highest number wins, and who remembers it | Gone with the head. |
| §5: things in a room | Replaced by §2 to §4. Its "artifacts", of which there were none yet, are the designs. Its rule that only what strangers must agree on gets a coin is kept. |
| §7, slices S1 to S6 | S1 (signed records) and S6 (a trunk that everybody shares, and things that change hands) are built, in other forms. S2 to S4 are steps 2, 5 and 6 here. S5, a list of all modules, is not part of this. |
| §8: station maps and fog of war | Kept in the appendix. |

## Appendix. Maps and fog of war

The owner's rule of [2026‑09‑09](https://github.com/Bella-Addormentata/StarStationFurlong/pull/140#issuecomment-5594286852), which any NFT of a module has to respect:

- **A station is discovered as a whole.** Whoever is in it or near it sees its entire atlas, also the modules that they have not been in. How near that is has still to be settled. That a computer can be reached is no proof of being near.
- **A map is the other way to discover one.** It shows the station as it was when the map was made, and the atlas is filled in before arrival. What was read stays known after the map is gone. A sheet out of the PRINTER could carry one now, as posters and newspapers do. "Blueprints" are among the ideas for it.
- **A map holds no keys.** The atlas on a player's own computer has the ways in (`seed`, `targetSeed` in `stationAtlas.ts`), so a copy of that would be a key ring. A map takes only what the shared atlas may show: layout is public, admission is not. The same filter has to run as a map is **read**, or a changed one could bring things in.
- **Carrying a map of station B into station A** must not tell everybody in A about B.
- **Nothing on Chia may give stations away.** No place, no layout and no key in an NFT or beside it. That deeds exist and change hands can be seen. Where the modules are can't.
