# REVIEW: the mainnet rehearsal that stood in for the P8 sign-off review

**Date:** 2026-12-23 (UTC) · **Status:** passed, every check of the run · **Record for:** [ChiaLanePrivacy §10](../../docs/TDD/ChiaLanePrivacy.md#10-the-sign-off-review), "Stage 5 without it"

> **What this is.** On 2026-12-22 Dorkmo chose to move the release builds to Chia mainnet after one rehearsal on mainnet, in place of the sign-off review. That review's first half could no longer run: since Chia's fork of testnet11 and its minimum fee, nobody could get test coins into the lobby dish there. This is the record of the rehearsal: what ran, what was written, and how what the chain shows was held against §10's table. It is not the sign-off review. §4 lists what a run this short cannot show, and the review is still owed on mainnet across an edition change.

## 1. What ran

- **The run.** [Actions run 51202933149](https://github.com/Bella-Addormentata/StarStationFurlong/actions/runs/51202933149), attempt 2, on the branch `claude/mainnet-rehearsal` at `fe7e1a39`: the tree of [#509](https://github.com/Bella-Addormentata/StarStationFurlong/pull/509) and [#510](https://github.com/Bella-Addormentata/StarStationFurlong/pull/510) plus the rehearsal's own files (`spikes/mainnet-rehearsal/`, `.github/workflows/mainnet-rehearsal.yml`, `chain_tests/rehearsal.rs`). That branch is never merged. A push to it only reads. Five such runs came before this one: the first stopped at the host's page (a fault of the drill script, mended on the branch), the other four passed every check, and none took anything from the dish. The attempt that writes is a re-run that only the owner's account starts, and Dorkmo started it on 2026-12-23 at 02:21 UTC. Its script ran from 02:24:14 to 02:51:51.
- **Two throwaway nodes, A and B,** on one GitHub runner (Linux). Each is the node built with the release's feature set (`--features chia-publish,torrent,house-fold,chia-mainnet`; a debug build, where the release's is optimized) and was started as the desktop app starts its node: the app's channel on its pipes, no network named. Each made a new SSF wallet through that channel, as CREATE does in the app. Neither wallet ever held a coin, and nobody read their 24 words.
- **The direct path between them was closed** (the runner's firewall dropped both game ports), so that B's dial to A had to fail and end in a knock through the chain, as between two computers behind routers.
- **The steps.** A's page made a private room and an invite with A's contact card. LIST ME on for A: its listing was written and read back. LIST ME on for B, and B's page opened the invite: B's dial failed, B found A's listing by the card, wrote a knock on A and its own listing, and read both back; A read the knock. Then LIST ME off for both. The script would have turned it off at six writes, or 90 minutes after the first switch.
- **How it was read.** Every check in §3 is by the word of two full nodes that agree (`Trust::Agreed`), over the light wallet protocol the game itself uses. No explorer and no website was asked.

## 2. What was written

Three writes in edition 302, each from a key of its own. Addresses, hints and dish coins are named by their first 8 hex digits.

| Write | Block | The key's address | Hint | Memos | Paid by |
|---|---|---|---|---|---|
| A's listing | 9,751,339 | `79ff2e40` | `c8bca9c1` | 32 and 360 bytes | dish coin `329a7942`: 1 mojo to the key, 200,000,000 mojos to the farmer |
| B's knock on A | 9,751,376 | `111c4755` | `d60ced7d` | 32 and 392 bytes | dish coin `cffd541e`: the same |
| B's listing | 9,751,421 | `4a1d56c3` | `092e94c3` | 32 and 360 bytes | dish coin `2b965750`: the same |

**The dish.** One coin of 9,799,999,999 mojos before (48 writes), one of 9,199,999,996 after (45 writes): three claims of 200,000,001 mojos each, 0.0006 XCH and 3 mojos in all. Each claim left its remainder in one coin, which paid the next. No claim at the dish during the run came from anybody else. Its one earlier claim is the test write of 2026-12-22 in block 9,749,737.

**How long it took** (UTC, 2026-12-23).

| Time | What |
|---|---|
| 02:25:04 | LIST ME on for A. |
| 02:25:44 | A's listing went out, with 1 public address. |
| 02:26:45 | A read it back at height 9,751,339. At 02:33:59 it stood 32 blocks deep. |
| 02:26:54 | LIST ME on for B. B's page opened the invite at 02:26:57, and B's node dialed A. |
| 02:27:34 | B's watcher read A's listing by A's card. |
| 02:27:41 | B's listing was due, and waited: the dish's one coin serves one write in 32 blocks. |
| 02:31:29 | B's eighth dial failed. Its look by A's contact key found the listing, and it held the dial for 180 s at the address in it. |
| 02:34:29 | That failed too, and a knock was queued. It went out at 02:34:42. |
| 02:35:44 | B read its knock back at height 9,751,376, 37 blocks after A's claim. |
| 02:40:48 | A read the knock at its look at height 9,751,392 and set its dials: 13 min 51 s after B opened the invite. |
| 02:48:47 | B's listing went out, in its turn behind the knock. B read it back at 02:50:49, at height 9,751,421: 45 blocks after its knock, inside the 32 to 64 that two keys of one node keep between them. |
| 02:50:53 | LIST ME off for both. Three writes had been pushed. |
| 02:50:57 | With the path opened by hand, B's page was in A's room. |

The dials the knock set on both sides ran into the closed path, as they had to. The link at 02:50:57 is a note about the pages, not something the knock showed.

## 3. The checks, against §10's table

| # | Result | What the run showed |
|---|---|---|
| 1 | pass | A's and B's money addresses hold 0 coins: none with a memo, none from or to a burner or the dish. |
| 2 | pass | Each of the three addresses holds one gift, the child of a lobby dish coin and spent, and one written coin, the child of that gift, 1 mojo and unspent. No coin there was paid by anybody else. |
| 3 | pass | Each write is one claim of one dish coin and the spend of its gift in the same block, to one 1-mojo coin at the same address with a 32-byte hint and a body of 360 or 392 bytes. The farmers got exactly 200,000,000 mojos each time. Both spends name an end block, the same one: 9,751,392, 9,751,429 and 9,751,474. The dish's remainder came back in one coin each time. |
| 4 (one edition) | pass | The three writes come from three addresses, each with a dish coin and a gift of its own. None is a money address or the dish, and no coin at one is the child of a coin at another. P(e) against P(e+1) was not shown (§4). |
| 5 | pass, in part | The three writes carry three different hints. Each listing's hint is the one its contact key gives on mainnet for edition 302, one coin sits under each, and nothing sits under the hint testnet11 would use for the same key and edition. Not looked up: a v1 hint for the room, and the test hooks' hints. |
| 6 | pass | Neither node's id (as text, in capitals, as bytes) nor any of the 3 addresses each node knew of its own (as text, as bytes) is in a body or in a burner's spend: 18 strings held against all of them. |
| 7 | pass | The three claims at the dish since the run began each pay a burner of A or B, none a money address, and all are at the lobby dish. |
| 9 | pass | With each node's card, its listing opens: one listing this edition or last, its node id, and 1 address, public. The line of parents of each listing's coin is 2 burner coins, then dish coins, then the coin that paid the dish, none of them at a money address of A or B. |
| 8, 10, 11 | not run | §4. |
| 12 | not done | The run's log names the reads each node made (its own writes read back, the watcher's read of the other's listing, the look by contact key), each line cut short. They were not written down against §3. |
| 13 | note | Nothing in these reads is outside what §6 describes: three 1-mojo coins at three addresses, each paid by a claim of the lobby dish, each with a 32-byte hint and a sealed body. An explorer's view by hand was not part of the run. |

## 4. What it did not show

- **Anything that takes a second edition:** row 4's P(e) against P(e+1), and row 8 (the slot in an edition's first day). Both nodes were newcomers, which write at once.
- **Row 10 and row 11:** no Sage on a node's 24 words, and no packet capture of a run with Chia off (`tests/strict_lane.rs` covers part of row 11 in CI).
- **The beacon.** None was lit, so none was written or read. No beacon's write has been held against a real chain yet.
- **The desktop app itself.** The nodes were started as the app starts them, but no app window ran: CREATE, the backup window with the 24 words, and LIST ME's CONFIRM in the SpacePhone are still owed by hand on Windows, macOS and Linux.
- **A link made by the knock.** The path stayed closed until LIST ME was off, so the two dials the knock sets had nothing to meet on.
- **More than two nodes, a router, a busy dish:** one runner, one dish coin, nobody else writing.
- **The explorer's view** that §10 asks for by hand.

## 5. Seen on the way

- **One coin, one write in 32 blocks.** B's listing was due at 02:27:41 and went out 21 minutes later, behind A's claim, B's own knock and the wait between two keys of one node. With one coin in the dish every player waits in the same line. Several coins in the dish are several lines.
- **The knock went out before the knocker's own listing.** The listing was on its five-minute retry when the dish's coin came free, and the knock took it. Either order holds against the table.
- **In one of the read-only runs** (run 51196544357) one mainnet full node answered a listing asked from amount 0 with nothing, in a look that could not read the age of the newest transaction block either. The same node answered the two listings asked from the dish's price up correctly. Over the five read-only runs 23 connections answered the filtered listings as asked, every one of them. Reads that move money need two full nodes that agree; a read through one full node (the dial's look for a listing, the watcher's) could miss a record that way.
