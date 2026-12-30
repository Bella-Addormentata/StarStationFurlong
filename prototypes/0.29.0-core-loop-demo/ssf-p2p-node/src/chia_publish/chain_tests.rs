//! The writers and readers on main, end to end on the mock chain (stage 4
//! design §12, §13 rows 8 and 9, §14 (5)): each write is built by the
//! builder the writers use, pushed through the wallet lease, carried by the
//! real lane to two mock full nodes that answer from one model, and read
//! back by the resolver's own readers. The lease is reconciled at instants
//! the test moves forward by twice its grace, so nothing waits on the wall
//! clock. A write's standing is judged by [`write_standing_on`], the lookup
//! behind the knock and beacon verdicts, on the test's lease and network.
//!
//! The lease's three entry points that take a payer (stage 4 design §4.4)
//! are named in one helper each ([`push_for`], [`park_for`], [`restore`]),
//! so a change to their signatures changes those three bodies and nothing
//! else.
//!
//! A burner's write goes through the burner writer's own seam,
//! `claim_write::burner_write_with`, on the test's lease, gift fuse,
//! network, chain, clock and seeded random source ([`Setup::burner_write`]),
//! under the gift rules of §5.2 and the failures of §10: a claim and write
//! built as one bundle lands and is read through its ephemeral parent
//! (`a_claim_and_write_lands_and_the_resolver_opens_the_record_through_the_ephemeral_parent`),
//! is built again from another dish coin when a reorganization gives its
//! coin to another claimer
//! (`a_reorg_that_gives_the_dish_coin_to_another_claimer_has_the_write_built_again_from_another_coin`),
//! and waits out a full mempool with nothing added to its fee
//! (`a_full_mempool_holds_a_claim_and_write_and_it_lands_as_built_once_cleared`).
//! Every later write claims a gift of its own, and the coins the earlier ones
//! left stay unspent
//! (`a_burner_claims_a_gift_of_its_own_for_every_write_and_spends_none_of_its_older_coins`).
//! One no farmer takes runs out, which frees its dish coin and its key, and
//! is written again
//! (`a_write_no_farmer_takes_runs_out_and_frees_its_dish_coin_and_its_key_and_is_written_again`).
//!
//! The mock chain's farmers ask the fee that real ones ask by default
//! ([`FARMERS_ASK`]), so no test shows a write landing that would be left out
//! of every block. A spend that pays nothing, as versions up to v0.56.0 made
//! them ([`older_rewrite`]) and as a holder of a burner's key may still
//! ([`spent_elsewhere`]), lands only where a test puts it in a block itself.
//!
//! No writer of the node pays from the SSF wallet (stage 4 design §13 row
//! 12). A version before that row did, on a test network, and a station
//! that moved to this one in the middle of an era still has such a write on
//! its lease, in its marks or its knock book, and on the chain. So the
//! tests keep that version's writer for themselves ([`older_build_write`];
//! [`Setup::money_listing`], [`Setup::money_knock`],
//! [`Setup::money_beacon`]), and the rules that tell the wallet's write
//! from a burner's are shown against what it leaves: a listing it wrote
//! names the wallet as its payer and the lease holds it for that wallet
//! alone
//! (`a_money_presence_write_files_the_wallet_as_its_payer_and_the_lease_holds_it_for_the_wallet`).
//!
//! The Phone Book listing written from the wallet's listing burner P(e), as
//! the heartbeat writes it, goes through its own seam,
//! [`publish_node_presence_with`], on the test's lease, gift fuse, network,
//! chain, clock and seeded random source ([`Setup::listing`]). It lands and
//! is read back (`a_burner_listing_lands_and_the_resolver_reads_it`), is
//! rewritten with P(e)'s next gift and written from P(e+1) once the era turns
//! (`a_rewrite_claims_the_listing_burners_next_gift_and_the_next_era_writes_from_the_next_burner`),
//! waits out a dry dish and is written again after a lost race or a full
//! mempool (`a_burner_listing_that_finds_no_dish_coin_ready_waits_and_is_written_once_one_is_ready`,
//! `a_burner_listing_that_loses_the_race_for_its_dish_coin_is_written_again_from_another_coin`,
//! `a_burner_listing_refused_by_a_full_mempool_reads_as_the_chain_busy_and_lands_once_cleared`),
//! holds its era's first write while a spend the SSF wallet pays for is in
//! flight (`a_burner_listings_first_write_waits_while_a_spend_of_the_ssf_wallet_is_in_flight_and_goes_out_once_it_lands`),
//! and refuses a root of another network
//! (`a_listing_on_a_root_of_another_network_is_refused_and_sends_nothing`).
//! The hint rule (§8.3) holds the listing burner's write under an era's hint
//! that another payer wrote under, judged by the listing's step on the mark
//! the older version's write files and its reader confirms
//! (`a_burner_rewrite_after_a_money_paid_listing_of_this_era_is_held_by_the_hint_rule`),
//! and on a mark a restart lost, filed again from the write the lease
//! still holds under the hint ([`lost_listing_mark`]); the listing burner's
//! own write is left to the burner's rules
//! (`a_listing_the_ssf_wallet_wrote_before_a_restart_that_lost_its_mark_is_filed_again_and_holds_the_burner`,
//! `a_listing_from_the_burner_whose_mark_a_restart_lost_is_left_to_the_burners_rules_and_is_filed_again_only_for_another_key`).
//! The other wait and refusal words the listing gives are pinned beside
//! [`listing_failure_words`]; the tests here show that the words for each
//! failure the chain gives name no burner's puzzle hash or address.
//!
//! Another copy of this station (§10, "Burner spent elsewhere": a cloned
//! data folder, [`cloned_folder`]) shares the listing burner P(e), and a
//! spend of P(e)'s that the lease never parked is that copy's. The
//! listing's writer stops for such a coin before it claims, parks or sends
//! anything (`claim_write::ForeignSpend`, [`stopped`]), the heartbeat
//! counts it on the pause by that coin ([`listing_not_written`],
//! [`ForeignPause`]), which holds the listing and the knocks
//! ([`listing_due`], [`knock_arm_open`], [`paused_now`]), and each coin is
//! told of once. What the copy spends while the two hours run is the same
//! time: when they end the lease's watch starts afresh ([`renew_watch`]),
//! and only a spend the copy makes after our next write is a second time,
//! which holds until the next era
//! (`a_spend_of_our_burner_the_lease_never_parked_pauses_listing_for_two_hours`).
//! A rewrite a version up to v0.56.0 made, which loses its coin to the
//! copy's rewrite of the same coin, is told by the listing's verdict instead
//! ([`listing_verdict`]), by the lease's record of that write's one spend, and
//! is counted once, what the copy writes during the two hours with it
//! (`an_older_versions_rewrite_that_loses_its_coin_to_the_other_copys_reads_dead_to_another_copy_and_is_counted_once`).
//! A write every node refuses because the copy's claim of the same dish coin
//! landed first leaves no record of the gift, so the next write stops for it
//! (`a_write_refused_as_the_other_copys_claim_of_its_dish_coin_lands_leaves_no_record_of_the_gift_so_the_next_write_stops_for_it`).
//! A lease that kept no records adopts what its key spent at its first
//! look, and a coin swept elsewhere is told once and then written past
//! (`a_lease_that_kept_no_records_adopts_what_its_key_spent_and_a_coin_swept_elsewhere_is_told_and_then_written_past`).
//! A listing of the key's coins cut short is neither compared nor adopted
//! (`a_listing_of_the_keys_coins_cut_short_is_neither_compared_nor_adopted_and_the_spend_is_told_once_it_is_whole`).
//! The beacon's key and a knock's are shared by twins on the same words
//! (§3.3), so a spend of theirs by another holder raises no pause: the
//! clone tests of each stand as they were.
//!
//! A knock written from its own burner key K(h), as the heartbeat writes
//! it, goes through the knock's own seam,
//! [`publish_knock_with`], on the test's lease, gift fuse, network, chain,
//! clock and seeded random source ([`Setup::knock`]). It opens for the host
//! alone (`a_knock_from_its_own_burner_opens_for_the_host_only`). K(h)
//! writes once (§4.1, the knock row): a key that wrote reads as already
//! knocked (`claim_write::AlreadyKnocked`), which the knock arm drops with
//! one line and no attempt used ([`knock_not_written`], [`knock_arm`]),
//! whether its spend was restored after a restart, has landed or settled,
//! or the lease's file is lost
//! (`a_knock_key_still_in_flight_after_a_restart_only_waits_and_once_its_knock_landed_is_never_written_again`),
//! and whether a clone spent its coin
//! (`a_knock_whose_coin_a_clone_spent_elsewhere_is_already_knocked_on_any_lease_and_never_funded_again`).
//! Only a coin the key spent counts, so a stray or a claim a peer lifted out
//! of our bundle does not end a knock
//! (`a_coin_others_put_at_a_knock_key_neither_stops_its_knock_nor_is_spent_and_only_a_coin_the_key_spent_means_already_knocked`).
//! Two hosts take two burners
//! (`two_knocks_to_two_hosts_in_one_era_come_from_two_burners_with_two_gifts`),
//! even when their cards name one contact key and so share the inbox hint,
//! since a knock's key is bound to its host's node id ([`knock_burner`])
//! (`two_hosts_whose_cards_share_a_contact_key_each_get_a_knock_from_a_burner_of_its_own`),
//! as do a knock and the listing, of which only the listing's first write
//! waits on the SSF wallet
//! (`a_knock_and_the_listing_of_one_node_in_one_era_come_from_two_burners_and_only_the_listings_first_write_waits_on_the_ssf_wallet`).
//! A dry dish, a blown fuse and a full mempool are waits, with no attempt used
//! (`a_knock_with_no_dish_coin_ready_waits_without_an_attempt_and_goes_out_once_one_is`,
//! `a_knock_the_blown_fuse_holds_waits_without_an_attempt_and_goes_out_from_the_next_eras_key`,
//! `a_knock_refused_by_a_full_mempool_waits_without_an_attempt_and_lands_as_built_once_cleared`);
//! a lost race and a root of another network each use one
//! (`a_knock_that_loses_its_dish_coin_to_a_strangers_claim_uses_an_attempt_and_goes_out_from_the_next_coin`,
//! `a_knock_with_a_burner_root_of_another_network_is_refused_and_writes_nothing`);
//! and a knock withdrawn at spend time is dropped
//! (`a_knock_withdrawn_at_spend_time_sends_nothing_and_its_dish_coin_goes_to_the_next_knock`).
//! A reorganization of a landed knock has the lease push it again, or has
//! it written again from another dish coin by the same key
//! (`a_reorg_that_drops_a_landed_knock_has_its_saved_bundle_pushed_again_while_the_next_knock_waits`,
//! `a_reorg_that_gives_a_knocks_dish_coin_to_a_stranger_has_it_written_again_from_another_coin_by_the_same_key`).
//! The knock arm's step from a request to its write, which the heartbeat
//! runs on the process's lease ([`knock_on_path`], [`Setup::arm_knock`]),
//! writes from K(h) and says so
//! (`the_knock_arms_step_writes_from_its_own_burner_key_and_says_so`).
//! A knock whose entry a restart lost is filed again by that step from the
//! write the lease still holds under its hint ([`lost_knock_entry`]), so a
//! burner never writes under a hint beside an older version's knock the SSF
//! wallet paid for (§8.3)
//! (`a_knock_whose_entry_a_restart_lost_is_filed_again_from_the_write_the_lease_holds_under_its_hint`),
//! and under a hint two hosts share it is filed for its own host alone,
//! found behind the other host's newer knock
//! (`a_knock_whose_entry_a_restart_lost_is_not_filed_as_another_hosts_under_a_shared_contact_key_and_is_filed_again_as_its_own`).
//! The beacon is written from its own key B, the key an older version
//! called the beacon wallet's ([`beacon_wallet_key`], `MoneyKey::beacon`),
//! by the beacon arm's step ([`beacon_on_path`], [`Setup::arm_beacon`])
//! through the beacon's own seam ([`publish_beacon_with`],
//! [`Setup::beacon`]). B's first write claims a gift at B's unchanged
//! address, and a newcomer reads it back as this node's beacon
//! (`a_burner_beacons_first_write_claims_a_gift_at_bs_unchanged_address_and_is_read_back_as_this_nodes_beacon`).
//! The next era's claims a gift of its own, and is never written from a coin
//! B holds
//! (`the_next_eras_burner_beacon_claims_a_gift_of_its_own_and_spends_none_of_bs_older_coins`).
//! A beacon B paid for as a wallet in an older version, still in flight,
//! holds this version's
//! (`a_money_beacon_of_bs_still_in_flight_holds_the_burner_beacon_until_it_settles`),
//! as a spend of B's own.
//! The beacon guard refuses the beacon while the other network's beacon
//! mark in the same folder is fresh, asks the chain nothing and leaves that
//! file as it was
//! (`a_fresh_beacon_mark_of_the_other_network_in_this_folder_refuses_the_beacon_asks_the_chain_nothing_and_leaves_the_file_as_it_was`).
//! The burner beacon's waits and refusals are the burner writer's: no dish
//! coin ready
//! (`a_burner_beacon_with_no_dish_coin_ready_waits_names_no_key_and_goes_out_once_one_is`),
//! a lost race for one
//! (`a_burner_beacon_that_loses_the_race_for_its_dish_coin_is_written_again_from_another_coin`),
//! a full mempool
//! (`a_burner_beacon_refused_by_a_full_mempool_waits_and_lands_as_built_once_cleared`)
//! and a blown fuse
//! (`a_burner_beacon_the_blown_fuse_holds_waits_claims_nothing_and_is_funded_in_the_next_era`).
//! A beacon whose mark a restart lost is held while it is in flight and then
//! written once more
//! (`a_burner_beacon_whose_mark_a_restart_lost_is_held_while_in_flight_and_then_written_once_more`).
//! A clone's beacon from B does not stop ours
//! (`a_clones_beacon_from_b_does_not_stop_ours_and_a_newcomer_reads_the_newer`),
//! and a reorganization that gives a first beacon's dish coin to a stranger
//! has it written again from another coin, with one gift counted
//! (`a_reorg_that_gives_a_first_beacons_dish_coin_to_a_stranger_has_it_written_again_from_another_coin_with_one_gift_counted`).
//! The step refuses a burner root of another network
//! (`a_beacon_with_a_burner_root_of_another_network_is_refused_and_writes_nothing`).
//!
//! T4 (stage 4 design §4.3, §11 row 8) spaces the pushes of one node's
//! different payers: a burner's writer asks the lease before it reads its
//! key's coins, and waits (`claim_write::BurnerWait::Spaced`) while another
//! payer's spend is in flight, for at most [`SPACING_IN_FLIGHT_HOLD`], and
//! for 32 to 64 blocks after one landed. A listing, a knock and the beacon
//! of one node land at least 32 blocks apart, each at the block drawn for
//! it
//! (`a_listing_a_knock_and_the_beacon_of_one_node_land_at_least_32_blocks_apart_each_at_the_block_drawn_for_it`),
//! and a spaced knock and beacon wait in their arms' steps with no attempt
//! used
//! (`a_spaced_knock_and_beacon_wait_in_their_arms_with_no_attempt_used_and_go_out_at_the_blocks_drawn_for_them`).
//! A spend stuck in the mempools holds the other payers for 20 minutes and
//! no longer, and its own payer until it lands (§10)
//! (`a_spend_stuck_in_the_mempools_holds_the_other_payers_for_twenty_minutes_and_its_own_payer_until_it_lands`).
//! A restart holds a payer behind a restored spend and keeps the fewest
//! blocks from its landing
//! (`a_restart_holds_a_payer_behind_a_restored_spend_and_keeps_the_fewest_blocks_from_its_landing`).
//! A rewrite is not spaced from its own payer's last write, and a spend of
//! the SSF wallet's spaces a burner as any payer's does
//! (`a_rewrite_is_not_spaced_from_its_own_last_write_and_the_ssf_wallets_spend_spaces_a_burner_as_any_payers_does`).
//! A spend a block takes between the lease's coin listing and its liveness
//! question, which every node then refuses as a double spend, is read from
//! the chain again, kept settling, and spaces the next payer
//! (`a_spend_a_block_takes_between_the_leases_listing_and_its_liveness_question_still_spaces_the_next_payer`).
//! And a reorganization that takes the block a payer waits on holds the
//! payer behind the spend again and never brings its turn forward
//! (`a_reorganization_that_takes_the_block_a_payer_waits_on_holds_it_behind_the_spend_again_and_never_brings_its_turn_forward`).
//! The tests of the other rules keep T4 out of what they show: they start
//! past its hold on a spend in flight ([`Setup::past_the_hold`]) and let a
//! landing's turn pass before another payer writes ([`Setup::turn`]).
//!
//! No test here calls the node's own writers, which run on the
//! process-wide lease (`claim_write::burner_write`, [`publish_burner_presence`],
//! [`publish_knock`] and [`publish_beacon`]),
//! or the burner writer's fuse (`GIFT_FUSE`), and none reads the process's
//! network or environment, so they run alike whatever network CI names.
//!
//! The presence mark, the beacon mark and a knock entry file a write whole
//! (§4.4): its parent as their coin id, its parked input beside it and its
//! payer. A burner's write filed there is confirmed by the marks' own
//! readers on the test's lease and network, by g under the hint
//! (`a_burners_write_filed_in_its_mark_is_confirmed_by_its_gift_under_the_hint_and_so_is_its_rewrite`),
//! and dies with F
//! (`a_burners_write_whose_dish_coin_a_stranger_claimed_reads_dead_from_its_mark_once_settled_and_pending_for_ever_without_its_parked_input`).
//!
//! The sign-off review's audit (§11, `SSF_CHIA_AUDIT=1`) names the address
//! each writer's coin sits at, read off the chain after the write the
//! heartbeat's own seam made: the listing's
//! (`the_audits_line_for_an_eras_listing_key_names_the_address_that_eras_listing_coin_sits_at`),
//! a knock's, only once its key has written and once a run
//! (`the_audits_line_for_a_knock_names_its_key_only_once_the_key_has_written_and_once_a_run`),
//! and the beacon's, one address whichever version wrote it
//! (`the_audits_line_for_the_beacon_names_the_one_address_its_coin_sits_at_whichever_version_wrote_it`).
//!
//! The publisher's keys hold no wallet key on any network, and with the SSF
//! wallet holding a funded coin the knock's and the beacon's steps leave it
//! alone
//! (`the_knocks_and_the_beacons_steps_write_from_burner_keys_and_leave_the_ssf_wallets_funded_coin`).
//! The mainnet tests (§13 rows 10 and 11, §4.5 (6)) run on a mock chain of
//! mainnet's own ([`setup_on`]), which checks every signature against
//! mainnet's genesis: a mainnet beacon is written from B, funded by
//! mainnet's lobby dish and by no other network's
//! (`a_mainnet_beacon_is_written_from_b_with_no_wallet_key_and_funded_by_mainnets_own_lobby_dish_alone`),
//! the listing and a knock from keys of their own
//! (`a_mainnet_listing_and_knock_are_written_from_keys_of_their_own_and_funded_by_mainnets_own_lobby_dish`),
//! and a beacon the mempools dropped is sent again by a lease that knows its
//! wallet's payer
//! (`a_mainnet_beacon_the_mempools_dropped_is_sent_again_by_a_lease_that_knows_its_wallets_payer_and_lands`).
//! The beacon's push is dated for the other network's guard (§4.5 (7)) as
//! its writer's last step
//! (`a_beacons_push_is_dated_only_by_a_try_that_builds_a_bundle_and_a_date_that_cannot_be_saved_sends_nothing`),
//! and the date alone, with no mark saved, holds the other network's beacon
//! back in one data folder, in both directions
//! (`a_beacon_pushed_on_one_network_holds_the_other_networks_beacon_back_for_14_days_though_no_mark_of_it_was_saved`).
//!
//! The claim and write aggregated by hand stays, in
//! `an_ephemeral_coin_is_found_through_its_parent_by_every_lookup_the_resolver_makes`,
//! as the readers' own proof: it asks nothing of any writer.

use super::*;
use std::collections::VecDeque;
use std::sync::Arc;

use super::audit::{audit_of, AUDIT_ERAS_BACK};
use super::claim_write::{build_burner_bundle, burner_write_with, write_ends, AlreadyKnocked, BurnerBundle, BurnerWait, GiftFuse, MAX_GIFTS_PER_ERA};
use super::foreign_pause::{FOREIGN_PAUSE_SECS, PAUSED_NEXT_EDITION_WORDS, PAUSED_TWO_HOURS_WORDS};
use crate::chia_burner::{BurnerKey, BurnerRoot, MoneyKey};
use crate::chia_faucet::{claim_spend, claim_start, claim_to, dish_claim, FaucetCoin, FaucetParams, FEE_MOJOS, GAP_BLOCKS, GIFT_MOJOS, MAX_FAUCET_PAGES};
use crate::chia_knock::{KnockBook, SETTLED_DEPTH};
use crate::chia_peer::mock::chain::{MockChain, FAILED, FARMERS_ASK};
use crate::chia_peer::mock::MockNode;
use crate::chia_peer_lane::{Lane, PeerLane, Trust};
use crate::chia_resolve::{bundle_ends, child_under_hint, extract_ciphertext, memo_digest, read_beacons, read_ck, read_inbox, spent_heights, unix_now, HintChild, WriteStanding};
use chia_protocol::ProtocolMessageTypes;
use rand::{rngs::StdRng, SeedableRng};

const NET: crate::chia_network::ChiaNet = crate::chia_network::ChiaNet::Testnet11;

/// The contact key the presence writes are sealed under.
const CK: [u8; 32] = [21; 32];

/// The room every knock here is for, and its key.
const ROOM: &str = "r";
const ROOM_KEY: [u8; 32] = [23; 32];

/// What one claim takes out of a dish coin: the gift, and the fee the
/// farmers get for the whole bundle ([`FaucetParams::price`]).
const PRICE: u64 = GIFT_MOJOS + FEE_MOJOS;

/// A coin of a wallet's that pays the farmers for one memo spend and comes
/// back to it as 1,000 mojos.
const PURSE: u64 = PUBLISH_FEE + 1000;

/// The fee per unit of cost that fills the mempools where a test makes them
/// full ([`MockChain::set_full_of`]): more than any write of ours pays.
const FULL_OF: u128 = 100;

/// A chain, its two nodes, a lane on them at both trust levels, a wallet
/// lease with no file, the gift fuse a burner's writes count their gifts in
/// (stage 4 design §5.2), kept in memory alone, and the instant the lease is
/// next reconciled at. The chain is the test network's ([`setup`]) unless a
/// test asks for another's ([`setup_on`]); the lease is reconciled on the
/// chain's network. Its farmers ask the fee real ones ask by default
/// ([`FARMERS_ASK`]), so a write that pays too little never lands here.
struct Setup {
    net: crate::chia_network::ChiaNet,
    chain: MockChain,
    a: MockNode,
    b: MockNode,
    lane: Arc<Lane>,
    money: PeerLane,
    carrier: PeerLane,
    lease: WalletLease,
    fuse: std::sync::Mutex<GiftFuse>,
    clock: Instant,
}

async fn setup() -> Setup {
    setup_on(NET).await
}

/// [`setup`] on a chain of `net`'s: its genesis, so its nodes take only a
/// spend signed for `net`, and a lane that names `net` to them. The helpers
/// that name [`NET`] (the test wallets' keys, [`lobby`], [`Setup::arm_beacon`])
/// are the test network's still; a test on another network hands the steps
/// that network's own keys ([`Setup::arm_beacon_on`]).
async fn setup_on(net: crate::chia_network::ChiaNet) -> Setup {
    let chain = MockChain::new(net);
    chain.set_farmers_ask(FARMERS_ASK);
    let (a, b) = chain.pair().await;
    let lane = chain.lane(&a, &b);
    let money = PeerLane::new(lane.clone(), Trust::Agreed);
    let carrier = PeerLane::new(lane.clone(), Trust::Carrier);
    let fuse = std::sync::Mutex::new(GiftFuse::new());
    // LIST ME is on in these tests' world: every listing and knock here is
    // written on the switch's word, so the lease may send its saved bundle
    // again (`Resend::WhileListed`). A test of the switch turned off names
    // its own.
    let lease = WalletLease::new();
    lease.ask_list_me(|| true);
    Setup { net, chain, a, b, lane, money, carrier, lease, fuse, clock: Instant::now() }
}

/// [`push_for`] of a write the wallet key `payer` signs and pays for.
async fn push(lease: &WalletLease, money: &PeerLane, payer: &SecretKey, bundle: &SpendBundle, inputs: &[(Bytes32, u32)]) -> Result<(), PushError> {
    push_for(lease, money, Payer::of(payer), bundle, inputs).await
}

/// A write pushed as every writer pushes it ([`push_parked_with`]): its
/// inputs parked first, each with the height its coin was seen at, under
/// `payer`, who pays for it: the wallet key or the burner that signs it.
async fn push_for(lease: &WalletLease, money: &PeerLane, payer: Payer, bundle: &SpendBundle, inputs: &[(Bytes32, u32)]) -> Result<(), PushError> {
    push_parked_with(lease, money, payer, bundle.clone(), inputs.iter().copied()).await
}

/// [`park_for`] of a write the wallet key `payer` signs and pays for.
fn park(lease: &WalletLease, payer: &SecretKey, bundle: &SpendBundle, inputs: &[(Bytes32, u32)]) {
    park_for(lease, Payer::of(payer), bundle, inputs);
}

/// A write parked with its bundle under `payer`, as [`push_parked_with`]
/// parks it, whose push never left (a stop between the two): its parking,
/// which a test can hand back as a rejection would.
fn park_for(lease: &WalletLease, payer: Payer, bundle: &SpendBundle, inputs: &[(Bytes32, u32)]) -> Parking {
    lease.park_with_bundle(inputs.iter().copied(), bundle, payer).expect("the lease parks it")
}

/// The lease of the wallet `payer` is, restored from `path` as that wallet
/// loads.
fn restore(lease: &WalletLease, path: &std::path::Path, payer: &SecretKey) {
    lease.restore(path, Payer::of(payer));
}

/// A directory of the test's own, removed when it is dropped, a failed
/// assertion included.
struct Dir(std::path::PathBuf);

impl Dir {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ssf-mock-chain-{tag}-{}-{}", std::process::id(), rand::random::<u64>()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// The directory's path, so `&dir` is given where a path is asked for.
impl std::ops::Deref for Dir {
    type Target = std::path::Path;

    fn deref(&self) -> &std::path::Path {
        &self.0
    }
}

impl Setup {
    /// Twice the grace past the last reconciliation: every spend parked
    /// before it, or parked again by it, is due.
    fn later(&mut self) -> Instant {
        self.clock += RECONCILE_GRACE * 2;
        self.clock
    }

    /// A write of `payer`'s pushed through the test's lease ([`push`]).
    async fn push(&self, payer: &SecretKey, bundle: &SpendBundle, input: (Bytes32, u32)) -> Result<(), PushError> {
        push(&self.lease, &self.money, payer, bundle, &[input]).await
    }

    async fn reconcile(&mut self) {
        let at = self.later();
        self.lease.reconcile_at(self.net, &self.money, at).await;
    }

    /// The next step ([`Self::later`]) runs at `instant`. T4 counts a
    /// parked spend as in flight for [`SPACING_IN_FLIGHT_HOLD`] from its
    /// parking (stage 4 design §4.3), and a writer parks its spend at the
    /// wall clock's instant ([`push_parked_with`]), while the test's clock
    /// runs ahead of the wall clock by twice the grace for every step
    /// taken. A test that means a spend to have been in flight for so long
    /// sets the clock by the wall clock's reading around its push.
    fn next_at(&mut self, instant: Instant) {
        self.clock = instant - RECONCILE_GRACE * 2;
    }

    /// The test's clock set past T4's hold on a spend in flight
    /// ([`SPACING_IN_FLIGHT_HOLD`]): every spend parked so far has been in
    /// flight that long at the next step, and so has every spend parked
    /// after it, since a writer parks at the wall clock's instant
    /// ([`Self::next_at`]) and the test's clock now runs that far ahead of
    /// it. From here on no spend in flight spaces another payer's push;
    /// only a landing does, until its turn has passed ([`Self::turn`]). A
    /// test of anything but T4's hold starts with it, so that what it shows
    /// waiting waits on the rule it is about.
    fn past_the_hold(&mut self) {
        self.clock = self.clock.max(Instant::now()) + SPACING_IN_FLIGHT_HOLD;
    }

    /// The chain farmed up to `height`, if it is not there yet.
    async fn at_block(&self, height: u32) {
        if self.chain.peak() < height {
            self.chain.farm_to(height).await;
        }
    }

    /// The other payers' turn (T4, stage 4 design §4.3): the block that
    /// takes what is in the mempools and [`SPACING_MAX_BLOCKS`] more are
    /// farmed, and the lease is reconciled until every spend that landed
    /// has settled and gone, so nothing spaces the next payer's push: the
    /// longest a push waits behind another payer's. The peak it leaves.
    async fn turn(&mut self) -> u32 {
        self.chain.farm().await;
        let peak = self.chain.farm_blocks(SPACING_MAX_BLOCKS).await;
        self.reconcile().await;
        self.reconcile().await;
        peak
    }

    /// A write's standing as the knock and beacon verdicts take it: the
    /// lease reconciled once the grace has passed, then [`write_standing_on`],
    /// the lookup [`presence_standing`] and [`beacon_standing`] make on the
    /// process-wide lease, here on the test's. Its own reconciliation runs on
    /// the wall clock, less than the grace after any spend here was parked (a
    /// test takes seconds), so it asks about no parked spend, and judges the
    /// settling ones by the same chain again.
    /// The write spends one coin, `input`, to itself ([`WriteCoins::one`]),
    /// as the SSF wallet's do and as a burner's rewrite did up to v0.56.0. A
    /// burner's write is found by the gift g and parked as the dish coin F
    /// (`claim_write`'s builder, stage 4 design §4.4), and judged by both
    /// ([`Self::judge_split`]). Judged as a mark an older node saved
    /// is, with no memo digest: by its hint alone ([`Self::standing_with_memo`]
    /// for a mark this build saves).
    async fn standing(&mut self, hint: Bytes32, input: Bytes32, spend: u64) -> WriteStanding {
        self.judge(hint, WriteCoins::one(input), None, Some(spend)).await
    }

    /// [`Self::standing`] of a write whose mark keeps `memo`, the digest of
    /// the memo it carried ([`memo_of`]), as every mark this build saves
    /// does: its coin under the hint confirms it only if it carries that memo.
    async fn standing_with_memo(&mut self, hint: Bytes32, input: Bytes32, memo: Bytes32, spend: u64) -> WriteStanding {
        self.judge(hint, WriteCoins::one(input), Some(memo), Some(spend)).await
    }

    /// [`Self::standing_with_memo`] of a burner's write, by the two coins it
    /// is found and judged by (stage 4 design §4.4): the
    /// gift g its coin names as its parent, which the hint lookup asks
    /// about, and the dish coin F the lease parked, which the lease's word
    /// and the spent-height lookup ask about; for an older version's rewrite,
    /// its one coin as
    /// both. `spend` is the number the writer kept beside the write, if any.
    async fn judge_split(&mut self, hint: Bytes32, coins: WriteCoins, memo: Bytes32, spend: Option<u64>) -> WriteStanding {
        self.judge(hint, coins, Some(memo), spend).await
    }

    async fn judge(&mut self, hint: Bytes32, coins: WriteCoins, memo: Option<Bytes32>, spend: Option<u64>) -> WriteStanding {
        self.reconcile().await;
        let judged = write_standing_on(&self.lease, NET, &self.money, coins, hint, memo, spend, 0, "test").await;
        judged.expect("the chain answered").0
    }

    /// `key`'s write in `era` of what `body` makes under `hint`, through the
    /// burner writer's own seam ([`burner_write_with`]) on the test's lease,
    /// fuse, network and chain, at the next instant ([`Self::later`]), with
    /// the random source seeded by `seed`, so a test picks the same dish
    /// coin on every run. Its future is checked to be `Send`, as a spawned
    /// task needs it to be.
    async fn burner_write(
        &mut self,
        key: &BurnerKey,
        era: u64,
        hint: Bytes32,
        gate: Option<&tokio::sync::Mutex<()>>,
        body: impl FnOnce(Bytes32) -> Result<Vec<u8>> + Send,
        seed: u64,
    ) -> Result<MemoWrite> {
        let at = self.later();
        let mut rng = StdRng::seed_from_u64(seed);
        sendable(burner_write_with(&self.lease, &self.fuse, NET, &self.money, at, key, era, hint, gate, body, &mut rng, "test", None)).await
    }

    /// `node`'s listing for `era`, sealed under [`CK`] with `entries` and
    /// dated `now_unix`, paid for by the wallet key `payer` and written as a
    /// version before stage 4 PR 12 wrote it on a test network
    /// ([`older_build_write`]), on the test's lease and chain, at the next
    /// instant ([`Self::later`]): the listing a station that moved to burner
    /// keys in the middle of an era still has on its lease, in its mark and
    /// on the chain. No writer of this version makes one.
    async fn money_listing(&mut self, payer: &SecretKey, node: &iroh::SecretKey, era: u64, entries: &[AddrEntry], now_unix: u64) -> Result<(Bytes32, MemoWrite)> {
        let at = self.later();
        let (hint, sealed) = presence_memo(NET, node, &CK, era, entries, now_unix)?;
        let write = older_build_write(&self.lease, &self.money, at, payer, hint, None, move |_| Ok(sealed), Resend::WhileListed).await?;
        Ok((hint, write))
    }

    /// `node`'s listing for `era`, sealed under [`CK`] with `entries` and
    /// dated `now_unix`, written from the listing burner P(era) of the wallet
    /// key `wallet` by the listing's own seam
    /// ([`publish_node_presence_with`]) on the test's lease, fuse, network
    /// and chain, at the next instant ([`Self::later`]), with the random
    /// source seeded by `seed`: the write the heartbeat makes. The root is
    /// `wallet`'s on the test's network ([`root`]), and `wallet` is the SSF
    /// wallet whose spend in flight holds the era's first write, as the
    /// heartbeat names its own. Its future is checked to be `Send`, as the
    /// heartbeat's task needs it to be.
    async fn listing(&mut self, wallet: &SecretKey, node: &iroh::SecretKey, era: u64, entries: &[AddrEntry], now_unix: u64, seed: u64) -> Result<(Bytes32, MemoWrite)> {
        let at = self.later();
        let root = BurnerRoot::of(&MoneyKey::new(wallet.clone()), NET);
        let mut rng = StdRng::seed_from_u64(seed);
        let money = Payer::of(wallet);
        sendable(publish_node_presence_with(&self.lease, &self.fuse, NET, &self.money, at, &root, money, node, &CK, era, entries, now_unix, &mut rng)).await
    }

    /// `node`'s knock for `req` in `era`, written from K(h), the knock key of
    /// test wallet `wallet`'s root on the test's network ([`root`],
    /// [`knock_key`]), by the knock's own seam ([`publish_knock_with`]) on
    /// the test's lease, fuse, network and chain, at the next instant
    /// ([`Self::later`]), under a card gate of its own, with the room's word
    /// at spend time `leave` and the random source seeded by `seed`, and
    /// with test wallet `wallet`'s key as the SSF wallet's, beside whose
    /// writes under the hint K(h) does not write: the knock the heartbeat
    /// writes. It is dated now. Its future is checked to be `Send`, as the
    /// heartbeat's task needs it to be.
    async fn knock(
        &mut self,
        wallet: u8,
        node: &iroh::SecretKey,
        req: &KnockRequest,
        era: u64,
        leave: impl FnOnce() -> Result<Option<[u8; 32]>, Withdrawn> + Send,
        seed: u64,
    ) -> Result<(Bytes32, MemoWrite)> {
        let at = self.later();
        let (root, gate) = (root(wallet), tokio::sync::Mutex::new(()));
        let mut rng = StdRng::seed_from_u64(seed);
        let leave = move || leave().map(KnockCarry::from);
        sendable(publish_knock_with(&self.lease, &self.fuse, NET, &self.money, at, &root, Payer::of(&self::wallet(wallet)), None, node, &gate, leave, req, &ROOM_KEY, era, unix_now(), &mut rng)).await
    }

    /// `node`'s knock for `req` in `era`, paid for by the wallet key `payer`
    /// and written as a version before stage 4 PR 12 wrote it on a test
    /// network ([`older_build_write`]), on the test's lease and chain, at
    /// the next instant ([`Self::later`]), under a card gate of its own,
    /// with the room's word at spend time `leave`, dated now: the knock a
    /// station that moved to burner keys in the middle of an era still has
    /// on its lease, in its knock book and on the chain. No writer of this
    /// version makes one.
    async fn money_knock(
        &mut self,
        payer: &SecretKey,
        node: &iroh::SecretKey,
        req: &KnockRequest,
        era: u64,
        leave: impl FnOnce() -> Result<Option<[u8; 32]>, Withdrawn> + Send,
    ) -> Result<(Bytes32, MemoWrite)> {
        let at = self.later();
        let gate = tokio::sync::Mutex::new(());
        let hint = knock_hint(NET, req, &ROOM_KEY, era);
        let body = move |input: Bytes32| {
            let carry = leave().map(KnockCarry::from)?;
            knock_memo_with(NET, node, req, &ROOM_KEY, era, input, &carry, unix_now())
        };
        let write = older_build_write(&self.lease, &self.money, at, payer, hint, Some(&gate), body, Resend::WhileListed).await?;
        Ok((hint, write))
    }

    /// `node`'s beacon for `era`, dated `now_unix`, paid for by B of test
    /// wallet `wallet` as a wallet's key ([`beacon_wallet`]) from the
    /// largest coin sent to its address, and written as a version before
    /// stage 4 PR 12 wrote it on a test network ([`older_build_write`]), on
    /// the test's lease and chain, at the next instant ([`Self::later`]):
    /// the beacon a station that moved to burner keys in the middle of an
    /// era may still have in flight. No writer of this version makes one.
    /// That version's arm also dated the push in `beacon_pushed.json`; this
    /// dates none.
    async fn money_beacon(&mut self, wallet: u8, node: &iroh::SecretKey, era: u64, now_unix: u64) -> Result<(Bytes32, MemoWrite)> {
        let at = self.later();
        let (hint, plain) = beacon_memo(NET, node, era, now_unix)?;
        let write = older_build_write(&self.lease, &self.money, at, &beacon_wallet(wallet), hint, None, move |_| Ok(plain), Resend::Always).await?;
        Ok((hint, write))
    }

    /// What the knock arm's step makes of `node`'s request `req` in `era`
    /// ([`knock_on_path`]), on the test's lease, fuse, network and chain, at
    /// the next instant ([`Self::later`]), under a card gate of its own, with
    /// the room's word at spend time `leave`, dated `now_unix`, and the
    /// random source seeded by `seed`: the step the heartbeat takes for a
    /// request it does not skip. Its keys are test wallet `wallet_n`'s on
    /// the test's network ([`keys`]): their root's K(h) writes, and they
    /// hold no wallet key. Its future is checked to be `Send`, as the
    /// heartbeat's task needs it to be. The knock is one the player does
    /// not wait for ([`Self::arm_knock_as`] takes that word).
    #[allow(clippy::too_many_arguments)]
    async fn arm_knock(
        &mut self,
        wallet_n: u8,
        node: &iroh::SecretKey,
        req: &KnockRequest,
        era: u64,
        leave: impl FnOnce() -> Result<Option<[u8; 32]>, Withdrawn> + Send,
        now_unix: u64,
        seed: u64,
    ) -> Result<KnockDone> {
        self.arm_knock_as(wallet_n, node, req, era, leave, now_unix, false, seed).await
    }

    /// [`Self::arm_knock`], with the word the heartbeat hands the step:
    /// whether the player waits for the knock's room (`awaited`).
    #[allow(clippy::too_many_arguments)]
    async fn arm_knock_as(
        &mut self,
        wallet_n: u8,
        node: &iroh::SecretKey,
        req: &KnockRequest,
        era: u64,
        leave: impl FnOnce() -> Result<Option<[u8; 32]>, Withdrawn> + Send,
        now_unix: u64,
        awaited: bool,
        seed: u64,
    ) -> Result<KnockDone> {
        let at = self.later();
        let (keys, gate) = (keys(wallet_n), tokio::sync::Mutex::new(()));
        let mut rng = StdRng::seed_from_u64(seed);
        let leave = move || leave().map(KnockCarry::from);
        sendable(knock_on_path(&self.lease, &self.fuse, NET, &self.money, move || at, &keys, node, &gate, leave, req, &ROOM_KEY, era, now_unix, awaited, &mut rng)).await
    }

    /// `node`'s beacon for `era`, dated `now_unix`, written from B, the
    /// beacon key of test wallet `wallet` ([`beacon_key`]), by the beacon's
    /// own seam ([`publish_beacon_with`]) on the test's lease, fuse, network
    /// and chain, at the next instant ([`Self::later`]), with the random
    /// source seeded by `seed`: the write the heartbeat makes once the beacon
    /// guard has let it by. It dates no push: the arm's step does that
    /// ([`beacon_on_path`], [`Self::arm_beacon`]). Its future is checked to be
    /// `Send`, as the heartbeat's task needs it to be.
    async fn beacon(&mut self, wallet: u8, node: &iroh::SecretKey, era: u64, now_unix: u64, seed: u64) -> Result<(Bytes32, MemoWrite)> {
        let at = self.later();
        let key = beacon_key(wallet);
        let mut rng = StdRng::seed_from_u64(seed);
        sendable(publish_beacon_with(&self.lease, &self.fuse, NET, &self.money, at, &key, node, era, now_unix, || Ok(()), &mut rng)).await
    }

    /// What the beacon arm's step makes of a due try for `node`'s beacon in
    /// `era` ([`beacon_on_path`]), on the test's lease, fuse, network and
    /// chain, at the next instant ([`Self::later`]), dated `now_unix`, in
    /// the data folder `data`, where the step itself finds the other
    /// network's beacon mark for its guard, with the random source seeded by
    /// `seed`: the step the heartbeat takes for a beacon that is due. Its
    /// keys are test wallet `wallet_n`'s on the test's network ([`keys`]):
    /// it writes from their B, and they hold no wallet key. Its future is
    /// checked to be `Send`, as the heartbeat's task needs it to be.
    async fn arm_beacon(&mut self, wallet_n: u8, node: &iroh::SecretKey, era: u64, data: &std::path::Path, now_unix: u64, seed: u64) -> Result<BeaconDone> {
        let keys = keys(wallet_n);
        self.arm_beacon_on(&keys, node, era, data, now_unix, seed).await
    }

    /// [`Self::arm_beacon`] for `keys`, on the network the test's chain is
    /// ([`setup_on`]): the step a node of that network takes with the keys
    /// its heartbeat holds.
    async fn arm_beacon_on(&mut self, keys: &PublisherKeys, node: &iroh::SecretKey, era: u64, data: &std::path::Path, now_unix: u64, seed: u64) -> Result<BeaconDone> {
        let at = self.later();
        let mut rng = StdRng::seed_from_u64(seed);
        sendable(beacon_on_path(&self.lease, &self.fuse, self.net, &self.money, move || at, keys, node, data, era, now_unix, &mut rng)).await
    }

    /// The gifts the test's fuse counts against `era` ([`GiftFuse`]).
    fn gifts(&self, era: u64) -> u32 {
        self.fuse.lock().unwrap().gifts_in(era)
    }

    /// The test's fuse replaced by one that has counted a gift to each of
    /// `payers` in `era`: a fuse other burners have used, or blown.
    fn preset_fuse(&mut self, era: u64, payers: impl IntoIterator<Item = Payer>) {
        self.fuse = std::sync::Mutex::new(GiftFuse::preset(era, payers));
    }

    /// A lane of its own on the same two nodes, as a node restarted would
    /// have: the old one's cool-downs run on the wall clock for
    /// [`crate::chia_peer_lane::RETRY_AFTER`].
    fn new_lane(&mut self) {
        self.lane = self.chain.lane(&self.a, &self.b);
        self.money = PeerLane::new(self.lane.clone(), Trust::Agreed);
        self.carrier = PeerLane::new(self.lane.clone(), Trust::Carrier);
    }

    /// The test's lease and fuse changed for `other`'s, which takes the
    /// test's in their place ([`cloned_folder`]): called once, the writes
    /// that follow are the other copy's; called again, this station's.
    fn change_copy(&mut self, other: &mut (WalletLease, std::sync::Mutex<GiftFuse>)) {
        std::mem::swap(&mut self.lease, &mut other.0);
        std::mem::swap(&mut self.fuse, &mut other.1);
    }

    /// The names of every bundle the nodes were sent, each once.
    fn sent(&self) -> HashSet<Bytes32> {
        self.chain.received().iter().map(SpendBundle::name).collect()
    }

    /// How many requests of `kind` the two nodes have read.
    fn asked(&self, kind: ProtocolMessageTypes) -> usize {
        [&self.a, &self.b].iter().map(|n| n.seen.lock().unwrap().iter().filter(|k| **k == kind).count()).sum()
    }

    fn asked_nothing(&self) -> bool {
        self.a.seen.lock().unwrap().is_empty() && self.b.seen.lock().unwrap().is_empty()
    }
}

/// A test wallet's key, from a seed no real wallet uses.
fn wallet(n: u8) -> SecretKey {
    SecretKey::from_seed(&[n; 32])
}

fn entries() -> Vec<AddrEntry> {
    vec![AddrEntry { addr: "198.51.100.7:4444".parse().unwrap(), flags: 1 }]
}

/// A presence write of `node` under `ck` for `era`, spending `coin` of
/// `payer`: its hint and its bundle, built as the presence writer builds
/// them ([`presence_memo`], [`memo_bundle`]). The digest the writer's mark
/// keeps is checked, for every write a test makes, to be the one a reader
/// takes from the bundle ([`our_memo`]), which the tests judge it by.
fn presence_write(payer: &SecretKey, node: &iroh::SecretKey, ck: &[u8; 32], coin: Coin, era: u64) -> (Bytes32, SpendBundle) {
    let (hint, memo) = presence_memo(NET, node, ck, era, &entries(), unix_now()).unwrap();
    (hint, our_memo(payer, coin, hint, memo))
}

/// A write of ours carrying `body` under `hint`, spending `coin` of `payer`,
/// built as every writer the SSF wallet's keys pay for builds it
/// ([`memo_bundle`]): its bundle,
/// once the digest its mark would keep is shown to be [`memo_of`] it.
fn our_memo(payer: &SecretKey, coin: Coin, hint: Bytes32, body: Vec<u8>) -> SpendBundle {
    let (bundle, saved) = memo_bundle(NET, payer, coin, hint, body).unwrap();
    assert_eq!(saved, memo_of(&bundle, hint), "the digest the writer saves is the one its readers take from its spend");
    bundle
}

/// The coin a write of `payer`'s spending `coin` creates: back to the
/// wallet, less the fee the farmers get ([`PUBLISH_FEE`]).
fn written(payer: &SecretKey, coin: Coin) -> Coin {
    Coin::new(coin.coin_id(), our_puzzle_hash(payer), coin.amount - PUBLISH_FEE)
}

/// `coin` of `payer`'s spent back to its own address whole, with `body`'s
/// memo under `hint`: a write that pays nothing itself, for a bundle whose
/// fee another spend pays.
fn own_coin_to_itself(payer: &SecretKey, coin: Coin, hint: Bytes32, body: Vec<u8>) -> SpendBundle {
    let mut ctx = SpendContext::new();
    let memos = ctx.memos(&(hint, (Bytes::new(body), ()))).unwrap();
    let conditions = Conditions::new().create_coin(our_puzzle_hash(payer), coin.amount, memos);
    StandardLayer::new(payer.public_key().derive_synthetic()).spend(&mut ctx, coin, conditions).unwrap();
    sign_standard_spends(NET, payer, ctx.take()).unwrap()
}

/// The digest of the memo `bundle` carries under `hint` ([`memo_digest`]):
/// what the write's mark keeps of it, taken as a reader takes the memo
/// ([`extract_ciphertext`]) from the first of the bundle's spends carrying
/// one under the hint.
fn memo_of(bundle: &SpendBundle, hint: Bytes32) -> Bytes32 {
    let carried = bundle.coin_spends.iter().find_map(|cs| {
        let spend = crate::chia_chain::PuzzleAndSolution { puzzle_reveal: cs.puzzle_reveal.clone(), solution: cs.solution.clone() };
        extract_ciphertext(&spend, hint).expect("the spend runs")
    });
    memo_digest(&carried.expect("the bundle carries a memo under the hint"))
}

/// The dish's TAKE of `dish` to `recipient`, keyless and paying the dish's
/// own fee, built by the builder `chia_faucet`'s claim uses
/// ([`claim_spend`]) as a claimer at the chain's peak builds it.
fn claim(s: &Setup, params: &FaucetParams, dish: Coin, recipient: Bytes32) -> SpendBundle {
    let start = claim_start(s.chain.peak());
    SpendBundle::new(vec![claim_spend(params, dish, recipient, start).unwrap()], Signature::default())
}

/// The lobby dish of the test's network, the one dish that funds a burner
/// (stage 4 design §5.1, R6 in §4.2).
fn lobby() -> FaucetParams {
    FaucetParams::lobby(NET)
}

/// The listing burner of test wallet `n` for `era`, under the contact key
/// [`CK`] (stage 4 design §3.2): each `n` is another node's burner.
fn burner(n: u8, era: u64) -> BurnerKey {
    BurnerRoot::of(&MoneyKey::new(wallet(n)), NET).presence(&CK, era)
}

/// Test wallet `n`'s burner root on the test's network (stage 4 design §3.2),
/// the one its listing burners and slots come from.
fn root(n: u8) -> BurnerRoot {
    BurnerRoot::of(&MoneyKey::new(wallet(n)), NET)
}

/// The publisher's keys of test wallet `n` on the test's network
/// ([`PublisherKeys::of`]): what the heartbeat hands the knock's and the
/// beacon's steps. They hold no wallet key, on any network.
fn keys(n: u8) -> PublisherKeys {
    PublisherKeys::of(NET, wallet(n))
}

/// A listing's entries of the one address `addr`, with `flags`.
fn entries_of(addr: &str, flags: u8) -> Vec<AddrEntry> {
    vec![AddrEntry { addr: addr.parse().unwrap(), flags }]
}

/// One tick of the listing's step ([`burner_listing_step`]) for
/// `node`'s listing from the wallet key `wallet`'s burners, at `peak`, in the
/// era it falls in, at `now`, with the live address set `sig` and the lease
/// holding no spend of the mark's: the facts the heartbeat gives the step,
/// built as it builds them, with `wallet` as the SSF wallet.
fn burner_step(clock: &mut ListingClock, wallet: &SecretKey, mark: Option<&NodePublishMark>, node: &iroh::SecretKey, (peak, now, sig): (u32, u64, &str), rng: &mut StdRng) -> ListingStep {
    let era = chia_lane::era_of(peak);
    let hint_of = |era: u64| hex::encode(chia_lane::derive_ck_hint(NET, &CK, era));
    let (hint, last_hint) = (hint_of(era), era.checked_sub(1).map(hint_of).unwrap_or_default());
    let root = BurnerRoot::of(&MoneyKey::new(wallet.clone()), NET);
    let (money, node_id) = (Payer::of(wallet).hex(), node.public().to_string());
    let facts = ListingFacts {
        mark,
        era,
        peak,
        now,
        sig,
        hint: &hint,
        last_hint: &last_hint,
        node_id: &node_id,
        spend_held: false,
        money: &money,
        root: &root,
        ck: &CK,
    };
    burner_listing_step(clock, &facts, rng)
}

/// That neither the Phone Book's words for the listing's failure `e`
/// ([`listing_failure_words`], with last week's listing working or not), the
/// heartbeat's log line for it ([`listing_failure_line`]) nor the log's text
/// of it (`{e:#}`) names the listing burner `key`: not
/// its payer text, the hex of its puzzle hash, and not its address on any
/// network. A log or a screen that named it would tie the listing's coin to
/// this station for whoever reads it, the link stage 4 design §2 closes.
fn names_no_burner(e: &anyhow::Error, key: &BurnerKey) {
    let hex = Payer::of_burner(key).hex();
    let addresses: Vec<String> =
        crate::chia_network::ChiaNet::ALL.iter().map(|net| chia_sdk_utils::Address::new(key.puzzle_hash(), net.prefix().to_string()).encode().unwrap()).collect();
    for text in [listing_failure_words(e, true), listing_failure_words(e, false), listing_failure_line(0, e), format!("{e:#}")] {
        assert!(!text.contains(&hex), "{text}");
        assert!(addresses.iter().all(|a| !text.contains(a.as_str())), "{text}");
    }
}

/// `n` payers of burners no test writes for, from test wallets 100 up: what
/// a used fuse has counted.
fn strangers(n: u32) -> Vec<Payer> {
    (0..n).map(|i| Payer::of_burner(&burner(100 + u8::try_from(i).unwrap(), 0))).collect()
}

/// Lobby dish coins that each hold what so many `claims` take ([`PRICE`]),
/// made in one block and then [`GAP_BLOCKS`] blocks old, so each is ready to
/// claim: the coins, and the height that made them.
async fn ready_dishes(s: &Setup, claims: &[u64]) -> (Vec<Coin>, u32) {
    let coins = claims.iter().map(|claims| s.chain.fund(lobby().puzzle_hash(), *claims * PRICE, None)).collect();
    let made = s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS).await;
    (coins, made)
}

/// [`ready_dishes`] of one coin.
async fn ready_dish(s: &Setup, claims: u64) -> (Coin, u32) {
    let (coins, made) = ready_dishes(s, &[claims]).await;
    (coins[0], made)
}

/// A coin in `net`'s lobby dish on the test's chain that holds what so many
/// `claims` take, made and then [`GAP_BLOCKS`] blocks old, so it is ready to
/// claim there if the chain is `net`'s, and is no dish coin at all if it is
/// another network's.
async fn ready_dish_of(s: &Setup, net: crate::chia_network::ChiaNet, claims: u64) -> Coin {
    let coin = s.chain.fund(FaucetParams::lobby(net).puzzle_hash(), claims * PRICE, None);
    s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS).await;
    coin
}

/// The gift g the claim of `dish` makes at `key`, which the burner's write
/// spends in the same bundle (stage 4 design §4.1): its id is known before
/// anything is pushed.
fn gift(key: &BurnerKey, dish: Coin) -> Coin {
    Coin::new(dish.coin_id(), key.puzzle_hash(), lobby().gift)
}

/// The coin a write of `key`'s spending `parent` makes: 1 mojo at the
/// burner, the burner's one coin (R5, R7 in §4.2).
fn burner_coin(key: &BurnerKey, parent: Bytes32) -> Coin {
    Coin::new(parent, key.puzzle_hash(), 1)
}

/// `key`'s write of `body` under `hint` in `era`, paid for by the dish coin
/// `f` that block `made` made: built as the burner's writer builds it at the
/// chain's peak ([`dish_claim`], [`write_ends`], [`build_burner_bundle`]),
/// and neither parked nor sent.
fn built_by_hand(s: &Setup, key: &BurnerKey, (f, made): (Coin, u32), era: u64, hint: Bytes32, body: Vec<u8>) -> BurnerBundle {
    let dish = FaucetCoin { coin: f, confirmed_height: made };
    let claimed = dish_claim(&lobby(), dish, key.puzzle_hash(), claim_start(s.chain.peak())).unwrap();
    build_burner_bundle(NET, key, &claimed, write_ends(&claimed, era), hint, body).unwrap()
}

/// The one of `coins` that is none of `spent`: the lobby coin a test's
/// writes left, or the one the next write can only claim.
fn left_of(coins: &[Coin], spent: &[Bytes32]) -> Coin {
    let left: Vec<Coin> = coins.iter().filter(|c| !spent.contains(&c.coin_id())).copied().collect();
    assert_eq!(left.len(), 1, "one coin left");
    left[0]
}

/// Whether the chain holds `coin` unspent.
fn unspent(s: &Setup, coin: Coin) -> bool {
    s.chain.record(coin.coin_id()).is_some_and(|(_, _, spent)| spent.is_none())
}

/// Why a burner's write waited, if it did ([`BurnerWait`]), read as a
/// caller reads it, by downcasting.
fn waited(write: &Result<MemoWrite>) -> Option<BurnerWait> {
    write.as_ref().err().and_then(|e| e.downcast_ref::<BurnerWait>().copied())
}

/// The peers' reasons, if every peer refused a burner's push
/// ([`PushError::Rejected`]).
fn refused(write: &Result<MemoWrite>) -> Option<String> {
    match write.as_ref().err().and_then(|e| e.downcast_ref::<PushError>()) {
        Some(PushError::Rejected(why)) => Some(why.clone()),
        _ => None,
    }
}

/// The signatures `bundle` asks for, as (public key, the coin an AGG_SIG_ME
/// is over; `None` for any other kind): what the nodes checked its aggregate
/// against before they took it.
fn signatures(bundle: &SpendBundle) -> Vec<(PublicKey, Option<Vec<u8>>)> {
    let constants = AggSigConstants::from(NET.constants());
    let mut a = Allocator::new();
    RequiredSignature::from_coin_spends(&mut a, &bundle.coin_spends, &constants)
        .unwrap()
        .into_iter()
        .map(|required| match required {
            RequiredSignature::Bls(bls) => {
                let me = (bls.domain_string == Some(constants.me())).then(|| bls.appended_info.clone());
                (bls.public_key, me)
            }
            RequiredSignature::Secp(_) => panic!("no secp on a standard spend"),
        })
        .collect()
}

/// The one signature a burner's bundle asks for: `key`'s own AGG_SIG_ME over
/// `spent`, the coin its spend consumes (g for a first write), and no other
/// key's (stage 4 design §4.1).
fn signed_by_the_burner_alone(key: &BurnerKey, spent: Coin) -> Vec<(PublicKey, Option<Vec<u8>>)> {
    vec![(key.public_key().derive_synthetic(), Some(spent.coin_id().to_vec()))]
}

/// `future`, once the compiler has checked it is `Send`.
fn sendable<F: std::future::Future + Send>(future: F) -> F {
    future
}

/// The test's money lane, but a push it hands on comes back unanswered: the
/// bundle reached the nodes and the answer was lost, as on a timeout after
/// the send. Every other request is the lane's own.
struct Unacked<'a>(&'a PeerLane);

impl ChainAccess for Unacked<'_> {
    fn coin_records_by_hint(
        &self,
        hint: Bytes32,
        start_height: Option<u32>,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl std::future::Future<Output = Result<crate::chia_chain::CoinListing, ChainError>> + Send {
        self.0.coin_records_by_hint(hint, start_height, include_spent, cursor)
    }

    fn coin_records_by_puzzle_hash(
        &self,
        puzzle_hash: Bytes32,
        min_amount: u64,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl std::future::Future<Output = Result<crate::chia_chain::CoinListing, ChainError>> + Send {
        self.0.coin_records_by_puzzle_hash(puzzle_hash, min_amount, include_spent, cursor)
    }

    fn coin_records_by_names(
        &self,
        names: Vec<Bytes32>,
        include_spent: bool,
        cursor: Option<String>,
    ) -> impl std::future::Future<Output = Result<crate::chia_chain::CoinListing, ChainError>> + Send {
        self.0.coin_records_by_names(names, include_spent, cursor)
    }

    fn puzzle_and_solution(
        &self,
        coin_id: Bytes32,
        height: u32,
    ) -> impl std::future::Future<Output = Result<Option<crate::chia_chain::PuzzleAndSolution>, ChainError>> + Send {
        self.0.puzzle_and_solution(coin_id, height)
    }

    fn peak_height(&self) -> impl std::future::Future<Output = Result<u32, ChainError>> + Send {
        self.0.peak_height()
    }

    fn transaction_block(&self, from: u32, to: u32) -> impl std::future::Future<Output = Result<Option<u32>, ChainError>> + Send {
        self.0.transaction_block(from, to)
    }

    fn block_time(&self, height: u32) -> impl std::future::Future<Output = Result<Option<u64>, ChainError>> + Send {
        self.0.block_time(height)
    }

    fn spend_live(&self, bundle: SpendBundle) -> impl std::future::Future<Output = Result<bool, ChainError>> + Send {
        self.0.spend_live(bundle)
    }

    fn push_tx(&self, bundle: SpendBundle) -> impl std::future::Future<Output = Result<(), ChainError>> + Send {
        let pushed = self.0.push_tx(bundle);
        async move {
            pushed.await?;
            Err(ChainError::Unanswered(anyhow!("the answer was lost after the send (test chain)")))
        }
    }
}

/// The lease file at `path` as a build older than stage 4's payers rewrites
/// it, every `payer` gone from its bundles and settling spends (a rollback,
/// stage 4 design §8 (6)), and the test's lease restored from it again for
/// the money wallet `money`, as this build loads it on its next start: each
/// spend the file kept now reads as the money address's.
fn roll_back(s: &mut Setup, path: &std::path::Path, money: &SecretKey) {
    let mut file: serde_json::Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    for list in ["bundles", "settling"] {
        for entry in file.get_mut(list).and_then(serde_json::Value::as_array_mut).into_iter().flatten() {
            entry.as_object_mut().expect("an entry is an object").remove("payer");
        }
    }
    std::fs::write(path, serde_json::to_vec(&file).unwrap()).unwrap();
    s.lease = WalletLease::new();
    restore(&s.lease, path, money);
}

/// A spend of `coin`, the burner's, by a holder of `key` that is not this
/// lease (a cloned folder, or a stolen W: stage 4 design §10), sending its 1
/// mojo to `elsewhere`, signed and not parked. It pays no fee, so a test puts
/// it in a block itself ([`MockChain::include_next`]).
fn spent_elsewhere(key: &BurnerKey, coin: Coin, elsewhere: Bytes32) -> SpendBundle {
    let mut ctx = SpendContext::new();
    let conditions = Conditions::new().create_coin(elsewhere, coin.amount, chia_puzzle_types::Memos::None);
    StandardLayer::new(key.public_key().derive_synthetic()).spend(&mut ctx, coin, conditions).unwrap();
    key.sign_spends(NET, ctx.take()).unwrap()
}

/// Another copy of this station (stage 4 design §10, a cloned data folder):
/// the lease file at `path` copied into a folder of its own under `dir` and
/// loaded there as the wallet `w`'s, as the copy's node loads it, with a
/// gift fuse that has counted `funded` in `era`, as the fuse file copied
/// beside it has. A test makes the copy's writes by changing its own lease
/// and fuse for these ([`Setup::change_copy`]).
fn cloned_folder(dir: &Dir, path: &std::path::Path, w: &SecretKey, era: u64, funded: Payer) -> (WalletLease, std::sync::Mutex<GiftFuse>) {
    let folder = dir.0.join("copy");
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("wallet_lease.json");
    std::fs::copy(path, &file).expect("the lease has a file to copy");
    let lease = WalletLease::new();
    restore(&lease, &file, w);
    (lease, std::sync::Mutex::new(GiftFuse::preset(era, [funded])))
}

/// The other copy's write of the listing from the listing burner `key`, paid
/// for by the dish coin `f` that block `made` made: `node`'s record for
/// `era` with `entries`, dated `now`, built as the listing's writer builds it
/// ([`presence_memo`], [`built_by_hand`]) by a holder of the same words,
/// contact key and node key, and parked on no lease of the test's. From one
/// dish coin it makes the very coins a write of ours would make, the gift and
/// the record's coin; only its memo tells the two apart.
fn copys_write(s: &Setup, key: &BurnerKey, (f, made): (Coin, u32), node: &iroh::SecretKey, era: u64, entries: &[AddrEntry], now: u64) -> SpendBundle {
    let (hint, memo) = presence_memo(NET, node, &CK, era, entries, now).unwrap();
    built_by_hand(s, key, (f, made), era, hint, memo).bundle
}

/// The write `key`'s own 1-mojo coin `coin` was rewritten with in versions
/// up to v0.56.0: that one coin spent to `key` again with `body`'s memo under
/// `hint`, and no fee. No version makes one any more, and no farmer takes one
/// from a mempool by default; a lease, a mark or a block an older version
/// left may still hold one.
fn older_rewrite(key: &BurnerKey, coin: Coin, hint: Bytes32, body: Vec<u8>) -> SpendBundle {
    let mut ctx = SpendContext::new();
    let memos = ctx.memos(&(hint, (Bytes::new(body), ()))).unwrap();
    let conditions = Conditions::new().create_coin(key.puzzle_hash(), coin.amount, memos);
    StandardLayer::new(key.public_key().derive_synthetic()).spend(&mut ctx, coin, conditions).unwrap();
    key.sign_spends(NET, ctx.take()).unwrap()
}

/// The coin a listing's write stopped for, when it stopped because another
/// copy of this station spent a coin of the listing's key
/// (`claim_write::ForeignSpend`, stage 4 design §10), read as the heartbeat
/// reads it ([`foreign_spend`]).
fn stopped_for(write: &Result<(Bytes32, MemoWrite)>) -> Option<Bytes32> {
    write.as_ref().err().and_then(foreign_spend)
}

/// That the listing's write `write` stopped for `coin`, a coin of its key
/// `key` that another copy of this station spent: it is neither a wait nor
/// a refusal by the chain, its log line names no retry, and neither the
/// Phone Book's words for it, its log line, its text nor its `Debug` names
/// the burner ([`names_no_burner`]) or the coin.
fn stopped(write: &Result<(Bytes32, MemoWrite)>, coin: Coin, key: &BurnerKey) {
    assert_eq!(stopped_for(write), Some(coin.coin_id()), "{:?}", write.as_ref().err());
    let e = write.as_ref().err().expect("stopped");
    assert!(!is_typed_wait(e), "neither a wait nor the chain's refusal");
    names_no_burner(e, key);
    let line = listing_failure_line(0, e);
    assert!(!line.contains("retry"), "{line}");
    let id = hex::encode(coin.coin_id());
    for text in [listing_failure_words(e, true), line, format!("{e:#}"), format!("{e:?}")] {
        assert!(!text.contains(&id), "{text}");
    }
}

/// A host the knocks here go to: the request a knocker queues for it on
/// [`ROOM`], under the host's contact key `ck_host` and its card key, with
/// no attempt used, and the host's card secret, which opens its inbox
/// ([`read_inbox`]). Each `ck_host` is another inbox hint, and each card is
/// another host, with a node id of its own, and so another knock key K(h),
/// even under one `ck_host` ([`knock_slot`]).
fn host_card(ck_host: [u8; 32]) -> (KnockRequest, [u8; 32]) {
    let host = iroh::SecretKey::generate();
    let kx = crate::chia_contact::kx_card_secret(&host);
    let req = KnockRequest { room: ROOM.into(), host: host.public().to_string(), ck_host, kx_host: crate::chia_contact::kx_public(&kx), attempts: 0 };
    (req, kx)
}

/// K(h) of test wallet `n` for the knock `req` in `era` (stage 4 design
/// §3.2): its root's knock key for the knock's inbox hint on the test's
/// network ([`knock_hint`]) bound to the host's node id ([`knock_burner`]),
/// the key [`Setup::knock`] writes from.
fn knock_key(n: u8, req: &KnockRequest, era: u64) -> BurnerKey {
    knock_burner(&root(n), NET, req, &ROOM_KEY, era)
}

/// The knock the arm's step wrote ([`KnockDone::Written`]): its hint and
/// its write. A step that filed an entry again, or failed, fails the test.
fn arm_wrote(done: Result<KnockDone>) -> (Bytes32, MemoWrite) {
    match done {
        Ok(KnockDone::Written { hint, write }) => (hint, write),
        Ok(KnockDone::Refiled(_)) => panic!("filed again from the lease, not written"),
        Err(e) => panic!("not written: {e:#}"),
    }
}

/// The entry the arm's step filed again from the lease
/// ([`KnockDone::Refiled`]), or `None` when it wrote or failed.
fn arm_refiled(done: &Result<KnockDone>) -> Option<SentKnock> {
    match done {
        Ok(KnockDone::Refiled(entry)) => Some(entry.clone()),
        _ => None,
    }
}

/// Whether a knock was found already written by its own key
/// ([`AlreadyKnocked`]), read as the knock arm reads it, through the error's
/// chain ([`already_knocked`]).
fn knocked_already(write: &Result<MemoWrite>) -> bool {
    write.as_ref().err().is_some_and(|e| already_knocked(e).is_some())
}

/// That no text the knock arm gives for the knock's failure `e` names its key
/// `key`: neither its drop line for `req` ([`knock_dropped_line`]) nor the
/// log's text of it (`{e:#}`) holds the
/// key's payer text, the hex of its puzzle hash, or its address on any
/// network. A log that named it would tie the knock's coin to this station
/// for whoever reads it, the link stage 4 design §2 closes.
fn knock_names_no_burner(e: &anyhow::Error, req: &KnockRequest, key: &BurnerKey) {
    let hex = Payer::of_burner(key).hex();
    let addresses: Vec<String> =
        crate::chia_network::ChiaNet::ALL.iter().map(|net| chia_sdk_utils::Address::new(key.puzzle_hash(), net.prefix().to_string()).encode().unwrap()).collect();
    for text in [knock_dropped_line(req, e).unwrap_or_default(), format!("{e:#}")] {
        assert!(!text.contains(&hex), "{text}");
        assert!(addresses.iter().all(|a| !text.contains(a.as_str())), "{text}");
    }
}

/// What the knock arm leaves once `req`'s knock in `era` was not written
/// with `e` ([`knock_not_written`]): the queue, the
/// arm's rest and the hosts found already knocked, from an empty queue, no
/// rest and no host found.
fn knock_arm(e: &anyhow::Error, req: &KnockRequest, era: u64) -> (VecDeque<KnockRequest>, Option<Instant>, ChainKnocked) {
    let (mut queue, mut wait, mut found) = (VecDeque::new(), None, ChainKnocked::default());
    knock_not_written(req.clone(), e, era, Instant::now(), &mut queue, &mut wait, &mut found);
    (queue, wait, found)
}

/// B, the beacon key of test wallet `n`, as a wallet's key
/// ([`beacon_wallet_key`]): the key a version before stage 4 PR 12 paid
/// for the beacon with on a test network, from a coin sent to its address
/// ([`Setup::money_beacon`]).
fn beacon_wallet(n: u8) -> SecretKey {
    beacon_wallet_key(&wallet(n))
}

/// B of test wallet `n` as a burner key (`MoneyKey::beacon`): the key that
/// writes the beacon. It is [`beacon_wallet`]'s key, so the two name one
/// payer and one address.
fn beacon_key(n: u8) -> BurnerKey {
    MoneyKey::new(wallet(n)).beacon()
}

/// A data folder of the test's own for the beacon arm's step, with nothing
/// in it: a folder of the temp directory, removed when it is dropped. It
/// holds no beacon file of the other network's, so the guard lets every try
/// by, and the step dates this network's pushes in it
/// ([`BEACON_PUSHED_FILE`]), as it does in a node's data folder. No test
/// here reads a real data folder.
fn empty_data_folder() -> Dir {
    Dir::new("data-folder")
}

/// The other network's beacon mark in the test's own data folder `dir`, at
/// the path the guard reads there ([`other_beacon_mark`]), written
/// as a node of that network saves it, dated `last_at`, and left readable by
/// all (0644 on unix) so a read that tightened it would show: its path.
fn other_mark(dir: &Dir, last_at: u64) -> std::path::PathBuf {
    let path = dir.0.join(other_beacon_mark(NET));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mark = BeaconMark { era: 3, last_at, hint: "aa".repeat(32), ..Default::default() };
    std::fs::write(&path, serde_json::to_vec(&mark).unwrap()).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
    }
    path
}

/// The file at `path` as the guard must leave it: its bytes and, on unix,
/// its mode.
fn file_state(path: &std::path::Path) -> (Vec<u8>, u32) {
    #[cfg(unix)]
    let mode = {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path).unwrap().permissions().mode() & 0o777
    };
    #[cfg(not(unix))]
    let mode = 0;
    (std::fs::read(path).unwrap(), mode)
}

/// The beacon the arm's step wrote ([`BeaconDone::Written`]): its hint and
/// its write. A guarded or failed step fails the test.
fn beacon_wrote(done: Result<BeaconDone>) -> (Bytes32, MemoWrite) {
    match done {
        Ok(BeaconDone::Written { hint, write }) => (hint, write),
        Ok(BeaconDone::Guarded(line)) => panic!("guarded, not written: {line}"),
        Err(e) => panic!("not written: {e:#}"),
    }
}

/// Why the beacon arm's step waited, if it did
/// ([`BurnerWait`]), read as a caller reads it, by downcasting.
fn beacon_waited(done: &Result<BeaconDone>) -> Option<BurnerWait> {
    done.as_ref().err().and_then(|e| e.downcast_ref::<BurnerWait>().copied())
}

/// The beacon guard's line, if the arm's step was refused by it
/// ([`BeaconDone::Guarded`]).
fn beacon_guarded(done: &Result<BeaconDone>) -> Option<String> {
    match done {
        Ok(BeaconDone::Guarded(line)) => Some(line.clone()),
        _ => None,
    }
}

/// The peers' reasons, if every peer refused the beacon's push
/// ([`PushError::Rejected`]).
fn beacon_refused(done: &Result<BeaconDone>) -> Option<String> {
    match done.as_ref().err().and_then(|e| e.downcast_ref::<PushError>()) {
        Some(PushError::Rejected(why)) => Some(why.clone()),
        _ => None,
    }
}

/// That no text the beacon arm gives for the beacon's failure `e` names its
/// key `key`: neither its failure line
/// ([`beacon_failure_line`]) nor the log's text of it (`{e:#}`) holds the
/// key's payer text, the hex of its puzzle hash, or its address on any
/// network. The beacon carries the node id in the clear, so a log that named
/// B beside it would add nothing a reader of the chain lacks; the rule is
/// kept all the same, so that no burner's wait or refusal ever names a key.
fn names_no_beacon(e: &anyhow::Error, key: &BurnerKey) {
    let hex = Payer::of_burner(key).hex();
    let addresses: Vec<String> =
        crate::chia_network::ChiaNet::ALL.iter().map(|net| chia_sdk_utils::Address::new(key.puzzle_hash(), net.prefix().to_string()).encode().unwrap()).collect();
    for text in [beacon_failure_line(0, e), format!("{e:#}")] {
        assert!(!text.contains(&hex), "{text}");
        assert!(addresses.iter().all(|a| !text.contains(a.as_str())), "{text}");
    }
}

/// The blocks T4 makes a payer wait behind another payer's landed spend
/// when its writer is handed a random source seeded by `seed` ([`Setup`]'s
/// writers seed one anew for every step): the wait is the first thing a
/// burner's writer draws, before it picks a lobby coin
/// ([`WalletLease::spacing`]).
fn spaced_by(seed: u64) -> u32 {
    use rand::Rng;
    StdRng::seed_from_u64(seed).gen_range(SPACING_MIN_BLOCKS..=SPACING_MAX_BLOCKS)
}

/// The beacons read under era `era`'s public hint as a newcomer reads them
/// ([`read_beacons`], on the carrier lane, at `peak` and `now`): each one's
/// node id, the coin that carries it and the height it was confirmed at. The
/// reader keeps one beacon a node, the newest.
async fn beacons_of(s: &Setup, era: u64, peak: u32, now: u64) -> Vec<(iroh::PublicKey, Bytes32, u32)> {
    let hint = Bytes32::new(chia_lane::derive_beacon_hint(NET, era));
    let found = read_beacons(NET, &s.carrier, peak, now).await.unwrap();
    found.iter().filter(|b| b.hint == hint).map(|b| (b.item.node_id, b.coin_id, b.confirmed_height)).collect()
}

/// A write the wallet key `payer` signs and pays for, as a version before
/// stage 4 PR 12 made one on a test network (its `publish_memo_on`, the
/// writer the SSF wallet paid through): under the lease's gate, with the
/// lease reconciled at `at`, the wallet's largest free coin is spent to
/// itself with `body`'s memo under `hint` ([`memo_bundle`]), under
/// the card gate `gate` if one is given, and pushed parked under the wallet
/// as its payer ([`push_parked_as`]). That version paid no fee; this pays
/// what the farmers ask now, or no such write would land here. The node has
/// no such writer any more.
/// It is kept here, on the test's network, because a station that moved to
/// burner keys in the middle of an era still has such a write on its lease,
/// in its marks and on the chain, and the hint rule (§8.3), the steps that
/// file a lost mark or entry again and T4 are shown against it. One step of
/// that version's writer is left out: it wrote nothing while any spend on
/// the lease was parked, and this writes beside one, so a test can lay down
/// more than that version could have had in flight at once.
#[allow(clippy::too_many_arguments)]
async fn older_build_write(
    lease: &WalletLease,
    client: &PeerLane,
    at: Instant,
    payer: &SecretKey,
    hint: Bytes32,
    gate: Option<&tokio::sync::Mutex<()>>,
    body: impl FnOnce(Bytes32) -> Result<Vec<u8>>,
    resend: Resend,
) -> Result<MemoWrite> {
    let _lease = lease.lock().await;
    lease.ensure_open()?;
    lease.reconcile_at(NET, client, at).await;
    let found = find_spendable_coin_on(lease, client, our_puzzle_hash(payer)).await?;
    let coin = found.ok_or_else(|| anyhow::anyhow!("the test's wallet holds no free coin"))?;
    let input = coin.coin.coin_id();
    let _gate = match gate {
        Some(gate) => Some(gate.lock().await),
        None => None,
    };
    let (bundle, memo) = memo_bundle(NET, payer, coin.coin, hint, body(input)?)?;
    let (coins, paid_by) = (WriteCoins::one(input), Payer::of(payer));
    let acked = match push_parked_as(lease, client, paid_by, resend, bundle, [(input, coin.confirmed_height)]).await {
        Ok(()) => true,
        Err(PushError::Unanswered(_)) => false,
        Err(e) => return Err(e.into()),
    };
    Ok(MemoWrite { coins, acked, spend: lease.spend_of(&coins.parked), memo, payer: paid_by })
}

/// The picker of the SSF wallet's own spends ([`find_spendable_coin_on`],
/// which a test network's craps fairness hook still takes its coin with)
/// gives the wallet's largest free coin, with the height it was confirmed
/// at, and passes over every coin the lease holds: with the largest parked
/// it gives the next largest, and with every coin parked it gives none. No
/// writer of the Phone Book takes a coin this way any more (stage 4 design
/// §13 row 12), so the choice is shown here on its own.
#[tokio::test]
async fn the_wallets_coin_picker_gives_the_largest_free_coin_and_passes_over_those_the_lease_holds() {
    let mut s = setup().await;
    let payer = wallet(19);
    let ours = our_puzzle_hash(&payer);
    let (small, large, middle) = (s.chain.fund(ours, PUBLISH_FEE + 1, None), s.chain.fund(ours, PURSE, None), s.chain.fund(ours, PUBLISH_FEE + 30, None));
    let funded = s.chain.farm().await;
    let hint = Bytes32::new([0x19; 32]);

    for (free, what) in [(large, "the largest"), (middle, "the next, the largest parked"), (small, "the last, the two above it parked")] {
        let found = find_spendable_coin_on(&s.lease, &s.money, ours).await.unwrap().expect("a free coin");
        assert_eq!((found.coin, found.confirmed_height), (free, funded), "{what}");
        let at = s.later();
        let write = older_build_write(&s.lease, &s.money, at, &payer, hint, None, |_| Ok(b"a memo".to_vec()), Resend::Always).await.unwrap();
        assert_eq!(write.coins, WriteCoins::one(free.coin_id()), "{what}: the writer takes the coin the picker gives");
        assert!(s.lease.is_taken(&free.coin_id()), "{what}: parked");
    }
    assert!(find_spendable_coin_on(&s.lease, &s.money, ours).await.unwrap().is_none(), "every coin parked: none is free");
    assert!(find_spendable_coin_on(&WalletLease::new(), &s.money, ours).await.unwrap().is_some_and(|c| c.coin == large), "another lease holds none of them");
    assert!(find_spendable_coin_on(&s.lease, &s.money, our_puzzle_hash(&wallet(20))).await.unwrap().is_none(), "an unfunded wallet has none");
}

/// A presence write lands, the resolver's reader opens it under the
/// contact key's hint as its node's, and the lease, reconciled, holds the
/// spend settling until it is SETTLED_DEPTH deep and then lets it go. The
/// write pays the farmers their fee, and the rest of its coin comes back to
/// the wallet.
#[tokio::test]
async fn a_presence_write_lands_and_the_resolver_reads_it_back() {
    let mut s = setup().await;
    let (payer, node) = (wallet(1), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    assert_eq!(s.chain.fee_of(&bundle), PUBLISH_FEE, "what the farmers ask, and a little over");
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).expect("parked under its spend");
    assert_eq!(s.chain.mempool(), vec![bundle.name()]);
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Pending, "in the mempool, the spend is live");
    assert!(s.lease.is_parked(&coin.coin_id()));

    let landed = s.chain.farm().await;
    assert_eq!(s.chain.children(coin.coin_id()), vec![written(&payer, coin)], "the coin came back, less the fee");
    let peak = s.carrier.peak_height().await.unwrap();
    assert_eq!(peak, landed);
    let found = read_ck(NET, &s.carrier, &CK, peak, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].record.node_id, node.public().to_string());
    assert_eq!(found[0].record.addrs, vec!["198.51.100.7:4444".to_string()]);
    assert_eq!((found[0].coin_id, found[0].confirmed_height, found[0].hint), (written(&payer, coin).coin_id(), landed, hint));

    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.lease.lease_word(&coin.coin_id()), LeaseWord::Spent);
    assert!(s.lease.is_settling(&coin.coin_id()) && s.lease.holds_spend(spend), "spent, and kept until it settles");
    s.chain.farm_blocks(SETTLED_DEPTH - 1).await;
    s.reconcile().await;
    assert!(s.lease.holds_spend(spend), "one block short of settled");
    s.chain.farm().await;
    s.reconcile().await;
    assert!(!s.lease.is_settling(&coin.coin_id()) && !s.lease.holds_spend(spend), "settled: forgotten");
    assert_eq!(s.lease.lease_word(&coin.coin_id()), LeaseWord::Spent, "the word outlives the record for the run");
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "one write, sent and probed as itself");
    assert!(s.chain.unanswered().is_empty());
}

/// A presence write sealed for era 0 that the chain confirms in era 1 (the
/// pre-fill the era rule is for) is listed under era 0's hint and its parent's
/// spend fetched, and then not read back; a write sealed for era 1 in the
/// same block is.
#[tokio::test]
async fn a_presence_write_confirmed_outside_the_era_it_was_sealed_for_is_listed_but_not_read_back() {
    let s = setup().await;
    let payer = wallet(2);
    let (early, late) = (iroh::SecretKey::generate(), iroh::SecretKey::generate());
    let ours = our_puzzle_hash(&payer);
    let (first, second) = (s.chain.fund(ours, PURSE, None), s.chain.fund(ours, PURSE + 1000, None));
    s.chain.farm_to(ERA_BLOCKS - 1).await;
    let (stale_hint, stale) = presence_write(&payer, &early, &CK, first, 0);
    let (_, fresh) = presence_write(&payer, &late, &CK, second, 1);
    s.push(&payer, &stale, (first.coin_id(), 1)).await.unwrap();
    s.push(&payer, &fresh, (second.coin_id(), 1)).await.unwrap();
    let landed = s.chain.farm().await;
    assert_eq!((landed, chia_lane::era_of(landed)), (ERA_BLOCKS, 1));
    let listed = s.money.coin_records_by_hint(stale_hint, None, true, None).await.unwrap();
    assert_eq!(listed.records.iter().map(|r| (r.coin, r.confirmed_block_index)).collect::<Vec<_>>(), vec![(written(&payer, first), landed)]);

    let fetched = s.asked(ProtocolMessageTypes::RequestPuzzleSolution);
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(s.asked(ProtocolMessageTypes::RequestPuzzleSolution) - fetched, 2, "both writes were opened");
    assert_eq!(found.iter().map(|f| f.record.node_id.clone()).collect::<Vec<_>>(), vec![late.public().to_string()], "only era 1's write is read");
    assert!(s.chain.unanswered().is_empty());
}

/// A knock lands under the host's inbox hint and opens for the host, with
/// the knocker's contact key. Nobody else gets one: a copy of the blob
/// under a thief's coin does not open (the carrier binding), one sealed
/// without the room's key does not open (the lane token), and a stranger
/// who can derive the hint lists the coins and fetches their parents'
/// spends, and opens nothing with its own card key.
#[tokio::test]
async fn a_knock_opens_for_the_host_and_for_nobody_else() {
    let s = setup().await;
    let host = iroh::SecretKey::generate();
    let host_kx = crate::chia_contact::kx_card_secret(&host);
    let ck_host = [31u8; 32];
    let req = KnockRequest {
        room: ROOM.into(),
        host: host.public().to_string(),
        ck_host,
        kx_host: crate::chia_contact::kx_public(&host_kx),
        attempts: 0,
    };
    let hint = knock_hint(NET, &req, &ROOM_KEY, 0);
    let (knocker, thief, forger) = (wallet(3), wallet(4), wallet(5));
    let (knocker_node, forger_node) = (iroh::SecretKey::generate(), iroh::SecretKey::generate());
    let coins: Vec<Coin> = [&knocker, &thief, &forger].iter().map(|w| s.chain.fund(our_puzzle_hash(w), PURSE, None)).collect();
    let funded = s.chain.farm().await;

    let ck_from = [41u8; 32];
    let memo = knock_memo(NET, &knocker_node, &req, &ROOM_KEY, 0, coins[0].coin_id(), Some(ck_from), unix_now()).unwrap();
    let knock = our_memo(&knocker, coins[0], hint, memo.clone());
    s.push(&knocker, &knock, (coins[0].coin_id(), funded)).await.unwrap();
    let replay = build_publish_bundle(NET, &thief, coins[1], hint, Bytes::new(memo)).unwrap();
    s.money.push_tx(replay).await.unwrap();
    let forged = knock_memo(NET, &forger_node, &req, &[24u8; 32], 0, coins[2].coin_id(), None, unix_now()).unwrap();
    s.money.push_tx(build_publish_bundle(NET, &forger, coins[2], hint, Bytes::new(forged)).unwrap()).await.unwrap();
    let landed = s.chain.farm().await;
    let listed = s.money.coin_records_by_hint(hint, None, true, None).await.unwrap();
    assert_eq!(listed.records.len(), 3, "all three are under the host's inbox hint");

    let opened = read_inbox(NET, &s.carrier, &host_kx, &ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|f| (f.item.from, f.item.ck_from)).collect::<Vec<_>>(), vec![(knocker_node.public(), Some(ck_from))]);
    assert_eq!((opened[0].coin_id, opened[0].confirmed_height), (written(&knocker, coins[0]).coin_id(), landed));

    let stranger = crate::chia_contact::kx_card_secret(&iroh::SecretKey::generate());
    let fetched = s.asked(ProtocolMessageTypes::RequestPuzzleSolution);
    let opened = read_inbox(NET, &s.carrier, &stranger, &ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert!(opened.is_empty(), "{opened:?}");
    assert_eq!(s.asked(ProtocolMessageTypes::RequestPuzzleSolution) - fetched, 3, "the stranger fetched every parent's spend");
    assert!(s.chain.unanswered().is_empty());
}

/// A mempool full of spends that pay more refuses a fresh write with Chia's
/// reason; the lease hands its coin back, since the nodes hold nothing of it.
/// Once the mempool clears, the same bundle, with nothing added to its fee,
/// is taken and lands.
#[tokio::test]
async fn a_full_mempool_refuses_a_fresh_write_and_takes_the_same_bundle_once_cleared() {
    let mut s = setup().await;
    let (payer, node) = (wallet(6), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    s.chain.set_full_of(FULL_OF);
    match s.push(&payer, &bundle, (coin.coin_id(), funded)).await {
        Err(PushError::Rejected(why)) => assert!(why.contains("INVALID_FEE_LOW_FEE"), "{why}"),
        other => panic!("expected a rejection, got {other:?}"),
    }
    assert!(!s.lease.is_taken(&coin.coin_id()), "a rejection hands the coin back");
    assert!(s.chain.mempool().is_empty());

    s.chain.set_full(false);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(s.chain.fee_of(&bundle), PUBLISH_FEE);
    assert_eq!(s.chain.children(coin.coin_id()), vec![written(&payer, coin)]);
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.sent(), HashSet::from([bundle.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// A write evicted from a full mempool is still in every node's seen
/// cache, so the lease's probe hears ALREADY_INCLUDING_TRANSACTION, which
/// is no final word: the coin stays parked, while the mempool is full and
/// after it clears, until the nodes forget the name. The next probe is
/// then taken, and the write lands as it was built.
#[tokio::test]
async fn an_evicted_write_the_nodes_still_remember_stays_parked_until_they_forget_it_and_then_lands() {
    let mut s = setup().await;
    let (payer, node) = (wallet(7), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    s.chain.evict_all();
    let remembered = (FAILED, Some("ALREADY_INCLUDING_TRANSACTION".to_string()));
    for full in [true, false] {
        s.chain.set_full(full);
        s.reconcile().await;
        assert!(s.lease.is_parked(&coin.coin_id()), "full {full}: no final word, so the coin stays parked");
        assert_eq!(s.chain.acks_for(bundle.name()).split_off(2), vec![remembered.clone(); if full { 2 } else { 4 }]);
        s.chain.farm().await;
        assert_eq!(s.chain.record(coin.coin_id()).unwrap().2, None, "full {full}: in no mempool, so in no block");
    }
    s.chain.forget_seen();
    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "the probe was taken");
    let landed = s.chain.farm().await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.chain.fee_of(&bundle), PUBLISH_FEE);
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "the saved bundle, never built again");
    assert!(s.chain.unanswered().is_empty());
}

/// A write the lease probed while it sat in the mempool (which takes its
/// name out of the seen cache, as a re-send of a mempool item does) and that
/// a full mempool then evicted is refused INVALID_FEE_LOW_FEE on
/// the next probe, no final word, so it stays parked; once the mempool
/// clears, the probe pushes the saved bundle and it lands.
#[tokio::test]
async fn a_write_evicted_from_a_full_mempool_stays_parked_and_lands_once_the_mempool_clears() {
    let mut s = setup().await;
    let (payer, node) = (wallet(8), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    s.reconcile().await;
    assert!(s.lease.is_parked(&coin.coin_id()), "live in the mempool");
    s.chain.evict_all();
    s.chain.set_full_of(FULL_OF);
    s.reconcile().await;
    assert!(s.lease.is_parked(&coin.coin_id()), "a full mempool is no final word");
    let refused = (FAILED, Some("INVALID_FEE_LOW_FEE".to_string()));
    assert_eq!(s.chain.acks_for(bundle.name()).split_off(4), vec![refused; 2]);
    s.chain.farm().await;
    assert_eq!(s.chain.record(coin.coin_id()).unwrap().2, None);

    s.chain.set_full(false);
    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()]);
    let landed = s.chain.farm().await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.chain.fee_of(&bundle), PUBLISH_FEE, "nothing added to it");
    assert_eq!(s.sent(), HashSet::from([bundle.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// A write the lease probed while it sat in both mempools (which takes its
/// name out of the seen caches) and that both then evicted meets two nodes
/// too busy to validate it in time: the next probe hears
/// INVALID_SPEND_BUNDLE from both, a soft failure and no final word, so the
/// coin stays parked under its own number and nothing is freed. Once the
/// nodes are no longer busy, the probe pushes the saved bundle and it lands.
#[tokio::test]
async fn a_write_both_busy_nodes_refuse_stays_parked_and_lands_once_they_are_not_busy() {
    let mut s = setup().await;
    let (payer, node) = (wallet(15), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    assert_eq!((s.chain.mempool_on(&s.a), s.chain.mempool_on(&s.b)), (vec![bundle.name()], vec![bundle.name()]));
    s.reconcile().await;
    assert!(s.lease.is_parked(&coin.coin_id()), "live in the mempool");
    s.chain.evict_all();
    s.chain.set_busy(&s.a, true);
    s.chain.set_busy(&s.b, true);
    s.reconcile().await;
    assert!(s.lease.is_parked(&coin.coin_id()), "a busy node's refusal is no final word");
    assert_eq!(s.lease.spend_of(&coin.coin_id()), Some(spend), "nothing freed: parked under its own number");
    let busy = (FAILED, Some("INVALID_SPEND_BUNDLE".to_string()));
    assert_eq!(s.chain.acks_for(bundle.name()).split_off(4), vec![busy; 2]);
    s.chain.farm().await;
    assert_eq!(s.chain.record(coin.coin_id()).unwrap().2, None);

    s.chain.set_busy(&s.a, false);
    s.chain.set_busy(&s.b, false);
    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "the probe pushed the saved bundle");
    let landed = s.chain.farm().await;
    assert_eq!(s.standing(hint, coin.coin_id(), spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.chain.fee_of(&bundle), PUBLISH_FEE, "nothing added to it");
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "the saved bundle, never built again");
    assert!(s.chain.unanswered().is_empty());
}

/// A reorganisation drops the block holding a write the lease had released
/// as spent and kept settling: the next reconciliation finds its input
/// unspent and parks the spend again, the write reads pending, and the
/// probe after the grace pushes the saved bundle, which lands on the new
/// fork. One bundle, never built again.
#[tokio::test]
async fn a_reorg_drops_the_write_and_the_lease_pushes_its_saved_bundle_again_until_it_lands() {
    let mut s = setup().await;
    let (payer, node) = (wallet(9), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.lease.is_settling(&coin.coin_id()));

    let peak = s.chain.reorg(1).await;
    assert_eq!(peak, landed + 1);
    assert_eq!(s.chain.record(coin.coin_id()).unwrap().2, None, "the spend is undone");
    assert!(s.chain.children(coin.coin_id()).is_empty() && s.chain.mempool().is_empty());
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Pending);
    assert!(s.lease.is_parked(&coin.coin_id()) && s.lease.holds_spend(spend), "parked again under its own number");

    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "the probe pushed the saved bundle");
    let again = s.chain.farm().await;
    assert_eq!(again, landed + 2);
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    assert_eq!(s.sent(), HashSet::from([bundle.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// A reorganisation that reaches one node before the other, as real ones
/// do, seconds apart (the barrier lands every other one here on both nodes
/// at once). While the two disagree the lane gives no verdict and lets both
/// go, so the lease keeps the dropped write settling under its own number,
/// sends nothing and builds nothing, and the writer's lookup has no answer
/// either. Once the late node has the new fork, a lane that is not cooling
/// its peers finds the input unspent, the lease parks the spend again, and
/// its probe pushes the saved bundle, which lands.
#[tokio::test]
async fn a_reorg_one_node_has_not_taken_yet_gives_no_verdict_and_the_lease_keeps_the_write_until_both_agree() {
    let mut s = setup().await;
    let (payer, node) = (wallet(14), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.lease.is_settling(&coin.coin_id()));

    s.chain.hold(&s.b);
    s.chain.reorg(1).await;
    assert_eq!(s.chain.record(coin.coin_id()).unwrap().2, None, "the spend is undone on the new fork");
    let sends = s.chain.received().len();
    s.reconcile().await;
    assert!(s.lease.is_settling(&coin.coin_id()) && s.lease.holds_spend(spend), "no verdict: still settling under its own number");
    assert!(!s.lease.is_parked(&coin.coin_id()));
    assert_eq!(s.lane.live_count().await, 0, "the two disagree on the chain, so the lane let both go");
    let judged = write_standing_on(&s.lease, NET, &s.money, WriteCoins::one(coin.coin_id()), hint, Some(memo), Some(spend), landed, "test").await;
    assert_eq!(judged, None, "the writer's lookup has no answer either");
    assert!(s.lease.is_settling(&coin.coin_id()) && s.lease.holds_spend(spend));
    assert_eq!(s.chain.received().len(), sends, "nothing was sent while the two disagree");
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "nothing was built");

    s.chain.release(&s.b).await;
    s.new_lane();
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Pending);
    assert_eq!(s.lease.spend_of(&coin.coin_id()), Some(spend), "parked again under its own number");
    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "the probe pushed the saved bundle");
    let again = s.chain.farm().await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    assert_eq!(s.chain.fee_of(&bundle), PUBLISH_FEE);
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "one bundle, never built again");
    assert!(s.chain.unanswered().is_empty());
}

/// A dish's TAKE and a write from the mojo it gives, sent as one bundle
/// whose fee is the dish's alone: the gift is created and spent in one block,
/// and every lookup the resolver makes finds it. The reader opens the record
/// through the gift, its parent; the gift and the dish coin are listed spent
/// where they went; and the write is the child under the hint whose parent is
/// the gift.
#[tokio::test]
async fn an_ephemeral_coin_is_found_through_its_parent_by_every_lookup_the_resolver_makes() {
    let mut s = setup().await;
    let params = FaucetParams::for_room(NET, &ROOM_KEY);
    let dish = s.chain.fund(params.puzzle_hash(), 10 * PRICE, None);
    let filled = s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS).await;
    let (payer, node) = (wallet(10), iroh::SecretKey::generate());
    let gift = Coin::new(dish.coin_id(), our_puzzle_hash(&payer), GIFT_MOJOS);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let write = own_coin_to_itself(&payer, gift, hint, memo);
    let both = SpendBundle::aggregate(&[claim(&s, &params, dish, our_puzzle_hash(&payer)), write]);
    assert_eq!(s.chain.fee_of(&both), FEE_MOJOS);
    s.push(&payer, &both, (dish.coin_id(), filled)).await.unwrap();
    let spend = s.lease.spend_of(&dish.coin_id()).unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(s.chain.record(gift.coin_id()), Some((gift, landed, Some(landed))), "created and spent in one block");
    let rest = Coin::new(dish.coin_id(), params.puzzle_hash(), 9 * PRICE);
    let mut dished = vec![gift, rest];
    dished.sort_by_key(Coin::coin_id);
    assert_eq!(s.chain.children(dish.coin_id()), dished);

    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.iter().map(|f| (f.record.node_id.clone(), f.coin_id, f.confirmed_height)).collect::<Vec<_>>(), vec![(node.public().to_string(), Coin::new(gift.coin_id(), gift.puzzle_hash, GIFT_MOJOS).coin_id(), landed)]);
    let mut spent = spent_heights(&s.money, vec![dish.coin_id(), gift.coin_id()]).await.unwrap();
    spent.sort();
    let mut want = vec![(dish.coin_id(), landed), (gift.coin_id(), landed)];
    want.sort();
    assert_eq!(spent, want);
    assert_eq!(child_under_hint(&s.money, hint, gift.coin_id(), Some(memo_of(&both, hint))).await.unwrap(), HintChild::Confirmed { height: landed, judged_at: Some(landed) });
    s.reconcile().await;
    assert!(s.lease.is_settling(&dish.coin_id()) && s.lease.holds_spend(spend), "the TAKE's input settles as any spend's");
    assert!(s.chain.unanswered().is_empty());
}

/// Another spend of the coin a write of ours holds (signed by the same
/// wallet, a write under another contact key) lands first. The write reads
/// pending while the lease still holds its spend, every node calls the write
/// a double spend, and once the coin is spent SETTLED_DEPTH deep the lease
/// forgets the spend and the write reads dead: its coin went to another
/// spend of ours.
#[tokio::test]
async fn a_foreign_spend_of_a_coin_our_write_holds_is_seen_as_another_spend_of_ours() {
    let mut s = setup().await;
    let (payer, node) = (wallet(11), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let memo = memo_of(&bundle, hint);
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    let (_, other) = presence_write(&payer, &iroh::SecretKey::generate(), &[22u8; 32], coin, 0);
    s.chain.include_next(other);
    let spent = s.chain.farm().await;
    assert_eq!(s.chain.record(coin.coin_id()).unwrap().2, Some(spent));
    assert!(s.chain.mempool().is_empty(), "the block spent the write's coin, so the mempools let the write go");

    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Pending, "the lease still holds the spend");
    assert!(s.lease.is_settling(&coin.coin_id()));
    assert!(!s.money.spend_live(bundle.clone()).await.unwrap(), "a double spend everywhere: dead");
    assert_eq!(s.chain.acks_for(bundle.name()).split_off(2), vec![(FAILED, Some("DOUBLE_SPEND".to_string())); 2]);

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Dead("its coin went to another spend of ours"));
    assert!(!s.lease.holds_spend(spend));
    assert!(s.chain.unanswered().is_empty());
}

/// A write of ours lands and is confirmed, and then a reorganisation,
/// reaching one node late as real ones do, replaces its block by a fork whose
/// first block holds another write of ours from the same coin (the same
/// wallet, another contact key, so another hint). The new fork makes the
/// same coin at the same height, and a full node never deletes a hint row:
/// once both nodes have the fork, both list the coin under the old hint as
/// well as the new. The coin's parent spend is now the other write's, so a
/// reader opens nothing of ours under the old hint, and the writer's verdict
/// says so too: not confirmed — pending while the lease holds the spend, so
/// the Phone Book's green goes — for one agreed spend request more, and dead
/// once the coin is spent SETTLED_DEPTH deep, so the listing is written
/// again. The other write confirms under its own hint and memo. A node that
/// never took the old block has no stale row, and a lane on it and on one
/// that did settles the coin only the one lists by its id and its parent's
/// spend, which carries the other hint: the row is stale, the write absent,
/// and neither node is let go. The write's mark files its one coin as its
/// parked input too, and the wallet as its payer (stage 4 design §4.4); the
/// same mark as an older node saved it, with neither, is judged the same at
/// every step.
#[tokio::test]
async fn a_coin_made_again_under_another_hint_by_a_new_fork_does_not_confirm_the_write_the_old_fork_held() {
    let mut s = setup().await;
    let (payer, node) = (wallet(16), iroh::SecretKey::generate());
    let coin = s.chain.fund(our_puzzle_hash(&payer), PURSE, None);
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, coin, 0);
    let (other_hint, other) = presence_write(&payer, &iroh::SecretKey::generate(), &[22u8; 32], coin, 0);
    assert_ne!(hint, other_hint);
    let (memo, other_memo) = (memo_of(&bundle, hint), memo_of(&other, other_hint));
    let ours = written(&payer, coin);

    // Our write lands, and its mark is saved seen on chain.
    s.push(&payer, &bundle, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let write = MemoWrite { coins: WriteCoins::one(coin.coin_id()), acked: true, spend: Some(spend), memo, payer: Payer::of(&payer) };
    let made = NodePublishMark::written(0, 1, "a".into(), unix_now(), hint, &write, node.public().to_string());
    // The mark files the write's one coin as its parked input too, and the
    // wallet that paid as its payer (stage 4 design §4.4). The same mark as
    // an older node saved it, with neither, is judged the same at every step.
    let one = hex::encode(coin.coin_id());
    assert_eq!((made.coin_id.as_str(), made.parked.as_str(), made.payer.clone()), (one.as_str(), one.as_str(), Some(Payer::of(&payer).hex())));
    let older = |mark: &NodePublishMark| NodePublishMark { parked: String::new(), payer: None, ..mark.clone() };
    let word = presence_standing_on(&s.lease, NET, &s.money, &made).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false)));
    assert_eq!(presence_standing_on(&s.lease, NET, &s.money, &older(&made)).await, word, "an older node's mark of it, judged as before");
    let PresenceStep::Save(mark) = presence_step(&made, word, 0, landed) else { panic!("confirmed: saved") };
    assert!(mark.chain_seen && mark.confirmed_height == landed && mark.memo == hex::encode(memo), "{mark:?}");

    // The new fork, staged as a real one: node b is held on the old one while
    // node a takes it, and the lane gives no verdict while the two disagree.
    s.chain.hold(&s.b);
    let peak = s.chain.reorg_including(1, vec![other.clone()]).await;
    assert_eq!(peak, landed + 1);
    assert_eq!(s.chain.record(ours.coin_id()), Some((ours, landed, None)), "the same coin at the same height, made by the other write");
    s.reconcile().await;
    assert_eq!(presence_standing_on(&s.lease, NET, &s.money, &mark).await, None, "the two nodes disagree: no verdict");
    s.chain.release(&s.b).await;
    s.new_lane();

    // The stale row: both nodes list the coin under the old hint as under the
    // new. Its parent's spend at that height is the other write's, so a
    // reader opens nothing of ours.
    for h in [hint, other_hint] {
        let listed = s.money.coin_records_by_hint(h, None, true, None).await.unwrap();
        assert_eq!(listed.records.iter().map(|r| (r.coin, r.confirmed_block_index)).collect::<Vec<_>>(), vec![(ours, landed)], "under {h}");
    }
    let served = s.money.puzzle_and_solution(coin.coin_id(), landed).await.unwrap().expect("the coin was spent at that height");
    assert_eq!(served.solution, other.coin_spends[0].solution, "the other write's spend");
    assert!(read_ck(NET, &s.carrier, &CK, peak, unix_now(), &mut HashMap::new()).await.unwrap().is_empty(), "nothing of ours to read");

    // The verdict: not confirmed. The lease still holds the spend (settling),
    // so the write is pending, and the listing judged past its block lacks
    // it: the mark goes back to pending, the green with it. One agreed spend
    // request, of each node once, is what the check costs.
    s.reconcile().await;
    let asked = s.asked(ProtocolMessageTypes::RequestPuzzleSolution);
    let word = presence_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word, Some((WriteStanding::Pending, true)), "the coin under the hint carries the other write");
    assert_eq!(s.asked(ProtocolMessageTypes::RequestPuzzleSolution) - asked, 2, "the parent's spend, of each node once");
    assert_eq!(presence_standing_on(&s.lease, NET, &s.money, &older(&mark)).await, word, "an older node's mark of it, judged as before");
    let PresenceStep::Save(again) = presence_step(&mark, word, 0, peak) else { panic!("pending again: saved") };
    assert!(!again.chain_seen && again.confirmed_height == 0, "{again:?}");
    assert_eq!(s.standing(hint, coin.coin_id(), spend).await, WriteStanding::Pending, "an older node's mark, by the hint alone, is not confirmed either");
    assert_eq!(
        child_under_hint(&s.money, other_hint, coin.coin_id(), Some(other_memo)).await.unwrap(),
        HintChild::Confirmed { height: landed, judged_at: Some(peak) },
        "the other write is confirmed under its own hint and memo"
    );

    // Spent SETTLED_DEPTH deep, the lease lets the spend go: the write is
    // dead, and the listing is written again.
    s.chain.farm_blocks(SETTLED_DEPTH).await;
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), memo, spend).await, WriteStanding::Dead("its coin went to another spend of ours"));
    assert!(!s.lease.holds_spend(spend));
    let word = presence_standing_on(&s.lease, NET, &s.money, &again).await;
    assert_eq!(word, Some((WriteStanding::Dead("its coin went to another spend of ours"), false)), "the mark's own reader says so too");
    assert_eq!(presence_standing_on(&s.lease, NET, &s.money, &older(&again)).await, word, "an older node's mark of it, judged as before");
    assert_eq!(presence_step(&again, word, 0, s.chain.peak()), PresenceStep::Void("never landed — its coin went to another spend of ours".into()));

    // A node that never took the old block has the hint rows of the chain as
    // it stands, with no stale row: a lane on it and on node a settles the
    // coin only node a lists, by its id and its parent's spend.
    let late = s.chain.node().await;
    let fresh_lane = s.chain.lane(&s.a, &late);
    let fresh = PeerLane::new(fresh_lane.clone(), Trust::Agreed);
    let now = s.chain.peak();
    assert_eq!(
        child_under_hint(&fresh, hint, coin.coin_id(), Some(memo)).await.unwrap(),
        HintChild::Absent { judged_at: Some(now) },
        "one node lists the stale row, the other not: the spend carries the other hint, so the write is absent"
    );
    assert_eq!(fresh_lane.live_count().await, 2, "neither node was let go");
    assert!(s.chain.unanswered().is_empty());
}

/// A stale row under a room's inbox hint on one node only, planted by a
/// third party, as anyone holding the hint can with one spend in a block
/// that happens to be orphaned: node b is held while a block carrying the
/// third party's write under the inbox hint comes and goes, and the fork
/// that replaces it carries the same spend under another hint, which makes
/// the same coin. Node a lists the coin under the inbox hint, b does not.
/// The host's agreed inbox read asks both for the coin by id and for its
/// parent's spend, finds the row stale, reads the room's real knock, and
/// lets neither node go; and the knock's own verdict, our write judged
/// under the same hint by [`write_standing_on`], still settles: confirmed.
#[tokio::test]
async fn a_stale_inbox_row_on_one_node_hides_no_knock_lets_no_peer_go_and_our_knock_still_settles() {
    let mut s = setup().await;
    let host = iroh::SecretKey::generate();
    let host_kx = crate::chia_contact::kx_card_secret(&host);
    let ck_host = [32u8; 32];
    let req = KnockRequest {
        room: ROOM.into(),
        host: host.public().to_string(),
        ck_host,
        kx_host: crate::chia_contact::kx_public(&host_kx),
        attempts: 0,
    };
    let hint = knock_hint(NET, &req, &ROOM_KEY, 0);
    let (knocker, planter) = (wallet(17), wallet(18));
    let knocker_node = iroh::SecretKey::generate();
    let coin = s.chain.fund(our_puzzle_hash(&knocker), PURSE, None);
    let planted = s.chain.fund(our_puzzle_hash(&planter), PURSE, None);
    let funded = s.chain.farm().await;

    // Our knock lands under the inbox hint, issued at a fixed time the
    // host reads it at.
    let issued = 1_700_000_000;
    let ck_from = [42u8; 32];
    let memo = knock_memo(NET, &knocker_node, &req, &ROOM_KEY, 0, coin.coin_id(), Some(ck_from), issued).unwrap();
    let knock = our_memo(&knocker, coin, hint, memo);
    let digest = memo_of(&knock, hint);
    s.push(&knocker, &knock, (coin.coin_id(), funded)).await.unwrap();
    let spend = s.lease.spend_of(&coin.coin_id()).unwrap();
    let landed = s.chain.farm().await;

    // The plant: node b is held through the orphaned block, so node a alone
    // keeps its row; the new fork makes the same coin under another hint.
    let body = Bytes::new(vec![7u8; 64]);
    let elsewhere = Bytes32::new([43u8; 32]);
    let under_inbox = build_publish_bundle(NET, &planter, planted, hint, body.clone()).unwrap();
    let under_elsewhere = build_publish_bundle(NET, &planter, planted, elsewhere, body).unwrap();
    s.chain.hold(&s.b);
    s.chain.include_next(under_inbox);
    s.chain.farm().await;
    let peak = s.chain.reorg_including(1, vec![under_elsewhere]).await;
    s.chain.release(&s.b).await;
    let stale = written(&planter, planted);
    assert_eq!(s.chain.record(stale.coin_id()), Some((stale, peak - 1, None)), "the same coin, made again by the new fork");

    // The host reads the room's knock, and only it; the coin only node a
    // lists under the hint is asked of each node by id, once.
    let by_id = |s: &Setup| [&s.a, &s.b].map(|n| n.seen.lock().unwrap().iter().filter(|k| **k == ProtocolMessageTypes::RequestCoinState).count());
    let before = by_id(&s);
    let opened = read_inbox(NET, &s.money, &host_kx, &ck_host, &ROOM_KEY, ROOM, peak, issued, &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|f| (f.item.from, f.item.ck_from)).collect::<Vec<_>>(), vec![(knocker_node.public(), Some(ck_from))]);
    assert_eq!((opened[0].coin_id, opened[0].confirmed_height), (written(&knocker, coin).coin_id(), landed));
    let after = by_id(&s);
    assert_eq!([after[0] - before[0], after[1] - before[1]], [1, 1], "the one-sided coin, asked of each node by id, once");
    assert_eq!(s.lane.live_count().await, 2, "neither node was let go");
    let listed = s.money.coin_records_by_hint(hint, None, true, None).await.unwrap();
    assert_eq!(listed.records.iter().map(|r| r.coin).collect::<Vec<_>>(), vec![written(&knocker, coin)], "the lane itself leaves the stale row out");

    // Our knock's verdict, through the lookup behind it, settles.
    assert_eq!(s.standing_with_memo(hint, coin.coin_id(), digest, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(peak) });
    assert_eq!(s.lane.live_count().await, 2, "neither node was let go");
    assert!(s.chain.unanswered().is_empty());
}

/// A restart mid-write: one write parked and pushed, another parked whose
/// push never left (a stop between the two). The next run restores both
/// with their bundles; its first reconciliation asks the nodes about each,
/// which keeps the first in the mempool and puts the second there, and each
/// lands once, as built.
#[tokio::test]
async fn a_restart_mid_write_pushes_the_saved_bundle_and_writes_once() {
    let mut s = setup().await;
    let dir = Dir::new("restart");
    let path = dir.0.join("wallet_lease.json");
    let (payer, node) = (wallet(12), iroh::SecretKey::generate());
    let ours = our_puzzle_hash(&payer);
    let (first, second) = (s.chain.fund(ours, PURSE, None), s.chain.fund(ours, PURSE + 1000, None));
    let funded = s.chain.farm().await;
    let (hint, pushed) = presence_write(&payer, &node, &CK, first, 0);
    let (_, parked) = presence_write(&payer, &node, &CK, second, 0);

    let before = WalletLease::new();
    restore(&before, &path, &payer);
    push(&before, &s.money, &payer, &pushed, &[(first.coin_id(), funded)]).await.unwrap();
    park(&before, &payer, &parked, &[(second.coin_id(), funded)]);
    drop(before);
    assert_eq!(s.sent(), HashSet::from([pushed.name()]), "the second push never left");

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &payer);
    assert!(s.lease.is_parked(&first.coin_id()) && s.lease.is_parked(&second.coin_id()));
    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![pushed.name(), parked.name()]);
    let landed = s.chain.farm().await;
    let listed = s.money.coin_records_by_hint(hint, None, true, None).await.unwrap();
    let mut under: Vec<(Coin, u32)> = listed.records.iter().map(|r| (r.coin, r.confirmed_block_index)).collect();
    under.sort_by_key(|(c, _)| c.coin_id());
    let mut want = vec![(written(&payer, first), landed), (written(&payer, second), landed)];
    want.sort_by_key(|(c, _)| c.coin_id());
    assert_eq!(under, want, "each write once");
    assert_eq!(s.sent(), HashSet::from([pushed.name(), parked.name()]), "the saved bundles, never built again");
    s.reconcile().await;
    assert!(s.lease.is_settling(&first.coin_id()) && s.lease.is_settling(&second.coin_id()));
    assert!(s.chain.unanswered().is_empty());
}

/// A lane closed before its first request (Chia off) refuses the write,
/// which hands its coin back; a spend parked earlier stays parked through a
/// reconciliation; and every reader is refused. Neither node is dialled or
/// sent anything.
#[tokio::test]
async fn a_closed_lane_makes_no_connection_and_the_mock_chain_sees_nothing() {
    let mut s = setup().await;
    s.lane.close().await;
    let (payer, node) = (wallet(13), iroh::SecretKey::generate());
    let ours = our_puzzle_hash(&payer);
    let (first, second) = (s.chain.fund(ours, PURSE, None), s.chain.fund(ours, PURSE + 1000, None));
    let funded = s.chain.farm().await;
    let (hint, bundle) = presence_write(&payer, &node, &CK, first, 0);
    match s.push(&payer, &bundle, (first.coin_id(), funded)).await {
        Err(PushError::Rejected(why)) => assert!(why.contains(crate::chia_strict::OFF_WORDS), "{why}"),
        other => panic!("expected a rejection, got {other:?}"),
    }
    assert!(!s.lease.is_taken(&first.coin_id()));
    let (_, earlier) = presence_write(&payer, &node, &CK, second, 0);
    park(&s.lease, &payer, &earlier, &[(second.coin_id(), funded)]);
    s.reconcile().await;
    assert!(s.lease.is_parked(&second.coin_id()), "a refused lookup decides nothing");

    assert!(read_ck(NET, &s.carrier, &CK, funded, unix_now(), &mut HashMap::new()).await.is_err());
    let kx = crate::chia_contact::kx_card_secret(&node);
    assert!(read_inbox(NET, &s.carrier, &kx, &CK, &ROOM_KEY, ROOM, funded, unix_now(), &mut HashMap::new()).await.is_err());
    assert!(spent_heights(&s.money, vec![first.coin_id()]).await.is_err());
    assert!(child_under_hint(&s.money, hint, first.coin_id(), Some(memo_of(&bundle, hint))).await.is_err());
    assert!(s.carrier.peak_height().await.is_err());
    assert_eq!(s.chain.connections(), 0);
    assert!(s.asked_nothing());
    assert!(s.chain.received().is_empty());
}

/// Stage 4 design §4.1, §5.1 and §5.2, the table's first row: a burner
/// holding no coin is funded by the claim of the one ready lobby coin F in
/// its write's own bundle. The bundle is two spends, F's claim and the gift
/// g's, with one signature, the burner's over g, and the dish's fee, and both
/// spends run out at the claim's end; the body is
/// sealed knowing g, its coin's parent; F is parked under the burner as its
/// payer, never g, and the write names that payer; and the gift is counted
/// once in the fuse. While F is parked, the burner's next write waits and
/// nothing more is built. Once it lands, g is made and spent in one block,
/// F's remainder is back at the dish, and the resolver's reader opens the
/// record through g, its parent.
/// The write's verdict, by g under the hint and by F as its input, is
/// confirmed. The lease keeps F settling as the burner's spend, which would
/// hold back a burner nothing of which has landed (`holds_for`), and not this
/// one, whose next write claims a gift of its own
/// (`a_burner_claims_a_gift_of_its_own_for_every_write_and_spends_none_of_its_older_coins`).
#[tokio::test]
async fn a_claim_and_write_lands_and_the_resolver_opens_the_record_through_the_ephemeral_parent() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let (key, node) = (burner(30, 0), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let g = gift(&key, f);
    let written = burner_coin(&key, g.coin_id());
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let mut handed = None;
    let body = |parent: Bytes32| -> Result<Vec<u8>> {
        handed = Some(parent);
        Ok(memo)
    };
    let write = s.burner_write(&key, 0, hint, None, body, 1).await.unwrap();
    assert_eq!(handed, Some(g.coin_id()), "the body is sealed knowing g, its coin's parent");
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });
    assert!(write.acked);
    assert!(write.spend.is_some() && write.spend == s.lease.spend_of(&f.coin_id()), "F parked, under the write's spend");
    assert!(!s.lease.is_parked(&g.coin_id()), "never g");
    assert_eq!(write.payer, payer, "the write names the burner as its payer, the one F is parked under");
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "two spends: F's claim, then g's");
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee, "the dish pays the farmers");
    let ends = claim_start(s.chain.peak()) + lobby().window;
    for spend in &bundle.coin_spends {
        assert_eq!(bundle_ends(std::slice::from_ref(spend)), Some(ends), "each spend runs out at the claim's end");
    }
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g));
    assert_eq!(write.memo, memo_of(&bundle, hint), "the digest the write keeps is the one its readers take");
    assert_eq!(s.gifts(0), 1, "one gift counted");

    assert!(s.lease.outgoing_pending_for(payer));
    let again = s.burner_write(&key, 0, hint, None, |_| Ok(b"a second record".to_vec()), 2).await;
    assert_eq!(waited(&again), Some(BurnerWait::Held), "F still parked: the burner's next write waits");
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "nothing more built");
    assert_eq!(s.gifts(0), 1);

    let landed = s.chain.farm().await;
    assert_eq!(s.chain.record(g.coin_id()), Some((g, landed, Some(landed))), "g made and spent in one block");
    let mut dished = vec![g, Coin::new(f.coin_id(), lobby().puzzle_hash(), 9 * PRICE)];
    dished.sort_by_key(Coin::coin_id);
    assert_eq!(s.chain.children(f.coin_id()), dished, "g, and F's remainder back at the dish");
    assert_eq!(s.chain.children(g.coin_id()), vec![written]);
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(
        found.iter().map(|r| (r.record.node_id.clone(), r.coin_id, r.confirmed_height, r.hint)).collect::<Vec<_>>(),
        vec![(node.public().to_string(), written.coin_id(), landed, hint)],
        "the record, opened through its parent g"
    );
    assert_eq!(
        child_under_hint(&s.money, hint, g.coin_id(), Some(write.memo)).await.unwrap(),
        HintChild::Confirmed { height: landed, judged_at: Some(landed) }
    );
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(
        s.lease.is_settling(&f.coin_id()) && s.lease.holds_for(payer) && !s.lease.outgoing_pending_for(payer),
        "F settling as the burner's: no gift while it settles, and the burner's own writes go"
    );
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the reorg row: a claim and write lands and is
/// confirmed, and a reorganization replaces its block by a fork whose first
/// block holds a stranger's claim of the dish coin F1 (and makes another
/// lobby coin, F2). The saved bundle is dead, a double spend at every node.
/// The write reads pending while the lease keeps its bundle settling, and
/// the burner, holding no coin, is not funded again meanwhile (§5.2): the
/// fork could still go and bring the bundle back. Once F1 is spent
/// SETTLED_DEPTH deep the write reads dead, its dish coin gone to another
/// claim, and the burner's next write is
/// built again from F2, its body sealed knowing the new gift g2. It lands
/// and is read through g2. The fuse gave the dead bundle's gift back, so
/// the burner has one gift counted, as it has one landed.
#[tokio::test]
async fn a_reorg_that_gives_the_dish_coin_to_another_claimer_has_the_write_built_again_from_another_coin() {
    let mut s = setup().await;
    // What one claim takes, so it leaves no rest that could come to be ready.
    let (f1, _) = ready_dish(&s, 1).await;
    let (key, node) = (burner(31, 0), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let g1 = gift(&key, f1);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(memo), 1).await.unwrap();
    let saved = s.chain.received().last().cloned().expect("the write was sent");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.lease.is_settling(&f1.coin_id()));

    let f2 = s.chain.fund(lobby().puzzle_hash(), PRICE, None);
    let stranger = Bytes32::new([0x57; 32]);
    let peak = s.chain.reorg_including(1, vec![claim(&s, &lobby(), f1, stranger)]).await;
    assert_eq!(peak, landed + 1);
    assert_eq!(s.chain.record(f1.coin_id()).unwrap().2, Some(landed), "F1 spent at the same height, by the stranger's claim");
    assert_eq!(s.chain.children(f1.coin_id()), vec![Coin::new(f1.coin_id(), stranger, 1)]);
    assert_eq!(s.chain.record(g1.coin_id()), None, "g1 is on no chain");
    assert_eq!(s.chain.record(f2.coin_id()), Some((f2, landed, None)));
    let acks = s.chain.acks_for(saved.name()).len();
    assert!(!s.money.spend_live(saved.clone()).await.unwrap(), "a double spend everywhere: dead");
    assert_eq!(s.chain.acks_for(saved.name()).split_off(acks), vec![(FAILED, Some("DOUBLE_SPEND".to_string())); 2]);

    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Pending, "the lease still holds the bundle");
    assert!(s.lease.is_settling(&f1.coin_id()) && s.lease.holds_for(payer));
    let waiting = s.burner_write(&key, 0, hint, None, |_| Ok(b"not yet".to_vec()), 2).await;
    assert_eq!(waited(&waiting), Some(BurnerWait::Settling), "no coin, and a bundle of its settling: no second gift yet");
    assert_eq!(s.gifts(0), 1);

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Dead("its dish coin went to another claim"));
    assert!(!s.lease.holds_for(payer));

    let (again_hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    assert_eq!(again_hint, hint);
    let mut handed = None;
    let body = |parent: Bytes32| -> Result<Vec<u8>> {
        handed = Some(parent);
        Ok(memo)
    };
    let second = s.burner_write(&key, 0, hint, None, body, 3).await.unwrap();
    let g2 = gift(&key, f2);
    assert_ne!(g2, g1);
    assert_eq!(handed, Some(g2.coin_id()), "sealed again, to the new gift");
    assert_eq!(second.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() });
    assert_eq!(s.gifts(0), 1, "the dead bundle's gift given back, the new one counted");
    let rebuilt = s.chain.received().last().cloned().expect("the write was sent");
    let again = s.chain.farm().await;
    let found = read_ck(NET, &s.carrier, &CK, again, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(
        found.iter().map(|r| (r.record.node_id.clone(), r.coin_id, r.confirmed_height)).collect::<Vec<_>>(),
        vec![(node.public().to_string(), burner_coin(&key, g2.coin_id()).coin_id(), again)],
        "the record, through g2"
    );
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    assert_eq!(s.sent(), HashSet::from([saved.name(), rebuilt.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the reorg row, and §14 (5): a claim and write lands
/// and is confirmed, and a reorganization drops its block, F still on the
/// chain. F and g read as they were before the claim (F unspent, g on no
/// chain), the write reads pending, and the lease parks the bundle again
/// under its own number, F the one input it lists, so its probe pushes the
/// saved two-spend bundle again, one signature and the same fee, as built. The
/// burner's next write meanwhile waits, and no second gift is counted. The
/// bundle lands on the new fork, with the same g, and is confirmed and read
/// there.
#[tokio::test]
async fn a_reorg_drops_a_claim_and_write_and_the_lease_pushes_its_saved_two_spend_bundle_again_until_it_lands() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let (key, node) = (burner(32, 0), iroh::SecretKey::generate());
    let g = gift(&key, f);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let write = s.burner_write(&key, 0, hint, None, |_| Ok(memo), 1).await.unwrap();
    let spend = write.spend.expect("parked under a spend");
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.lease.is_settling(&f.coin_id()));

    let peak = s.chain.reorg(1).await;
    assert_eq!(peak, landed + 1);
    assert_eq!(s.chain.record(f.coin_id()).unwrap().2, None, "F's claim is undone");
    assert_eq!(s.chain.record(g.coin_id()), None, "g is on no chain");
    assert!(s.chain.children(f.coin_id()).is_empty() && s.chain.mempool().is_empty());
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Pending);
    assert!(s.lease.is_parked(&f.coin_id()) && s.lease.holds_spend(spend), "parked again under its own number");
    assert!(!s.lease.is_parked(&g.coin_id()));

    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "the probe pushed the saved bundle");
    let waiting = s.burner_write(&key, 0, hint, None, |_| Ok(b"not yet".to_vec()), 2).await;
    assert_eq!(waited(&waiting), Some(BurnerWait::Held));
    assert_eq!(s.gifts(0), 1, "no second gift");

    let again = s.chain.farm().await;
    assert_eq!(again, landed + 2);
    assert_eq!(s.chain.record(g.coin_id()), Some((g, again, Some(again))), "the same g, made and spent on the new fork");
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    let found = read_ck(NET, &s.carrier, &CK, again, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.iter().map(|r| (r.coin_id, r.confirmed_height)).collect::<Vec<_>>(), vec![(burner_coin(&key, g.coin_id()).coin_id(), again)]);
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "one bundle, never built again");
    assert_eq!(bundle.coin_spends.len(), 2);
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g));
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the mempool-full row, for a claim and write. A
/// mempool full of spends that pay more refuses its bundle, which reads as
/// the chain busy ([`ChainWait::Busy`]), a wait: F is handed back and no
/// gift is counted. Once it clears, the write is built again, the same
/// bundle with nothing added to its fee, and lands. A second burner's claim and write
/// is taken, probed while it waits in the mempool, and then evicted from a
/// full one, whose refusal is no final word: its dish coin stays parked,
/// and the burner's next write waits. Once the mempool clears, the probe
/// pushes the saved two-spend bundle, which lands as built.
#[tokio::test]
async fn a_full_mempool_holds_a_claim_and_write_and_it_lands_as_built_once_cleared() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let key = burner(33, 0);
    let g = gift(&key, f);
    let hint = Bytes32::new([0x52; 32]);
    let body = b"a first record, held by a full mempool".to_vec();
    s.chain.set_full_of(FULL_OF);
    let first = body.clone();
    let turned_away = s.burner_write(&key, 0, hint, None, move |_| Ok(first), 1).await;
    let why = refused(&turned_away).expect("every peer refused the push");
    assert!(why.contains("INVALID_FEE_LOW_FEE"), "{why}");
    let e = turned_away.as_ref().err().expect("refused");
    assert_eq!(chain_wait(e), Some(ChainWait::Busy), "the nodes' own refusal reads as the chain busy: {e:#}");
    assert!(is_typed_wait(e), "a wait: nothing is wrong with the write");
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");
    assert!(s.chain.mempool().is_empty());

    s.chain.set_full(false);
    let write = s.burner_write(&key, 0, hint, None, move |_| Ok(body), 2).await.unwrap();
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "built again, the same bundle: nothing added to its fee");
    assert_eq!(bundle.coin_spends.len(), 2);
    let landed = s.chain.farm().await;
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee);
    assert_eq!(s.chain.children(g.coin_id()), vec![burner_coin(&key, g.coin_id())]);
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.gifts(0), 1);

    let (f2, _) = ready_dish(&s, 1).await;
    let other = burner(34, 0);
    let held = s.burner_write(&other, 0, hint, None, |_| Ok(b"a second burner's record".to_vec()), 3).await.unwrap();
    assert_eq!(held.coins.parked, f2.coin_id());
    let second = s.chain.received().last().cloned().expect("the write was sent");
    s.reconcile().await;
    assert!(s.lease.is_parked(&f2.coin_id()), "live in the mempool");
    s.chain.evict_all();
    s.chain.set_full_of(FULL_OF);
    s.reconcile().await;
    assert!(s.lease.is_parked(&f2.coin_id()), "a full mempool is no final word");
    let full = (FAILED, Some("INVALID_FEE_LOW_FEE".to_string()));
    assert_eq!(s.chain.acks_for(second.name()).split_off(4), vec![full; 2]);
    s.chain.farm().await;
    assert_eq!(s.chain.record(f2.coin_id()).unwrap().2, None);
    let waiting = s.burner_write(&other, 0, hint, None, |_| Ok(b"not yet".to_vec()), 4).await;
    assert_eq!(waited(&waiting), Some(BurnerWait::Held), "its dish coin is still parked");
    assert_eq!(s.gifts(0), 2, "one gift per burner");

    s.chain.set_full(false);
    s.reconcile().await;
    assert_eq!(s.chain.mempool(), vec![second.name()], "the probe pushed the saved bundle");
    let again = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, held.coins, held.memo, held.spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    assert_eq!((second.coin_spends.len(), s.chain.fee_of(&second)), (2, lobby().fee), "two spends, nothing added to the fee");
    assert_eq!(s.sent(), HashSet::from([bundle.name(), second.name()]), "the saved bundle, never built again");
    assert!(s.chain.unanswered().is_empty());
}

/// A write no farmer takes, whole. The farmers ask more than the dish pays,
/// so a burner's claim and write waits in the mempools, block after block,
/// and its key's next write waits on it (`BurnerWait::Held`). At the end its
/// claim carries the mempools drop it, and [`RUN_OUT_MARGIN`] blocks later the
/// lease lets it go: its dish coin F and its key are free, and the next write
/// is built anew from F, with the gift that ran out given back to the fuse,
/// so one is counted. Once the farmers ask what the dish pays, that one lands.
#[tokio::test]
async fn a_write_no_farmer_takes_runs_out_and_frees_its_dish_coin_and_its_key_and_is_written_again() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let key = burner(36, 0);
    let hint = Bytes32::new([0x36; 32]);
    s.chain.set_farmers_ask(FULL_OF);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record no farmer takes".to_vec()), 1).await.unwrap();
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    let ends = bundle_ends(&bundle.coin_spends).expect("it runs out");
    s.chain.farm_to(ends - 1).await;
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "in the mempools to its last block");
    s.chain.farm_to(ends + RUN_OUT_MARGIN - 1).await;
    assert!(s.chain.mempool().is_empty(), "and dropped at its end");
    let held = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record beside it".to_vec()), 2).await;
    assert_eq!(waited(&held), Some(BurnerWait::Held), "a block short of the margin: the lease still holds it");
    assert!(s.lease.is_parked(&f.coin_id()));

    s.chain.farm().await;
    let second = s.burner_write(&key, 0, hint, None, |_| Ok(b"the record, written again".to_vec()), 3).await.expect("run out: the key and the dish coin are free");
    assert_eq!((second.coins, first.coins.parked), (WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, f.coin_id()), "from the same dish coin");
    assert_ne!(second.memo, first.memo, "built anew");
    assert_eq!(s.gifts(0), 1, "the gift that ran out was given back");
    let again = s.chain.received().last().cloned().expect("the write was sent again");
    assert!(bundle_ends(&again.coin_spends).is_some_and(|later| later > ends + RUN_OUT_MARGIN), "with an end of its own");

    s.chain.set_farmers_ask(FARMERS_ASK);
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.sent(), HashSet::from([bundle.name(), again.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// A write past its end by the chain's height, with no transaction block at
/// the end or past it: the next one may still take it, so the lease holds it
/// however many blocks come, and its key's next write waits (built from the
/// dish coin the first may still spend, it would be a second write beside
/// it). The write lands in that block, once. A second write is closed by a
/// transaction block past its end that leaves it out, and is let go when that
/// block is [`RUN_OUT_MARGIN`] deep, by blocks of either kind.
#[tokio::test]
async fn a_write_past_its_end_is_held_until_a_transaction_block_closes_it() {
    let mut s = setup().await;
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    let key = burner(37, 0);
    let hint = Bytes32::new([0x37; 32]);
    s.chain.set_farmers_ask(FULL_OF);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record in a gap".to_vec()), 1).await.unwrap();
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    let ends = bundle_ends(&bundle.coin_spends).expect("it runs out");
    s.chain.farm_to(ends - 1).await;
    s.chain.farm_non_transaction(4 * RUN_OUT_MARGIN).await;
    let held = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record beside it".to_vec()), 2).await;
    assert_eq!(waited(&held), Some(BurnerWait::Held), "thirty blocks past the margin: no transaction block has closed it");
    assert!(s.lease.is_parked(&first.coins.parked));
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "and the mempools hold it");

    s.chain.set_farmers_ask(FARMERS_ASK);
    let landed = s.chain.farm().await;
    assert!(landed > ends + RUN_OUT_MARGIN);
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!((s.gifts(0), s.sent()), (1, HashSet::from([bundle.name()])), "one write, one gift");

    s.chain.set_farmers_ask(FULL_OF);
    let second = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record left out".to_vec()), 3).await.unwrap();
    assert_eq!(second.coins.parked, left_of(&dish, &[first.coins.parked]).coin_id());
    let ends = bundle_ends(&s.chain.received().last().expect("sent").coin_spends).expect("it runs out");
    s.chain.farm_to(ends - 1).await;
    s.chain.farm_non_transaction(RUN_OUT_MARGIN).await;
    let closed = s.chain.farm().await;
    s.chain.farm_non_transaction(RUN_OUT_MARGIN - 1).await;
    let held = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record beside it".to_vec()), 4).await;
    assert_eq!(waited(&held), Some(BurnerWait::Held), "the block that closed it is one short of deep enough");
    assert_eq!(s.chain.farm_non_transaction(1).await, closed + RUN_OUT_MARGIN);
    let third = s.burner_write(&key, 0, hint, None, |_| Ok(b"the record, written again".to_vec()), 5).await.expect("closed for good: the key and the dish coin are free");
    assert_eq!(third.coins.parked, second.coins.parked, "from the same dish coin");
    assert_eq!(s.gifts(0), 2, "the gift that ran out was given back");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1 and §5.2: every write of a burner claims a gift of
/// its own, since the 1-mojo coins its writes leave it have nothing to pay
/// the farmers with. Right after its first write lands, while the lease still
/// keeps F settling, its next one claims another ready lobby coin: F2's claim
/// and the new gift's spend, its own signature over that gift, the burner
/// named as its payer, and a second gift counted. Settled SETTLED_DEPTH deep,
/// with a lobby coin ready and the fuse blown for the era, its next write
/// waits as any burner's does. The coins its two writes made stay at the
/// burner, unspent.
#[tokio::test]
async fn a_burner_claims_a_gift_of_its_own_for_every_write_and_spends_none_of_its_older_coins() {
    let mut s = setup().await;
    let (dish, _) = ready_dishes(&s, &[1, 1, 1]).await;
    let key = burner(35, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x53; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a first record".to_vec()), 1).await.unwrap();
    let written = burner_coin(&key, first.coins.parent);
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.lease.is_settling(&first.coins.parked) && s.lease.holds_for(payer));

    let mut handed = None;
    let body = |parent: Bytes32| -> Result<Vec<u8>> {
        handed = Some(parent);
        Ok(b"a rewrite".to_vec())
    };
    let rewrite = s.burner_write(&key, 0, hint, None, body, 2).await.unwrap();
    let f2 = *dish.iter().find(|c| c.coin_id() == rewrite.coins.parked).expect("another lobby coin, parked");
    assert_ne!(f2.coin_id(), first.coins.parked);
    let g2 = gift(&key, f2);
    assert_eq!(handed, Some(g2.coin_id()), "the body is sealed knowing the new gift");
    assert_eq!(rewrite.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() });
    assert_eq!(rewrite.spend, s.lease.spend_of(&f2.coin_id()));
    assert_eq!(rewrite.payer, payer, "the rewrite names the burner as its payer");
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f2, g2], "F2's claim, then g2's spend");
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g2));
    assert_eq!(s.gifts(0), 2, "a second gift");
    let next = burner_coin(&key, g2.coin_id());
    let rewritten = s.chain.farm().await;
    assert_eq!(s.chain.children(g2.coin_id()), vec![next]);
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee);
    assert_eq!(s.judge_split(hint, rewrite.coins, rewrite.memo, rewrite.spend).await, WriteStanding::Confirmed { height: rewritten, seen_at: Some(rewritten) });

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    s.reconcile().await;
    assert!(!s.lease.holds_for(payer), "settled: the lease holds nothing of the burner's");
    s.preset_fuse(0, strangers(MAX_GIFTS_PER_ERA));
    let blown = s.burner_write(&key, 0, hint, None, |_| Ok(b"a rewrite past a blown fuse".to_vec()), 3).await;
    assert_eq!(waited(&blown), Some(BurnerWait::FuseBlown { era: 0 }), "the fuse holds back every write");
    let spare = left_of(&dish, &[first.coins.parked, f2.coin_id()]);
    assert!(unspent(&s, spare) && !s.lease.is_taken(&spare.coin_id()), "the ready lobby coin, left alone");
    for (coin, at) in [(written, landed), (next, rewritten)] {
        assert_eq!(s.chain.record(coin.coin_id()), Some((coin, at, None)), "a coin the burner's write left, never spent");
    }
    assert_eq!(s.sent().len(), 2, "two writes, two gifts");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the crash row, for a claim and write: a stop between
/// the parking and the push. The bundle was built and parked under the
/// burner as its payer and never sent; the next run restores the lease with
/// the money wallet, reads the burner back as the payer of the spend that
/// parks F, and so holds the burner's next write. Its reconciliation pushes
/// the saved two-spend bundle, which lands once: F gives one gift, and the
/// one bundle sent is the one built before the stop.
#[tokio::test]
async fn a_restart_mid_claim_and_write_pushes_the_saved_two_spend_bundle_and_funds_the_burner_once() {
    let mut s = setup().await;
    let dir = Dir::new("restart-claim");
    let path = dir.0.join("wallet_lease.json");
    let money = wallet(36);
    let (key, node) = (burner(36, 0), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let (f, made) = ready_dish(&s, 10).await;
    let g = gift(&key, f);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let built = built_by_hand(&s, &key, (f, made), 0, hint, memo);

    let before = WalletLease::new();
    restore(&before, &path, &money);
    park_for(&before, payer, &built.bundle, &[(f.coin_id(), made)]);
    drop(before);
    assert!(s.chain.received().is_empty(), "the push never left");

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &money);
    assert!(s.lease.is_parked(&f.coin_id()) && !s.lease.is_parked(&g.coin_id()));
    assert!(s.lease.outgoing_pending_for(payer) && !s.lease.outgoing_pending_for(Payer::of(&money)), "the burner, read back from the file as the payer");
    let waiting = s.burner_write(&key, 0, hint, None, |_| Ok(b"not yet".to_vec()), 1).await;
    assert_eq!(waited(&waiting), Some(BurnerWait::Held), "the restored spend holds the burner's writes");
    assert_eq!(s.chain.mempool(), vec![built.bundle.name()], "its reconciliation pushed the saved bundle");

    let landed = s.chain.farm().await;
    let mut dished = vec![g, Coin::new(f.coin_id(), lobby().puzzle_hash(), 9 * PRICE)];
    dished.sort_by_key(Coin::coin_id);
    assert_eq!(s.chain.children(f.coin_id()), dished, "one gift");
    assert_eq!(s.chain.children(g.coin_id()), vec![built.written]);
    let spend = s.lease.spend_of(&f.coin_id());
    assert!(spend.is_some());
    assert_eq!(s.judge_split(hint, built.coins, built.memo, spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.sent(), HashSet::from([built.bundle.name()]), "the saved bundle, never built again");
    assert!(s.lease.is_settling(&f.coin_id()));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1, the knock row: the burner writer hands its body g's
/// id, the parent its coin will name, so a knock sealed in the body binds
/// the carrier it lands as. The knock, written from its own burner K(h)
/// under the gate (held while its body is sealed, let go after), opens for
/// the host, with the knocker's contact key. A control knock built by hand
/// from another dish coin, sealed to that dish coin's id (the input the
/// lease parks) rather than to its gift, lands under the same hint and does
/// not open. The knock book's entry for the write (§4.4) files g as its coin
/// id, F as its parked input and the knock burner as its payer: its coins
/// read back as the write's and are confirmed at the height it landed, and
/// the book confirms the entry by g under the hint.
#[tokio::test]
async fn a_claim_and_write_hands_its_body_the_gift_so_a_knock_sealed_in_it_opens_for_the_host() {
    let mut s = setup().await;
    s.past_the_hold();
    let host = iroh::SecretKey::generate();
    let host_kx = crate::chia_contact::kx_card_secret(&host);
    let ck_host = [33u8; 32];
    let req = KnockRequest {
        room: ROOM.into(),
        host: host.public().to_string(),
        ck_host,
        kx_host: crate::chia_contact::kx_public(&host_kx),
        attempts: 0,
    };
    let hint = knock_hint(NET, &req, &ROOM_KEY, 0);
    let (knocker_node, forger_node) = (iroh::SecretKey::generate(), iroh::SecretKey::generate());
    let key = knock_burner(&BurnerRoot::of(&MoneyKey::new(wallet(37)), NET), NET, &req, &ROOM_KEY, 0);
    let control_key = knock_burner(&BurnerRoot::of(&MoneyKey::new(wallet(38)), NET), NET, &req, &ROOM_KEY, 0);
    let (coins, made) = ready_dishes(&s, &[10, 10]).await;
    let (f, f2) = (coins[0], coins[1]);
    let issued = unix_now();
    let ck_from = [43u8; 32];

    let sealed_to_f2 = knock_memo(NET, &forger_node, &req, &ROOM_KEY, 0, f2.coin_id(), None, issued).unwrap();
    let control = built_by_hand(&s, &control_key, (f2, made), 0, hint, sealed_to_f2);
    push_for(&s.lease, &s.money, Payer::of_burner(&control_key), &control.bundle, &[(f2.coin_id(), made)]).await.unwrap();

    let gate = tokio::sync::Mutex::new(());
    let body = |parent: Bytes32| {
        assert!(gate.try_lock().is_err(), "the body is sealed under the gate");
        knock_memo(NET, &knocker_node, &req, &ROOM_KEY, 0, parent, Some(ck_from), issued)
    };
    let write = s.burner_write(&key, 0, hint, Some(&gate), body, 1).await.unwrap();
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "the dish coin the control left");
    assert!(gate.try_lock().is_ok(), "the gate is let go");
    let landed = s.chain.farm().await;
    let listed = s.money.coin_records_by_hint(hint, None, true, None).await.unwrap();
    assert_eq!(listed.records.len(), 2, "both knocks are under the host's inbox hint");

    let opened = read_inbox(NET, &s.carrier, &host_kx, &ck_host, &ROOM_KEY, ROOM, landed, issued, &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| (o.item.from, o.item.ck_from)).collect::<Vec<_>>(), vec![(knocker_node.public(), Some(ck_from))]);
    assert_eq!((opened[0].coin_id, opened[0].confirmed_height), (burner_coin(&key, g.coin_id()).coin_id(), landed));
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    // The knock book's entry files the write whole (§4.4): g as its coin id,
    // F as its parked input and the knock burner as its payer. Read back, its
    // coins are the write's, its verdict is the write's, and the book
    // confirms it by g under the hint, never by F.
    let entry = sent_knock_of(&req, 0, hint, &write, issued);
    let (g_hex, f_hex, hint_hex) = (hex::encode(g.coin_id()), hex::encode(f.coin_id()), hex::encode(hint));
    assert_eq!(
        (entry.coin_id.as_str(), entry.parked.as_str(), entry.payer.clone()),
        (g_hex.as_str(), f_hex.as_str(), Some(Payer::of_burner(&key).hex())),
        "the entry files g, F and the knock burner"
    );
    let filed = WriteCoins::filed(&entry.coin_id, &entry.parked);
    assert_eq!(filed, Some(write.coins), "the entry's coins read back as the write's");
    let digest = crate::chia_resolve::parse_hex32(&entry.memo).expect("the entry keeps its memo's digest");
    assert_eq!(s.judge_split(hint, filed.unwrap(), digest, entry.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let mut book = KnockBook::default();
    book.record_sent(entry);
    assert!(book.knocked_this_era(&req.host, 0));
    assert!(!book.confirm_sent(&f_hex, &hint_hex, landed), "the book names the entry by g, not by its dish coin");
    assert!(book.confirm_sent(&g_hex, &hint_hex, landed), "confirmed by g under the hint");
    assert_eq!(book.sent.iter().map(|k| k.confirmed_height).collect::<Vec<_>>(), vec![landed]);
    assert!(book.pending_sent().is_empty());
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1 and §4.4, the marks: a burner's write filed in
/// the presence mark and the beacon mark names its two coins and its payer,
/// the gift g as its coin id, the dish coin F as its parked input and the
/// burner. Each mark's own reader judges it: pending in the mempool, then
/// confirmed at the height it landed, by its coin under the hint, which
/// names g as its parent. The presence step saves it as seen on chain and the
/// beacon step as confirmed, both coins and the payer kept. A landed write
/// reads confirmed whatever its parked input says; that the readers ask
/// about F is shown by a write that dies, in the stranger-claim test below.
/// The burner's rewrite, with a gift of its own from another dish coin, is
/// filed with its own two coins and is confirmed at its own height.
#[tokio::test]
async fn a_burners_write_filed_in_its_mark_is_confirmed_by_its_gift_under_the_hint_and_so_is_its_rewrite() {
    let mut s = setup().await;
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    let (key, node) = (burner(54, 0), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key).hex();
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let write = s.burner_write(&key, 0, hint, None, |_| Ok(memo), 1).await.unwrap();
    let f = *dish.iter().find(|c| c.coin_id() == write.coins.parked).expect("a lobby coin, parked");
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });

    // One write filed in both marks under its hint, so that each reader
    // judges the coins and the hint its own mark names. The beacon's own
    // writer from its key B is shown further down ([`Setup::beacon`]).
    let mark = NodePublishMark::written(0, 1, "a".into(), unix_now(), hint, &write, node.public().to_string());
    let beacon = BeaconMark::written(0, unix_now(), hint, &write, node.public().to_string());
    let (g_hex, f_hex) = (hex::encode(g.coin_id()), hex::encode(f.coin_id()));
    let filed = (g_hex.as_str(), f_hex.as_str(), Some(payer.as_str()));
    assert_eq!((mark.coin_id.as_str(), mark.parked.as_str(), mark.payer.as_deref()), filed, "the presence mark files g, F and the burner");
    assert_eq!((beacon.coin_id.as_str(), beacon.parked.as_str(), beacon.payer.as_deref()), filed, "and so does the beacon mark");
    s.reconcile().await;
    let pending = Some((WriteStanding::Pending, false));
    assert_eq!(presence_standing_on(&s.lease, NET, &s.money, &mark).await, pending, "in the mempool, F parked");
    assert_eq!(beacon_standing_on(&s.lease, NET, &s.money, &beacon).await, pending);

    let landed = s.chain.farm().await;
    s.reconcile().await;
    let confirmed = Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false));
    let word = presence_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word, confirmed, "g under the hint: confirmed");
    let PresenceStep::Save(seen) = presence_step(&mark, word, 0, landed) else { panic!("confirmed: saved") };
    assert!(seen.chain_seen && seen.confirmed_height == landed, "{seen:?}");
    assert_eq!((seen.coin_id.as_str(), seen.parked.as_str(), seen.payer.as_deref()), filed, "saved with its coins and its payer");
    let word = beacon_standing_on(&s.lease, NET, &s.money, &beacon).await;
    assert_eq!(word, confirmed);
    let BeaconStep::Save(saved) = beacon_step(&beacon, word, 0, landed) else { panic!("confirmed: saved") };
    assert!(saved.confirmed && saved.confirmed_height == landed, "{saved:?}");
    assert_eq!((saved.coin_id.as_str(), saved.parked.as_str(), saved.payer.as_deref()), filed, "saved with its coins and its payer");

    // The rewrite claims the other dish coin, and its mark files that coin
    // and its own gift.
    let (again_hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    assert_eq!(again_hint, hint);
    let rewrite = s.burner_write(&key, 0, hint, None, |_| Ok(memo), 2).await.unwrap();
    let f2 = left_of(&dish, &[f.coin_id()]);
    let g2 = gift(&key, f2);
    assert_eq!(rewrite.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "a gift of its own");
    let rewritten_mark = NodePublishMark::written(0, 2, "a".into(), unix_now(), hint, &rewrite, node.public().to_string());
    let (g2_hex, f2_hex) = (hex::encode(g2.coin_id()), hex::encode(f2.coin_id()));
    assert_eq!(
        (rewritten_mark.coin_id.as_str(), rewritten_mark.parked.as_str(), rewritten_mark.payer.as_deref()),
        (g2_hex.as_str(), f2_hex.as_str(), Some(payer.as_str())),
        "the rewrite's mark files its own two coins, and the burner"
    );
    let rewritten = s.chain.farm().await;
    assert!(rewritten > landed);
    s.reconcile().await;
    let word = presence_standing_on(&s.lease, NET, &s.money, &rewritten_mark).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: rewritten, seen_at: Some(rewritten) }, false)));
    let PresenceStep::Save(seen) = presence_step(&rewritten_mark, word, 0, rewritten) else { panic!("confirmed: saved") };
    assert!(seen.chain_seen && seen.confirmed_height == rewritten && seen.writes == 2, "{seen:?}");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4 and §10, a lost race read through the marks: our
/// claim and write is filed in the presence mark and the beacon mark, and a
/// stranger's claim of its dish coin F lands first. Both readers say pending
/// while the lease keeps the bundle settling, and once F is spent
/// SETTLED_DEPTH deep, dead, its dish coin gone to another claim (the claim
/// is keyless, so this is no spend of ours and no other copy's either,
/// [`WriteStanding::for_coins`]): the presence step voids its mark and the
/// beacon step forgets its own, so each is due again. The same marks
/// without their parked input, one coin read back as both, read pending for
/// ever and are kept, which would block the beacon for the era: g is on no
/// chain and the lease never parked it, so nothing the chain or the lease
/// says of it can ever settle the write. That is why a mark files F.
#[tokio::test]
async fn a_burners_write_whose_dish_coin_a_stranger_claimed_reads_dead_from_its_mark_once_settled_and_pending_for_ever_without_its_parked_input() {
    let mut s = setup().await;
    // What one claim takes, so the stranger's leaves no rest at the dish.
    let (f, _) = ready_dish(&s, 1).await;
    let (key, node) = (burner(55, 0), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let g = gift(&key, f);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let write = s.burner_write(&key, 0, hint, None, |_| Ok(memo), 1).await.unwrap();
    // One write filed in both marks, as in the test before: each reader
    // judges the coins and the hint its own mark names.
    let mark = NodePublishMark::written(0, 1, "a".into(), unix_now(), hint, &write, node.public().to_string());
    let beacon = BeaconMark::written(0, unix_now(), hint, &write, node.public().to_string());
    let (g_hex, f_hex) = (hex::encode(g.coin_id()), hex::encode(f.coin_id()));
    assert_eq!((mark.coin_id.as_str(), mark.parked.as_str()), (g_hex.as_str(), f_hex.as_str()));
    assert_eq!((beacon.coin_id.as_str(), beacon.parked.as_str()), (g_hex.as_str(), f_hex.as_str()));
    let one_coin = NodePublishMark { parked: String::new(), ..mark.clone() };
    let one_coin_beacon = BeaconMark { parked: String::new(), ..beacon.clone() };

    let stranger = Bytes32::new([0x65; 32]);
    s.chain.include_next(claim(&s, &lobby(), f, stranger));
    s.chain.farm().await;
    assert_eq!(s.chain.children(f.coin_id()), vec![Coin::new(f.coin_id(), stranger, 1)], "the stranger's claim took F");
    assert!(s.chain.mempool().is_empty(), "the block spent F, so the mempools let our bundle go");
    assert_eq!(s.chain.record(g.coin_id()), None, "g is on no chain");
    s.reconcile().await;
    let pending = Some((WriteStanding::Pending, false));
    assert_eq!(presence_standing_on(&s.lease, NET, &s.money, &mark).await, pending, "the lease still holds the bundle");
    assert_eq!(beacon_standing_on(&s.lease, NET, &s.money, &beacon).await, pending);
    assert!(s.lease.is_settling(&f.coin_id()) && s.lease.holds_for(payer));

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    s.reconcile().await;
    assert!(!s.lease.holds_for(payer), "settled: the lease let the bundle go");
    let peak = s.chain.peak();
    let dead = Some((WriteStanding::Dead("its dish coin went to another claim"), false));
    let never_landed = "never landed — its dish coin went to another claim".to_string();
    let word = presence_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word, dead, "F spent with no coin of ours under the hint");
    assert_eq!(presence_step(&mark, word, 0, peak), PresenceStep::Void(never_landed.clone()), "void: the listing is due again");
    let word = beacon_standing_on(&s.lease, NET, &s.money, &beacon).await;
    assert_eq!(word, dead);
    assert_eq!(beacon_step(&beacon, word, 0, peak), BeaconStep::Forget(never_landed), "forgotten: the beacon is due again");

    // Without F: g unspent and unknown to the lease, so pending, and kept so,
    // however deep the chain grows.
    for _ in 0..2 {
        let word = presence_standing_on(&s.lease, NET, &s.money, &one_coin).await;
        assert_eq!(word, pending, "judged at g alone, the write never settles");
        assert_eq!(presence_step(&one_coin, word, 0, s.chain.peak()), PresenceStep::Keep);
        let word = beacon_standing_on(&s.lease, NET, &s.money, &one_coin_beacon).await;
        assert_eq!(word, pending);
        assert_eq!(beacon_step(&one_coin_beacon, word, 0, s.chain.peak()), BeaconStep::Keep);
        s.chain.farm_blocks(SETTLED_DEPTH).await;
        s.reconcile().await;
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4, a write the SSF wallet paid for in a version before
/// stage 4 PR 12 ([`Setup::money_listing`]), as this version's lease and
/// marks hold it: wallet W's listing spends W's one coin to itself and
/// names W as its payer, the payer the lease parked it under. Its
/// mark files W's hex as the payer and the coin as both of its coins. While
/// the bundle is in the mempool the lease holds it for W, as a parked spend
/// and for a gift, and for no other wallet; once it lands it still holds it
/// for W's gift while it settles, but not for W's next write. The resolver
/// reads the record back under the era's hint, and the mark's own reader
/// confirms it.
#[tokio::test]
async fn a_money_presence_write_files_the_wallet_as_its_payer_and_the_lease_holds_it_for_the_wallet() {
    let mut s = setup().await;
    let (w, node) = (wallet(70), iroh::SecretKey::generate());
    let (paid_by, other) = (Payer::of(&w), Payer::of(&wallet(71)));
    let coin = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    s.chain.farm().await;
    let at = unix_now();
    let (hint, write) = s.money_listing(&w, &node, 0, &entries(), at).await.unwrap();
    assert_eq!(hint, Bytes32::new(chia_lane::derive_ck_hint(NET, &CK, 0)), "the era's listing hint under the contact key");
    assert_eq!(write.payer, paid_by, "the wallet pays");
    assert_eq!(write.coins, WriteCoins::one(coin.coin_id()), "its one coin, spent to itself");
    assert!(write.acked);
    assert_eq!(write.spend, s.lease.spend_of(&coin.coin_id()));
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.chain.mempool(), vec![bundle.name()]);
    assert_eq!(write.memo, memo_of(&bundle, hint));

    let mark = NodePublishMark::written(0, 1, "a".into(), at, hint, &write, node.public().to_string());
    let (one, w_hex) = (hex::encode(coin.coin_id()), paid_by.hex());
    assert_eq!(
        (mark.coin_id.as_str(), mark.parked.as_str(), mark.payer.as_deref()),
        (one.as_str(), one.as_str(), Some(w_hex.as_str())),
        "the mark files the one coin as both, and the wallet as its payer"
    );
    assert!(s.lease.outgoing_pending_for(paid_by) && s.lease.holds_for(paid_by), "parked for the wallet");
    assert!(!s.lease.outgoing_pending_for(other) && !s.lease.holds_for(other), "and for no other wallet");

    let landed = s.chain.farm().await;
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].record.node_id, node.public().to_string());
    assert_eq!((found[0].coin_id, found[0].confirmed_height, found[0].hint), (written(&w, coin).coin_id(), landed, hint));
    s.reconcile().await;
    let word = presence_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false)), "its mark's reader confirms it");
    assert!(s.lease.is_settling(&coin.coin_id()));
    assert!(s.lease.holds_for(paid_by) && !s.lease.outgoing_pending_for(paid_by), "settling: held for a gift, not for the next write");
    assert!(!s.lease.holds_for(other));
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "one write");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4 and §5.2: the TAKE marker can outlive its TAKE and
/// name a dish coin F1 the lease holds no more, and no burner ever claims
/// that coin. Over sixteen seeds the claim picks F2, the other ready lobby
/// coin, every time, though the same seeds pick F1 too when the marker is
/// not asked. A burner's write then parks F2, and with F1 the only coin no
/// spend holds, another burner's write finds no coin ready. The marker
/// stays as it was, for testnet TAKE.
#[tokio::test]
async fn a_stale_take_marker_never_lets_a_burner_claim_its_dish_coin() {
    let mut s = setup().await;
    s.past_the_hold();
    let (coins, made) = ready_dishes(&s, &[10, 10]).await;
    let (f1, f2) = (coins[0], coins[1]);
    let money = wallet(39);
    let take = claim(&s, &lobby(), f1, our_puzzle_hash(&money));
    let parking = park_for(&s.lease, Payer::of(&money), &take, &[(f1.coin_id(), made)]);
    s.lease.mark_incoming(f1.coin_id()).unwrap();
    s.lease.unpark(&parking);
    assert!(s.lease.is_incoming_marker(&f1.coin_id()) && !s.lease.is_taken(&f1.coin_id()), "the TAKE gone, its marker left");

    let key = burner(40, 0);
    let ph = key.puzzle_hash();
    let marked_or_taken = |id: &Bytes32| s.lease.is_taken(id) || s.lease.is_incoming_marker(id);
    let mut unmarked = HashSet::new();
    for seed in 0..16 {
        let picked = claim_to(NET, &s.money, ph, marked_or_taken, &mut StdRng::seed_from_u64(seed)).await.unwrap();
        assert_eq!(picked.dish.coin, f2, "seed {seed}: never the marker's coin");
        let control = claim_to(NET, &s.money, ph, |id: &Bytes32| s.lease.is_taken(id), &mut StdRng::seed_from_u64(seed)).await.unwrap();
        unmarked.insert(control.dish.coin);
    }
    assert_eq!(unmarked, HashSet::from([f1, f2]), "unasked, the marker's coin is picked too");
    assert!(s.chain.received().is_empty(), "a claim is built, never pushed");

    let write = s.burner_write(&key, 0, Bytes32::new([0x54; 32]), None, |_| Ok(b"a record".to_vec()), 1).await.unwrap();
    assert_eq!(write.coins.parked, f2.coin_id());
    let other = s.burner_write(&burner(41, 0), 0, Bytes32::new([0x55; 32]), None, |_| Ok(b"another record".to_vec()), 2).await;
    assert_eq!(waited(&other), Some(BurnerWait::NoCoinReady), "F1 marked and F2 parked: no coin ready");
    assert!(!knock_attempt_counts(other.as_ref().err().unwrap()), "a dry dish is no knock attempt (§5.2)");
    assert!(s.lease.is_incoming_marker(&f1.coin_id()) && !s.lease.is_taken(&f1.coin_id()), "the marker stays as it was");
    assert_eq!(s.chain.received().iter().map(SpendBundle::name).collect::<HashSet<_>>().len(), 1, "one bundle sent");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2, the fuse: with [`MAX_GIFTS_PER_ERA`] gifts counted
/// in era 0, a burner's write waits, naming the era, though a lobby
/// coin is ready; nothing is sent and no lobby coin parked. The fuse counts
/// per era, so in era 1 the next era's burner is funded.
#[tokio::test]
async fn the_fuse_stops_the_gift_past_its_last_and_sends_nothing() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    s.preset_fuse(0, strangers(MAX_GIFTS_PER_ERA));
    let hint = Bytes32::new([0x56; 32]);
    let blown = s.burner_write(&burner(42, 0), 0, hint, None, |_| Ok(b"one gift too many".to_vec()), 1).await;
    assert_eq!(waited(&blown), Some(BurnerWait::FuseBlown { era: 0 }));
    assert!(!knock_attempt_counts(blown.as_ref().err().unwrap()), "a blown fuse is no knock attempt (§5.2)");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()), "no lobby coin parked");
    assert_eq!(s.gifts(0), MAX_GIFTS_PER_ERA);

    let next_era = s.burner_write(&burner(42, 1), 1, hint, None, |_| Ok(b"the next era's first gift".to_vec()), 2).await.unwrap();
    assert_eq!(next_era.coins.parked, f.coin_id(), "a new era opens the fuse");
    assert_eq!((s.gifts(1), s.chain.received().iter().map(SpendBundle::name).collect::<HashSet<_>>().len()), (1, 1));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, a lost race whose two bundles both reached a mempool,
/// and §5.2, the fuse: our claim and write is taken, and a stranger's claim
/// of its dish coin F lands first, so our bundle never lands. Its gift was
/// counted when it left, the last the era allows ([`MAX_GIFTS_PER_ERA`]),
/// which blows the fuse for every other burner. While the lease keeps the
/// bundle settling, the burner holding no coin is not funded again. Once F is
/// spent SETTLED_DEPTH deep, the bundle reads dead and the lease lets it go,
/// and the burner's next write gives its gift back to the fuse and is funded
/// from another coin, F2, counted once: the fuse is full again, and the other
/// burners still wait.
#[tokio::test]
async fn a_claim_and_write_a_strangers_claim_beat_gives_its_gift_back_to_the_fuse_and_its_burner_is_funded_again() {
    let mut s = setup().await;
    s.past_the_hold();
    let (f, _) = ready_dish(&s, 1).await;
    s.preset_fuse(0, strangers(MAX_GIFTS_PER_ERA - 1));
    let key = burner(43, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x58; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record that never lands".to_vec()), 1).await.unwrap();
    let lost = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.gifts(0), MAX_GIFTS_PER_ERA, "counted as it left: the era's last");
    let fresh = burner(44, 0);
    let blown = s.burner_write(&fresh, 0, hint, None, |_| Ok(b"another burner".to_vec()), 2).await;
    assert_eq!(waited(&blown), Some(BurnerWait::FuseBlown { era: 0 }));

    let f2 = s.chain.fund(lobby().puzzle_hash(), PRICE, None);
    let stranger = Bytes32::new([0x59; 32]);
    s.chain.include_next(claim(&s, &lobby(), f, stranger));
    let beaten = s.chain.farm().await;
    assert_eq!(s.chain.children(f.coin_id()), vec![Coin::new(f.coin_id(), stranger, 1)], "the stranger's claim took F");
    assert!(s.chain.mempool().is_empty(), "the block spent F, so the mempools let our bundle go");
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Pending, "the lease still holds the bundle");
    assert!(s.lease.is_settling(&f.coin_id()));
    let settling = s.burner_write(&key, 0, hint, None, |_| Ok(b"not yet".to_vec()), 3).await;
    assert_eq!(waited(&settling), Some(BurnerWait::Settling));
    assert_eq!(s.gifts(0), MAX_GIFTS_PER_ERA, "nothing given back while the bundle could still land");

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Dead("its dish coin went to another claim"));
    assert!(!s.lease.holds_for(payer));
    let mut handed = None;
    let body = |parent: Bytes32| -> Result<Vec<u8>> {
        handed = Some(parent);
        Ok(b"a record from F2".to_vec())
    };
    let second = s.burner_write(&key, 0, hint, None, body, 4).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(handed, Some(g2.coin_id()));
    assert_eq!(second.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() });
    assert_eq!(s.gifts(0), MAX_GIFTS_PER_ERA, "the dead bundle's gift given back, the new one counted");
    let still = s.burner_write(&fresh, 0, hint, None, |_| Ok(b"another burner".to_vec()), 5).await;
    assert_eq!(waited(&still), Some(BurnerWait::FuseBlown { era: 0 }), "the fuse is full again");

    let landed = s.chain.farm().await;
    assert!(landed > beaten);
    assert_eq!(s.chain.children(g2.coin_id()), vec![burner_coin(&key, g2.coin_id())]);
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let rebuilt = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.sent(), HashSet::from([lost.name(), rebuilt.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2 and §5.4, a stray beside a redirected claim: a peer
/// we push to reads the burner's puzzle hash in our bundle, pays strays of
/// 2 mojos and of 0 there, and has F's claim, re-solved to its own address,
/// land first, which costs it nothing. Our claim and write dies on a spent
/// F, its gift counted as it left. Neither stray is a sign that something of
/// the burner's landed, which would have left a coin of 1 mojo there, and the
/// gift itself, asked for by its id, is on no chain. So once F is spent
/// SETTLED_DEPTH deep and the lease lets the
/// bundle go, the burner's next write gives the dead gift back and is
/// funded from F2, and the era has one gift counted, not two: a peer that
/// redirects our claims again and again delays the listing but never fills
/// the fuse, however many pages of strays it pays there up to
/// [`MAX_FAUCET_PAGES`] (the next test). The strays are never spent.
#[tokio::test]
async fn a_stray_at_a_burner_keeps_no_dead_gift_counted_once_a_redirected_claim_kills_its_bundle() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let key = burner(52, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x61; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record a peer redirects".to_vec()), 1).await.unwrap();
    let lost = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.gifts(0), 1, "counted as it left");

    let mut strays = vec![s.chain.fund(key.puzzle_hash(), 2, None), s.chain.fund(key.puzzle_hash(), 0, None)];
    strays.sort_by_key(Coin::coin_id);
    let f2 = s.chain.fund(lobby().puzzle_hash(), PRICE, None);
    let peer = Bytes32::new([0x62; 32]);
    s.chain.include_next(claim(&s, &lobby(), f, peer));
    let redirected = s.chain.farm().await;
    assert_eq!(s.chain.children(f.coin_id()), vec![Coin::new(f.coin_id(), peer, 1)], "F's claim went to the peer");
    let listed = s.money.coin_records_by_puzzle_hash(key.puzzle_hash(), 0, true, None).await.unwrap();
    let mut at_burner: Vec<(Coin, bool)> = listed.records.iter().map(|r| (r.coin, r.spent)).collect();
    at_burner.sort_by_key(|(coin, _)| coin.coin_id());
    assert_eq!(at_burner, strays.iter().map(|stray| (*stray, false)).collect::<Vec<_>>(), "the burner's whole listing: the two strays");
    assert!(!listed.truncated);
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Pending, "the lease still holds the bundle");
    let settling = s.burner_write(&key, 0, hint, None, |_| Ok(b"not yet".to_vec()), 2).await;
    assert_eq!(waited(&settling), Some(BurnerWait::Settling), "the strays are no write of its own, and its bundle still settles");
    assert_eq!(s.gifts(0), 1);

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Dead("its dish coin went to another claim"));
    assert!(!s.lease.holds_for(payer) && !s.lease.holds_spend_at(key.puzzle_hash()), "the lease let the bundle go");
    let second = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record from F2".to_vec()), 3).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(second.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "funded again from F2, beside the strays");
    assert_eq!(s.gifts(0), 1, "the dead gift given back and the new one counted: one, not two");

    let landed = s.chain.farm().await;
    assert_eq!(s.chain.children(g2.coin_id()), vec![burner_coin(&key, g2.coin_id())]);
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    for stray in strays {
        assert_eq!(s.chain.record(stray.coin_id()), Some((stray, redirected, None)), "a stray, never spent");
    }
    let rebuilt = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.sent(), HashSet::from([lost.name(), rebuilt.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2 and §5.4, strays past one page: the redirect of the
/// test before, with four strays of 2 mojos and of 0 paid to the burner in
/// blocks of their own, and nodes that answer two coins a page, as a full
/// node with a low `max_subscribe_response_items` or the redirecting peer
/// itself may. The burner's listing then comes in two pages, the first cut
/// short with a cursor. The writer follows the cursor and finds no coin of 1
/// mojo, and the fuse asks for the gift by its id, whatever else sits at the
/// burner, so the dead gift is given back: the next write is funded from F2
/// and the era has one gift counted, not two.
#[tokio::test]
async fn strays_past_one_page_at_a_burner_keep_no_dead_gift_counted() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let key = burner(57, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x63; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record a peer redirects".to_vec()), 1).await.unwrap();
    assert_eq!(s.gifts(0), 1, "counted as it left");

    let f2 = s.chain.fund(lobby().puzzle_hash(), PRICE, None);
    let peer = Bytes32::new([0x64; 32]);
    s.chain.include_next(claim(&s, &lobby(), f, peer));
    s.chain.farm().await;
    assert_eq!(s.chain.children(f.coin_id()), vec![Coin::new(f.coin_id(), peer, 1)], "F's claim went to the peer");
    let mut strays = Vec::new();
    for amount in [2, 0, 2, 0] {
        strays.push(s.chain.fund(key.puzzle_hash(), amount, None));
        s.chain.farm().await;
    }
    s.chain.farm_blocks(SETTLED_DEPTH).await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Dead("its dish coin went to another claim"));
    assert!(!s.lease.holds_for(payer) && !s.lease.holds_spend_at(key.puzzle_hash()), "the lease let the bundle go");

    s.chain.set_page_limit(2);
    let page = s.money.coin_records_by_puzzle_hash(key.puzzle_hash(), 0, true, None).await.unwrap();
    assert!(page.truncated && page.next_cursor.is_some(), "the burner's first page is cut short, with a cursor");
    assert!(page.records.iter().all(|r| r.coin.amount != GIFT_MOJOS), "and holds strays only");
    let second = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record from F2".to_vec()), 2).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(second.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "funded again from F2, beside the strays");
    assert_eq!(s.gifts(0), 1, "the dead gift given back and the new one counted: one, not two");

    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    for stray in strays {
        let (coin, _, spent) = s.chain.record(stray.coin_id()).expect("the stray is on chain");
        assert_eq!((coin, spent), (stray, None), "a stray, never spent");
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the lost race whose loser is refused: a stranger's
/// claim of the dish coin F waits in the mempools, and a block that carries
/// it comes just as our claim and write is sent, so every node refuses ours
/// as a double spend. The refusal hands F back, and no gift is counted. The
/// burner's next write claims another lobby coin, F2, which has come to be
/// ready, and lands.
#[tokio::test]
async fn a_claim_and_write_that_loses_the_race_for_its_dish_coin_is_refused_handed_back_and_written_again_from_another_coin() {
    let mut s = setup().await;
    let f = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    // F2 one block younger, so it is ready one block after F.
    let f2 = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS - 1).await;
    let key = burner(45, 0);
    let hint = Bytes32::new([0x5a; 32]);
    let stranger = Bytes32::new([0x5b; 32]);
    let theirs = claim(&s, &lobby(), f, stranger);
    s.money.push_tx(theirs.clone()).await.unwrap();
    s.chain.block_before(ProtocolMessageTypes::SendTransaction);

    let lost = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record that loses the race".to_vec()), 1).await;
    assert!(!s.chain.reorg_staged(), "the block came as our bundle was sent");
    let why = refused(&lost).expect("every peer refused the push");
    assert_eq!(why.matches("DOUBLE_SPEND").count(), 2, "{why}");
    assert!(knock_attempt_counts(lost.as_ref().err().unwrap()), "a push every peer refused is a knock attempt (§5.2)");
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert!(!s.lease.outgoing_pending_for(Payer::of_burner(&key)));
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");
    let mut taken = vec![Coin::new(f.coin_id(), stranger, 1), Coin::new(f.coin_id(), lobby().puzzle_hash(), 9 * PRICE)];
    taken.sort_by_key(Coin::coin_id);
    assert_eq!(s.chain.children(f.coin_id()), taken, "the stranger's claim took F");
    let lost_name = s.chain.received().last().map(SpendBundle::name).expect("the write was sent");

    // A block every connection has filed, so the lane's peak is the chain's.
    s.chain.farm().await;
    let write = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record from F2".to_vec()), 2).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(write.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "another coin");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    assert_eq!(s.chain.children(g2.coin_id()), vec![burner_coin(&key, g2.coin_id())]);
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let landed_name = s.chain.received().last().map(SpendBundle::name).expect("the write was sent");
    assert_eq!(s.sent(), HashSet::from([theirs.name(), lost_name, landed_name]), "the stranger's claim, and our two");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, an ephemeral parent not served, the inferred risk of
/// §4.1: a claim and write lands, and then neither node serves g's spend.
/// F reads spent, the write's verdict stays pending (the coin under the hint
/// names g, whose spend nobody shows), and the reader opens nothing: the
/// failure the claim-and-write self-test and the drill's step 3 look for,
/// which §10's fallback (PR 10) would answer. Once the nodes serve g's spend
/// again, the same lookups confirm the write and open its record.
#[tokio::test]
async fn a_claim_and_write_whose_ephemeral_parent_no_node_serves_reads_pending_and_opens_nothing() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let (key, node) = (burner(46, 0), iroh::SecretKey::generate());
    let g = gift(&key, f);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let write = s.burner_write(&key, 0, hint, None, |_| Ok(memo), 1).await.unwrap();
    let bundle = s.chain.received().last().cloned().expect("the write was sent");
    let landed = s.chain.farm().await;
    for n in [&s.a, &s.b] {
        s.chain.serve_spend_on(n, g.coin_id(), None);
    }

    assert_eq!(spent_heights(&s.money, vec![f.coin_id()]).await.unwrap(), vec![(f.coin_id(), landed)], "F reads spent");
    assert_eq!(child_under_hint(&s.money, hint, g.coin_id(), Some(write.memo)).await.unwrap(), HintChild::Unknown);
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Pending);
    assert!(read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap().is_empty(), "nothing opens");

    let g_spend = bundle.coin_spends.iter().find(|cs| cs.coin == g).cloned().expect("the bundle spends g");
    for n in [&s.a, &s.b] {
        s.chain.serve_spend_on(n, g.coin_id(), Some(g_spend.clone()));
    }
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.iter().map(|r| (r.record.node_id.clone(), r.coin_id)).collect::<Vec<_>>(), vec![(node.public().to_string(), burner_coin(&key, g.coin_id()).coin_id())]);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2, the fuse, and §10, a burner spent elsewhere: a gift
/// that landed is never given back. A burner's claim and write lands and
/// settles, and then its coin is spent to another puzzle hash by a holder of
/// its key that is not this lease (a cloned folder, or a stolen W). The
/// burner now holds no coin and the lease nothing of its. Its next write is
/// funded as every write is (§5.2; for the listing's key the pause of §10
/// comes first,
/// `a_lease_that_kept_no_records_adopts_what_its_key_spent_and_a_coin_swept_elsewhere_is_told_and_then_written_past`),
/// and the first gift stays counted, since the chain lists it spent, by the
/// write it paid for: two gifts landed through us, two counted. Only a gift
/// the chain does not list, or lists unspent, as in the lost-race tests, is
/// given back.
#[tokio::test]
async fn a_landed_gift_stays_counted_when_its_burners_coin_is_later_spent_elsewhere() {
    let mut s = setup().await;
    let (coins, _) = ready_dishes(&s, &[1, 1]).await;
    let key = burner(47, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x5c; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a first record".to_vec()), 1).await.unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    s.chain.farm_blocks(SETTLED_DEPTH).await;
    s.reconcile().await;
    assert!(!s.lease.holds_for(payer), "settled: the lease holds nothing of the burner's");
    assert_eq!(s.gifts(0), 1);

    let written = burner_coin(&key, first.coins.parent);
    let elsewhere = Bytes32::new([0x5d; 32]);
    s.chain.include_next(spent_elsewhere(&key, written, elsewhere));
    let gone = s.chain.farm().await;
    assert_eq!(s.chain.record(written.coin_id()).unwrap().2, Some(gone), "the burner's coin spent outside the lease");
    assert_eq!(s.chain.children(written.coin_id()), vec![Coin::new(written.coin_id(), elsewhere, 1)]);
    assert!(!s.lease.is_taken(&written.coin_id()));

    let second = s.burner_write(&key, 0, hint, None, |_| Ok(b"funded again".to_vec()), 2).await.unwrap();
    let spare = coins.into_iter().find(|c| c.coin_id() != first.coins.parked).expect("the other lobby coin");
    assert_eq!(second.coins, WriteCoins { parent: gift(&key, spare).coin_id(), parked: spare.coin_id() }, "funded from the other coin");
    assert_eq!(s.gifts(0), 2, "the landed gift is not given back: two gifts, two counted");
    let again = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4 and §5.2, the gift rule's second guard: the payer the
/// lease filed for a spend can be lost (a rollback rewrites
/// wallet_lease.json without `payer`, §8 (6)), and the spend then reads as
/// the money address's. The burner writer still knows its burner's bundles
/// by their spends at the burner's puzzle hash, and its coins by their own
/// ids. A claim and write parked, its payer lost, holds the burner's next
/// write though two more lobby coins are ready. Once it lands the burner
/// writes again, with the next gift, and that rewrite parked, its payer lost
/// too, holds the write after it. No two bundles of the burner's are ever in
/// flight at once.
#[tokio::test]
async fn a_burner_bundle_whose_payer_a_rollback_lost_still_holds_the_burners_next_write() {
    let mut s = setup().await;
    let dir = Dir::new("rollback-payer");
    let path = dir.0.join("wallet_lease.json");
    let money = wallet(48);
    restore(&s.lease, &path, &money);
    let (coins, _) = ready_dishes(&s, &[1, 1, 1]).await;
    let key = burner(48, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x5e; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a first record".to_vec()), 1).await.unwrap();
    let pushed = s.chain.received().last().cloned().expect("the write was sent");
    let free = |s: &Setup| coins.iter().filter(|c| !s.lease.is_taken(&c.coin_id()) && unspent(s, **c)).count();

    roll_back(&mut s, &path, &money);
    assert!(s.lease.is_parked(&first.coins.parked));
    assert!(!s.lease.outgoing_pending_for(payer) && !s.lease.holds_for(payer), "the payer lost: no payer record holds the burner");
    assert!(s.lease.outgoing_pending_for(Payer::of(&money)), "the money address's, as the file now reads");
    assert!(s.lease.parks_spend_at(key.puzzle_hash()), "the saved bundle spends g, at the burner");
    let held = s.burner_write(&key, 0, hint, None, |_| Ok(b"a second gift".to_vec()), 2).await;
    assert_eq!(waited(&held), Some(BurnerWait::Held), "the burner's bundle, known by its spend");
    assert_eq!(free(&s), 2, "neither of the other lobby coins claimed");
    assert_eq!(s.sent(), HashSet::from([pushed.name()]), "no second gift built");
    assert_eq!(s.gifts(0), 1);

    let landed = s.chain.farm().await;
    let written = burner_coin(&key, first.coins.parent);
    assert_eq!(s.chain.record(written.coin_id()), Some((written, landed, None)));
    let rewrite = s.burner_write(&key, 0, hint, None, |_| Ok(b"a rewrite".to_vec()), 3).await.unwrap();
    assert_eq!(s.gifts(0), 2, "the rewrite's own gift");
    let rewritten = s.chain.received().last().cloned().expect("the rewrite was sent");

    roll_back(&mut s, &path, &money);
    assert!(s.lease.is_parked(&rewrite.coins.parked) && !s.lease.outgoing_pending_for(payer), "the rewrite's payer lost too");
    let held = s.burner_write(&key, 0, hint, None, |_| Ok(b"a gift beside the rewrite".to_vec()), 4).await;
    assert_eq!(waited(&held), Some(BurnerWait::Held), "the rewrite's bundle, known by its spend");
    assert_eq!(free(&s), 1, "the last lobby coin, not claimed");
    assert_eq!(s.sent(), HashSet::from([pushed.name(), rewritten.name()]), "no gift built beside the rewrite");
    assert_eq!(s.gifts(0), 2);

    s.chain.farm().await;
    assert_eq!(s.chain.children(rewrite.coins.parent), vec![burner_coin(&key, rewrite.coins.parent)], "the rewrite lands");
    assert_eq!(s.chain.record(written.coin_id()), Some((written, landed, None)), "beside the first write's coin, never spent");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4 and §5.2, the gift rule's second guard on a SETTLING
/// bundle: a stranger's claim of the dish coin F lands first, so our claim
/// and write never lands, and the lease keeps it settling while a
/// reorganization could still bring it back (§10). A rollback then loses
/// its payer (§8 (6)), and the spend reads as the money address's, so no
/// payer record holds the burner. The burner holds no coin, and its puzzle
/// hash never held one, so the fuse would give its gift back and a second
/// gift would follow; but the settling bundle still spends g at the
/// burner's puzzle hash, so the burner's next write waits as settling,
/// though a spare lobby coin is ready: nothing new is sent and the fuse is
/// unchanged. Once F is spent SETTLED_DEPTH deep the lease lets the bundle
/// go, and the next write gives the dead gift back and is funded from the
/// spare coin, one gift counted.
#[tokio::test]
async fn a_settling_burner_bundle_whose_payer_a_rollback_lost_still_holds_back_a_second_gift() {
    let mut s = setup().await;
    let dir = Dir::new("rollback-settling");
    let path = dir.0.join("wallet_lease.json");
    let money = wallet(53);
    restore(&s.lease, &path, &money);
    let (coins, _) = ready_dishes(&s, &[1, 1]).await;
    let key = burner(53, 0);
    let payer = Payer::of_burner(&key);
    let hint = Bytes32::new([0x63; 32]);
    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record that never lands".to_vec()), 1).await.unwrap();
    let lost = s.chain.received().last().cloned().expect("the write was sent");
    let f = coins.iter().copied().find(|c| c.coin_id() == first.coins.parked).expect("F, a lobby coin");
    let spare = coins.iter().copied().find(|c| c.coin_id() != f.coin_id()).expect("the other lobby coin");
    assert_eq!(s.gifts(0), 1);

    let stranger = Bytes32::new([0x64; 32]);
    s.chain.include_next(claim(&s, &lobby(), f, stranger));
    s.chain.farm().await;
    assert_eq!(s.chain.children(f.coin_id()), vec![Coin::new(f.coin_id(), stranger, 1)], "the stranger's claim took F");
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Pending, "the lease still holds the bundle");
    assert!(s.lease.is_settling(&f.coin_id()) && s.lease.holds_for(payer));

    roll_back(&mut s, &path, &money);
    assert!(s.lease.is_settling(&f.coin_id()), "still settling, as the file kept it");
    assert!(!s.lease.holds_for(payer), "the payer lost: no payer record holds the burner");
    assert!(s.lease.holds_for(Payer::of(&money)), "the money address's, as the file now reads");
    assert!(
        !s.lease.parks_spend_at(key.puzzle_hash()) && s.lease.holds_spend_at(key.puzzle_hash()),
        "nothing parked, and the settling bundle spends g, at the burner"
    );
    let held = s.burner_write(&key, 0, hint, None, |_| Ok(b"a second gift".to_vec()), 2).await;
    assert_eq!(waited(&held), Some(BurnerWait::Settling), "the burner's settling bundle, known by its spend");
    assert!(!s.lease.is_taken(&spare.coin_id()), "the spare lobby coin never claimed");
    assert_eq!(s.sent(), HashSet::from([lost.name()]), "no second gift built");
    assert_eq!(s.gifts(0), 1, "the fuse unchanged");

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    s.reconcile().await;
    assert!(!s.lease.is_settling(&f.coin_id()) && !s.lease.holds_spend_at(key.puzzle_hash()), "settled: the lease let the bundle go");
    let second = s.burner_write(&key, 0, hint, None, |_| Ok(b"a record from the spare coin".to_vec()), 3).await.unwrap();
    assert_eq!(second.coins, WriteCoins { parent: gift(&key, spare).coin_id(), parked: spare.coin_id() }, "funded again, from the spare coin");
    assert_eq!(s.gifts(0), 1, "the dead gift given back, the new one counted");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, second.coins, second.memo, second.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let rebuilt = s.chain.received().last().cloned().expect("the write was sent");
    assert_eq!(s.sent(), HashSet::from([lost.name(), rebuilt.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2, failing closed: a burner whose coin listing is cut
/// short cannot tell that it holds no coin, so it is not funded. Strays of 2
/// mojos paid to its puzzle hash (anyone can, §5.4) fill the listing past
/// [`MAX_FAUCET_PAGES`] pages of one coin each, and none is what a write of
/// its own leaves. The write waits, typed, which is no knock attempt; nothing
/// is sent, the ready lobby coin is left alone and no gift is counted.
#[tokio::test]
async fn a_burner_whose_coin_listing_is_cut_short_is_not_funded() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let key = burner(49, 0);
    for _ in 0..=MAX_FAUCET_PAGES {
        s.chain.fund(key.puzzle_hash(), 2, None);
    }
    s.chain.farm().await;
    s.chain.set_page_limit(1);
    let cut = s.burner_write(&key, 0, Bytes32::new([0x5f; 32]), None, |_| Ok(b"a record".to_vec()), 1).await;
    assert_eq!(waited(&cut), Some(BurnerWait::ListingCutShort));
    assert!(!knock_attempt_counts(cut.as_ref().err().unwrap()), "a listing cut short is no knock attempt (§5.2)");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()), "no lobby coin parked");
    assert_eq!(s.gifts(0), 0);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2 and §10: a claim and write whose push goes
/// unanswered may be in a mempool, so it is a write, `acked` false, with F
/// parked under the burner, and its gift is counted as it left, as an
/// acknowledged one's is. The burner's next write waits for it. The push
/// had reached the nodes, so the next block carries it, and the write is
/// confirmed and read back: one bundle, one gift.
#[tokio::test]
async fn an_unanswered_claim_and_write_is_a_write_parked_and_counted_and_it_lands() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let (key, node) = (burner(50, 0), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let g = gift(&key, f);
    let (hint, memo) = presence_memo(NET, &node, &CK, 0, &entries(), unix_now()).unwrap();
    let at = s.later();
    let mut rng = StdRng::seed_from_u64(1);
    let unacked = Unacked(&s.money);
    let write = sendable(burner_write_with(&s.lease, &s.fuse, NET, &unacked, at, &key, 0, hint, None, |_| Ok(memo), &mut rng, "test", None))
        .await
        .expect("an unanswered push is a write");
    assert!(!write.acked, "unanswered");
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });
    assert!(s.lease.is_parked(&f.coin_id()) && s.lease.outgoing_pending_for(payer), "F parked under the burner");
    assert!(write.spend.is_some() && write.spend == s.lease.spend_of(&f.coin_id()));
    assert_eq!(s.gifts(0), 1, "counted as it left");

    let waiting = s.burner_write(&key, 0, hint, None, |_| Ok(b"not yet".to_vec()), 2).await;
    assert_eq!(waited(&waiting), Some(BurnerWait::Held), "the unanswered write holds the burner's next");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    assert_eq!(s.chain.children(g.coin_id()), vec![burner_coin(&key, g.coin_id())]);
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.iter().map(|r| (r.record.node_id.clone(), r.coin_id)).collect::<Vec<_>>(), vec![(node.public().to_string(), burner_coin(&key, g.coin_id()).coin_id())]);
    assert_eq!(s.sent().len(), 1, "one bundle");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.2, R7, and §5.4: anyone can pay a burner's public
/// puzzle hash, and what they pay is never written from, whatever it holds.
/// A burner holding a stray of 2 mojos and one of exactly 1, the amount its
/// own writes leave there, is funded for its first write as if it held
/// nothing, and for its second again. Both strays and the first write's coin
/// stay unspent.
#[tokio::test]
async fn a_burner_never_writes_from_a_coin_it_was_paid_not_even_one_of_a_mojo() {
    let mut s = setup().await;
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    let key = burner(51, 0);
    let hint = Bytes32::new([0x60; 32]);
    let strays = [2, 1].map(|amount| s.chain.fund(key.puzzle_hash(), amount, None));
    let paid = s.chain.farm().await;

    let first = s.burner_write(&key, 0, hint, None, |_| Ok(b"a first record".to_vec()), 1).await.unwrap();
    let f = *dish.iter().find(|c| c.coin_id() == first.coins.parked).expect("a lobby coin, parked");
    assert_eq!(first.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "funded as if it held nothing");
    let landed = s.chain.farm().await;
    let written = burner_coin(&key, first.coins.parent);
    assert_eq!(s.chain.record(written.coin_id()), Some((written, landed, None)));

    let rewrite = s.burner_write(&key, 0, hint, None, |_| Ok(b"a rewrite".to_vec()), 2).await.unwrap();
    let f2 = left_of(&dish, &[f.coin_id()]);
    assert_eq!(rewrite.coins, WriteCoins { parent: gift(&key, f2).coin_id(), parked: f2.coin_id() }, "and funded again");
    s.chain.farm().await;
    assert_eq!(s.chain.children(rewrite.coins.parent), vec![burner_coin(&key, rewrite.coins.parent)]);
    for stray in strays {
        assert_eq!(s.chain.record(stray.coin_id()), Some((stray, paid, None)), "a stray, never spent");
    }
    assert_eq!(s.chain.record(written.coin_id()), Some((written, landed, None)), "nor the coin its own write left");
    assert_eq!(s.gifts(0), 2, "one gift a write");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1, the table's first row, for the listing the heartbeat
/// writes: wallet W's listing for era 0 goes out from
/// W's listing burner P(0) through the listing's own seam, though W holds no
/// coin at all. The era's first write claims the one ready lobby coin F in
/// its own bundle: two spends, F's claim and the gift g's, one signature,
/// P(0)'s over g, and the dish's fee. It is written under era 0's listing hint under
/// the contact key, names P(0) as its payer, files g and F as its coins, and
/// counts one gift; the lease parks F for P(0), not for W. Once it lands,
/// the resolver opens the record through g under that hint as this node's,
/// at P(0)'s new coin, and the write's verdict by g and F is confirmed.
#[tokio::test]
async fn a_burner_listing_lands_and_the_resolver_reads_it() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let (w, node) = (wallet(60), iroh::SecretKey::generate());
    let key = burner(60, 0);
    let (payer, g) = (Payer::of_burner(&key), gift(&key, f));
    let (hint, write) = s.listing(&w, &node, 0, &entries(), unix_now(), 1).await.unwrap();
    assert_eq!(hint, Bytes32::new(chia_lane::derive_ck_hint(NET, &CK, 0)), "era 0's listing hint under the contact key");
    assert_eq!(write.payer, payer, "P(0) pays");
    assert_ne!(write.payer, Payer::of(&w), "never the money key");
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "g as its parent, F parked");
    assert!(write.acked);
    assert!(write.spend.is_some() && write.spend == s.lease.spend_of(&f.coin_id()));
    let bundle = s.chain.received().last().cloned().expect("the listing was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "two spends: F's claim, then g's");
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g));
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee, "the dish pays the farmers");
    assert_eq!(write.memo, memo_of(&bundle, hint));
    assert_eq!(s.gifts(0), 1, "one gift counted");
    assert!(s.lease.outgoing_pending_for(payer) && !s.lease.outgoing_pending_for(Payer::of(&w)), "parked for P(0), not for W");

    let landed = s.chain.farm().await;
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].record.node_id, node.public().to_string());
    assert_eq!(found[0].record.addrs, vec!["198.51.100.7:4444".to_string()]);
    assert_eq!((found[0].coin_id, found[0].confirmed_height, found[0].hint), (burner_coin(&key, g.coin_id()).coin_id(), landed, hint));
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1, the rewrite row, and §3.1, a new era brings a new
/// key. Era 0's listing from P(0) lands, its gift claimed from one of three
/// ready lobby coins. An address change in the same era is rewritten under
/// the same hint from P(0), with a second gift from another of them, and the
/// first write's coin stays unspent. Once the era turns, era 1's listing
/// comes from P(1), another payer, whose first write claims the last of them
/// and counts era 1's first gift. The resolver reads the era 1 record, with
/// the changed address, under era 1's hint.
#[tokio::test]
async fn a_rewrite_claims_the_listing_burners_next_gift_and_the_next_era_writes_from_the_next_burner() {
    let mut s = setup().await;
    let (dish, _) = ready_dishes(&s, &[1, 1, 1]).await;
    let (w, node) = (wallet(61), iroh::SecretKey::generate());
    let (p0, p1) = (burner(61, 0), burner(61, 1));
    let t = unix_now();
    let (hint0, first) = s.listing(&w, &node, 0, &entries(), t, 1).await.unwrap();
    let f_a = *dish.iter().find(|c| c.coin_id() == first.coins.parked).expect("a ready lobby coin, parked");
    let g_a = gift(&p0, f_a);
    assert_eq!(first.coins.parent, g_a.coin_id());
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint0, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert_eq!(s.gifts(0), 1, "era 0's first gift");

    let c0 = burner_coin(&p0, g_a.coin_id());
    let moved = entries_of("203.0.113.9:4444", 0);
    let (again, rewrite) = s.listing(&w, &node, 0, &moved, t + 700, 2).await.unwrap();
    assert_eq!(again, hint0, "the same hint");
    let f_b = *dish.iter().find(|c| c.coin_id() == rewrite.coins.parked).expect("another lobby coin, parked");
    let g_b = gift(&p0, f_b);
    assert_eq!(rewrite.coins, WriteCoins { parent: g_b.coin_id(), parked: f_b.coin_id() }, "a gift of its own");
    assert_eq!(rewrite.payer, Payer::of_burner(&p0));
    let bundle = s.chain.received().last().cloned().expect("the rewrite was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f_b, g_b], "F_b's claim, then its gift's spend");
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&p0, g_b));
    assert_eq!(s.gifts(0), 2, "era 0's second gift");
    let rewritten = s.chain.farm().await;
    assert_eq!(s.judge_split(hint0, rewrite.coins, rewrite.memo, rewrite.spend).await, WriteStanding::Confirmed { height: rewritten, seen_at: Some(rewritten) });
    let f_c = left_of(&dish, &[f_a.coin_id(), f_b.coin_id()]);
    assert!(unspent(&s, f_c), "the last lobby coin");

    s.chain.farm_to(ERA_BLOCKS).await;
    let (hint1, next) = s.listing(&w, &node, 1, &moved, t + 1_400, 3).await.unwrap();
    assert_eq!(hint1, Bytes32::new(chia_lane::derive_ck_hint(NET, &CK, 1)));
    assert_ne!(hint1, hint0, "a new era, a new hint");
    assert_ne!(Payer::of_burner(&p1), Payer::of_burner(&p0), "and a new payer");
    assert_eq!(next.payer, Payer::of_burner(&p1), "era 1's listing comes from P(1)");
    let g1 = gift(&p1, f_c);
    assert_eq!(next.coins, WriteCoins { parent: g1.coin_id(), parked: f_c.coin_id() }, "P(1)'s first write claims it");
    assert_eq!(s.gifts(1), 1, "era 1's first gift");
    let landed = s.chain.farm().await;
    assert_eq!(chia_lane::era_of(landed), 1);
    for coin in [c0, burner_coin(&p0, g_b.coin_id())] {
        assert!(unspent(&s, coin), "a coin P(0)'s write left, never spent");
    }
    let found = read_ck(NET, &s.carrier, &CK, landed, t + 1_400, &mut HashMap::new()).await.unwrap();
    let era1: Vec<_> = found.iter().filter(|r| r.hint == hint1).collect();
    assert_eq!(era1.len(), 1, "{found:?}");
    assert_eq!(era1[0].record.node_id, node.public().to_string());
    assert_eq!(era1[0].record.addrs, vec!["203.0.113.9:4444".to_string()], "the changed address");
    assert_eq!((era1[0].coin_id, era1[0].confirmed_height), (burner_coin(&p1, g1.coin_id()).coin_id(), landed));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, the hint rule, for a station that moved to burner
/// keys in the middle of an era: wallet W's listing of era 0 lands as an
/// older version wrote it ([`Setup::money_listing`]), and its mark, filed
/// and then confirmed by the mark's own reader, names W as its payer. The
/// listing's step then holds every
/// rewrite under era 0's hint from W's own listing burner, a changed
/// address set past its debounce and its jitter among them: one hint never
/// has two payers. In era 1, under a new hint, the step waits for the slot
/// with the mark's own address set, the inbound flag cleared as a new era
/// clears it, and writes at the slot; a changed set there takes the slot's
/// place once its debounce and jitter have passed. The step is given era 1's
/// peaks; nothing is farmed for them.
#[tokio::test]
async fn a_burner_rewrite_after_a_money_paid_listing_of_this_era_is_held_by_the_hint_rule() {
    let mut s = setup().await;
    let (w, node) = (wallet(62), iroh::SecretKey::generate());
    let slot = root(62).slot(KIND_PRESENCE, 1);
    assert!((100..crate::chia_burner::SLOT_BLOCKS).contains(&slot), "the seed's era 1 slot leaves room before it: {slot}");
    s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    s.chain.farm().await;
    let at = unix_now();
    let (hint, write) = s.money_listing(&w, &node, 0, &entries(), at).await.unwrap();
    let sig = addrs_signature(&entries());
    let filed = NodePublishMark::written(0, 1, sig.clone(), at, hint, &write, node.public().to_string());
    assert_eq!(filed.payer, Some(Payer::of(&w).hex()), "the mark names W");
    let landed = s.chain.farm().await;
    s.reconcile().await;
    let word = presence_standing_on(&s.lease, NET, &s.money, &filed).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false)));
    let PresenceStep::Save(mark) = presence_step(&filed, word, 0, landed) else { panic!("confirmed: saved") };
    assert!(mark.chain_seen && mark.confirmed && mark.payer == filed.payer, "{mark:?}");

    let moved = addrs_signature(&entries_of("203.0.113.9:4444", 0));
    let debounced = at + ADDR_CHANGE_DEBOUNCE_SECS;
    let mut rng = StdRng::seed_from_u64(1);
    let mut clock = ListingClock::default();
    for peak in [landed, landed + 1, landed + 1 + CHANGE_JITTER_MAX_BLOCKS] {
        assert_eq!(burner_step(&mut clock, &w, Some(&mark), &node, (peak, debounced, &moved), &mut rng), ListingStep::HeldByHint(PaidBy::Money), "at {peak}");
    }

    let start = ERA_BLOCKS;
    let at_slot = start + u32::try_from(slot).unwrap();
    let cleared = addrs_signature(&entries_of("198.51.100.7:4444", 0));
    assert_eq!(sig_without_inbound(&sig), cleared, "the mark's set, its inbound flag cleared");
    for live in [&sig, &cleared] {
        let mut clock = ListingClock::default();
        for peak in [start, at_slot - 1] {
            assert_eq!(burner_step(&mut clock, &w, Some(&mark), &node, (peak, debounced, live), &mut rng), ListingStep::Wait(ListingWait::Slot), "{live} at {peak}");
        }
        assert_eq!(burner_step(&mut clock, &w, Some(&mark), &node, (at_slot, debounced, live), &mut rng), ListingStep::Write, "{live} at its slot");
    }
    let mut clock = ListingClock::default();
    assert_eq!(burner_step(&mut clock, &w, Some(&mark), &node, (start, at + 1, &moved), &mut rng), ListingStep::Wait(ListingWait::Change), "inside the debounce");
    assert!(clock.change.is_none(), "no jitter is drawn inside the debounce, counted from W's write");
    // Past the debounce the change is due, and its jitter is drawn here.
    burner_step(&mut clock, &w, Some(&mark), &node, (start + 1, debounced, &moved), &mut rng);
    let jittered = start + 1 + CHANGE_JITTER_MAX_BLOCKS;
    assert!(jittered < at_slot);
    assert_eq!(burner_step(&mut clock, &w, Some(&mark), &node, (jittered, debounced, &moved), &mut rng), ListingStep::Write, "the change, before the slot");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, Dish dry or griefed, for the listing: with no lobby
/// coin ready, the listing from P(0) waits (`BurnerWait::NoCoinReady`), a
/// wait and not a failure. It sends nothing, parks nothing and counts no
/// gift, and the Phone Book says §10's sentence; neither the words nor the
/// log's text names P(0). Nothing was filed, so the station's next tick is
/// still due to write. Once a lobby coin is ready, the next listing claims it
/// and lands, and the resolver reads it.
#[tokio::test]
async fn a_burner_listing_that_finds_no_dish_coin_ready_waits_and_is_written_once_one_is_ready() {
    let mut s = setup().await;
    let (w, node) = (wallet(64), iroh::SecretKey::generate());
    let key = burner(64, 0);
    let peak = s.chain.farm().await;
    let at = unix_now();
    let dry = s.listing(&w, &node, 0, &entries(), at, 1).await.map(|(_, write)| write);
    assert_eq!(waited(&dry), Some(BurnerWait::NoCoinReady));
    let e = dry.as_ref().err().expect("it waited");
    assert!(is_typed_wait(e), "a wait, not a failure");
    assert_eq!(listing_failure_words(e, false), "The lobby dish has no mojo ready. Your station tries again every few minutes.");
    names_no_burner(e, &key);
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.outgoing_pending(), "nothing parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    let sig = addrs_signature(&entries());
    let mut clock = ListingClock::default();
    let mut rng = StdRng::seed_from_u64(1);
    assert_eq!(burner_step(&mut clock, &w, None, &node, (peak, at, &sig), &mut rng), ListingStep::Write, "nothing filed: still due");

    let (f, _) = ready_dish(&s, 1).await;
    let (hint, write) = s.listing(&w, &node, 0, &entries(), at, 2).await.unwrap();
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "the ready coin, claimed");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(
        found.iter().map(|r| (r.record.node_id.clone(), r.coin_id, r.hint)).collect::<Vec<_>>(),
        vec![(node.public().to_string(), burner_coin(&key, g.coin_id()).coin_id(), hint)]
    );
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the lost race whose loser is refused, for the
/// listing: a stranger's claim of the dish coin F waits in the mempools, and
/// a block that carries it comes just as the listing from P(0) is sent, so
/// every node refuses it as a double spend. That is a refusal, not a busy
/// chain and not a wait, and the Phone Book says so with the nodes' reason,
/// naming no burner. F is handed back and no gift is counted. The next listing claims
/// another lobby coin, F2, which has come to be ready, lands, and is read.
#[tokio::test]
async fn a_burner_listing_that_loses_the_race_for_its_dish_coin_is_written_again_from_another_coin() {
    let mut s = setup().await;
    let f = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    // F2 one block younger, so it is ready one block after F.
    let f2 = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS - 1).await;
    let (w, node) = (wallet(65), iroh::SecretKey::generate());
    let key = burner(65, 0);
    let stranger = Bytes32::new([0x66; 32]);
    s.money.push_tx(claim(&s, &lobby(), f, stranger)).await.unwrap();
    s.chain.block_before(ProtocolMessageTypes::SendTransaction);

    let at = unix_now();
    let lost = s.listing(&w, &node, 0, &entries(), at, 1).await.map(|(_, write)| write);
    assert!(!s.chain.reorg_staged(), "the block came as the listing was sent");
    let why = refused(&lost).expect("every peer refused the push");
    assert_eq!(why.matches("DOUBLE_SPEND").count(), 2, "{why}");
    let e = lost.as_ref().err().expect("refused");
    assert!(!is_typed_wait(e), "a lost race: a refusal, not a busy chain or a wait");
    for (last_week, still) in [(true, " Last week's listing still works."), (false, "")] {
        let words = format!("The chain refused your listing (DOUBLE_SPEND). Your station tries again in a few minutes.{still}");
        assert_eq!(listing_failure_words(e, last_week), words);
    }
    names_no_burner(e, &key);
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");

    // A block every connection has filed, so the lane's peak is the chain's.
    s.chain.farm().await;
    let (hint, write) = s.listing(&w, &node, 0, &entries(), at, 2).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(write.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "another coin");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(
        found.iter().map(|r| (r.record.node_id.clone(), r.coin_id, r.hint)).collect::<Vec<_>>(),
        vec![(node.public().to_string(), burner_coin(&key, g2.coin_id()).coin_id(), hint)]
    );
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, Mempool full, for the listing: every node's mempool
/// is full of spends that pay more and refuses the listing from P(0). That
/// reads as the chain being busy, a wait: F is handed back,
/// no gift is counted, and nothing waits in a mempool. The Phone Book says
/// §10's sentence, that waiting costs nothing and last week's listing still
/// works, and neither it nor the log's text names P(0). Once the mempools
/// clear, the next listing lands with nothing added to its fee and is read.
#[tokio::test]
async fn a_burner_listing_refused_by_a_full_mempool_reads_as_the_chain_busy_and_lands_once_cleared() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let (w, node) = (wallet(66), iroh::SecretKey::generate());
    let key = burner(66, 0);
    s.chain.set_full_of(FULL_OF);
    let at = unix_now();
    let turned_away = s.listing(&w, &node, 0, &entries(), at, 1).await.map(|(_, write)| write);
    let why = refused(&turned_away).expect("every peer refused the push");
    assert!(why.contains("INVALID_FEE_LOW_FEE"), "{why}");
    let e = turned_away.as_ref().err().expect("refused");
    assert_eq!(chain_wait(e), Some(ChainWait::Busy), "the chain busy: {e:#}");
    assert!(is_typed_wait(e), "a wait: nothing is wrong with the listing");
    assert_eq!(listing_failure_words(e, true), "The chain is busy. Your listing waits for room. Waiting costs nothing, and last week's listing still works.");
    names_no_burner(e, &key);
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");
    assert!(s.chain.mempool().is_empty());

    s.chain.set_full(false);
    let (hint, write) = s.listing(&w, &node, 0, &entries(), at, 2).await.unwrap();
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });
    let bundle = s.chain.received().last().cloned().expect("the listing was sent");
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee, "nothing added to its fee");
    let landed = s.chain.farm().await;
    let found = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(
        found.iter().map(|r| (r.record.node_id.clone(), r.coin_id, r.hint)).collect::<Vec<_>>(),
        vec![(node.public().to_string(), burner_coin(&key, g.coin_id()).coin_id(), hint)]
    );
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §3.5: the listing's seam refuses a root made for mainnet
/// on the test's network before it asks anything, with an error that names
/// both networks and no burner. No node is asked anything, nothing is sent
/// or parked, the ready lobby coin is not taken and no gift is counted. The
/// same wallet's root for the test's network writes.
#[tokio::test]
async fn a_listing_on_a_root_of_another_network_is_refused_and_sends_nothing() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let (w, node) = (wallet(67), iroh::SecretKey::generate());
    let mainnet = crate::chia_network::ChiaNet::Mainnet;
    let other = BurnerRoot::of(&MoneyKey::new(w.clone()), mainnet);
    let at = s.later();
    let mut rng = StdRng::seed_from_u64(1);
    let refused = publish_node_presence_with(&s.lease, &s.fuse, NET, &s.money, at, &other, Payer::of(&w), &node, &CK, 0, &entries(), unix_now(), &mut rng)
        .await
        .err()
        .expect("a root of another network is refused");
    let text = format!("{refused:#}");
    assert!(text.contains(mainnet.name()) && text.contains(NET.name()), "{text}");
    names_no_burner(&refused, &other.presence(&CK, 0));
    names_no_burner(&refused, &burner(67, 0));
    assert!(s.asked_nothing(), "no node was asked anything");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()) && !s.lease.outgoing_pending(), "nothing parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");

    let (_, write) = s.listing(&w, &node, 0, &entries(), unix_now(), 2).await.unwrap();
    assert_eq!(write.coins.parked, f.coin_id(), "the test network's root writes");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, the crash window's wait, and §4.4, per payer: a
/// spend the SSF wallet W pays for is in flight, here a knock of W's under
/// another hint, live in the mempools, and the listing's first write from
/// W's listing burner P(0) waits (`BurnerWait::MoneyInFlight`), a wait and
/// not a failure: nothing new is sent, since the reconciliation's probe
/// pushes W's own bundle again, no lobby coin is parked and no gift is
/// counted. The Phone Book says the listing goes out once that spend lands,
/// and neither its words nor the log's text names P(0). Once W's spend
/// lands, P(0)'s first write goes out. The wait is the SSF wallet's alone:
/// a live claim and write of another burner holds no wallet's first write,
/// and a later spend of W's in flight holds no rewrite of P(0)'s, which has
/// had a write land. A spend in flight that is this era's listing does not end with the
/// wait: the next tests show its lost mark filed again, holding P(0) for the
/// era. T4's spacing between payers is a wait of its own, with tests of its
/// own: here every spend has been in flight past T4's hold
/// ([`Setup::past_the_hold`]) and a landing's turn has passed before the
/// next payer writes ([`Setup::turn`]), so what waits here waits on this
/// rule, which goes on holding P(0)'s first write behind a spend of W's
/// that T4 holds it for no longer.
#[tokio::test]
async fn a_burner_listings_first_write_waits_while_a_spend_of_the_ssf_wallet_is_in_flight_and_goes_out_once_it_lands() {
    let mut s = setup().await;
    s.past_the_hold();
    let (w, v, node) = (wallet(68), wallet(69), iroh::SecretKey::generate());
    let key = burner(68, 0);
    let (dish, _) = ready_dishes(&s, &[1, 1, 1, 1]).await;

    // Another burner's claim and write, live: wallet V's first listing
    // write is not held by it.
    let stranger = burner(98, 0);
    s.burner_write(&stranger, 0, Bytes32::new([0x5d; 32]), None, |_| Ok(b"another burner's record, live".to_vec()), 1).await.unwrap();
    let theirs = s.chain.received().last().cloned().expect("the other burner's write was sent");
    assert_eq!(s.chain.mempool(), vec![theirs.name()]);
    assert!(s.lease.outgoing_pending_for(Payer::of_burner(&stranger)) && !s.lease.outgoing_pending_for(Payer::of(&v)));
    let (_, vs) = s.listing(&v, &node, 0, &entries(), unix_now(), 2).await.expect("not held by another payer's spend");
    assert_eq!(vs.payer, Payer::of_burner(&burner(69, 0)), "V's P(0) writes");
    let v_listing = s.chain.received().last().cloned().expect("V's listing was sent");
    s.turn().await;

    let coin = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let funded = s.chain.farm().await;
    let knock = our_memo(&w, coin, Bytes32::new([0x5b; 32]), b"a knock of W's, in flight".to_vec());
    s.push(&w, &knock, (coin.coin_id(), funded)).await.unwrap();
    assert!(s.lease.outgoing_pending_for(Payer::of(&w)), "W's knock parked, live");
    let at = unix_now();
    let held = s.listing(&w, &node, 0, &entries(), at, 3).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::MoneyInFlight));
    let e = held.as_ref().err().expect("it waited");
    assert!(is_typed_wait(e), "a wait, not a failure");
    assert_eq!(listing_failure_words(e, false), "A spend from the SSF wallet is still on its way. Your listing goes out once it lands.");
    names_no_burner(e, &key);
    assert_eq!(s.sent(), HashSet::from([theirs.name(), v_listing.name(), knock.name()]), "nothing new sent");
    assert_eq!(s.chain.mempool(), vec![knock.name()], "W's knock, live");
    let free = |s: &Setup| dish.iter().filter(|c| !s.lease.is_taken(&c.coin_id()) && unspent(s, **c)).count();
    assert_eq!(free(&s), 2, "no lobby coin parked for P(0)");
    assert_eq!(s.gifts(0), 2, "no gift counted for P(0): the other burner's and V's");

    s.turn().await;
    let (hint, first) = s.listing(&w, &node, 0, &entries(), at, 4).await.unwrap();
    let f = *dish.iter().find(|c| c.coin_id() == first.coins.parked).expect("a lobby coin, parked");
    let g = gift(&key, f);
    assert_eq!(first.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "W's knock landed and its turn passed: P(0)'s first write goes out");
    assert_eq!(first.payer, Payer::of_burner(&key));
    assert_eq!(s.gifts(0), 3);
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    let coin = s.chain.fund(our_puzzle_hash(&w), PUBLISH_FEE + 500, None);
    let funded = s.chain.farm().await;
    let knock = our_memo(&w, coin, Bytes32::new([0x5c; 32]), b"another knock of W's, in flight".to_vec());
    s.push(&w, &knock, (coin.coin_id(), funded)).await.unwrap();
    assert!(s.lease.outgoing_pending_for(Payer::of(&w)), "W's knock parked, live");
    let (_, rewrite) = s.listing(&w, &node, 0, &entries_of("203.0.113.9:4444", 0), at + 700, 5).await.expect("a rewrite of P(0)'s does not wait on it");
    assert_eq!((rewrite.payer, s.gifts(0)), (Payer::of_burner(&key), 4));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, the crash window: wallet W's listing for era 0 goes
/// out as an older version wrote it ([`Setup::money_listing`]), and the
/// node stops before its mark is saved, so it has none on record. It
/// restarts as this version, its lease restored from the file with W's
/// spend still parked, live in the mempools. The lost mark is filed again
/// from the write the lease holds under the era's hint
/// ([`lost_listing_mark`]): exactly the mark the heartbeat would have
/// saved, naming W as its payer, with the listing's coins, record digest
/// and spend, and the address set, date and node id its record carries.
/// With it, the listing's step holds P(0)'s write by the hint rule where,
/// with no mark, P(0) would write at once; the seam's own wait holds
/// P(0)'s first write while W's spend is parked, here in flight past T4's
/// hold, which answers first until then. Once W's spend lands it is still
/// found while it settles, and the mark's reader confirms the write. The
/// step goes on holding P(0) for the era, and P(0) never writes. A mark
/// that names the write is not filed again. A lease that has forgotten the
/// write rebuilds nothing.
#[tokio::test]
async fn a_listing_the_ssf_wallet_wrote_before_a_restart_that_lost_its_mark_is_filed_again_and_holds_the_burner() {
    let mut s = setup().await;
    s.past_the_hold();
    let dir = Dir::new("lost-money-mark");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(70), iroh::SecretKey::generate());
    let (money, p0, id) = (Payer::of(&w).hex(), Payer::of_burner(&burner(70, 0)).hex(), node.public().to_string());
    s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let (f, _) = ready_dish(&s, 1).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let at = unix_now();
    let (hint, write) = s.money_listing(&w, &node, 0, &entries(), at).await.unwrap();
    let theirs = s.chain.received().last().cloned().expect("W's listing was sent");
    let sig = addrs_signature(&entries());
    let saved = NodePublishMark::written(0, 1, sig.clone(), at, hint, &write, id.clone());

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(Payer::of(&w)), "W's spend restored, parked");
    let refiled = async |lease: &WalletLease, mark: Option<&NodePublishMark>| lost_listing_mark(lease, mark, NET, &CK, 0, &money, |_| p0.clone()).await;
    let lost = refiled(&s.lease, None).await.expect("W's listing, filed again");
    assert_eq!(lost, saved, "the mark the heartbeat would have saved");
    assert_eq!(lost.payer.as_deref(), Some(money.as_str()), "naming W");
    // A mark on record that names no write of this era's under its hint is
    // lost all the same: another edition's (the one file is saved over each
    // edition, so a stop loses only this edition's save), this edition's
    // under another hint (the contact key replaced), and this edition's
    // void one, which names no write at all. Over the void one the era's
    // write count goes on, as the writer counted it, so the era's budget
    // holds: the void mark gave its own write back, so W's listing was the
    // era's first.
    let hint_of = |ck: &[u8; 32], era: u64| hex::encode(chia_lane::derive_ck_hint(NET, ck, era));
    let other_era = NodePublishMark { era: 1, hint: hint_of(&CK, 1), ..saved.clone() };
    let other_hint = NodePublishMark { hint: hint_of(&[0x77; 32], 0), ..saved.clone() };
    for (on_record, what) in [(&other_era, "another edition's mark"), (&other_hint, "a mark under another hint")] {
        assert_eq!(refiled(&s.lease, Some(on_record)).await, Some(saved.clone()), "{what}");
    }
    let void = saved.voided();
    assert_eq!(void.writes, 0, "the void mark's write, given back");
    assert_eq!(refiled(&s.lease, Some(&void)).await, Some(saved.clone()), "this edition's void mark");
    // Another node id's void mark counts nothing of this node's, and a mark
    // of another edition keeps the floor.
    let counted = NodePublishMark { writes: 5, ..void.clone() };
    assert_eq!(refiled(&s.lease, Some(&counted)).await, Some(NodePublishMark { writes: 6, ..saved.clone() }), "the count goes on");
    let another = NodePublishMark { node_id: Some("another node".into()), ..counted.clone() };
    assert_eq!(refiled(&s.lease, Some(&another)).await.map(|m| m.writes), Some(1), "another node id's");
    assert_eq!(refiled(&s.lease, Some(&NodePublishMark { writes: 5, ..other_era.clone() })).await.map(|m| m.writes), Some(1), "another edition's");

    let (peak, moved) = (s.chain.peak(), addrs_signature(&entries_of("203.0.113.9:4444", 0)));
    let mut rng = StdRng::seed_from_u64(1);
    assert_eq!(burner_step(&mut ListingClock::default(), &w, None, &node, (peak, at + 60, &sig), &mut rng), ListingStep::Write, "with no mark P(0) would write at once");
    for (now, live) in [(at + PRESENCE_CONFIRM_TIMEOUT_SECS, &sig), (at + ADDR_CHANGE_DEBOUNCE_SECS, &moved)] {
        let step = burner_step(&mut ListingClock::default(), &w, Some(&lost), &node, (peak + 1 + CHANGE_JITTER_MAX_BLOCKS, now, live), &mut rng);
        assert_eq!(step, ListingStep::HeldByHint(PaidBy::Money), "{live} at {now}");
    }
    let parked = s.listing(&w, &node, 0, &entries(), at, 1).await.map(|(_, write)| write);
    assert_eq!(waited(&parked), Some(BurnerWait::MoneyInFlight), "the seam's own wait, while W's spend is parked");

    let landed = s.chain.farm().await;
    s.reconcile().await;
    assert!(!s.lease.outgoing_pending_for(Payer::of(&w)) && s.lease.holds_for(Payer::of(&w)), "W's spend settling");
    assert_eq!(refiled(&s.lease, None).await, Some(saved.clone()), "still found while it settles");
    assert_eq!(refiled(&s.lease, Some(&void)).await, Some(saved.clone()), "…over a void mark too, spent in its own era");
    assert_eq!(refiled(&s.lease, Some(&lost)).await, None, "a mark that names it is not filed again");
    let word = presence_standing_on(&s.lease, NET, &s.money, &lost).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false)), "the mark's reader confirms W's write");
    let PresenceStep::Save(mark) = presence_step(&lost, word, 0, landed) else { panic!("confirmed: saved") };
    let step = burner_step(&mut ListingClock::default(), &w, Some(&mark), &node, (landed + 1 + CHANGE_JITTER_MAX_BLOCKS, at + ADDR_CHANGE_DEBOUNCE_SECS, &moved), &mut rng);
    assert_eq!(step, ListingStep::HeldByHint(PaidBy::Money), "held for the era");

    assert_eq!(refiled(&WalletLease::new(), None).await, None, "a lease that has forgotten the write rebuilds nothing");
    assert_eq!(s.sent(), HashSet::from([theirs.name()]), "P(0) never wrote");
    assert!(!s.lease.is_taken(&f.coin_id()), "no lobby coin parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, the crash window, for the listing burner's own
/// write: wallet W's listing for era 0 goes out from its listing burner
/// P(0) through the listing's own seam, and the node stops before its mark
/// is saved. It restarts with its lease restored, P(0)'s claim and write
/// parked. P(0)'s own write is not filed again ([`lost_listing_mark`]):
/// the hint rule holds nothing on it, and the burner's own rules judge it,
/// as they did. A station whose listing burner is no longer P(0), its
/// wallet or its contact key replaced in the middle of the era with the
/// lease kept, does file it, as the mark the heartbeat would have saved,
/// naming P(0), with its dish coin parked and its gift the parent; the
/// hint rule then holds the new key's write, as another key's.
#[tokio::test]
async fn a_listing_from_the_burner_whose_mark_a_restart_lost_is_left_to_the_burners_rules_and_is_filed_again_only_for_another_key() {
    let mut s = setup().await;
    let dir = Dir::new("lost-burner-mark");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(71), iroh::SecretKey::generate());
    let (money, p0, id) = (Payer::of(&w).hex(), Payer::of_burner(&burner(71, 0)).hex(), node.public().to_string());
    ready_dish(&s, 1).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let at = unix_now();
    let (hint, write) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let sig = addrs_signature(&entries());

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(Payer::of_burner(&burner(71, 0))), "P(0)'s spend restored, parked");
    assert_eq!(lost_listing_mark(&s.lease, None, NET, &CK, 0, &money, |_| p0.clone()).await, None, "its own write is left to the burner's rules");

    let replaced = Payer::of_burner(&burner(74, 0)).hex();
    let lost = lost_listing_mark(&s.lease, None, NET, &CK, 0, &money, |_| replaced.clone()).await.expect("P(0)'s listing, filed again for another key");
    let saved = NodePublishMark::written(0, 1, sig, at, hint, &write, id);
    assert_eq!(lost, saved, "the mark the heartbeat would have saved");
    assert_eq!(lost.payer.as_deref(), Some(p0.as_str()), "naming P(0)");
    assert_eq!(lost.parked, hex::encode(write.coins.parked), "its dish coin parked, its gift the parent");
    assert_eq!(hint_rule_holds(Some(&lost), 0, &lost.hint, &money, Some(&replaced)), Some(PaidBy::Other), "held, as another key's");
    assert_eq!(lost_listing_mark(&s.lease, Some(&saved), NET, &CK, 0, &money, |_| replaced.clone()).await, None, "a mark that names it is not filed again");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3, last week's listing held listed: a burner's listing
/// for era 0 goes out in the last block the heartbeat writes in
/// ([`era_guard`]), lands and is confirmed, and the era
/// turns while it is still shallow. While era 1's first write waits for its
/// slot, era 0's listing reads listed, and the heartbeat judges it by its
/// own era until it settles ([`listing_judged_era`]). A
/// reorganization then drops its block: judged again, it is pending, its
/// green goes, the readout no longer holds it, and the station counts as
/// not listed last edition, so era 1's listing is due at once.
#[tokio::test]
async fn last_weeks_listing_a_shallow_reorg_drops_after_the_era_turns_is_no_longer_held_listed() {
    let mut s = setup().await;
    ready_dish(&s, 1).await;
    let (w, node) = (wallet(73), iroh::SecretKey::generate());
    let id = node.public().to_string();
    let last = s.chain.farm_to(ERA_BLOCKS - ERA_GUARD_BLOCKS - 1).await;
    assert!(!era_guard(last) && era_guard(last + 1), "the last block a write goes out in");
    let at = unix_now();
    let (hint, write) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(chia_lane::era_of(landed), 0, "in era 0");
    let peak = s.chain.farm_to(ERA_BLOCKS).await;
    assert_eq!(chia_lane::era_of(peak), 1, "the era turned");
    assert!(peak - landed < SETTLED_DEPTH, "and the listing is still shallow");
    s.reconcile().await;
    let sig = addrs_signature(&entries());
    let sent = NodePublishMark::written(0, 1, sig.clone(), at, hint, &write, id.clone());
    assert_eq!(listing_judged_era(Some(&sent), 1, &id), Some(0), "judged by its own era");
    let word = presence_standing_on(&s.lease, NET, &s.money, &sent).await;
    let PresenceStep::Save(seen) = presence_step(&sent, word, 0, peak) else { panic!("confirmed: saved") };
    assert!(seen.chain_seen && !seen.settled, "{seen:?}");

    let hint1 = hex::encode(chia_lane::derive_ck_hint(NET, &CK, 1));
    let held = presence_status_with(Some(&seen), Some(&hint1), &id, Some(1), &sig, 1, None, ListingHold::LastEra);
    assert_eq!((held.state, held.listed_era), (crate::ChiaPresenceState::Listed, 0), "last week's listing, listed");

    s.chain.reorg(peak - landed + 1).await;
    s.reconcile().await;
    assert_eq!(listing_judged_era(Some(&seen), 1, &id), Some(0), "still unsettled: judged again");
    let word = presence_standing_on(&s.lease, NET, &s.money, &seen).await;
    let PresenceStep::Save(gone) = presence_step(&seen, word, 0, s.chain.peak()) else { panic!("its block is gone: saved pending") };
    assert!(!gone.chain_seen && !gone.confirmed, "{gone:?}");
    let after = presence_status_with(Some(&gone), Some(&hint1), &id, Some(1), &sig, 1, None, ListingHold::LastEra);
    assert_eq!((after.state, after.current), (crate::ChiaPresenceState::Outdated, false), "no longer held listed");
    let hint0 = hex::encode(hint);
    assert!(!has_last_era_listing(Some(&gone), 1, &hint0, &id), "not listed last edition: era 1's listing is due at once");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, a lost mark's write that the chain put in a block of
/// the next era: wallet W's listing for era 0 goes out in the era's last
/// block and lands in era 1's first, and the node stops before its mark is
/// saved. Filed again from the lease while the spend settles, the mark is
/// voided at once (confirmed outside its era, so readers will not take it),
/// and its payer stays, so the hint rule still holds P(0): W's coin is on
/// chain under era 0's hint. Over that void mark the same write is not filed
/// again, so the heartbeat does not file it and void it on every tick.
#[tokio::test]
async fn a_lost_marks_write_confirmed_outside_its_era_is_filed_and_voided_once() {
    let mut s = setup().await;
    let dir = Dir::new("lost-mark-outside-era");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(72), iroh::SecretKey::generate());
    let (money, p0) = (Payer::of(&w).hex(), Payer::of_burner(&burner(72, 0)).hex());
    s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    s.chain.farm_to(ERA_BLOCKS - 1).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let (hint, _) = s.money_listing(&w, &node, 0, &entries(), unix_now()).await.unwrap();
    let landed = s.chain.farm().await;
    assert_eq!(chia_lane::era_of(landed), 1, "in era 1's first block");
    s.reconcile().await;
    assert!(s.lease.holds_for(Payer::of(&w)) && !s.lease.outgoing_pending_for(Payer::of(&w)), "W's spend settling");

    let refiled = async |mark: Option<&NodePublishMark>| lost_listing_mark(&s.lease, mark, NET, &CK, 0, &money, |_| p0.clone()).await;
    let lost = refiled(None).await.expect("W's listing, filed again");
    let word = presence_standing_on(&s.lease, NET, &s.money, &lost).await;
    let PresenceStep::Void(why) = presence_step(&lost, word, 0, landed) else { panic!("confirmed outside its era: void") };
    assert!(why.contains("outside its era"), "{why}");
    let void = lost.voided();
    assert_eq!((void.payer.as_deref(), void.hint.as_str()), (Some(money.as_str()), hex::encode(hint).as_str()), "the payer and the hint stay");
    assert_eq!(hint_rule_holds(Some(&void), 0, &void.hint, &money, Some(&p0)), Some(PaidBy::Money), "so the hint rule holds P(0)");
    assert_eq!(refiled(Some(&void)).await, None, "not filed again over its own void mark");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, "Burner spent elsewhere", with a cloned data folder
/// and the two copies writing in turn. Era 0's listing lands from P(0) and
/// settles, the folder is copied, and the copy, on a lease loaded from the
/// copied file with a fuse of its own, rewrites the listing from P(0) with a
/// gift of its own. Our next write finds that gift spent with no record of it
/// on our lease and stops for it: nothing is claimed, parked, sent or
/// counted, it is neither a wait nor a refusal, and its words name neither
/// the burner nor the coin. Counted on the pause by that coin, as the
/// heartbeat counts it ([`listing_not_written`]), it holds the listing and
/// the knocks for two hours in §10's own words, across a restart, for these
/// listing keys alone ([`pause_keys`]), and the same coin told of again
/// counts nothing.
///
/// The copy, which nothing has stopped yet, writes once more while the two
/// hours run. That is still the first time: when they end the lease's watch
/// starts afresh ([`renew_watch`]), so our write after them stops for none of
/// what the copy spent meanwhile, and goes out with the next gift. The copy is
/// then told of our spend in the same way, once, and writes again. That spend
/// came after our write, so our next write stops for it as the second time in
/// the era, which holds until the next era, in its own words. In era 1 nothing
/// holds, and the listing is written from P(1) with era 1's first gift.
#[tokio::test]
async fn a_spend_of_our_burner_the_lease_never_parked_pauses_listing_for_two_hours() {
    let mut s = setup().await;
    let dir = Dir::new("cloned-folder");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(140), iroh::SecretKey::generate());
    let (p0, p1) = (burner(140, 0), burner(140, 1));
    let payer = Payer::of_burner(&p0);
    let (dish, _) = ready_dishes(&s, &[1; 6]).await;
    // The gift P(0) spent for a write: what the chain lists of it at P(0).
    let gift_of = |write: &MemoWrite| gift(&p0, *dish.iter().find(|c| c.coin_id() == write.coins.parked).expect("a lobby coin, claimed"));
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let t = unix_now();
    let (here, there) = (entries(), entries_of("203.0.113.9:4444", 0));
    let (_, first) = s.listing(&w, &node, 0, &here, t, 1).await.unwrap();
    s.turn().await;
    assert!(!s.lease.holds_for(payer), "settled: the lease holds nothing of P(0)'s");

    // The folder is copied, and the copy rewrites the listing.
    let mut copy = cloned_folder(&dir, &path, &w, 0, payer);
    s.change_copy(&mut copy);
    let (_, theirs) = s.listing(&w, &node, 0, &there, t + 600, 2).await.unwrap();
    let g1 = gift_of(&theirs);
    assert_eq!((theirs.payer, theirs.coins.parent), (payer, g1.coin_id()), "the copy writes from P(0) with a gift of its own");
    let taken = s.chain.farm().await;
    assert_eq!(s.chain.record(g1.coin_id()), Some((g1, taken, Some(taken))));
    s.change_copy(&mut copy);

    let sent = s.sent();
    let at = t + 1_200;
    let stop = s.listing(&w, &node, 0, &here, at, 3).await;
    stopped(&stop, g1, &p0);
    assert_eq!(s.sent(), sent, "nothing sent");
    assert!(!s.lease.holds_for(payer) && dish.iter().all(|c| !s.lease.is_taken(&c.coin_id())), "nothing parked");
    assert_eq!(s.gifts(0), 1, "nothing counted");

    // Counted on the pause by its coin, as the heartbeat counts it: the
    // listing and the knocks are held, in §10's words.
    let pause_file = dir.0.join(FOREIGN_PAUSE_FILE);
    let keys = pause_keys(&root(140), &CK);
    let mut pause = ForeignPause::load(&pause_file, &keys);
    let peak = s.chain.peak();
    assert!(listing_due(ListingStep::Write, true, paused_now(&mut pause, Some(0), at)), "nothing holds yet");
    assert!(knock_arm_open(true, peak, true, paused_now(&mut pause, Some(0), at)));
    assert_eq!(listing_not_written(&mut pause, stop.as_ref().err().unwrap(), true, 0, at), None, "no failure text: the pause's words take the readout");
    let two_hours = Some(Paused::TwoHours { until: at + FOREIGN_PAUSE_SECS });
    assert_eq!(paused_now(&mut pause, Some(0), at), two_hours);
    assert!(!listing_due(ListingStep::Write, true, two_hours), "the listing is held");
    assert!(!knock_arm_open(true, peak, true, two_hours), "and the knocks");
    let readout = listing_readout(ListingStep::Write, false, None, false, false);
    assert_eq!(paused_readout(two_hours, readout.clone()).0.as_deref(), Some(PAUSED_TWO_HOURS_WORDS));
    assert!(!renew_watch(&s.lease, &mut pause, at + 60), "the watch is left as it is while the two hours run");

    // The copy, not stopped yet, writes once more while they run.
    s.change_copy(&mut copy);
    let (_, theirs) = s.listing(&w, &node, 0, &there, at + 600, 4).await.expect("the copy rewrites its own listing");
    let g2 = gift_of(&theirs);
    s.chain.farm().await;
    s.change_copy(&mut copy);

    // The node starts again: the pause and the lease are read from their
    // files. Another station's keys read no pause from this file.
    let mut pause = ForeignPause::load(&pause_file, &keys);
    assert_eq!(paused_now(&mut pause, Some(0), at + FOREIGN_PAUSE_SECS - 1), two_hours, "held to its last second, a restart or not");
    assert_eq!(ForeignPause::load(&pause_file, &pause_keys(&root(141), &CK)).holds(0, at), None, "a pause is for the keys it was counted under");
    assert_eq!(ForeignPause::load(&pause_file, &pause_keys(&root(140), &[22; 32])).holds(0, at), None, "and a new contact key makes new keys");
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);

    // The two hours end. The watch starts afresh, so what the copy spent
    // meanwhile is the same time, not a second one: our write stops for
    // neither of the copy's gifts.
    let over = at + FOREIGN_PAUSE_SECS;
    assert_eq!(paused_now(&mut pause, Some(0), over), two_hours, "held until the lease's watch is afresh");
    assert!(renew_watch(&s.lease, &mut pause, over), "the heartbeat's first tick after the two hours");
    assert!(!renew_watch(&s.lease, &mut pause, over), "once");
    assert_eq!(paused_now(&mut pause, Some(0), over), None, "two hours on, nothing holds");
    assert!(!pause.note(0, over, g1.coin_id()), "the coin it was counted by is remembered across the restart, and counts nothing again");
    assert_eq!(paused_now(&mut pause, Some(0), over), None);
    assert!(listing_due(ListingStep::Write, true, paused_now(&mut pause, Some(0), over)));
    let (_, ours) = s.listing(&w, &node, 0, &here, over, 5).await.expect("it stops for neither of the copy's gifts");
    let g3 = gift_of(&ours);
    assert!(![g1, g2].contains(&g3), "a gift of our own");
    assert_eq!(s.gifts(0), 2, "our second");
    assert_eq!(paused_now(&mut pause, Some(0), over), None, "and nothing more is counted on the pause");
    s.chain.farm().await;

    // The copy is told of our spend, once, and writes again.
    s.change_copy(&mut copy);
    let sent = s.sent();
    let stop = s.listing(&w, &node, 0, &there, over + 600, 6).await;
    stopped(&stop, g3, &p0);
    assert_eq!(s.sent(), sent, "the copy sends nothing either");
    let (_, theirs) = s.listing(&w, &node, 0, &there, over + FOREIGN_PAUSE_SECS + 600, 7).await.expect("told once: the copy writes again");
    let g4 = gift_of(&theirs);
    s.chain.farm().await;
    s.change_copy(&mut copy);

    // That spend came after our write: the second time in the era, which
    // holds until the next era.
    let again = over + FOREIGN_PAUSE_SECS + 1_200;
    let stop = s.listing(&w, &node, 0, &here, again, 8).await;
    stopped(&stop, g4, &p0);
    assert_eq!(listing_not_written(&mut pause, stop.as_ref().err().unwrap(), true, 0, again), None);
    assert_eq!(paused_now(&mut pause, Some(0), again), Some(Paused::UntilNextEra));
    assert_eq!(paused_now(&mut pause, Some(0), again + 6 * 24 * 3600), Some(Paused::UntilNextEra), "for as long as the era lasts");
    assert!(!listing_due(ListingStep::Write, true, Some(Paused::UntilNextEra)));
    assert!(!renew_watch(&s.lease, &mut pause, again + FOREIGN_PAUSE_SECS), "no fresh watch under a pause until the next era");
    assert_eq!(paused_readout(Some(Paused::UntilNextEra), readout).0.as_deref(), Some(PAUSED_NEXT_EDITION_WORDS));

    s.chain.farm_to(ERA_BLOCKS).await;
    let next_era = again + 3 * 3600;
    assert_eq!(paused_now(&mut pause, Some(1), next_era), None, "in the next era nothing holds");
    let (_, next) = s.listing(&w, &node, 1, &here, next_era, 9).await.unwrap();
    let last = *dish.iter().find(|c| ![gift_of(&first), g1, g2, g3, g4].contains(&gift(&p0, **c))).expect("the last lobby coin");
    assert_eq!(next.payer, Payer::of_burner(&p1), "era 1's listing comes from P(1)");
    assert_eq!(next.coins, WriteCoins { parent: gift(&p1, last).coin_id(), parked: last.coin_id() }, "with era 1's first gift");
    assert_eq!(s.gifts(1), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the verdict's half: "the new verdict tells ours from
/// foreign by the lease's records", for the mark a version up to v0.56.0
/// left, whose rewrite spent P(0)'s coin c0 back to P(0) and paid nothing
/// ([`older_rewrite`]). It waits in the mempools when a block takes the other
/// copy's rewrite of c0 instead. The coin that block makes is the very coin
/// ours would have made (the same parent, puzzle hash and amount), under the
/// same hint, and only its memo is not ours. The mark reads pending while
/// the lease keeps the spend settling, and that word is not retold. Once c0
/// is spent SETTLED_DEPTH deep the chain's word is dead, its coin gone to
/// another spend. Our lease has recorded one spend of c0, the write's own,
/// so the listing's verdict retells it as lost to another copy of this
/// station and counts it on the pause by c0 ([`listing_verdict`]); the mark
/// is voided in those words. With the SSF wallet paying, the word stays as
/// it came and nothing is counted. So it does for a station whose contact
/// key or wallet was replaced after the rewrite went out: the mark's payer
/// is no longer its listing key ([`own_listing_burner`]), and no pause is
/// raised under the new keys.
///
/// One episode is one time. The copy rewrites its listing once more while
/// the two hours run, now with a gift of its own as this version does, which
/// our lease has no record of. When the two hours end the watch starts afresh
/// ([`renew_watch`]): our write adopts that gift and goes out with one of its
/// own, and nothing more is counted on the pause. Left as it
/// was, the watch would have stopped that write for the copy's gift and
/// counted the copy's one episode twice, silencing the station for the era. A
/// copy still running does raise the second count: its write after ours stops
/// our next one, until the next era.
#[tokio::test]
async fn an_older_versions_rewrite_that_loses_its_coin_to_the_other_copys_reads_dead_to_another_copy_and_is_counted_once() {
    let mut s = setup().await;
    let (dish, dish_made) = ready_dishes(&s, &[1; 4]).await;
    let (w, node) = (wallet(141), iroh::SecretKey::generate());
    let p0 = burner(141, 0);
    let payer = Payer::of_burner(&p0);
    let t = unix_now();
    let (here, there) = (entries(), entries_of("203.0.113.9:4444", 0));
    let (hint, first) = s.listing(&w, &node, 0, &here, t, 1).await.unwrap();
    s.turn().await;
    let c0 = burner_coin(&p0, first.coins.parent);
    let made = s.chain.record(c0.coin_id()).expect("the first listing landed").1;

    let body = |entries: &[AddrEntry], now: u64| presence_memo(NET, &node, &CK, 0, entries, now).unwrap().1;
    let ours = older_rewrite(&p0, c0, hint, body(&there, t + 600));
    push_for(&s.lease, &s.money, payer, &ours, &[(c0.coin_id(), made)]).await.unwrap();
    assert!(s.lease.spent_once(&c0.coin_id()), "one spend of ours on c0");
    let rewrite = MemoWrite {
        coins: WriteCoins::one(c0.coin_id()),
        acked: true,
        spend: s.lease.spend_of(&c0.coin_id()),
        memo: memo_of(&ours, hint),
        payer,
    };
    let mark = NodePublishMark::written(0, 2, "b".into(), t + 600, hint, &rewrite, node.public().to_string());
    let theirs = older_rewrite(&p0, c0, hint, body(&here, t + 601));
    assert_ne!(memo_of(&theirs, hint), rewrite.memo, "the copy's memo is another");
    s.chain.include_next(theirs);
    let taken = s.chain.farm().await;
    let c1 = burner_coin(&p0, c0.coin_id());
    assert_eq!(s.chain.record(c0.coin_id()).unwrap().2, Some(taken));
    assert_eq!(s.chain.children(c0.coin_id()), vec![c1], "the coin our rewrite would have made, made by the copy's");
    assert!(s.chain.mempool().is_empty(), "the block spent the rewrite's coin, so the mempools let it go");

    // The listing burner this station writes era 0 from, as the heartbeat
    // makes it for the verdict: the mark's own payer.
    let own = own_listing_burner(&root(141), &CK, &mark);
    assert_eq!(own, Payer::of_burner(&p0).hex());
    assert_eq!(mark.payer.as_deref(), Some(own.as_str()), "our listing burner paid for the rewrite");
    let own = own.as_str();
    let mut pause = ForeignPause::in_memory();
    let at = t + 1_800;
    s.reconcile().await;
    let word = presence_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word.clone().map(|w| w.0), Some(WriteStanding::Pending), "the lease still holds the spend");
    assert_eq!(listing_verdict(&s.lease, &mut pause, &mark, own, word.clone(), 0, at), (word, false), "pending is not retold");

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    s.reconcile().await;
    let word = presence_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word.clone().map(|w| w.0), Some(WriteStanding::Dead("its coin went to another spend of ours")), "the chain's word");
    // The same word read by a station whose listing key is no longer the
    // mark's payer: its contact key or its wallet was replaced after the
    // rewrite went out, and the mark stays on record until its next write.
    // Whoever took c0 holds a key this station no longer writes from, so
    // the word stays as it came and no pause is raised under the new keys.
    for (what, replaced) in [
        ("another contact key", own_listing_burner(&root(141), &[22; 32], &mark)),
        ("another wallet", own_listing_burner(&root(149), &CK, &mark)),
        ("another era's key", own_listing_burner(&root(141), &CK, &NodePublishMark { era: 1, ..mark.clone() })),
    ] {
        assert!(replaced != own, "{what}");
        assert!(s.lease.spent_once(&c0.coin_id()), "{what}: the lease's records alone would tell it");
        assert_eq!(listing_verdict(&s.lease, &mut pause, &mark, &replaced, word.clone(), 0, at), (word.clone(), false), "{what}");
    }
    assert_eq!(paused_now(&mut pause, Some(0), at), None, "and nothing is counted for any of them");
    assert_eq!(listing_word(&s.lease, &mark, own, word.clone()).1, Some(c0.coin_id()), "lost by c0");
    let (told, lost) = listing_verdict(&s.lease, &mut pause, &mark, own, word, 0, at);
    assert_eq!(told.clone().map(|w| w.0), Some(WriteStanding::Dead("another copy of this station spent its coin")), "one spend of ours, and it was not the one that took c0");
    assert!(lost);
    let two_hours = Some(Paused::TwoHours { until: at + FOREIGN_PAUSE_SECS });
    assert_eq!(paused_now(&mut pause, Some(0), at), two_hours, "counted on the pause");
    assert_eq!(presence_step(&mark, told, 0, s.chain.peak()), PresenceStep::Void("never landed — another copy of this station spent its coin".into()));
    assert_eq!(after_void_words(lost, two_hours, true), "its next write waits for the pause to end");
    assert!(!listing_due(ListingStep::Write, true, two_hours));

    // While the two hours run the copy rewrites its listing once more, as
    // this version does.
    let free = |s: &Setup| dish.iter().copied().find(|c| unspent(s, *c) && !s.lease.is_taken(&c.coin_id())).expect("a free lobby coin");
    let f1 = free(&s);
    s.money.push_tx(copys_write(&s, &p0, (f1, dish_made), &node, 0, &here, at + 600)).await.unwrap();
    s.chain.farm().await;
    let g1 = gift(&p0, f1);
    assert_eq!(s.chain.children(g1.coin_id()), vec![burner_coin(&p0, g1.coin_id())]);
    assert!(!s.lease.spent_once(&g1.coin_id()), "no spend of ours is on record for its gift");

    // The two hours end: the watch starts afresh, and our write goes out.
    // The copy's one episode is one time.
    let over = at + FOREIGN_PAUSE_SECS;
    assert!(renew_watch(&s.lease, &mut pause, over));
    assert_eq!(paused_now(&mut pause, Some(0), over), None);
    let (_, next) = s.listing(&w, &node, 0, &there, over, 3).await.expect("the writer stops for neither c0 nor the copy's gift");
    assert_eq!((next.payer, s.gifts(0)), (payer, 2), "with a gift of its own");
    s.turn().await;

    // A copy still running: its write after ours is the second time in the
    // era.
    let f2 = free(&s);
    s.money.push_tx(copys_write(&s, &p0, (f2, dish_made), &node, 0, &here, over + 600)).await.unwrap();
    s.chain.farm().await;
    let again = over + 1_200;
    let stop = s.listing(&w, &node, 0, &there, again, 4).await;
    stopped(&stop, gift(&p0, f2), &p0);
    assert_eq!(listing_not_written(&mut pause, stop.as_ref().err().unwrap(), false, 0, again), None);
    assert_eq!(paused_now(&mut pause, Some(0), again), Some(Paused::UntilNextEra));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the other copy's write landing as ours is sent, from
/// the same dish coin F. The copy's write waits in the mempools, and a block
/// that carries it comes just as ours is sent, so every node refuses ours as
/// a double spend. That is a refusal like any lost race's: F is handed back.
/// Both claims make the very same gift at P(0) (the same parent, puzzle hash
/// and amount), so the lease forgets that a spend of ours took it, since a
/// refused spend consumed nothing; left in its records, the copy's spend of
/// the gift would read as our own for ever. So the next write finds the gift
/// spent with no record of it and stops for it, and the one after claims
/// another dish coin.
#[tokio::test]
async fn a_write_refused_as_the_other_copys_claim_of_its_dish_coin_lands_leaves_no_record_of_the_gift_so_the_next_write_stops_for_it() {
    let mut s = setup().await;
    let (dish, made) = ready_dishes(&s, &[1, 1]).await;
    let (w, node) = (wallet(142), iroh::SecretKey::generate());
    let p0 = burner(142, 0);
    let t = unix_now();
    let (here, there) = (entries(), entries_of("203.0.113.9:4444", 0));
    let (_, first) = s.listing(&w, &node, 0, &here, t, 1).await.unwrap();
    s.turn().await;
    let f = left_of(&dish, &[first.coins.parked]);
    let g = gift(&p0, f);
    let theirs = copys_write(&s, &p0, (f, made), &node, 0, &here, t + 601);
    s.money.push_tx(theirs).await.unwrap();
    s.chain.block_before(ProtocolMessageTypes::SendTransaction);

    let lost = s.listing(&w, &node, 0, &there, t + 600, 2).await;
    assert!(!s.chain.reorg_staged(), "the block came as our write was sent");
    assert_eq!(s.chain.children(f.coin_id()), vec![g], "and took the copy's claim of the same lobby coin");
    assert_eq!(s.chain.children(g.coin_id()), vec![burner_coin(&p0, g.coin_id())]);
    assert_eq!(stopped_for(&lost), None, "refused, not stopped: the gift was not there when the writer looked");
    let lost = lost.map(|(_, write)| write);
    let why = refused(&lost).expect("every peer refused the push");
    assert_eq!(why.matches("DOUBLE_SPEND").count(), 2, "{why}");
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert!(!s.lease.spent_once(&g.coin_id()), "and no spend of ours is recorded on the gift");
    assert_eq!(s.gifts(0), 1, "nor counted");

    // Another lobby coin, so that what stops the next write is not a dry
    // dish.
    let (spare, _) = ready_dish(&s, 1).await;
    let sent = s.sent();
    let stop = s.listing(&w, &node, 0, &there, t + 1_200, 3).await;
    stopped(&stop, g, &p0);
    assert_eq!(s.sent(), sent, "nothing sent");
    let (_, next) = s.listing(&w, &node, 0, &there, t + 1_200 + FOREIGN_PAUSE_SECS, 4).await.expect("told once: the write goes out");
    assert_eq!(next.coins, WriteCoins { parent: gift(&p0, spare).coin_id(), parked: spare.coin_id() });
    assert_eq!(s.gifts(0), 2);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10 on a lease that kept no records of its own spends (an
/// older build's, or one whose file was lost), and a coin swept away by a
/// holder of the key. Two listings of ours land from P(0), and the lease is
/// then lost. The new lease's first look adopts every coin P(0) spent and
/// stops for none, since it cannot tell this station's earlier spends from
/// another copy's; the listing is written with the next gift, and only that
/// spend is recorded as one spend's alone. A holder of the key then sends the
/// coin that write left at P(0) elsewhere. The next write stops for that coin,
/// counted on the pause. The one after goes out with another gift, under the
/// fuse (§5.2), the landed ones still counted: four gifts, four counted.
#[tokio::test]
async fn a_lease_that_kept_no_records_adopts_what_its_key_spent_and_a_coin_swept_elsewhere_is_told_and_then_written_past() {
    let mut s = setup().await;
    let (dish, _) = ready_dishes(&s, &[1; 4]).await;
    let (w, node) = (wallet(143), iroh::SecretKey::generate());
    let p0 = burner(143, 0);
    let t = unix_now();
    let (here, there) = (entries(), entries_of("203.0.113.9:4444", 0));
    let (_, first) = s.listing(&w, &node, 0, &here, t, 1).await.unwrap();
    s.chain.farm().await;
    let (_, second) = s.listing(&w, &node, 0, &there, t + 600, 2).await.unwrap();
    s.turn().await;

    // The lease's file is lost: its records of the two gifts with it.
    s.lease = WalletLease::new();
    let (_, third) = s.listing(&w, &node, 0, &here, t + 1_200, 3).await.expect("the first look adopts what P(0) spent and stops for none of it");
    for gift in [first.coins.parent, second.coins.parent] {
        assert!(!s.lease.spent_once(&gift), "adopted: not known as one spend's alone");
    }
    assert!(s.lease.spent_once(&third.coins.parent), "the new write's gift is");
    assert_eq!(s.gifts(0), 3);
    s.turn().await;
    let c3 = burner_coin(&p0, third.coins.parent);

    // A holder of the key sends the coin that write left at P(0) elsewhere.
    let elsewhere = Bytes32::new([0x8f; 32]);
    s.chain.include_next(spent_elsewhere(&p0, c3, elsewhere));
    s.chain.farm().await;
    assert_eq!(s.chain.children(c3.coin_id()), vec![Coin::new(c3.coin_id(), elsewhere, 1)]);
    let sent = s.sent();
    let at = t + 1_800;
    let stop = s.listing(&w, &node, 0, &there, at, 4).await;
    stopped(&stop, c3, &p0);
    assert_eq!((s.sent(), s.gifts(0)), (sent, 3), "nothing sent, nothing claimed");
    let mut pause = ForeignPause::in_memory();
    assert_eq!(listing_not_written(&mut pause, stop.as_ref().err().unwrap(), false, 0, at), None);
    assert_eq!(paused_now(&mut pause, Some(0), at), Some(Paused::TwoHours { until: at + FOREIGN_PAUSE_SECS }));

    assert!(renew_watch(&s.lease, &mut pause, at + FOREIGN_PAUSE_SECS), "the watch starts afresh when the two hours end");
    let (_, fourth) = s.listing(&w, &node, 0, &there, at + FOREIGN_PAUSE_SECS, 5).await.unwrap();
    let spare = left_of(&dish, &[first.coins.parked, second.coins.parked, third.coins.parked]);
    assert_eq!(fourth.coins, WriteCoins { parent: gift(&p0, spare).coin_id(), parked: spare.coin_id() }, "from the last lobby coin");
    assert_eq!(s.gifts(0), 4, "no landed gift is given back: four gifts, four counted");
    assert!(s.chain.unanswered().is_empty());
}

/// A listing of P(0)'s coins that is cut short is neither compared with the
/// lease's records nor adopted into them (`claim_write::listing_write_with`).
/// The other copy rewrites the listing, and strays of 2 mojos paid
/// to P(0) (anyone can, stage 4 design §5.4) then fill the listing past the
/// pages one lookup follows. The pages that are read list the copy's gift
/// spent, and coins of 1 mojo that say writes from P(0) have landed, so our
/// write goes out, and nothing stops it. Once the listing is whole the next
/// write stops for that gift: the cut listing adopted nothing. A lease that
/// kept no records then writes on a cut listing first. Its first whole look
/// adopts every spent coin and stops for none, our own earlier gift past the
/// cut among them, which a watch started on the cut listing would have told
/// of as another copy's.
#[tokio::test]
async fn a_listing_of_the_keys_coins_cut_short_is_neither_compared_nor_adopted_and_the_spend_is_told_once_it_is_whole() {
    let mut s = setup().await;
    // A lobby coin a block, so that the lobby's own listing ends though a
    // page holds two coin states.
    let mut dish = Vec::new();
    for _ in 0..5 {
        dish.push(ready_dish(&s, 1).await);
    }
    let (w, node) = (wallet(144), iroh::SecretKey::generate());
    let p0 = burner(144, 0);
    let t = unix_now();
    let (here, there) = (entries(), entries_of("203.0.113.9:4444", 0));
    let (_, first) = s.listing(&w, &node, 0, &here, t, 1).await.unwrap();
    s.turn().await;
    let (f, made) = *dish.iter().find(|(coin, _)| coin.coin_id() != first.coins.parked).expect("a free lobby coin");
    s.money.push_tx(copys_write(&s, &p0, (f, made), &node, 0, &there, t + 600)).await.unwrap();
    s.chain.farm().await;
    let g = gift(&p0, f);
    for _ in 0..=MAX_FAUCET_PAGES {
        s.chain.fund(p0.puzzle_hash(), 2, None);
    }
    s.chain.farm().await;

    // Two coin states a page: our first gift and the coin its write left,
    // then the copy's, then pages of the strays' block that never end.
    let whole = 100_000;
    s.chain.set_page_limit(2);
    let (records, partial) = crate::chia_faucet::records_at(&s.money, p0.puzzle_hash()).await.unwrap();
    assert!(partial && records.iter().any(|r| r.coin == g && r.spent), "cut short, after the copy's gift");
    let (_, cut) = s.listing(&w, &node, 0, &here, t + 1_200, 2).await.expect("not compared: the write goes out");
    s.chain.farm().await;
    s.chain.set_page_limit(whole);
    let stop = s.listing(&w, &node, 0, &here, t + 1_800, 3).await;
    stopped(&stop, g, &p0);

    // A lease that kept no records, and a cut listing as its first look.
    s.lease = WalletLease::new();
    s.chain.set_page_limit(2);
    let (records, partial) = crate::chia_faucet::records_at(&s.money, p0.puzzle_hash()).await.unwrap();
    assert!(partial && records.iter().all(|r| r.coin.coin_id() != cut.coins.parent), "our last gift is past the cut");
    s.listing(&w, &node, 0, &here, t + 2_400, 4).await.expect("not compared on the new lease either");
    s.chain.farm().await;
    s.chain.set_page_limit(whole);
    s.listing(&w, &node, 0, &here, t + 3_000, 5).await.expect("the first whole look adopts every spent coin and stops for none");
    assert!(!s.lease.spent_once(&cut.coins.parent) && !s.lease.spent_once(&g.coin_id()), "adopted");
    assert_eq!(s.gifts(0), 4, "our four writes' gifts");
    assert!(s.chain.unanswered().is_empty());
}

/// Anybody can pay a mojo to the lobby dish's address, and a coin under the
/// dish's price can never be claimed, so it stays there for good. With more
/// of them than the page budget follows, a listing of every coin at the
/// address is cut short before it comes to a coin that pays. The dish's own
/// listing asks the full nodes for coins of the price or more, and they
/// leave the others out before they count a page: it is whole, it holds the
/// one coin that pays, and a write claims that coin.
#[tokio::test]
async fn dust_at_the_lobbys_address_neither_cuts_the_dishs_listing_short_nor_hides_the_coin_that_pays() {
    let mut s = setup().await;
    let at = lobby().puzzle_hash();
    // Two coin states a page: a block of its own for each stray, a mojo or
    // one mojo short of the price, and more pages of them than a listing
    // follows.
    for n in 0..2 * MAX_FAUCET_PAGES + 2 {
        s.chain.fund(at, if n % 2 == 0 { 1 } else { PRICE - 1 }, None);
        s.chain.farm().await;
    }
    // Then the one coin that pays, past every page of them.
    let (dish, _) = ready_dish(&s, 2).await;
    s.chain.set_page_limit(2);

    let every = crate::chia_faucet::unspent_at(&s.money, at).await.unwrap();
    assert!(every.partial, "a listing of every coin there ends in the strays");
    assert_eq!(every.coins.len(), 2 * MAX_FAUCET_PAGES, "one page budget of them");
    assert!(every.coins.iter().all(|c| c.coin != dish && c.coin.amount < PRICE), "the coin that pays not among them");

    let listed = crate::chia_faucet::dish_unspent(&s.money, &lobby()).await.unwrap();
    assert!(!listed.partial, "the dish's own listing is whole");
    assert_eq!(listed.coins.iter().map(|c| c.coin).collect::<Vec<_>>(), vec![dish], "and holds the coin that pays, alone");

    let (w, node) = (wallet(150), iroh::SecretKey::generate());
    let (_, write) = s.listing(&w, &node, 0, &entries(), unix_now(), 1).await.expect("a write finds the coin that pays");
    assert_eq!(write.coins.parked, dish.coin_id(), "and claims it");
    s.chain.farm().await;
    assert_eq!(s.chain.record(dish.coin_id()).and_then(|(_, _, spent)| spent), Some(s.chain.peak()), "the claim landed");
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §3.2, §4.1's knock row and §5.2: a
/// knock goes out from its own burner key K(h), the knock key of the
/// wallet's root for the host's inbox hint and node id, though the SSF
/// wallet W holds no coin. Its payer is K(h), neither W nor the listing
/// burner P(0). It is one bundle claiming a lobby dish coin F and spending
/// the gift g, signed by K(h) alone over g, with the dish's fee; F is parked under
/// K(h), which holds the key's next write and not the wallet's, and the
/// gift is counted once. Once it lands it opens for the host, with the
/// knocker's contact key, through g, and a stranger who can derive the hint
/// opens nothing with its own card key. The knock book's entry files g, F
/// and K(h), and its reader confirms it. A second knock for the same host
/// and era, with no entry in the book to skip it, is already knocked:
/// nothing is claimed, sent or counted, its words name no burner, and the
/// knock arm drops it and skips the host for the rest of the era.
#[tokio::test]
async fn a_knock_from_its_own_burner_opens_for_the_host_only() {
    let mut s = setup().await;
    let (w, node) = (wallet(74), iroh::SecretKey::generate());
    let (req, host_kx) = host_card([74; 32]);
    let key = knock_key(74, &req, 0);
    let payer = Payer::of_burner(&key);
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    let ck_from = [44u8; 32];
    let (hint, write) = s.knock(74, &node, &req, 0, move || Ok(Some(ck_from)), 1).await.unwrap();
    assert_eq!(hint, knock_hint(NET, &req, &ROOM_KEY, 0), "under the host's inbox hint");
    assert_eq!(write.payer, payer, "K(h) pays");
    assert!(write.payer != Payer::of(&w) && write.payer != Payer::of_burner(&burner(74, 0)), "neither W nor P(0)");
    let f = *dish.iter().find(|c| c.coin_id() == write.coins.parked).expect("a lobby coin, parked");
    let other = *dish.iter().find(|c| c.coin_id() != f.coin_id()).expect("the other lobby coin");
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });
    let bundle = s.chain.received().last().cloned().expect("the knock was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "F's claim, then g's spend");
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g));
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee);
    assert_eq!(s.gifts(0), 1, "one gift counted");
    assert!(s.lease.outgoing_pending_for(payer) && !s.lease.outgoing_pending_for(Payer::of(&w)), "K(h)'s write in flight, not W's");

    let landed = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| (o.item.from, o.item.ck_from)).collect::<Vec<_>>(), vec![(node.public(), Some(ck_from))], "it opens for the host");
    assert_eq!((opened[0].coin_id, opened[0].confirmed_height), (burner_coin(&key, g.coin_id()).coin_id(), landed), "through g");
    let stranger = crate::chia_contact::kx_card_secret(&iroh::SecretKey::generate());
    let theirs = read_inbox(NET, &s.carrier, &stranger, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert!(theirs.is_empty(), "a stranger's card opens nothing");
    let entry = sent_knock_of(&req, 0, hint, &write, unix_now());
    assert_eq!(
        (entry.coin_id.clone(), entry.parked.clone(), entry.payer.clone()),
        (hex::encode(g.coin_id()), hex::encode(f.coin_id()), Some(payer.hex())),
        "the entry files g, F and K(h)"
    );
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    let book = KnockBook::default();
    assert!(!knock_skipped(&book, &ChainKnocked::default(), &req.host, 0), "no entry in the book: the arm asks for the knock");
    let again = s.knock(74, &node, &req, 0, move || Ok(Some(ck_from)), 2).await.map(|(_, write)| write);
    assert!(knocked_already(&again), "{:?}", again.as_ref().err());
    let e = again.as_ref().err().expect("already knocked");
    assert_eq!(already_knocked(e), Some(&AlreadyKnocked));
    knock_names_no_burner(e, &req, &key);
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "nothing more sent");
    assert_eq!(s.gifts(0), 1, "no second gift");
    assert!(!s.lease.is_taken(&other.coin_id()) && s.chain.record(other.coin_id()).is_some_and(|r| r.2.is_none()), "the other lobby coin, unspent");
    let (queue, rest, found) = knock_arm(e, &req, 0);
    assert!(queue.is_empty() && rest.is_none(), "dropped, with no rest");
    assert!(found.holds(&req.host, 0) && knock_skipped(&book, &found, &req.host, 0), "the host skipped for the era");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the crash row, and §4.1's knock row, for a knock: a
/// stop between the parking and the push. The knock from K(h) was built,
/// sealed to g, and parked under K(h) as its payer, and never sent. After
/// the restart the lease reads K(h) back as the spend's payer, so the next
/// knock waits (`BurnerWait::Held`), a wait the knock arm queues again with
/// no attempt used, while the reconciliation pushes the saved bundle. Once
/// it lands, the spend settling, the next knock is already knocked at once;
/// so it is once the spend has settled and the lease let it go, and so it
/// is on a fresh lease with the lease's file lost, where g's spent record
/// answers. The one bundle sent is the one built before the stop, and since
/// the stopped run never pushed it, the fuse counts no gift.
#[tokio::test]
async fn a_knock_key_still_in_flight_after_a_restart_only_waits_and_once_its_knock_landed_is_never_written_again() {
    let mut s = setup().await;
    let dir = Dir::new("restart-knock");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(75), iroh::SecretKey::generate());
    let (req, host_kx) = host_card([75; 32]);
    let key = knock_key(75, &req, 0);
    let payer = Payer::of_burner(&key);
    let hint = knock_hint(NET, &req, &ROOM_KEY, 0);
    let (f, made) = ready_dish(&s, 10).await;
    let g = gift(&key, f);
    let memo = knock_memo(NET, &node, &req, &ROOM_KEY, 0, g.coin_id(), None, unix_now()).unwrap();
    let built = built_by_hand(&s, &key, (f, made), 0, hint, memo);
    let before = WalletLease::new();
    restore(&before, &path, &w);
    park_for(&before, payer, &built.bundle, &[(f.coin_id(), made)]);
    drop(before);
    assert!(s.chain.received().is_empty(), "the push never left");

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(payer) && !s.lease.outgoing_pending_for(Payer::of(&w)), "K(h), read back from the file as the payer");
    let waiting = s.knock(75, &node, &req, 0, || Ok(None), 1).await.map(|(_, write)| write);
    assert_eq!(waited(&waiting), Some(BurnerWait::Held), "the restored spend holds the knock");
    let e = waiting.as_ref().err().expect("it waited");
    knock_names_no_burner(e, &req, &key);
    let (queue, rest, found) = knock_arm(e, &req, 0);
    assert_eq!(queue, VecDeque::from([req.clone()]), "queued again, no attempt used");
    assert!(rest.is_some() && !found.holds(&req.host, 0), "a wait: the arm rests, and the host is not noted");
    assert_eq!(s.chain.mempool(), vec![built.bundle.name()], "its reconciliation pushed the saved bundle");
    assert_eq!(s.gifts(0), 0, "the bundle parked by the stopped run counted no gift here");

    let landed = s.chain.farm().await;
    assert_eq!(s.chain.record(g.coin_id()), Some((g, landed, Some(landed))), "g made and spent in one block");
    let landed_knock = s.knock(75, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert!(knocked_already(&landed_knock), "landed, the spend settling: {:?}", landed_knock.as_ref().err());
    assert!(s.lease.is_settling(&f.coin_id()) && s.lease.holds_for(payer), "still settling");
    knock_names_no_burner(landed_knock.as_ref().err().unwrap(), &req, &key);
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![built.written.coin_id()], "the knock built before the stop opens for the host");

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    s.reconcile().await;
    assert!(!s.lease.holds_for(payer), "settled: the lease let it go");
    let settled = s.knock(75, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert!(knocked_already(&settled), "settled: {:?}", settled.as_ref().err());

    s.lease = WalletLease::new();
    let lost = s.knock(75, &node, &req, 0, || Ok(None), 4).await.map(|(_, write)| write);
    assert!(knocked_already(&lost), "the lease's file lost, g's spent record answers: {:?}", lost.as_ref().err());

    assert_eq!(s.sent(), HashSet::from([built.bundle.name()]), "the saved bundle, never built again");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, a burner spent elsewhere, for a knock's key: a knock
/// from K(h) lands, and inside SETTLED_DEPTH of its landing a holder of
/// K(h)'s key that is not this lease (a cloned folder, §10) spends the coin
/// the knock made to another puzzle hash. K(h) now holds no coin, and the
/// lease still holds the knock's spend settling: a rewritten slot would wait
/// for it to settle, and on a lease with nothing of K(h)'s it would be
/// written again. A knock's key reads its spent records instead: the next
/// knock is already knocked on the test's lease and on a fresh one. Nothing
/// is claimed, sent or counted, and the landed gift is not given back.
#[tokio::test]
async fn a_knock_whose_coin_a_clone_spent_elsewhere_is_already_knocked_on_any_lease_and_never_funded_again() {
    let mut s = setup().await;
    let node = iroh::SecretKey::generate();
    let (req, _) = host_card([88; 32]);
    let key = knock_key(88, &req, 0);
    let payer = Payer::of_burner(&key);
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    let (hint, write) = s.knock(88, &node, &req, 0, || Ok(None), 1).await.unwrap();
    let first = s.chain.received().last().cloned().expect("the knock was sent");
    let other = *dish.iter().find(|c| c.coin_id() != write.coins.parked).expect("the other lobby coin");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    let written = burner_coin(&key, write.coins.parent);
    let elsewhere = Bytes32::new([0x88; 32]);
    s.chain.include_next(spent_elsewhere(&key, written, elsewhere));
    let gone = s.chain.farm().await;
    assert!(gone - landed < SETTLED_DEPTH, "inside SETTLED_DEPTH of the landing");
    assert_eq!(s.chain.record(written.coin_id()).unwrap().2, Some(gone), "the knock's coin spent outside the lease");
    s.reconcile().await;
    assert!(s.lease.is_settling(&write.coins.parked) && s.lease.holds_for(payer), "the knock's spend still settling");

    let settling = s.knock(88, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert!(knocked_already(&settling), "on the test's lease, not a wait: {:?}", settling.as_ref().err());
    knock_names_no_burner(settling.as_ref().err().unwrap(), &req, &key);
    s.lease = WalletLease::new();
    let fresh = s.knock(88, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert!(knocked_already(&fresh), "on a fresh lease, not funded again: {:?}", fresh.as_ref().err());

    assert_eq!(s.sent(), HashSet::from([first.name()]), "nothing more sent");
    assert!(!s.lease.is_taken(&other.coin_id()) && s.chain.record(other.coin_id()).is_some_and(|r| r.2.is_none()), "the other lobby coin, unclaimed");
    assert_eq!(s.gifts(0), 1, "the landed gift stays counted, and is not given back");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.2 R7, §5.4 and §9, coins others put at knock keys, each
/// at another host's K(h) of one wallet. Only K(h) can spend a coin there, so
/// only a spent one means "already knocked", and an unspent one says nothing:
/// - a stray of 2 mojos does not stop the knock;
/// - nor does the gift of a claim of ours that a peer lifted out of our
///   bundle and pushed alone (§5.4), which stays at K(h) unspent;
/// - nor does a lone coin of 1 mojo a stranger paid there;
/// - each of those knocks goes out with a gift of its own from a lobby coin
///   of its own and opens for its host, and what the others put there stays
///   unspent and in no bundle;
/// - a coin there that K(h) spent is a write of it: already knocked at once,
///   as the three are once they landed.
///
/// No knock that is already knocked sends, claims or counts anything.
#[tokio::test]
async fn a_coin_others_put_at_a_knock_key_neither_stops_its_knock_nor_is_spent_and_only_a_coin_the_key_spent_means_already_knocked() {
    let mut s = setup().await;
    let node = iroh::SecretKey::generate();
    let [(two, two_kx), (lifted, lifted_kx), (lone, lone_kx), (written, _)] = [[0x76; 32], [0x77; 32], [0x79; 32], [0x78; 32]].map(host_card);
    let [k_two, k_lifted, k_lone, k_written] = [&two, &lifted, &lone, &written].map(|req| knock_key(76, req, 0));
    let (dish, _) = ready_dishes(&s, &[1; 4]).await;
    let stray = s.chain.fund(k_two.puzzle_hash(), 2, None);
    s.money.push_tx(claim(&s, &lobby(), dish[0], k_lifted.puzzle_hash())).await.unwrap();
    let g_lifted = gift(&k_lifted, dish[0]);
    let paid = s.chain.fund(k_lone.puzzle_hash(), 1, None);
    let own = s.chain.fund(k_written.puzzle_hash(), 1, None);
    s.chain.farm().await;
    s.chain.include_next(spent_elsewhere(&k_written, own, k_written.puzzle_hash()));
    s.chain.farm().await;
    assert!(unspent(&s, g_lifted), "the lifted claim's gift, at its K(h)");
    assert!(!unspent(&s, own), "and a coin a key spent");

    let knocks = [(&two, &two_kx, &k_two, stray), (&lifted, &lifted_kx, &k_lifted, g_lifted), (&lone, &lone_kx, &k_lone, paid)];
    for (n, (req, kx, key, coin)) in (1u32..).zip(knocks) {
        let what = format!("beside a coin of {} mojo(s), knock {n}", coin.amount);
        let (_, write) = s.knock(76, &node, req, 0, || Ok(None), u64::from(n)).await.expect(&what);
        let f = *dish[1..].iter().find(|c| c.coin_id() == write.coins.parked).expect("a lobby coin, parked");
        let g = gift(key, f);
        assert_eq!((write.coins.parent, write.payer), (g.coin_id(), Payer::of_burner(key)), "{what}");
        let bundle = s.chain.received().last().cloned().expect("the knock was sent");
        assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "{what}: a gift of its own");
        assert_eq!(s.gifts(0), n, "{what}");
        let landed = s.chain.farm().await;
        let opened = read_inbox(NET, &s.carrier, kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
        assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![burner_coin(key, g.coin_id()).coin_id()], "{what}: opens for its host");
        // The next knock comes from another payer: its turn first (T4).
        s.turn().await;
        assert!(unspent(&s, coin), "{what}: never spent");
    }
    assert!(s.chain.received().iter().all(|b| b.coin_spends.iter().all(|cs| ![stray, g_lifted, paid].contains(&cs.coin))), "and in no bundle");

    let sent = s.sent();
    for (req, key, what) in [(&two, &k_two, "beside the stray"), (&lifted, &k_lifted, "beside the lifted claim"), (&lone, &k_lone, "beside a lone mojo"), (&written, &k_written, "a coin the key spent")] {
        let again = s.knock(76, &node, req, 0, || Ok(None), 9).await.map(|(_, write)| write);
        assert!(knocked_already(&again), "{what}: {:?}", again.as_ref().err());
        knock_names_no_burner(again.as_ref().err().unwrap(), req, key);
    }
    assert_eq!(s.sent(), sent, "nothing more sent");
    assert_eq!(s.gifts(0), 3, "nothing more counted");
    assert!(!s.lease.outgoing_pending(), "nothing parked");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §3.2 and §5.2: two knocks to two hosts in one era come
/// from two burners, one per host's inbox hint, each funded by a gift of its
/// own from a lobby coin of its own. They share no payer, puzzle hash, gift
/// or dish coin, and each opens for its own host alone.
#[tokio::test]
async fn two_knocks_to_two_hosts_in_one_era_come_from_two_burners_with_two_gifts() {
    let mut s = setup().await;
    let node = iroh::SecretKey::generate();
    let ((a, a_kx), (b, b_kx)) = (host_card([0x7a; 32]), host_card([0x7b; 32]));
    let (k_a, k_b) = (knock_key(77, &a, 0), knock_key(77, &b, 0));
    ready_dishes(&s, &[1, 1]).await;
    let (_, to_a) = s.knock(77, &node, &a, 0, || Ok(None), 1).await.unwrap();
    // Two payers: the second goes out once the first's turn has passed (T4).
    s.turn().await;
    let (_, to_b) = s.knock(77, &node, &b, 0, || Ok(None), 2).await.unwrap();
    assert_eq!((to_a.payer, to_b.payer), (Payer::of_burner(&k_a), Payer::of_burner(&k_b)));
    assert!(to_a.payer != to_b.payer && k_a.puzzle_hash() != k_b.puzzle_hash(), "two burners");
    assert!(to_a.coins.parked != to_b.coins.parked && to_a.coins.parent != to_b.coins.parent, "two dish coins, two gifts");
    assert_eq!(s.gifts(0), 2);
    let landed = s.chain.farm().await;
    for (req, kx, write, key) in [(&a, &a_kx, &to_a, &k_a), (&b, &b_kx, &to_b, &k_b)] {
        let opened = read_inbox(NET, &s.carrier, kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
        assert_eq!(opened.iter().map(|o| (o.item.from, o.coin_id)).collect::<Vec<_>>(), vec![(node.public(), burner_coin(key, write.coins.parent).coin_id())], "its own knock opens");
    }
    for (kx, other) in [(&a_kx, &b), (&b_kx, &a)] {
        let crossed = read_inbox(NET, &s.carrier, kx, &other.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
        assert!(crossed.is_empty(), "one host's card opens nothing under the other's hint");
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §3.1's Slots (one key per host per era) and P6a's rule
/// that neither of two cards naming one contact key shadows the other
/// (`chia_watch`): two hosts whose signed cards name one contact key share
/// the inbox hint of a room's lane in an era, and each still gets a knock
/// of its own through the knock arm's step
/// ([`knock_on_path`]). Each is written from a burner key of its own, bound
/// to its host's node id ([`knock_burner`]), with a gift of its own from a
/// dish coin of its own, under the one hint. The second host is asked for
/// while the first knock is still parked (in flight past T4's hold, so the
/// second waits on nothing), and the step does not file that
/// knock as the second host's, since another host's key paid for it.
/// Neither is read as already knocked. Once they land each opens for its
/// own host alone, and a second knock to either host is already knocked by
/// its own key.
#[tokio::test]
async fn two_hosts_whose_cards_share_a_contact_key_each_get_a_knock_from_a_burner_of_its_own() {
    let mut s = setup().await;
    s.past_the_hold();
    let node = iroh::SecretKey::generate();
    let ((a, a_kx), (b, b_kx)) = (host_card([0x95; 32]), host_card([0x95; 32]));
    let hint = knock_hint(NET, &a, &ROOM_KEY, 0);
    assert_eq!(knock_hint(NET, &b, &ROOM_KEY, 0), hint, "one contact key, one inbox hint");
    let (k_a, k_b) = (knock_key(93, &a, 0), knock_key(93, &b, 0));
    assert!(k_a.puzzle_hash() != k_b.puzzle_hash(), "a key each");
    ready_dishes(&s, &[1, 1]).await;
    let at = unix_now();
    let (hint_a, to_a) = arm_wrote(s.arm_knock(93, &node, &a, 0, || Ok(None), at, 1).await);
    assert!(s.lease.outgoing_pending_for(Payer::of_burner(&k_a)), "A's knock parked");
    let (hint_b, to_b) = arm_wrote(s.arm_knock(93, &node, &b, 0, || Ok(None), at, 2).await);
    assert_eq!((hint_a, hint_b), (hint, hint), "both under the one hint");
    assert_eq!((to_a.payer, to_b.payer), (Payer::of_burner(&k_a), Payer::of_burner(&k_b)), "two burners");
    assert!(to_a.coins.parked != to_b.coins.parked && to_a.coins.parent != to_b.coins.parent, "two dish coins, two gifts");
    assert_eq!(s.gifts(0), 2);
    let sent = s.sent();
    assert_eq!(sent.len(), 2, "two knocks sent");

    let landed = s.chain.farm().await;
    for (req, kx, write, key) in [(&a, &a_kx, &to_a, &k_a), (&b, &b_kx, &to_b, &k_b)] {
        let opened = read_inbox(NET, &s.carrier, kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
        assert_eq!(
            opened.iter().map(|o| (o.item.from, o.coin_id)).collect::<Vec<_>>(),
            vec![(node.public(), burner_coin(key, write.coins.parent).coin_id())],
            "its own knock opens under the shared hint, and the other's does not"
        );
    }
    // The two knocks' turn passes first: each landing would space the
    // other's key (T4) before its own coin is read.
    s.turn().await;
    for (seed, req) in [(3, &a), (4, &b)] {
        let again = s.knock(93, &node, req, 0, || Ok(None), seed).await.map(|(_, write)| write);
        assert!(knocked_already(&again), "{:?}", again.as_ref().err());
    }
    assert_eq!(s.sent(), sent, "nothing more sent");
    assert_eq!(s.gifts(0), 2, "no third gift");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, the crash window, under an inbox hint two hosts
/// share: host A's knock goes out from A's own key through the knock arm's
/// step, and the node stops before `knocks.json` is saved. It restarts with
/// the book lost and the lease restored from its file, A's
/// spend parked, in flight past T4's hold. Host B, whose card names the same
/// contact key, is asked for
/// first: the step does not file A's held knock as B's, since A's key paid
/// for it, and B's knock is written from B's own key under the same hint.
/// Then A is asked for again, and the step files A's lost entry from the
/// lease, exactly the entry the heartbeat would have saved, though B's
/// write under the hint is the newer: the lease's writes under the hint are
/// read whole ([`WalletLease::held_writes_under`]), and A's own is found
/// behind B's. Nothing more is written for A. Asked for again with its entry
/// lost too, B's own knock is filed the same way. Once both land each opens
/// for its own host.
#[tokio::test]
async fn a_knock_whose_entry_a_restart_lost_is_not_filed_as_another_hosts_under_a_shared_contact_key_and_is_filed_again_as_its_own() {
    let mut s = setup().await;
    s.past_the_hold();
    let dir = Dir::new("lost-shared-knock");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(94), iroh::SecretKey::generate());
    let ((a, a_kx), (b, b_kx)) = (host_card([0x96; 32]), host_card([0x96; 32]));
    let (k_a, k_b) = (knock_key(94, &a, 0), knock_key(94, &b, 0));
    ready_dishes(&s, &[1, 1]).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let at = unix_now();
    let (hint, to_a) = arm_wrote(s.arm_knock(94, &node, &a, 0, || Ok(None), at, 1).await);
    let a_bundle = s.chain.received().last().cloned().expect("A's knock was sent");
    let saved = sent_knock_of(&a, 0, hint, &to_a, at);

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(Payer::of_burner(&k_a)), "A's spend restored, parked");
    let book = KnockBook::default();
    assert!(!knock_skipped(&book, &ChainKnocked::default(), &b.host, 0), "B has no entry: the arm takes its step");
    let (hint_b, to_b) = arm_wrote(s.arm_knock(94, &node, &b, 0, || Ok(None), at, 2).await);
    assert_eq!((hint_b, to_b.payer), (hint, Payer::of_burner(&k_b)), "B's own key, under the one hint");
    let b_bundle = s.chain.received().last().cloned().expect("B's knock was sent");
    assert_eq!(s.gifts(0), 2, "a gift each");

    assert!(!knock_skipped(&book, &ChainKnocked::default(), &a.host, 0), "the book lost: the arm takes its step for A");
    let lost = arm_refiled(&s.arm_knock(94, &node, &a, 0, || Ok(None), at, 3).await).expect("A's knock, filed again behind B's");
    assert_eq!(lost, saved, "the entry the heartbeat would have saved");
    assert_eq!(lost.payer, Some(Payer::of_burner(&k_a).hex()), "naming A's own key");
    assert_eq!(s.sent(), HashSet::from([a_bundle.name(), b_bundle.name()]), "nothing more sent");
    assert_eq!(s.gifts(0), 2, "no third gift");

    let saved_b = sent_knock_of(&b, 0, hint, &to_b, at);
    let refiled = arm_refiled(&s.arm_knock(94, &node, &b, 0, || Ok(None), at, 4).await);
    assert_eq!(refiled, Some(saved_b), "B's own knock, its entry lost too");
    assert_eq!(s.sent(), HashSet::from([a_bundle.name(), b_bundle.name()]), "and nothing more sent");

    let landed = s.chain.farm().await;
    for (req, kx, write, key) in [(&a, &a_kx, &to_a, &k_a), (&b, &b_kx, &to_b, &k_b)] {
        let opened = read_inbox(NET, &s.carrier, kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
        assert_eq!(opened.iter().map(|o| (o.item.from, o.coin_id)).collect::<Vec<_>>(), vec![(node.public(), burner_coin(key, write.coins.parent).coin_id())], "its own knock opens");
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4, per payer, and §8.3, the crash window's wait: a
/// node's knock and its listing in one era come from two burners, K(h) and
/// P(0), and only the listing's first write waits on the SSF wallet. With a
/// spend wallet W78 pays for in flight, W78's knock goes out from its K(h),
/// and W78's listing waits (`BurnerWait::MoneyInFlight`). With W79's knock
/// in flight, W79's listing goes out with no wait, since the knock is
/// K(h)'s and not the wallet's. Three lobby coins are claimed. Once they
/// land, both of W79's writes are read back, and they share no puzzle hash,
/// gift or dish coin. W78's spend landed too, so once its turn has passed
/// its listing goes out from the fourth. T4's spacing is not this test's:
/// every spend here has been in flight past T4's hold
/// ([`Setup::past_the_hold`]).
#[tokio::test]
async fn a_knock_and_the_listing_of_one_node_in_one_era_come_from_two_burners_and_only_the_listings_first_write_waits_on_the_ssf_wallet() {
    let mut s = setup().await;
    s.past_the_hold();
    let (w78, w79) = (wallet(78), wallet(79));
    let (node78, node79) = (iroh::SecretKey::generate(), iroh::SecretKey::generate());
    let ((host78, _), (host79, host79_kx)) = (host_card([0x7c; 32]), host_card([0x7d; 32]));
    let (dish, _) = ready_dishes(&s, &[1, 1, 1, 1]).await;
    let coin = s.chain.fund(our_puzzle_hash(&w78), PURSE, None);
    let funded = s.chain.farm().await;
    let spend = our_memo(&w78, coin, Bytes32::new([0x78; 32]), b"a spend of W78's, in flight".to_vec());
    s.push(&w78, &spend, (coin.coin_id(), funded)).await.unwrap();
    assert!(s.lease.outgoing_pending_for(Payer::of(&w78)), "W78's spend parked, live");

    let (_, knock78) = s.knock(78, &node78, &host78, 0, || Ok(None), 1).await.expect("a knock does not wait on the SSF wallet");
    assert_eq!(knock78.payer, Payer::of_burner(&knock_key(78, &host78, 0)));
    let at = unix_now();
    let held = s.listing(&w78, &node78, 0, &entries(), at, 2).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::MoneyInFlight), "the listing's first write waits on W78's spend");

    let (_, knock79) = s.knock(79, &node79, &host79, 0, || Ok(None), 3).await.unwrap();
    assert!(s.lease.outgoing_pending_for(knock79.payer) && !s.lease.outgoing_pending_for(Payer::of(&w79)), "W79's knock in flight, paid by its K(h)");
    let (_, listing79) = s.listing(&w79, &node79, 0, &entries(), at, 4).await.expect("not held by the knock");
    assert_eq!(listing79.payer, Payer::of_burner(&burner(79, 0)), "P(0) writes");
    let claimed = |s: &Setup| dish.iter().filter(|c| s.lease.is_taken(&c.coin_id()) || s.chain.record(c.coin_id()).is_some_and(|r| r.2.is_some())).count();
    assert_eq!((claimed(&s), s.gifts(0)), (3, 3), "three lobby coins claimed, three gifts");

    let landed = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host79_kx, &host79.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![burner_coin(&knock_key(79, &host79, 0), knock79.coins.parent).coin_id()], "W79's knock read back");
    let listed = read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    let listed79: Vec<Bytes32> = listed.iter().filter(|r| r.record.node_id == node79.public().to_string()).map(|r| r.coin_id).collect();
    assert_eq!(listed79, vec![burner_coin(&burner(79, 0), listing79.coins.parent).coin_id()], "W79's listing read back");
    assert!(knock_key(79, &host79, 0).puzzle_hash() != burner(79, 0).puzzle_hash() && knock79.payer != listing79.payer, "two burners");
    assert!(knock79.coins.parent != listing79.coins.parent && knock79.coins.parked != listing79.coins.parked, "no gift or dish coin shared");

    s.turn().await;
    let (_, listing78) = s.listing(&w78, &node78, 0, &entries(), at, 5).await.expect("W78's spend landed and its turn passed: its listing goes out");
    assert_eq!(listing78.payer, Payer::of_burner(&burner(78, 0)));
    assert_eq!((claimed(&s), s.gifts(0)), (4, 4), "the fourth lobby coin");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, Dish dry or griefed, and §5.2, for a knock: with no
/// lobby coin ready the knock from K(h) waits (`BurnerWait::NoCoinReady`),
/// which the knock arm queues again with no attempt used, resting the arm.
/// Nothing is sent, parked or counted, and no word of it names K(h). Once a
/// lobby coin is ready, the same request goes out from it.
#[tokio::test]
async fn a_knock_with_no_dish_coin_ready_waits_without_an_attempt_and_goes_out_once_one_is() {
    let mut s = setup().await;
    let node = iroh::SecretKey::generate();
    let (req, _) = host_card([0x82; 32]);
    let key = knock_key(82, &req, 0);
    s.chain.farm().await;
    let dry = s.knock(82, &node, &req, 0, || Ok(None), 1).await.map(|(_, write)| write);
    assert_eq!(waited(&dry), Some(BurnerWait::NoCoinReady));
    let e = dry.as_ref().err().expect("it waited");
    knock_names_no_burner(e, &req, &key);
    let (queue, rest, found) = knock_arm(e, &req, 0);
    assert_eq!(queue, VecDeque::from([req.clone()]), "queued again with no attempt used");
    assert!(rest.is_some() && !found.holds(&req.host, 0), "the arm rests, and the host is not noted");
    assert!(s.chain.received().is_empty() && !s.lease.outgoing_pending(), "nothing sent or parked");
    assert_eq!(s.gifts(0), 0);

    let (f, _) = ready_dish(&s, 1).await;
    let requeued = queue.front().cloned().expect("the queued request");
    let (_, write) = s.knock(82, &node, &requeued, 0, || Ok(None), 2).await.unwrap();
    assert_eq!(write.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "the ready coin, claimed");
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the lost race whose loser is refused, and §5.2, for a
/// knock: a stranger's claim of the dish coin F waits in the mempools, and a
/// block that carries it comes just as the knock from K(h) is sent, so every
/// node refuses it as a double spend. That is a refusal, so the knock arm
/// queues it again with one attempt used; F is handed back, no gift is
/// counted, and no word of it names K(h). The retry claims another lobby
/// coin, F2, which has come to be ready, and goes out.
#[tokio::test]
async fn a_knock_that_loses_its_dish_coin_to_a_strangers_claim_uses_an_attempt_and_goes_out_from_the_next_coin() {
    let mut s = setup().await;
    let f = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    // F2 one block younger, so it is ready one block after F.
    let f2 = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS - 1).await;
    let node = iroh::SecretKey::generate();
    let (req, host_kx) = host_card([0x83; 32]);
    let key = knock_key(83, &req, 0);
    let stranger = Bytes32::new([0x83; 32]);
    s.money.push_tx(claim(&s, &lobby(), f, stranger)).await.unwrap();
    s.chain.block_before(ProtocolMessageTypes::SendTransaction);

    let lost = s.knock(83, &node, &req, 0, || Ok(None), 1).await.map(|(_, write)| write);
    assert!(!s.chain.reorg_staged(), "the block came as the knock was sent");
    let why = refused(&lost).expect("every peer refused the push");
    assert_eq!(why.matches("DOUBLE_SPEND").count(), 2, "{why}");
    let e = lost.as_ref().err().expect("refused");
    assert!(!is_typed_wait(e), "a lost race: a refusal, not a busy chain or a wait");
    knock_names_no_burner(e, &req, &key);
    let (queue, rest, found) = knock_arm(e, &req, 0);
    assert_eq!(queue.iter().map(|r| r.attempts).collect::<Vec<_>>(), vec![1], "queued again, one attempt used");
    assert!(rest.is_none() && !found.holds(&req.host, 0), "no rest, and the host is not noted");
    assert!(!s.lease.is_taken(&f.coin_id()) && !s.lease.outgoing_pending_for(Payer::of_burner(&key)), "a refusal hands F back");
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");

    // A block every connection has filed, so the lane's peak is the chain's.
    s.chain.farm().await;
    let (_, write) = s.knock(83, &node, &queue[0], 0, || Ok(None), 2).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(write.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "another coin");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![burner_coin(&key, g2.coin_id()).coin_id()]);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, Mempool full, for a knock: every node's mempool is
/// full of spends that pay more and refuses the knock from K(h). That reads
/// as the chain being busy ([`ChainWait::Busy`]), a wait: nothing is wrong
/// with the knock, so the knock arm queues it again with no attempt used
/// (§5.2) and rests. F is handed back, no gift is counted, nothing waits in a
/// mempool, and no word of it names K(h). Once the mempools clear, the same
/// request goes out from F with nothing added to its fee, lands and opens for
/// the host.
#[tokio::test]
async fn a_knock_refused_by_a_full_mempool_waits_without_an_attempt_and_lands_as_built_once_cleared() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let node = iroh::SecretKey::generate();
    let (req, host_kx) = host_card([0x84; 32]);
    let key = knock_key(84, &req, 0);
    s.chain.set_full_of(FULL_OF);
    let turned_away = s.knock(84, &node, &req, 0, || Ok(None), 1).await.map(|(_, write)| write);
    let why = refused(&turned_away).expect("every peer refused the push");
    assert!(why.contains("INVALID_FEE_LOW_FEE"), "{why}");
    let e = turned_away.as_ref().err().expect("refused");
    assert_eq!(chain_wait(e), Some(ChainWait::Busy), "the chain busy: {e:#}");
    assert!(is_typed_wait(e) && !knock_attempt_counts(e), "a wait, and no attempt");
    knock_names_no_burner(e, &req, &key);
    let (queue, rest, found) = knock_arm(e, &req, 0);
    assert_eq!(queue, VecDeque::from([req.clone()]), "queued again with no attempt used");
    assert!(rest.is_some() && !found.holds(&req.host, 0), "the arm rests, and the host is not noted");
    assert!(!s.lease.is_taken(&f.coin_id()) && s.chain.mempool().is_empty(), "F handed back, nothing waiting");
    assert_eq!(s.gifts(0), 0);

    s.chain.set_full(false);
    let (_, write) = s.knock(84, &node, &queue[0], 0, || Ok(None), 2).await.unwrap();
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });
    let bundle = s.chain.received().last().cloned().expect("the knock was sent");
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee, "nothing added to its fee");
    let landed = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![burner_coin(&key, g.coin_id()).coin_id()]);
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2, the fuse, for a knock: with [`MAX_GIFTS_PER_ERA`]
/// gifts counted in era 0, the knock from era 0's K(h) waits (`BurnerWait::FuseBlown`),
/// naming the era, though a lobby coin is ready; the knock arm queues it
/// again with no attempt used, and nothing is sent or parked. The same
/// request in era 1 goes out from era 1's K(h), another key, which the
/// fuse's new era funds. Nothing here farms across an era: the era is the
/// seam's argument.
#[tokio::test]
async fn a_knock_the_blown_fuse_holds_waits_without_an_attempt_and_goes_out_from_the_next_eras_key() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let node = iroh::SecretKey::generate();
    let (req, _) = host_card([0x85; 32]);
    s.preset_fuse(0, strangers(MAX_GIFTS_PER_ERA));
    let blown = s.knock(85, &node, &req, 0, || Ok(None), 1).await.map(|(_, write)| write);
    assert_eq!(waited(&blown), Some(BurnerWait::FuseBlown { era: 0 }));
    let e = blown.as_ref().err().expect("it waited");
    knock_names_no_burner(e, &req, &knock_key(85, &req, 0));
    let (queue, rest, _) = knock_arm(e, &req, 0);
    assert_eq!(queue, VecDeque::from([req.clone()]), "queued again with no attempt used");
    assert!(rest.is_some());
    assert!(s.chain.received().is_empty() && !s.lease.is_taken(&f.coin_id()), "nothing sent or parked");
    assert_eq!(s.gifts(0), MAX_GIFTS_PER_ERA);

    let (hint, next_era) = s.knock(85, &node, &req, 1, || Ok(None), 2).await.unwrap();
    assert_eq!(hint, knock_hint(NET, &req, &ROOM_KEY, 1), "era 1's inbox hint");
    assert_eq!(next_era.payer, Payer::of_burner(&knock_key(85, &req, 1)), "era 1's K(h)");
    assert!(next_era.payer != Payer::of_burner(&knock_key(85, &req, 0)), "another key than era 0's");
    assert_eq!(next_era.coins.parked, f.coin_id());
    assert_eq!(s.gifts(1), 1, "the fuse's new era funds it");
    assert!(s.chain.unanswered().is_empty());
}

/// #272 review round 5, for a knock from K(h): the room's word, read again
/// at spend time under the card gate, withdraws the knock. It sends
/// nothing, parks nothing and counts no gift, and the knock arm drops it
/// with main's line, word for word. The next knock, the room's word kept,
/// goes out from the same lobby coin.
#[tokio::test]
async fn a_knock_withdrawn_at_spend_time_sends_nothing_and_its_dish_coin_goes_to_the_next_knock() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let node = iroh::SecretKey::generate();
    let (req, _) = host_card([0x86; 32]);
    let key = knock_key(86, &req, 0);
    let withdrawn = s.knock(86, &node, &req, 0, || Err(Withdrawn("the room no longer uses cards")), 1).await.map(|(_, write)| write);
    let e = withdrawn.as_ref().err().expect("withdrawn");
    assert_eq!(e.downcast_ref::<Withdrawn>(), Some(&Withdrawn("the room no longer uses cards")));
    let line = format!("⛓️ ChiaHub knock: not knocking on {} for room {ROOM} — the room no longer uses cards (the room's word changed while the spend was prepared)", short(&req.host));
    assert_eq!(knock_dropped_line(&req, e), Some(line), "main's line");
    knock_names_no_burner(e, &req, &key);
    let (queue, rest, found) = knock_arm(e, &req, 0);
    assert!(queue.is_empty() && rest.is_none() && !found.holds(&req.host, 0), "dropped, and the host not noted");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()) && !s.lease.outgoing_pending(), "nothing parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");

    let (_, write) = s.knock(86, &node, &req, 0, || Ok(None), 2).await.unwrap();
    assert_eq!(write.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "from the same lobby coin");
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §3.5: the knock's seam refuses a burner root of another
/// network than the test's before it asks anything, with an error naming
/// both networks and no burner. No node is asked anything, nothing is sent
/// or parked, the ready lobby coin is not taken and no gift is counted, and
/// the knock arm counts it as one attempt, an untyped failure. The same
/// wallet's root for the test's network writes.
#[tokio::test]
async fn a_knock_with_a_burner_root_of_another_network_is_refused_and_writes_nothing() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let (w, node) = (wallet(87), iroh::SecretKey::generate());
    let (req, _) = host_card([0x87; 32]);
    let gate = tokio::sync::Mutex::new(());
    for other in crate::chia_network::ChiaNet::ALL.into_iter().filter(|net| *net != NET) {
        let root = BurnerRoot::of(&MoneyKey::new(w.clone()), other);
        let at = s.later();
        let mut rng = StdRng::seed_from_u64(1);
        let refused = publish_knock_with(&s.lease, &s.fuse, NET, &s.money, at, &root, Payer::of(&w), None, &node, &gate, || Ok(KnockCarry::default()), &req, &ROOM_KEY, 0, unix_now(), &mut rng)
            .await
            .err()
            .expect("a root of another network is refused");
        assert_eq!(format!("{refused:#}"), format!("the knock's burner root is for {} and this write is on testnet11; nothing is written", other.name()));
        knock_names_no_burner(&refused, &req, &knock_burner(&root, other, &req, &ROOM_KEY, 0));
        knock_names_no_burner(&refused, &req, &knock_key(87, &req, 0));
        let (queue, rest, found) = knock_arm(&refused, &req, 0);
        assert_eq!(queue.iter().map(|r| r.attempts).collect::<Vec<_>>(), vec![1], "one attempt used");
        assert!(rest.is_none() && !found.holds(&req.host, 0));
    }
    assert!(s.asked_nothing(), "no node was asked anything");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()) && !s.lease.outgoing_pending(), "nothing parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");

    let (_, write) = s.knock(87, &node, &req, 0, || Ok(None), 2).await.unwrap();
    assert_eq!(write.coins.parked, f.coin_id(), "the test network's root writes");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the reorg row, for a knock whose dish coin stands: a
/// knock from K(h) lands and is confirmed, and a reorganization drops its
/// block, F still on the chain. The knock reads pending, the lease parks
/// its bundle again, and the next knock waits (`BurnerWait::Held`), not
/// already knocked: g is on no chain, and the lease holds K(h)'s spend. The
/// probe pushes the saved bundle, the one sent, no second gift is counted,
/// and once it lands again the knock is confirmed and opens for the host
/// through the same g. The knock after that is already knocked.
#[tokio::test]
async fn a_reorg_that_drops_a_landed_knock_has_its_saved_bundle_pushed_again_while_the_next_knock_waits() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let node = iroh::SecretKey::generate();
    let (req, host_kx) = host_card([0x89; 32]);
    let key = knock_key(89, &req, 0);
    let g = gift(&key, f);
    let (hint, write) = s.knock(89, &node, &req, 0, || Ok(None), 1).await.unwrap();
    let bundle = s.chain.received().last().cloned().expect("the knock was sent");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    s.chain.reorg(1).await;
    assert_eq!(s.chain.record(g.coin_id()), None, "g is on no chain");
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Pending);
    assert!(s.lease.is_parked(&f.coin_id()), "parked again");
    let waiting = s.knock(89, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert_eq!(waited(&waiting), Some(BurnerWait::Held), "a wait, not already knocked");
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "the probe pushed the saved bundle");
    assert_eq!(s.gifts(0), 1, "no second gift");

    let again = s.chain.farm().await;
    assert_eq!(s.chain.record(g.coin_id()), Some((g, again, Some(again))), "the same g, made and spent on the new fork");
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, again, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| (o.coin_id, o.confirmed_height)).collect::<Vec<_>>(), vec![(burner_coin(&key, g.coin_id()).coin_id(), again)]);
    let after = s.knock(89, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert!(knocked_already(&after), "{:?}", after.as_ref().err());
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "one bundle, never built again");
    assert!(s.chain.unanswered().is_empty());
}

/// 📖 The same reorganization with LIST ME turned off meanwhile (stage 4
/// design §4.5 (6)). The knock was written on the switch's word, so the
/// lease holds its saved bundle back: the knock reads pending, K(h)'s spend
/// stays parked and F reserved, and nothing goes to the peers again, at the
/// watcher's question or at a writer's. Before, the probe pushed the bundle
/// whatever the switch said, and a knock the player had stopped landed
/// again. Turned back on, the probe pushes it and it lands as above.
#[tokio::test]
async fn a_reorg_that_drops_a_landed_knock_sends_nothing_again_while_list_me_is_off() {
    use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
    let mut s = setup().await;
    let list_me = Arc::new(AtomicBool::new(true));
    s.lease.ask_list_me({
        let on = list_me.clone();
        move || on.load(Relaxed)
    });
    let (f, _) = ready_dish(&s, 10).await;
    let node = iroh::SecretKey::generate();
    let (req, _) = host_card([0x89; 32]);
    let key = knock_key(89, &req, 0);
    let g = gift(&key, f);
    let (hint, write) = s.knock(89, &node, &req, 0, || Ok(None), 1).await.unwrap();
    let bundle = s.chain.received().last().cloned().expect("the knock was sent");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    // UNLIST ME, and then the knock's block goes.
    list_me.store(false, Relaxed);
    s.chain.reorg(1).await;
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Pending);
    assert!(s.lease.is_parked(&f.coin_id()), "parked again");
    let waiting = s.knock(89, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert_eq!(waited(&waiting), Some(BurnerWait::Held), "K(h)'s spend is still the lease's");
    assert!(s.chain.mempool().is_empty(), "off: the saved bundle stays with the node");
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Pending, "the watcher's question sends nothing either");
    assert!(s.chain.mempool().is_empty());
    assert_eq!(s.chain.record(g.coin_id()), None, "g is on no chain");
    assert!(s.lease.is_parked(&f.coin_id()), "and F stays reserved");

    // LIST ME again: the probe pushes the one bundle, and it lands.
    list_me.store(true, Relaxed);
    let waiting = s.knock(89, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert_eq!(waited(&waiting), Some(BurnerWait::Held));
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "on again: the probe pushed the saved bundle");
    let again = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, write.coins, write.memo, write.spend).await, WriteStanding::Confirmed { height: again, seen_at: Some(again) });
    assert_eq!(s.sent(), HashSet::from([bundle.name()]), "one bundle, never built again");
    assert_eq!(s.gifts(0), 1, "no second gift");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the reorg row, for a knock whose dish coin a stranger
/// took: a knock from K(h) lands and is confirmed, and a reorganization
/// replaces its block by a fork whose first block holds a stranger's claim
/// of F1. K(h) then has no record at all, so it never wrote: the next knock
/// waits (`BurnerWait::Settling`), not already knocked, while the lease
/// keeps the dead bundle settling, still so one block short of F1's
/// settling. Once F1 is settled, the knock is written again from another lobby coin,
/// F2, by the same K(h), sealed to the new gift g2, and opens for the host
/// through it; the old knock is on no chain. The dead bundle's gift was
/// given back, so one gift is counted, as one landed.
#[tokio::test]
async fn a_reorg_that_gives_a_knocks_dish_coin_to_a_stranger_has_it_written_again_from_another_coin_by_the_same_key() {
    let mut s = setup().await;
    let (f1, _) = ready_dish(&s, 1).await;
    let node = iroh::SecretKey::generate();
    let (req, host_kx) = host_card([0x90; 32]);
    let key = knock_key(90, &req, 0);
    let payer = Payer::of_burner(&key);
    let (hint, first) = s.knock(90, &node, &req, 0, || Ok(None), 1).await.unwrap();
    let saved = s.chain.received().last().cloned().expect("the knock was sent");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    let f2 = s.chain.fund(lobby().puzzle_hash(), PRICE, None);
    let stranger = Bytes32::new([0x90; 32]);
    s.chain.reorg_including(1, vec![claim(&s, &lobby(), f1, stranger)]).await;
    assert_eq!(s.chain.record(f1.coin_id()).unwrap().2, Some(landed), "F1 spent at the same height, by the stranger's claim");
    assert!(s.money.coin_records_by_puzzle_hash(key.puzzle_hash(), 0, true, None).await.unwrap().records.is_empty(), "K(h) has no record");
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Pending, "the lease still holds the bundle");
    let waiting = s.knock(90, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert_eq!(waited(&waiting), Some(BurnerWait::Settling), "a wait, not already knocked");
    s.chain.farm_blocks(SETTLED_DEPTH - 2).await;
    let one_short = s.knock(90, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert_eq!(waited(&one_short), Some(BurnerWait::Settling), "one block short of settled");
    assert_eq!(s.gifts(0), 1);

    s.chain.farm_blocks(2).await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Dead("its dish coin went to another claim"));
    assert!(!s.lease.holds_for(payer));
    let (again_hint, second) = s.knock(90, &node, &req, 0, || Ok(None), 4).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(again_hint, hint);
    assert_eq!((second.coins, second.payer), (WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, payer), "another lobby coin, the same K(h)");
    assert_eq!(s.gifts(0), 1, "the dead bundle's gift given back, the new one counted");
    let rebuilt = s.chain.received().last().cloned().expect("the knock was sent");
    let again = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, again, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| (o.coin_id, o.confirmed_height)).collect::<Vec<_>>(), vec![(burner_coin(&key, g2.coin_id()).coin_id(), again)], "sealed to g2: the old knock opens nothing");
    assert_eq!(s.sent(), HashSet::from([saved.name(), rebuilt.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §13 rows 10 and 12: the knock arm's step from a request to
/// its write ([`knock_on_path`]) has one writer, the knock's own burner key
/// K(h). The knock goes out from K(h), claiming a lobby dish coin, the arm's
/// success line ends with its burner words ([`knock_sent_line`]), and the
/// knock opens for its host. That the SSF wallet's coin is left alone has a
/// test of its own
/// (`the_knocks_and_the_beacons_steps_write_from_burner_keys_and_leave_the_ssf_wallets_funded_coin`).
#[tokio::test]
async fn the_knock_arms_step_writes_from_its_own_burner_key_and_says_so() {
    let mut s = setup().await;
    let node = iroh::SecretKey::generate();
    let (req, host_kx) = host_card([0x93; 32]);
    let key = knock_key(92, &req, 0);
    let (f, _) = ready_dish(&s, 1).await;

    let (hint, write) = arm_wrote(s.arm_knock(92, &node, &req, 0, || Ok(None), unix_now(), 1).await);
    assert_eq!(hint, knock_hint(NET, &req, &ROOM_KEY, 0));
    assert_eq!(write.payer, Payer::of_burner(&key), "K(h) pays");
    assert_eq!(write.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "from the lobby dish coin it claims");
    assert_eq!(s.gifts(0), 1, "one gift counted");
    let line = knock_sent_line(write.acked, &req.host, ROOM, 0, hint);
    assert!(line.ends_with(" · from its own burner key"), "{line}");
    let landed = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| (o.item.from, o.coin_id)).collect::<Vec<_>>(), vec![(node.public(), burner_coin(&key, write.coins.parent).coin_id())], "K(h)'s knock opens for its host");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, the crash window, for a knock: wallet W's knock for
/// a host goes out as an older version wrote it ([`Setup::money_knock`]),
/// and the node stops before `knocks.json` is saved. It restarts as this
/// version, the book lost and the lease restored from its file, W's spend
/// parked. With no entry the knock arm takes its step for the request
/// ([`knock_on_path`]), which would have K(h) write under the same inbox
/// hint: so the step files the lost entry again from the write the lease
/// holds under the hint ([`lost_knock_entry`]), exactly the entry the
/// heartbeat would have saved, naming W, and writes nothing. With it the
/// arm skips the host for the era, and K(h) wrote nothing: no lobby coin is
/// claimed and nothing is sent. A write under another hint (another
/// host's, or another era's) files nothing. Asked alone, without the step,
/// the burner's writer does not write beside W either: it reads the lease
/// under its own gate as it writes and waits
/// (`BurnerWait::MoneyUnderHint`), sending nothing and counting no gift.
/// That is the writer's check behind T4, which answers first for as long
/// as it holds K(h) behind W's spend: here W's knock has been in flight
/// past T4's hold ([`Setup::past_the_hold`]), and while one settles T4
/// holds every other payer (the writer's unit tests). Once W's knock lands
/// it is still found while it settles, and the entry's coins are
/// confirmed. A burner's knock the lease holds settling, K(h)'s own,
/// written once W's turn has passed, is filed too, and keeps its
/// dial-back. A lease that has forgotten a write files nothing.
#[tokio::test]
async fn a_knock_whose_entry_a_restart_lost_is_filed_again_from_the_write_the_lease_holds_under_its_hint() {
    let mut s = setup().await;
    s.past_the_hold();
    let dir = Dir::new("lost-knock-entry");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(91), iroh::SecretKey::generate());
    let money = Payer::of(&w);
    let ((req, host_kx), (other, _)) = (host_card([0x91; 32]), host_card([0x92; 32]));
    let key = knock_key(91, &req, 0);
    let coin = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let at = unix_now();
    let (hint, write) = s.money_knock(&w, &node, &req, 0, || Ok(None)).await.unwrap();
    assert_eq!(write.coins, WriteCoins::one(coin.coin_id()));
    let theirs = s.chain.received().last().cloned().expect("W's knock was sent");
    let saved = sent_knock_of(&req, 0, hint, &write, at);

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(money), "W's spend restored, parked");
    let book = KnockBook::default();
    assert!(!knock_skipped(&book, &ChainKnocked::default(), &req.host, 0), "the book lost: the arm takes its step for the request");
    let lost = arm_refiled(&s.arm_knock(91, &node, &req, 0, || Ok(None), at, 1).await).expect("W's knock, filed again by the arm's step");
    assert_eq!(lost, saved, "the entry the heartbeat would have saved");
    assert_eq!(lost.payer, Some(money.hex()), "naming W");
    assert!(s.chain.received().iter().all(|b| !spends_at(b, key.puzzle_hash())), "K(h) wrote nothing");
    assert!(dish.iter().all(|c| !s.lease.is_taken(&c.coin_id())), "no lobby coin claimed");
    assert_eq!(s.gifts(0), 0);
    assert_eq!(s.sent(), HashSet::from([theirs.name()]), "nothing more sent");
    for (elsewhere, what) in [(knock_hint(NET, &other, &ROOM_KEY, 0), "another host's hint"), (knock_hint(NET, &req, &ROOM_KEY, 1), "another era's hint")] {
        let held = s.lease.held_write_under(elsewhere).await;
        assert_eq!(held, None, "{what}");
        assert_eq!(lost_knock_entry(held, || Payer::of_burner(&key), &money, &req, elsewhere, 0, at), None, "{what}");
    }
    let mut book = book;
    book.record_sent(lost.clone());
    assert!(knock_skipped(&book, &ChainKnocked::default(), &req.host, 0), "filed: the arm skips the host for the era");
    assert!(s.chain.received().iter().all(|b| !spends_at(b, key.puzzle_hash())), "K(h) still wrote nothing");
    assert_eq!(s.sent(), HashSet::from([theirs.name()]), "W's knock, pushed again at most");

    // Asked alone, without the step, while W's knock is parked, in flight
    // past T4's hold: the writer's own check under the hint.
    let (before, gifts) = (s.sent(), s.gifts(0));
    let alone = s.knock(91, &node, &req, 0, || Ok(None), 5).await.map(|(_, write)| write);
    assert_eq!(waited(&alone), Some(BurnerWait::MoneyUnderHint), "the writer's own check, under the hint W's knock holds");
    assert_eq!(s.sent(), before, "nothing sent");
    assert_eq!(s.gifts(0), gifts, "no gift counted");
    assert!(s.chain.received().iter().all(|b| !spends_at(b, key.puzzle_hash())), "K(h) wrote nothing");

    let landed = s.chain.farm().await;
    let filed = WriteCoins::filed(&lost.coin_id, &lost.parked).expect("the entry's coins");
    let digest = crate::chia_resolve::parse_hex32(&lost.memo).expect("the entry keeps its memo's digest");
    assert_eq!(s.judge_split(hint, filed, digest, lost.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });
    assert!(s.lease.holds_for(money) && !s.lease.outgoing_pending_for(money), "W's spend settling");
    let settling = s.arm_knock(91, &node, &req, 0, || Ok(None), at, 3).await;
    assert_eq!(arm_refiled(&settling), Some(saved.clone()), "still found while it settles");
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![written(&w, coin).coin_id()], "W's knock opens for the host");
    assert_eq!(s.sent(), HashSet::from([theirs.name()]), "the one knock under the hint");

    // W's turn passes before another payer's knock goes out (T4).
    s.turn().await;
    let (hint2, write2) = s.knock(91, &node, &other, 0, || Ok(None), 1).await.unwrap();
    let key2 = knock_key(91, &other, 0);
    s.chain.farm().await;
    s.reconcile().await;
    assert!(s.lease.holds_for(Payer::of_burner(&key2)) && !s.lease.outgoing_pending_for(Payer::of_burner(&key2)), "K(h)'s knock settling");
    let held = s.lease.held_write_under(hint2).await.expect("held while it settles");
    assert!(held.spent_at.is_some());
    let entry = sent_knock_of(&other, 0, hint2, &write2, at);
    let done = s.arm_knock(91, &node, &other, 0, || Ok(None), at, 4).await;
    assert_eq!(arm_refiled(&done), Some(entry), "K(h)'s own, which keeps its dial-back");
    assert_eq!(lost_knock_entry(WalletLease::new().held_writes_under(hint2).await, || Payer::of_burner(&key2), &money, &other, hint2, 0, at), None, "a lease that has forgotten it");
    assert!(s.chain.received().iter().all(|b| !spends_at(b, key.puzzle_hash())), "K(h) wrote nothing");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8.3, between the knock arm's step and its writer
/// ([`knock_on_path`]): the step reads the lease under its gate and gives the
/// gate back before the burner's writer takes it again, and the writer asks
/// the lease once more, under its own gate. No writer of this version
/// parks a knock the SSF wallet pays for, so in a running node the two
/// reads agree; the writer's read is kept behind the step's all the same,
/// and this shows it holds by itself. Here the step finds nothing held
/// under the knock's hint, and a knock the SSF wallet pays for, as an older
/// version built it, is parked under that hint at the very point the step
/// hands over to the writer, where it reads the clock. The writer waits, by
/// two rules that each read the lease under the writer's gate:
/// - T4 first (§4.3): the wallet's knock is another payer's spend in flight
///   ([`BurnerWait::Spaced`]);
/// - and behind it the writer's own check under the hint
///   ([`BurnerWait::MoneyUnderHint`]), naming the SSF wallet's payer as the
///   step gives it, the wallet key's ([`Payer::of`]). It is reached when
///   the clock the writer reads puts the wallet's knock in flight past
///   T4's hold, as a spend stuck in the mempools is.
///
/// Either way K(h) claims no lobby coin, sends nothing and counts no gift,
/// and the wallet's knock stays the only write under the hint. The next
/// step then finds the wallet's knock and files it, writing nothing.
#[tokio::test]
async fn a_knock_the_ssf_wallet_parks_under_the_hint_after_the_steps_read_holds_the_burners_writer() {
    let mut s = setup().await;
    let (w, node) = (wallet(97), iroh::SecretKey::generate());
    let money = Payer::of(&w);
    let (req, _) = host_card([0x97; 32]);
    let key = knock_key(97, &req, 0);
    let coin = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let (dish, made) = ready_dishes(&s, &[1, 1]).await;
    let hint = knock_hint(NET, &req, &ROOM_KEY, 0);
    let theirs = build_publish_bundle(NET, &w, coin, hint, Bytes::new(b"a sealed knock".to_vec())).unwrap();

    let at = s.later();
    for (reads, wait, what) in [
        (Duration::ZERO, BurnerWait::Spaced, "T4, on the wallet's knock in flight"),
        (SPACING_IN_FLIGHT_HOLD, BurnerWait::MoneyUnderHint, "the writer's own read of the lease, naming W as the step gave it"),
    ] {
        s.lease = WalletLease::new();
        assert_eq!(s.lease.held_write_under(hint).await, None, "nothing under the hint when the step reads the lease");
        let (keys, gate) = (keys(97), tokio::sync::Mutex::new(()));
        let mut rng = StdRng::seed_from_u64(1);
        let lease = &s.lease;
        let parks = || {
            lease.park_with_bundle_at([(coin.coin_id(), made)], Some((&theirs, money)), at).expect("W's knock, parked between the step's read and the writer's");
            at + reads
        };
        let done = knock_on_path(lease, &s.fuse, NET, &s.money, parks, &keys, &node, &gate, || Ok(KnockCarry::default()), &req, &ROOM_KEY, 0, unix_now(), false, &mut rng).await;
        let e = done.as_ref().err().expect("K(h) does not write beside W's knock");
        assert_eq!(e.downcast_ref::<BurnerWait>(), Some(&wait), "{what}: {e:#}");
        assert!(is_typed_wait(e), "a wait: no attempt used");
        assert!(!knock_attempt_counts(e), "{what}: no knock attempt");
        knock_names_no_burner(e, &req, &key);
        // The one bundle a node can have seen is W's own, which the
        // reconciliation's probe pushes once its parking is past the grace.
        assert!(s.chain.received().iter().all(|b| b.name() == theirs.name()), "{what}: nothing of K(h)'s sent");
        assert!(dish.iter().all(|c| !s.lease.is_taken(&c.coin_id())), "no lobby coin claimed");
        assert_eq!(s.gifts(0), 0, "no gift counted");
        assert!(s.lease.outgoing_pending_for(money) && !s.lease.holds_for(Payer::of_burner(&key)), "W's knock parked, nothing of K(h)'s");
    }

    let filed = arm_refiled(&s.arm_knock(97, &node, &req, 0, || Ok(None), unix_now(), 2).await).expect("the next step files W's knock");
    assert_eq!((filed.coin_id, filed.payer), (hex::encode(coin.coin_id().to_bytes()), Some(money.hex())), "W's write, naming W");
    assert!(s.chain.received().iter().all(|b| !spends_at(b, key.puzzle_hash())), "K(h) wrote nothing");
    assert_eq!(s.gifts(0), 0);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1, the beacon's first row, and §3.1: the beacon is
/// written from its key B as a burner key, and B's address is the one the
/// beacon wallet always had. B holds a 1000-mojo coin an operator sent it
/// on an older version's "fund" line; this version never spends it (R7). B's
/// write claims a lobby dish coin F in its own bundle: two
/// spends, F's claim and the gift g's, one signature, B's own over g, and the
/// dish's fee. It names B as its payer, the payer the beacon wallet's key names
/// too, and never the SSF wallet; one gift is counted. Once it lands a
/// newcomer reads it under the era's public hint as this node's beacon, at
/// B's new 1-mojo coin, and the beacon mark filed from the write, naming B,
/// is confirmed by its own reader. The funded coin is still unspent.
#[tokio::test]
async fn a_burner_beacons_first_write_claims_a_gift_at_bs_unchanged_address_and_is_read_back_as_this_nodes_beacon() {
    let mut s = setup().await;
    let (key, node) = (beacon_key(120), iroh::SecretKey::generate());
    assert_eq!(key.puzzle_hash(), our_puzzle_hash(&beacon_wallet(120)), "B's address is the beacon wallet's");
    let funded = s.chain.fund(key.puzzle_hash(), 1000, None);
    let (f, _) = ready_dish(&s, 10).await;
    let g = gift(&key, f);
    let now = unix_now();
    let (hint, write) = s.beacon(120, &node, 0, now, 1).await.unwrap();
    assert_eq!(hint, Bytes32::new(chia_lane::derive_beacon_hint(NET, 0)), "era 0's public beacon hint");
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "g as its parent, F parked");
    assert_eq!(write.payer, Payer::of_burner(&key), "B pays");
    assert_eq!(write.payer, Payer::of(&beacon_wallet(120)), "the payer the beacon wallet's key names");
    assert_ne!(write.payer, Payer::of(&wallet(120)), "never the SSF wallet");
    assert!(write.acked);
    let bundle = s.chain.received().last().cloned().expect("the beacon was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "two spends: F's claim, then g's");
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g));
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee, "the dish pays the farmers");
    assert_eq!(write.memo, memo_of(&bundle, hint));
    assert_eq!(s.gifts(0), 1, "one gift counted");
    assert!(s.lease.outgoing_pending_for(write.payer) && !s.lease.outgoing_pending_for(Payer::of(&wallet(120))), "parked for B, not for W");

    let landed = s.chain.farm().await;
    let written = burner_coin(&key, g.coin_id());
    assert_eq!(beacons_of(&s, 0, landed, now).await, vec![(node.public(), written.coin_id(), landed)], "read as this node's beacon, at B's 1-mojo coin");
    let mark = BeaconMark::written(0, now, hint, &write, node.public().to_string());
    assert_eq!(mark.payer, Some(Payer::of_burner(&key).hex()), "the mark names B");
    s.reconcile().await;
    let word = beacon_standing_on(&s.lease, NET, &s.money, &mark).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false)));
    assert_eq!(s.chain.record(funded.coin_id()).map(|r| r.2), Some(None), "the funded coin, never spent");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.1, the beacon's second row: B is one key for every
/// era, and each era's beacon has a gift of its own. Era 0's beacon lands and
/// leaves B a 1-mojo coin c0. A stranger then sends B another 1-mojo coin,
/// and B still holds the 1000-mojo coin an operator once sent it. In era 1,
/// with one gift left on the fuse, the beacon claims the other ready lobby
/// coin: two spends, B's own signature over the new gift, and the era's last
/// gift counted. It is read under era 1's hint at the coin that gift's spend
/// made. c0, the stranger's coin and the funded coin are unspent (R1, R7).
#[tokio::test]
async fn the_next_eras_burner_beacon_claims_a_gift_of_its_own_and_spends_none_of_bs_older_coins() {
    let mut s = setup().await;
    let (key, node) = (beacon_key(121), iroh::SecretKey::generate());
    let funded = s.chain.fund(key.puzzle_hash(), 1000, None);
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    let now = unix_now();
    let (hint0, first) = s.beacon(121, &node, 0, now, 1).await.unwrap();
    s.chain.farm().await;
    let c0 = burner_coin(&key, first.coins.parent);
    let theirs = s.chain.fund(key.puzzle_hash(), 1, None);
    s.chain.farm().await;
    assert_eq!(s.gifts(0), 1, "era 0's one gift");

    s.chain.farm_to(ERA_BLOCKS).await;
    s.preset_fuse(1, strangers(MAX_GIFTS_PER_ERA - 1));
    let (hint1, next) = s.beacon(121, &node, 1, now, 2).await.unwrap();
    assert_eq!(hint1, Bytes32::new(chia_lane::derive_beacon_hint(NET, 1)));
    assert_ne!(hint1, hint0, "a new era, a new hint");
    assert_eq!(next.payer, first.payer, "and the same payer: B is one key for every era");
    let f = left_of(&dish, &[first.coins.parked]);
    let g = gift(&key, f);
    assert_eq!(next.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "with a gift of its own");
    let bundle = s.chain.received().last().cloned().expect("the beacon was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "two spends: F's claim, then g's");
    assert_eq!(signatures(&bundle), signed_by_the_burner_alone(&key, g));
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee);
    assert_eq!(s.gifts(1), MAX_GIFTS_PER_ERA, "the era's last gift");

    let landed = s.chain.farm().await;
    assert_eq!(chia_lane::era_of(landed), 1);
    assert_eq!(beacons_of(&s, 1, landed, now).await, vec![(node.public(), burner_coin(&key, g.coin_id()).coin_id(), landed)]);
    for (coin, what) in [(c0, "the coin era 0's beacon left"), (theirs, "the stranger's 1-mojo coin"), (funded, "the funded coin")] {
        assert_eq!(s.chain.record(coin.coin_id()).map(|r| r.2), Some(None), "{what}, unspent");
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.4, per payer, for a station that moved to burner keys
/// with a beacon in flight: B is one payer whichever version wrote, so a
/// beacon B paid for as a wallet's key holds this version's beacon as a
/// spend of B's own. An older version's beacon for the era is pushed from
/// B's funded coin and parked for B ([`Setup::money_beacon`]). This
/// version's step waits while that spend is in flight
/// (`BurnerWait::Held`), claiming and sending nothing, and while it settles
/// (`BurnerWait::Settling`), since the coin it made is no 1-mojo coin of
/// B's. Only once it has settled is B funded by the lobby dish and the
/// beacon written from the gift, saying it came from its own burner key.
/// The older beacon's 1000-mojo coin stays at B, unspent.
#[tokio::test]
async fn a_money_beacon_of_bs_still_in_flight_holds_the_burner_beacon_until_it_settles() {
    let mut s = setup().await;
    let (b, key, node, empty) = (beacon_wallet(96), beacon_key(96), iroh::SecretKey::generate(), empty_data_folder());
    let payer = Payer::of_burner(&key);
    let funded = s.chain.fund(our_puzzle_hash(&b), PURSE, None);
    let (f, _) = ready_dish(&s, 10).await;
    let (_, money_write) = s.money_beacon(96, &node, 0, unix_now()).await.expect("the older version's beacon");
    assert_eq!((money_write.coins, money_write.payer), (WriteCoins::one(funded.coin_id()), payer), "from B's funded coin, B paying");
    assert!(s.lease.outgoing_pending_for(payer), "parked for B, the one payer of both versions");
    let sent = s.sent();

    let held = s.arm_beacon(96, &node, 0, &empty, unix_now(), 2).await;
    assert_eq!(beacon_waited(&held), Some(BurnerWait::Held), "B's own spend, in flight");
    names_no_beacon(held.as_ref().err().unwrap(), &key);
    assert_eq!(s.sent(), sent, "nothing new sent");
    assert!(!s.lease.is_taken(&f.coin_id()), "no lobby coin claimed");
    assert_eq!(s.gifts(0), 0);

    s.chain.farm().await;
    let settling = s.arm_beacon(96, &node, 0, &empty, unix_now(), 3).await;
    assert_eq!(beacon_waited(&settling), Some(BurnerWait::Settling), "landed, B's spend settling");
    assert!(!s.lease.is_taken(&f.coin_id()) && s.gifts(0) == 0, "still nothing claimed");

    s.chain.farm_blocks(SETTLED_DEPTH).await;
    let (hint, write) = beacon_wrote(s.arm_beacon(96, &node, 0, &empty, unix_now(), 4).await);
    assert_eq!(write.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "from the lobby dish coin it claims");
    assert_eq!(write.payer, payer);
    assert_eq!(s.gifts(0), 1, "one gift counted");
    let line = beacon_sent_line(write.acked, 0, &hex::encode(hint));
    assert!(line.ends_with(" · from its own burner key"), "{line}");
    assert_eq!(s.chain.record(written(&b, funded).coin_id()).map(|r| r.2), Some(None), "the older beacon's coin stays at B, unspent");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4 and §11 row 8: one node's writes from different
/// payers land at least 32 blocks apart, the beacon included. A node lists
/// from P(0), knocks from K(h) and beacons from B. The listing goes out
/// first, with nothing to wait on. While it is in flight the knock and the
/// beacon wait their turn (`BurnerWait::Spaced`), a wait that names no key:
/// nothing is sent, no lobby coin is claimed, no gift is counted, and the
/// chain is not asked for the beacon key's coins. Once the listing lands the
/// knock's wait is drawn once, 32 to 64 blocks; it is still held one block
/// before its turn, after the listing's settling record has gone from the
/// lease, and goes out at the block drawn. The beacon is held behind the
/// knock in flight and then for its own wait, drawn from the knock's landing.
/// On the chain the three land more than 32 blocks apart, each no more than
/// 64 blocks and the one that lands it after the one before, from three
/// payers with a lobby coin and a gift each.
#[tokio::test]
async fn a_listing_a_knock_and_the_beacon_of_one_node_land_at_least_32_blocks_apart_each_at_the_block_drawn_for_it() {
    let mut s = setup().await;
    let (w, node) = (wallet(130), iroh::SecretKey::generate());
    let (req, _) = host_card([0x30; 32]);
    let (p, k, b) = (burner(130, 0), knock_key(130, &req, 0), beacon_key(130));
    let (dish, _) = ready_dishes(&s, &[1, 1, 1]).await;
    let claimed = |s: &Setup| dish.iter().filter(|c| s.lease.is_taken(&c.coin_id()) || s.chain.record(c.coin_id()).is_some_and(|r| r.2.is_some())).count();
    let now = unix_now();
    // A wait long enough to outlive the settling record of what it waits on.
    let long = (1..).find(|seed| spaced_by(*seed) > SETTLED_DEPTH + 2).expect("a seed that draws a long wait");

    let (_, listing) = s.listing(&w, &node, 0, &entries(), now, 1).await.expect("nothing holds the first write");
    assert_eq!(listing.payer, Payer::of_burner(&p));
    let (sent, asked) = (s.sent(), s.asked(ProtocolMessageTypes::RequestPuzzleState));
    let knock = s.knock(130, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    let beacon = s.beacon(130, &node, 0, now, 3).await.map(|(_, write)| write);
    assert_eq!(s.asked(ProtocolMessageTypes::RequestPuzzleState), asked, "held before the chain is asked for either key's coins");
    for (held, what) in [(&knock, "the knock"), (&beacon, "the beacon")] {
        assert_eq!(waited(held), Some(BurnerWait::Spaced), "{what}, behind the listing in flight");
        let e = held.as_ref().err().expect("it waited");
        assert!(is_typed_wait(e) && spaced(e), "{what}: a wait, and no attempt");
    }
    knock_names_no_burner(knock.as_ref().err().unwrap(), &req, &k);
    names_no_beacon(beacon.as_ref().err().unwrap(), &b);
    assert_eq!((s.sent(), claimed(&s), s.gifts(0)), (sent, 1, 1), "nothing sent, claimed or counted for them");

    // The listing lands: the knock's turn is drawn once from its landing.
    let listed = s.chain.farm().await;
    let knock_due = listed + spaced_by(long);
    let drawn = s.knock(130, &node, &req, 0, || Ok(None), long).await.map(|(_, write)| write);
    assert_eq!(waited(&drawn), Some(BurnerWait::Spaced), "the listing landed a block ago");
    assert!(s.lease.holds_for(listing.payer) && !s.lease.outgoing_pending_for(listing.payer), "the listing's spend settling");
    s.at_block(knock_due - 1).await;
    let early = s.knock(130, &node, &req, 0, || Ok(None), 4).await.map(|(_, write)| write);
    assert_eq!(waited(&early), Some(BurnerWait::Spaced), "one block before its turn");
    assert!(!s.lease.holds_for(listing.payer), "the listing's record settled and gone: the wait drawn outlives it");
    assert_eq!((s.gifts(0), claimed(&s)), (1, 1), "still nothing claimed for the knock");
    assert_eq!(s.chain.farm().await, knock_due);
    let (_, knock) = s.knock(130, &node, &req, 0, || Ok(None), 5).await.expect("the knock's turn");
    assert_eq!(knock.payer, Payer::of_burner(&k));

    // The beacon: behind the knock in flight, then its own wait from the
    // knock's landing.
    let held = s.beacon(130, &node, 0, now, 6).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::Spaced), "behind the knock in flight");
    let knocked = s.chain.farm().await;
    let beacon_due = knocked + spaced_by(7);
    for (peak, seed) in [(knocked, 7), (beacon_due - 1, 8)] {
        s.at_block(peak).await;
        let held = s.beacon(130, &node, 0, now, seed).await.map(|(_, write)| write);
        assert_eq!(waited(&held), Some(BurnerWait::Spaced), "at {peak}, before block {beacon_due}");
    }
    assert_eq!(s.chain.farm().await, beacon_due);
    let (_, beacon) = s.beacon(130, &node, 0, now, 9).await.expect("the beacon's turn");
    assert_eq!(beacon.payer, Payer::of_burner(&b));
    let beaconed = s.chain.farm().await;

    let spent_at = |coin: Bytes32| s.chain.record(coin).and_then(|r| r.2);
    assert_eq!([listing.coins.parked, knock.coins.parked, beacon.coins.parked].map(spent_at), [Some(listed), Some(knocked), Some(beaconed)]);
    assert_eq!((knocked, beaconed), (knock_due + 1, beacon_due + 1), "each lands in the block after its turn");
    for (before, after) in [(listed, knocked), (knocked, beaconed)] {
        assert!((SPACING_MIN_BLOCKS + 1..=SPACING_MAX_BLOCKS + 1).contains(&(after - before)), "{before} then {after}: more than 32 blocks apart");
    }
    assert!(listing.payer != knock.payer && knock.payer != beacon.payer && listing.payer != beacon.payer, "three payers");
    assert_eq!((claimed(&s), s.gifts(0)), (3, 3), "a lobby coin and a gift each");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4 in the arms' steps ([`knock_on_path`],
/// [`beacon_on_path`]): "waiting is not a knock attempt". A node's listing
/// landed a block ago. Its knock, asked for through the knock arm's step,
/// waits its turn: a typed wait that uses no attempt, leaves the arm's rest
/// as it was, and goes back to the front of the queue ahead of the request
/// behind it, with a line that names the host and the room and no key. Its
/// beacon, through the beacon arm's step, waits its turn too: the writer was
/// reached, so the tick is used and the rooms' writes do not slip in ahead,
/// the try starts no retry cadence, and its line asks for no funding and
/// names no retry cadence. Nothing is sent or counted for either. Each then
/// goes out through its arm's step at the block drawn for it, the knock one
/// block after it was still held, and the beacon, held again by the knock,
/// at the block drawn from the knock's landing, which is past any block
/// drawn from the listing's (that a newer landing never brings a turn
/// forward is the pure step's own test). The knock opens for its host.
#[tokio::test]
async fn a_spaced_knock_and_beacon_wait_in_their_arms_with_no_attempt_used_and_go_out_at_the_blocks_drawn_for_them() {
    let mut s = setup().await;
    let (w, node, empty) = (wallet(131), iroh::SecretKey::generate(), empty_data_folder());
    let ((req, host_kx), (behind, _)) = (host_card([0x31; 32]), host_card([0x32; 32]));
    let (k, b) = (knock_key(131, &req, 0), beacon_key(131));
    ready_dishes(&s, &[1, 1, 1]).await;
    let at = unix_now();
    s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let listed = s.chain.farm().await;
    let sent = s.sent();

    let done = s.arm_knock(131, &node, &req, 0, || Ok(None), at, 2).await;
    let knock_due = listed + spaced_by(2);
    let e = done.as_ref().err().expect("the knock waits its turn");
    assert_eq!(e.downcast_ref::<BurnerWait>(), Some(&BurnerWait::Spaced), "{e:#}");
    assert!(is_typed_wait(e) && !knock_attempt_counts(e), "waiting is not a knock attempt");
    let (mut queue, mut rest, mut found) = (VecDeque::from([behind.clone()]), None, ChainKnocked::default());
    let line = knock_not_written(req.clone(), e, 0, Instant::now(), &mut queue, &mut rest, &mut found).expect("its line, for the arm to say once");
    assert_eq!(queue, VecDeque::from([req.clone(), behind.clone()]), "back at the front, its attempts as they were");
    assert!(rest.is_none() && !found.holds(&req.host, 0), "the arm does not rest, and the host is not noted");
    assert!(line.contains("waits its turn") && line.contains("not an attempt") && line.contains(&req.room), "{line}");
    assert!(!line.contains(&Payer::of_burner(&k).hex()), "{line}");
    knock_names_no_burner(e, &req, &k);

    let done = s.arm_beacon(131, &node, 0, &empty, at, 3).await;
    assert_eq!(beacon_waited(&done), Some(BurnerWait::Spaced));
    let e = done.as_ref().err().expect("the beacon waits its turn");
    assert!(beacon_took_the_tick(&done), "the writer was reached: the tick is used");
    assert_eq!(paced_from(Instant::now(), &done), None, "tried again at the next tick");
    assert_eq!(
        beacon_failure_line(0, e),
        "⛓️ ChiaHub beacon: the era 0 beacon waits its turn: another write of this station went out a few minutes ago or is still in flight; this one goes out in its turn, some minutes after it (tried again at each tick)"
    );
    names_no_beacon(e, &b);
    assert_eq!((s.sent(), s.gifts(0)), (sent, 1), "nothing sent or counted for either");

    s.at_block(knock_due - 1).await;
    let early = s.arm_knock(131, &node, &req, 0, || Ok(None), at, 4).await;
    assert!(early.as_ref().err().is_some_and(spaced), "one block before its turn");
    assert_eq!(s.chain.farm().await, knock_due);
    let (_, knock) = arm_wrote(s.arm_knock(131, &node, &req, 0, || Ok(None), at, 5).await);
    assert_eq!(knock.payer, Payer::of_burner(&k));
    let knocked = s.chain.farm().await;
    let opened = read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, knocked, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| (o.item.from, o.coin_id)).collect::<Vec<_>>(), vec![(node.public(), burner_coin(&k, knock.coins.parent).coin_id())], "the knock opens for its host");

    // The knock's landing holds the beacon again: its turn is drawn from
    // that landing, more than 64 blocks past the listing's, and so past the
    // block drawn for it from the listing's landing.
    let again = s.arm_beacon(131, &node, 0, &empty, at, 6).await;
    assert_eq!(beacon_waited(&again), Some(BurnerWait::Spaced));
    let beacon_due = knocked + spaced_by(6);
    assert!(beacon_due > listed + SPACING_MAX_BLOCKS);
    s.at_block(beacon_due - 1).await;
    assert_eq!(beacon_waited(&s.arm_beacon(131, &node, 0, &empty, at, 7).await), Some(BurnerWait::Spaced), "one block before its turn");
    assert_eq!(s.chain.farm().await, beacon_due);
    let (_, beacon) = beacon_wrote(s.arm_beacon(131, &node, 0, &empty, at, 8).await);
    let beaconed = s.chain.farm().await;
    assert_eq!(s.chain.record(beacon.coins.parked).and_then(|r| r.2), Some(beaconed));
    assert!(beaconed - knocked > SPACING_MIN_BLOCKS && knocked - listed > SPACING_MIN_BLOCKS, "more than 32 blocks apart");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4 for a knock the player waits for
/// ([`knock_on_path`] with `awaited`, `SpacedFrom::Only`). A node lists from
/// P(0). While that write is in flight its knock waits its turn, as long as
/// nobody waits for it. Once the player waits for its room the same knock
/// goes out at once, beside the listing in flight, with a lobby coin and a
/// gift of its own; a second such knock, on another host, goes out behind
/// the first in flight, and the three land in one block. A third goes out a
/// block after they landed. The beacon keeps the rule: it is held behind
/// that last landing and written at the block drawn for it. And a knock the
/// player waits for keeps the rule behind the beacon: it is held while the
/// beacon's write is in flight, a typed wait that uses no attempt, and once
/// that has landed until the block drawn from its landing, 32 to 64 blocks
/// on, where it goes out.
#[tokio::test]
async fn a_knock_the_player_waits_for_goes_out_beside_the_listing_and_other_knocks_and_waits_its_turn_behind_the_beacon() {
    let mut s = setup().await;
    let (w, node, empty) = (wallet(140), iroh::SecretKey::generate(), empty_data_folder());
    let [(req, _), (second, _), (third, _), (fourth, _)] = [0x40u8, 0x41, 0x42, 0x43].map(|n| host_card([n; 32]));
    let (dish, _) = ready_dishes(&s, &[1, 1, 1, 1, 1, 1]).await;
    let claimed = |s: &Setup| dish.iter().filter(|c| s.lease.is_taken(&c.coin_id()) || s.chain.record(c.coin_id()).is_some_and(|r| r.2.is_some())).count();
    let spent_at = |s: &Setup, write: &MemoWrite| s.chain.record(write.coins.parked).and_then(|r| r.2);
    let at = unix_now();

    let (_, listing) = s.listing(&w, &node, 0, &entries(), at, 1).await.expect("nothing holds the first write");
    let sent = s.sent();
    let held = s.arm_knock(140, &node, &req, 0, || Ok(None), at, 2).await;
    assert!(held.as_ref().err().is_some_and(spaced), "nobody waits for it: behind the listing in flight");
    assert_eq!((s.sent(), claimed(&s), s.gifts(0)), (sent, 1, 1), "nothing sent, claimed or counted for it");

    // The player waits for its room: out at once, and a second one too.
    let (_, knock) = arm_wrote(s.arm_knock_as(140, &node, &req, 0, || Ok(None), at, true, 3).await);
    assert_eq!(knock.payer, Payer::of_burner(&knock_key(140, &req, 0)));
    let (_, knock2) = arm_wrote(s.arm_knock_as(140, &node, &second, 0, || Ok(None), at, true, 4).await);
    assert_eq!(knock2.payer, Payer::of_burner(&knock_key(140, &second, 0)));
    assert_eq!((claimed(&s), s.gifts(0)), (3, 3), "a lobby coin and a gift each");
    let landed = s.chain.farm().await;
    assert_eq!([&listing, &knock, &knock2].map(|write| spent_at(&s, write)), [Some(landed); 3], "the three land in one block");

    // Landed a block ago: neither the listing nor the knocks hold a third.
    let (_, knock3) = arm_wrote(s.arm_knock_as(140, &node, &third, 0, || Ok(None), at, true, 5).await);
    let third_landed = s.chain.farm().await;
    assert_eq!((spent_at(&s, &knock3), third_landed), (Some(landed + 1), landed + 1));

    // The beacon keeps the rule: its turn is drawn from the last landing.
    let held = s.arm_beacon(140, &node, 0, &empty, at, 6).await;
    assert_eq!(beacon_waited(&held), Some(BurnerWait::Spaced));
    let beacon_due = third_landed + spaced_by(6);
    s.at_block(beacon_due).await;
    let (_, beacon) = beacon_wrote(s.arm_beacon(140, &node, 0, &empty, at, 7).await);
    assert_eq!(beacon.payer, Payer::of_burner(&beacon_key(140)));

    // And a knock the player waits for keeps the rule behind the beacon.
    let sent = s.sent();
    let held = s.arm_knock_as(140, &node, &fourth, 0, || Ok(None), at, true, 8).await;
    let e = held.as_ref().err().expect("behind the beacon in flight");
    assert!(spaced(e) && is_typed_wait(e) && !knock_attempt_counts(e), "{e:#}");
    let beaconed = s.chain.farm().await;
    assert_eq!(spent_at(&s, &beacon), Some(beaconed));
    let drawn = s.arm_knock_as(140, &node, &fourth, 0, || Ok(None), at, true, 9).await;
    assert!(drawn.as_ref().err().is_some_and(spaced), "the beacon landed a block ago");
    let knock_due = beaconed + spaced_by(9);
    s.at_block(knock_due - 1).await;
    let early = s.arm_knock_as(140, &node, &fourth, 0, || Ok(None), at, true, 10).await;
    assert!(early.as_ref().err().is_some_and(spaced), "one block before its turn");
    assert_eq!((s.sent(), claimed(&s), s.gifts(0)), (sent, 5, 5), "nothing sent, claimed or counted for it yet");
    assert_eq!(s.chain.farm().await, knock_due);
    let (_, knock4) = arm_wrote(s.arm_knock_as(140, &node, &fourth, 0, || Ok(None), at, true, 11).await);
    assert_eq!(knock4.payer, Payer::of_burner(&knock_key(140, &fourth, 0)));
    let knocked = s.chain.farm().await;
    assert_eq!(spent_at(&s, &knock4), Some(knocked));
    assert!((SPACING_MIN_BLOCKS + 1..=SPACING_MAX_BLOCKS + 1).contains(&(knocked - beaconed)), "{beaconed} then {knocked}: more than 32 blocks behind the beacon");
    assert_eq!((claimed(&s), s.gifts(0)), (6, 6));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, a stuck spend, beside §4.3 T4: "a stuck spend holds
/// only its own payer's writes". A listing from P(0) is pushed and no block
/// takes it. A knock from K(h) is held behind it a second short of 20
/// minutes after it was parked (`SPACING_IN_FLIGHT_HOLD`), and goes out at
/// 20 minutes with the listing still in the mempools: T4 holds another
/// payer no longer than its longest wait. The listing's own payer is held
/// for as long as its spend is parked: a rewrite from P(0) waits
/// (`BurnerWait::Held`). The cost is stated, not hidden: the block that then
/// takes both lands them together. The next payer, the beacon's, is spaced
/// from that landing as from any other.
#[tokio::test]
async fn a_spend_stuck_in_the_mempools_holds_the_other_payers_for_twenty_minutes_and_its_own_payer_until_it_lands() {
    let mut s = setup().await;
    let (w, node) = (wallet(132), iroh::SecretKey::generate());
    let (req, _) = host_card([0x34; 32]);
    ready_dishes(&s, &[1, 1, 1]).await;
    let at = unix_now();
    let before = Instant::now();
    let (_, listing) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let after = Instant::now();
    let stuck = s.chain.received().last().cloned().expect("the listing was sent");

    s.next_at(before + SPACING_IN_FLIGHT_HOLD - Duration::from_secs(1));
    let held = s.knock(132, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::Spaced), "a second short of 20 minutes");
    assert_eq!(s.chain.mempool(), vec![stuck.name()], "the listing, still in the mempools");
    s.next_at(after + SPACING_IN_FLIGHT_HOLD);
    let (_, knock) = s.knock(132, &node, &req, 0, || Ok(None), 3).await.expect("stuck for 20 minutes: it holds the knock no longer");
    assert!(s.lease.outgoing_pending_for(listing.payer) && s.lease.outgoing_pending_for(knock.payer), "both in flight");
    let rewrite = s.listing(&w, &node, 0, &entries_of("203.0.113.9:4444", 0), at + 700, 4).await.map(|(_, write)| write);
    assert_eq!(waited(&rewrite), Some(BurnerWait::Held), "the listing's own payer waits on its own spend, however long");

    let landed = s.chain.farm().await;
    let spent_at = |coin: Bytes32| s.chain.record(coin).and_then(|r| r.2);
    assert_eq!([listing.coins.parked, knock.coins.parked].map(spent_at), [Some(landed), Some(landed)], "one block takes both: past 20 minutes T4 holds them apart no longer (§10)");
    let beacon = s.beacon(132, &node, 0, at, 5).await.map(|(_, write)| write);
    assert_eq!(waited(&beacon), Some(BurnerWait::Spaced), "the next payer is spaced from that landing");
    s.at_block(landed + spaced_by(5)).await;
    s.beacon(132, &node, 0, at, 6).await.expect("the beacon's turn");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4 across a restart. The waits drawn are this run's
/// memory; the lease file keeps the spends. A listing from P(0) is in
/// flight when the node restarts: the lease restored from its file parks
/// the spend again and the knock from K(h) is held behind it. The listing
/// lands and the knock's wait is drawn. The node restarts again: the draw is
/// forgotten, the settling record is not, and 31 blocks after the landing
/// the knock is still held, by a wait drawn anew from the landing the file
/// kept. It goes out at that block and lands more than 32 blocks after the
/// listing.
#[tokio::test]
async fn a_restart_holds_a_payer_behind_a_restored_spend_and_keeps_the_fewest_blocks_from_its_landing() {
    let mut s = setup().await;
    let dir = Dir::new("spacing-restart");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(133), iroh::SecretKey::generate());
    let (req, _) = host_card([0x35; 32]);
    ready_dishes(&s, &[1, 1]).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let at = unix_now();
    let (_, listing) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(listing.payer), "the listing's spend restored, parked");
    let held = s.knock(133, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::Spaced), "behind the restored spend");

    let listed = s.chain.farm().await;
    let drawn = s.knock(133, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert_eq!(waited(&drawn), Some(BurnerWait::Spaced), "the listing landed: a wait is drawn");
    assert!(s.lease.holds_for(listing.payer) && !s.lease.outgoing_pending_for(listing.payer), "settling, and so in the file");

    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.holds_for(listing.payer), "the settling spend restored");
    s.at_block(listed + SPACING_MIN_BLOCKS - 1).await;
    let seed = (4..).find(|seed| spaced_by(*seed) != spaced_by(3)).expect("a seed that draws another wait");
    let still = s.knock(133, &node, &req, 0, || Ok(None), seed).await.map(|(_, write)| write);
    assert_eq!(waited(&still), Some(BurnerWait::Spaced), "31 blocks after the landing, whatever the last run drew");
    let due = listed + spaced_by(seed);
    s.at_block(due - 1).await;
    let early = s.knock(133, &node, &req, 0, || Ok(None), 90).await.map(|(_, write)| write);
    assert_eq!(waited(&early), Some(BurnerWait::Spaced), "one block before the turn drawn after the restart");
    assert_eq!(s.chain.farm().await, due);
    let (_, knock) = s.knock(133, &node, &req, 0, || Ok(None), 91).await.expect("the knock's turn");
    let knocked = s.chain.farm().await;
    assert_eq!(s.chain.record(knock.coins.parked).and_then(|r| r.2), Some(knocked));
    assert!(knocked - listed > SPACING_MIN_BLOCKS, "{listed} then {knocked}");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4, who is spaced from whom. A rewrite is not spaced
/// from its own payer's last write: P(0)'s listing lands and P(0) rewrites
/// it in the next block. T4 is the burners' rule, and the SSF wallet is a
/// payer like any other to a burner. A spend the SSF wallet W pays for goes
/// out a block after P(0)'s rewrite landed: here a knock as an older
/// version wrote it ([`Setup::money_knock`]), which stands for any spend of
/// the wallet's on the lease (the lobby dish's GIVE and TAKE are this
/// version's). While it is in flight P(0)'s next rewrite waits its turn
/// (`BurnerWait::Spaced`), and once it lands P(0) is held for the wait
/// drawn from that landing, to the block.
#[tokio::test]
async fn a_rewrite_is_not_spaced_from_its_own_last_write_and_the_ssf_wallets_spend_spaces_a_burner_as_any_payers_does() {
    let mut s = setup().await;
    let (w, node) = (wallet(134), iroh::SecretKey::generate());
    let (req, _) = host_card([0x36; 32]);
    let p = burner(134, 0);
    let coin = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let (dish, _) = ready_dishes(&s, &[1, 1, 1]).await;
    let at = unix_now();

    let (_, first) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let listed = s.chain.farm().await;
    let (_, rewrite) = s.listing(&w, &node, 0, &entries_of("203.0.113.9:4444", 0), at + 700, 2).await.expect("a rewrite is not spaced from its own payer's last write");
    assert_eq!((rewrite.payer, first.payer), (Payer::of_burner(&p), Payer::of_burner(&p)), "both P(0)'s");
    let rewritten = s.chain.farm().await;
    assert_eq!(rewritten, listed + 1, "in the next block");

    let (_, ws) = s.money_knock(&w, &node, &req, 0, || Ok(None)).await.expect("a spend of the SSF wallet's: nothing holds it");
    assert_eq!((ws.coins, ws.payer), (WriteCoins::one(coin.coin_id()), Payer::of(&w)), "W pays, from its own coin");
    let held = s.listing(&w, &node, 0, &entries_of("203.0.113.9:5555", 0), at + 1_400, 3).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::Spaced), "W's spend in flight holds P(0)'s rewrite: the SSF wallet is a payer like any other");
    assert_eq!(listing_failure_words(held.as_ref().err().unwrap(), false), "Your station's Chia writes go out some minutes apart. Your listing goes out in its turn. Waiting costs nothing.");

    let wrote = s.chain.farm().await;
    assert_eq!(wrote, rewritten + 1, "W's knock, a block after P(0)'s rewrite");
    let drawn = s.listing(&w, &node, 0, &entries_of("203.0.113.9:5555", 0), at + 1_400, 4).await.map(|(_, write)| write);
    assert_eq!(waited(&drawn), Some(BurnerWait::Spaced), "W's knock landed a block ago");
    let due = wrote + spaced_by(4);
    s.at_block(due - 1).await;
    let early = s.listing(&w, &node, 0, &entries_of("203.0.113.9:5555", 0), at + 1_400, 5).await.map(|(_, write)| write);
    assert_eq!(waited(&early), Some(BurnerWait::Spaced), "one block before its turn");
    assert_eq!(s.chain.farm().await, due);
    let (_, next) = s.listing(&w, &node, 0, &entries_of("203.0.113.9:5555", 0), at + 1_400, 6).await.expect("P(0)'s turn");
    let left = left_of(&dish, &[first.coins.parked, rewrite.coins.parked]);
    assert_eq!(next.coins, WriteCoins { parent: gift(&p, left).coin_id(), parked: left.coin_id() }, "with the next gift");
    assert_eq!(s.gifts(0), 3, "one gift a write, all P(0)'s");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4, measured from a landing the lease could have
/// missed. A listing from P(0) is in the mempools when the knock's writer
/// reconciles the lease: its coin listing names the listing's dish coin
/// unspent, and a block takes the spend just as the first node is to answer
/// the liveness question that follows, so every node refuses the bundle
/// pushed again as a double spend, a final refusal that reads as dead. The
/// lease reads the chain once more before it lets the spend go on that
/// word, finds the coin spent, and keeps the spend settling at the height it
/// landed. So the knock waits its turn, counted from that block: held one
/// block before the block drawn, and out at it, more than 32 blocks after
/// the listing on the chain. Let go as dead, the spend would have left no
/// record, and the knock would have gone out in the next block.
#[tokio::test]
async fn a_spend_a_block_takes_between_the_leases_listing_and_its_liveness_question_still_spaces_the_next_payer() {
    let mut s = setup().await;
    let (w, node) = (wallet(135), iroh::SecretKey::generate());
    let (req, _) = host_card([0x37; 32]);
    ready_dishes(&s, &[1, 1]).await;
    let at = unix_now();
    let (_, listing) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let pushed = s.chain.received().last().cloned().expect("the listing was sent");
    assert_eq!(s.chain.mempool(), vec![pushed.name()], "in the mempools");
    let before = s.chain.peak();

    s.chain.block_before(ProtocolMessageTypes::SendTransaction);
    let held = s.knock(135, &node, &req, 0, || Ok(None), 2).await.map(|(_, write)| write);
    assert!(!s.chain.reorg_staged(), "the block came at the lease's liveness question");
    let listed = s.chain.peak();
    let spent_at = |coin: Bytes32| s.chain.record(coin).and_then(|r| r.2);
    assert_eq!((listed, spent_at(listing.coins.parked)), (before + 1, Some(listed)), "and took the listing");
    assert_eq!(s.chain.acks_for(pushed.name()).split_off(2), vec![(FAILED, Some("DOUBLE_SPEND".to_string())); 2], "every node refused the bundle pushed again: its coin is spent");
    assert_eq!(waited(&held), Some(BurnerWait::Spaced), "the knock waits its turn behind the landing");
    assert!(s.lease.is_settling(&listing.coins.parked), "the listing's spend is kept settling, not let go as dead");
    assert!(s.lease.holds_for(listing.payer) && !s.lease.outgoing_pending_for(listing.payer));
    assert_eq!(s.gifts(0), 1, "nothing counted for the knock");

    let due = listed + spaced_by(2);
    s.at_block(due - 1).await;
    let early = s.knock(135, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert_eq!(waited(&early), Some(BurnerWait::Spaced), "one block before its turn");
    assert_eq!(s.chain.farm().await, due);
    let (_, knock) = s.knock(135, &node, &req, 0, || Ok(None), 4).await.expect("the knock's turn");
    let knocked = s.chain.farm().await;
    assert_eq!(s.chain.record(knock.coins.parked).and_then(|r| r.2), Some(knocked));
    assert!(knocked - listed > SPACING_MIN_BLOCKS, "{listed} then {knocked}");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.3 T4 over a reorganization. A listing from P(0)
/// landed, and the knock's wait was drawn from its landing, a long one. A
/// reorganization then takes that block. The lease parks the listing's
/// spend again, and it holds the knock as any spend in flight does, with
/// the wait first drawn kept. The lease pushes the bundle again and it
/// lands two blocks above its first landing. The knock's wait is drawn
/// again from the new landing, a short one this time, which would end before
/// the block first drawn: the turn is not brought forward. The knock is
/// held one block before the block first drawn and goes out at it, more
/// than 32 blocks after the listing on the chain that stands.
#[tokio::test]
async fn a_reorganization_that_takes_the_block_a_payer_waits_on_holds_it_behind_the_spend_again_and_never_brings_its_turn_forward() {
    let mut s = setup().await;
    let (w, node) = (wallet(136), iroh::SecretKey::generate());
    let (req, _) = host_card([0x38; 32]);
    ready_dishes(&s, &[1, 1]).await;
    let at = unix_now();
    let long = (10..).find(|seed| spaced_by(*seed) >= SPACING_MIN_BLOCKS + 16).expect("a seed that draws a long wait");
    let short = (10..).find(|seed| spaced_by(*seed) + 4 < spaced_by(long)).expect("a seed that draws a shorter one");
    let (_, listing) = s.listing(&w, &node, 0, &entries(), at, 1).await.unwrap();
    let pushed = s.chain.received().last().cloned().expect("the listing was sent");
    let listed = s.chain.farm().await;
    let drawn = s.knock(136, &node, &req, 0, || Ok(None), long).await.map(|(_, write)| write);
    assert_eq!(waited(&drawn), Some(BurnerWait::Spaced), "the listing landed a block ago");
    let first_due = listed + spaced_by(long);
    assert!(s.lease.is_settling(&listing.coins.parked));

    // The block that held the listing is gone, and its bundle with it.
    assert_eq!(s.chain.reorg(1).await, listed + 1);
    assert_eq!(s.chain.record(listing.coins.parked).map(|r| r.2), Some(None), "the listing's dish coin is unspent again");
    assert!(s.chain.mempool().is_empty(), "and its bundle is in no mempool");
    let held = s.knock(136, &node, &req, 0, || Ok(None), 3).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::Spaced), "behind the spend, parked again");
    assert!(s.lease.outgoing_pending_for(listing.payer) && !s.lease.is_settling(&listing.coins.parked), "parked again, to be pushed again");
    let again = s.knock(136, &node, &req, 0, || Ok(None), 4).await.map(|(_, write)| write);
    assert_eq!(waited(&again), Some(BurnerWait::Spaced), "in flight again");
    assert_eq!(s.chain.mempool(), vec![pushed.name()], "the lease pushed the bundle again");

    let relisted = s.chain.farm().await;
    assert_eq!((relisted, s.chain.record(listing.coins.parked).and_then(|r| r.2)), (listed + 2, Some(relisted)), "landed again, two blocks up");
    let redrawn = s.knock(136, &node, &req, 0, || Ok(None), short).await.map(|(_, write)| write);
    assert_eq!(waited(&redrawn), Some(BurnerWait::Spaced), "the new landing draws a wait of its own");
    assert!(relisted + spaced_by(short) < first_due, "which would end before the block first drawn");
    s.at_block(first_due - 1).await;
    let early = s.knock(136, &node, &req, 0, || Ok(None), 5).await.map(|(_, write)| write);
    assert_eq!(waited(&early), Some(BurnerWait::Spaced), "one block before the block first drawn: the turn is not brought forward");
    assert_eq!(s.chain.farm().await, first_due);
    let (_, knock) = s.knock(136, &node, &req, 0, || Ok(None), 6).await.expect("the knock's turn");
    let knocked = s.chain.farm().await;
    assert_eq!(s.chain.record(knock.coins.parked).and_then(|r| r.2), Some(knocked));
    assert!(knocked - relisted > SPACING_MIN_BLOCKS, "{relisted} then {knocked}");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.5 (7), the beacon guard, in the arm's step: this data
/// folder holds a beacon mark of the other network dated a day ago, and the
/// step refuses the beacon with the guard's line, which names both networks
/// and the file. It asks the chain nothing, sends, claims and parks
/// nothing, counts no gift and does not use the tick, and the other
/// network's file is left as it was, its bytes and its mode. A mark dated
/// exactly 14 days ago lets the beacon by, from a gift, with the coin an
/// operator once sent B left unspent, though this network's own fresh mark
/// lies in the same folder: the step finds the other network's file in the
/// folder it is given and never reads its own. A file there that does not
/// parse is dated by when it last changed, read back from the file itself,
/// and refuses again, the chain still asked nothing.
#[tokio::test]
async fn a_fresh_beacon_mark_of_the_other_network_in_this_folder_refuses_the_beacon_asks_the_chain_nothing_and_leaves_the_file_as_it_was() {
    let mut s = setup().await;
    let dir = Dir::new("beacon-guard");
    let (key, node) = (beacon_key(123), iroh::SecretKey::generate());
    let funded = s.chain.fund(key.puzzle_hash(), 1000, None);
    let (f, _) = ready_dish(&s, 10).await;
    let now = unix_now();
    let path = other_mark(&dir, now - 86_400);
    let before = file_state(&path);
    #[cfg(unix)]
    assert_eq!(before.1, 0o644);
    let asked = |s: &Setup| (s.a.seen.lock().unwrap().len(), s.b.seen.lock().unwrap().len());
    assert!(s.asked_nothing(), "nothing asked before the first try");
    let done = s.arm_beacon(123, &node, 0, &dir.0, now, 1).await;
    let line = beacon_guarded(&done).expect("refused by the guard");
    assert_eq!(Some(line.clone()), beacon_guard(NET, &path, read_other_beacon(&path), now), "the guard's own line");
    assert!(line.contains(NET.name()) && line.contains(other_beacon_net(NET).name()) && line.contains(&path.display().to_string()), "{line}");
    assert!(!beacon_took_the_tick(&done), "a guarded try does not use the tick");
    assert!(s.asked_nothing(), "the chain was asked nothing");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()) && !s.lease.outgoing_pending(), "nothing claimed or parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    assert_eq!(file_state(&path), before, "the other network's file, as it was");

    // Exactly 14 days old: the beacon goes out. This network's own mark,
    // written a moment ago as the node saves it after a beacon, lies in the
    // same folder and holds nothing back: the step reads the other
    // network's file, never its own.
    let path = other_mark(&dir, now - BEACON_GUARD_SECS);
    let own = dir.0.join(NET.path(BEACON_MARK_FILE));
    assert_ne!(own, path, "two files");
    std::fs::write(&own, serde_json::to_vec(&BeaconMark { era: 0, last_at: now, hint: "bb".repeat(32), ..Default::default() }).unwrap()).unwrap();
    let (_, write) = beacon_wrote(s.arm_beacon(123, &node, 0, &dir.0, now, 3).await);
    assert_eq!(write.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "from a gift");
    assert!(!s.lease.is_taken(&funded.coin_id()), "the coin an operator sent B is left alone");
    s.turn().await;
    assert_eq!(file_state(&path).0, serde_json::to_vec(&BeaconMark { era: 3, last_at: now - BEACON_GUARD_SECS, hint: "aa".repeat(32), ..Default::default() }).unwrap());

    // A file that does not parse is dated by when it last changed.
    std::fs::write(&path, b"{").unwrap();
    let changed = std::fs::metadata(&path).unwrap().modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
    assert_eq!(read_other_beacon(&path), OtherBeacon::At(changed), "dated by the file's own time");
    let (quiet, sent) = (asked(&s), s.sent());
    let at = unix_now();
    let done = s.arm_beacon(123, &node, 0, &dir.0, at, 5).await;
    let line = beacon_guarded(&done).expect("refused by the guard");
    assert_eq!(Some(line), beacon_guard(NET, &path, OtherBeacon::At(changed), at));
    assert_eq!(asked(&s), quiet, "the chain was asked nothing");
    assert_eq!(s.sent(), sent, "nothing more sent");
    assert_eq!(std::fs::read(&path).unwrap(), b"{", "the file, as it was");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, Dish dry or griefed, for the beacon: with no lobby
/// coin ready, the beacon from B waits (`BurnerWait::NoCoinReady`), a wait
/// and not a failure. It sends nothing, parks nothing and counts no gift,
/// and its line says it waits, asks for no funding and names no key. The
/// try reached the writer, so it used the tick. Once a lobby coin is ready
/// the next try claims it, lands, and is read.
#[tokio::test]
async fn a_burner_beacon_with_no_dish_coin_ready_waits_names_no_key_and_goes_out_once_one_is() {
    let mut s = setup().await;
    let (key, node, empty) = (beacon_key(125), iroh::SecretKey::generate(), empty_data_folder());
    s.chain.farm().await;
    let dry = s.arm_beacon(125, &node, 0, &empty, unix_now(), 1).await;
    assert_eq!(beacon_waited(&dry), Some(BurnerWait::NoCoinReady));
    let e = dry.as_ref().err().expect("it waited");
    assert!(is_typed_wait(e), "a wait, not a failure");
    let line = beacon_failure_line(0, e);
    assert_eq!(line, format!("⛓️ ChiaHub beacon: the era 0 beacon waits: {e:#} (retry in {} min)", HEARTBEAT_RETRY_SECS / 60));
    assert!(!line.contains("funded separately") && !line.contains("faucet"), "{line}");
    names_no_beacon(e, &key);
    assert!(beacon_took_the_tick(&dry));
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.outgoing_pending(), "nothing parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");

    let (f, _) = ready_dish(&s, 10).await;
    let now = unix_now();
    let (_, write) = beacon_wrote(s.arm_beacon(125, &node, 0, &empty, now, 2).await);
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "the ready coin, claimed");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    assert_eq!(beacons_of(&s, 0, landed, now).await, vec![(node.public(), burner_coin(&key, g.coin_id()).coin_id(), landed)]);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the lost race whose loser is refused, for the
/// beacon: a stranger's claim of the dish coin F waits in the mempools, and
/// a block that carries it comes just as the beacon from B is sent, so every
/// node refuses it as a double spend. That is a refusal, not a busy chain
/// and not a wait: its line says the beacon failed, in its own text, which
/// names no key. F is handed back and no gift is counted. The next try
/// claims another lobby coin, F2, which has come to be ready, lands, and is
/// read.
#[tokio::test]
async fn a_burner_beacon_that_loses_the_race_for_its_dish_coin_is_written_again_from_another_coin() {
    let mut s = setup().await;
    let f = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    // F2 one block younger, so it is ready one block after F.
    let f2 = s.chain.fund(lobby().puzzle_hash(), 10 * PRICE, None);
    s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS - 1).await;
    let (key, node, empty) = (beacon_key(126), iroh::SecretKey::generate(), empty_data_folder());
    let stranger = Bytes32::new([0x67; 32]);
    s.money.push_tx(claim(&s, &lobby(), f, stranger)).await.unwrap();
    s.chain.block_before(ProtocolMessageTypes::SendTransaction);

    let lost = s.arm_beacon(126, &node, 0, &empty, unix_now(), 1).await;
    assert!(!s.chain.reorg_staged(), "the block came as the beacon was sent");
    let why = beacon_refused(&lost).expect("every peer refused the push");
    assert_eq!(why.matches("DOUBLE_SPEND").count(), 2, "{why}");
    let e = lost.as_ref().err().expect("refused");
    assert!(!is_typed_wait(e), "a lost race: a refusal, not a busy chain or a wait");
    assert_eq!(beacon_failure_line(0, e), format!("⛓️ ChiaHub beacon: the era 0 beacon failed: {e:#} (retry in {} min)", HEARTBEAT_RETRY_SECS / 60));
    names_no_beacon(e, &key);
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");

    // A block every connection has filed, so the lane's peak is the chain's.
    s.chain.farm().await;
    let now = unix_now();
    let (_, write) = beacon_wrote(s.arm_beacon(126, &node, 0, &empty, now, 2).await);
    let g2 = gift(&key, f2);
    assert_eq!(write.coins, WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, "another coin");
    assert_eq!(s.gifts(0), 1);
    let landed = s.chain.farm().await;
    assert_eq!(beacons_of(&s, 0, landed, now).await, vec![(node.public(), burner_coin(&key, g2.coin_id()).coin_id(), landed)]);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, Mempool full, for the beacon: every node's mempool is
/// full of spends that pay more and refuses the beacon from B. That reads as
/// the chain being busy, a wait: F is handed back,
/// no gift is counted, and nothing waits in a mempool. The line says the
/// beacon waits and that waiting costs nothing, asks for no funding and
/// names no key. Once the mempools clear, the next try lands with nothing
/// added to its fee and is read.
#[tokio::test]
async fn a_burner_beacon_refused_by_a_full_mempool_waits_and_lands_as_built_once_cleared() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let (key, node, empty) = (beacon_key(127), iroh::SecretKey::generate(), empty_data_folder());
    s.chain.set_full_of(FULL_OF);
    let turned_away = s.arm_beacon(127, &node, 0, &empty, unix_now(), 1).await;
    let why = beacon_refused(&turned_away).expect("every peer refused the push");
    assert!(why.contains("INVALID_FEE_LOW_FEE"), "{why}");
    let e = turned_away.as_ref().err().expect("refused");
    assert_eq!(chain_wait(e), Some(ChainWait::Busy), "the chain busy: {e:#}");
    assert!(is_typed_wait(e), "a wait: nothing is wrong with the beacon");
    assert_eq!(
        beacon_failure_line(0, e),
        format!(
            "⛓️ ChiaHub beacon: the era 0 beacon waits — the chain is busy (its mempools are full, and what they hold pays more); waiting costs nothing (retry in {} min)",
            HEARTBEAT_RETRY_SECS / 60
        )
    );
    names_no_beacon(e, &key);
    assert!(!s.lease.is_taken(&f.coin_id()), "a refusal hands F back");
    assert_eq!(s.gifts(0), 0, "a refused push counts no gift");
    assert!(s.chain.mempool().is_empty());

    s.chain.set_full(false);
    let now = unix_now();
    let (_, write) = beacon_wrote(s.arm_beacon(127, &node, 0, &empty, now, 2).await);
    let g = gift(&key, f);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() });
    let bundle = s.chain.received().last().cloned().expect("the beacon was sent");
    assert_eq!(s.chain.fee_of(&bundle), lobby().fee, "nothing added to its fee");
    let landed = s.chain.farm().await;
    assert_eq!(beacons_of(&s, 0, landed, now).await, vec![(node.public(), burner_coin(&key, g.coin_id()).coin_id(), landed)]);
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §5.2, the fuse, for the beacon: with [`MAX_GIFTS_PER_ERA`]
/// gifts counted in era 0, the beacon from B waits (`BurnerWait::FuseBlown`), naming the
/// era, though a lobby coin is ready. Nothing is sent or claimed, and the
/// wait names no key. In era 1 the fuse's new era funds B, the same key,
/// from that coin. Nothing here farms across an era: the era is the step's
/// argument.
#[tokio::test]
async fn a_burner_beacon_the_blown_fuse_holds_waits_claims_nothing_and_is_funded_in_the_next_era() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 10).await;
    let (key, node, empty) = (beacon_key(128), iroh::SecretKey::generate(), empty_data_folder());
    s.preset_fuse(0, strangers(MAX_GIFTS_PER_ERA));
    let blown = s.arm_beacon(128, &node, 0, &empty, unix_now(), 1).await;
    assert_eq!(beacon_waited(&blown), Some(BurnerWait::FuseBlown { era: 0 }));
    let e = blown.as_ref().err().expect("it waited");
    assert!(is_typed_wait(e));
    names_no_beacon(e, &key);
    assert!(s.chain.received().is_empty() && !s.lease.is_taken(&f.coin_id()), "nothing sent or claimed");
    assert_eq!(s.gifts(0), MAX_GIFTS_PER_ERA);

    let (hint, next_era) = beacon_wrote(s.arm_beacon(128, &node, 1, &empty, unix_now(), 2).await);
    assert_eq!(hint, Bytes32::new(chia_lane::derive_beacon_hint(NET, 1)), "era 1's beacon hint");
    assert_eq!(next_era.payer, Payer::of_burner(&key), "the same B");
    assert_eq!(next_era.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() });
    assert_eq!(s.gifts(1), 1, "the fuse's new era funds it");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §8 (the crash window) for the beacon, which has no step
/// that files a lost mark again: B's first beacon is pushed, and the node
/// stops before its beacon mark is saved. It restarts with the lease
/// restored from its file, which reads B back as the spend's payer, and
/// with no mark the beacon is due again. While the spend is in flight the
/// next try only waits (`BurnerWait::Held`): no new bundle is sent and no
/// second gift is counted. Once it lands, the next try writes the beacon
/// again under the same hint, with the next gift: a lost mark costs one more
/// beacon of this node in the era, from the same key, and one gift. A
/// newcomer reads one beacon a node, the newer of the two.
#[tokio::test]
async fn a_burner_beacon_whose_mark_a_restart_lost_is_held_while_in_flight_and_then_written_once_more() {
    let mut s = setup().await;
    let dir = Dir::new("restart-beacon");
    let path = dir.0.join("wallet_lease.json");
    let (w, key, node) = (wallet(129), beacon_key(129), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let (dish, _) = ready_dishes(&s, &[1, 1]).await;
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    let now = unix_now();
    let (hint, first) = s.beacon(129, &node, 0, now, 1).await.unwrap();
    let sent = s.sent();
    assert_eq!(s.gifts(0), 1);

    // The node stops before the beacon mark is saved, and starts again.
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    s.new_lane();
    assert!(s.lease.outgoing_pending_for(payer) && !s.lease.outgoing_pending_for(Payer::of(&w)), "B, read back from the file as the payer");
    let held = s.beacon(129, &node, 0, now, 2).await.map(|(_, write)| write);
    assert_eq!(waited(&held), Some(BurnerWait::Held), "the restored spend holds the beacon");
    assert_eq!(s.sent(), sent, "no bundle that was not sent before");
    assert_eq!(s.gifts(0), 1, "no second gift");

    let landed = s.chain.farm().await;
    let c0 = burner_coin(&key, first.coins.parent);
    let (again, second) = s.beacon(129, &node, 0, now, 3).await.unwrap();
    assert_eq!(again, hint, "the same hint");
    let g2 = gift(&key, left_of(&dish, &[first.coins.parked]));
    assert_eq!((second.coins.parent, second.payer), (g2.coin_id(), payer), "written again, with the next gift");
    assert_eq!(s.gifts(0), 2, "the second gift");
    let rewritten = s.chain.farm().await;
    let c1 = burner_coin(&key, g2.coin_id());
    assert_eq!(s.chain.record(c0.coin_id()), Some((c0, landed, None)), "the first beacon's coin, never spent");
    assert_eq!(s.chain.record(c1.coin_id()), Some((c1, rewritten, None)), "two beacons of this node in the era, from one key");
    assert_eq!(beacons_of(&s, 0, rewritten, now).await, vec![(node.public(), c1.coin_id(), rewritten)], "a newcomer reads one beacon a node, the newer");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, a cloned data folder, for the beacon's key: B is one
/// key for every era, so a clone holds it too. Our era 0 beacon lands. In era
/// 1 the clone, another lease and another fuse on the same wallet and node
/// id, writes its beacon from B with a gift of its own and lands. Our own era
/// 1 beacon then goes out from B with the next gift, counted on our fuse
/// alone. The chain then carries two beacons with one node id in the era, of
/// which a newcomer reads the newer. Nothing stops or pauses for the clone's
/// spend: twins on the same words share B (§3.3), so a spend at B by
/// another holder is no fault, and only the listing's key is watched (§10).
#[tokio::test]
async fn a_clones_beacon_from_b_does_not_stop_ours_and_a_newcomer_reads_the_newer() {
    let mut s = setup().await;
    let (key, node) = (beacon_key(130), iroh::SecretKey::generate());
    let (dish, _) = ready_dishes(&s, &[1, 1, 1]).await;
    let now = unix_now();
    let (_, first) = s.beacon(130, &node, 0, now, 1).await.unwrap();
    s.chain.farm_to(ERA_BLOCKS).await;

    // The clone: a lease and a fuse of its own, the same wallet and node.
    let ours = std::mem::take(&mut s.lease);
    let our_fuse = std::mem::replace(&mut s.fuse, std::sync::Mutex::new(GiftFuse::new()));
    let (_, theirs) = s.beacon(130, &node, 1, now, 2).await.unwrap();
    assert_eq!((theirs.payer, s.gifts(1)), (Payer::of_burner(&key), 1), "the clone writes from B, with a gift of its own");
    let cloned = s.chain.farm().await;
    let c1 = burner_coin(&key, theirs.coins.parent);
    assert_eq!(s.chain.record(c1.coin_id()), Some((c1, cloned, None)));

    s.lease = ours;
    s.fuse = our_fuse;
    let (_, next) = s.beacon(130, &node, 1, now, 3).await.expect("nothing stops ours");
    let g2 = gift(&key, left_of(&dish, &[first.coins.parked, theirs.coins.parked]));
    assert_eq!((next.coins.parent, next.payer), (g2.coin_id(), first.payer), "with the next gift");
    assert_eq!((s.gifts(0), s.gifts(1)), (1, 1), "the clone's is not on our fuse");
    let landed = s.chain.farm().await;
    let c2 = burner_coin(&key, g2.coin_id());
    assert_eq!([c1, c2].map(|coin| s.chain.record(coin.coin_id())), [Some((c1, cloned, None)), Some((c2, landed, None))], "two beacons with one node id in the era");
    assert_eq!(beacons_of(&s, 1, landed, now).await, vec![(node.public(), c2.coin_id(), landed)], "a newcomer reads one beacon a node, the newer");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §10, the reorg row, for a first beacon whose dish coin a
/// stranger took: B's first beacon lands and is confirmed, and a
/// reorganization replaces its block by a fork whose first block holds a
/// stranger's claim of F1. B then has no record at all. The next try waits
/// (`BurnerWait::Settling`) while the lease keeps the dead bundle settling,
/// still so one block short of F1's settling. Once F1 is settled the write
/// is dead, and the beacon is written again from another lobby coin, F2, by
/// the same B, and read at the new gift's coin; the old beacon is on no
/// chain. The dead bundle's gift was given back, so one gift is counted, as
/// one landed.
#[tokio::test]
async fn a_reorg_that_gives_a_first_beacons_dish_coin_to_a_stranger_has_it_written_again_from_another_coin_with_one_gift_counted() {
    let mut s = setup().await;
    let (f1, _) = ready_dish(&s, 1).await;
    let (key, node) = (beacon_key(131), iroh::SecretKey::generate());
    let payer = Payer::of_burner(&key);
    let now = unix_now();
    let (hint, first) = s.beacon(131, &node, 0, now, 1).await.unwrap();
    let saved = s.chain.received().last().cloned().expect("the beacon was sent");
    let landed = s.chain.farm().await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Confirmed { height: landed, seen_at: Some(landed) });

    let f2 = s.chain.fund(lobby().puzzle_hash(), PRICE, None);
    let stranger = Bytes32::new([0x92; 32]);
    s.chain.reorg_including(1, vec![claim(&s, &lobby(), f1, stranger)]).await;
    assert_eq!(s.chain.record(f1.coin_id()).unwrap().2, Some(landed), "F1 spent at the same height, by the stranger's claim");
    assert!(s.money.coin_records_by_puzzle_hash(key.puzzle_hash(), 0, true, None).await.unwrap().records.is_empty(), "B has no record");
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Pending, "the lease still holds the bundle");
    let waiting = s.beacon(131, &node, 0, now, 2).await.map(|(_, write)| write);
    assert_eq!(waited(&waiting), Some(BurnerWait::Settling));
    s.chain.farm_blocks(SETTLED_DEPTH - 2).await;
    let one_short = s.beacon(131, &node, 0, now, 3).await.map(|(_, write)| write);
    assert_eq!(waited(&one_short), Some(BurnerWait::Settling), "one block short of settled");
    assert_eq!(s.gifts(0), 1);

    s.chain.farm_blocks(2).await;
    assert_eq!(s.judge_split(hint, first.coins, first.memo, first.spend).await, WriteStanding::Dead("its dish coin went to another claim"));
    assert!(!s.lease.holds_for(payer));
    let (again_hint, second) = s.beacon(131, &node, 0, now, 4).await.unwrap();
    let g2 = gift(&key, f2);
    assert_eq!(again_hint, hint);
    assert_eq!((second.coins, second.payer), (WriteCoins { parent: g2.coin_id(), parked: f2.coin_id() }, payer), "another lobby coin, the same B");
    assert_eq!(s.gifts(0), 1, "the dead bundle's gift given back, the new one counted");
    let rebuilt = s.chain.received().last().cloned().expect("the beacon was sent");
    let again = s.chain.farm().await;
    assert_eq!(beacons_of(&s, 0, again, now).await, vec![(node.public(), burner_coin(&key, g2.coin_id()).coin_id(), again)], "the old beacon is on no chain");
    assert_eq!(s.sent(), HashSet::from([saved.name(), rebuilt.name()]));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §3.5: the beacon arm's step refuses a burner root of
/// another network than the test's before it reaches a writer, with an
/// error naming both networks and no key. It is a failure, not a wait. No
/// node is asked anything, nothing is sent or parked, the ready lobby coin
/// is not taken and no gift is counted. The same wallet's root for the
/// test's network writes.
#[tokio::test]
async fn a_beacon_with_a_burner_root_of_another_network_is_refused_and_writes_nothing() {
    let mut s = setup().await;
    let (f, _) = ready_dish(&s, 1).await;
    let (w, key, node, empty) = (wallet(132), beacon_key(132), iroh::SecretKey::generate(), empty_data_folder());
    for other in crate::chia_network::ChiaNet::ALL.into_iter().filter(|net| *net != NET) {
        let theirs = PublisherKeys::of(other, w.clone());
        let at = s.later();
        let mut rng = StdRng::seed_from_u64(1);
        let refused = beacon_on_path(&s.lease, &s.fuse, NET, &s.money, move || at, &theirs, &node, &empty, 0, unix_now(), &mut rng).await;
        let e = refused.as_ref().err().expect("a root of another network is refused");
        assert_eq!(format!("{e:#}"), format!("the beacon's burner root is for {} and this write is on testnet11; nothing is written", other.name()));
        assert!(!is_typed_wait(e), "a failure, not a wait");
        names_no_beacon(e, &key);
    }
    assert!(s.asked_nothing(), "no node was asked anything");
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(!s.lease.is_taken(&f.coin_id()) && !s.lease.outgoing_pending(), "nothing parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    let (_, write) = beacon_wrote(s.arm_beacon(132, &node, 0, &empty, unix_now(), 2).await);
    assert_eq!(write.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "the test network's own root writes");
    assert_eq!(s.gifts(0), 1);
    assert!(s.chain.unanswered().is_empty());
}

/// What an audit line names (`audit::audit_line`): the puzzle hash its
/// address reads back to on the test's network, and its puzzle hash text.
/// The two are the same 32 bytes, or the test fails here.
fn audit_names(line: &str) -> (Bytes32, String) {
    let (what, rest) = line.split_once(" · address ").expect("an address");
    assert!(what.starts_with("🔎 ChiaHub audit: "), "{line}");
    let (address, text) = rest.split_once(" · puzzle hash ").expect("a puzzle hash");
    let at = crate::chia_wallet::address_to_puzzle_hash(NET, address).expect("an address of the test's network");
    assert_eq!(hex::encode(at), text, "one puzzle hash, as an address and as hex");
    (at, text.to_string())
}

/// Stage 4 design §11, the review's inputs: with the audit on, the line for
/// an era's listing key names where that era's listing sits. A station
/// lists in era 0 from P(0), by the heartbeat's own seam, and the write
/// lands. The audit's book, asked as the heartbeat asks it, gives one line
/// for era 0, and the address in it is where the chain holds the listing's
/// coin, unspent: the puzzle hash the write's payer has and the mark files.
/// The line for the next era names another address, where nothing sits. A
/// book with the audit off names neither.
#[tokio::test]
async fn the_audits_line_for_an_eras_listing_key_names_the_address_that_eras_listing_coin_sits_at() {
    let mut s = setup().await;
    let (w, node) = (wallet(141), iroh::SecretKey::generate());
    ready_dish(&s, 1).await;
    let (_, write) = s.listing(&w, &node, 0, &entries(), unix_now(), 1).await.unwrap();
    s.chain.farm().await;
    let listed = burner_coin(&burner(141, 0), write.coins.parent);
    assert_eq!(s.chain.record(listed.coin_id()).map(|r| r.2), Some(None), "the listing's coin, landed and unspent");

    let mut book = AuditBook::new(true);
    let lines = book.listing(&root(141), &CK, 0);
    assert_eq!(lines.len(), 1, "era 0 has no era before it: {lines:?}");
    assert!(lines[0].starts_with("🔎 ChiaHub audit: listing key, era 0 · address txch1"), "{}", lines[0]);
    let (at, text) = audit_names(&lines[0]);
    assert_eq!(at, listed.puzzle_hash, "the address the listing's coin sits at");
    assert_eq!(text, write.payer.hex(), "the payer text the mark files");
    assert_eq!(text, NodePublishMark::written(0, 1, String::new(), 0, Bytes32::default(), &write, String::new()).payer.unwrap_or_default());

    let next = book.listing(&root(141), &CK, 1);
    assert_eq!(next.len(), 1, "the next era's key alone: {next:?}");
    let (next_at, _) = audit_names(&next[0]);
    assert!(next_at != at, "another era, another address");
    assert_eq!(next_at, burner(141, 1).puzzle_hash());
    let (here, _) = crate::chia_faucet::records_at(&s.money, at).await.unwrap();
    assert_eq!(here.iter().filter(|r| !r.spent).map(|r| r.coin).collect::<Vec<_>>(), vec![listed], "era 0's address holds the listing's coin alone");
    assert_eq!(crate::chia_faucet::records_at(&s.money, next_at).await.unwrap().0.len(), 0, "and the next era's holds nothing yet");
    assert_eq!(AUDIT_ERAS_BACK, 4);
    assert_eq!(AuditBook::new(false).listing(&root(141), &CK, 0), Vec::<String>::new(), "the audit off names nothing");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §11: with the audit on, a knock's key is named only once
/// the run knows the key has written, with the address its coin sits at,
/// and once a run ([`audit_knock`], given what the knock arm's own step
/// made of the request). In era 1, in turn:
/// - a knock that waits for a lobby coin names nothing: its key holds
///   nothing;
/// - a knock the SSF wallet paid for in an older version
///   ([`Setup::money_knock`]), filed again by the arm's step while the
///   lease holds it, names nothing: it has no knock key;
/// - a knock written from its own key K(h) names the write's payer, which
///   is the payer its entry in the knock book files and the address the
///   chain then holds its coin at;
/// - the same knock filed again from the lease, its entry lost, names
///   nothing more in this run, and names the same key in a new run, but
///   not for another host's request;
/// - once it has settled, asked for again, it reads as already knocked by
///   its key: nothing more in this run, the same line in a new one. The
///   step is asked here as a run whose knock book lost the entry asks it:
///   with the entry there the arm skips the request before the step
///   (`knock_skipped`).
///
/// With the audit off none of these names anything.
#[tokio::test]
async fn the_audits_line_for_a_knock_names_its_key_only_once_the_key_has_written_and_once_a_run() {
    let mut s = setup().await;
    s.past_the_hold();
    let (w, node) = (wallet(142), iroh::SecretKey::generate());
    let ((a, _), (b, _)) = (host_card([0x41; 32]), host_card([0x42; 32]));
    let (root, key) = (root(142), knock_key(142, &a, 1));
    let (mut book, mut off) = (AuditBook::new(true), AuditBook::new(false));
    let fresh = || AuditBook::new(true);
    let mut seed = 0u64;
    let asked = |on: &mut AuditBook, off: &mut AuditBook, req: &KnockRequest, done: &Result<KnockDone>| {
        assert_eq!(audit_knock(off, &root, NET, req, &ROOM_KEY, 1, done), None, "the audit off names nothing");
        audit_knock(on, &root, NET, req, &ROOM_KEY, 1, done)
    };

    // No lobby coin is ready: the knock waits and its key holds nothing.
    seed += 1;
    let dry = s.arm_knock(142, &node, &a, 1, || Ok(None), unix_now(), seed).await;
    assert_eq!(dry.as_ref().err().and_then(|e| e.downcast_ref::<BurnerWait>().copied()), Some(BurnerWait::NoCoinReady));
    assert_eq!(asked(&mut book, &mut off, &a, &dry), None, "a knock that waits");

    // An older version's knock, paid for by the SSF wallet, filed again by
    // the arm's step while the lease holds it.
    s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    ready_dishes(&s, &[1, 1]).await;
    s.money_knock(&w, &node, &b, 1, || Ok(None)).await.expect("the older version's knock");
    seed += 1;
    let held = s.arm_knock(142, &node, &b, 1, || Ok(None), unix_now(), seed).await;
    assert_eq!(arm_refiled(&held).and_then(|entry| entry.payer), Some(Payer::of(&w).hex()), "filed again, naming the SSF wallet");
    assert_eq!(asked(&mut fresh(), &mut off, &b, &held), None, "the SSF wallet's knock, filed again");
    s.turn().await;

    // The knock written from its own key.
    seed += 1;
    let done = s.arm_knock(142, &node, &a, 1, || Ok(None), unix_now(), seed).await;
    let line = asked(&mut book, &mut off, &a, &done).expect("written from its own key: named");
    assert!(line.starts_with("🔎 ChiaHub audit: knock key, era 1 · address txch1"), "{line}");
    let (hint, write) = arm_wrote(done);
    let (at, text) = audit_names(&line);
    assert_eq!(at, key.puzzle_hash(), "K(h) of this host, room and era");
    assert!(at != knock_key(142, &a, 0).puzzle_hash() && at != knock_key(142, &b, 1).puzzle_hash(), "and no other's");
    assert_eq!(Some(text), sent_knock_of(&a, 1, hint, &write, unix_now()).payer, "the payer text the knock book files");

    // Its entry lost: the step files it again from the lease.
    seed += 1;
    let refiled = s.arm_knock(142, &node, &a, 1, || Ok(None), unix_now(), seed).await;
    assert!(arm_refiled(&refiled).is_some(), "filed again from the lease");
    assert_eq!(asked(&mut book, &mut off, &a, &refiled), None, "named once a run");
    assert_eq!(asked(&mut fresh(), &mut off, &a, &refiled), Some(line.clone()), "a new run names the key of the knock the lease holds");
    assert_eq!(asked(&mut fresh(), &mut off, &b, &refiled), None, "an entry this request's key did not pay for");

    // Landed, where the line says, then settled: the chain's word.
    s.chain.farm().await;
    let knocked = burner_coin(&key, write.coins.parent);
    assert_eq!(knocked.puzzle_hash, at, "the address the knock's coin sits at");
    assert_eq!(s.chain.record(knocked.coin_id()).map(|r| r.2), Some(None), "landed and unspent");
    s.turn().await;
    seed += 1;
    let again = s.arm_knock(142, &node, &a, 1, || Ok(None), unix_now(), seed).await;
    assert!(again.as_ref().err().is_some_and(|e| e.downcast_ref::<AlreadyKnocked>().is_some()), "already knocked by its key");
    assert_eq!(asked(&mut book, &mut off, &a, &again), None, "named once a run");
    assert_eq!(asked(&mut fresh(), &mut off, &a, &again), Some(line), "a new run, asked for a knock an earlier one wrote");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §11: with the audit on and the beacon on, a loaded wallet
/// says the line of the beacon's key B, and that one line names where the
/// beacon's coin sits whichever version wrote it. An older version paid for
/// the beacon from the coin sent to B's address ([`Setup::money_beacon`]),
/// and the coin it made sits at the address the line names. Once that has
/// settled, this version's step funds B from the lobby dish and writes from
/// the gift, and that coin sits at the same address.
#[tokio::test]
async fn the_audits_line_for_the_beacon_names_the_one_address_its_coin_sits_at_whichever_version_wrote_it() {
    let mut s = setup().await;
    let (w, b, key, node, empty) = (wallet(143), beacon_wallet(143), beacon_key(143), iroh::SecretKey::generate(), empty_data_folder());
    let lines = audit_wallet_lines(NET, &audit_of(Some(std::ffi::OsStr::new("1"))), true, &w);
    assert_eq!(lines.len(), 2, "the notice and the beacon's key: {lines:?}");
    assert!(lines[1].starts_with("🔎 ChiaHub audit: beacon key · address txch1"), "{}", lines[1]);
    let (at, text) = audit_names(&lines[1]);

    let funded = s.chain.fund(at, PURSE, None);
    let (f, _) = ready_dish(&s, 10).await;
    let (hint, paid) = s.money_beacon(143, &node, 0, unix_now()).await.expect("the older version's beacon");
    assert_eq!(paid.coins, WriteCoins::one(funded.coin_id()), "a coin sent to the address the line names paid for it");
    assert_eq!(text, paid.payer.hex());
    assert_eq!(Some(text.clone()), BeaconMark::written(0, 0, hint, &paid, String::new()).payer, "the payer text the beacon mark files");
    s.chain.farm().await;
    assert_eq!(written(&b, funded).puzzle_hash, at, "the beacon wallet's coin sits there");
    assert_eq!(s.chain.record(written(&b, funded).coin_id()).map(|r| r.2), Some(None));

    // B's own spend settles first: the lease sees it landed, then deep.
    s.reconcile().await;
    s.chain.farm_blocks(SETTLED_DEPTH).await;
    let (_, gifted) = beacon_wrote(s.arm_beacon(143, &node, 0, &empty, unix_now(), 2).await);
    assert_eq!(gifted.coins, WriteCoins { parent: gift(&key, f).coin_id(), parked: f.coin_id() }, "funded by the lobby dish");
    assert_eq!(text, gifted.payer.hex(), "one payer for both");
    s.chain.farm().await;
    let beaconed = burner_coin(&key, gifted.coins.parent);
    assert_eq!(beaconed.puzzle_hash, at, "this version's coin sits at the same address");
    assert_eq!(s.chain.record(beaconed.coin_id()).map(|r| r.2), Some(None));
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §13 row 12, the money key out of the publisher: with the
/// SSF wallet W holding a funded coin, the knock's and the beacon's steps
/// write from K(h) and from B as a burner key, each from a lobby dish coin
/// it claims, with keys that hold no wallet key ([`keys`]). W's coin is
/// never parked and stays unspent, and no spend at W's address is sent.
#[tokio::test]
async fn the_knocks_and_the_beacons_steps_write_from_burner_keys_and_leave_the_ssf_wallets_funded_coin() {
    let mut s = setup().await;
    let (w, node, empty) = (wallet(145), iroh::SecretKey::generate(), empty_data_folder());
    let (req, _) = host_card([0x45; 32]);
    let (k, b) = (knock_key(145, &req, 0), beacon_key(145));
    let coin = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let (dishes, _) = ready_dishes(&s, &[1, 1]).await;
    let claimed = |key: &BurnerKey, write: &MemoWrite| dishes.iter().any(|f| write.coins == WriteCoins { parent: gift(key, *f).coin_id(), parked: f.coin_id() });

    let (hint, write) = arm_wrote(s.arm_knock(145, &node, &req, 0, || Ok(None), unix_now(), 1).await);
    assert_eq!(hint, knock_hint(NET, &req, &ROOM_KEY, 0));
    assert_eq!(write.payer, Payer::of_burner(&k), "K(h) pays");
    assert!(claimed(&k, &write), "from a lobby dish coin it claims");
    assert!(!s.lease.is_taken(&coin.coin_id()), "the SSF wallet's coin is not parked");
    s.turn().await;

    let (_, write) = beacon_wrote(s.arm_beacon(145, &node, 0, &empty, unix_now(), 2).await);
    assert_eq!(write.payer, Payer::of_burner(&b), "B pays, as a burner key");
    assert!(claimed(&b, &write), "from a lobby dish coin it claims");
    assert_eq!(s.gifts(0), 2, "each claimed its own lobby coin");
    assert!(!s.lease.is_taken(&coin.coin_id()) && !s.lease.holds_for(Payer::of(&w)), "nothing of the SSF wallet's on the lease");
    s.turn().await;
    assert_eq!(s.chain.record(coin.coin_id()).map(|r| r.2), Some(None), "and its coin is unspent");
    assert!(s.chain.received().iter().all(|sent| !spends_at(sent, our_puzzle_hash(&w))), "no spend at its address was sent");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §13 row 10 and §4.5 (6), on a mock chain of mainnet's
/// own: what a mainnet node's heartbeat holds and hands its beacon's arm.
/// Its keys hold no wallet key, as on every network, and a burner key is
/// every arm's one path.
///
/// The beacon is written from B as a burner key, funded by mainnet's lobby
/// dish and by nothing else. With only a coin at testnet11's lobby dish
/// address on the chain it waits for a coin, asks for no funding, names no
/// key and dates no push: another network's dish is no dish here. Once
/// mainnet's lobby dish holds a ready coin the beacon claims it in its own
/// bundle, signed by B alone for mainnet (the nodes check it against
/// mainnet's genesis), with that dish's fee, under mainnet's hint, and dates its push
/// in mainnet's own folder. A newcomer on mainnet reads it as this node's
/// beacon; under testnet11's hints there is nothing. The SSF wallet's coin
/// is never parked or spent.
///
/// The listing's and the knocks' arms, which the player's LIST ME opens
/// there, have a test of their own
/// (`a_mainnet_listing_and_knock_are_written_from_keys_of_their_own_and_funded_by_mainnets_own_lobby_dish`).
#[tokio::test]
async fn a_mainnet_beacon_is_written_from_b_with_no_wallet_key_and_funded_by_mainnets_own_lobby_dish_alone() {
    use crate::chia_network::ChiaNet::Mainnet;
    let mut s = setup_on(Mainnet).await;
    let (w, node, data) = (wallet(150), iroh::SecretKey::generate(), empty_data_folder());
    crate::chia_network::make_state_dir(Mainnet, &data).unwrap();
    restore(&s.lease, &data.join(Mainnet.path("wallet_lease.json")), &w);

    let keys = PublisherKeys::of(Mainnet, w.clone());
    let key = MoneyKey::new(w.clone()).beacon();
    assert_eq!(Payer::of_burner(keys.beacon()), Payer::of_burner(&key), "B, the keys' own");

    let lobby = FaucetParams::lobby(Mainnet);
    assert_ne!(lobby.puzzle_hash(), FaucetParams::lobby(NET).puzzle_hash(), "each network's lobby dish is its own");
    let mine = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let theirs = ready_dish_of(&s, NET, 10).await;
    let pushed = data.join(Mainnet.path(BEACON_PUSHED_FILE));

    let dry = s.arm_beacon_on(&keys, &node, 0, &data, unix_now(), 1).await;
    assert_eq!(beacon_waited(&dry), Some(BurnerWait::NoCoinReady), "testnet11's lobby coin is no dish coin on mainnet");
    let e = dry.as_ref().err().expect("it waited");
    let line = beacon_failure_line(0, e);
    assert_eq!(line, format!("⛓️ ChiaHub beacon: the era 0 beacon waits: {e:#} (retry in {} min)", HEARTBEAT_RETRY_SECS / 60));
    assert!(!line.contains("funded separately") && !line.contains("faucet"), "{line}");
    names_no_beacon(e, &key);
    assert!(s.chain.received().is_empty() && !s.lease.outgoing_pending(), "nothing sent or parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::None, "a try that only waits dates no push");

    let f = ready_dish_of(&s, Mainnet, 10).await;
    let now = unix_now();
    let (hint, write) = beacon_wrote(s.arm_beacon_on(&keys, &node, 0, &data, now, 3).await);
    assert_eq!(hint, Bytes32::new(chia_lane::derive_beacon_hint(Mainnet, 0)), "era 0's beacon hint on mainnet");
    assert_ne!(hint, Bytes32::new(chia_lane::derive_beacon_hint(NET, 0)), "which is not testnet11's");
    let g = Coin::new(f.coin_id(), key.puzzle_hash(), lobby.gift);
    assert_eq!(write.coins, WriteCoins { parent: g.coin_id(), parked: f.coin_id() }, "g as its parent, mainnet's lobby coin parked");
    assert_eq!(write.payer, Payer::of_burner(&key), "B pays");
    assert_ne!(write.payer, Payer::of(&w), "never the SSF wallet");
    let bundle = s.chain.received().last().cloned().expect("the beacon was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin).collect::<Vec<_>>(), vec![f, g], "two spends: the lobby coin's claim, then g's");
    assert_eq!(s.chain.fee_of(&bundle), lobby.fee, "mainnet's dish pays the farmers");
    assert_eq!(s.gifts(0), 1, "one gift counted");
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(now), "its push is dated in mainnet's own folder");
    assert!(!data.join(BEACON_PUSHED_FILE).exists(), "and nothing at the folder's root, where testnet11's is kept");
    assert!(s.lease.outgoing_pending_for(write.payer) && !s.lease.outgoing_pending_for(Payer::of(&w)), "parked for B, not for the SSF wallet");
    assert!(!s.lease.is_taken(&mine.coin_id()) && !s.lease.is_taken(&theirs.coin_id()));

    let landed = s.chain.farm().await;
    let c0 = Coin::new(g.coin_id(), key.puzzle_hash(), 1);
    let found = read_beacons(Mainnet, &s.carrier, landed, now).await.unwrap();
    assert_eq!(
        found.iter().map(|b| (b.hint, b.item.node_id, b.coin_id, b.confirmed_height)).collect::<Vec<_>>(),
        vec![(hint, node.public(), c0.coin_id(), landed)],
        "read on mainnet as this node's beacon, at B's 1-mojo coin"
    );
    assert!(read_beacons(NET, &s.carrier, landed, now).await.unwrap().is_empty(), "under testnet11's hints there is nothing");
    let mark = BeaconMark::written(0, now, hint, &write, node.public().to_string());
    s.reconcile().await;
    let word = beacon_standing_on(&s.lease, Mainnet, &s.money, &mark).await;
    assert_eq!(word, Some((WriteStanding::Confirmed { height: landed, seen_at: Some(landed) }, false)), "and the mark's own reader confirms it");
    for (coin, what) in [(mine, "the SSF wallet's coin"), (theirs, "testnet11's lobby coin")] {
        assert_eq!(s.chain.record(coin.coin_id()).map(|r| r.2), Some(None), "{what}, unspent");
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.5 (6) and §13 rows 10 and 11, on a mock chain of
/// mainnet's own: what a mainnet station writes while its player's LIST ME
/// is on. Its heartbeat holds keys with no wallet key, and the listing's
/// and the knocks' arms write from burner keys, the one path on every
/// network; whether those arms run at all is the switch's word
/// (`chia_listing`), which the seams below this test do not ask.
///
/// With only a coin at testnet11's lobby dish address on the chain, the
/// listing and the knock each wait for a coin, send nothing and count no
/// gift: another network's dish is no dish here. Once mainnet's lobby dish
/// holds ready coins the listing is written from P(0) and the knock from
/// K(h), keys of the wallet's mainnet root, each claiming a lobby coin of
/// its own in its own bundle, with that dish's fee, under mainnet's hints. The two
/// share no key, gift or dish coin, and neither is the SSF wallet's.
///
/// The crash window (§8.3) is closed there as on a test network. A station
/// that stops before its knock's entry is saved finds the knock on its
/// lease at its next start and files it again, writing no second knock.
/// Its own listing's write is left to the burner's rules; but for a station
/// whose wallet was replaced in the middle of the era, with the lease
/// kept, the listing the old wallet's P(0) wrote is filed again and holds
/// the new wallet's P(0) by the hint rule: one hint never has two payers.
///
/// Once the block lands, a reader on mainnet finds the listing under the
/// contact key and the host opens the knock; under testnet11's hints there
/// is nothing. The SSF wallet's coin is never parked or spent.
#[tokio::test]
async fn a_mainnet_listing_and_knock_are_written_from_keys_of_their_own_and_funded_by_mainnets_own_lobby_dish() {
    use crate::chia_network::ChiaNet::Mainnet;
    let mut s = setup_on(Mainnet).await;
    s.past_the_hold();
    let dir = Dir::new("mainnet-list-me");
    let path = dir.0.join("wallet_lease.json");
    let (w, node) = (wallet(160), iroh::SecretKey::generate());
    restore(&s.lease, &path, &w);

    let keys = PublisherKeys::of(Mainnet, w.clone());
    let root = keys.root();
    assert_eq!(root.net(), Mainnet, "the keys' root is mainnet's");
    let money = keys.money_payer();
    let (req, host_kx) = host_card([0x60; 32]);
    let (p0, k) = (root.presence(&CK, 0), knock_burner(root, Mainnet, &req, &ROOM_KEY, 0));
    let lobby = FaucetParams::lobby(Mainnet);
    let mine = s.chain.fund(our_puzzle_hash(&w), PURSE, None);
    let theirs = ready_dish_of(&s, NET, 10).await;
    let mut rng = StdRng::seed_from_u64(1);

    // Dry: testnet11's lobby coin is no dish coin on mainnet.
    let at = s.later();
    let dry = publish_node_presence_with(&s.lease, &s.fuse, Mainnet, &s.money, at, root, money, &node, &CK, 0, &entries(), unix_now(), &mut rng).await.map(|(_, write)| write);
    assert_eq!(waited(&dry), Some(BurnerWait::NoCoinReady), "the listing waits for a coin in mainnet's lobby dish");
    let (at, gate) = (s.later(), tokio::sync::Mutex::new(()));
    let dry = knock_on_path(&s.lease, &s.fuse, Mainnet, &s.money, move || at, &keys, &node, &gate, || Ok(KnockCarry::default()), &req, &ROOM_KEY, 0, unix_now(), false, &mut rng).await;
    let e = dry.err().expect("the knock waits too");
    assert_eq!(e.downcast_ref::<BurnerWait>(), Some(&BurnerWait::NoCoinReady), "{e:#}");
    assert!(is_typed_wait(&e), "a wait: no knock attempt used");
    assert!(s.chain.received().is_empty() && !s.lease.outgoing_pending(), "nothing sent or parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");

    let dishes: Vec<Coin> = (0..2).map(|_| s.chain.fund(lobby.puzzle_hash(), 10 * PRICE, None)).collect();
    s.chain.farm().await;
    s.chain.farm_blocks(GAP_BLOCKS).await;
    let claimed = |key: &BurnerKey, write: &MemoWrite| {
        dishes.iter().copied().find(|f| write.coins == WriteCoins { parent: Coin::new(f.coin_id(), key.puzzle_hash(), lobby.gift).coin_id(), parked: f.coin_id() })
    };

    // The listing, from P(0).
    let now = unix_now();
    let at = s.later();
    let (hint, listing) = publish_node_presence_with(&s.lease, &s.fuse, Mainnet, &s.money, at, root, money, &node, &CK, 0, &entries(), now, &mut rng).await.expect("the listing goes out");
    assert_eq!(hint, Bytes32::new(chia_lane::derive_ck_hint(Mainnet, &CK, 0)), "era 0's listing hint on mainnet");
    assert_ne!(hint, Bytes32::new(chia_lane::derive_ck_hint(NET, &CK, 0)), "which is not testnet11's");
    assert_eq!(listing.payer, Payer::of_burner(&p0), "P(0) pays");
    assert_ne!(listing.payer, Payer::of(&w), "never the SSF wallet");
    let f_listing = claimed(&p0, &listing).expect("from a mainnet lobby coin it claims: g its parent, the lobby coin parked");
    let bundle = s.chain.received().last().cloned().expect("the listing was sent");
    assert_eq!(bundle.coin_spends.iter().map(|cs| cs.coin.parent_coin_info).collect::<Vec<_>>(), vec![f_listing.parent_coin_info, f_listing.coin_id()], "two spends: the lobby coin's claim, then g's");
    assert_eq!(s.chain.fee_of(&bundle), lobby.fee, "mainnet's dish pays the farmers");

    // The knock, from K(h), by the step the heartbeat's arm takes.
    let (at, gate) = (s.later(), tokio::sync::Mutex::new(()));
    let (knock_hint_now, knock) =
        arm_wrote(knock_on_path(&s.lease, &s.fuse, Mainnet, &s.money, move || at, &keys, &node, &gate, || Ok(KnockCarry::default()), &req, &ROOM_KEY, 0, now, false, &mut rng).await);
    assert_eq!(knock_hint_now, knock_hint(Mainnet, &req, &ROOM_KEY, 0), "the host's inbox hint on mainnet");
    assert_ne!(knock_hint_now, knock_hint(NET, &req, &ROOM_KEY, 0), "which is not testnet11's");
    assert_eq!(knock.payer, Payer::of_burner(&k), "K(h) pays");
    let f_knock = claimed(&k, &knock).expect("from a mainnet lobby coin it claims");
    let bundle = s.chain.received().last().cloned().expect("the knock was sent");
    assert_eq!(s.chain.fee_of(&bundle), lobby.fee);
    assert!(f_knock != f_listing && k.puzzle_hash() != p0.puzzle_hash() && knock.payer != listing.payer, "two burners, two lobby coins");
    assert_eq!(s.gifts(0), 2, "two gifts counted");
    assert!(s.lease.outgoing_pending_for(listing.payer) && s.lease.outgoing_pending_for(knock.payer) && !s.lease.outgoing_pending_for(Payer::of(&w)), "parked for the burners, not for the SSF wallet");
    assert!(!s.lease.is_taken(&mine.coin_id()) && !s.lease.is_taken(&theirs.coin_id()));
    let sent = s.sent();
    assert_eq!(sent.len(), 2, "the listing and the knock");

    // The crash window: stopped before the knock's entry and the listing's
    // mark were saved, and started again with its lease restored.
    s.lease = WalletLease::new();
    restore(&s.lease, &path, &w);
    assert!(s.lease.outgoing_pending_for(knock.payer) && s.lease.outgoing_pending_for(listing.payer), "both spends restored, parked");
    let (at, gate) = (s.later(), tokio::sync::Mutex::new(()));
    let again = knock_on_path(&s.lease, &s.fuse, Mainnet, &s.money, move || at, &keys, &node, &gate, || Ok(KnockCarry::default()), &req, &ROOM_KEY, 0, now, false, &mut rng).await;
    let filed = arm_refiled(&again).expect("the knock the lease still holds is filed again");
    assert_eq!(
        (filed.host.as_str(), filed.era, filed.coin_id, filed.parked, filed.payer),
        (req.host.as_str(), 0, hex::encode(knock.coins.parent.to_bytes()), hex::encode(knock.coins.parked.to_bytes()), Some(knock.payer.hex())),
        "K(h)'s own knock, by its coins and payer"
    );
    assert_eq!(s.sent(), sent, "and no second knock was sent");
    let own = Payer::of_burner(&p0).hex();
    assert_eq!(lost_listing_mark(&s.lease, None, Mainnet, &CK, 0, &money.hex(), |_| own.clone()).await, None, "its own listing's write is left to the burner's rules");
    // The wallet replaced in the middle of the era, the lease kept: the
    // old wallet's P(0) wrote under the hint the new wallet's P(0) would.
    let swapped = PublisherKeys::of(Mainnet, wallet(161));
    let (new_money, new_own) = (swapped.money_payer().hex(), Payer::of_burner(&swapped.root().presence(&CK, 0)).hex());
    assert_ne!(new_own, own, "another wallet, another P(0)");
    let lost = lost_listing_mark(&s.lease, None, Mainnet, &CK, 0, &new_money, |_| new_own.clone()).await.expect("the old wallet's listing, filed again on mainnet too");
    assert_eq!(lost, NodePublishMark::written(0, 1, addrs_signature(&entries()), now, hint, &listing, node.public().to_string()), "the mark its writer would have saved");
    assert_eq!(hint_rule_holds(Some(&lost), 0, &lost.hint, &new_money, Some(new_own.as_str())), Some(PaidBy::Other), "and the hint rule holds the new wallet's P(0) for the era");

    let landed = s.chain.farm().await;
    let found = read_ck(Mainnet, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].record.node_id, node.public().to_string(), "read on mainnet as this node's listing");
    assert_eq!((found[0].coin_id, found[0].confirmed_height, found[0].hint), (burner_coin(&p0, listing.coins.parent).coin_id(), landed, hint), "at P(0)'s 1-mojo coin");
    assert!(read_ck(NET, &s.carrier, &CK, landed, unix_now(), &mut HashMap::new()).await.unwrap().is_empty(), "under testnet11's hint there is nothing");
    let opened = read_inbox(Mainnet, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap();
    assert_eq!(opened.iter().map(|o| o.coin_id).collect::<Vec<_>>(), vec![burner_coin(&k, knock.coins.parent).coin_id()], "the host opens the knock on mainnet");
    assert!(read_inbox(NET, &s.carrier, &host_kx, &req.ck_host, &ROOM_KEY, ROOM, landed, unix_now(), &mut HashMap::new()).await.unwrap().is_empty(), "and nothing under testnet11's");
    for (coin, what) in [(mine, "the SSF wallet's coin"), (theirs, "testnet11's lobby coin")] {
        assert_eq!(s.chain.record(coin.coin_id()).map(|r| r.2), Some(None), "{what}, unspent");
    }
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §13 row 10, the lease off a test network
/// ([`WalletLease::asks_the_peers`]), on a mock chain of mainnet's own. B's
/// first beacon lands, and its next one, with a gift of its own, is one every
/// mempool then drops and forgets.
///
/// A lease that was not told its wallet's payer holds the same spend parked
/// and sends nothing on mainnet, as every lease did before: B would wait on
/// its own spend at every later try until the write ran out. The node's
/// lease, restored as its wallet loads, knows the payer is
/// a burner's: the next try's own reconciliation sends the saved bundle
/// again, as it was built, and the try waits on it
/// (`BurnerWait::Held`). It lands, is read as this node's beacon, and the
/// try after that writes with the next gift.
#[tokio::test]
async fn a_mainnet_beacon_the_mempools_dropped_is_sent_again_by_a_lease_that_knows_its_wallets_payer_and_lands() {
    use crate::chia_network::ChiaNet::Mainnet;
    let mut s = setup_on(Mainnet).await;
    let (w, node, data) = (wallet(153), iroh::SecretKey::generate(), empty_data_folder());
    crate::chia_network::make_state_dir(Mainnet, &data).unwrap();
    restore(&s.lease, &data.join(Mainnet.path("wallet_lease.json")), &w);
    let keys = PublisherKeys::of(Mainnet, w.clone());
    let key = MoneyKey::new(w.clone()).beacon();
    for _ in 0..3 {
        ready_dish_of(&s, Mainnet, 1).await;
    }
    let now = unix_now();
    let (hint, first) = beacon_wrote(s.arm_beacon_on(&keys, &node, 0, &data, now, 1).await);
    s.turn().await;

    let (again, second) = beacon_wrote(s.arm_beacon_on(&keys, &node, 0, &data, now, 2).await);
    assert_eq!((again, second.payer), (hint, Payer::of_burner(&key)), "B's next beacon of the era");
    let f = second.coins.parked;
    assert_ne!(f, first.coins.parked, "with a gift of its own");
    let (_, made, unspent) = s.chain.record(f).expect("the lobby coin it claims");
    assert_eq!(unspent, None);
    let bundle = s.chain.received().last().cloned().expect("the beacon was sent");
    let sent = s.sent();
    s.chain.evict_all();
    s.chain.forget_seen();
    s.chain.farm().await;
    assert!(s.chain.mempool().is_empty());
    assert_eq!(s.chain.record(f).map(|r| r.2), Some(None), "in no mempool, so in no block");

    // A lease not told its wallet's payer: the same spend, parked for B.
    let untold = WalletLease::new();
    park_for(&untold, Payer::of_burner(&key), &bundle, &[(f, made)]);
    let pushes = s.asked(ProtocolMessageTypes::SendTransaction);
    let at = s.later();
    untold.reconcile_at(Mainnet, &s.money, at).await;
    assert_eq!(s.asked(ProtocolMessageTypes::SendTransaction), pushes, "it sends nothing off a test network");
    assert!(s.chain.mempool().is_empty() && untold.is_parked(&f), "so the spend stays parked, and lands in no block");

    // The node's own lease, at the next try.
    let held = s.arm_beacon_on(&keys, &node, 0, &data, now, 3).await;
    assert_eq!(beacon_waited(&held), Some(BurnerWait::Held), "B waits on its own spend");
    assert_eq!(s.chain.mempool(), vec![bundle.name()], "which the try's reconciliation sent again");
    assert_eq!(s.sent(), sent, "the saved bundle, never built again");
    assert!(s.lease.is_parked(&f), "live again, and still parked");

    let landed = s.chain.farm().await;
    let c1 = burner_coin(&key, second.coins.parent);
    let found = read_beacons(Mainnet, &s.carrier, landed, now).await.unwrap();
    assert_eq!(found.iter().map(|b| (b.item.node_id, b.coin_id, b.confirmed_height)).collect::<Vec<_>>(), vec![(node.public(), c1.coin_id(), landed)], "it landed, and is read");
    s.turn().await;
    let (_, next) = beacon_wrote(s.arm_beacon_on(&keys, &node, 0, &data, now, 4).await);
    assert_eq!(next.payer, Payer::of_burner(&key), "and B writes again");
    assert_eq!(s.gifts(0), 3, "three beacons, three gifts");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.5 (7), the beacon's dated push, in the arm's step
/// ([`beacon_on_path`], [`date_beacon_push`]). A try that only waits dates
/// nothing: here a beacon with no lobby coin ready. Where the date cannot
/// be saved, here because a folder lies at the file's path, the write stops
/// before anything is built: it is a failure and no wait, its text names
/// the file and no key, and nothing is sent, claimed, parked or counted.
///
/// A write dates its push at the time the step was given, in a private
/// file. A later write moves the date forward, a try that waits leaves it,
/// and a write dated earlier, as a clock set back gives, never moves it
/// back. A push every peer refused was
/// dated all the same: the date is made before the push, so no beacon
/// leaves undated, and the guard errs on that side.
#[tokio::test]
async fn a_beacons_push_is_dated_only_by_a_try_that_builds_a_bundle_and_a_date_that_cannot_be_saved_sends_nothing() {
    let mut s = setup().await;
    let (key, b, node, data) = (beacon_key(152), beacon_wallet(152), iroh::SecretKey::generate(), empty_data_folder());
    let pushed = data.join(NET.path(BEACON_PUSHED_FILE));
    s.chain.farm().await;
    let t0 = unix_now();

    let dry = s.arm_beacon(152, &node, 0, &data, t0, 1).await;
    assert_eq!(beacon_waited(&dry), Some(BurnerWait::NoCoinReady));
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::None, "a try that only waits dates nothing");

    // The date cannot be saved.
    std::fs::create_dir(&pushed).unwrap();
    let funded = s.chain.fund(our_puzzle_hash(&b), PURSE, None);
    let (dish, _) = ready_dishes(&s, &[1; 4]).await;
    let failed = s.arm_beacon(152, &node, 0, &data, t0, 3).await;
    let e = failed.as_ref().err().expect("the date could not be saved");
    let text = format!("{e:#}");
    assert!(text.contains("this network's beacon_pushed.json could not be saved (") && text.contains("so the beacon was not sent"), "{text}");
    assert!(!is_typed_wait(e), "a failure, not a wait");
    assert!(beacon_took_the_tick(&failed), "the try reached its writer");
    names_no_beacon(e, &key);
    assert!(s.chain.received().is_empty(), "nothing sent");
    assert!(dish.iter().all(|f| !s.lease.is_taken(&f.coin_id())) && !s.lease.is_taken(&funded.coin_id()) && !s.lease.outgoing_pending(), "nothing claimed or parked");
    assert_eq!(s.gifts(0), 0, "no gift counted");
    assert!(pushed.is_dir(), "what lies at the path is left as it is");
    std::fs::remove_dir(&pushed).unwrap();

    // Three writes, each with a gift of its own.
    beacon_wrote(s.arm_beacon(152, &node, 0, &data, t0, 5).await);
    assert_eq!(s.gifts(0), 1);
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(t0), "dated at the time the step was given");
    assert_eq!(file_state(&pushed).0, format!(r#"{{"last_at":{t0}}}"#).into_bytes());
    #[cfg(unix)]
    assert_eq!(file_state(&pushed).1, 0o600, "a private file");
    s.turn().await;
    let t1 = t0 + 100;
    beacon_wrote(s.arm_beacon(152, &node, 0, &data, t1, 6).await);
    assert_eq!(s.gifts(0), 2);
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(t1), "a later write moves it forward");

    let held = s.arm_beacon(152, &node, 0, &data, t1 + 500, 7).await;
    assert_eq!(beacon_waited(&held), Some(BurnerWait::Held));
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(t1), "a try that waits moves no date");

    s.turn().await;
    beacon_wrote(s.arm_beacon(152, &node, 0, &data, t0 - 1000, 8).await);
    assert_eq!(s.gifts(0), 3);
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(t1), "a write dated earlier never moves the date back");

    s.turn().await;
    s.chain.set_full_of(FULL_OF);
    let sent = s.sent();
    let t2 = t1 + 1000;
    let refused = s.arm_beacon(152, &node, 0, &data, t2, 9).await;
    assert!(beacon_refused(&refused).is_some_and(|why| why.contains("INVALID_FEE_LOW_FEE")), "every peer refused it");
    assert_eq!(s.sent().len(), sent.len() + 1, "a bundle was built and offered");
    assert!(s.chain.mempool().is_empty() && !s.lease.outgoing_pending(), "and is in no mempool");
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(t2), "dated all the same, before the push");
    assert!(s.chain.unanswered().is_empty());
}

/// Stage 4 design §4.5 (7) across the two networks in one data folder, by
/// the dated push alone ([`other_beacon`]). A mainnet node's beacon goes
/// out and the node stops before its beacon mark is saved, so the folder
/// holds mainnet's dated push and no mark. A testnet11 node started on the
/// same folder a day later is refused its beacon by the
/// guard's line, which names the dated push: it asks its chain nothing,
/// sends, claims and parks nothing, counts no gift and dates nothing.
/// Fourteen days after mainnet's push testnet11's beacon goes out and dates
/// its own push at the folder's root, leaving mainnet's file as it was.
/// Mainnet's next beacon is then held back in its turn, by testnet11's
/// date, and goes out once that is 14 days old, paid for by the rest its
/// first claim gave back to the lobby dish.
/// Before the push was dated, a beacon whose mark was never saved held
/// nothing back.
#[tokio::test]
async fn a_beacon_pushed_on_one_network_holds_the_other_networks_beacon_back_for_14_days_though_no_mark_of_it_was_saved() {
    use crate::chia_network::ChiaNet::Mainnet;
    let (mut main, mut test) = (setup_on(Mainnet).await, setup().await);
    let (w, node, data) = (wallet(151), iroh::SecretKey::generate(), empty_data_folder());
    crate::chia_network::make_state_dir(Mainnet, &data).unwrap();
    let main_keys = PublisherKeys::of(Mainnet, w.clone());
    let key = MoneyKey::new(w.clone()).beacon();
    let f_main = ready_dish_of(&main, Mainnet, 10).await;
    let (f_test, _) = ready_dish(&test, 10).await;
    let (main_pushed, test_pushed) = (data.join(Mainnet.path(BEACON_PUSHED_FILE)), data.join(NET.path(BEACON_PUSHED_FILE)));
    assert_ne!(main_pushed, test_pushed, "a file for each network");
    let t0 = unix_now();

    let (_, first) = beacon_wrote(main.arm_beacon_on(&main_keys, &node, 0, &data, t0, 1).await);
    let g = Coin::new(f_main.coin_id(), key.puzzle_hash(), FaucetParams::lobby(Mainnet).gift);
    assert_eq!(first.coins, WriteCoins { parent: g.coin_id(), parked: f_main.coin_id() });
    assert_eq!(read_other_beacon(&main_pushed), OtherBeacon::At(t0), "mainnet's push, dated");
    for net in crate::chia_network::ChiaNet::ALL {
        assert!(!data.join(net.path(BEACON_MARK_FILE)).exists(), "no beacon mark was saved on {}", net.name());
    }
    main.turn().await;
    let before = file_state(&main_pushed);

    // The testnet11 node on the same folder, a day later.
    let day = t0 + 86_400;
    let done = test.arm_beacon(151, &node, 0, &data, day, 2).await;
    let line = beacon_guarded(&done).expect("held back by mainnet's dated push");
    assert_eq!(Some(line.clone()), beacon_guard(NET, &main_pushed, OtherBeacon::At(t0), day), "the guard's own line");
    assert!(line.contains(&main_pushed.display().to_string()), "naming the dated push: {line}");
    assert!(!beacon_took_the_tick(&done), "a guarded try does not use the tick");
    assert!(test.asked_nothing(), "its chain was asked nothing");
    assert!(test.chain.received().is_empty(), "nothing sent");
    assert!(!test.lease.is_taken(&f_test.coin_id()) && !test.lease.outgoing_pending(), "nothing claimed or parked");
    assert_eq!(test.gifts(0), 0, "no gift counted");
    assert_eq!(read_other_beacon(&test_pushed), OtherBeacon::None, "a guarded try dates nothing");

    // Fourteen days after mainnet's push, testnet11's beacon goes out.
    let t1 = t0 + BEACON_GUARD_SECS;
    let (_, write) = beacon_wrote(test.arm_beacon(151, &node, 0, &data, t1, 4).await);
    assert_eq!(write.coins, WriteCoins { parent: gift(&beacon_key(151), f_test).coin_id(), parked: f_test.coin_id() });
    assert_eq!(read_other_beacon(&test_pushed), OtherBeacon::At(t1), "dated at the folder's root");
    assert_eq!(file_state(&main_pushed), before, "mainnet's file is read by testnet11's step, never changed");

    // And mainnet's next beacon is held back in its turn.
    let done = main.arm_beacon_on(&main_keys, &node, 0, &data, t1 + 86_400, 5).await;
    let line = beacon_guarded(&done).expect("held back by testnet11's dated push");
    assert_eq!(Some(line), beacon_guard(Mainnet, &test_pushed, OtherBeacon::At(t1), t1 + 86_400));
    assert_eq!(read_other_beacon(&main_pushed), OtherBeacon::At(t0), "and dates nothing");
    let t2 = t1 + BEACON_GUARD_SECS;
    let (_, rewrite) = beacon_wrote(main.arm_beacon_on(&main_keys, &node, 0, &data, t2, 6).await);
    let rest = Coin::new(f_main.coin_id(), f_main.puzzle_hash, 9 * PRICE);
    assert_eq!(rewrite.coins, WriteCoins { parent: gift(&key, rest).coin_id(), parked: rest.coin_id() }, "from the rest of the lobby coin its first claimed");
    assert_eq!(read_other_beacon(&main_pushed), OtherBeacon::At(t2), "its date moved forward");
    assert!(main.chain.unanswered().is_empty() && test.chain.unanswered().is_empty());
}

/// A data folder an older build left (stage 4 design §4.5 (7)): testnet11's
/// beacon mark, written while the clock ran ahead, and no dated push beside
/// it, since that build dated none. The clock has been put right. The next
/// beacon's write replaces the mark, and its try dates the push no earlier
/// than the mark it replaces ([`date_beacon_push_over`]): the later date is
/// on file before the bundle is built, and is still there once the heartbeat
/// has saved the new write's mark over the old one. Mainnet's guard holds
/// by it: 14 days after the new write its beacon is still refused, with the
/// line of a date under 14 days old that names the dated push, and it goes
/// out 14 days after the old mark's date. Dated at the try's own time
/// alone, the later date was on neither file after the write, and mainnet's
/// beacon went out while the beacon the old mark recorded still carried it.
#[tokio::test]
async fn a_mark_dated_ahead_of_the_clock_is_carried_into_the_dated_push_before_the_next_write_replaces_it() {
    use crate::chia_network::ChiaNet::Mainnet;
    let (mut test, mut main) = (setup().await, setup_on(Mainnet).await);
    let (node, data) = (iroh::SecretKey::generate(), empty_data_folder());
    crate::chia_network::make_state_dir(Mainnet, &data).unwrap();
    let main_keys = PublisherKeys::of(Mainnet, wallet(154));
    ready_dish(&test, 10).await;
    ready_dish_of(&main, Mainnet, 10).await;
    let (mark, pushed) = (data.join(NET.path(BEACON_MARK_FILE)), data.join(NET.path(BEACON_PUSHED_FILE)));
    let mark_at = |at: u64| serde_json::to_vec_pretty(&BeaconMark { era: 0, last_at: at, hint: "ab".into(), node_id: Some("n".into()), confirmed: true, ..Default::default() }).unwrap();
    let t0 = unix_now();
    let ahead = t0 + 3 * 86_400;

    // The older build's mark, three days ahead of the clock as it now is.
    std::fs::write(&mark, mark_at(ahead)).unwrap();
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::None, "that build dated no push");

    // testnet11's next beacon, at the clock's time.
    beacon_wrote(test.arm_beacon(154, &node, 0, &data, t0, 1).await);
    assert_eq!(read_other_beacon(&pushed), OtherBeacon::At(ahead), "dated no earlier than the mark the write replaces");
    // The heartbeat saves the new write's mark over the old one.
    std::fs::write(&mark, mark_at(t0)).unwrap();
    assert_eq!(other_beacon(&data, Mainnet), (pushed.clone(), OtherBeacon::At(ahead)), "the later date is still on file");

    // Mainnet's beacon, 14 days after that write: still held back.
    let early = t0 + BEACON_GUARD_SECS;
    let done = main.arm_beacon_on(&main_keys, &node, 0, &data, early, 2).await;
    let line = beacon_guarded(&done).expect("held back by the date the old mark carried");
    assert_eq!(Some(line.clone()), beacon_guard(Mainnet, &pushed, OtherBeacon::At(ahead), early), "the guard's own line");
    assert!(line.contains("is less than 14 days old") && line.contains(&pushed.display().to_string()), "{line}");
    assert!(main.asked_nothing() && main.chain.received().is_empty(), "nothing asked or sent");
    // And out 14 days after the old mark's date.
    beacon_wrote(main.arm_beacon_on(&main_keys, &node, 0, &data, ahead + BEACON_GUARD_SECS, 3).await);
    assert!(main.chain.unanswered().is_empty() && test.chain.unanswered().is_empty());
}
