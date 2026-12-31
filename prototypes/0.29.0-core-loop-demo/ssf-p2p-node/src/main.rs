use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use yrs::{
    encoding::write::Write,
    updates::decoder::Decode,
    updates::encoder::{Encode, Encoder, EncoderV1},
    Doc, StateVector, Transact, Update,
    ReadTxn,
};
use wtransport::{Connection, Endpoint as WtEndpoint, Identity, ServerConfig};
use iroh::{Endpoint as IrohEndpoint, EndpointAddr, PublicKey, RelayMap, RelayUrl, SecretKey};
use iroh::endpoint::presets::Minimal;

/// 🖥️ The crate's `println!`, ahead of every `mod` so it shadows std's in
/// all of them (shell_channel.rs): with the desktop app's channel off it is
/// std's `println!`, the same bytes to stdout; with it on, stdout carries
/// only the channel's frames and every log line goes to stderr instead, so
/// a log line can never tear a frame or reach the app. `eprintln!` is std's.
/// The probe arm only lets a test see which `println!` a module gets.
macro_rules! println {
    (@ssf_shell_channel_probe) => {
        true
    };
    ($($arg:tt)*) => {
        if $crate::shell_channel::started() {
            ::std::eprintln!($($arg)*)
        } else {
            ::std::println!($($arg)*)
        }
    };
}

mod chia_lane;
// 🔒 Owner-only files, and the node's iroh key kept in one: in every build.
mod private_file;
// 🏦 The SSF wallet switch (#335): the SpacePhone Bank turns the node's
// wallet on; decisions here, the route and the hot start below.
mod chia_wallet_switch;
// 🖥️ The desktop app's channel: the spawned node's stdin and stdout, off
// unless the app turns it on; the 24 words go to the app over it.
mod shell_channel;
// ⛓️ The Chia network this node runs on (testnet11 by default): read once,
// and handed to everything that differs between networks.
mod chia_network;
// ⛓️ Chia off on this computer: SSF_NO_CHIA_LANE, read once, or the Chia
// switch in the SpacePhone's Network settings (chia_lane_off.json). Off at
// the start, the lane is built closed and no Chia task or wallet starts;
// turned off in the game, the lane is closed at once.
mod chia_strict;
// 📖 LIST ME (stage 4 of the mainnet transition, design §4.5 (6)): the
// player's switch for this station's Phone Book writes on one Chia network,
// off where the coins are real money until the player turns it on.
mod chia_listing;
// 🔦 The beacon switch (#231 D7): the player's switch for this node's
// welcome-room beacon on one Chia network, in the SpacePhone's Network
// settings. Never turned, it is lit on a test network and off where the
// coins are real money (or held either way by SSF_CHIA_BEACON).
mod chia_beacon_switch;
// 📞 A dial names the computer it means, and any other that hears it keeps
// silent: two computers can share an address (meant_for.rs).
mod meant_for;
// 📞 And it sends nothing where that computer cannot be: at this one's own
// address, or at one that another computer is linked on (not_there.rs).
mod not_there;
// 📞 Whom this computer calls again, and whom it only looks for on the DHT
// (calls.rs).
mod calls;
// 📦 The blob lane (media plan §4 step 1): a member's file as a verified
// BLAKE3 blob, fetched on the local page's FETCH and played from this node.
mod blob_lane;
#[cfg(feature = "torrent")]
mod torrent_lane;
// S‑0 (#231 D1, TODO #13): the chain-access seam and the peer lane behind it.
// Every chain read and push below goes through the seam's trait; the lane
// reaches Chia full-node peers over the light-wallet protocol (no gateway).
#[cfg(feature = "chia-read")]
mod chia_chain;
#[cfg(feature = "chia-read")]
mod chia_peer;
#[cfg(feature = "chia-read")]
mod chia_peer_lane;
// Chain READS (#231 D3: in the default build): per-room caps, the generic hint
// reader and the P1 beat/hold watcher.
#[cfg(feature = "chia-read")]
mod chia_rooms;
// #231 P6a: the node's contact key, contact cards, the address book and the
// inbound-verified ledger — what finds a NODE on chain without a room key.
#[cfg(feature = "chia-read")]
mod chia_contact;
#[cfg(feature = "chia-read")]
mod chia_resolve;
#[cfg(feature = "chia-read")]
mod chia_watch;
// 🛰️ When the welcome room's beacons are read, and in which order the computers
// that lit them are dialed (beacon_reads.rs).
#[cfg(feature = "chia-read")]
mod beacon_reads;
/// #231 P6b: the knock book (knocks sent and read, the rendezvous schedule).
#[cfg(feature = "chia-read")]
mod chia_knock;
// 🚪 The DHT knock (dht_knock.rs): a dial that is not answered at once leaves
// a knock on the Mainline DHT, and the computer it dials opens its router
// toward the knocker. No coin and no chain; it needs a room's key, which the
// node holds in the read build.
#[cfg(feature = "chia-read")]
mod dht_knock;
// 📝 The page's note on the Mainline DHT, for the player's other computers:
// where they were last (dht_note.rs).
mod dht_note;
// 🗒️ A note on the DHT that several computers write together (shared_note.rs),
// and the one that names a room's computers that are online, so that no
// computer has to be its host (room_list.rs).
#[cfg(feature = "chia-read")]
mod shared_note;
#[cfg(feature = "chia-read")]
mod room_list;
// 📌 This computer's public IPv4 as the Mainline DHT's nodes see it (BEP 42
// votes), in place of the IP-echo websites the node asked before.
mod public_v4;
// 🔓 A port on the router, asked for until there is one, and given back as the
// node is stopped (UPnP).
mod port_map;
// The faucet dish's coin (#231 onboarding phase): per-room address, status,
// and — in a publish build — the keyless claim and the give spend.
#[cfg(feature = "chia-read")]
mod chia_faucet;
// Paying another player, and being paid (the clone vat's fee): a payment
// signed before what it is for and sent after it, on a test network only.
#[cfg(feature = "chia-read")]
mod chia_pay;
// Offers on Chia: a trade of test coins and units, signed by one side, that
// anybody may take. On a test network only.
#[cfg(feature = "chia-read")]
mod chia_offer;
// The 100 shares of a company as units on Chia: made, looked up and sent on.
// On a test network only.
#[cfg(feature = "chia-read")]
mod chia_shares;
// 📌 #315: sealed room-board bundles any connected node carries and only the
// room's pass holders read (the ChiaHub seal and hint, reused).
#[cfg(feature = "chia-read")]
mod board_bundles;
// Chain WRITES (`chia-publish`, runtime-gated by the SSF wallet switch,
// chia_wallet_switch.rs): the wallet's 24-word identity,
// spend-to-self publish, craps fairness.
#[cfg(feature = "chia-publish")]
mod chia_wallet;
// 🔒 The wallet's file locked at rest once its words are saved (Windows DPAPI, Mac keychain).
#[cfg(feature = "chia-publish")]
mod chia_at_rest;
#[cfg(feature = "chia-publish")]
mod chia_publish;
// Stage 4 (design §3): the burner keys, off every wallet path, that will pay
// for the lane's writes. PR 9's claim-and-write and its self-test hook call
// them, the listing is written from P(e) (PR 10b), each knock from its own
// K(h) (PR 10c) and the beacon from its key B as a burner key (PR 10d).
#[cfg(feature = "chia-publish")]
mod chia_burner;
#[cfg(feature = "chia-publish")]
mod chia_craps_fair;
// Treasury PR B: canonical contracts codec, golden-vector-matched against the
// browser's src/treasuryTypes.ts. Chain IO for it arrives with PR D's treasury
// module; gated with the publish half of the lane so CI compiles and tests it.
#[cfg(feature = "chia-publish")]
mod treasury_codec;

// 🏠 The house (PR 5 of "Computed casino tables"): the bytes the pages'
// computed-table fold computes, and the owner's node's house job.
mod house;
mod house_bytes;
mod fold_summary;
// 🔒 FAIR ONLY tables (PR 6c, the node's half): who holds a game and which
// checkpoint it stands at, read as every page reads it.
mod house_auth;
// 🔒 The keys of a room's FAIR ONLY records, kept from each update's changes, for the house's walk at the games.
mod house_index;
// 🔒 The owner's switch for whether the house serves the FAIR ONLY games (node slice n-5b-1).
mod fair_only_switch;
// 🧮 The pages' fold run by the node in QuickJS (PR 6b-1): behind a cargo
// feature while it runs in shadow only.
#[cfg(feature = "house-fold")]
mod house_fold;
// The fold's child process (PR 6b-1b): the frames, the worker that holds the
// engine (`ssf-p2p-node --fold-worker`) and the node's watch over it.
#[cfg(feature = "house-fold")]
mod fold_supervisor;
#[cfg(feature = "house-fold")]
mod fold_wire;
#[cfg(feature = "house-fold")]
mod fold_worker;
// What the node keeps of a room's computed tables for the fold (PR 6b-1c-i):
// the checkpoint, the live session and its records, followed as changes.
#[cfg(feature = "house-fold")]
mod house_mirror;
// The mirror's changes sent to the fold worker, and its answers kept (PR 6b-1c-ii).
#[cfg(feature = "house-fold")]
mod fold_feed;
// The node's fold held against the pages' checkpoints, in shadow (PR 6b-1c-iii), and the
// players' keys as the pages pin them, which it folds with.
#[cfg(feature = "house-fold")]
mod fold_pins;
#[cfg(feature = "house-fold")]
mod fold_shadow;
// 🚏 The game's own gate keeper, run by the node: ferries keep to their
// timetable with nobody in the game (ferry_keeper.rs has the rooms,
// `ssf-p2p-node --ferry-worker` the engine). Behind the same feature, which
// brings QuickJS.
#[cfg(all(feature = "house-fold", feature = "chia-read"))]
mod ferry_keeper;
#[cfg(feature = "house-fold")]
mod ferry_worker;

// 🛑 Refuse a v1 Yjs update that every page refuses, on the raw bytes, before
// the node decodes it (yrs 0.27.2 crashes on a non-UTF-8 string, overflows on
// deep Any, OOM-aborts on a huge length — a page's lib0 throws first).
mod ingest_parity;

mod b64 {
    use base64::prelude::*;
    use serde::{de::Error, Deserialize, Deserializer, Serializer};
    pub fn serialize<S: Serializer>(v: &Vec<u8>, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&BASE64_STANDARD.encode(v))
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<u8>, D::Error> {
        BASE64_STANDARD.decode(String::deserialize(d)?).map_err(Error::custom)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SsfEnvelope {
    pub v: u32,
    pub room: String,
    pub kind: String, // tick | awareness | ysync | roomlog | asset | cap | faucet | ping | pong
    pub seq: u32,
    #[serde(with = "b64")]
    pub author: Vec<u8>,
    #[serde(with = "b64")]
    pub payload: Vec<u8>,
    pub sig: Option<String>,
    /// Carrying the sender's Iroh Node ID so peers know how to back-dial
    pub iroh_node_id: Option<String>,
    pub iroh_relay_urls: Option<Vec<String>>,
    pub iroh_direct_addrs: Option<Vec<String>>,
    /// M3: the browser's trust tier for the dial target carried by this envelope
    /// (direct=3 > room=2 > introduced=1 > unvetted=0). Advisory ORDERING only —
    /// the hard node-side gate is sig-Valid; a compromised browser could lie about
    /// tier but only about keys it could already dial. `None` ⇒ unvetted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trust_tier: Option<u8>,
    /// M4: the FULL room roster's dial hints from the bootstrap (was only
    /// memberHints[0]). The node bootstrap-dials every member, so if the primary
    /// host is unreachable another reachable member still bootstraps us — and the
    /// node learns the whole roster instead of one host. `None`/absent on legacy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub iroh_member_hints: Option<Vec<MemberHint>>,
    /// 🤝 C3: this node built the frame from its own copy of the room (a
    /// SyncStep2 answering a peer): see `NodeProof`. Absent on every other
    /// frame, and on frames from nodes before this field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_proof: Option<NodeProof>,
}

impl SsfEnvelope {
    /// 📞 What a call goes by to the computer that this frame of a page's names
    /// first, its room's way in (calls.rs). Without a relay of its own, by those
    /// this node was started with. Its trust is the page's word for it, which only
    /// puts the computers in order; without one it is unvetted.
    fn how_to_the_first(&self, configured_relays: &[String]) -> calls::How {
        calls::How {
            room: self.room.clone(),
            relays: self.iroh_relay_urls.clone().filter(|hints| !hints.is_empty()).unwrap_or_else(|| configured_relays.to_vec()),
            addrs: self.iroh_direct_addrs.clone().unwrap_or_default(),
            tier: self.trust_tier.unwrap_or(TIER_UNVETTED),
        }
    }

    /// 📞 And to another member of the room that it names.
    fn how_to(&self, member: &MemberHint) -> calls::How {
        calls::How {
            room: self.room.clone(),
            relays: member.iroh_relay_urls.clone().unwrap_or_default(),
            addrs: member.iroh_direct_addrs.clone().unwrap_or_default(),
            tier: TIER_ROOM,
        }
    }
}

/// 🤝 C3 (#332 review): a node's signature, with its iroh key, over a stamp
/// and a frame's canonical bytes (`node_state_sign_bytes`), proving the node
/// built that frame for that room and sequence. A visitor's tab counts such
/// a SyncStep2 as the room's own state when the node is one a holder of the
/// room filed as theirs and the copy is not empty (src/roomHolders.ts,
/// src/network/nodeProof.ts), so a room whose owner's game is closed still
/// counts as synced from any computer that holds it.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct NodeProof {
    /// Unix milliseconds when the node signed.
    pub at: u64,
    /// Base64 of the 64-byte ed25519 signature.
    pub sig: String,
}

/// What a node signs for a frame it builds (nodeProof.ts nodeStateSignBytes).
fn node_state_sign_bytes(room: &str, seq: u32, at: u64, payload: &[u8]) -> Vec<u8> {
    let mut bytes = format!("ssf-node-state:v1\n{at}\n").into_bytes();
    bytes.extend_from_slice(&canonical_sign_bytes(1, room, "ysync", seq, payload));
    bytes
}

/// A node's proof for a frame it builds now.
fn node_proof(secret: &SecretKey, room: &str, seq: u32, payload: &[u8]) -> NodeProof {
    let at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let sig = secret.sign(&node_state_sign_bytes(room, seq, at, payload));
    NodeProof { at, sig: base64::Engine::encode(&base64::prelude::BASE64_STANDARD, sig.to_bytes()) }
}

/// The node that proved that it built this frame, if one did. When it signed
/// is left to the page (nodeProof.ts nodeProofSigner).
fn proved_by(frame: &SsfEnvelope) -> Option<PublicKey> {
    let proof = frame.node_proof.as_ref()?;
    let node: PublicKey = frame.iroh_node_id.as_ref()?.parse().ok()?;
    let sig = base64::Engine::decode(&base64::prelude::BASE64_STANDARD, &proof.sig).ok()?;
    let sig = iroh::Signature::from_bytes(&sig.try_into().ok()?);
    let signed = node_state_sign_bytes(&frame.room, frame.seq, proof.at, &frame.payload);
    node.verify(&signed, &sig).is_ok().then_some(node)
}

/// One member's dial hints from the room bootstrap (M4). Field names match the
/// browser's camelCase `memberHints[]` shape so serde maps them directly.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MemberHint {
    #[serde(rename = "irohNodeId")]
    pub iroh_node_id: String,
    #[serde(rename = "irohRelayUrls", default)]
    pub iroh_relay_urls: Option<Vec<String>>,
    #[serde(rename = "irohDirectAddrs", default)]
    pub iroh_direct_addrs: Option<Vec<String>>,
}

// ── Slice 2: verify-before-apply seam (keyed identity) ───────────────────────

/// SSF_REQUIRE_SIG mode. Default `warn`: verify signed envelopes and LOG
/// mismatches but drop nothing (observe-then-enforce; the owner flips to
/// `reject` once the warn metric shows zero false drops). `off` skips checking.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum SigMode {
    Off,
    Warn,
    Reject,
}

static SIG_MODE: std::sync::OnceLock<SigMode> = std::sync::OnceLock::new();

fn sig_mode() -> SigMode {
    *SIG_MODE.get_or_init(|| {
        let m = match std::env::var("SSF_REQUIRE_SIG")
            .unwrap_or_default()
            .to_ascii_lowercase()
            .as_str()
        {
            "off" => SigMode::Off,
            "reject" => SigMode::Reject,
            _ => SigMode::Warn,
        };
        println!("🔒 SSF_REQUIRE_SIG mode: {:?} (Slice 2 verify-before-apply)", m);
        m
    })
}

/// Canonical envelope sign-bytes — MUST byte-match the browser (signBytes.ts):
/// blake3("ssf-env:v1\n{v}\n{room}\n{kind}\n{seq}\n" ‖ payload).
fn canonical_sign_bytes(v: u32, room: &str, kind: &str, seq: u32, payload: &[u8]) -> [u8; 32] {
    let header = format!("ssf-env:v1\n{}\n{}\n{}\n{}\n", v, room, kind, seq);
    let mut buf = Vec::with_capacity(header.len() + payload.len());
    buf.extend_from_slice(header.as_bytes());
    buf.extend_from_slice(payload);
    *blake3::hash(&buf).as_bytes()
}

#[derive(PartialEq, Eq)]
enum SigVerdict {
    Valid,
    Invalid,
    Unsigned,
}

/// Verify an envelope's Ed25519 signature over the canonical bytes. Missing sig,
/// or a non-32-byte / all-zero author (the Phase-1 dummy), is `Unsigned` (legacy,
/// always allowed); a present sig that fails to verify is `Invalid`.
fn verify_envelope_sig(env: &SsfEnvelope) -> SigVerdict {
    let sig_b64 = match &env.sig {
        Some(s) if !s.is_empty() => s,
        _ => return SigVerdict::Unsigned,
    };
    if env.author.len() != 32 || env.author.iter().all(|&b| b == 0) {
        return SigVerdict::Unsigned;
    }
    let pub_arr: [u8; 32] = match env.author.as_slice().try_into() {
        Ok(a) => a,
        Err(_) => return SigVerdict::Invalid,
    };
    let public = match PublicKey::from_bytes(&pub_arr) {
        Ok(p) => p,
        Err(_) => return SigVerdict::Invalid,
    };
    let sig_bytes = match base64::Engine::decode(&base64::prelude::BASE64_STANDARD, sig_b64) {
        Ok(b) => b,
        Err(_) => return SigVerdict::Invalid,
    };
    let sig_arr: [u8; 64] = match sig_bytes.as_slice().try_into() {
        Ok(a) => a,
        Err(_) => return SigVerdict::Invalid,
    };
    let sig = iroh::Signature::from_bytes(&sig_arr);
    let canonical = canonical_sign_bytes(env.v, &env.room, &env.kind, env.seq, &env.payload);
    match public.verify(&canonical, &sig) {
        Ok(()) => SigVerdict::Valid,
        Err(_) => SigVerdict::Invalid,
    }
}

/// Slice 2 gate: true = DROP this envelope (skip relay + merge). Only reject-mode
/// + a present-but-INVALID signature drops; unsigned (legacy) and valid proceed.
/// Logs invalids under warn/reject so the false-drop metric is observable.
fn sig_should_drop(env: &SsfEnvelope, path: &str) -> bool {
    let mode = sig_mode();
    if mode == SigMode::Off {
        return false;
    }
    match verify_envelope_sig(env) {
        SigVerdict::Valid | SigVerdict::Unsigned => false,
        SigVerdict::Invalid => match mode {
            SigMode::Reject => {
                eprintln!(
                    "🔒 reject: DROPPED invalid-sig {} (room {}, seq {}, path {})",
                    env.kind, env.room, env.seq, path
                );
                true
            }
            _ => {
                eprintln!(
                    "🔎 warn: invalid-sig {} would drop (room {}, seq {}, path {})",
                    env.kind, env.room, env.seq, path
                );
                false
            }
        },
    }
}

/// 🧪 Does this node play a player for a test (`SSF_UNLISTED=1`)? A game
/// files its computer among the holders of every room it comes to, the welcome
/// room too, and such a record is a route for thirty days: every computer in
/// the room goes on calling one that a test left behind (2026-12-27). So a
/// node that is started for a drill, beside an installed game or in its place,
/// says so, and is kept off both lists: its page files no record for it (the
/// fingerprint's `unlisted`, src/roomHolders.ts), and it writes itself into no
/// room's list on the DHT (room_list.rs `held_off`). It links, serves and
/// looks at the lists as any other does. Read once: it does not change while
/// the node runs.
pub(crate) fn unlisted() -> bool {
    static UNLISTED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *UNLISTED.get_or_init(|| unlisted_by(std::env::var("SSF_UNLISTED").ok().as_deref()))
}

/// What `SSF_UNLISTED` says: only `1` holds the node off the lists.
fn unlisted_by(raw: Option<&str>) -> bool {
    raw.map(str::trim) == Some("1")
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Fingerprint {
    pub hex: String,
    pub base64: String,
    pub port: u16,
    pub iroh_node_id: String, // expose our Iroh Node ID to the browser client!
    pub iroh_relay_urls: Vec<String>,
    pub iroh_direct_addrs: Vec<String>,
    /// R1 live reachability classification (recomputed per API request):
    /// "port-mapped" | "advertised" | "cgnat" | "local-only" — see
    /// [`classify_reachability`] for exact semantics and the provenance
    /// inference. "advertised" is honest about being UNVERIFIED: we cannot
    /// probe inbound UDP without external infra, so the browser copy carries
    /// the caveat.
    pub reachability: String,
    /// R1: the iroh IPv4 UDP port ACTUALLY bound — after the random-port
    /// fallback when the default pin (44442) was taken. This is the port a
    /// router forward must target, so the UI must show this one, never a
    /// hardcoded default.
    pub iroh_port: u16,
    /// #231 P6b (#272 review round 3): whether this node hands out its contact
    /// card at all (a durable contact key and `SSF_CHIA_SHARE_CARD` not `0`).
    /// The browser keeps the card the node once handed it, so without this a
    /// restart with sharing off would leave the cached card riding in every
    /// private-room pass. Read live per request.
    #[serde(default)]
    pub share_card: bool,
    /// 🧪 This node plays a player for a test ([`unlisted`]): its page files no
    /// record for it among a room's holders, as with the player's switch "List
    /// my computer in the rooms it holds" off. It rides only where that is so.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unlisted: bool,
    /// ⛓️🏦 The node's receive address on its network (`txch1…` on testnet11)
    /// while a wallet is loaded (the publish build with the SSF wallet on), so the SpacePhone's
    /// Bank app can show where to send coins — COPY and a QR code — the way the
    /// faucet dish shows the jar's address. Read live per request from the
    /// wallet the hub holds; absent while no wallet is loaded. The fingerprint
    /// is the loopback API's answer to this machine's own browser: the address
    /// never rides in a pass or a card.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_address: Option<String>,
    /// 📖 Whether this node's latest public addresses are listed in the Phone
    /// Book (its per-node presence record on Chia, #231 P6a): the SpacePhone's
    /// top bar draws a phone book from it, green when the current addresses
    /// are confirmed on chain, grey when an older listing has gone stale.
    /// Mirrored by the presence publisher each tick (chia_publish.rs); absent
    /// while the node does not publish presence (a read-only build, no wallet,
    /// `SSF_CHIA_FINDABLE=0`, no durable contact key). Loopback only, like the
    /// address: it never rides in a pass or a card.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_presence: Option<ChiaPresence>,
    /// 🏦 The SSF wallet switch (chia_wallet_switch.rs): whether this build
    /// can hold a wallet, whether `SSF_CHIA_LANE` holds it off, and whether
    /// it is on, for the Bank app's TURN ON. Read live per request, in every
    /// build; absent only from an older node. Loopback only, like the address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_wallet: Option<chia_wallet_switch::WalletSwitch>,
    /// ⛓️ The Chia network this node runs on (chia_network.rs): its id, its
    /// genesis challenge and where the choice came from. Set once at startup
    /// in a chia-read build; absent without chain reads, and from an older
    /// node, which the page reads as testnet11. Loopback only, like the
    /// address: it never rides in a pass or a card.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_network: Option<chia_network::NetworkView>,
    /// ⛓️ Whether Chia is off on this computer (chia_strict.rs): `off`; while
    /// it is, what turned it off (`source`: `env` for `SSF_NO_CHIA_LANE`,
    /// `setting` for the Chia switch in the SpacePhone's Network settings);
    /// what that switch's file says now (`setting`: `on` or `off`);
    /// `damaged` when the file cannot be read; and `stuck` when it is a
    /// folder, which the switch cannot remove. Read live per request, in
    /// every build; absent only from an older node. Loopback only, like the
    /// address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_lane: Option<chia_strict::LaneView>,
    /// 📖 LIST ME on this node's network (chia_listing.rs): whether its
    /// publisher may write the Phone Book listing and the knocks (`on`),
    /// whether the player turned the switch or the network's default stands
    /// (`chosen`), `held` when `SSF_CHIA_FINDABLE=0` holds the listing off
    /// beside it, `damaged` when its file cannot be read, `dish` when
    /// the lobby dish pays for those writes and the SSF wallet for none, and
    /// `fee`, what that dish pays the farmers for each
    /// (every view this version gives says both, `chia_listing::view_of`).
    /// Read live per
    /// request; absent from a read-only build, which writes nothing, and
    /// from an older node. Loopback only, like the address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_listing: Option<chia_listing::ListingView>,
    /// 🔦 The beacon on this node's network (chia_beacon_switch.rs): whether
    /// it is lit (`on`), whether the player turned the switch (`chosen`),
    /// `held` when `SSF_CHIA_BEACON` in the node's environment decides
    /// instead, `damaged` when its file cannot be read, and while it is lit
    /// and a publisher has looked, what that look found (`status`: the
    /// edition, whether this node was reached from outside in it, whether
    /// it serves the welcome room, and whether this edition's beacon was
    /// sent and read back). Read live per request; absent from a read-only
    /// build, which writes nothing, and from an older node. Loopback only,
    /// like the address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chia_beacon: Option<chia_beacon_switch::BeaconView>,
    /// 📦 This launch's blob-lane capability token (blob_lane.rs): every
    /// `/blob` and `/api/blob/` route asks for it beside an allowed Origin.
    /// Only a page whose origin the API grants can read the answer, and it
    /// changes at every start. Absent while the lane is not running.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blob_cap: Option<String>,
    /// 🧲 This node was built with the `torrent` feature and its blob lane is
    /// running, so the TV's TORRENT tile can hand it a magnet
    /// (torrent_lane.rs). Absent (false) otherwise.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub torrent: bool,
    /// 🏠 This node's house key (house.rs), base64url: the owner's page
    /// delegates it in the room (`hk:<pub>`), and its tables then run Fair
    /// with this node's seed. Absent when the house is off (its state file
    /// unreadable) or the node is older.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub house: Option<String>,
    /// 🧮 What the node's fold of the casino tables it is a house of has done
    /// in shadow (fold_shadow.rs), live on every request. Absent in a build
    /// without the `house-fold` feature, when the house is off, or when the
    /// fold is turned off (`SSF_HOUSE_FOLD=0`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub house_fold: Option<HouseFoldReport>,
    /// 🔒 The FAIR ONLY switch in the SpacePhone's Network settings
    /// (fair_only_switch.rs): whether it is on (`on`), whether the player
    /// turned it (`chosen`), `held` when `SSF_FAIR_ONLY` in the node's
    /// environment decides instead, `damaged` when its file cannot be read,
    /// and `unable` with why the house cannot serve the games now whatever it
    /// says. Read live per request; absent from an older node. Loopback only,
    /// like the address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fair_only: Option<fair_only_switch::FairOnlyView>,
}

/// 🧮 The fold in shadow, as the fingerprint reports it. Defined here, always
/// compiled, because the fingerprint carries it in every build while the fold
/// that fills it exists only with the `house-fold` feature.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HouseFoldReport {
    /// The rule set each house incarnation letter is folded by.
    pub rules: std::collections::BTreeMap<String, String>,
    /// The incarnation letters this node folds: `rd`, and `pq` too while its house serves FAIR ONLY games
    /// (fair_only_switch.rs `advertise`).
    pub letters: String,
    /// 🔒 The rules versions of the FAIR ONLY games it serves at `p` and `q` (house_auth.rs `FAIR_ONLY_RV`), while it
    /// serves them; absent otherwise. A page offers SET FAIR ONLY only where its node names a version it knows.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rv: Vec<String>,
    /// Whether the node attests a trim (writes `hs:`): not in shadow.
    pub attest: bool,
    /// Page checkpoints the fold's nets, closes, commitments and carries
    /// agreed with, and ones they differed from: the mismatches are what a
    /// release has to find zero of before the node writes `hs:` (PR 6b-2).
    pub shadow_agreed: u64,
    pub shadow_mismatches: u64,
    /// Checkpoints not compared: the fold had not got there, or was already past.
    pub shadow_skipped: u64,
    /// Tables sent to the worker from scratch.
    pub cold_folds: u64,
    /// Answers that said a table is dirty.
    pub dirty: u64,
    /// Tables lost to a worker that failed.
    pub lost: u64,
    /// Results and frames given up on.
    pub bad_results: u64,
    pub worker_starts: u64,
    pub worker_restarts: u64,
    pub worker_failures: u64,
    /// Rooms followed now.
    pub rooms: u64,
    /// House tables followed now, and ones left out because the worker holds
    /// only so many (they are followed as others end).
    pub tables: u64,
    pub tables_over: u64,
    /// 🔒 FAIR ONLY games followed now (the ones the house serves), the ones left out for want of the worker's places,
    /// and the ones whose latest answer is the game as the node last read it: what the house's trims of its games will
    /// go by. Nothing is compared with the pages for them.
    #[serde(default)]
    pub games: u64,
    #[serde(default)]
    pub games_over: u64,
    #[serde(default)]
    pub game_answers: u64,
    /// 🔒 The house's trims, sweeps and ends of FAIR ONLY games written, the ones its cross-check refused to sign, and
    /// its checkpoints put back (house.rs `GameCounts`).
    #[serde(default)]
    pub trims: u64,
    #[serde(default)]
    pub sweeps: u64,
    #[serde(default)]
    pub ends: u64,
    #[serde(default)]
    pub cross_check_mismatches: u64,
    #[serde(default)]
    pub row_put_backs: u64,
    /// Why the fold is off (`crashes`: the worker failed too often; `env`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub off: Option<String>,
    /// The last mismatches the comparisons found, and the last comparisons not made, each with the table, the
    /// checkpoint's round and why (a mismatch: the field and both values), the newest last. Kept here because the
    /// desktop app starts the node with no console, so a line printed to stderr reaches nobody there. At most 32 lines
    /// of 512 bytes each.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recent_mismatches: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recent_skips: Vec<String>,
}

/// 📖 The node's Phone Book listing as the browser sees it (`Fingerprint::
/// chia_presence`). Defined here, always compiled, because the fingerprint
/// carries it in every build while the publisher that fills it
/// (chia_publish.rs) exists only with the `chia-publish` feature.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ChiaPresence {
    pub state: ChiaPresenceState,
    /// The current era (edition) by the agreed chain peak, 0 while no peak is
    /// agreed yet.
    pub era: u64,
    /// The era of the listing on record, 0 when there is none. With burner
    /// keys on, it is the era before while this era's listing waits for its
    /// slot or its late-start delay (stage 4 design §4.3, T1 and T2).
    pub listed_era: u64,
    /// Unix seconds of the last write on record, 0 when there is none.
    pub last_at: u64,
    /// The watcher has read the listing on record back from the chain.
    pub confirmed: bool,
    /// The listing on record is in force with the node's current public
    /// address set: this era's, or last era's while
    /// this era's waits for its slot or its late-start delay (stage 4 design
    /// §4.3), its addresses compared then without the inbound flag a new era
    /// clears.
    pub current: bool,
    /// How many public addresses the node would list right now.
    pub public_addrs: u32,
    /// The last publish error, kept until a write succeeds (the unfunded
    /// wallet is the one the Bank app can fix).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// This edition's listing on record, with the live address set, did not
    /// make it into the book, and the hint rule (stage 4 design §8.3) holds
    /// the next write until the next edition: it is outdated, though neither
    /// its edition nor its addresses are. Sent only when true, so every
    /// other readout is the text it always was.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unlanded: bool,
}

/// 📖 The four looks of the phone book icon.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChiaPresenceState {
    /// This era's listing is confirmed on chain with the current addresses,
    /// or last era's confirmed listing while this era's
    /// waits for its slot or its late-start delay; readers read both editions
    /// (stage 4 design §4.3).
    Listed,
    /// This era's listing with the current addresses is out, awaiting the
    /// watcher's confirmation.
    Sent,
    /// A listing exists but is stale: an older era, other addresses, or no
    /// agreed peak to judge it by.
    Outdated,
    /// No listing of ours on record (or the first one failed).
    Unlisted,
}

// ── Mesh tuning (M3/M5.x — see brainstorming/m345-v029-build-plan.md §2) ──────
/// Graft (dial more of the computers it knows) when the live neighbor set
/// drops below this.
pub const D_LOW: usize = 4;
/// A room's neighbors, the ones that what this computer hears is handed on to
/// ([`choose_neighbors`]): so many, and more only where others have no better
/// way to hear it. In a room of up to nine computers that is everybody.
pub const D_HIGH: usize = 8;
/// So many of them are chosen by where their node ids stand on a circle, the
/// others by trust.
pub const D_CIRCLE: usize = 4;
/// A new link is a neighbor until the computer at its other end has said whom
/// it is linked with, for so long at most: versions before v0.59.0 never do.
const SAYS_WITHIN: std::time::Duration = std::time::Duration::from_secs(10);
/// So many links of another computer are kept in mind.
const LINKS_HEARD: usize = 1_024;
/// So many computers are dialed at a time because another one named them
/// ([`meet`]).
const MEET_MOST: usize = 64;
/// A new link is asked for what this computer lacks of the room after so long
/// ([`MemberEntry::due`]): a page that waits for the room asks it right away.
const ASK_AFTER: std::time::Duration = std::time::Duration::from_secs(1);
/// One that has not said by then that it asks by itself is given the room.
const GIVE_AFTER: std::time::Duration = std::time::Duration::from_secs(4);
/// And by then it is given what there is, if the room has not come here. In a
/// chat or a call it never does, and what is said there is all there is.
const GIVE_ANYWAY: std::time::Duration = std::time::Duration::from_secs(10);
/// So many computers of a room are asked at a time for what this one lacks of
/// it, the next ones when they have answered. Each sends all that is lacking,
/// and to somebody who comes into the room that is the whole of it.
const ASKED_AT_ONCE: usize = 2;
/// One that has not answered by then may never do so, and counts no longer.
const ANSWERS_WITHIN: std::time::Duration = std::time::Duration::from_secs(5);
/// For so long after a link came up, a page's question is about that link.
const NEW_FOR: std::time::Duration = std::time::Duration::from_secs(5);
/// Once the links of a room have stood for so long, one is asked again.
const LINKS_STAND: std::time::Duration = std::time::Duration::from_secs(10);
/// And one more every so often, whatever the links do.
const ASK_ONE_EVERY: std::time::Duration = std::time::Duration::from_secs(300);
/// A page that has asked for the room asks again within this time as long as
/// it waits, but not sooner than every two seconds. A question that comes
/// after less than the first of the two is of the same asking: a page asks at
/// every connection that comes up, and two computers that dial each other have
/// two of them.
const PAGE_ASKS_AGAIN: std::ops::Range<std::time::Duration> = std::time::Duration::from_secs(1)..std::time::Duration::from_secs(60);
/// M5.2: initial TTL of a tick and of a call's sound frame (down-counted per
/// hop). Each node hands a frame on once, by its dedup cache ([`TICKS_SEEN`]),
/// so the TTL ends no flood as long as that cache does its work: it only has to
/// be enough for the longest way through a room. On the circle alone
/// ([`on_the_circle`]) that is 16 hops with 289 computers, whoever trusts whom.
pub const TICK_TTL_INIT: u8 = 15;
/// So many ticks and sound frames a node knows again when another copy comes.
/// 289 players who all move, 20 times a second each, make as many in five
/// seconds. In a simulation of that room with 60 to 250 ms a hop, nodes that
/// knew 4,096 of them, those of 0.7 s, handed half of them on a second time.
/// Fewer than a sender has numbers for its ticks (65,536), so that none is
/// taken for the one that had its number before.
const TICKS_SEEN: usize = 32_768;
/// So many reliable envelopes it knows again.
const ENVELOPES_SEEN: usize = 4_096;
/// M5.1: heartbeat cadence + miss count. Prune a silent neighbor after
/// `HEARTBEAT_MISS × HEARTBEAT_INTERVAL` (~15s) — long enough to absorb
/// transient datagram loss before an expensive re-dial.
pub const HEARTBEAT_INTERVAL_SECS: u64 = 5;
pub const HEARTBEAT_MISS: u32 = 3;
/// Node→node heartbeat datagram magic (distinct length + prefix so it can never
/// be confused with a 13/14/22-byte tick or enter the ysync path).
pub const HEARTBEAT_MAGIC: &[u8; 6] = b"ssfhb\0";

/// M3 trust tiers, mirrored from the browser peerStore ordering
/// (direct/friend > room > introduced > unvetted). The node cannot compute
/// trust itself (the web-of-trust lives in the browser), so it receives a tier
/// hint on the dial-bearing envelope and defaults conservatively to unvetted.
pub const TIER_DIRECT: u8 = 3;
pub const TIER_ROOM: u8 = 2;
pub const TIER_INTRODUCED: u8 = 1;
pub const TIER_UNVETTED: u8 = 0;

/// Dial hints for a peer we may (re)dial or advertise via PX.
#[derive(Clone, Default)]
pub struct PeerHints {
    pub relay_urls: Vec<String>,
    pub direct_addrs: Vec<String>,
}

/// A CONNECTED remote peer plus the liveness + trust metadata the mesh needs:
/// M5.1 `last_seen` pruning, M3 `tier` ordering, M5.3 `in_mesh` neighbor-set
/// membership. `conn` is the live iroh connection the old map stored directly.
pub struct MemberEntry {
    pub conn: iroh::endpoint::Connection,
    pub last_seen: std::time::Instant,
    pub tier: u8,
    pub in_mesh: bool,
    /// 🤝 No page has asked the peer for the room's state since it is linked,
    /// or since it was to be asked again ([`ask_one_again`]): one of the next
    /// such questions goes to it, whether it has a place in the neighbor set
    /// or not. It may have what the neighbors lack.
    pub to_ask: bool,
    /// 🤝 This computer has asked the peer for what it lacks by itself
    /// ([`MemberEntry::due`]).
    settled: bool,
    /// When a page here or this computer itself last asked the peer, and
    /// whether it has answered since.
    asked: Option<std::time::Instant>,
    answered: bool,
    /// When a page at the other end, or beyond it, asked for the room's state,
    /// the first of the questions that are of one asking ([`PAGE_ASKS_AGAIN`]).
    page_asked: Option<std::time::Instant>,
    /// The key of a player there whose page waits for an answer of another
    /// player's page, or of a computer that is on the room's record
    /// ([`ask_the_pages`]).
    waits: Option<Vec<u8>>,
    /// The peer asked for the room when it was here, or was given what there is
    /// of it. What other computers answer this one is handed on to it from then
    /// on ([`hand_on_to`]): before, it gets that with the rest.
    has_ours: bool,
    /// 🤝 Whom the peer is linked with in the room and what it has of it, as
    /// it last said ([`Links`]), and what this computer last told it of both.
    says: Option<Links>,
    told: Option<(Vec<u64>, Option<bool>)>,
    since: std::time::Instant,
    pub hints: PeerHints,
    /// #231 P6a: our contact card went out on this connection (once per
    /// connection and room; the maintenance loop sends it in private rooms).
    #[cfg(feature = "chia-read")]
    pub card_sent: bool,
}

impl MemberEntry {
    fn new(conn: iroh::endpoint::Connection, tier: u8, hints: PeerHints) -> Self {
        Self {
            conn,
            last_seen: std::time::Instant::now(),
            tier,
            in_mesh: false,
            to_ask: true,
            settled: false,
            asked: None,
            answered: false,
            page_asked: None,
            waits: None,
            has_ours: false,
            says: None,
            told: None,
            since: std::time::Instant::now(),
            hints,
            #[cfg(feature = "chia-read")]
            card_sent: false,
        }
    }
}

impl MemberEntry {
    /// What to tell the peer: this computer is linked `with` these, and has
    /// this `copy` of the room.
    fn tell(&mut self, with: Vec<u64>, copy: Option<bool>) -> Links {
        static TOLD: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        self.told = Some((with.clone(), copy));
        Links { n: TOLD.fetch_add(1, std::sync::atomic::Ordering::Relaxed), with, heard: self.says.is_some(), copy }
    }

    /// A page at the other end, or beyond it, asks for the room's state. Has it
    /// asked before, and waits still ([`PAGE_ASKS_AGAIN`])?
    fn page_asks(&mut self) -> bool {
        let since = self.page_asked.map(|asked| asked.elapsed());
        if since.is_none_or(|since| since >= PAGE_ASKS_AGAIN.end) {
            self.page_asked = Some(std::time::Instant::now());
        }
        since.is_some_and(|since| PAGE_ASKS_AGAIN.contains(&since))
    }

    /// An answer that will do is here, made by `player`'s page (nobody's: by a
    /// computer that is on the room's record). Does a page at the other end
    /// wait for it? Then it does so no longer. A page does not go by what its
    /// own player's page at another computer says.
    fn waits_for(&mut self, player: &[u8]) -> bool {
        self.waits.take_if(|waits| waits != player).is_some()
    }

    /// Does the peer say that it has the room ([`Links::copy`])?
    fn copy(&self) -> Option<bool> {
        self.says.as_ref()?.copy
    }

    /// The peer is asked now.
    fn ask(&mut self) {
        (self.asked, self.answered) = (Some(std::time::Instant::now()), false);
    }

    /// Is an answer of the peer still to come?
    fn is_to_answer(&self) -> bool {
        !self.answered && self.asked.is_some_and(|at| at.elapsed() < ANSWERS_WITHIN)
    }

    /// What this computer, which has the room or not (`we_have`) and `may_ask`
    /// for what it lacks or not ([`Room::may_ask`]), is to do about the link
    /// now.
    ///
    /// 🤝 Two computers that are linked in a room have the same of it: each
    /// asks the other for what it lacks, once, and hands on from then on what
    /// is new ([`hand_on_to`]). So nobody needs to be told what is in the room
    /// already, whoever comes.
    fn due(&mut self, we_have: bool, may_ask: bool) -> Option<Due> {
        let up = self.since.elapsed();
        let may_ask = may_ask && !self.settled && !self.is_to_answer();
        let give_after = if we_have { GIVE_AFTER } else { GIVE_ANYWAY };
        let due = match self.copy() {
            // As long as the room is not here, one that a page has asked sends
            // all of it already. One that has not got it either is asked too:
            // in a chat nobody ever has more than what is said there.
            Some(has) if may_ask && up >= ASK_AFTER && (has == we_have || has && self.to_ask) => Due::Question,
            // One that asks nobody by itself does not say what it has: a
            // version before v0.59.0, or a computer that no page has been to
            // the room on. It is asked unless a page here has done that, and
            // given the room unless a page there has asked for it.
            None if may_ask && up >= GIVE_AFTER && self.to_ask => Due::Question,
            None if up >= give_after && !self.has_ours => Due::Room,
            _ => return None,
        };
        match due {
            Due::Question => {
                self.ask();
                self.settled = true;
            }
            Due::Room => self.has_ours = true,
        }
        Some(due)
    }
}

/// What a link is owed ([`MemberEntry::due`]).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Due {
    /// A question for what this computer lacks of the room.
    Question,
    /// All that this computer has of it.
    Room,
}

/// A KNOWN peer we are NOT yet connected to (learned from member hints, gossip,
/// or a PX advert) — a trust-ranked graft candidate for M5.3 when the neighbor
/// set falls below `D_LOW`. By its id alone: whoever names a computer has no say
/// in where the packets to it go ([`meet`]).
#[derive(Clone)]
pub struct Candidate {
    pub tier: u8,
    /// M5.3 churn guard (review LOW): don't re-graft a candidate before this
    /// instant. A permanently-unreachable member that gossip keeps re-introducing
    /// (e.g. a CGNAT peer) would otherwise be re-dialed every maintenance cycle.
    pub cooldown_until: Option<std::time::Instant>,
}

/// M5.3 (review MEDIUM): cap known-but-unconnected candidates per room so a peer
/// spraying self-signed roster/px entries can't grow the map without bound
/// (memory DoS). Lowest-tier candidates are evicted first.
pub const CANDIDATE_CAP: usize = 256;
/// M5.3 (review LOW): a failed graft candidate waits this long before re-dial.
pub const GRAFT_COOLDOWN: std::time::Duration = std::time::Duration::from_secs(60);

/// Insert a graft candidate under the bounded cap. An existing key is updated in
/// place; at cap, the weakest-tier candidate is evicted first (never displacing a
/// higher-tier one), and a newcomer that is itself the weakest at cap is dropped.
fn insert_candidate_bounded(room: &mut Room, key: PublicKey, cand: Candidate) {
    if room.candidates.contains_key(&key) {
        room.candidates.insert(key, cand);
        return;
    }
    if room.candidates.len() >= CANDIDATE_CAP {
        if let Some((weak_key, weak_tier)) =
            room.candidates.iter().map(|(k, c)| (*k, c.tier)).min_by_key(|(_, t)| *t)
        {
            if cand.tier < weak_tier {
                return; // newcomer is the weakest at cap — drop it
            }
            room.candidates.remove(&weak_key);
        }
    }
    room.candidates.insert(key, cand);
}

/// 📞 A link that is lost sooner than this did not last. After so many of those in
/// a row this computer rests for as long before it calls by itself again
/// ([`Room::lacks`]), and twice as long after each further one. So a line that
/// comes and goes is called over again soon after it stays. What the looks at a
/// computer's record begin (calls.rs) goes by no such rest.
const LINK_LASTS: std::time::Duration = std::time::Duration::from_secs(2 * 60);
const SHORT_LINKS: u32 = 3;

/// 📞 The links in a room that did not last, by the computer they were with: how
/// many in a row, and when the last one was lost. As a rule one call that nobody
/// answers ends this computer's own calls (calls.rs `answers`), but a computer
/// can take every call and be silent soon after. Two that run with one node key
/// do so: a third has one link for both, which goes to the one that called last,
/// and the other calls again.
#[derive(Default)]
struct ShortLinks(HashMap<PublicKey, (u32, std::time::Instant)>);

impl ShortLinks {
    /// May this computer call `peer` by itself at `now`?
    fn allow_a_call(&self, peer: &PublicKey, now: std::time::Instant) -> bool {
        let Some((in_a_row, last)) = self.0.get(peer) else { return true };
        let rest = in_a_row.checked_sub(SHORT_LINKS).map(|more| LINK_LASTS * (1 << more.min(11)));
        rest.is_none_or(|rest| now.duration_since(*last) >= rest)
    }

    /// The link with `peer` is lost at `now`, which `stood` for so long.
    fn lost(&mut self, peer: PublicKey, stood: std::time::Duration, now: std::time::Instant) {
        if stood >= LINK_LASTS {
            self.0.remove(&peer);
        } else {
            let (in_a_row, last) = self.0.entry(peer).or_insert((0, now));
            (*in_a_row, *last) = (*in_a_row + 1, now);
        }
    }
}

// Global server state
pub struct Room {
    pub doc: Doc,
    pub local_connections: HashMap<SocketAddr, Connection>,
    /// M5.1/M5.3: connected remote peers keyed by node id, each carrying
    /// liveness (`last_seen`), trust (`tier`) and neighbor-set (`in_mesh`) state.
    pub remote_peers: HashMap<PublicKey, MemberEntry>,
    /// M5.3: known-but-unconnected peers, trust-ranked graft candidates.
    pub candidates: HashMap<PublicKey, Candidate>,
    /// M5.4: recently-relayed reliable envelopes, retained to answer IWANT pulls.
    pub retained: RetainStore,
    /// 📞 Whom each page that has the room open named in it with its last word
    /// ([`keep_named`]), and what a call to each goes by. By the page's address.
    named: HashMap<SocketAddr, Vec<(PublicKey, calls::How)>>,
    /// 📞 The links here that did not last, with those that a page wants.
    short_links: ShortLinks,
    /// C2 (room durability): a LOCAL browser participated in this room, so this
    /// node's doc is an authoritative-enough replica to ANSWER relayed SyncStep1s
    /// from remote peers — the room stays alive after the browser closes. A room
    /// this node only ever relayed for (visitor pass-through) stays un-served.
    pub served: bool,
    /// The room itself has come into `doc` ([`the_room_is_in`]).
    pub is_here: bool,
    /// Until when this computer keeps the room open with no page in it
    /// (ferry_keeper.rs).
    kept_until: Option<std::time::Instant>,
    /// When its links last changed, until a neighbor is asked again because of
    /// that, and when one last was ([`ask_one_again`]).
    links_changed: Option<std::time::Instant>,
    asked_one: std::time::Instant,
}

impl Room {
    /// A room nobody is in yet, and that has not come to this node.
    fn new() -> Self {
        Self {
            doc: Doc::new(),
            local_connections: HashMap::new(),
            remote_peers: HashMap::new(),
            candidates: HashMap::new(),
            retained: RetainStore::new(),
            named: HashMap::new(),
            short_links: ShortLinks::default(),
            served: false,
            is_here: false,
            kept_until: None,
            links_changed: None,
            asked_one: std::time::Instant::now(),
        }
    }

    /// Is the room open here: has a page it open, or does this computer keep it
    /// as if one had?
    fn is_open(&self) -> bool {
        !self.local_connections.is_empty() || self.kept_until.is_some_and(|until| std::time::Instant::now() < until)
    }

    /// 📞 Does a page that has the room open want `peer` in it, by its last word
    /// ([`keep_named`])?
    fn wants(&self, peer: &PublicKey) -> bool {
        self.named.values().flatten().any(|(named, _)| named == peer)
    }

    /// 📞 Whom the pages that have the room open want in it, by the last word of
    /// each ([`keep_named`]), and who is not linked in it. Each once, with the
    /// most addresses that one of them named it with.
    fn lacks(&self) -> HashMap<PublicKey, &calls::How> {
        let mut lacks: HashMap<PublicKey, &calls::How> = HashMap::new();
        for (peer, how) in self.named.values().flatten().filter(|(peer, _)| !self.remote_peers.contains_key(peer)) {
            let with = lacks.entry(*peer).or_insert(how);
            if how.addrs.len() > with.addrs.len() {
                *with = how;
            }
        }
        lacks
    }

    /// Has this computer the room, as it says it to others ([`Links::copy`])?
    fn copy(&self) -> Option<bool> {
        self.served.then_some(self.is_here)
    }

    /// Is there a way in that has brought the room itself: this node is linked
    /// to somebody there, and has the room? Two players who were both invited
    /// find each other by the room's list (`room_list.rs`) while they wait for
    /// it, and neither brings the other in.
    #[cfg(feature = "chia-read")]
    fn is_brought(&self) -> bool {
        self.is_here && !self.remote_peers.is_empty()
    }

    /// The room is in `doc` ([`the_room_is_in`]). What anybody was given of it
    /// before ([`GIVE_ANYWAY`]) was not the room yet.
    fn comes_in(&mut self) {
        if !std::mem::replace(&mut self.is_here, true) {
            self.remote_peers.values_mut().for_each(|member| member.has_ours = false);
        }
    }

    /// Is one of the neighbors to be asked again now ([`ask_one_again`])?
    fn asks_one_again(&self) -> bool {
        self.links_changed.is_some_and(|at| at.elapsed() >= LINKS_STAND) || self.asked_one.elapsed() >= ASK_ONE_EVERY
    }

    /// How many more may be asked now for what this computer lacks
    /// ([`ASKED_AT_ONCE`]).
    fn may_ask(&self) -> usize {
        ASKED_AT_ONCE.saturating_sub(self.remote_peers.values().filter(|member| member.is_to_answer()).count())
    }
}

pub struct HubState {
    pub rooms: Mutex<HashMap<String, Room>>,
    pub fingerprint: Mutex<Fingerprint>,
    pub port: u16,
    pub configured_relays: Vec<String>,
    /// Relay dedup (0.18.0 hub-relay): envelopes seen/forwarded recently, keyed by
    /// blake3(origin_node_id ‖ seq ‖ payload). Prevents echo storms once meshes form.
    pub seen_envelopes: Mutex<SeenCache>,
    /// M5.2: SECOND, tick-scoped dedup cache (own keyspace). The tick lane had NO
    /// dedup — it relied on the hop-1 cap alone. Lifting that cap to a TTL flood
    /// (multi-hop) requires this or the mesh echo-storms in any cycle.
    pub tick_seen: Mutex<SeenCache>,
    /// M5.0: the node's own iroh secret key, so the reader loops can node-sign
    /// roster / graft / prune / px / ihave / iwant control envelopes.
    pub secret_key: SecretKey,
    /// In-flight dial single-flight (issue #60): peer keys we are CURRENTLY
    /// dialing. `remote_peers` only records a peer AFTER a dial succeeds, so
    /// during a slow hole-punch every browser envelope carrying the target's
    /// node id would otherwise spawn a fresh dial task — a connection storm.
    /// A key is claimed here before spawning the dial and released when it
    /// resolves (success, exhaustion, or already-linked).
    pub dialing: Mutex<std::collections::HashSet<PublicKey>>,
    /// 📞 The computers that nobody answered for when they were last dialed. The
    /// log has one line for each dial to them from then on, until there is a
    /// link.
    pub unanswered: Mutex<std::collections::HashSet<PublicKey>>,
    /// 📞 Whom this computer calls again once nobody answered, and whose
    /// address record on the DHT it looks at instead (calls.rs).
    pub(crate) calls: calls::Calls,
    /// R1: live reachability posture — written by the auto loop (public_v4.rs)
    /// and the explicit SSF_EXTERNAL_ADDRS parser, read by the fingerprint API.
    pub reach: Arc<ReachState>,
    /// Per-room key + flags the LOCAL browser hands us over the `cap` lane
    /// (public-room = N8 guard, share-card = P6b), so the node can derive the
    /// room's chia lookup hint and open the records read under it. Loopback +
    /// trust-safe (we already hold the plaintext room doc). Read side (#231 D3),
    /// so it is in the default build.
    #[cfg(feature = "chia-read")]
    pub chia_rooms: Mutex<HashMap<String, chia_rooms::ChiaRoomCap>>,
    /// #231 P6a: this node's CONTACT KEY (`contact.key`) — what its per-node
    /// presence is filed under; handed to private-room members as a signed card.
    #[cfg(feature = "chia-read")]
    pub contact_key: [u8; 32],
    /// #231 P6a: `contact.key` could be loaded or written. When it could not,
    /// the key above is for this run only and nothing advertises it: no card
    /// is shared and no per-node presence is published, since both would go
    /// stale at the next start and contradict the node's one-key identity.
    #[cfg(feature = "chia-read")]
    pub contact_key_durable: bool,
    /// #231 P6a: the address book (`peers.json`): the contact and card keys of
    /// the peers that handed us their card, and the rooms we met them in.
    #[cfg(feature = "chia-read")]
    pub peers: Mutex<chia_contact::PeerBook>,
    /// #231 P6a: when this node last ACCEPTED an unsolicited direct inbound
    /// connection, per address family — the measured half of the presence
    /// record's reachability flags. Written by `run_iroh_listener` only.
    #[cfg(feature = "chia-read")]
    pub inbound_verified: Mutex<chia_contact::InboundVerified>,
    /// #231 P6a: peers whose dial ended lately, and when, kept for
    /// [`DIAL_PINHOLE_GRACE`]: the NAT mapping our Initials opened outlives
    /// the dial task, so an inbound connection from one of them inside the
    /// grace is not unsolicited and proves nothing about reachability.
    /// Written and pruned by `release_dial`, read and pruned by `dialed_lately`.
    #[cfg(feature = "chia-read")]
    pub recent_dials: Mutex<HashMap<PublicKey, std::time::Instant>>,
    /// 🌐 The node's own client on the Mainline DHT, for the page's note
    /// (dht_note.rs). `None` with the DHT off (`SSF_NO_DHT=1`), or a client
    /// that could not start.
    pub own_dht: Option<n0_mainline::Dht>,
    /// 🚪 The DHT knock (dht_knock.rs): the node's own DHT client for knocks
    /// and the holder's book of opening holds. `None` with the DHT off
    /// (`SSF_NO_DHT=1`), the knock off (`SSF_DHT_KNOCK=0`), or a client that
    /// could not start: no knock is then sent and none is looked for.
    #[cfg(feature = "chia-read")]
    pub dht_knock: Option<dht_knock::KnockDht>,
    /// 🤝 The player's switch "List my computer in the rooms it holds", for
    /// the rooms' lists on the DHT (room_list.rs).
    #[cfg(feature = "chia-read")]
    pub room_list: room_list::ListSwitch,
    /// #231 P6a: serializes contact-card sends with room-posture changes. The
    /// maintenance loop holds it from reading a room's posture through ONE
    /// send (bounded by `CARD_SEND_TIMEOUT`), card by card; the local browser's
    /// cap lane takes it before a cap is accepted. A cap turning a room public
    /// therefore waits for one send at most, lands between two, and the next
    /// send's check sees it, so no card authorized by a posture since replaced
    /// can leave.
    #[cfg(feature = "chia-read")]
    pub card_gate: tokio::sync::Mutex<()>,
    /// #231 P6a: the chain peak the watcher (or the publisher) read last, with
    /// the time of the read, as one snapshot: the era clock for the inbound
    /// marks and the presence publisher. Both trust it only while it is younger
    /// than `chia_resolve::PEAK_MAX_AGE_SECS`; the publisher otherwise asks the
    /// chain itself before an era-sensitive write, and a mark falls back to
    /// elapsed time, so a stalled watcher never dates anything into an era
    /// that has ended.
    #[cfg(feature = "chia-read")]
    pub chia_peak: Mutex<chia_resolve::ChainPeak>,
    /// #231 P6a: the signed `issued_at` of the newest presence record of OUR
    /// OWN the watcher read back from the chain (0 = none yet). The publisher
    /// marks its write confirmed when this is the write's own issued_at (its
    /// mark's `last_at`); until then the write is pending and retried after a
    /// timeout. An older record re-read inside the cursor overlap confirms nothing.
    #[cfg(feature = "chia-read")]
    pub presence_confirmed_at: std::sync::atomic::AtomicU64,
    /// #231 P6a: the presence publisher is running and findable (raised by the
    /// heartbeat loop at start). While it is, the watcher reads our own
    /// contact key every beat even with no room or peer to read for, since
    /// that read is what confirms a write: without it a landed record would be
    /// re-written at every confirmation timeout until the era's budget is spent.
    #[cfg(feature = "chia-read")]
    pub presence_publishing: std::sync::atomic::AtomicBool,
    /// #231 P6b: the knocks that were asked for, waiting for the publisher
    /// (one spend per tick): queued at the end of a dial that nobody answered,
    /// or by this node's clock after it ([`knock_without_a_call`]), drained by
    /// the heartbeat loop. RAM only: a knock not yet sent is asked for again
    /// anyway.
    #[cfg(feature = "chia-read")]
    pub knock_queue: Mutex<std::collections::VecDeque<chia_knock::KnockRequest>>,
    /// 🚪 The rooms a page said the player waits for, whose knock goes ahead
    /// of this node's other writes, and the knocks asked for while LIST ME or
    /// the publisher was off, queued when LIST ME is on and a page has the
    /// room open (`chia_knock::KnockAsks`). RAM only, like the queue.
    #[cfg(feature = "chia-read")]
    pub knock_asks: Mutex<chia_knock::KnockAsks>,
    /// #231 P6b: the knock queue has a consumer — the heartbeat loop was
    /// spawned (the publish build with the SSF wallet on) — and
    /// the watcher runs (`SSF_CHIA_WATCH` not 0), which judges a sent knock
    /// and dials at its rendezvous (`chia_knock::knocks_available`, #272 review
    /// round 14). Without both a queued knock would never leave, or would
    /// spend a coin its sender never dials on, so rung 6 promises none and
    /// says what a chain knock needs instead (round 11). Raised when the
    /// publisher starts: at startup before any dial runs, or later when the
    /// player turns the SSF wallet on in the Bank (rung 6 reads it per dial).
    #[cfg(feature = "chia-read")]
    pub knock_publishing: std::sync::atomic::AtomicBool,
    /// 📖 LIST ME for the process's network (chia_listing.rs): whether the
    /// publisher may write this station's listing and its knocks there. The
    /// heartbeat asks it at every tick and rung 6 at every dial, so a turn
    /// in the SpacePhone's Network settings holds within the run.
    #[cfg(feature = "chia-publish")]
    pub list_me: chia_listing::ListMe,
    /// 🔦 The beacon switch for the process's network
    /// (chia_beacon_switch.rs): whether the publisher's beacon arm may
    /// write. The heartbeat asks it at every tick, so a turn in the
    /// SpacePhone's Network settings holds within the run.
    #[cfg(feature = "chia-publish")]
    pub beacon: chia_beacon_switch::BeaconSwitch,
    /// 🔦 What the beacon arm's last look found, mirrored here for the
    /// loopback fingerprint (`None` until a lit beacon's first look, and
    /// again once it is put out).
    #[cfg(feature = "chia-publish")]
    pub beacon_status: Mutex<Option<chia_beacon_switch::BeaconStatus>>,
    /// #231 P6b: the knock book (`knocks.json`): knocks we sent (one per host
    /// per era) and knocks read from our inbox, each with the confirmation
    /// height both sides dial by.
    #[cfg(feature = "chia-read")]
    pub knocks: Mutex<chia_knock::KnockBook>,
    /// ⛓️🥣 The wallet key (publish build), loaded at startup when the SSF
    /// wallet switch is on or by the Bank's TURN ON later (`turn_wallet`), so
    /// the faucet dish can TAKE (claim to our address) and GIVE (pay from our
    /// coin) on the local browser's request. `None` while the wallet is off.
    /// It goes from `None` to a key at most once per run, and never back.
    #[cfg(feature = "chia-publish")]
    pub chia_wallet: Mutex<Option<chia_bls::SecretKey>>,
    /// 🏦 What the Bank's BACK UP knows of the loaded key (chia_wallet_switch.rs):
    /// its words' fingerprint, whether they are marked saved, whether this
    /// run's load retired a raw seed, and whether the Bank showed the words
    /// since the node started. Never the words or the entropy. Set with the
    /// key (before it, so no view pairs a loaded key with no meta), and
    /// `None` while the wallet is off.
    #[cfg(feature = "chia-publish")]
    pub wallet_meta: Mutex<Option<chia_wallet_switch::WalletMeta>>,
    /// 🏦 The switch's memory for the fingerprint: whether the Bank's switch is
    /// remembered on, and why the last turn (or the load at startup) failed.
    #[cfg(feature = "chia-publish")]
    pub wallet_switch: Mutex<chia_wallet_switch::SwitchMemo>,
    /// 🏦 One turn of the switch at a time: two taps or two tabs never mint
    /// twice or start two publishers.
    #[cfg(feature = "chia-publish")]
    pub wallet_turn: tokio::sync::Mutex<()>,
    /// 📖 The Phone Book listing state the presence publisher mirrors here
    /// each tick for the loopback fingerprint (`None` until its first tick,
    /// or for good while the node does not publish presence).
    #[cfg(feature = "chia-publish")]
    pub presence_status: Mutex<Option<ChiaPresence>>,
    /// 📦 The blob lane, or None when its store could not be opened (the
    /// node runs on without it; its routes answer 503).
    pub blobs: Option<Arc<blob_lane::BlobLane>>,
    /// 🏠 The house (house.rs), or None when its state file can't be read
    /// (a house that forgot what it revealed could reveal a round twice).
    /// Locked after `rooms`, never before.
    pub house: Option<Mutex<house::House>>,
    /// 🔒 The FAIR ONLY switch (fair_only_switch.rs): whether the house may
    /// serve the FAIR ONLY games at its owner's tables. Read under the house's
    /// lock when the house is told ([`sync_fair_only`]).
    pub fair_only: fair_only_switch::FairOnlySwitch,
    /// 🔒 Whether the house serves them now, as [`sync_fair_only`] last told
    /// it: what the fingerprint says, with no wait on the house's lock.
    pub fair_only_serving: std::sync::atomic::AtomicBool,
    /// 🔒 Whether the fold in shadow said at its last pass that it is off for
    /// good (its report's `off`): set by the pass before it tells the house
    /// ([`fold_shadow_pass`]), and read under the house's lock when the house
    /// is told ([`sync_fair_only`]), so a turn that waited on the lock reads
    /// the fold as the pass before it left it.
    pub fold_down: std::sync::atomic::AtomicBool,
    /// 🧮 The node's fold of the casino tables it is a house of, held against
    /// the pages' checkpoints in shadow (fold_shadow.rs): None without a house,
    /// or turned off (`SSF_HOUSE_FOLD=0`). Ticked by the house's loop only;
    /// locked after `house` is let go, never before.
    #[cfg(feature = "house-fold")]
    pub fold_shadow: Option<Mutex<fold_shadow::FoldShadow<fold_supervisor::ChildLaunch>>>,
    /// 📌 #315: the board-bundle lane: the bundles this node carries for
    /// anyone (`board-bundles/`), what it published, and each peer's budget.
    /// Locked briefly, never across an await, never inside another lock.
    #[cfg(feature = "chia-read")]
    pub board_bundles: Mutex<board_bundles::BoardLane>,
}

/// R1 live reachability posture. The auto public-IP loop (public_v4.rs) writes here as
/// it advertises/withdraws addresses and detects CGNAT; the fingerprint API
/// reads it per request so the browser HUD always shows the CURRENT state.
pub struct ReachState {
    /// Public v4 sockets WE advertised ourselves — via the auto loop (the DHT's vote) or
    /// explicit `SSF_EXTERNAL_ADDRS` entries. Needed to tell "iroh discovered
    /// a public v4 on its own" (QAD) apart from "we merely claimed
    /// one" in [`classify_reachability`].
    pub self_advertised: Mutex<std::collections::HashSet<SocketAddr>>,
    /// The last address the DHT's nodes saw was a CGNAT/private one (100.64.0.0/10
    /// etc.) — a router port-forward cannot produce inbound reachability
    /// there, so the node refuses to advertise (unchanged since 0.22.0) and
    /// now also SURFACES the condition instead of logging console-only.
    pub cgnat_detected: std::sync::atomic::AtomicBool,
    /// 🔓 The port the router passes on to the game's (port_map.rs).
    pub(crate) given: Mutex<Option<port_map::Given>>,
    /// The external addresses the endpoint tells others, each with how many
    /// say that this computer is there: the DHT's vote, the router and
    /// `SSF_EXTERNAL_ADDRS` can name the same one.
    told: Mutex<HashMap<SocketAddr, usize>>,
}

impl ReachState {
    pub fn new() -> Self {
        Self {
            self_advertised: Mutex::new(std::collections::HashSet::new()),
            cgnat_detected: std::sync::atomic::AtomicBool::new(false),
            given: Mutex::new(None),
            told: Mutex::new(HashMap::new()),
        }
    }

    /// One more says that this computer is at `addr`.
    fn count(&self, addr: SocketAddr) {
        *self.told.lock().unwrap().entry(addr).or_insert(0) += 1;
    }

    /// Tell others that this computer is at `addr`.
    pub(crate) async fn tell(&self, endpoint: &IrohEndpoint, addr: SocketAddr) {
        self.count(addr);
        endpoint.add_external_addr(addr).await;
    }

    /// Take that back, unless somebody else said so too.
    pub(crate) async fn take_back(&self, endpoint: &IrohEndpoint, addr: SocketAddr) {
        let gone = {
            let mut told = self.told.lock().unwrap();
            let left = told.remove(&addr).unwrap_or(1) - 1;
            if left > 0 {
                told.insert(addr, left);
            }
            left == 0
        };
        if gone {
            endpoint.remove_external_addr(&addr).await;
        }
    }

    /// Whether whoever dials `addr` reaches another computer of this home, by
    /// the router's word.
    pub(crate) fn leads_elsewhere(&self, addr: SocketAddr) -> bool {
        self.given.lock().unwrap().as_ref().is_some_and(|given| given.leads_elsewhere(addr))
    }

    /// The router passes a port on to this computer now, or none any more.
    pub(crate) async fn reached_by(&self, endpoint: &IrohEndpoint, given: Option<port_map::Given>) {
        let public = |given: &Option<port_map::Given>| given.as_ref().and_then(port_map::Given::public);
        let now = public(&given);
        let before = public(&std::mem::replace(&mut *self.given.lock().unwrap(), given));
        if now == before {
            return;
        }
        if let Some(addr) = now {
            self.tell(endpoint, addr).await;
        }
        if let Some(addr) = before {
            self.take_back(endpoint, addr).await;
        }
    }
}

/// Classifies current reachability for the fingerprint API (R1).
///
/// Priority: cgnat > port-mapped > advertised > local-only.
///
/// "port-mapped" is the router's word: it passes a port of its own on to this
/// computer (port_map.rs, [`ReachState::given`]).
///
/// PROVENANCE INFERENCE (documented per R1): iroh can come upon a public IPv4
/// as well. iroh 1.0.1 tags every direct address internally with its origin
/// (`DirectAddrType::{Local, Qad, Portmapped, Qad4LocalPort, Config}`) but the
/// typed set never crosses the public API — `Endpoint::watch_addr()` maps
/// `DirectAddr` down to bare `SocketAddr`s and the typed `Socket::ip_addrs()`
/// watcher is pub(crate). So we infer: a PUBLIC IPv4 in the live direct-addr
/// set that we did NOT advertise ourselves must have been produced by iroh — an
/// interface of this computer that has it, or a QAD-observed reflexive address
/// (with a relay in `SSF_RELAYS`). Both mean iroh derived/verified a public v4
/// route, so the inference ranks them above our own unverified advert and
/// reports "port-mapped".
pub fn classify_reachability(reach: &ReachState, live_direct_addrs: &[String]) -> String {
    if reach.cgnat_detected.load(std::sync::atomic::Ordering::Relaxed) {
        return "cgnat".to_string();
    }
    let given = reach.given.lock().unwrap().as_ref().and_then(port_map::Given::public);
    let advertised = reach.self_advertised.lock().unwrap().clone();
    for addr_str in live_direct_addrs {
        if let Ok(sock) = addr_str.parse::<SocketAddr>() {
            if let std::net::IpAddr::V4(v4) = sock.ip() {
                if ipv4_is_public(v4) && (given == Some(sock) || !advertised.contains(&sock)) {
                    return "port-mapped".to_string();
                }
            }
        }
    }
    if !advertised.is_empty() {
        return "advertised".to_string();
    }
    "local-only".to_string()
}

/// Bounded recently-seen set for relay loop protection.
pub struct SeenCache {
    set: std::collections::HashSet<[u8; 16]>,
    order: std::collections::VecDeque<[u8; 16]>,
    /// So many keys at most; the oldest makes room for a new one.
    most: usize,
}

impl SeenCache {
    pub fn new(most: usize) -> Self {
        Self { set: std::collections::HashSet::new(), order: std::collections::VecDeque::new(), most }
    }
    /// Returns true if this key is fresh (and records it); false if already seen.
    pub fn check_and_insert(&mut self, key: [u8; 16]) -> bool {
        if self.set.contains(&key) {
            return false;
        }
        self.set.insert(key);
        self.order.push_back(key);
        while self.order.len() > self.most {
            if let Some(old) = self.order.pop_front() {
                self.set.remove(&old);
            }
        }
        true
    }
}

/// Relay-dedup key: origin identity + ROOM + sequence + payload bytes.
///
/// The `room` component is load-bearing (v0.29.6 fix): `hub.seen_envelopes` is
/// ONE cache shared across every room, so a room-blind key let two DIFFERENT
/// rooms' byte-identical frames alias. That is not hypothetical — every YjsSync
/// opens with `SyncStep1 = encodeStateVector(emptyDoc)`, and an empty Y.Doc's
/// state vector is a CONSTANT. A browser running a DM provider (opened at app
/// load) and a room provider (opened on JUMP) emits both openers from the SAME
/// iroh node id at the same starting seq with the same empty-doc payload → an
/// identical `(node,seq,payload)` key. The DM's opener won the slot first, so
/// the room's SyncStep1 hit `check_and_insert()==false` and was dropped BEFORE
/// delivery — the host never answered with the room's SyncStep2 (players /
/// roomInfo / furniture), while the separately-keyed tick lane kept flowing.
/// (A wiped localStorage after a reinstall makes both docs empty → the openers
/// become byte-identical → deterministic collision; persisted non-empty docs
/// had distinct state vectors, which is why the same path synced before.)
///
/// A 0x1f unit separator keeps the two variable-length string fields
/// (origin_node_id, room) from concat-aliasing across the boundary.
fn envelope_seen_key(origin_node_id: &str, room: &str, seq: u32, payload: &[u8]) -> [u8; 16] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(origin_node_id.as_bytes());
    hasher.update(&[0x1f]);
    hasher.update(room.as_bytes());
    hasher.update(&[0x1f]);
    hasher.update(&seq.to_le_bytes());
    hasher.update(payload);
    let hash = hasher.finalize();
    let mut key = [0u8; 16];
    key.copy_from_slice(&hash.as_bytes()[..16]);
    key
}

/// M5.2 tick-dedup key: blake3(origin_lane_id[8B] ‖ full 13B tick)[..16]. The
/// FULL tick payload is folded in (not just the u16 seq) so a wrapped seq —
/// which recurs every 65536/20 ≈ 54.6 min per sender — can never alias a fresh
/// tick and false-drop it. This is the loop-kill for the multi-hop tick flood.
fn tick_seen_key(origin_lane_id: &[u8; 8], tick: &[u8]) -> [u8; 16] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(origin_lane_id);
    hasher.update(tick);
    let mut key = [0u8; 16];
    key.copy_from_slice(&hasher.finalize().as_bytes()[..16]);
    key
}

/// M5.4 cap: retained envelopes per room. Covers rate×fanout×diameter for IWANT
/// service; per-room (not the shared dedup cache) so a busy room can't evict its
/// own recent ids.
pub const ENVELOPE_RETAIN_CAP: usize = 2048;

/// M5.4 message id: blake3(author ‖ seq ‖ payload)[..16]. NOT (origin_node_id,
/// seq): sibling tabs share a node id with independent seq counters, so that
/// would alias distinct payloads. Keying on author + payload is collision-safe.
pub type MsgId = [u8; 16];

fn envelope_msg_id(author: &[u8], seq: u32, payload: &[u8]) -> MsgId {
    let mut hasher = blake3::Hasher::new();
    hasher.update(author);
    hasher.update(&seq.to_le_bytes());
    hasher.update(payload);
    let mut id = [0u8; 16];
    id.copy_from_slice(&hasher.finalize().as_bytes()[..16]);
    id
}

/// M5.4: a bounded per-room LRU of recently-relayed reliable envelopes so a peer
/// that missed one (a dropped frame) can pull it via IWANT instead of forcing a
/// re-flood. Stores full serialized envelopes — the `SeenCache` holds only 16B
/// hashes and cannot serve a pull.
pub struct RetainStore {
    map: HashMap<MsgId, Vec<u8>>,
    order: std::collections::VecDeque<MsgId>,
}

impl RetainStore {
    pub fn new() -> Self {
        Self { map: HashMap::new(), order: std::collections::VecDeque::new() }
    }
    pub fn put(&mut self, id: MsgId, bytes: Vec<u8>) {
        if self.map.contains_key(&id) {
            return;
        }
        self.map.insert(id, bytes);
        self.order.push_back(id);
        while self.order.len() > ENVELOPE_RETAIN_CAP {
            if let Some(old) = self.order.pop_front() {
                self.map.remove(&old);
            }
        }
    }
    pub fn get(&self, id: &MsgId) -> Option<Vec<u8>> {
        self.map.get(id).cloned()
    }
    /// The `n` most-recently-retained ids, newest first (for an IHAVE advert).
    pub fn recent_ids(&self, n: usize) -> Vec<MsgId> {
        self.order.iter().rev().take(n).cloned().collect()
    }
}

/// 8-byte tick-lane sender id (0.23.0 wire, issue #22): blake3 over the given
/// identity parts, truncated. Tags every movement tick the node delivers so
/// browsers can key remote players by real sender instead of fabricating ids.
fn tick_lane_id(parts: &[&[u8]]) -> [u8; 8] {
    let mut hasher = blake3::Hasher::new();
    for part in parts {
        hasher.update(part);
    }
    let mut id = [0u8; 8];
    id.copy_from_slice(&hasher.finalize().as_bytes()[..8]);
    id
}

// ── 📞 The media lane (calls, 2026-12) ───────────────────────────────────────
//
// A call's sound frames, sealed in the page (callCore.ts sealVoice) and
// handed on here content-blind, the way a movement tick is: from a tab to
// the room's other tabs as [8B sender lane][frame], and to the room's linked
// nodes as [MEDIA_MESH_BYTE][TTL][8B sender lane][frame], deduplicated and
// down-counted like a tick. Its lengths (16.. from a tab, 26.. between nodes)
// never meet a tick's (13, 14, 22), a ping's or a heartbeat's (6).
// SSF_MEDIA_LANE=0 turns it off.

/// First byte of a media frame from a tab.
pub const MEDIA_FIRST_BYTE: u8 = 0xE7;
/// First byte of a media frame between nodes.
pub const MEDIA_MESH_BYTE: u8 = 0xE8;
/// A media frame's smallest and largest size, as a tab sends it.
pub const MEDIA_MIN: usize = 16;
pub const MEDIA_MAX: usize = 1000;

/// Whether the media lane is on (`SSF_MEDIA_LANE=0` turns it off).
fn media_lane_on() -> bool {
    std::env::var("SSF_MEDIA_LANE").ok().as_deref() != Some("0")
}

/// A tab's datagram is a media frame.
pub fn is_tab_media(d: &[u8]) -> bool {
    d.len() >= MEDIA_MIN && d.len() <= MEDIA_MAX && d[0] == MEDIA_FIRST_BYTE
}

/// A media frame as it goes to a linked node.
pub fn mesh_media(ttl: u8, lane: &[u8; 8], frame: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(2 + 8 + frame.len());
    out.push(MEDIA_MESH_BYTE);
    out.push(ttl);
    out.extend_from_slice(lane);
    out.extend_from_slice(frame);
    out
}

/// A media frame from a linked node: (TTL, sender lane, frame), or None.
pub fn parse_mesh_media(d: &[u8]) -> Option<(u8, [u8; 8], &[u8])> {
    if d.len() < 10 + MEDIA_MIN || d.len() > 10 + MEDIA_MAX || d[0] != MEDIA_MESH_BYTE {
        return None;
    }
    let frame = &d[10..];
    if frame[0] != MEDIA_FIRST_BYTE {
        return None;
    }
    let lane: [u8; 8] = d[2..10].try_into().ok()?;
    Some((d[1], lane, frame))
}

/// A media frame as a tab receives it: [8B sender lane][frame].
pub fn tab_media(lane: &[u8; 8], frame: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + frame.len());
    out.extend_from_slice(lane);
    out.extend_from_slice(frame);
    out
}

#[cfg(test)]
mod media_lane_tests {
    use super::*;

    #[test]
    fn a_tab_media_frame_is_told_apart_from_ticks_and_pings() {
        let mut f = vec![MEDIA_FIRST_BYTE; 40];
        assert!(is_tab_media(&f));
        f[0] = 0x01;
        assert!(!is_tab_media(&f));
        assert!(!is_tab_media(&[MEDIA_FIRST_BYTE; 13]));
        assert!(!is_tab_media(b"ping"));
        assert!(!is_tab_media(&vec![MEDIA_FIRST_BYTE; MEDIA_MAX + 1]));
        assert!(is_tab_media(&vec![MEDIA_FIRST_BYTE; MEDIA_MAX]));
    }

    #[test]
    fn a_media_frame_crosses_between_nodes_whole() {
        let lane = [1u8, 2, 3, 4, 5, 6, 7, 8];
        let frame: Vec<u8> = std::iter::once(MEDIA_FIRST_BYTE).chain(1..60u8).collect();
        let wire = mesh_media(TICK_TTL_INIT, &lane, &frame);
        // Never a tick's, a legacy tick's or a heartbeat's length.
        assert!(![13usize, 14, 22, HEARTBEAT_MAGIC.len()].contains(&wire.len()));
        let (ttl, l, f) = parse_mesh_media(&wire).unwrap();
        assert_eq!((ttl, l, f), (TICK_TTL_INIT, lane, &frame[..]));
        assert_eq!(tab_media(&lane, &frame).len(), 8 + frame.len());
        // A tick-shaped datagram, or a frame without its first byte, is not media.
        assert!(parse_mesh_media(&[0u8; 22]).is_none());
        let mut bad = wire.clone();
        bad[10] = 0;
        assert!(parse_mesh_media(&bad).is_none());
    }
}

pub type SharedHub = Arc<HubState>;

pub fn compute_fingerprint(
    identity: &Identity,
    port: u16,
    iroh_node_id: &str,
    iroh_relay_urls: Vec<String>,
    iroh_direct_addrs: Vec<String>,
    reachability: String,
    iroh_port: u16,
) -> Result<Fingerprint> {
    let chain = identity.certificate_chain();
    let certs = chain.as_slice();
    if certs.is_empty() {
        return Err(anyhow!("No certs in chain"));
    }
    let digest = certs[0].hash();
    let result: &[u8; 32] = digest.as_ref();
    let hex = hex::encode(result);
    let base64 = base64::Engine::encode(&base64::prelude::BASE64_STANDARD, result);
    Ok(Fingerprint {
        hex,
        base64,
        port,
        iroh_node_id: iroh_node_id.to_string(),
        iroh_relay_urls,
        iroh_direct_addrs,
        reachability,
        iroh_port,
        share_card: false,
        unlisted: unlisted(),
        chia_address: None,
        chia_presence: None,
        chia_wallet: None,
        // Read once: the network does not change while the node runs.
        #[cfg(feature = "chia-read")]
        chia_network: Some(chia_network::view()),
        #[cfg(not(feature = "chia-read"))]
        chia_network: None,
        chia_lane: None,
        chia_listing: None,
        chia_beacon: None,
        blob_cap: None,
        torrent: false,
        house: None,
        house_fold: None,
        fair_only: None,
    })
}

#[cfg(test)]
mod node_proof_tests {
    use super::*;

    #[test]
    fn a_node_proof_signs_the_tabs_bytes() {
        // src/network/nodeProof.test.ts pins the same bytes.
        let bytes = node_state_sign_bytes("room-a", 7, 1234, &[0, 1]);
        assert_eq!(
            hex::encode(&bytes),
            "7373662d6e6f64652d73746174653a76310a313233340a792e371c081e586fe3427f6b24296df18572cec235d7e93d744ad676fa4c423f"
        );
    }

    #[test]
    fn a_node_proof_verifies_under_the_node_id_and_only_for_its_frame() {
        let sk = SecretKey::from_bytes(&[3; 32]);
        let proof = node_proof(&sk, "room-a", 9, b"payload");
        let sig = base64::Engine::decode(&base64::prelude::BASE64_STANDARD, &proof.sig).unwrap();
        let sig = iroh::Signature::from_bytes(<&[u8; 64]>::try_from(sig.as_slice()).unwrap());
        let node: PublicKey = sk.public().to_string().parse().unwrap();
        assert!(node.verify(&node_state_sign_bytes("room-a", 9, proof.at, b"payload"), &sig).is_ok());
        assert!(node.verify(&node_state_sign_bytes("room-a", 10, proof.at, b"payload"), &sig).is_err());
        assert!(node.verify(&node_state_sign_bytes("room-b", 9, proof.at, b"payload"), &sig).is_err());
        // Only proved frames carry the field; others serialize as before.
        let env = SsfEnvelope {
            v: 1,
            room: "room-a".into(),
            kind: "ysync".into(),
            seq: 9,
            author: vec![],
            payload: b"payload".to_vec(),
            sig: None,
            iroh_node_id: None,
            iroh_relay_urls: None,
            iroh_direct_addrs: None,
            trust_tier: None,
            iroh_member_hints: None,
            node_proof: None,
        };
        assert!(!serde_json::to_string(&env).unwrap().contains("node_proof"));
        let proved = SsfEnvelope { node_proof: Some(proof), ..env };
        let back: SsfEnvelope = serde_json::from_str(&serde_json::to_string(&proved).unwrap()).unwrap();
        assert!(back.node_proof.is_some());

        // Whom it names is the one that proved it, or nobody has.
        let names = |by: Option<&PublicKey>, seq| SsfEnvelope { iroh_node_id: by.map(PublicKey::to_string), seq, ..back.clone() };
        assert_eq!(proved_by(&names(Some(&node), 9)), Some(node));
        let another = SecretKey::from_bytes(&[4; 32]).public();
        let unproved = SsfEnvelope { node_proof: None, ..names(Some(&node), 9) };
        assert_eq!([names(Some(&another), 9), names(Some(&node), 10), names(None, 9), unproved].map(|frame| proved_by(&frame)), [None; 4]);
    }
}

/// 🖥️ The UDP port a node's own pages reach it on (its WebTransport server).
/// The page reads it from the fingerprint, so nothing else names it.
const DEFAULT_WT_PORT: u16 = 4443;

/// The page port for this run: [`DEFAULT_WT_PORT`], or the one `SSF_WT_PORT`
/// names (1 to 65535). The port is fixed so that it can go into the
/// fingerprint before the server is bound, which is why a second node on one
/// computer (a developer's, or a drill beside an installed game) cannot share
/// the default and names another here. It is the standalone node's setting:
/// the desktop app looks at the default port to tell whether a node already
/// runs (`acquire_p2p_node` in src-tauri) and removes the variable for the
/// node it starts. A value that is no port leaves the default and comes
/// back with a warning to print.
fn wt_port_of(raw: Option<&str>) -> (u16, Option<String>) {
    let Some(raw) = raw.map(str::trim).filter(|r| !r.is_empty()) else {
        return (DEFAULT_WT_PORT, None);
    };
    match raw.parse::<u16>() {
        Ok(port) if port != 0 => (port, None),
        _ => (DEFAULT_WT_PORT, Some(format!("⚠️ Invalid SSF_WT_PORT '{raw}' (want 1-65535); using the default {DEFAULT_WT_PORT}"))),
    }
}

/// What a start says when the page port cannot be bound: which port, and the
/// way out when another node already holds it.
fn wt_bind_failure(port: u16) -> String {
    format!(
        "Failed to bind the page's WebTransport server on UDP {port}. If another Star Station node is running on this computer, stop it, or start this one with SSF_WT_PORT set to a free port"
    )
}

#[cfg(test)]
mod wt_port_tests {
    use super::{wt_bind_failure, wt_port_of, DEFAULT_WT_PORT};

    /// The page port is 4443 unless `SSF_WT_PORT` names a real port; a value
    /// that is no port keeps the default and says so.
    #[test]
    fn the_page_port_is_the_default_unless_ssf_wt_port_names_a_port() {
        assert_eq!(DEFAULT_WT_PORT, 4443);
        for unset in [None, Some(""), Some("   ")] {
            assert_eq!(wt_port_of(unset), (4443, None), "{unset:?}");
        }
        assert_eq!(wt_port_of(Some("4444")), (4444, None));
        assert_eq!(wt_port_of(Some(" 65535 ")), (65535, None));
        for bad in ["0", "65536", "-1", "44x", "four"] {
            let (port, warning) = wt_port_of(Some(bad));
            assert_eq!(port, 4443, "{bad}");
            let warning = warning.unwrap_or_else(|| panic!("{bad}: no warning"));
            assert!(warning.contains(&format!("'{bad}'")) && warning.contains("SSF_WT_PORT") && warning.contains("4443"), "{warning}");
        }
    }

    /// A start that cannot bind the page port names the port and both ways
    /// out, since the usual cause is a node already running.
    #[test]
    fn a_page_port_that_cannot_be_bound_names_the_port_and_the_way_out() {
        let words = wt_bind_failure(4443);
        assert!(words.contains("UDP 4443") && words.contains("SSF_WT_PORT") && words.contains("stop it"), "{words}");
        assert!(wt_bind_failure(4500).contains("UDP 4500"));
    }
}

#[cfg(test)]
mod fingerprint_json_tests {
    use super::Fingerprint;

    fn fp() -> Fingerprint {
        Fingerprint {
            hex: "00".repeat(32),
            base64: "A".repeat(43) + "=",
            port: 4443,
            iroh_node_id: String::new(),
            iroh_relay_urls: vec![],
            iroh_direct_addrs: vec![],
            reachability: "local-only".into(),
            iroh_port: 44442,
            share_card: false,
            unlisted: false,
            chia_address: None,
            chia_presence: None,
            chia_wallet: None,
            chia_network: None,
            chia_lane: None,
            chia_listing: None,
            chia_beacon: None,
            blob_cap: None,
            torrent: false,
            house: None,
            house_fold: None,
            fair_only: None,
        }
    }

    /// 🧪 A node that plays a player for a test says so, and only such a one:
    /// the page files no record for it among a room's holders.
    #[test]
    fn a_tests_node_says_that_it_is_listed_nowhere() {
        let plain = serde_json::to_string(&fp()).unwrap();
        assert!(!plain.contains("unlisted"), "{plain}");
        let json = serde_json::to_string(&Fingerprint { unlisted: true, ..fp() }).unwrap();
        assert!(json.contains("\"unlisted\":true"), "{json}");
        let back: Fingerprint = serde_json::from_str(&plain).unwrap();
        assert!(!back.unlisted, "an answer without it is a player's node");
        assert_eq!([None, Some(""), Some("0"), Some("true"), Some("1"), Some(" 1 ")].map(super::unlisted_by), [false, false, false, false, true, true]);
    }

    /// 🏦 The Bank app reads the address from the fingerprint: it rides only
    /// while a wallet is loaded, and an answer without it (a read-only node, an
    /// older one) parses back with none rather than an empty string.
    #[test]
    fn the_receive_address_rides_in_the_fingerprint_only_while_a_wallet_is_loaded() {
        let none = serde_json::to_string(&fp()).unwrap();
        assert!(!none.contains("chia_address"), "{none}");
        let mut some = fp();
        some.chia_address = Some("txch1qq".into());
        let json = serde_json::to_string(&some).unwrap();
        assert!(json.contains("\"chia_address\":\"txch1qq\""), "{json}");
        let back: Fingerprint = serde_json::from_str(&none).unwrap();
        assert_eq!(back.chia_address, None);
        let back: Fingerprint = serde_json::from_str(&json).unwrap();
        assert_eq!(back.chia_address.as_deref(), Some("txch1qq"));
    }

    /// ⛓️ The page learns from the fingerprint whether Chia is off on this
    /// computer, why, and what the in-game switch says; an answer from an
    /// older node, without the field, parses back with none.
    #[test]
    fn the_fingerprint_says_whether_chia_is_off_and_why() {
        use crate::chia_strict::{off_source_of, view_of, Saved};
        let mut off = fp();
        off.chia_lane = Some(view_of(off_source_of(true, false), &Saved::On));
        let json = serde_json::to_string(&off).unwrap();
        assert!(json.contains(r#""chia_lane":{"off":true,"source":"env","setting":"on"}"#), "{json}");
        let mut on = fp();
        on.chia_lane = Some(view_of(off_source_of(false, false), &Saved::On));
        let json = serde_json::to_string(&on).unwrap();
        assert!(json.contains(r#""chia_lane":{"off":false,"setting":"on"}"#), "{json}");
        let mut setting = fp();
        setting.chia_lane = Some(view_of(off_source_of(false, true), &Saved::Off));
        let json = serde_json::to_string(&setting).unwrap();
        assert!(json.contains(r#""chia_lane":{"off":true,"source":"setting","setting":"off"}"#), "{json}");
        let older = serde_json::to_string(&fp()).unwrap();
        assert!(!older.contains("chia_lane"), "{older}");
        assert_eq!(serde_json::from_str::<Fingerprint>(&older).unwrap().chia_lane, None);
        let back: Fingerprint = serde_json::from_str(&serde_json::to_string(&off).unwrap()).unwrap();
        assert_eq!(back.chia_lane, off.chia_lane);
    }

    /// 🏦 The SSF wallet switch rides with the 24-word flags the Bank reads
    /// (in the order its parser lists them), and the fingerprint never
    /// carries the words, the entropy or the key fingerprint.
    #[test]
    fn the_wallet_switch_rides_with_its_words_flags_and_never_the_words() {
        use crate::chia_wallet_switch::{view, Backup, EnvSwitch, KeyFacts, SwitchMemo, WalletSwitch};
        let memo = SwitchMemo { remembered: true, error: None, auto: false };
        let cases = [
            (
                view(true, EnvSwitch::Unset, true, &memo, &KeyFacts { mnemonic: true, backed_up: true, ..KeyFacts::default() }, Backup::Page),
                r#""chia_wallet":{"state":"on","stays":true,"mnemonic":true,"backed_up":true,"at_rest":"none","backup":"page"}"#,
            ),
            (
                view(true, EnvSwitch::Unset, true, &memo, &KeyFacts { mnemonic: true, reminted: true, ..KeyFacts::default() }, Backup::Page),
                r#""chia_wallet":{"state":"on","stays":true,"mnemonic":true,"reminted":true,"at_rest":"none","backup":"page"}"#,
            ),
            (
                view(
                    true,
                    EnvSwitch::Unset,
                    true,
                    &memo,
                    &KeyFacts { mnemonic: true, backed_up: true, at_rest: crate::chia_wallet_switch::AtRest::Dpapi, rewrapped: true, ..KeyFacts::default() },
                    Backup::Page,
                ),
                r#""chia_wallet":{"state":"on","stays":true,"mnemonic":true,"backed_up":true,"at_rest":"dpapi","rewrapped":true,"backup":"page"}"#,
            ),
            (
                // 🆕 A wallet the node turned on by itself says so (`auto`).
                view(true, EnvSwitch::Unset, true, &SwitchMemo { auto: true, ..memo.clone() }, &KeyFacts { mnemonic: true, ..KeyFacts::default() }, Backup::Page),
                r#""chia_wallet":{"state":"on","stays":true,"auto":true,"mnemonic":true,"at_rest":"none","backup":"page"}"#,
            ),
            (
                view(true, EnvSwitch::Unset, false, &SwitchMemo::default(), &KeyFacts { legacy_on_disk: true, ..KeyFacts::default() }, Backup::Page),
                r#""chia_wallet":{"state":"ready","legacy":true,"mnemonic":true,"backup":"page"}"#,
            ),
            (
                view(true, EnvSwitch::Unset, false, &SwitchMemo::default(), &KeyFacts { identity_on_disk: true, legacy_on_disk: true, ..KeyFacts::default() }, Backup::Page),
                r#""chia_wallet":{"state":"ready","seed":true,"mnemonic":true,"backup":"page"}"#,
            ),
        ];
        for (switch, expect) in cases {
            let mut some = fp();
            some.chia_wallet = Some(switch.clone());
            some.chia_address = Some("txch1qq".into());
            let json = serde_json::to_string(&some).unwrap();
            assert!(json.contains(expect), "{json}");
            assert!(!json.contains("\"words\""), "never a words array: {json}");
            assert!(!json.contains("entropy") && !json.contains("fingerprint\":") && !json.contains("\"key\""), "{json}");
            let back: Fingerprint = serde_json::from_str(&json).unwrap();
            assert_eq!(back.chia_wallet, Some(switch));
        }
        // An older node's switch, with none of the flags, still parses.
        let older: WalletSwitch = serde_json::from_str(r#"{"state":"on","stays":true}"#).unwrap();
        assert!(!older.mnemonic && !older.backed_up && !older.reminted && !older.legacy && !older.auto);
    }

    /// 📖 The Phone Book listing rides the same way: absent while the node
    /// does not publish presence, otherwise with its state spelled in
    /// lowercase for the browser's parser, and the error only when there is
    /// one.
    #[test]
    fn the_phone_book_listing_rides_in_the_fingerprint_only_while_presence_publishes() {
        use super::{ChiaPresence, ChiaPresenceState};
        let none = serde_json::to_string(&fp()).unwrap();
        assert!(!none.contains("chia_presence"), "{none}");
        let back: Fingerprint = serde_json::from_str(&none).unwrap();
        assert_eq!(back.chia_presence, None);

        let mut some = fp();
        some.chia_presence = Some(ChiaPresence {
            state: ChiaPresenceState::Listed,
            era: 7,
            listed_era: 7,
            last_at: 1_700_000_000,
            confirmed: true,
            current: true,
            public_addrs: 2,
            error: None,
            unlanded: false,
        });
        let json = serde_json::to_string(&some).unwrap();
        assert!(json.contains("\"chia_presence\":{\"state\":\"listed\",\"era\":7,\"listed_era\":7,\"last_at\":1700000000,\"confirmed\":true,\"current\":true,\"public_addrs\":2}"), "{json}");
        let back: Fingerprint = serde_json::from_str(&json).unwrap();
        assert_eq!(back.chia_presence, some.chia_presence);

        let mut failing = fp();
        failing.chia_presence = Some(ChiaPresence {
            state: ChiaPresenceState::Unlisted,
            era: 7,
            listed_era: 0,
            last_at: 0,
            confirmed: false,
            current: false,
            public_addrs: 1,
            error: Some("chia wallet unfunded".into()),
            unlanded: false,
        });
        let json = serde_json::to_string(&failing).unwrap();
        assert!(json.contains("\"state\":\"unlisted\""), "{json}");
        assert!(json.contains("\"error\":\"chia wallet unfunded\""), "{json}");
        assert!(!json.contains("unlanded"), "{json}");
        let back: Fingerprint = serde_json::from_str(&json).unwrap();
        assert_eq!(back.chia_presence, failing.chia_presence);

        // 📖 A listing of this edition that did not land, held by the hint
        // rule (stage 4 design §8.3), says so; no other readout carries it.
        let mut unlanded = fp();
        unlanded.chia_presence = Some(ChiaPresence {
            state: ChiaPresenceState::Outdated,
            era: 8,
            listed_era: 8,
            last_at: 0,
            confirmed: false,
            current: false,
            public_addrs: 2,
            error: Some("this edition's listing did not make it into the book".into()),
            unlanded: true,
        });
        let json = serde_json::to_string(&unlanded).unwrap();
        assert!(json.contains("\"error\":\"this edition's listing did not make it into the book\",\"unlanded\":true}"), "{json}");
        let back: Fingerprint = serde_json::from_str(&json).unwrap();
        assert_eq!(back.chia_presence, unlanded.chia_presence);
    }

    /// ⛓️ The network rides as the page reads it: the id, the genesis as
    /// 64 lowercase hex digits, and the source. An answer without it (a
    /// read-only build, an older node) parses back with none, which the
    /// page reads as testnet11.
    #[test]
    fn the_chia_network_rides_with_its_id_genesis_and_source() {
        use crate::chia_network::{ChiaNet, NetSource, NetworkView};
        let none = serde_json::to_string(&fp()).unwrap();
        assert!(!none.contains("chia_network"), "{none}");
        let back: Fingerprint = serde_json::from_str(&none).unwrap();
        assert_eq!(back.chia_network, None);
        for net in ChiaNet::ALL {
            for (source, word) in [(NetSource::Default, "default"), (NetSource::Env, "env")] {
                let mut some = fp();
                some.chia_network = Some(NetworkView::of(net, source));
                let json = serde_json::to_string(&some).unwrap();
                let expect = format!(r#""chia_network":{{"id":"{}","genesis":"{}","source":"{word}"}}"#, net.id(), net.genesis_hex());
                assert!(json.contains(&expect), "{json}");
                let back: Fingerprint = serde_json::from_str(&json).unwrap();
                assert_eq!(back.chia_network, some.chia_network);
            }
        }
        // The page's own rows: these ids and these genesis challenges.
        assert_eq!(NetworkView::of(ChiaNet::Testnet11, NetSource::Default).genesis, "37a90eb5185a9c4439a91ddc98bbadce7b4feba060d50116a067de66bf236615");
        assert_eq!(NetworkView::of(ChiaNet::Mainnet, NetSource::Env).genesis, "ccd5bb71183532bff220ba46c268991a3ff07eb358e8255a65c30a2dce0e5fbb");
    }

    /// ⛓️ Mainnet makes an SSF wallet now: the switch rides there as it does
    /// on testnet11 (Ready, then On with the address beside it), and only
    /// `backup` differs: `native` with the desktop app's channel, `none`
    /// without it, never `page`. No state of its own rides any more.
    #[test]
    fn a_mainnet_wallet_rides_as_ready_then_on_with_its_address() {
        use crate::chia_network::{ChiaNet, NetSource, NetworkView};
        use crate::chia_wallet_switch::{backup_of, view, EnvSwitch, KeyFacts, SwitchMemo};
        let memo = SwitchMemo { remembered: true, error: None, auto: false };
        for (channel, word) in [(true, "native"), (false, "none")] {
            let backup = backup_of(ChiaNet::Mainnet.is_test(), channel);
            let mut some = fp();
            some.chia_network = Some(NetworkView::of(ChiaNet::Mainnet, NetSource::Env));
            some.chia_wallet = Some(view(true, EnvSwitch::Unset, false, &memo, &KeyFacts::default(), backup));
            let json = serde_json::to_string(&some).unwrap();
            assert!(json.contains(&format!(r#""chia_wallet":{{"state":"ready","mnemonic":true,"backup":"{word}"}}"#)), "{json}");
            assert!(!json.contains("chia_address"), "{json}");
            some.chia_address = Some("xch1qq".into());
            some.chia_wallet = Some(view(true, EnvSwitch::Unset, true, &memo, &KeyFacts { mnemonic: true, ..KeyFacts::default() }, backup));
            let json = serde_json::to_string(&some).unwrap();
            assert!(json.contains(&format!(r#""chia_wallet":{{"state":"on","stays":true,"mnemonic":true,"at_rest":"none","backup":"{word}"}}"#)), "{json}");
            assert!(json.contains(r#""chia_address":"xch1qq""#), "{json}");
            assert!(!json.contains("gated"), "{json}");
        }
    }

    /// 🖥️ The fingerprint's `chia_wallet.backup` names who shows the words:
    /// `native` while the desktop app's channel is on (any network), `page`
    /// on a test network without it, `none` on mainnet without it.
    #[test]
    fn the_fingerprint_says_who_backs_the_words_up() {
        use crate::chia_wallet_switch::{backup_of, view, EnvSwitch, KeyFacts, SwitchMemo};
        let cases = [
            ((true, true), "native"),
            ((false, true), "native"),
            ((true, false), "page"),
            ((false, false), "none"),
        ];
        for ((test_net, channel), word) in cases {
            let mut some = fp();
            let facts = KeyFacts { mnemonic: true, ..KeyFacts::default() };
            some.chia_wallet = Some(view(true, EnvSwitch::Unset, true, &SwitchMemo::default(), &facts, backup_of(test_net, channel)));
            let json = serde_json::to_string(&some).unwrap();
            assert!(json.contains(&format!(r#","backup":"{word}"}}"#)), "{json}");
            let back: Fingerprint = serde_json::from_str(&json).unwrap();
            assert_eq!(back.chia_wallet.unwrap().backup, backup_of(test_net, channel));
        }
    }
}

/// The DHT bootstrap hosts an operator named in `SSF_DHT_BOOTSTRAP`
/// (`host:port`, comma-separated), or `None` for the library's own four (the
/// External Infrastructure Register §3). Blank entries are dropped; a value
/// with none left counts as unset, so an empty variable never leaves the node
/// with no way into the DHT.
fn dht_bootstrap_of(raw: Option<&str>) -> Option<Vec<String>> {
    let hosts: Vec<String> = raw?.split(',').map(str::trim).filter(|h| !h.is_empty()).map(str::to_string).collect();
    (!hosts.is_empty()).then_some(hosts)
}

#[cfg(test)]
mod dht_bootstrap_tests {
    use super::dht_bootstrap_of;

    #[test]
    fn the_override_takes_hosts_and_an_empty_one_is_no_override() {
        assert_eq!(dht_bootstrap_of(None), None);
        assert_eq!(dht_bootstrap_of(Some("")), None);
        assert_eq!(dht_bootstrap_of(Some(" , ,")), None);
        assert_eq!(dht_bootstrap_of(Some("10.0.0.1:6881")), Some(vec!["10.0.0.1:6881".to_string()]));
        assert_eq!(
            dht_bootstrap_of(Some(" 10.0.0.1:6881 ,, 10.0.0.2:25401 ")),
            Some(vec!["10.0.0.1:6881".to_string(), "10.0.0.2:25401".to_string()])
        );
    }
}

fn load_configured_relays_from_env() -> Vec<String> {
    let Some(raw) = std::env::var("SSF_RELAYS").ok() else {
        return Vec::new();
    };

    raw.split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

// ── Room-doc disk persistence (durability plan §4.2 C4/B) ────────────────────
// SERVED rooms (a local browser participated — the C2 flag) persist their Yjs
// doc to `rooms/<hex-room-id>.bin` beside `iroh_node_id.key`, and load back at
// startup re-marked `served`. Combined with C2 this closes the next durability
// rung: a room now survives not just a closed browser but a NODE RESTART —
// the owner's machine reboots and visitors still get the room. Corrupt or
// unreadable files fail OPEN (fresh doc, logged), never fatal.
//
// 🔒 A room's document holds the room key, so its file is owner-only on Unix
// (private_file::write_private_in_place): made 0600, and one an older build
// left to the umask is tightened when it is rewritten and when it is loaded.
// The folder itself is left as it was made, so the file names (the room ids,
// in hex) stay listable there.

const ROOMS_DIR: &str = "rooms";

/// Room ids are user-influenced strings — hex-encode for a filesystem-safe,
/// reversible filename.
fn room_doc_path(dir: &std::path::Path, room_id: &str) -> std::path::PathBuf {
    dir.join(format!("{}.bin", hex::encode(room_id.as_bytes())))
}

/// Write one room's full-state snapshot. Best-effort: failures log and drop.
fn persist_room_doc(room_id: &str, snapshot: &[u8]) {
    persist_room_doc_in(std::path::Path::new(ROOMS_DIR), room_id, snapshot)
}

/// [`persist_room_doc`] in `dir`, which the tests name.
fn persist_room_doc_in(dir: &std::path::Path, room_id: &str, snapshot: &[u8]) {
    if let Err(e) = std::fs::create_dir_all(dir) {
        eprintln!("💾 room persist: cannot create {}/: {e}", dir.display());
        return;
    }
    if let Err(e) = private_file::write_private_in_place(&room_doc_path(dir, room_id), snapshot) {
        eprintln!("💾 room persist: write failed for {room_id}: {e}");
    }
}

/// Load every persisted room doc at startup → (room_id, snapshot) pairs.
/// Malformed filenames / unreadable files are skipped with a log line.
fn load_persisted_rooms() -> Vec<(String, Vec<u8>)> {
    load_persisted_rooms_in(std::path::Path::new(ROOMS_DIR))
}

/// [`load_persisted_rooms`] from `dir`, which the tests name.
fn load_persisted_rooms_in(dir: &std::path::Path) -> Vec<(String, Vec<u8>)> {
    let mut out = Vec::new();
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return out, // no dir yet — first run
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(hex_id) = name.strip_suffix(".bin") else { continue };
        let room_id = match hex::decode(hex_id).ok().and_then(|b| String::from_utf8(b).ok()) {
            Some(id) if !id.is_empty() => id,
            _ => {
                eprintln!("💾 room persist: skipping malformed filename {name}");
                continue;
            }
        };
        match std::fs::read(entry.path()) {
            Ok(bytes) => {
                // 🔒 A document an older build wrote was left to the umask,
                // and a room nobody changes again is never rewritten:
                // tightened as it is loaded. A failure is said, and the
                // room still loads.
                if let Err(e) = private_file::tighten_private(&entry.path()) {
                    eprintln!("💾 room persist: could not make {name} readable by its owner only ({e})");
                }
                if !bytes.is_empty() {
                    out.push((room_id, bytes));
                }
            }
            Err(e) => eprintln!("💾 room persist: unreadable {name}: {e}"),
        }
    }
    out
}

#[cfg(test)]
mod room_doc_tests {
    use super::*;

    /// A room's document holds the room key (docs/TDD/ChiaLanePrivacy.md
    /// §9): its file is saved owner-only, one an older build left to the
    /// umask is tightened when it is rewritten and when it is loaded, and
    /// what loads back is what was saved, under the room's own id.
    #[test]
    fn a_room_document_is_saved_owner_only_and_loads_back() {
        let dir = std::env::temp_dir().join(format!("ssf-rooms-{}", rand::random::<u64>()));
        let rooms = dir.join("rooms");
        #[cfg(unix)]
        let mode = |p: &std::path::Path| {
            use std::os::unix::fs::PermissionsExt;
            std::fs::metadata(p).unwrap().permissions().mode() & 0o777
        };
        #[cfg(unix)]
        let broaden = |p: &std::path::Path| {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o644)).unwrap();
        };
        assert!(load_persisted_rooms_in(&rooms).is_empty(), "no folder yet: a first run");
        persist_room_doc_in(&rooms, "home/one", b"snapshot one, the longer");
        persist_room_doc_in(&rooms, "two", b"snapshot two");
        let one = room_doc_path(&rooms, "home/one");
        let two = room_doc_path(&rooms, "two");
        assert_eq!(one, rooms.join(format!("{}.bin", hex::encode("home/one"))), "the id in hex, so no room id leaves the folder");
        #[cfg(unix)]
        assert_eq!((mode(&one), mode(&two)), (0o600, 0o600), "a new document is owner-only");
        // A document an older build wrote: tightened by the next save,
        // which replaces it whole...
        #[cfg(unix)]
        broaden(&one);
        persist_room_doc_in(&rooms, "home/one", b"snapshot one");
        assert_eq!(std::fs::read(&one).unwrap(), b"snapshot one");
        #[cfg(unix)]
        assert_eq!(mode(&one), 0o600, "a broader document is owner-only after a save");
        // ...and one of a room nobody changes again, by the load.
        #[cfg(unix)]
        broaden(&two);
        // An empty document and a file that is no room's are passed over.
        std::fs::write(room_doc_path(&rooms, "empty"), b"").unwrap();
        std::fs::write(rooms.join("not-hex.bin"), b"x").unwrap();
        std::fs::write(rooms.join("notes.txt"), b"x").unwrap();
        let mut loaded = load_persisted_rooms_in(&rooms);
        loaded.sort();
        assert_eq!(
            loaded,
            vec![("home/one".to_string(), b"snapshot one".to_vec()), ("two".to_string(), b"snapshot two".to_vec())]
        );
        #[cfg(unix)]
        assert_eq!(mode(&two), 0o600, "a broader document is owner-only after a load");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// 🔒 The node's iroh key, kept as `contact.key` is (stage 4 design §4.5):
/// written 0600 and tightened on load on Unix, in every feature set
/// (private_file::load_or_create_node_key).
fn load_or_create_secret_key() -> Result<SecretKey> {
    private_file::load_or_create_node_key(std::path::Path::new(private_file::NODE_KEY_FILE))
}

/// True when the address is usable as an internet-facing dial hint — rejects
/// private/loopback/link-local/documentation ranges, CGNAT (100.64.0.0/10),
/// where a home-router port-forward cannot produce inbound reachability, and
/// the other special-purpose ranges that never route on the internet: this
/// network (0.0.0.0/8), IETF protocol assignments (192.0.0.0/24), benchmarking
/// (198.18.0.0/15), multicast (224.0.0.0/4), reserved (240.0.0.0/4) and the
/// deprecated 6to4 relay anycast block (192.88.99.0/24, RFC 7526). Since
/// #231 P6a the same judge decides what a presence record may carry, so a
/// non-global address is never written to the chain either.
fn ipv4_is_public(ip: std::net::Ipv4Addr) -> bool {
    let o = ip.octets();
    let cgnat = o[0] == 100 && (o[1] & 0b1100_0000) == 64; // 100.64.0.0/10
    let this_network = o[0] == 0; // 0.0.0.0/8
    let ietf_assignments = o[0] == 192 && o[1] == 0 && o[2] == 0; // 192.0.0.0/24
    let six_to_four_relay = o[0] == 192 && o[1] == 88 && o[2] == 99; // 192.88.99.0/24
    let benchmarking = o[0] == 198 && (o[1] & 0xfe) == 18; // 198.18.0.0/15
    let reserved = o[0] >= 240; // 240.0.0.0/4 (broadcast included)
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_multicast()
        || cgnat
        || this_network
        || ietf_assignments
        || six_to_four_relay
        || benchmarking
        || reserved)
}

/// v6 companion to [`ipv4_is_public`] (Slice 5b): rejects loopback/unspecified/
/// multicast, link-local (fe80::/10), the deprecated site-local (fec0::/10),
/// ULA (fc00::/7), documentation (2001:db8::/32 and 3fff::/20), benchmarking
/// (2001:2::/48), ORCHIDv2 (2001:20::/28), the discard-only 100::/64, the
/// local-use translation prefix 64:ff9b:1::/48 (RFC 8215) and the SRv6 SID
/// space 5f00::/16 (RFC 9602); keeps global unicast. An IPv4 wearing IPv6 clothing is
/// judged as THAT IPv4 — mapped `::ffff:a.b.c.d`, the deprecated compatible
/// `::a.b.c.d`, 6to4 `2002:AABB:CCDD::` and NAT64 `64:ff9b::a.b.c.d` — so
/// `[::ffff:192.168.1.1]` cannot smuggle a LAN address past the v4 checks and
/// make every watcher probe somebody's network (#238 review). Teredo
/// (2001:0::/32) is a relay tunnel, never a direct path: rejected.
#[cfg(feature = "chia-read")]
fn ipv6_is_public(ip: std::net::Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    // Mapped and compatible forms both unwrap here (after the loopback and
    // unspecified checks above, so `::1` and `::` never reach the v4 judge).
    if let Some(v4) = ip.to_ipv4() {
        return ipv4_is_public(v4);
    }
    let seg = ip.segments();
    let v4_of = |hi: u16, lo: u16| std::net::Ipv4Addr::new((hi >> 8) as u8, hi as u8, (lo >> 8) as u8, lo as u8);
    if seg[0] == 0x2002 {
        return ipv4_is_public(v4_of(seg[1], seg[2])); // 6to4
    }
    if seg[0] == 0x0064 && seg[1] == 0xff9b && seg[2..6] == [0, 0, 0, 0] {
        return ipv4_is_public(v4_of(seg[6], seg[7])); // NAT64 well-known prefix
    }
    if seg[0] == 0x2001 && seg[1] == 0 {
        return false; // Teredo
    }
    !((seg[0] & 0xffc0) == 0xfe80       // fe80::/10 link-local
        || (seg[0] & 0xffc0) == 0xfec0  // fec0::/10 site-local (deprecated, never global)
        || (seg[0] & 0xfe00) == 0xfc00  // fc00::/7 unique-local
        || (seg[0] == 0x2001 && seg[1] == 0x0db8) // 2001:db8::/32 documentation
        || (seg[0] == 0x3fff && (seg[1] >> 12) == 0) // 3fff::/20 documentation
        || (seg[0] == 0x2001 && seg[1] == 0x0002 && seg[2] == 0) // 2001:2::/48 benchmarking
        || (seg[0] == 0x2001 && (seg[1] & 0xfff0) == 0x0020) // 2001:20::/28 ORCHIDv2
        || (seg[0] == 0x0100 && seg[1..4] == [0, 0, 0]) // 100::/64 discard-only
        || (seg[0] == 0x0064 && seg[1] == 0xff9b && seg[2] == 0x0001) // 64:ff9b:1::/48 local-use translation
        || seg[0] == 0x5f00) // 5f00::/16 SRv6 SIDs
}

/// Slice 5b addr-trust filter: a chia-resolved record's addrs are SELF-declared,
/// so feed only PUBLIC, internet-routable ones into a dial and cap the count —
/// never probe our own LAN/loopback off a record (same-LAN peers are found by
/// mDNS at rung 2 anyway). The dial is node-id-authenticated, so even a spoofed
/// public addr yields only a failed handshake, never a completed link.
///
/// #231 P1: cap 8 (was 4) and IPv6 FIRST — a v6 pair is the direct path that
/// needs no NAT traversal at all, so it gets the first Initials of every hold.
#[cfg(feature = "chia-read")]
pub(crate) fn chia_public_dial_addrs(addrs: &[String]) -> Vec<SocketAddr> {
    let mut kept = chia_public_addrs(addrs);
    kept.truncate(CHIA_DIAL_ADDR_CAP);
    kept
}

/// How many self-declared addresses one dial is fed at most
/// ([`chia_public_dial_addrs`]).
#[cfg(feature = "chia-read")]
pub(crate) const CHIA_DIAL_ADDR_CAP: usize = 8;

/// Every public, internet-routable address among `addrs`, v6 first (stable:
/// publisher order within each family), with no cap: the presence publisher
/// canonicalizes and de-duplicates the whole set before it applies the
/// record's own cap, so a duplicate never costs a slot.
#[cfg(feature = "chia-read")]
pub(crate) fn chia_public_addrs(addrs: &[String]) -> Vec<SocketAddr> {
    let mut kept: Vec<SocketAddr> = addrs
        .iter()
        .filter_map(|s| s.parse::<SocketAddr>().ok())
        .filter(|sa| match sa.ip() {
            std::net::IpAddr::V4(v4) => ipv4_is_public(v4),
            std::net::IpAddr::V6(v6) => ipv6_is_public(v6),
        })
        .collect();
    kept.sort_by_key(|sa| sa.is_ipv4());
    kept
}

#[cfg(all(test, feature = "chia-read"))]
mod chia_addr_filter_tests {
    use super::*;

    #[test]
    fn public_filter_keeps_public_drops_nonroutable() {
        let addrs: Vec<String> = [
            "192.168.1.79:58827",                    // private v4 -> drop
            "127.0.0.1:1234",                        // loopback -> drop
            "100.64.1.1:1",                          // CGNAT 100.64/10 -> drop
            "169.254.5.5:1",                         // link-local v4 -> drop
            "[fe80::1]:1",                           // link-local v6 -> drop
            "[fc00::1]:1",                           // ULA v6 -> drop
            "203.0.113.9:44442",                     // TEST-NET-3 documentation -> drop
            "198.18.0.1:1",                          // benchmarking 198.18/15 -> drop
            "240.0.0.1:1",                           // reserved 240/4 -> drop
            "0.1.2.3:1",                             // this network 0/8 -> drop
            "224.0.0.1:1",                           // multicast -> drop
            "192.0.0.9:1",                           // IETF protocol assignments 192.0.0/24 -> drop
            "[fec0::1]:1",                           // site-local v6 (deprecated) -> drop
            "[100::1]:1",                            // discard-only v6 -> drop
            "[2001:2::1]:1",                         // benchmarking v6 -> drop
            "[2001:20::1]:1",                        // ORCHIDv2 -> drop
            "[3fff::1]:1",                           // documentation v6 (3fff::/20) -> drop
            "192.88.99.1:1",                         // deprecated 6to4 relay anycast -> drop
            "[64:ff9b:1::1]:1",                      // local-use IPv4/IPv6 translation -> drop
            "[5f00::1]:1",                           // SRv6 SID space -> drop
            "8.8.8.8:44442",                         // public v4 -> KEEP
            "[2600:1700:68a0:8ca0::29]:58828",       // public v6 -> KEEP
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();

        let kept: Vec<String> = chia_public_dial_addrs(&addrs).iter().map(|s| s.to_string()).collect();
        assert_eq!(kept.len(), 2, "only the two public addrs survive, got {kept:?}");
        assert!(kept[0].contains("2600:1700"), "IPv6 is dialed first (P1), got {kept:?}");
        assert_eq!(kept[1], "8.8.8.8:44442");
        for bad in [
            "192.168", "127.0.0.1", "100.64", "169.254", "fe80", "fc00", "203.0.113", "198.18", "240.0", "0.1.2.3",
            "224.0", "192.0.0", "fec0", "100::", "2001:2:", "2001:20:", "3fff", "192.88.99", "64:ff9b:1:", "5f00",
        ] {
            assert!(!kept.iter().any(|s| s.contains(bad)), "{bad} should be filtered out");
        }
    }

    #[test]
    fn public_filter_judges_ipv4_hidden_in_ipv6_as_that_ipv4() {
        // A record could carry a LAN address in IPv6 clothing to make every
        // watcher probe somebody's network; each embedding is unwrapped and
        // judged as the IPv4 it carries (#238 review).
        let addrs: Vec<String> = [
            "[::ffff:192.168.1.1]:44442",   // mapped private -> drop
            "[::ffff:127.0.0.1]:1",         // mapped loopback -> drop
            "[::ffff:100.64.0.9]:1",        // mapped CGNAT -> drop
            "[::192.168.1.1]:1",            // compatible (deprecated) private -> drop
            "[2002:c0a8:0101::1]:1",        // 6to4 of 192.168.1.1 -> drop
            "[64:ff9b::c0a8:101]:1",        // NAT64 of 192.168.1.1 -> drop
            "[2001:0:1234::1]:1",           // Teredo relay -> drop
            "[2001:db8::1]:1",              // documentation -> drop
            "[::1]:1",                      // loopback -> drop
            "[::]:1",                       // unspecified -> drop
            "[::ffff:8.8.8.8]:1",           // mapped PUBLIC -> keep
            "[2002:0808:0808::1]:1",        // 6to4 of 8.8.8.8 -> keep
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let kept: Vec<String> = chia_public_dial_addrs(&addrs).iter().map(|s| s.to_string()).collect();
        assert_eq!(kept.len(), 2, "only the two public embeddings survive, got {kept:?}");
        assert!(kept.iter().any(|s| s.contains("8.8.8.8")), "mapped public v4 kept: {kept:?}");
        assert!(kept.iter().any(|s| s.contains("2002:808:808")), "6to4 of a public v4 kept: {kept:?}");
    }

    #[test]
    fn public_filter_caps_at_eight_keeping_v6_ahead_of_v4() {
        let addrs: Vec<String> = (1..=6)
            .map(|i| format!("8.8.8.{i}:1"))
            .chain((1..=6).map(|i| format!("[2600:1700::{i}]:1")))
            .collect();
        let kept = chia_public_dial_addrs(&addrs);
        assert_eq!(kept.len(), 8, "cap is 8 (was 4), got {}", kept.len());
        assert!(kept[..6].iter().all(|sa| sa.is_ipv6()), "all six v6 addrs come first: {kept:?}");
        assert!(kept[6..].iter().all(|sa| sa.is_ipv4()), "then the first two v4 addrs: {kept:?}");
    }
}

fn main() -> Result<()> {
    // 🧮 Started as `ssf-p2p-node --fold-worker`, this process is the fold's
    // child (fold_worker.rs): nothing else of the node starts, nothing is
    // printed (stdout carries its frames) and no file or socket is opened.
    #[cfg(feature = "house-fold")]
    if fold_worker::is_worker_invocation() {
        std::process::exit(fold_worker::run_stdio());
    }
    // 🚏 And as `ssf-p2p-node --ferry-worker` the ferry keeper's.
    #[cfg(feature = "house-fold")]
    if ferry_worker::is_worker_invocation() {
        std::process::exit(ferry_worker::run_stdio());
    }
    node_main()
}

#[tokio::main]
async fn node_main() -> Result<()> {
    // ⛓️ The Chia network (chia_network.rs), read once and checked first: a
    // value this build does not accept stops the node here, with one line and
    // exit code 2, before it opens a file or binds a socket. A typo must never
    // move the node to another chain.
    let chosen = chia_network::startup(chia_network::selected());
    // 🖥️ The desktop app's channel (shell_channel.rs), decided once, right
    // after the network and before anything prints: with it on, every
    // `println!` from here goes to stderr. Before the wallet loads; a mint
    // on mainnet asks whether the channel is live (`shell_channel::live`),
    // which it is not yet here: it goes live once its thread, started
    // after the hub exists, has answered the app.
    shell_channel::init();
    let chia_net = match chosen {
        Ok(line) => {
            println!("{line}");
            chia_network::net()
        }
        Err(line) => {
            eprintln!("{line}");
            std::process::exit(chia_network::EXIT_REFUSED);
        }
    };
    println!("🪐 StarStation Furlong — Standalone P2P Swarm Node");
    println!("📡 Initializing real-time networks...");
    // Mainnet's own state files live in chia-mainnet/, made owner-only here
    // (testnet11's stay at the data root and need nothing).
    if let Err(e) = chia_network::make_state_dir(chia_net, std::path::Path::new(".")) {
        eprintln!("⛓️ Chia network: could not make {}/ ({e}); this network's state files cannot be saved", chia_network::MAINNET_DIR);
    }
    // ⛓️ Chia off on this computer (chia_strict.rs): SSF_NO_CHIA_LANE and
    // the in-game switch's file at the data root, read here, before
    // anything else asks, and said when the file holds Chia off or cannot
    // be read.
    match chia_strict::startup_line() {
        Some((line, false)) => println!("{line}"),
        Some((line, true)) => eprintln!("{line}"),
        None => {}
    }

    // 🧲 The torrent feature brings a second rustls crypto backend into the
    // build (librqbit's reqwest uses aws-lc-rs), and with two compiled in
    // rustls has no process default: name ring, the one the node uses
    // everywhere else. And empty what the last run's torrents left.
    #[cfg(feature = "torrent")]
    {
        let _ = rustls::crypto::ring::default_provider().install_default();
        torrent_lane::wipe_cache();
    }

    // First load or generate persistent SecretKey (C1 fix)
    let secret_key = load_or_create_secret_key()?;
    let iroh_id = secret_key.public();
    println!("🔑 Unified Iroh Swarm ID (YOUR DIAL KEY): {}", iroh_id);

    // Build Endpoint incorporating ALPN "ssf" (B3 fix) and persistent SecretKey (C1 fix)
    let mut builder = IrohEndpoint::builder(Minimal)
        .secret_key(secret_key.clone())
        .portmapper_config(iroh::endpoint::PortmapperConfig::Disabled) // 🔓 port_map.rs asks the router, and goes on asking
        .alpns(vec![b"ssf".to_vec(), iroh_blobs::ALPN.to_vec()]); // Ensure B3 is resolved so we do not reject inbound ALPN; 📦 the blob lane's beside it

    // Configure relay map from SSF_RELAYS (comma-separated URLs).
    // Placeholder defaults are intentionally removed: operators provide real relays.
    let configured_relays = load_configured_relays_from_env();
    if !configured_relays.is_empty() {
            let relay_map = RelayMap::try_from_iter(configured_relays.iter().map(String::as_str))?;
         builder = builder.relay_mode(iroh::endpoint::RelayMode::Custom(relay_map));
         println!("🌐 SSF_RELAYS configured ({} relay URL(s))", configured_relays.len());
    } else {
         println!("🌐 SSF_RELAYS not set; no default relay URLs loaded.");
    }

    // 🕳️ Mainline DHT address lookup — sovereign zero-server discovery.
    // Publishes our ed25519-signed addresses to the BitTorrent Mainline DHT and
    // resolves remote node IDs the same way: no DNS, no registration, no n0 infra.
    // AddrFilter::unfiltered is REQUIRED: the default (relay_only) would publish
    // nothing at all in our relay-less posture.
    // The DHT's way in is the library's own four bootstrap hosts (External
    // Infrastructure Register §3) unless the operator names others
    // (`SSF_DHT_BOOTSTRAP=host:port,host:port`): then those alone, for both
    // of the node's DHT clients (this lookup and the knock's, dht_knock.rs).
    let dht_bootstrap = dht_bootstrap_of(std::env::var("SSF_DHT_BOOTSTRAP").ok().as_deref());
    let dht_on = std::env::var("SSF_NO_DHT").ok().as_deref() != Some("1");
    if !dht_on {
        println!("🕳️ Mainline DHT lookup DISABLED (SSF_NO_DHT=1)");
    } else {
        let mut lookup = iroh_mainline_address_lookup::DhtAddressLookup::builder()
            .secret_key(secret_key.clone())
            .addr_filter(iroh::endpoint_info::AddrFilter::unfiltered());
        if let Some(hosts) = &dht_bootstrap {
            let mut dht_builder = n0_mainline::DhtBuilder::default();
            dht_builder.bootstrap(hosts);
            lookup = lookup.dht_builder(dht_builder);
            println!("🕳️ Mainline DHT bootstrap: {} host(s) from SSF_DHT_BOOTSTRAP, in place of the built-in ones", hosts.len());
        }
        match lookup.build() {
            Ok(dht) => {
                builder = builder.address_lookup(dht);
                println!("🕳️ Mainline DHT lookup ENABLED — publishing + resolving via BitTorrent Mainline (set SSF_NO_DHT=1 to disable)");
            }
            Err(e) => {
                eprintln!("⚠️ Mainline DHT init failed (continuing without DHT): {e}");
            }
        }
    }

    // 📌 Reachability rung 3 (§4.1.2), promoted in 0.19.0: the iroh UDP port is
    // PINNED BY DEFAULT to 44442 (IANA-unassigned for TCP+UDP, verified
    // 2026-07-10) so router port-forwards, firewall rules, and invite hints
    // survive restarts with zero configuration. SSF_IROH_PORT=<port> overrides
    // the pin; SSF_IROH_PORT=0 restores the pre-0.19.0 random per-launch bind.
    // IPv6 keeps its default bind either way.
    const DEFAULT_IROH_PORT: u16 = 44442;
    let (pinned_port, is_default_pin) = match std::env::var("SSF_IROH_PORT") {
        Ok(raw) => match raw.trim().parse::<u16>() {
            Ok(0) => (None, false),
            Ok(port) => (Some(port), false),
            Err(_) => {
                eprintln!("⚠️ Invalid SSF_IROH_PORT '{raw}' (want 0-65535); using default pin {DEFAULT_IROH_PORT}");
                (Some(DEFAULT_IROH_PORT), true)
            }
        },
        Err(_) => (Some(DEFAULT_IROH_PORT), true),
    };
    match pinned_port {
        Some(port) => {
            // Probe availability first so an auto-spawned node degrades to a
            // random port instead of dying when a foreign process already owns
            // the default port. An EXPLICIT pin still fails loudly.
            match std::net::UdpSocket::bind(("0.0.0.0", port)) {
                Ok(probe) => {
                    drop(probe);
                    builder = builder
                        .bind_addr(format!("0.0.0.0:{port}"))
                        .map_err(|e| anyhow!("Invalid iroh bind address 0.0.0.0:{port}: {e:?}"))?;
                    let origin = if is_default_pin { "default" } else { "SSF_IROH_PORT" };
                    println!("📌 iroh IPv4 socket pinned to UDP {port} ({origin}) — forward UDP {port} on your router for direct reachability");
                }
                Err(e) if is_default_pin => {
                    eprintln!("⚠️ Default iroh port UDP {DEFAULT_IROH_PORT} is unavailable ({e}); falling back to a random per-launch port — direct dials then need SSF_IROH_PORT + a matching forward, or the other reachability rungs");
                }
                Err(e) => {
                    return Err(anyhow!("SSF_IROH_PORT={port} requested but UDP {port} is unavailable: {e}"));
                }
            }
            // IPv6 pin: the v6 socket previously kept its DEFAULT bind = a RANDOM
            // ephemeral port every launch (the comment above used to admit "IPv6
            // keeps its default bind"), so an [v6]:44442 firewall allow-rule or
            // invite hint never matched v6 traffic. Pin it to the SAME port so a
            // member is STABLY dialable on IPv6 — the self-healing mesh's sovereign
            // path (no NAT, so a fixed [v6]:port is directly reachable). Probe first
            // and degrade to random on conflict, exactly like the IPv4 pin; a v6
            // failure is never fatal (IPv4 + relays/DHT still carry us).
            match std::net::UdpSocket::bind(("::", port)) {
                Ok(probe) => {
                    drop(probe);
                    builder = builder
                        .bind_addr(format!("[::]:{port}"))
                        .map_err(|e| anyhow!("Invalid iroh bind address [::]:{port}: {e:?}"))?;
                    println!("📌 iroh IPv6 socket pinned to UDP {port} — allow inbound UDP {port} on your IPv6 firewall for direct reachability");
                }
                Err(e) => {
                    eprintln!("⚠️ iroh IPv6 port UDP {port} unavailable ({e}); IPv6 falls back to a random per-launch port — direct v6 dials then need the other reachability rungs");
                }
            }
        }
        None => println!("📌 SSF_IROH_PORT=0 — iroh IPv4 socket uses a random per-launch port (not manually forwardable)"),
    }

    // 📌 External-address advertising: manually-known public addresses (e.g.
    // after a router port-forward) and `auto` / `auto:<port>` entries, which
    // advertise the public IPv4 the Mainline DHT's nodes see this computer at
    // (public_v4.rs, BEP 42 votes) with the game's UDP port, re-read every
    // 30 s, so a dynamic-IP rotation heals live, with no restart and no stale
    // invite. No website is asked: the IP-echo websites the node asked until
    // now are gone (External Infrastructure Register §7, Dorkmo 2026-10-12).
    //
    // An UNSET SSF_EXTERNAL_ADDRS behaves exactly like `auto` (the R1 "as easy
    // as possible" default); SSF_EXTERNAL_ADDRS=off (or `none` / `0`,
    // case-insensitive) advertises no public address at all. Explicit values
    // keep their exact 0.22.0 semantics. CGNAT refusal is unchanged.
    let reach = Arc::new(ReachState::new());
    let external_addrs_cfg: Option<String> = match std::env::var("SSF_EXTERNAL_ADDRS") {
        Err(_) => {
            println!("📌 SSF_EXTERNAL_ADDRS not set — the public IPv4 the DHT's nodes see is advertised by default (R1; no website is asked); set SSF_EXTERNAL_ADDRS=off to opt out");
            Some("auto".to_string())
        }
        Ok(raw) if matches!(raw.trim().to_ascii_lowercase().as_str(), "off" | "none" | "0" | "") => {
            println!("📌 External-address advertising OFF (SSF_EXTERNAL_ADDRS={}) — no public address is advertised, and the router is asked for no port", raw.trim());
            None
        }
        Ok(raw) => Some(raw),
    };
    let asks_router = external_addrs_cfg.is_some();
    let mut auto_ports: Vec<Option<u16>> = Vec::new();
    if let Some(raw) = external_addrs_cfg {
        for entry in raw.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            let lower = entry.to_ascii_lowercase();
            if lower == "auto" {
                auto_ports.push(None);
            } else if let Some(port_str) = lower.strip_prefix("auto:") {
                match port_str.parse::<u16>() {
                    Ok(p) if p > 0 => auto_ports.push(Some(p)),
                    _ => eprintln!("⚠️ Ignoring invalid SSF_EXTERNAL_ADDRS entry '{entry}' (want auto:<1-65535>)"),
                }
            } else {
                match entry.parse::<SocketAddr>() {
                    Ok(sock) => {
                        builder = builder.external_addr(sock);
                        reach.count(sock);
                        // R1: record explicit PUBLIC v4 entries as self-advertised so
                        // classify_reachability reports them "advertised" (unverified
                        // claim) instead of misinferring "port-mapped".
                        if let std::net::IpAddr::V4(v4) = sock.ip() {
                            if ipv4_is_public(v4) {
                                reach.self_advertised.lock().unwrap().insert(sock);
                            }
                        }
                        println!("📌 External address advertised: {sock}");
                    }
                    Err(e) => eprintln!("⚠️ Ignoring invalid SSF_EXTERNAL_ADDRS entry '{entry}': {e:?}"),
                }
            }
        }
    }

    let iroh_endpoint = builder.bind().await?;
    println!("   Bound Sockets: {:?}", iroh_endpoint.bound_sockets());

    // R1: the iroh IPv4 UDP port ACTUALLY bound — after any random-port
    // fallback above — is what a router forward must target. It feeds the
    // fingerprint (`iroh_port`, so the UI shows WHICH port to forward) and
    // the auto-advertise loop below.
    let bound_v4_port = iroh_endpoint
        .bound_sockets()
        .iter()
        .find(|s| s.is_ipv4())
        .map(|s| s.port())
        .unwrap_or(DEFAULT_IROH_PORT);

    // 🔓 The router is asked to pass a port on to that one (UPnP), until it
    // does and for as long as the node runs (port_map.rs).
    if asks_router {
        tokio::spawn(port_map::keep(iroh_endpoint.clone(), reach.clone(), bound_v4_port));
    }

    // 🌐 The node's own client on the Mainline DHT (the address lookup keeps
    // its client to itself), by the same way in, whenever the DHT is on: the
    // DHT knock's announces and lookups, and the votes on this computer's
    // public IPv4 that the DHT's answers carry (public_v4.rs).
    let own_dht: Option<n0_mainline::Dht> = if !dht_on {
        None
    } else {
        let mut dht_builder = n0_mainline::DhtBuilder::default();
        if let Some(hosts) = &dht_bootstrap {
            dht_builder.bootstrap(hosts);
        }
        match dht_builder.build() {
            Ok(dht) => Some(dht),
            Err(e) => {
                eprintln!("⚠️ The node's DHT client could not start ({e}): no knock is sent or looked for, and no public IPv4 is learned from the DHT");
                None
            }
        }
    };

    // 🚪 The DHT knock (dht_knock.rs), on with the DHT, on the client above.
    // `SSF_DHT_KNOCK=0` holds the knock alone off; the client stays for the
    // address.
    #[cfg(feature = "chia-read")]
    let dht_knock = match &own_dht {
        None => None,
        Some(_) if dht_knock::knock_off(std::env::var("SSF_DHT_KNOCK").ok().as_deref()) => {
            println!("🚪 DHT knock OFF (SSF_DHT_KNOCK=0): no knock is sent and none is looked for");
            None
        }
        Some(dht) => {
            let ways = dht_knock::knock_ways(std::env::var("SSF_DHT_KNOCK").ok().as_deref());
            match ways {
                dht_knock::KnockWays::Both => println!("🚪 DHT knock ON: a dial nobody answers knocks through the DHT, and this computer opens toward whoever knocks on it (SSF_DHT_KNOCK=0 turns it off)"),
                dht_knock::KnockWays::Ipv4 => println!("🚪 DHT knock ON, IPv4 only (SSF_DHT_KNOCK=ipv4): no IPv6 note is left or read"),
                dht_knock::KnockWays::Ipv6 => println!("🚪 DHT knock ON, IPv6 only (SSF_DHT_KNOCK=ipv6): only the IPv6 note is left and read, no IPv4 knock is announced or looked up"),
            }
            Some(dht_knock::KnockDht::on(dht.clone(), ways))
        }
    };

    // 🔄 Dynamic public-IP advertising (default `auto` since R1; also
    // auto:<port>): the DHT's vote now, then re-read every 30 s
    // (public_v4.rs). On an ISP rotation the stale address is swapped LIVE
    // via Endpoint::{add,remove}_external_addr — the DHT record and
    // freshly-minted invite hints follow automatically. Invites are durable
    // across IP changes anyway (room key + node ID; DHT re-resolves).
    if !auto_ports.is_empty() {
        match &own_dht {
            None => println!("📌 No DHT client in this run: no public IPv4 is learned; only a mapping from the router, or SSF_EXTERNAL_ADDRS=ip:port, is advertised"),
            Some(dht) => {
                for port_override in auto_ports {
                    let port = port_override.unwrap_or(bound_v4_port);
                    tokio::spawn(public_v4::advertise(dht.clone(), iroh_endpoint.clone(), reach.clone(), port));
                }
            }
        }
    }

    // 📡 mDNS same-LAN lookup: a bare room key + node id resolves on the local
    // network with zero hints, zero internet, zero servers (plan §4.5 lane 3).
    if std::env::var("SSF_NO_MDNS").ok().as_deref() == Some("1") {
        println!("📡 mDNS LAN lookup DISABLED (SSF_NO_MDNS=1)");
    } else {
        match iroh_mdns_address_lookup::MdnsAddressLookup::builder().build(iroh_endpoint.id()) {
            Ok(mdns) => match iroh_endpoint.address_lookup() {
                Ok(services) => {
                    services.add(mdns);
                    println!("📡 mDNS LAN lookup ENABLED — same-network peers resolve bare keys (set SSF_NO_MDNS=1 to disable)");
                }
                Err(e) => eprintln!("⚠️ mDNS init skipped: address-lookup services unavailable: {e:?}"),
            },
            Err(e) => eprintln!("⚠️ mDNS LAN lookup init failed (continuing without): {e:?}"),
        }
    }

    // Invite hints must be DIALABLE addresses, not bind addresses (🐛 fix 2026-07-08):
    // bound_sockets() yields the bind address (0.0.0.0:<port> — unspecified, useless to
    // a remote dialer). endpoint.addr() carries iroh's own view of reachable interface
    // (and later relay/observed) addresses — filter any unspecified leftovers.
    let iroh_direct_addrs: Vec<String> = iroh_endpoint
        .addr()
        .ip_addrs()
        .filter(|sock| !sock.ip().is_unspecified())
        .map(|sock| sock.to_string())
        .collect();
    println!("   Advertised direct-addr hints: {:?}", iroh_direct_addrs);

    // 🏦 Whether the SSF wallet loads at this start (chia_wallet_switch.rs):
    // the environment (`SSF_CHIA_LANE=1` on, any other value off), else the
    // switch the SpacePhone's Bank remembered beside the wallet, on every
    // network. An unreadable switch file starts the wallet off and says why.
    // 🆕 With no switch file at all, on a test network, the wallet starts
    // by itself (`starts_unasked`): the load below mints one when none is
    // on disk, and the switch is then saved on with the mark that says the
    // node did it. A raw seed from before the 24 words, with no identity
    // beside it, is left to the Bank's CREATE (a file that cannot be looked
    // at counts as there).
    // Off a test network a load with no identity on disk mints one only
    // while the desktop app's channel is live (`load_wallet`), which it
    // never is at this startup load: there a new wallet waits for the
    // player's word (the Bank's CREATE, or LET FRIENDS FIND ME in ACCESS), and
    // one already on disk loads.
    // ⛓️ Chia off on this computer at the start (chia_strict.rs:
    // `SSF_NO_CHIA_LANE`, or the in-game switch's file) wins over all of it,
    // read on purpose as it was at the start: the lane is built closed, no
    // Chia task, wallet or test hook starts (`chia_plan` below), and the
    // switch file is not read (`remembered_at_start`). An in-game off later
    // in the run closes the lane and stops the tasks at their next tick.
    let chia_off_source = chia_strict::source_at_start();
    #[cfg_attr(not(feature = "chia-read"), allow(unused_variables))]
    let chia_off = chia_off_source.is_some();
    #[cfg(feature = "chia-publish")]
    let mut wallet_memo = chia_wallet_switch::SwitchMemo::default();
    #[cfg(feature = "chia-publish")]
    let mut wallet_unasked = false;
    #[cfg(feature = "chia-publish")]
    let wallet_starts = {
        match chia_wallet_switch::chosen_at_start(&chia_net.path(chia_wallet_switch::SWITCH_FILE), chia_off) {
            Ok(file) => {
                wallet_unasked = chia_wallet_switch::starts_unasked(
                    chia_net.is_test(),
                    chia_off,
                    chia_wallet_switch::env_switch(),
                    file.as_ref(),
                    wallet_legacy_only(chia_net),
                );
                wallet_memo.remembered = file.as_ref().is_some_and(|f| f.on);
                wallet_memo.auto = file.is_some_and(|f| f.on && f.auto);
            }
            Err(why) => {
                eprintln!("🏦 SSF wallet: {why} — the Bank's switch counts as off until it is turned again");
                wallet_memo.error = Some(why);
            }
        }
        chia_wallet_switch::starts_on(true, chia_off, chia_wallet_switch::env_switch(), wallet_memo.remembered || wallet_unasked)
    };
    #[cfg(feature = "chia-publish")]
    if let Some(line) = chia_strict::wins_line(chia_off_source, chia_wallet_switch::env_switch() == chia_wallet_switch::EnvSwitch::On) {
        println!("{line}");
    }
    // The Chia tasks this start runs: what the switches ask for, or none at
    // all while Chia is off.
    #[cfg(feature = "chia-read")]
    let chia_plan = chia_strict::task_plan(
        chia_off,
        chia_strict::TaskPlan {
            watcher: chia_watch::watch_enabled(),
            #[cfg(feature = "chia-publish")]
            wallet: wallet_starts,
            #[cfg(not(feature = "chia-publish"))]
            wallet: false,
            resolve_hook: std::env::var("SSF_CHIA_RESOLVE_TEST").ok().as_deref() == Some("1"),
        },
    );
    // S‑0 step 2: which full-node peers the chain lane will use, and the trust
    // posture money paths take (pins, pin-only, or two agreeing public peers).
    #[cfg(feature = "chia-read")]
    println!("⛓️ Chain lane: {}", chia_chain::describe());
    // A pin on a port other than the network's may be a full node of
    // another network, which the handshake refuses: one warning line for
    // each, before the first chain request finds out.
    #[cfg(feature = "chia-read")]
    for line in chia_chain::pin_warnings() {
        eprintln!("{line}");
    }

    // ⛓️ ChiaHub lane C1 SLICE 2 (chia-publish feature): load/mint the node's
    // 24-word Chia identity and print its receive address to fund.
    // ONLY when the SSF wallet starts on (above): a node whose wallet is
    // switched off, or held off, never mints `chia_identity.json` (D3, as
    // amended by #335; on a test network a node with no choice saved starts
    // it on by itself), and a raw `chia_identity.seed` from before the words
    // is retired only then (a node remembered on re-mints at this start,
    // with no tap; an unasked start never does, `starts_unasked`).
    // The identity persists beside the iroh key (bare CWD-relative path, same
    // convention). The Bank's TURN ON runs the same steps later
    // (`turn_wallet`) when the wallet did not start on.
    // The wallet key outlives this block so the publisher's heartbeat
    // (spawned after HubState exists: it reads the hub) can be handed its
    // keys (`start_publisher`).
    // 🔦 The beacon switch for this network (chia_beacon_switch.rs), read
    // before the wallet loads, whose lines say whether the beacon is lit,
    // and kept by the hub for the run. A build that only reads the chain
    // has no switch.
    #[cfg(feature = "chia-publish")]
    let beacon = chia_beacon_switch::BeaconSwitch::read(chia_net, chia_net.path(chia_beacon_switch::BEACON_FILE), chia_beacon_switch::env_switch());
    #[cfg(feature = "chia-publish")]
    let mut chia_heartbeat_sk: Option<chia_bls::SecretKey> = None;
    #[cfg(feature = "chia-publish")]
    let mut startup_wallet_meta: Option<chia_wallet_switch::WalletMeta> = None;
    #[cfg(feature = "chia-publish")]
    if !chia_wallet_switch::dev_pages().is_empty() && shell_channel::started() {
        // The app's channel is on: no page shows the words, on any network.
        println!("🏦 SSF wallet: SSF_BANK_DEV_PAGES is ignored while the desktop app's channel is on. The desktop app shows the 24 words.");
    } else if !chia_wallet_switch::dev_pages().is_empty() && !chia_net.is_test() {
        // The page reveal is refused off a test network, dev pages or not.
        println!(
            "🏦 SSF wallet: SSF_BANK_DEV_PAGES is ignored on {}. Only the desktop app shows the 24 words here.",
            chia_net.name()
        );
    } else if !chia_wallet_switch::dev_pages().is_empty() {
        println!(
            "🏦 SSF wallet: SSF_BANK_DEV_PAGES lets these browser pages show the 24 words: {}",
            chia_wallet_switch::dev_pages().join(", ")
        );
    }
    // 🔒 How the wallet's file is kept at rest (chia_at_rest.rs), said once,
    // and not while Chia is off at the start, when no wallet loads. A bad
    // SSF_WALLET_AT_REST is said either way: it still applies at a start
    // with Chia on.
    #[cfg(feature = "chia-publish")]
    match chia_at_rest::policy() {
        Ok(policy) if !chia_off => {
            if let Some(line) = chia_at_rest::policy_line(policy, chia_at_rest::os_store().map(|s| s.protect())) {
                println!("{line}");
            }
        }
        Ok(_) => {}
        Err(why) => eprintln!("🏦 SSF wallet: {why}"),
    }
    #[cfg(feature = "chia-publish")]
    if chia_plan.wallet {
        match load_wallet() {
            Ok((id, meta)) => {
                let chia_sk = id.wallet.clone();
                announce_wallet(chia_net, &id, beacon.on());
                // 🆕 A start that turned the wallet on unasked says so, and
                // saves the switch on with its mark, so that the Bank can
                // say how the wallet came on and every later start reads a
                // choice. A save that fails is said; the memo then takes
                // what the file holds, read back (`unasked_memo`).
                if wallet_unasked {
                    println!("{}", chia_wallet_switch::unasked_line(chia_net.name(), id.minted));
                    let switch_file = chia_net.path(chia_wallet_switch::SWITCH_FILE);
                    let saved = chia_wallet_switch::remember_unasked(&switch_file, chia_resolve::unix_now()).map_err(|e| e.to_string());
                    if let Err(e) = &saved {
                        eprintln!("🏦 SSF wallet: on for this run, but {} could not be saved ({e})", switch_file.display());
                    }
                    wallet_memo = chia_wallet_switch::unasked_memo(saved, || chia_wallet_switch::chosen(&switch_file));
                }
                startup_wallet_meta = Some(meta);
                // The wallet lease's parking outlives the process (#245 review,
                // round 17): a spend can still sit in the mempool after a
                // restart, and the restored parking keeps its inputs, and a
                // mojo still landing, from being taken again. Beside the
                // identity, same CWD-relative convention; before any writer runs. A file
                // that exists but cannot be read SEALS the lease (round 19):
                // the node then takes no spend until the operator fixes or
                // removes it and restarts; the startup log says so. The file is
                // this wallet's, so a parking in it that names no payer is the
                // wallet's own (stage 4 design §4.4).
                chia_publish::WALLET_LEASE.restore(&chia_net.path(chia_wallet_switch::LEASE_FILE), chia_publish::Payer::of(&chia_sk));
                // And the coins that lie in offers this node made (chia_offer.rs).
                chia_offer::BOOK.restore(&chia_net.path(chia_offer::OFFERS_FILE), &chia_publish::WALLET_LEASE);
                chia_heartbeat_sk = Some(chia_sk.clone());
                // 🎲⛓️ Craps fairness T1 hook (SSF_CHIA_CRAPS_FAIR_TEST=1, plan §12):
                // publish a commit + reveal for a throwaway (table, round) on
                // testnet11, then resolve + re-derive + verify the dice. A
                // spend-to-self from the SSF wallet with a PUBLIC (plaintext) payload.
                // Spawned so it never blocks startup; logs each step + PASS/FAIL.
                // A test network only (`test_hook_on`).
                if test_hook_on(chia_net, "SSF_CHIA_CRAPS_FAIR_TEST") {
                    let chia_sk_fair = chia_sk.clone();
                    tokio::spawn(async move {
                        if let Err(e) = chia_craps_fair::craps_fair_selftest(&chia_sk_fair).await {
                            eprintln!("🎲⛓️ craps-fair selftest FAILED: {e:#}");
                        }
                    });
                }
                // ⛓️🧪 Claim-and-write self-test hook
                // (SSF_CHIA_CLAIM_WRITE_TEST=1, stage 4 design §13 row 9):
                // once at startup, a burner claims a lobby dish coin and writes
                // 64 random bytes in the same bundle, waits for the chain's
                // verdict and reads the record back through its ephemeral
                // parent. A test network only (`test_hook_on`). Spawned so it
                // never blocks startup; logs each step and PASS or FAIL. Best
                // run alone: the heartbeat's writes keep their turn behind
                // its spend, as behind any other payer's.
                if test_hook_on(chia_net, "SSF_CHIA_CLAIM_WRITE_TEST") {
                    let wallet = chia_sk.clone();
                    tokio::spawn(async move {
                        if let Err(e) = chia_publish::claim_write_selftest(chia_net, wallet).await {
                            eprintln!("⛓️🧪 claim-write selftest FAIL: {e:#}");
                        }
                    });
                }
            }
            Err(e) => {
                let why = format!("{e:#}");
                match startup_load_error(&why, shell_channel::serving()) {
                    Some(memo) => {
                        eprintln!("⛓️ ChiaHub lane: could not load chia identity: {why}");
                        wallet_memo.error = Some(memo);
                    }
                    None => println!(
                        "🏦 SSF wallet: none on disk yet on {}; CREATE SSF WALLET in the Bank makes one, and this app's window shows its 24 words",
                        chia_net.name()
                    ),
                }
            }
        }
    }
    // ⛓️ ChiaHub lane: crypto self-test + one status line saying what this build
    // does with the chain (reads on by default — #231 D3; publishing behind
    // the SSF wallet in a chia-publish build). After the load, so publishing
    // reads "on" only for a wallet that loaded: a mainnet node with no
    // identity on disk can start with the wallet switched on and still hold
    // none, since the startup load mints nothing there.
    #[cfg(feature = "chia-publish")]
    let wallet_loaded = chia_heartbeat_sk.is_some();
    #[cfg(not(feature = "chia-publish"))]
    let wallet_loaded = false;
    // 📖 LIST ME for this network (chia_listing.rs), read here for the line
    // below and kept by the hub for the run: whether this station's
    // publisher may write its listing and its knocks. Its own line follows
    // the lane's, and is not said while Chia is off on this computer, where
    // nothing is written whatever the switch says and the lane's line says
    // so. A build that only reads the chain has no switch.
    #[cfg(feature = "chia-publish")]
    let list_me = chia_listing::ListMe::read(chia_net, chia_net.path(chia_listing::LISTING_FILE), chia_publish::findable_enabled());
    #[cfg(feature = "chia-publish")]
    let listed = list_me.on();
    #[cfg(not(feature = "chia-publish"))]
    let listed = false;
    chia_lane::startup_status(&secret_key, &iroh_direct_addrs, wallet_loaded, listed, chia_off_source);
    #[cfg(feature = "chia-publish")]
    if !chia_off {
        if let Some(line) = list_me.start_line() {
            println!("{line}");
        }
        // 🔦 And the beacon switch's, where the player turned it or the
        // environment holds it.
        if let Some(line) = beacon.start_line() {
            println!("{line}");
        }
    }

    // SLICE 5 test hook (SSF_CHIA_RESOLVE_TEST=1): resolve a presence record from
    // testnet11 under the fixed test room key the publish hook of older builds
    // wrote under (that hook is gone, stage 4 design §13 row 12), and log
    // the recovered node_id + addrs — the READ side of mesh introduction. Read-only
    // (no wallet needed); spawned so it never blocks startup. Never while
    // Chia is off (`chia_plan`), and on a test network only (`test_hook_on`):
    // the hint it asks a full node for is computed from a constant in the
    // source, so the request marks the asking address as a Star Station node.
    #[cfg(feature = "chia-read")]
    if chia_plan.resolve_hook && test_hook_on(chia_net, "SSF_CHIA_RESOLVE_TEST") {
        let test_room_key = blake3::derive_key("ssf-chia-test-room-v1", b"slice4");
        tokio::spawn(async move {
            match chia_resolve::resolve_by_room_key(&test_room_key).await {
                Ok(Some(rec)) => println!(
                    "⛓️ ChiaHub RESOLVE ok — recovered node_id {} · addrs {:?} · expires_at {}",
                    rec.node_id, rec.addrs, rec.expires_at
                ),
                Ok(None) => println!("⛓️ ChiaHub RESOLVE — no fresh record found for the test room key yet"),
                Err(e) => eprintln!("⛓️ ChiaHub RESOLVE failed: {e:#}"),
            }
        });
    }

    // 2. Start WebTransport Server for local browser tab GUI connections
    let (listen_port, wt_port_warning) = wt_port_of(std::env::var("SSF_WT_PORT").ok().as_deref());
    if let Some(warning) = wt_port_warning {
        eprintln!("{warning}");
    }
    if listen_port != DEFAULT_WT_PORT {
        println!("📌 SSF_WT_PORT={listen_port}: this node's pages reach it on UDP {listen_port} (default {DEFAULT_WT_PORT})");
    }
    let identity = Identity::self_signed(["localhost", "127.0.0.1"])
        .map_err(|e| anyhow!("Failed to generate self-signed identity: {:?}", e))?;
    
    // R1: seed the fingerprint with the reachability known NOW (usually
    // "local-only" — the DHT's first vote is still to come); the HTTP API
    // re-classifies per request, exactly like the direct-addr hint refresh.
    let initial_reachability = classify_reachability(&reach, &iroh_direct_addrs);
    let fingerprint = compute_fingerprint(
        &identity,
        listen_port,
        &iroh_id.to_string(),
        configured_relays.clone(),
        iroh_direct_addrs,
        initial_reachability,
        bound_v4_port,
    )?;
    
    let addr = SocketAddr::from(([0, 0, 0, 0], listen_port));
    let wt_config = ServerConfig::builder()
        .with_bind_address(addr)
        .with_identity(identity)
        .build();

    let wt_endpoint = WtEndpoint::server(wt_config).map_err(|e| anyhow!("{}: {:?}", wt_bind_failure(listen_port), e))?;

    // #231 P6a: the contact identity and the address book, loaded (or minted)
    // beside the iroh key, and the room caps persisted by earlier runs so the
    // watcher READS for served rooms before any browser returns (a restored cap
    // authorizes reads only; publishing and cards wait for a live cap).
    #[cfg(feature = "chia-read")]
    let (contact_key, contact_key_durable, peer_book, restored_caps) = {
        let (ck, durable) = match chia_contact::load_or_create_contact_key(std::path::Path::new(chia_contact::CONTACT_KEY_FILE)) {
            Ok(ck) => (ck, true),
            Err(e) => {
                // A key that cannot be stored would change every start and make
                // every card we hand out stale; say so and run with a key for
                // this process only — one that is neither shared nor published
                // under (the watcher still reads).
                eprintln!(
                    "⛓️ ChiaHub contact: cannot load or create {}: {e} — no card is shared and no presence is published this run",
                    chia_contact::CONTACT_KEY_FILE
                );
                let mut ck = [0u8; 32];
                rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut ck);
                (ck, false)
            }
        };
        let book = chia_contact::PeerBook::load(std::path::Path::new(chia_contact::PEERS_FILE));
        let caps: HashMap<String, chia_rooms::ChiaRoomCap> = chia_rooms::load_persisted_caps().into_iter().collect();
        println!(
            "⛓️ ChiaHub contact: key ready · {} peer card(s) in the address book · {} room cap(s) {} · cards {}",
            book.peers.len(),
            caps.len(),
            chia_rooms::restored_caps_words(chia_off),
            if !durable {
                "not shared (no durable contact key)"
            } else if chia_contact::share_card_enabled() {
                "shared in private rooms"
            } else {
                "not shared (SSF_CHIA_SHARE_CARD=0)"
            }
        );
        (ck, durable, book, caps)
    };

    // 📦 The blob lane's store, with the whole files kept from the last run
    // (blob_lane.rs; SSF_BLOB_KEEP=0 empties it at start). A store that
    // cannot open costs the lane, never the node.
    let blobs = match blob_lane::BlobLane::open().await {
        Ok(lane) => {
            println!("📦 Blob lane ready (cache in blob-cache/)");
            Some(lane)
        }
        Err(e) => {
            eprintln!("⚠️ Blob lane off — its store could not open: {e:?}");
            None
        }
    };
    // 🏠 The house: its key comes from the node's own secret key, and what
    // it has revealed is kept beside the room docs.
    let house = match house::House::open(&secret_key.to_bytes(), Some(std::path::PathBuf::from(house::STATE_FILE))) {
        Ok(h) => {
            println!("🏠 House key {} (its owner's tables run Fair once the owner's page names it)", h.public());
            Some(h)
        }
        Err(e) => {
            eprintln!("⚠️ House off — {e}: its owner's tables run Friendly (fix or remove the file to turn it on)");
            None
        }
    };
    // (Only the fold in shadow reads the house's plans; without it the house's passes take no look at a doc between them.)
    let mut house = house;
    #[cfg(feature = "house-fold")]
    let plans_read = !house_fold_off_by_env();
    #[cfg(not(feature = "house-fold"))]
    let plans_read = false;
    if let Some(h) = house.as_mut() {
        h.watch_plans(plans_read);
    }
    let mut fingerprint = fingerprint;
    fingerprint.house = house.as_ref().map(|h| h.public().to_string());
    // 🧮 The fold in shadow, with a house to be one (it writes nothing to any doc).
    #[cfg(feature = "house-fold")]
    let fold_shadow = if house.is_none() {
        None
    } else if house_fold_off_by_env() {
        println!("🧮 The fold in shadow is off (SSF_HOUSE_FOLD)");
        fingerprint.house_fold = Some(HouseFoldReport { off: Some("env".to_string()), ..HouseFoldReport::default() });
        None
    } else {
        // 🔒 (Its answers for the FAIR ONLY games go where the house's trims read them: a map of their own, so the
        // house's tick never waits on a pass of the shadow.)
        let answers = fold_summary::GameAnswers::default();
        let mut shadow = fold_shadow::FoldShadow::live(fold_supervisor::ChildLaunch::new(), std::time::Instant::now());
        shadow.share_answers(answers.clone());
        if let Some(h) = house.as_mut() {
            h.read_answers_from(answers);
        }
        Some(Mutex::new(shadow))
    };
    let hub = Arc::new(HubState {
        rooms: Mutex::new(HashMap::new()),
        fingerprint: Mutex::new(fingerprint),
        port: listen_port,
        configured_relays,
        seen_envelopes: Mutex::new(SeenCache::new(ENVELOPES_SEEN)),
        tick_seen: Mutex::new(SeenCache::new(TICKS_SEEN)),
        secret_key: secret_key.clone(),
        dialing: Mutex::new(std::collections::HashSet::new()),
        unanswered: Mutex::new(std::collections::HashSet::new()),
        calls: calls::Calls::new(
            secret_key.public(),
            std::time::Instant::now(),
            own_dht.is_some(),
            calls::Times::by(std::env::var("SSF_CALLS_TEST_SPEED").ok().as_deref(), dht_bootstrap.is_some()),
        ),
        reach: reach.clone(),
        #[cfg(feature = "chia-read")]
        chia_rooms: Mutex::new(restored_caps),
        #[cfg(feature = "chia-read")]
        contact_key,
        #[cfg(feature = "chia-read")]
        contact_key_durable,
        #[cfg(feature = "chia-read")]
        peers: Mutex::new(peer_book),
        #[cfg(feature = "chia-read")]
        inbound_verified: Mutex::new(chia_contact::InboundVerified::default()),
        #[cfg(feature = "chia-read")]
        recent_dials: Mutex::new(HashMap::new()),
        own_dht: own_dht.clone(),
        #[cfg(feature = "chia-read")]
        dht_knock,
        #[cfg(feature = "chia-read")]
        room_list: room_list::ListSwitch::read(std::path::PathBuf::from(room_list::SWITCH_FILE)).held_off(unlisted()),
        #[cfg(feature = "chia-read")]
        card_gate: tokio::sync::Mutex::new(()),
        #[cfg(feature = "chia-read")]
        chia_peak: Mutex::new(chia_resolve::ChainPeak::default()),
        #[cfg(feature = "chia-read")]
        presence_confirmed_at: std::sync::atomic::AtomicU64::new(0),
        #[cfg(feature = "chia-read")]
        presence_publishing: std::sync::atomic::AtomicBool::new(false),
        #[cfg(feature = "chia-read")]
        knock_queue: Mutex::new(std::collections::VecDeque::new()),
        #[cfg(feature = "chia-read")]
        knock_asks: Mutex::new(chia_knock::KnockAsks::default()),
        #[cfg(feature = "chia-read")]
        knock_publishing: std::sync::atomic::AtomicBool::new(false),
        #[cfg(feature = "chia-publish")]
        list_me,
        #[cfg(feature = "chia-publish")]
        beacon,
        #[cfg(feature = "chia-publish")]
        beacon_status: Mutex::new(None),
        #[cfg(feature = "chia-read")]
        knocks: Mutex::new(chia_knock::KnockBook::at_start(&chia_network::net().path(chia_knock::KNOCKS_FILE), chia_off)),
        #[cfg(feature = "chia-publish")]
        chia_wallet: Mutex::new(chia_heartbeat_sk.clone()),
        #[cfg(feature = "chia-publish")]
        wallet_meta: Mutex::new(startup_wallet_meta),
        #[cfg(feature = "chia-publish")]
        wallet_switch: Mutex::new(wallet_memo),
        #[cfg(feature = "chia-publish")]
        wallet_turn: tokio::sync::Mutex::new(()),
        #[cfg(feature = "chia-publish")]
        presence_status: Mutex::new(None),
        blobs,
        house: house.map(Mutex::new),
        fair_only: fair_only_switch::FairOnlySwitch::read(std::path::PathBuf::from(fair_only_switch::FAIR_ONLY_FILE), fair_only_switch::env_switch()),
        fair_only_serving: std::sync::atomic::AtomicBool::new(false),
        fold_down: std::sync::atomic::AtomicBool::new(false),
        #[cfg(feature = "house-fold")]
        fold_shadow,
        #[cfg(feature = "chia-read")]
        board_bundles: Mutex::new(board_bundles::BoardLane::load(
            std::path::Path::new(board_bundles::BUNDLES_DIR),
            chia_resolve::unix_now(),
        )),
    });
    // 🔒 The FAIR ONLY switch, as it read at the start: the house serves the
    // games from its first tick when it is on and nothing is in the way.
    {
        let unable = fair_only_unable(&hub);
        match hub.fair_only.start_line(unable) {
            Some(line) if unable.is_some() && hub.fair_only.wanted() => eprintln!("{line}"),
            Some(line) => println!("{line}"),
            None => {}
        }
        sync_fair_only(&hub);
    }
    // 📖 The wallet lease asks the same switch before a saved bundle of a
    // listing's or a knock's goes to the peers again (chia_publish.rs
    // `Resend`): turned off, LIST ME stops those too, in this run and after
    // a restart.
    #[cfg(feature = "chia-publish")]
    chia_publish::WALLET_LEASE.ask_list_me({
        let hub = hub.clone();
        move || hub.list_me.on()
    });

    // 🖥️ The desktop app's channel thread, once the hub exists: its ops
    // read the wallet's key, meta and switch there (the startup wallet is
    // already in it), and a request the app sent sooner waits in the pipe.
    // The channel goes live (a mainnet mint may count on it) once the
    // thread has answered the app's first request, usually the hello the
    // app sends at spawn. Nothing starts while the channel is off.
    {
        let hub_shell = hub.clone();
        let rt = tokio::runtime::Handle::current();
        shell_channel::spawn(move |op| shell_answer(&hub_shell, &rt, op));
    }

    // 💾 C4/B restore: load persisted room docs and serve them from boot.
    // A visitor can cold-join a room whose owner's machine rebooted, as long
    // as this node is running — no browser required (C2 answers SyncStep1).
    {
        let restored = load_persisted_rooms();
        if !restored.is_empty() {
            let mut rooms = hub.rooms.lock().unwrap();
            let mut ok = 0usize;
            for (room_id, bytes) in restored {
                // 🛑 A snapshot whose bytes a page would refuse (e.g. a non-UTF-8
                // string merged before this guard existed, re-emitted whole by
                // encode_diff_v1) must not reach Update::decode_v1 — it would crash
                // the node on boot. Re-validate on the raw bytes first; a refused
                // snapshot takes the corrupt-snapshot branch (fresh doc, file kept).
                if let Some(reason) = ingest_parity::pages_refuse(&bytes) {
                    REFUSED_INGEST.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    eprintln!("💾 room persist: snapshot for {room_id} refused ({reason:?}) — starting fresh (file kept for inspection)");
                    continue;
                }
                let doc = Doc::new();
                let applied = Update::decode_v1(&bytes)
                    .ok()
                    .and_then(|u| doc.transact_mut().apply_update(u).ok())
                    .is_some();
                if !applied {
                    eprintln!("💾 room persist: corrupt snapshot for {room_id} — starting fresh (file kept for inspection)");
                    continue;
                }
                // A persisted room was served when saved — keep serving.
                let is_here = the_room_is_in(&doc.transact());
                rooms.entry(room_id.clone()).or_insert_with(|| Room { doc, served: true, is_here, ..Room::new() });
                ok += 1;
            }
            if ok > 0 {
                println!("💾 Restored {ok} persisted room doc(s) — serving from boot (rooms survive node restarts)");
            }
        }
    }

    // #231 P6a: a restored cap is kept only for a room whose doc restored too.
    // A cap written before the room's first 15 s snapshot, or left behind by a
    // corrupt or deleted doc, would otherwise have the watcher polling and the
    // publisher spending for a room this node does not serve.
    #[cfg(feature = "chia-read")]
    {
        let rooms = hub.rooms.lock().unwrap();
        let mut caps = hub.chia_rooms.lock().unwrap();
        let orphans: Vec<String> = caps.keys().filter(|room| !rooms.contains_key(*room)).cloned().collect();
        for room in &orphans {
            caps.remove(room);
            eprintln!("💾 cap persist: room {room} has a cap but no restored doc — cap not restored (the browser re-sends it)");
        }
    }

    // 💾 C4/B saver: every 15 s, snapshot each SERVED room's doc and write it
    // when its content actually changed (blake3 dedup — idle rooms cost one
    // encode, no IO). Encode happens under the rooms lock (cheap: docs are
    // small, chat is capped in-doc), file IO after dropping it.
    {
        let hub_persist = hub.clone();
        tokio::spawn(async move {
            let mut last_hash: HashMap<String, [u8; 32]> = HashMap::new();
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(15)).await;
                let snapshots = served_snapshots(&hub_persist.rooms).await;
                for (room_id, snapshot) in snapshots {
                    if snapshot.is_empty() {
                        continue; // never persist an empty doc over a good file
                    }
                    let hash = *blake3::hash(&snapshot).as_bytes();
                    if last_hash.get(&room_id) == Some(&hash) {
                        continue;
                    }
                    persist_room_doc(&room_id, &snapshot);
                    last_hash.insert(room_id, hash);
                }
            }
        });
    }

    // ⛓️ ChiaHub (chia-publish): the publisher's heartbeat, this node's
    // listing, knocks and beacon (`chia_publish::heartbeat_loop`). Started
    // here when the wallet loaded at startup; the Bank's TURN ON starts it
    // later (`turn_wallet`).
    #[cfg(feature = "chia-publish")]
    if let Some(chia_sk) = chia_heartbeat_sk.clone() {
        start_publisher(&hub, &iroh_endpoint, chia_sk);
    }

    // ⛓️ #231 P1: the WATCHER — beat-aligned reads of every readable room's hints
    // and hold-dials toward the members they describe (the symmetric trigger:
    // the host dials the joiner back). On by default (D3: reads are free);
    // SSF_CHIA_WATCH=0 turns it off, and so does Chia off (`chia_plan`).
    #[cfg(feature = "chia-read")]
    if chia_plan.watcher {
        let hub_w = hub.clone();
        let iroh_w = iroh_endpoint.clone();
        tokio::spawn(async move {
            chia_watch::watch_loop(hub_w, iroh_w).await;
        });
    }

    // M5.1: the node's first-ever liveness — a heartbeat loop that pings mesh
    // neighbors, prunes silent ones, and (M5.3) chooses the bounded neighbor set
    // anew. Spawned once, iterates every room each tick.
    let hub_heartbeat = hub.clone();
    let iroh_heartbeat = iroh_endpoint.clone();
    tokio::spawn(async move {
        mesh_maintenance_loop(hub_heartbeat, iroh_heartbeat).await;
    });
    tokio::spawn(tell_links_loop(hub.clone()));
    // 📞 The looks at the address records of the computers that are not
    // called for now (calls.rs). Nothing without a DHT client.
    tokio::spawn(look_for_those_not_called(hub.clone(), iroh_endpoint.clone()));
    // 📞 And one call an hour to whoever is not linked, at the moment that the
    // two computers have in common.
    let clock = calls::Clock::by(std::env::var("SSF_CALLS_TEST_CLOCK").ok().as_deref(), dht_bootstrap.is_some());
    tokio::spawn(call_at_their_minute(hub.clone(), iroh_endpoint.clone(), clock));
    // 🚪 And the knocks on those who did not answer, by a clock of their own.
    #[cfg(feature = "chia-read")]
    tokio::spawn(knock_on_those_who_did_not_answer(hub.clone()));

    // 🏠 The house's loop (house.rs). On a stop signal it steps down
    // (stop_on_signal): the tables it runs go on Friendly with no void.
    if hub.house.is_some() {
        let hub_house = hub.clone();
        tokio::spawn(async move {
            house_loop(hub_house).await;
        });
    }
    tokio::spawn(stop_on_signal(hub.clone()));

    // 🚏 Ferries keep to their timetable with nobody in the game.
    #[cfg(all(feature = "house-fold", feature = "chia-read"))]
    if fold_switched_off(std::env::var("SSF_FERRY_KEEPER").ok().as_deref()) {
        println!("🚏 Ferry keeper off (SSF_FERRY_KEEPER)");
    } else {
        tokio::spawn(ferry_keeper::run(hub.clone(), iroh_endpoint.clone()));
    }

    // 📌 #315: the board-bundle lane — seal this node's rooms' boards, tell
    // every connected peer what we carry, hand our tabs what others sealed.
    // On by default; SSF_BOARD_BUNDLES=0 turns it off.
    #[cfg(feature = "chia-read")]
    if board_bundles::enabled() {
        let held = hub.board_bundles.lock().unwrap().store.len();
        println!("📌 Board bundles on — carrying {held} sealed bundle(s) from the last run (board-bundles/)");
        let hub_boards = hub.clone();
        tokio::spawn(async move {
            board_bundle_loop(hub_boards).await;
        });
    }

    // 📦🏠 The room's host keeps copies of what its rooms' TVs played
    // (blob_lane.rs): rooms its own page said it hosts, under a cap and a
    // daily budget.
    if let Some(lane) = hub.blobs.clone() {
        blob_lane::spawn_host_copier(lane, hub.clone(), iroh_endpoint.clone());
    }

    // Start background HTTP API for local certificate fingerprint requests.
    // The endpoint handle lets each request refresh direct-addr hints LIVE —
    // the router's port, QAD-observed and external addresses appear minutes
    // after startup and must reach invites (🐛 0.16.0: hints were a stale
    // startup snapshot, so port-mapped public addresses never made it out).
    let hub_http = hub.clone();
    let iroh_http = iroh_endpoint.clone();
    tokio::spawn(async move {
        start_http_api_server(hub_http, iroh_http).await;
    });

    // 🚪 The DHT knock's holder side: look this node's knock points up and
    // open toward whoever knocked (dht_knock.rs).
    // 🤝 And the rooms' lists: this computer listed in the rooms it holds,
    // and the way into a room through any other that is (room_list.rs).
    #[cfg(feature = "chia-read")]
    if hub.dht_knock.is_some() {
        tokio::spawn(dht_knock::run_holder(hub.clone(), iroh_endpoint.clone()));
        tokio::spawn(room_list::run(hub.clone(), iroh_endpoint.clone()));
    }

    // Start background Iroh Inbound connection acceptance loop
    let hub_iroh = hub.clone();
    let iroh_clone = iroh_endpoint.clone();
    tokio::spawn(async move {
        if let Err(e) = run_iroh_listener(hub_iroh, iroh_clone).await {
            eprintln!("⚠️ Iroh listener closed with error: {:?}", e);
        }
    });

    // Start WebTransport listener
    println!("🌌 WebTransport active, awaiting local tab on port {}", listen_port);
    if let Err(e) = run_wt_listener(hub, wt_endpoint, iroh_endpoint).await {
        eprintln!("⚠️ WebTransport server error: {:?}", e);
    }

    Ok(())
}

async fn run_wt_listener(
    hub: SharedHub,
    endpoint: WtEndpoint<wtransport::endpoint::endpoint_side::Server>,
    iroh_ep: IrohEndpoint,
) -> Result<()> {
    loop {
        let incoming = endpoint.accept().await;
        // A failed handshake is a per-CLIENT failure — log it and keep
        // accepting. `?` here killed the whole listener: one bad dial (the
        // classic case: a browser Retry carrying a pre-restart cert hash in
        // serverCertificateHashes) permanently deafened the node to every
        // future tab until the process was restarted.
        let request = match incoming.await {
            Ok(req) => req,
            Err(e) => {
                eprintln!("⚠️ WT session request failed (client handshake) — still accepting: {:?}", e);
                continue;
            }
        };
        let connection = match request.accept().await {
            Ok(conn) => conn,
            Err(e) => {
                eprintln!("⚠️ WT accept failed mid-handshake — still accepting: {:?}", e);
                continue;
            }
        };
        let remote_addr = connection.remote_address();
        println!("🤝 Local browser session secured from {}", remote_addr);

        let hub_clone = hub.clone();
        let iroh_clone = iroh_ep.clone();
        tokio::spawn(async move {
            if let Err(e) = handle_wt_connection(hub_clone, connection, iroh_clone).await {
                eprintln!("⚠️ Local peer connection closed with error ({}): {:?}", remote_addr, e);
            }
        });
    }
}

async fn handle_wt_connection(
    hub: SharedHub,
    connection: Connection,
    iroh_ep: IrohEndpoint,
) -> Result<()> {
    // Reclaim the connection on exit (issue #60 review): drop it from every
    // room's local_connections so the node doesn't accumulate dead browser
    // connections. Each staged-room-list prefetch is its own WT connection;
    // without this, room changes / reloads leak them for the node's lifetime
    // and dead entries draw doomed tick/ysync fan-out sends.
    let remote_addr = connection.remote_address();
    let result = handle_wt_connection_inner(hub.clone(), connection, iroh_ep).await;
    {
        let mut rooms = hub.rooms.lock().unwrap();
        for room in rooms.values_mut() {
            room.local_connections.remove(&remote_addr);
            room.named.remove(&remote_addr);
        }
    }
    result
}

async fn handle_wt_connection_inner(
    hub: SharedHub,
    connection: Connection,
    iroh_ep: IrohEndpoint,
) -> Result<()> {
    let remote_addr = connection.remote_address();
    #[cfg(feature = "chia-read")]
    let page_caps = Arc::new(room_list::PageCaps::default());
    let chosen_room: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    // 0.23.0 tick identity (issue #22): every movement tick this tab originates
    // is tagged with an 8-byte lane id (node id ‖ tab addr) so receiving
    // browsers key remote players correctly instead of aliasing them.
    let tab_lane_id = tick_lane_id(&[iroh_ep.id().as_bytes(), remote_addr.to_string().as_bytes()]);

    loop {
        tokio::select! {
            // UDP Datagram movement ticks routing over Iroh direct addresses
            dg = connection.receive_datagram() => {
                let datagram = dg?;
                if datagram.len() == 13 {
                    // M5.2: seed our OWN outgoing tick in the tick-dedup cache before
                    // it enters the mesh, so a multi-hop cycle can't echo it back into
                    // us as a phantom "remote" tick (or get re-relayed). Seeded here,
                    // before the rooms lock, so the two caches never nest.
                    hub.tick_seen
                        .lock()
                        .unwrap()
                        .check_and_insert(tick_seen_key(&tab_lane_id, &datagram));
                    let room_id_snapshot = chosen_room.lock().unwrap().clone();
                    if let Some(ref room_id) = room_id_snapshot {
                        let rooms = hub.rooms.lock().unwrap();
                        if let Some(room) = rooms.get(room_id) {
                            // Local clients get [8B sender lane id][13B tick] (0.23.0 wire)
                            let mut addressed = Vec::with_capacity(8 + datagram.len());
                            addressed.extend_from_slice(&tab_lane_id);
                            addressed.extend_from_slice(&datagram);
                            for (&addr, peer_conn) in &room.local_connections {
                                if addr != remote_addr {
                                    let _ = peer_conn.send_datagram(&addressed[..]);
                                }
                            }
                            // M5.2: inject the local tick into the mesh with a FULL TTL.
                            // node→node ticks carry [TTL][8B origin lane id][13B tick];
                            // each relay hop decrements TTL and the tick-dedup cache
                            // kills loops, so a spoke several nodes out finally sees us
                            // (was hop-1-capped). Fan out to the bounded NEIGHBOR set
                            // only (M5.3 in_mesh) — at N ≤ D_HIGH that is every peer.
                            for (_, member) in room.remote_peers.iter().filter(|(_, m)| m.in_mesh) {
                                let mut relayed = Vec::with_capacity(1 + 8 + datagram.len());
                                relayed.push(TICK_TTL_INIT);
                                relayed.extend_from_slice(&tab_lane_id);
                                relayed.extend_from_slice(&datagram);
                                let _ = member.conn.send_datagram(relayed.into());
                            }
                        }
                    }
                } else if is_tab_media(&datagram) && media_lane_on() {
                    // 📞 A call's sound frame: on to the room's other tabs and
                    // linked nodes, as a tick goes (seeded in the dedup first).
                    hub.tick_seen
                        .lock()
                        .unwrap()
                        .check_and_insert(tick_seen_key(&tab_lane_id, &datagram));
                    let room_id_snapshot = chosen_room.lock().unwrap().clone();
                    if let Some(ref room_id) = room_id_snapshot {
                        let rooms = hub.rooms.lock().unwrap();
                        if let Some(room) = rooms.get(room_id) {
                            let to_tabs = tab_media(&tab_lane_id, &datagram);
                            for (&addr, peer_conn) in &room.local_connections {
                                if addr != remote_addr {
                                    let _ = peer_conn.send_datagram(&to_tabs[..]);
                                }
                            }
                            let to_nodes = mesh_media(TICK_TTL_INIT, &tab_lane_id, &datagram);
                            for (_, member) in room.remote_peers.iter().filter(|(_, m)| m.in_mesh) {
                                let _ = member.conn.send_datagram(to_nodes.clone().into());
                            }
                        }
                    }
                } else if datagram.starts_with(b"ping") {
                    let _ = connection.send_datagram(b"pong");
                }
            }
            // Bidirectional synchronisation streams
            stream = connection.accept_bi() => {
                let (send, mut recv) = stream?;
                let hub_clone = hub.clone();
                let remote_addr_inner = remote_addr;
                let mut room_id_inner = chosen_room.lock().unwrap().clone();
                let connection_clone = connection.clone();
                let chosen_room_inner = chosen_room.clone();
                let iroh_clone = iroh_ep.clone();
                #[cfg(feature = "chia-read")]
                let page_caps_inner = page_caps.clone();

                tokio::spawn(async move {
                    // P1.2 (issue #60): the peer dial runs in its own retrying task
                    // (dial_peer_with_retry) so a slow hole-punch never blocks this
                    // ysync reader. That task and this loop BOTH write to the stream's
                    // `send` half (bridge status vs. SyncStep2 responses), so share it
                    // behind an async Mutex — each writer holds the lock across a whole
                    // framed message, so frames never interleave.
                    let send = std::sync::Arc::new(tokio::sync::Mutex::new(send));
                    // The computers this stream has named in its dial hints: one
                    // already linked in the room is answered `connected` here,
                    // once (NamedOnStream).
                    let mut named = NamedOnStream::default();
                    // 🦊 Whether this stream was told the lane its page's ticks
                    // go out on (`write_lane_envelope`): once, at its first sync.
                    let mut lane_told = false;
                    let mut length_buf = [0u8; 4];
                    loop {
                        if let Err(_) = recv.read_exact(&mut length_buf).await {
                            break;
                        }
                        let len = u32::from_le_bytes(length_buf) as usize;
                        let mut payload_buf = vec![0u8; len];
                        if let Err(_) = recv.read_exact(&mut payload_buf).await {
                            break;
                        }

                        let envelope: SsfEnvelope = match serde_json::from_slice(&payload_buf) {
                            Ok(env) => env,
                            _ => break,
                        };

                        if room_id_inner.is_none() {
                            room_id_inner = Some(envelope.room.clone());
                            *chosen_room_inner.lock().unwrap() = room_id_inner.clone();
                            let mut rooms = hub_clone.rooms.lock().unwrap();
                            let room = rooms.entry(envelope.room.clone()).or_insert_with(|| {
                                println!("🎨 Registering new room document: {}", envelope.room);
                                Room::new()
                            });
                            room.local_connections.insert(remote_addr_inner, connection_clone.clone());
                            // C2 (room durability): a LOCAL browser bound this room, so this
                            // node's replica may ANSWER relayed SyncStep1s — and keeps doing
                            // so after the browser closes (the "owner left the browser but
                            // not the machine" fix). Sticky by design.
                            room.served = true;
                            // 🤝 Whoever loads the game again may do it because something is
                            // missing.
                            ask_one_again(room);
                        }

                        // ChiaHub C1 Slice 3: a `cap` envelope from the LOCAL browser
                        // carries this room's key + flags (public-room = N8 guard,
                        // share-card = P6b) so the node can derive the room's chia
                        // lookup hint and open the records read under it. Consumed locally and
                        // NEVER relayed to remote peers (the room key must not leave this
                        // machine) — hence the early `continue`. Read side, so the
                        // default build ingests it with no runtime switch (#231 D3).
                        if envelope.kind == "cap" {
                            #[cfg(feature = "chia-read")]
                            {
                                // The WebTransport listener binds every interface (remote
                                // browsers dial nodes too), so "local" is checked, not
                                // assumed: a cap from anywhere but loopback is dropped. A
                                // remote session could otherwise hand us a key of ITS
                                // choosing marked private and armed, and have this node
                                // publish its addresses under it — or out-sequence the
                                // local browser's caps for a room.
                                if chia_rooms::cap_source_is_local(&remote_addr_inner) {
                                    // #231 P6a: the cap outlives the process, beside the room
                                    // doc — written while the room map is still locked, so two
                                    // caps on two streams land on disk in acceptance order and
                                    // a restart never restores the stale one.
                                    // Under the card gate: a card batch that read this
                                    // room's posture finishes its sends before the new
                                    // cap lands (see `HubState::card_gate`).
                                    let _gate = hub_clone.card_gate.lock().await;
                                    let accepted = chia_rooms::ingest_room_cap(
                                        &hub_clone.chia_rooms,
                                        &envelope.room,
                                        &envelope.payload,
                                        chia_rooms::persist_room_cap,
                                    );
                                    // 🤝 The switch for the rooms' lists is about this
                                    // computer: it is heard also where the room keeps
                                    // the cap it has.
                                    if let Some((on, seq)) = chia_rooms::cap_lists_computer(&envelope.payload) {
                                        hub_clone.room_list.heard(&page_caps_inner, on, seq);
                                        room_list::nudge();
                                    }
                                    // 🚪 The player waits for this room, the page says:
                                    // for half an hour a knock for it goes ahead of this
                                    // node's other writes, first the one on the computer
                                    // its pass names first (`chia_knock::KnockAsks`).
                                    if let Some(named) = chia_rooms::cap_awaited(accepted.as_ref(), &envelope.payload) {
                                        hub_clone.knock_asks.lock().unwrap().ask(&envelope.room, named, chia_knock::Moment::now());
                                    }
                                    // 📌 A room key arrived: its board can be sealed and
                                    // its tabs handed what others sealed, now. 🤝 And the
                                    // room's list can be read.
                                    if accepted.is_some() {
                                        board_bundles::nudge();
                                        room_list::nudge();
                                    }
                                    // #231 P6b: the cards the room's pass carries for its
                                    // members, filed like a card handed over a live
                                    // connection — only where the room's cards may be used
                                    // (`may_use_cards`: known private, or a first visit by
                                    // a private pass before the door docs synced), so a
                                    // public or bundled room's hints never fill the
                                    // address book.
                                    if accepted.as_ref().is_some_and(|cap| cap.may_use_cards()) {
                                        let filed = chia_rooms::file_member_cards(
                                            &hub_clone.peers,
                                            std::path::Path::new(chia_contact::PEERS_FILE),
                                            &iroh_clone.id(),
                                            &envelope.room,
                                            &envelope.payload,
                                            chia_resolve::unix_now(),
                                        );
                                        if filed > 0 {
                                            println!(
                                                "📇 {filed} member card(s) from room {}'s pass filed — {}",
                                                envelope.room,
                                                chia_rooms::card_filed_words(chia_strict::strict(), true)
                                            );
                                        }
                                        // And ours to the tabs, so the browser can carry it
                                        // in this room's passes (P6b): a live private cap
                                        // is the browser saying the room may have it — a
                                        // pass's word alone is not (`may_share_card`).
                                        if accepted
                                            .as_ref()
                                            .is_some_and(|cap| cap.hands_out_own_card(hub_clone.contact_key_durable, chia_contact::share_card_enabled()))
                                        {
                                            broadcast_own_card(&hub_clone, &envelope.room).await;
                                        }
                                    }
                                } else {
                                    eprintln!(
                                        "⛓️ ChiaHub lane: ignoring a room cap from a non-loopback browser session ({remote_addr_inner}) — caps are the LOCAL browser's alone"
                                    );
                                }
                            }
                            continue;
                        }

                        // ⛓️🥣 A `faucet` request from the LOCAL browser (the dish's
                        // status / take / give). The browser opens one stream per
                        // request, like `cap`, so it is served inline here and answered
                        // on the same stream; never relayed. Loopback-only for the same
                        // reason as `cap`: a remote session could otherwise spend from
                        // THIS node's wallet or claim to its address.
                        if envelope.kind == "faucet" {
                            #[cfg(feature = "chia-read")]
                            {
                                let reply = if chia_rooms::cap_source_is_local(&remote_addr_inner) {
                                    let ctx = faucet_context(&hub_clone);
                                    chia_faucet::handle_request(&ctx, &envelope.room, &envelope.payload).await
                                } else {
                                    eprintln!(
                                        "⛓️🥣 faucet: refusing a request from a non-loopback browser session ({remote_addr_inner})"
                                    );
                                    chia_faucet::FaucetReply::refused("faucet requests are the LOCAL browser's alone")
                                };
                                let mut s = send.lock().await;
                                let _ = write_local_reply(&mut *s, "faucet", &envelope.room, envelope.seq, &reply).await;
                                // One request per stream: FIN our side after the reply so the
                                // browser's reader ends cleanly; its own FIN ends this loop at the
                                // next read (it closes its writer after the single frame).
                                let _ = s.finish().await;
                            }
                            continue;
                        }

                        // ⛓️💳 A `pay` request from the LOCAL browser (chia_pay.rs): sign,
                        // send or look up a payment between players. One per stream and
                        // loopback-only, as `faucet`: it spends from THIS node's wallet.
                        if envelope.kind == "pay" {
                            #[cfg(feature = "chia-read")]
                            {
                                let reply = if chia_rooms::cap_source_is_local(&remote_addr_inner) {
                                    let ctx = faucet_context(&hub_clone);
                                    chia_pay::handle_request(&ctx, &envelope.room, &envelope.payload).await
                                } else {
                                    eprintln!(
                                        "⛓️💳 pay: refusing a request from a non-loopback browser session ({remote_addr_inner})"
                                    );
                                    chia_pay::PayReply::refused(chia_network::net(), "pay requests are the LOCAL browser's alone")
                                };
                                let mut s = send.lock().await;
                                let _ = write_local_reply(&mut *s, "pay", &envelope.room, envelope.seq, &reply).await;
                                let _ = s.finish().await;
                            }
                            continue;
                        }

                        // ⛓️🤝 An `offer` request from the LOCAL browser (chia_offer.rs):
                        // make, check, take or take back an offer, or look what
                        // became of some. As `pay`: one per stream, loopback-only.
                        if envelope.kind == "offer" {
                            #[cfg(feature = "chia-read")]
                            {
                                let reply = if chia_rooms::cap_source_is_local(&remote_addr_inner) {
                                    let ctx = faucet_context(&hub_clone);
                                    chia_offer::handle_request(&ctx, &envelope.payload).await
                                } else {
                                    eprintln!(
                                        "⛓️🤝 offer: refusing a request from a non-loopback browser session ({remote_addr_inner})"
                                    );
                                    chia_offer::OfferReply::refused(chia_network::net(), "offer requests are the LOCAL browser's alone")
                                };
                                let mut s = send.lock().await;
                                let _ = write_local_reply(&mut *s, "offer", &envelope.room, envelope.seq, &reply).await;
                                let _ = s.finish().await;
                            }
                            continue;
                        }

                        // ⛓️📜 A `shares` request from the LOCAL browser
                        // (chia_shares.rs): make a company's shares, look up whose
                        // they are, send some on, or show whose a wallet is. As
                        // `offer`: one per stream, loopback-only.
                        if envelope.kind == "shares" {
                            #[cfg(feature = "chia-read")]
                            {
                                let reply = if chia_rooms::cap_source_is_local(&remote_addr_inner) {
                                    let ctx = faucet_context(&hub_clone);
                                    chia_shares::handle_request(&ctx, &envelope.payload).await
                                } else {
                                    eprintln!(
                                        "⛓️📜 shares: refusing a request from a non-loopback browser session ({remote_addr_inner})"
                                    );
                                    chia_shares::SharesReply::refused(chia_network::net(), "shares requests are the LOCAL browser's alone")
                                };
                                let mut s = send.lock().await;
                                let _ = write_local_reply(&mut *s, "shares", &envelope.room, envelope.seq, &reply).await;
                                let _ = s.finish().await;
                            }
                            continue;
                        }

                        // 🦊 The page is told, once, the lane id its own ticks carry to
                        // the room's other pages, so it can say in the room doc which
                        // fox on the wire is its player's. On the sync stream only:
                        // a `cap`, `faucet`, `pay`, `offer` or `shares` stream reads
                        // its one reply and closes.
                        if envelope.kind == "ysync" && !lane_told {
                            lane_told = true;
                            let mut s = send.lock().await;
                            let _ = write_lane_envelope(&mut *s, &envelope.room, &tab_lane_id).await;
                        }

                        // 📞 Whom the page names in the room stands until its
                        // next word.
                        keep_named(&hub_clone, &remote_addr_inner, &envelope);

                        // Dial a newly-advertised peer OFF this reader loop (issue #60
                        // symptoms 2 + 4): a hole-punch can take minutes, and dialing
                        // inline stalled every following ysync frame on this stream —
                        // the joiner's document (owner/name/players) never converged
                        // while the dial hung. dial_peer_with_retry backs off, binds
                        // the room, and reports status through the channel above.
                        if let Some(ref target_node_id_str) = envelope.iroh_node_id {
                            if let Ok(target_pub_key) = target_node_id_str.parse::<PublicKey>() {
                                // Self-dial guard (item D): the browser may list our OWN node
                                // in its member hints; never spend a dial ladder on ourselves.
                                let needs_dial = target_pub_key != iroh_clone.id() && {
                                    let rooms = hub_clone.rooms.lock().unwrap();
                                    rooms
                                        .get(&envelope.room)
                                        .map(|room| !room.remote_peers.contains_key(&target_pub_key))
                                        .unwrap_or(false)
                                };
                                // Single-flight (issue #60): claim the dial before
                                // spawning. Without this, a slow hole-punch keeps
                                // needs_dial=true and every subsequent browser
                                // envelope carrying this target spawns another dial
                                // ladder — a connection storm + leaked peer loops.
                                // 📞 But no pause after a dial that nobody answered
                                // where a dial pays: it keeps this home's router
                                // open toward a computer that may be back any
                                // moment. One that came back after a few minutes
                                // was linked after 0.4 to 20 s, and with pauses
                                // after 45 to 95 s (brainstorming/MEASUREMENTS/
                                // 2026-12-28-calls-to-computers-that-are-off.md).
                                // Where it does not pay, the computer's address
                                // record on the DHT is looked at instead, and it
                                // is dialed when that says something new
                                // (calls.rs).
                                let may = needs_dial
                                    && may_call(&hub_clone, target_pub_key, &envelope.room, || envelope.how_to_the_first(&hub_clone.configured_relays));
                                let claimed_dial = may && hub_clone.dialing.lock().unwrap().insert(target_pub_key);
                                // Already linked, or not called for now: no dial
                                // begins, so no dial reports. The page is told
                                // here, at this stream's first naming of the
                                // computer (NamedOnStream). 📞 Where a call may
                                // begin and another's dial has the computer, the
                                // naming waits for that dial to end.
                                if target_pub_key != iroh_clone.id() {
                                    let linked = linked_in_room(&hub_clone, &envelope.room, &target_pub_key);
                                    tell_owed(&send, &envelope.room, target_node_id_str, named.owed(target_pub_key, linked, needs_dial && !may, may && !claimed_dial));
                                }
                                if claimed_dial {
                                    if !hub_clone.unanswered.lock().unwrap().contains(&target_pub_key) {
                                        println!("📡 Dispatching Iroh Dial to remote peer key: {}", target_node_id_str);
                                    }
                                    let hub_dial = hub_clone.clone();
                                    let iroh_dial = iroh_clone.clone();
                                    let how = envelope.how_to_the_first(&hub_clone.configured_relays);
                                    let target_dial = target_node_id_str.clone();
                                    let send_dial = send.clone();
                                    tokio::spawn(async move {
                                        dial_peer_with_retry(
                                            hub_dial,
                                            iroh_dial,
                                            how.room,
                                            target_pub_key,
                                            target_dial,
                                            how.relays,
                                            how.addrs,
                                            how.tier,
                                            Some(send_dial),
                                        )
                                        .await;
                                    });
                                }
                            }
                        }

                        // M4: bootstrap-dial EVERY OTHER member hint too — not just the
                        // primary iroh_node_id above. If the primary host is unreachable,
                        // another reachable member still bootstraps us, and the node learns
                        // the whole roster (was memberHints[0]-only, a single point of dial
                        // failure); transitive gossip then meshes the rest. Each dial is
                        // single-flight guarded and tiered as a room co-member (TIER_ROOM).
                        if let Some(member_hints) = envelope.iroh_member_hints.clone() {
                            for mh in member_hints {
                                let mk = match mh.iroh_node_id.parse::<PublicKey>() {
                                    Ok(k) if k != iroh_clone.id() => k,
                                    _ => continue,
                                };
                                let needs_dial = {
                                    let rooms = hub_clone.rooms.lock().unwrap();
                                    rooms.get(&envelope.room).map(|r| !r.remote_peers.contains_key(&mk)).unwrap_or(true)
                                };
                                // 📞 By the same rule as the first one (calls.rs).
                                let may = needs_dial
                                    && may_call(&hub_clone, mk, &envelope.room, || envelope.how_to(&mh));
                                let claimed = may && hub_clone.dialing.lock().unwrap().insert(mk);
                                // Already linked or not called for now, as for the
                                // first computer above. A computer named both ways
                                // is told once: the set is the stream's.
                                tell_owed(&send, &envelope.room, &mh.iroh_node_id, named.owed(mk, linked_in_room(&hub_clone, &envelope.room, &mk), needs_dial && !may, may && !claimed));
                                if claimed {
                                    let hub_m = hub_clone.clone();
                                    let iroh_m = iroh_clone.clone();
                                    let how = envelope.how_to(&mh);
                                    let target_m = mh.iroh_node_id.clone();
                                    tokio::spawn(async move {
                                        dial_peer_with_retry(
                                            hub_m, iroh_m, how.room, mk, target_m, how.relays, how.addrs, how.tier, None,
                                        )
                                        .await;
                                    });
                                }
                            }
                        }

                        // Slice 2 verify-before-apply: under SSF_REQUIRE_SIG=reject a forged
                        // (signed-but-invalid) ysync is dropped BEFORE relay + merge; warn
                        // only logs it. The dial above is reachability (gated by M5.0), not
                        // state, so it's left to run.
                        if envelope.kind == "ysync" && sig_should_drop(&envelope, "wt-in") {
                            continue;
                        }

                        // 🛑 Refuse a v1 update every page refuses (non-UTF-8 string,
                        // deep Any, over-long length, bad content/type ref) BEFORE it is
                        // relayed, retained, seeded into the dedup cache or merged — and
                        // before the node ever decodes it (yrs 0.27.2 crashes on some of
                        // these). One bad frame must not drop the peer's good later ones,
                        // so continue the reader loop.
                        if ysync_ingest_drop(&envelope, "wt-in", "browser") {
                            continue;
                        }

                        // What a page says of the room's state is merged into this node's
                        // copy first: whom it goes to depends on whether it is news.
                        let room_id = room_id_inner.as_ref().unwrap();
                        let step = sync_step(&envelope);
                        let news = merge_state(&hub_clone, room_id, &envelope).await;
                        // This node answers its page as well (below). Does that do?
                        let answered = step == Some(Step::Question) && holds_the_room(&hub_clone, room_id, &iroh_clone.id().to_string()).await;

                        // Relayer/Bridge Pipeline: Forward stream updates over Iroh P2P to
                        // the bounded NEIGHBOR set (M5.3 in_mesh) — was ALL remote_peers.
                        // At N ≤ D_HIGH every peer is in_mesh.
                        let peers: Vec<iroh::endpoint::Connection> = {
                            let mut rooms = hub_clone.rooms.lock().unwrap();
                            rooms.get_mut(room_id).map(|room| page_frame_targets(room, &envelope.author, step, news, answered)).unwrap_or_default()
                        };
                        let local_direct_hints = {
                            let fp = hub_clone.fingerprint.lock().unwrap();
                            fp.iroh_direct_addrs.clone()
                        };
                        let local_relay_hints = hub_clone.configured_relays.clone();

                        // Record browser-originated envelopes in the relay-dedup cache so a
                        // mesh echo can never re-enter this node as "new" (0.18.0 hub relay).
                        let self_id_str = iroh_clone.id().to_string();
                        {
                            let key = envelope_seen_key(&self_id_str, room_id, envelope.seq, &envelope.payload);
                            hub_clone.seen_envelopes.lock().unwrap().check_and_insert(key);
                        }

                        // M5.4: retain browser-originated ysync too, so THIS origin node can
                        // answer an IWANT for its OWN updates — not only relayed ones.
                        if envelope.kind == "ysync" {
                            let id = envelope_msg_id(&envelope.author, envelope.seq, &envelope.payload);
                            if let Some(room) = hub_clone.rooms.lock().unwrap().get_mut(room_id) {
                                room.retained.put(id, payload_buf.clone());
                            }
                        }

                        for peer_conn in peers {
                            let mut env_copy = envelope.clone();
                            // Append our own node ID to make tracking back-and-forth handshakes seamless
                            env_copy.iroh_node_id = Some(self_id_str.clone());
                            env_copy.iroh_relay_urls = if local_relay_hints.is_empty() {
                                None
                            } else {
                                Some(local_relay_hints.clone())
                            };
                            env_copy.iroh_direct_addrs = if local_direct_hints.is_empty() {
                                None
                            } else {
                                Some(local_direct_hints.clone())
                            };
                            let payload_bytes = serde_json::to_vec(&env_copy).unwrap();
                            let l_bytes = (payload_bytes.len() as u32).to_le_bytes();

                            tokio::spawn(async move {
                                if let Ok((mut send_stream, _recv_stream)) = peer_conn.open_bi().await {
                                    let _ = send_stream.write_all(&l_bytes).await;
                                    let _ = send_stream.write_all(&payload_bytes).await;
                                    // finish() = graceful FIN. Without it, dropping the send stream
                                    // RESETs it and the peer's read can get the reset before the
                                    // frame — silently dropping relayed ysync state (the cross-
                                    // internet host->joiner furniture/roster sync bug). quinn
                                    // retains + delivers the finished stream's data after the drop.
                                    let _ = send_stream.finish();
                                }
                            });
                        }

                        // Fan out to SIBLING local tabs on this node (issue #60):
                        // the remote path already forwards to local browsers
                        // (handle_iroh_connection), but a browser-originated ysync
                        // UPDATE was only relayed to remote peers + merged into the
                        // node doc — never to other tabs on the SAME node. So two
                        // tabs / two players on one machine synced movement (the tick
                        // lane fans out to local_connections) but NOT room state
                        // (chat, players, games, furniture). The ORIGINAL envelope
                        // goes to every local connection except the sender; the
                        // receiver applies it as a server-origin update and never
                        // re-emits, so there is no echo. Only UPDATE/SyncStep2 frames
                        // are forwarded — a SyncStep1 is a per-tab handshake request
                        // and forwarding it would make siblings answer it spuriously.
                        if matches!(step, Some(Step::Answer | Step::Change)) {
                            send_to_pages(&hub_clone, room_id, &envelope, Some(remote_addr_inner));
                        }

                        // This node answers its page too, from its own copy.
                        if step == Some(Step::Question) {
                            if let Some(answer) = answer(&hub_clone, room_id, &envelope, false).await {
                                let mut s = send.lock().await;
                                let _ = s.write_all(&(answer.len() as u32).to_le_bytes()).await;
                                let _ = s.write_all(&answer).await;
                            }
                        }
                    }
                });
            }
        }
    }
}

async fn run_iroh_listener(hub: SharedHub, endpoint: IrohEndpoint) -> Result<()> {
    println!("🔑 Unified Iroh Swarm listener online!");
    let me = endpoint.id();
    loop {
        let incoming = endpoint.accept().await;
        let incoming_conn = match incoming {
            Some(inc) => inc,
            None => continue,
        };

        // #231 P6a: how this Initial arrived — straight from an IP, or via a
        // relay — and whether its source address was validated, read before
        // the accept consumes the Incoming. The measured "inbound verified"
        // flag below needs exactly these two facts.
        let inbound_path = (incoming_conn.remote_addr(), incoming_conn.remote_addr_validated());

        // 📞 A dial for another computer gets no answer: that one answers it
        // (meant_for.rs). 🚪 An opening dial is one too, for nobody at all
        // (dht_knock.rs `opening_dial`): while a knock of ours is out, it is
        // kept where it came from.
        if meant_for::for_another(&incoming_conn, &me) {
            #[cfg(feature = "chia-read")]
            if note_opening(&hub, &inbound_path.0) {
                println!("🚪 DHT knock: a dial that is not for this computer came in, as an opening does (a knock of ours is out)");
            }
            incoming_conn.ignore();
            continue;
        }

        // Same per-client tolerance as run_wt_listener: a peer failing its
        // handshake must not tear down the swarm listener for everyone else.
        let accepting = match incoming_conn.accept() {
            Ok(acc) => acc,
            Err(e) => {
                eprintln!("⚠️ Iroh incoming accept failed — still listening: {:?}", e);
                continue;
            }
        };
        // Nor hold it up: one whose other end went away in the middle takes as
        // long as the endpoint waits for a sign of it.
        tokio::spawn(take_in(hub.clone(), endpoint.clone(), accepting, inbound_path));
    }
}

/// 🚪 An inbound dial that linked nothing came over `path`: where a knock of
/// ours is out, most likely the opening we asked for (dht_knock.rs). Whether it
/// is news.
#[cfg(feature = "chia-read")]
fn note_opening(hub: &SharedHub, path: &iroh::endpoint::IncomingAddr) -> bool {
    match (hub.dht_knock.as_ref().filter(|knock| knock.knock_out()), path) {
        (Some(knock), iroh::endpoint::IncomingAddr::Ip(from)) => knock.note_opening_from(*from),
        _ => false,
    }
}

/// One dial of another node's, from its handshake to its end. `inbound_path` is
/// how its first packet arrived ([`run_iroh_listener`]).
#[cfg_attr(not(feature = "chia-read"), allow(unused_variables))]
async fn take_in(hub: SharedHub, endpoint: IrohEndpoint, accepting: iroh::endpoint::Accepting, inbound_path: (iroh::endpoint::IncomingAddr, bool)) {
    let connection = match accepting.await {
        Ok(conn) => conn,
        Err(e) => {
            // 🚪 While a DHT knock of ours is out, the computer we knocked
            // on opens its router with a dial that cannot finish
            // (dht_knock.rs `opening_dial`): one on an older version names
            // nobody, and ends here, as it must. Where it came from is where
            // the holder's router lets a dial of ours back in: our own dial
            // goes there too.
            #[cfg(feature = "chia-read")]
            if hub.dht_knock.as_ref().is_some_and(dht_knock::KnockDht::knock_out) {
                note_opening(&hub, &inbound_path.0);
                println!("🚪 DHT knock: an inbound dial ended before it linked, as an opening dial does (a knock of ours is out); still listening");
                return;
            }
            eprintln!("⚠️ Iroh handshake failed — still listening: {:?}", e);
            return;
        }
    };
    let remote_id = connection.remote_id();
    println!("🚀 Inbound P2P Swarm handshake from peer: {}", remote_id);
    #[cfg(feature = "chia-read")]
    note_inbound_verified(&hub, remote_id, &inbound_path);
    // 🚪 A knocker's dial that lands ends the opening hold toward it.
    #[cfg(feature = "chia-read")]
    if let (Some(knock), iroh::endpoint::IncomingAddr::Ip(from)) = (hub.dht_knock.as_ref(), &inbound_path.0) {
        knock.note_landed(*from);
    }

    // 📦 A blob-lane connection is answered by the lane, under its serving
    // rule (a connected member of the blob's room), and never enters the
    // room machinery below.
    if connection.alpn() == iroh_blobs::ALPN {
        match hub.blobs.clone() {
            Some(lane) => lane.serve_connection(hub, connection).await,
            None => connection.close(0u32.into(), b"no blob lane"),
        }
        return;
    }

    // 🚪 For as long as this connection stands, no opening hold begins
    // toward the address it came from: the DHT goes on listing a knock
    // long after the knocker linked (dht_knock.rs).
    #[cfg(feature = "chia-read")]
    let _live_from = match &inbound_path.0 {
        iroh::endpoint::IncomingAddr::Ip(from) => dht_knock::KnockDht::live_from(&hub, *from),
        _ => None,
    };
    // Inbound-accepted: learn the room from the peer's first ysync stream.
    if let Err(e) = handle_iroh_connection(hub.clone(), connection, endpoint, None).await {
        eprintln!("⚠️ Swarm connection error with peer ({}): {:?}", remote_id, e);
    }
}

/// #231 P6a: an accepted connection whose Initial came DIRECTLY (no relay) from
/// a PUBLIC address, with that address validated, from a peer we were not
/// dialing — nor had dialed within [`DIAL_PINHOLE_GRACE`], nor sent an opening
/// dial toward (the DHT knock, dht_knock.rs) — is proof that this
/// node is reachable inbound on that address family — the only thing a
/// presence record's flag may claim. A connection that arrived through a relay,
/// from a LAN peer, or after our own dial Initials opened the pinhole (a dial
/// still running, or one that ended inside the grace: the NAT mapping it made
/// outlives the task, and the peer's own hole-punch Initials come through it)
/// proves nothing and sets nothing. The mark carries the chain peak the watcher
/// knows (0 when it has none, or none fresh enough to trust), so the publisher
/// can tell "this era" from "last era".
#[cfg(feature = "chia-read")]
fn note_inbound_verified(hub: &SharedHub, remote_id: PublicKey, path: &(iroh::endpoint::IncomingAddr, bool)) {
    let (addr, validated) = path;
    let iroh::endpoint::IncomingAddr::Ip(sa) = addr else { return };
    if !validated {
        return;
    }
    let public = match sa.ip() {
        std::net::IpAddr::V4(v4) => ipv4_is_public(v4),
        std::net::IpAddr::V6(v6) => ipv6_is_public(v6),
    };
    let now_mono = std::time::Instant::now();
    if !public || dialed_lately(hub, &remote_id, now_mono) {
        return;
    }
    // 🚪 Nor is one from an address an opening dial of ours went to lately
    // (dht_knock.rs): our own packets made the way in for it. The opening dial
    // names no peer (the DHT gave an address, not a node id), so this one is
    // judged by address.
    if hub.dht_knock.as_ref().is_some_and(|knock| knock.opened_lately(sa.ip(), now_mono)) {
        return;
    }
    let now = chia_resolve::unix_now();
    // A peak the watcher read too long ago (it or the peers down, maybe across
    // an era boundary) would date this mark into an era that has ended; an
    // unknown height makes the ledger judge by elapsed time instead.
    let height = hub.chia_peak.lock().unwrap().fresh(now).unwrap_or(0);
    let first_this_era = hub.inbound_verified.lock().unwrap().note(sa.is_ipv6(), height, now);
    if first_this_era {
        println!(
            "📡 inbound verified: an unsolicited direct {} connection from {} reached us — {}",
            if sa.is_ipv6() { "IPv6" } else { "IPv4" },
            sa.ip(),
            chia_contact::inbound_verified_words(chia_strict::strict())
        );
    }
}

/// How long after a dial task ends an inbound connection from its target still
/// counts as one we enabled: the UDP mapping our Initials opened in a NAT lives
/// on after the task (two minutes is the mapping lifetime RFC 4787 asks of a
/// NAT), and the peer's own Initials arrive through it. Only an inbound
/// connection from a peer we have not dialed in this long is unsolicited. A
/// reachable node that dialed the peer first is not misjudged, only measured
/// by a later peer instead.
#[cfg(feature = "chia-read")]
const DIAL_PINHOLE_GRACE: std::time::Duration = std::time::Duration::from_secs(120);

/// Did we dial `peer` lately: a dial in flight (`hub.dialing`), or one that
/// ended within [`DIAL_PINHOLE_GRACE`] (`hub.recent_dials`, pruned here and
/// in [`release_dial`])?
#[cfg(feature = "chia-read")]
fn dialed_lately(hub: &HubState, peer: &PublicKey, now: std::time::Instant) -> bool {
    if hub.dialing.lock().unwrap().contains(peer) {
        return true;
    }
    let mut recent = hub.recent_dials.lock().unwrap();
    recent.retain(|_, ended| now.duration_since(*ended) < DIAL_PINHOLE_GRACE);
    recent.contains_key(peer)
}

/// A contact-card send that has not finished in this long counts as not sent
/// (retried next tick) and lets go of the card gate, so a stalled peer cannot
/// hold up the browser's room caps.
#[cfg(feature = "chia-read")]
const CARD_SEND_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

/// How long one maintenance tick may spend on contact-card sends across all
/// its rooms; the rest wait for the next tick, so the loop's other duties
/// (heartbeats, prunes, grafts) run on time whatever the peers do.
#[cfg(feature = "chia-read")]
const CARD_BATCH_BUDGET: std::time::Duration = std::time::Duration::from_secs(30);

/// Release a dial's single-flight claim once its task ended, however it ended,
/// remembering the dial for the pinhole grace FIRST: every path that claims a
/// dial (the browser's, the mesh's, the watcher's holds) releases it here, so
/// no inbound connection our own Initials enabled can pass as unsolicited, not
/// even in the instant between the two steps. Entries whose grace has run out
/// are dropped on every release, so the map holds the dials of the last two
/// minutes at most, however many unreachable peers a node tries in a row.
pub(crate) fn release_dial(hub: &HubState, peer: PublicKey) {
    #[cfg(feature = "chia-read")]
    {
        let now = std::time::Instant::now();
        let mut recent = hub.recent_dials.lock().unwrap();
        recent.retain(|_, ended| now.duration_since(*ended) < DIAL_PINHOLE_GRACE);
        recent.insert(peer, now);
    }
    hub.dialing.lock().unwrap().remove(&peer);
}

/// Is `peer` connected in `room_id` right now? Hold outcomes are recorded from
/// this, never from [`hold_dial`]'s return value alone: that is also `true` when
/// the room went away or another path linked first. A hold that ended with the
/// peer linked is contact, whichever path made the link; one that ended with no
/// link and no exhausted window (the room is gone) counts as nothing.
pub(crate) fn linked_in_room(hub: &HubState, room_id: &str, peer: &PublicKey) -> bool {
    hub.rooms.lock().unwrap().get(room_id).is_some_and(|room| room.remote_peers.contains_key(peer))
}

/// Does `room_id` still lack a link with `peer`, so that a dial for it goes
/// on? Not once the room is gone.
fn still_lacks(hub: &HubState, room_id: &str, peer: &PublicKey) -> bool {
    hub.rooms.lock().unwrap().get(room_id).is_some_and(|room| !room.remote_peers.contains_key(peer))
}

/// 📞 May a call begin to `target`, which a page names in `room` and which is
/// not linked there (calls.rs)? `how` is what it is named with.
fn may_call(hub: &HubState, target: PublicKey, room: &str, how: impl FnOnce() -> calls::How) -> bool {
    #[cfg(feature = "chia-read")]
    let awaited = knock_awaited(hub, room);
    #[cfg(not(feature = "chia-read"))]
    let awaited = {
        let _ = room;
        false
    };
    hub.calls.ask(target, std::time::Instant::now(), awaited, how).is_some()
}

/// 📞 Whether the computer `peer` is still looked for in `room_id`
/// (calls.rs): the room is there and has no link with it. And whether a page
/// has the room open, which keeps the looks going for longer where nothing
/// names the computer: a page that has nothing to say of its room names
/// nobody.
fn looked_for(hub: &HubState, room_id: &str, peer: &PublicKey) -> Option<bool> {
    let rooms = hub.rooms.lock().unwrap();
    let room = rooms.get(room_id).filter(|room| !room.remote_peers.contains_key(peer))?;
    Some(!room.local_connections.is_empty())
}

/// 📞 A call that no frame of a page's begins (calls.rs): a look at the DHT
/// does, or what a page said last ([`Room::lacks`]). To `target`, by what it was
/// named with. One at a time for a computer, as every dial: whether it begins.
fn begin_call(hub: &SharedHub, iroh_ep: &IrohEndpoint, target: PublicKey, how: calls::How) -> bool {
    if target == iroh_ep.id() || !still_lacks(hub, &how.room, &target) || !hub.dialing.lock().unwrap().insert(target) {
        return false;
    }
    let (hub, iroh_ep) = (hub.clone(), iroh_ep.clone());
    tokio::spawn(async move {
        dial_peer_with_retry(hub, iroh_ep, how.room, target, target.to_string(), how.relays, how.addrs, how.tier, None).await;
    });
    true
}

/// 📞 A try at the moment of two computers (calls.rs `AtTheMoment::Try`), for
/// a computer that only its address record speaks for: `target` is dialed as
/// one of a room's list that is not said to have the room, with
/// [`calls::TRY_ATTEMPTS`] attempts and the knock through the DHT beside them.
/// Nobody answering, it ends there. It is not the call that counts, the chain
/// is asked only where the player waits for a room whose pass names the
/// computer, and the room's pages hear of it only where it lands
/// ([`is_a_try`]). One dial at a time for a computer, as ever: whether it
/// begins.
fn begin_try(hub: &SharedHub, iroh_ep: &IrohEndpoint, target: PublicKey, how: calls::How) -> bool {
    if target == iroh_ep.id() || !still_lacks(hub, &how.room, &target) || !hub.dialing.lock().unwrap().insert(target) {
        return false;
    }
    let (hub, iroh_ep) = (hub.clone(), iroh_ep.clone());
    tokio::spawn(async move {
        dial_peer_inner(hub.clone(), iroh_ep, how.room, target, target.to_string(), how.relays, how.addrs, how.tier, None, Some(false), calls::TRY_ATTEMPTS).await;
        release_dial(&hub, target);
    });
    true
}

/// 🚏 The computers `nodes` have the room `room_id`, by its record: those it has
/// no link with here are called for it, as where a page names them (calls.rs).
#[cfg(all(feature = "house-fold", feature = "chia-read"))]
fn call_holders(hub: &SharedHub, iroh_ep: &IrohEndpoint, room_id: &str, nodes: Vec<PublicKey>) {
    for target in nodes {
        let how = || calls::How { room: room_id.to_string(), relays: hub.configured_relays.clone(), addrs: Vec::new(), tier: TIER_INTRODUCED };
        if target != iroh_ep.id() && still_lacks(hub, room_id, &target) && may_call(hub, target, room_id, how) {
            begin_call(hub, iroh_ep, target, how());
        }
    }
}

/// 📞 The looks at the address records of the computers that are not called
/// for now (calls.rs): one at a time, each when it is due, for as long as the
/// node runs. And this computer's own addresses, watched for one that it did
/// not have.
async fn look_for_those_not_called(hub: SharedHub, iroh_ep: IrohEndpoint) {
    let Some(dht) = hub.own_dht.clone() else { return };
    let times = hub.calls.times();
    tokio::spawn(watch_own_addresses(hub.clone(), iroh_ep.clone()));
    let mut tick = tokio::time::interval(times.gap.min(std::time::Duration::from_secs(1)).max(std::time::Duration::from_millis(50)));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tick.tick().await;
        let now = std::time::Instant::now();
        for due in hub.calls.due_for_a_look(now) {
            if !hub.calls.look_begins(&due, looked_for(&hub, &due.room, &due.target), now) {
                continue;
            }
            let found = calls::look_at(&dht, &due.target).await;
            if let Some(how) = hub.calls.looked(&due.target, found, std::time::Instant::now()) {
                begin_call(&hub, &iroh_ep, due.target, how);
            }
            break;
        }
    }
}

/// 📞 Whom the pages want in a room that they have open, by the last word of
/// each ([`Room::lacks`]), and who is not linked there: each with what a call
/// goes by. One that several rooms lack, in the first of them by their ids:
/// the other computer of the pair then means the same room, where it has the
/// same ones open.
fn wanted_by_pages(hub: &HubState, own: &PublicKey) -> HashMap<PublicKey, calls::How> {
    let rooms = hub.rooms.lock().unwrap();
    let mut ids: Vec<&String> = rooms.keys().collect();
    ids.sort();
    let mut wanted = HashMap::new();
    for id in ids {
        for (peer, how) in rooms[id].lacks() {
            if peer != *own {
                wanted.entry(peer).or_insert_with(|| how.clone());
            }
        }
    }
    wanted
}

/// 📞 Once an hour for a computer that is not linked, at the moment that it
/// and this one have in common (calls.rs `minute_of`), for as long as the node
/// runs. Two computers that are both on and only look for each other dial at
/// that moment, both of them, and each one's router lets the other in while
/// its own computer dials. No page has to say a word for it, and nothing has
/// to pass between the two first.
///
/// Whom, and how (calls.rs `Calls::at_its_minute`): a computer that was linked
/// with this one before is called, while it is still looked for
/// ([`looked_for`]), whatever its record says. It is a whole call, as a look
/// begins one ([`begin_call`]), and it counts as one where nobody answers. Any
/// other that a page wants in a room it has open ([`wanted_by_pages`]) has its
/// address record looked at, and is tried where it has one ([`begin_try`]).
/// Not one that a dial has just then: that one is being dialed.
async fn call_at_their_minute(hub: SharedHub, iroh_ep: IrohEndpoint, clock: calls::Clock) {
    let Some(dht) = hub.own_dht.clone() else { return };
    let beat = (hub.calls.times().again / 3600).clamp(std::time::Duration::from_millis(50), std::time::Duration::from_secs(1));
    let mut tick = tokio::time::interval(beat);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut before = clock.now();
    loop {
        tick.tick().await;
        let to = clock.now();
        let from = calls::turn_from(before, to);
        before = to;
        let wanted = wanted_by_pages(&hub, &iroh_ep.id());
        let names: Vec<PublicKey> = wanted.keys().copied().collect();
        for due in hub.calls.whose_minute(&names, from, to) {
            let now = std::time::Instant::now();
            let wanted = wanted.get(&due.target).cloned();
            let still = |(room, named): &(String, std::time::Instant)| looked_for(&hub, room, &due.target).is_some_and(|open| hub.calls.named_lately(*named, open, now));
            let looked_for = due.linked_before && due.named.as_ref().is_some_and(still);
            if (wanted.is_none() && !looked_for) || hub.dialing.lock().unwrap().contains(&due.target) {
                continue;
            }
            let (hub, iroh_ep, dht) = (hub.clone(), iroh_ep.clone(), dht.clone());
            tokio::spawn(async move {
                // One question to the DHT, an hour apart for each computer
                // that only a page's last word speaks for: one with no record
                // has been off for long, and is not tried.
                let found = if looked_for { None } else { Some(calls::look_at(&dht, &due.target).await) };
                let every = calls::span(hub.calls.times().again);
                match hub.calls.at_its_minute(due.target, found, wanted, looked_for, std::time::Instant::now()) {
                    Some(calls::AtTheMoment::Call(how, why)) => {
                        let room = how.room.clone();
                        if begin_call(&hub, &iroh_ep, due.target, how) {
                            println!("📞 {} is called for room {room} at the moment of every {every} that it and this computer have in common: {why}", due.target);
                        }
                    }
                    Some(calls::AtTheMoment::Try(how, why)) => {
                        let room = how.room.clone();
                        if begin_try(&hub, &iroh_ep, due.target, how) {
                            println!("📞 {} is tried for room {room} at the moment of every {every} that it and this computer have in common, with {} attempts: {why}", due.target, calls::TRY_ATTEMPTS);
                        }
                    }
                    None => {}
                }
            });
        }
    }
}

/// 📞 Tells the book of calls when this computer has an address that it did
/// not have (calls.rs `new_address`): another network, or another address
/// from its provider. Its ports do not count.
async fn watch_own_addresses(hub: SharedHub, iroh_ep: IrohEndpoint) {
    use iroh::Watcher;
    let own = |iroh_ep: &IrohEndpoint| iroh_ep.addr().ip_addrs().map(|addr| not_there::plain(*addr).ip()).collect::<std::collections::BTreeSet<_>>();
    let mut addrs = iroh_ep.watch_addr();
    let mut had = calls::OwnAddrs::new(own(&iroh_ep));
    while addrs.updated().await.is_ok() {
        let now = std::time::Instant::now();
        if had.news(own(&iroh_ep), now) {
            hub.calls.new_address(now);
        }
    }
}

/// Until `peer` is linked in the room, looked at every second.
async fn linked_by_another_path(hub: &HubState, room_id: &str, peer: &PublicKey) {
    while !linked_in_room(hub, room_id, peer) {
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
}

// Issue #60 symptom 2: bounded, backing-off dial that runs OFF the browser's
// ysync reader loop so a multi-minute hole-punch never stalls document sync.
const MAX_DIAL_ATTEMPTS: u32 = 8;
const DIAL_BACKOFF_START_MS: u64 = 500;
const DIAL_BACKOFF_CAP_MS: u64 = 8000;

/// Dial a remote peer with bounded retry/backoff and ALWAYS release the
/// single-flight claim (`hub.dialing`) when done, however the dial ended —
/// success, exhaustion, or already-linked. The retry body has several early
/// returns, so the release lives here in the wrapper rather than at each exit.
async fn dial_peer_with_retry(
    hub: SharedHub,
    iroh_ep: IrohEndpoint,
    room_id: String,
    target_pub_key: PublicKey,
    target_str: String,
    relay_hints: Vec<String>,
    direct_hints: Vec<String>,
    dial_tier: u8,
    send: Option<std::sync::Arc<tokio::sync::Mutex<wtransport::SendStream>>>,
) {
    dial_peer_inner(
        hub.clone(),
        iroh_ep,
        room_id,
        target_pub_key,
        target_str,
        relay_hints,
        direct_hints,
        dial_tier,
        send,
        None,
        MAX_DIAL_ATTEMPTS,
    )
    .await;
    release_dial(&hub, target_pub_key);
}

/// Whether a dial's status goes to EVERY page of the room, whichever page's
/// envelope began the dial: its end does, `connected` and `failed`; `dialing`
/// stays with the page that began it.
///
/// `failed`: a computer is dialed once for all the pages of a room (the
/// single-flight claim, `hub.dialing`), so a page that came to the room while
/// another page's dial was running begins none of its own and has no stream
/// that dial reports on. Told nothing, it went on showing the computer as
/// being dialed after the dial had given up (the first-run title's "Dialing 1
/// computer…").
///
/// `connected`: a page asks the room for its state when it hears `connected`
/// (it sends SyncStep1 again). Before this node named the room itself
/// ([`name_the_room`]), that question was also what told the dialed node which
/// room the new connection is for: until a frame does, the dialed node says
/// nothing on it, and this node drops it as silent after three missed
/// heartbeats.
///
/// The pages hear dial statuses on the streams the NODE opens toward them.
/// On the stream a page opened itself, the one its envelope came in on, the
/// game's page read sync frames only (the first-run title has since given
/// that stream's other frames the same reader), so a `connected` written
/// there alone was never heard. It went unnoticed because a page also asks again by
/// itself every 2 s for its first 30 s in a room, and a dial to a reachable
/// computer lands inside that. One that lands later did not link: a dial
/// opened by a DHT knock landed 46 s after it began (two home routers,
/// 2026-11-14), the two nodes connected, and 16 s later the connection was
/// dropped as silent with the page never having asked.
fn dial_status_is_for_every_page(status: &str) -> bool {
    status == "connected" || status == "failed"
}

/// Report a dial's status to the browser: to the specific `send` stream when the
/// dial was triggered by a local tab's envelope, or broadcast to every tab in the
/// room when it came from a node-side path (gossip/graft) with no single stream.
/// A status every page must hear ([`dial_status_is_for_every_page`]) is
/// broadcast in both cases, and first: the broadcast waits on no page, while
/// the write to `send` waits for that stream's lock and for its page to read.
///
/// 🤝 A dial that would end as `failed` ends as `connected` where the two are
/// linked in the room by then, as by that computer's own dial while this one
/// waited for the chain.
///
/// 📞 A `failed` for a computer that was linked with this one before carries a
/// mark that says so ([`Mark::LinkedBefore`]).
async fn report_dial_status(
    hub: &SharedHub,
    send: &Option<std::sync::Arc<tokio::sync::Mutex<wtransport::SendStream>>>,
    room_id: &str,
    target: &str,
    status: &str,
    detail: Option<&str>,
) {
    let failed: Option<PublicKey> = target.parse().ok().filter(|_| status == "failed");
    let linked = failed.is_some_and(|peer| linked_in_room(hub, room_id, &peer));
    let (status, detail) = if linked { ("connected", Some("already linked")) } else { (status, detail) };
    let links = failed.filter(|_| !linked).map_or(0, |peer| hub.calls.links_before(&peer));
    let mark = (links > 0).then_some(Mark::LinkedBefore(links));
    match send {
        Some(s) => {
            if dial_status_is_for_every_page(status) {
                broadcast_bridge_status(hub, room_id, target, status, detail, mark).await;
            }
            let mut g = s.lock().await;
            let _ = write_bridge_status(&mut *g, room_id, target, status, detail, mark).await;
        }
        None => broadcast_bridge_status(hub, room_id, target, status, detail, mark).await,
    }
}

/// 🤝 The computers `holders` may have the room that a page waits for. Where
/// one of them is linked and no page has asked it yet, as where it dialed this
/// computer first, the pages are told as after a dial that landed: they ask
/// for the room then, and the question goes to every one that is owed it
/// ([`page_frame_targets`]).
async fn report_unasked(hub: &SharedHub, room_id: &str, holders: &[PublicKey]) {
    let unasked = {
        let rooms = hub.rooms.lock().unwrap();
        let owed = |peer: &&PublicKey| rooms.get(room_id).and_then(|room| room.remote_peers.get(*peer)).is_some_and(|member| member.to_ask);
        holders.iter().find(owed).copied()
    };
    if let Some(peer) = unasked {
        report_dial_status(hub, &None, room_id, &peer.to_string(), "connected", Some("already linked")).await;
    }
}

/// How many computers one page stream is remembered to have named
/// ([`NamedOnStream`]). A room's record names a handful.
const NAMED_ON_STREAM_MAX: usize = 256;

/// The computers one page stream has named in its dial hints.
///
/// A page that asks for a dial hears how it went from the dial itself:
/// `dialing`, then `connected` or `failed`. One that names a computer this
/// node is ALREADY linked to in the room begins no dial, so it heard nothing
/// and could not tell a link that is up from a dial that never began (a page
/// loaded again while its node kept the link, a second page of the room).
/// The first time a stream names such a computer, the node answers
/// `connected` on that stream ([`tell_owed`]).
///
/// 📞 Nor does a dial begin for a computer that is not called for now
/// (calls.rs): nobody answered its last call, and it is looked for on the DHT
/// instead. A page that was in the room heard that call end. One that comes
/// later counts the computer as being dialed until it is told otherwise (the
/// game's title), so the first time its stream names such a computer the node
/// answers `failed` there.
///
/// Once per stream and computer, whatever happens to the link afterwards: a
/// page asks the room for its state again when it hears `connected`, and
/// that question carries the same hints, so an answer to every naming would
/// go round for ever. A computer first named where this stream's naming
/// begins the dial is reported by that dial.
///
/// 📞 One that is named while another's dial has it is not noted yet. That
/// dial may be for another room, whose pages alone hear how it ends, or one
/// that a room's list began, which tells the pages nothing while the room has
/// a link. Noted there, the computer would be owed nothing when the dial has
/// ended and it is not called again, and the page would go on counting it as
/// being dialed. So the naming counts once no such dial runs: the computer
/// is linked by then, or not called for now, or this stream's naming begins
/// a dial of its own.
#[derive(Default)]
struct NamedOnStream(std::collections::HashSet<PublicKey>);

/// What a page is owed at its stream's naming of a computer
/// ([`NamedOnStream::owed`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Owed {
    Nothing,
    /// `connected`: the computer is linked in the room already.
    AlreadyLinked,
    /// `failed`: it is not linked, and not called for now.
    NotCalled,
}

impl Owed {
    /// The status that says it, the node's words with it, and the mark that no
    /// dial stands behind it, where it carries that ([`bridge_status_body`]).
    fn word(self) -> Option<(&'static str, &'static str, Option<Mark>)> {
        match self {
            Owed::Nothing => None,
            Owed::AlreadyLinked => Some(("connected", "already linked", None)),
            Owed::NotCalled => Some(("failed", calls::NOT_CALLED, Some(Mark::NotCalled))),
        }
    }
}

impl NamedOnStream {
    /// Note that the stream named `target`, which is linked in the room
    /// (`linked`), or is not and is not called for now (`held`), or is being
    /// dialed. What the page is owed: something at the first naming alone.
    /// `elsewhere`: a call to it may begin, and a dial that this naming did
    /// not begin has it. Nothing is noted then, and nothing owed yet.
    /// Past [`NAMED_ON_STREAM_MAX`] computers nothing more is remembered and
    /// nothing more is owed, so a stream cannot grow the set without bound
    /// and a computer that is not remembered is never told twice.
    fn owed(&mut self, target: PublicKey, linked: bool, held: bool, elsewhere: bool) -> Owed {
        if elsewhere || (self.0.len() >= NAMED_ON_STREAM_MAX && !self.0.contains(&target)) {
            return Owed::Nothing;
        }
        match (self.0.insert(target), linked, held) {
            (true, true, _) => Owed::AlreadyLinked,
            (true, false, true) => Owed::NotCalled,
            _ => Owed::Nothing,
        }
    }
}

/// Tell one page, on the stream its question came in on, what it is owed of
/// the computer it asked for ([`NamedOnStream`]): that it is already linked
/// in the room, or that it is not called for now. Off the reader loop, as a
/// dial's reports are: the write waits for the stream's lock and for the page
/// to read.
///
/// 📞 "Not called for now" goes out as `failed`, which every page counts as a
/// computer that nobody answers for, with the mark that no dial stands behind
/// it ([`bridge_status_body`]).
fn tell_owed(send: &std::sync::Arc<tokio::sync::Mutex<wtransport::SendStream>>, room_id: &str, target: &str, owed: Owed) {
    let Some((status, detail, mark)) = owed.word() else { return };
    let (send, room_id, target) = (send.clone(), room_id.to_string(), target.to_string());
    tokio::spawn(async move {
        let mut stream = send.lock().await;
        let _ = write_bridge_status(&mut *stream, &room_id, &target, status, Some(detail), mark).await;
    });
}

#[cfg(test)]
mod dial_status_tests {
    use super::{bridge_status_body, calls, dial_status_is_for_every_page, is_local_lane_kind, lane_body, tick_lane_id, Mark, NamedOnStream, Owed, NAMED_ON_STREAM_MAX};
    use iroh::SecretKey;

    fn computer(n: u16) -> iroh::PublicKey {
        let mut seed = [7u8; 32];
        seed[..2].copy_from_slice(&n.to_le_bytes());
        SecretKey::from_bytes(&seed).public()
    }

    /// A page is told once that a computer it names is already linked: at
    /// the stream's first naming of it. Its next question names it again
    /// (the page asks when it hears `connected`), and an answer to that one
    /// would go round for ever.
    #[test]
    fn a_page_is_told_of_a_link_already_up_at_its_first_naming_alone() {
        let mut named = NamedOnStream::default();
        let (a, b) = (computer(1), computer(2));
        assert_eq!(named.owed(a, true, false, false), Owed::AlreadyLinked);
        assert_eq!(named.owed(a, true, false, false), Owed::Nothing);
        // First named while not linked, and the naming begins its dial: that
        // dial reports it, here nothing, and nothing later either, when the
        // dial has landed.
        assert_eq!(named.owed(b, false, false, false), Owed::Nothing);
        assert_eq!(named.owed(b, true, false, false), Owed::Nothing);
        // A link that went and came back is not announced a second time.
        assert_eq!(named.owed(a, false, false, false), Owed::Nothing);
        assert_eq!(named.owed(a, true, false, false), Owed::Nothing);
    }

    /// 📞 A page is told once that a computer it names is not called for now
    /// (calls.rs): at the stream's first naming of it, where no dial begins
    /// that would report. A page whose naming began the dial heard that
    /// dial's end, and is told nothing more when the calls stop.
    #[test]
    fn a_page_is_told_at_its_first_naming_that_a_computer_is_not_called() {
        let mut named = NamedOnStream::default();
        let (a, b, c) = (computer(1), computer(2), computer(3));
        assert_eq!(named.owed(a, false, true, false), Owed::NotCalled);
        assert_eq!(named.owed(a, false, true, false), Owed::Nothing);
        // Its record changed and it is called and linked: the dial said so.
        assert_eq!(named.owed(a, true, false, false), Owed::Nothing);
        // First named where the naming began its dial: that dial's end was
        // told to every page of the room.
        assert_eq!(named.owed(b, false, false, false), Owed::Nothing);
        assert_eq!(named.owed(b, false, true, false), Owed::Nothing);
        // Linked counts before held: the two are never both.
        assert_eq!(named.owed(c, true, true, false), Owed::AlreadyLinked);
    }

    /// 📞 A page that names a computer while another's dial has it is owed
    /// nothing yet, and its naming is not noted: that dial may be for another
    /// room, and its end is told to that room's pages alone. Once the dial
    /// has ended, the page is told what stands, at its next naming: that the
    /// computer is not called for now, or that it is linked. Noted at once,
    /// it was told neither, and the game's title went on saying that the
    /// computer is being dialed.
    #[test]
    fn a_naming_while_anothers_dial_runs_counts_once_that_dial_has_ended() {
        let mut named = NamedOnStream::default();
        let (a, b, c) = (computer(1), computer(2), computer(3));
        // However often it is named meanwhile.
        for _ in 0..3 {
            assert_eq!(named.owed(a, false, false, true), Owed::Nothing);
        }
        assert!(named.0.is_empty(), "nothing is noted while that dial runs");
        // Nobody answered, and it is not called again: told now, and once.
        assert_eq!(named.owed(a, false, true, false), Owed::NotCalled);
        assert_eq!(named.owed(a, false, true, false), Owed::Nothing);
        // Or the dial landed, in this room.
        assert_eq!(named.owed(b, false, false, true), Owed::Nothing);
        assert_eq!(named.owed(b, true, false, false), Owed::AlreadyLinked);
        assert_eq!(named.owed(b, true, false, false), Owed::Nothing);
        // Or it may be called again and this naming begins the dial, which
        // reports by itself: nothing here, and nothing when it has ended.
        assert_eq!(named.owed(c, false, false, true), Owed::Nothing);
        assert_eq!(named.owed(c, false, false, false), Owed::Nothing);
        assert_eq!(named.owed(c, false, true, false), Owed::Nothing);
        // One that the page was told of is told nothing new by such a dial.
        assert_eq!(named.owed(a, false, false, true), Owed::Nothing);
        assert_eq!(named.owed(a, false, true, false), Owed::Nothing);
        assert_eq!(named.0.len(), 3);
    }

    /// 📞 What the page is told of a computer that is not called for now is a
    /// `failed` with the mark that no dial stands behind it, and the mark is
    /// on nothing else: not on the word for a link that is up, and not on a
    /// status without it, which reads as it did before there was a mark. A dial
    /// that failed, to a computer that was linked before, has a mark of its own,
    /// which says how many links there were.
    #[test]
    fn only_the_word_that_no_dial_stands_behind_carries_the_mark() {
        assert_eq!(Owed::Nothing.word(), None);
        assert_eq!(Owed::AlreadyLinked.word(), Some(("connected", "already linked", None)));
        assert_eq!(Owed::NotCalled.word(), Some(("failed", calls::NOT_CALLED, Some(Mark::NotCalled))));
        let body = |detail, mark| serde_json::from_slice::<serde_json::Value>(&bridge_status_body("a node", "failed", detail, mark)).expect("json");
        assert_eq!(body(Some("no route"), None), serde_json::json!({ "target": "a node", "status": "failed", "detail": "no route" }));
        assert_eq!(body(None, None), serde_json::json!({ "target": "a node", "status": "failed", "detail": null }));
        assert_eq!(
            body(Some(calls::NOT_CALLED), Some(Mark::NotCalled)),
            serde_json::json!({ "target": "a node", "status": "failed", "detail": calls::NOT_CALLED, "not_called": true })
        );
        assert_eq!(body(Some("no route"), Some(Mark::LinkedBefore(3))), serde_json::json!({ "target": "a node", "status": "failed", "detail": "no route", "linked_before": 3 }));
    }

    /// A stream that names computers without end fills the set and no
    /// further: the ones past it are not remembered, so they are not told at
    /// all, where telling them at every naming would be the loop. The ones
    /// already remembered stay told once.
    #[test]
    fn a_full_set_remembers_no_more_and_owes_no_more() {
        let mut named = NamedOnStream::default();
        for n in 0..NAMED_ON_STREAM_MAX as u16 {
            assert_eq!(named.owed(computer(n), true, false, false), Owed::AlreadyLinked, "{n}");
        }
        let past = computer(NAMED_ON_STREAM_MAX as u16);
        for held in [false, true] {
            assert_eq!(named.owed(past, !held, held, false), Owed::Nothing);
            assert_eq!(named.owed(past, !held, held, false), Owed::Nothing);
        }
        assert_eq!(named.0.len(), NAMED_ON_STREAM_MAX);
        assert_eq!(named.owed(computer(0), true, false, false), Owed::Nothing);
    }

    /// A dial's end is told to every page of the room, landed or given up:
    /// a page that began no dial of its own (another page's was running)
    /// hears it nowhere else. A dial still going stays with the page whose
    /// envelope began it. The real binary's side, for both ends, is
    /// tests/dial_landed.rs.
    #[test]
    fn a_dials_end_is_told_to_every_page() {
        assert!(dial_status_is_for_every_page("connected"));
        assert!(dial_status_is_for_every_page("failed"));
        for other in ["dialing", "", "Connected", "connected ", "Failed", "failed ", "linked"] {
            assert!(!dial_status_is_for_every_page(other), "{other:?}");
        }
    }

    /// Every `failed` the dial writes goes through `report_dial_status`,
    /// which is where the rule above is asked: a `failed` written straight
    /// to one page's stream would reach that page alone.
    #[test]
    fn every_failed_dial_is_reported_through_the_one_reporter() {
        let src = include_str!("main.rs");
        let reporter = src.find("async fn report_dial_status(").expect("the reporter");
        let body_end = reporter + src[reporter..].find("\n}\n").expect("the reporter's end");
        let body = &src[reporter..body_end];
        assert!(body.contains("if dial_status_is_for_every_page(status) {"), "the reporter asks the rule");
        assert!(body.contains("broadcast_bridge_status(hub, room_id, target, status, detail, mark).await;"), "and broadcasts");
        // 🤝 No dial has failed where the two are linked by then.
        assert!(body.contains("let linked = failed.is_some_and(|peer| linked_in_room(hub, room_id, &peer));\n    let (status, detail) = if linked { (\"connected\", Some(\"already linked\")) } else { (status, detail) };\n"), "a link that came meanwhile");
        // 📞 And where the mark of a computer that was linked before is set,
        // on the copy of every page alike.
        assert!(body.contains("let links = failed.filter(|_| !linked).map_or(0, |peer| hub.calls.links_before(&peer));\n    let mark = (links > 0).then_some(Mark::LinkedBefore(links));\n"), "whom it is for");
        assert!(body.contains(&["write_bridge_status(", "&mut *g, room_id, target, status, detail, mark).await;"].concat()), "and on the page's own stream");
        // Outside the reporter and the once-per-stream word of what no dial
        // reports (`tell_owed`: `connected` for a link already up, `failed`
        // for a computer that is not called for now, which the room's other
        // pages heard from the last dial), nothing writes a status to a
        // page's stream. (The words are joined here so that this test is not
        // a third.)
        let direct = src.matches(&["write_bridge_status(", "&mut"].concat()).count();
        assert_eq!(direct, 2, "the reporter's own write and the once-per-stream answer");
    }

    /// 📞 A try at the moment of two computers (`begin_try`) is told to the
    /// room's pages where it lands, as every link is, and not where it began
    /// or nobody answered: the node makes one an hour, most often for a
    /// computer that is off, and a page shows a dial that gave up in red,
    /// with advice on routers. A call, and a dial of a room's list, are told
    /// as before.
    #[test]
    fn the_pages_hear_of_a_try_only_where_it_lands() {
        use super::{is_a_try, MAX_DIAL_ATTEMPTS};
        assert!(is_a_try(calls::TRY_ATTEMPTS));
        assert!(!is_a_try(MAX_DIAL_ATTEMPTS));
        let src = include_str!("main.rs");
        let began = "    let a_try = is_a_try(attempts);\n    if !(a_try || from_list.is_some() && has_a_link(&room_id)) {\n        report_dial_status(&hub, &send, &room_id, &target_str, \"dialing\", None).await;\n";
        assert!(src.contains(began), "that it began");
        let gave_up = "        if !a_try && !has_a_link(&room_id) {\n            report_dial_status(&hub, &send, &room_id, &target_str, \"failed\", Some(&no_route)).await;\n";
        assert!(src.contains(gave_up), "that nobody answered, where it ends with the ladder");
    }

    /// 🦊 A `lane` envelope names the lane in the hex the page reads off an
    /// addressed tick: two lowercase digits a byte, in wire order.
    #[test]
    fn a_lane_is_told_in_the_hex_a_tick_carries() {
        let body: serde_json::Value =
            serde_json::from_str(&lane_body(&[0x00, 0x01, 0x0a, 0x7f, 0x80, 0xab, 0xcd, 0xff])).expect("json");
        assert_eq!(body["lane"], "00010a7f80abcdff");
        assert_eq!(body.as_object().map(|o| o.len()), Some(1), "the lane and nothing else");
        let lane = tick_lane_id(&[b"a node".as_slice(), b"127.0.0.1:50000".as_slice()]);
        let hex = serde_json::from_str::<serde_json::Value>(&lane_body(&lane)).expect("json")["lane"].clone();
        assert_eq!(hex.as_str().map(str::len), Some(16));
    }

    /// 🦊 Only this node tells its pages their lane: one coming from a peer is
    /// dropped at the iroh ingress like the other node-local kinds, so no
    /// peer can hand a page someone else's lane as its own.
    #[test]
    fn a_lane_is_node_local() {
        assert!(is_local_lane_kind("lane"));
        for kind in ["cap", "faucet", "pay", "offer", "shares", "bridge", "card", "board"] {
            assert!(is_local_lane_kind(kind), "{kind}");
        }
        assert!(!is_local_lane_kind("ysync"));
        assert!(!is_local_lane_kind("Lane"));
    }

    /// 🦊 The lane is told on a page's sync stream, once, and it is the id
    /// the page's own ticks are tagged with (`tab_lane_id`); a `cap`, `faucet`
    /// or `pay` stream reads one reply and closes, so it is never told. The
    /// real binary's side is tests/dial_landed.rs.
    #[test]
    fn the_lane_is_told_once_on_the_sync_stream() {
        let src = include_str!("main.rs");
        let told = src.find(&["if envelope.kind == \"ysync\" && !lane_", "told {"].concat()).expect("the once-per-stream check");
        let block = &src[told..told + 400];
        assert!(block.contains("lane_told = true;"));
        assert!(block.contains(&["write_lane_", "envelope(&mut *s, &envelope.room, &tab_lane_id)"].concat()));
        let cap = src.find("if envelope.kind == \"cap\" {").expect("the cap branch");
        let faucet = src.find("if envelope.kind == \"faucet\" {").expect("the faucet branch");
        let pay = src.find("if envelope.kind == \"pay\" {").expect("the pay branch");
        assert!(cap < told && faucet < told && pay < told, "after the one-reply streams have gone their way");
        assert_eq!(src.matches(&["write_lane_", "envelope(&mut"].concat()).count(), 1, "told nowhere else");
    }
}

/// 🛑 Why rung 6 queues no knock on `net`: the log line's reason and the
/// page's dial detail. On every network a knock needs the publish build,
/// the SSF wallet on and the watcher on (`publishing`: the hub's
/// `knock_publishing`). With those, the one reason left is the player's
/// switch: LIST ME is off for the network (chia_listing.rs, stage 4 design
/// §4.5 (6)), which is where a station on a network of real coins starts.
/// Who pays is no reason any more: on every network a knock is written
/// from a burner key of its own, which the lobby dish funds.
#[cfg(feature = "chia-read")]
fn no_knock_reason(net: chia_network::ChiaNet, publishing: bool) -> (String, String) {
    if !publishing {
        (
            "a chain knock needs the publish build with the SSF wallet on (the SpacePhone's Bank, or SSF_CHIA_LANE=1 on a headless node) and the watcher on (SSF_CHIA_WATCH not 0)".to_string(),
            "no route; this node cannot knock (publishing or the watcher off)".to_string(),
        )
    } else {
        (
            format!("LIST ME is off for {}, and a knock is a Phone Book write (the SpacePhone's Network settings turn it on)", net.name()),
            format!("no route; LIST ME is off for {}, so this node writes no knock", net.name()),
        )
    }
}

/// 🚪 Whether the player waits for `room`: a page said so within the last
/// half hour (`chia_knock::KnockAsks::ask`), and one still waits for a way into
/// it ([`waits_for_a_way_into`]). Once there is one, the player is let in, so a
/// knock on another of its members is the background's work again, with its
/// turn and its spacing.
/// Asked by the publisher of each queued knock at each tick
/// (`chia_publish::awaited_knocks`), so the answer is the tick's, not the
/// dial's. And of the rooms that a dial may ask for a knock in
/// ([`waits_for_a_knock_on`]).
/// 📞 And by the rule that says whether a computer that nobody answered for
/// is called again (calls.rs), for a page's naming ([`may_call`]) and for
/// the mesh's own dials: a computer of a room that is waited for is called
/// as before.
#[cfg(feature = "chia-read")]
pub(crate) fn knock_awaited(hub: &HubState, room: &str) -> bool {
    if !hub.knock_asks.lock().unwrap().awaited(room, chia_knock::Moment::now()) {
        return false;
    }
    waits_for_a_way_into(hub, room)
}

/// 🚪 Whether a page of this computer has `room` open ([`a_page_has_open`]), and
/// nobody whom this node is linked to there has brought the room itself
/// ([`Room::is_brought`]). Once the room is gone, nobody waits.
#[cfg(feature = "chia-read")]
fn waits_for_a_way_into(hub: &HubState, room: &str) -> bool {
    hub.rooms.lock().unwrap().get(room).is_some_and(|room| !room.is_brought() && a_page_has_open(room))
}

/// 🚪 Whether a page of the game on this computer has `room` open: it
/// stands in the room, or keeps its pass warm, as it does for every pass on
/// the ACCESS list. A pass the player took off that list is open no longer,
/// unless they stand in its room or the game opens that room for a reason
/// of its own, such as one next door (`neighbourWarm.ts`) or their home.
/// Once the game is closed, nothing is. By its address, as a `cap` is
/// believed: other computers' pages are among `local_connections` too.
#[cfg(feature = "chia-read")]
fn a_page_has_open(room: &Room) -> bool {
    room.local_connections.keys().any(chia_rooms::cap_source_is_local)
}

/// 🚪 Whether the computer `target` can be knocked on in `room`: the room uses
/// cards, and the target's is held, since a knock is sealed to it.
#[cfg(feature = "chia-read")]
fn takes_a_knock(hub: &HubState, room: &str, target: &str) -> bool {
    let uses_cards = hub.chia_rooms.lock().unwrap().get(room).is_some_and(|cap| cap.may_use_cards());
    uses_cards && hub.peers.lock().unwrap().card_keys_of(target).is_some()
}

/// 📞 A page sent a frame of its room's state: whom it names there is kept for as
/// long as it has the room open ([`Room::named`]). Every such frame carries the
/// whole list (YjsSync.ts `#emitEnvelope`), so the page's last one counts, also
/// where it names nobody. A page whose room stands still sends none for hours,
/// and is not told when a link is lost: what it named last stands meanwhile, for
/// the calls that the node begins by itself (`mesh_maintenance_loop`) and for the
/// knocks ([`knock_without_a_call`]). Each page by itself: one that opens a room
/// for a moment, to write something there, may know fewer of its computers than
/// the one the player looks at.
fn keep_named(hub: &HubState, source: &SocketAddr, envelope: &SsfEnvelope) {
    if envelope.kind != "ysync" {
        return;
    }
    let first = envelope.iroh_node_id.iter().map(|node_id| (node_id, envelope.how_to_the_first(&hub.configured_relays)));
    let others = envelope.iroh_member_hints.iter().flatten().map(|member| (&member.iroh_node_id, envelope.how_to(member)));
    let named = first.chain(others).filter_map(|(node_id, how)| Some((node_id.parse().ok()?, how))).collect();
    if let Some(room) = hub.rooms.lock().unwrap().get_mut(&envelope.room) {
        if room.local_connections.contains_key(source) {
            room.named.insert(*source, named);
        }
    }
}

/// 🚪 The room that the game on this computer wants a link with the computer
/// `target` in, and where it can be knocked on ([`takes_a_knock`]): a page of
/// this computer that has the room open named the computer there with its last
/// word ([`keep_named`]), and the two are not linked in it. One that the player
/// waits for first ([`knock_awaited`]): a host is knocked on once a week from
/// here, for one room. `None` where there is none.
#[cfg(feature = "chia-read")]
fn wanted_in(hub: &HubState, target: &PublicKey) -> Option<String> {
    let names_it = |(page, named): (&SocketAddr, &Vec<(PublicKey, calls::How)>)| chia_rooms::cap_source_is_local(page) && named.iter().any(|(peer, _)| peer == target);
    let mut rooms: Vec<String> = hub
        .rooms
        .lock()
        .unwrap()
        .iter()
        .filter(|(_, room)| room.named.iter().any(names_it) && !room.remote_peers.contains_key(target))
        .map(|(id, _)| id.clone())
        .collect();
    let target = target.to_string();
    rooms.retain(|room| takes_a_knock(hub, room, &target));
    let awaited = rooms.iter().find(|room| knock_awaited(hub, room)).cloned();
    awaited.or_else(|| rooms.into_iter().min())
}

/// 🚪 Whether the player waits for `room` ([`knock_awaited`]) and the computer
/// `target` can be knocked on there ([`takes_a_knock`]).
#[cfg(feature = "chia-read")]
fn waits_for_a_knock_on(hub: &HubState, room: &str, target: &str) -> bool {
    knock_awaited(hub, room) && takes_a_knock(hub, room, target)
}

/// 🚪 The rooms the player waits for whose pass names the computer `target` by
/// its contact card, the one asked for last first. Only those where it can be
/// knocked on ([`waits_for_a_knock_on`]).
///
/// A dial to `target` that nobody answers asks for a knock in each of them
/// ([`rooms_to_knock_in`]), whatever room it was begun for, and one that a
/// room's list began goes on to the chain for them ([`dial_peer_inner`]). For
/// a computer is dialed once at a time, for all rooms together
/// (`hub.dialing`), so a page that asks for one while a dial to it runs begins
/// no dial of its own. In a room with no way in one runs much of the time: a
/// room's list is read again every minute, or every ten where this computer
/// has a copy of the room, a computer on it is dialed again after five, and a
/// dial that nobody answers takes about four and a half. And two friends who
/// are both in a third one's room have their computers dial each other for
/// that room, again and again for a while (calls.rs). A player who asked for
/// the friend's own room then, or turned LIST ME on for it with LET FRIENDS
/// FIND ME (the page's findMe.ts), would get no knock from a dial that ended
/// with its own room.
#[cfg(feature = "chia-read")]
pub(crate) fn rooms_waiting_on(hub: &HubState, target: &str) -> Vec<String> {
    let mut rooms = hub.knock_asks.lock().unwrap().rooms_naming(target, chia_knock::Moment::now());
    rooms.retain(|room| waits_for_a_knock_on(hub, room, target));
    rooms
}

/// 🚪 The rooms that a dial which nobody answered asks the chain for, and for a
/// knock in ([`ask_for_knock`]): those the player waits for whose pass names the
/// computer (`waiting`, [`rooms_waiting_on`]), and last the dial's own (`own`).
///
/// That one is left out where a room's list began the dial (`from_list`), which
/// has others to try, unless the player waits there (`here`,
/// [`waits_for_a_knock_on`]) and the computer has the room, by its entry on the
/// list (`from_list` says whether). Their pass need not name the computer then:
/// one that the game made itself, to a room they have been in before, names its
/// computers without their cards, which came over a link at the time. One that
/// is on the list because it waits for the room as well has nothing to let them
/// in with, and a knock on it would cost a coin of the lobby dish, and the one
/// knock a week that this computer sends it.
#[cfg(feature = "chia-read")]
fn rooms_to_knock_in(mut waiting: Vec<String>, own: &str, from_list: Option<bool>, here: bool) -> Vec<String> {
    let own_too = from_list.is_none_or(|has_the_room| has_the_room && here);
    if own_too && !waiting.iter().any(|room| room == own) {
        waiting.push(own.to_string());
    }
    waiting
}

/// 🚪 [`rooms_to_knock_in`] as things stand, for a dial of `target` that was
/// begun for `own`.
#[cfg(feature = "chia-read")]
fn rooms_to_ask_for(hub: &HubState, own: &str, target: &str, from_list: Option<bool>) -> Vec<String> {
    rooms_to_knock_in(rooms_waiting_on(hub, target), own, from_list, waits_for_a_knock_on(hub, own, target))
}

/// 🚪 The rooms a page has open ([`a_page_has_open`]), for the knocks that
/// were kept for a turn of LIST ME (`chia_publish::queue_kept_knocks`).
#[cfg(feature = "chia-publish")]
pub(crate) fn rooms_open_here(hub: &HubState) -> std::collections::HashSet<String> {
    hub.rooms.lock().unwrap().iter().filter(|(_, room)| a_page_has_open(room)).map(|(id, _)| id.clone()).collect()
}

/// 🚪 Keep a knock that could not be queued, LIST ME or the SSF wallet being
/// off, for the publisher's first tick with both on and the room open in
/// the game (`chia_knock::KnockAsks::keep`,
/// `chia_publish::queue_kept_knocks`), and what the log says of it: nothing
/// where the same one is kept already, since the log has said it then. A
/// build that only reads the chain never comes to write one, and neither does
/// a run with the watcher off (`SSF_CHIA_WATCH=0`), which is set for the whole
/// run. There it is kept for the log's sake alone, and nobody takes it up.
#[cfg(feature = "chia-read")]
fn keep_knock(hub: &SharedHub, req: chia_knock::KnockRequest) -> Option<&'static str> {
    let new = hub.knock_asks.lock().unwrap().keep(req, chia_knock::Moment::now());
    let queued_later = cfg!(feature = "chia-publish") && chia_watch::watch_enabled();
    new.then_some(if queued_later { "not queued; kept for half an hour after it was last asked for, and queued once LIST ME and the SSF wallet are on while the game has that room open" } else { "not queued" })
}

/// 📖 Whether LIST ME is on for the process's network (chia_listing.rs),
/// asked by rung 6 at each dial. A build that only reads the chain has no
/// switch, and no publisher either, which rung 6 says first.
#[cfg(feature = "chia-read")]
fn list_me_on(hub: &SharedHub) -> bool {
    #[cfg(feature = "chia-publish")]
    {
        hub.list_me.on()
    }
    #[cfg(not(feature = "chia-publish"))]
    {
        let _ = hub;
        false
    }
}

/// #231 P6b: ask for a KNOCK on the computer `target` in `room` once a dial
/// has found no way to it: one record only that computer can open, saying we
/// want in; both sides then dial on its confirmation height (`chia_knock`).
/// `None`, and nothing asked for, in a room that uses no cards, or while we
/// hold no card of the target's. Else what the room's pages are told of the
/// dial.
///
/// It is queued for the publisher (one spend per tick, once per host per era)
/// only while one runs, and the watcher with it: without the publish build and
/// the SSF wallet on the queue has no consumer, and without the watcher a sent
/// knock is never judged or dialed on, so no knock is queued or promised and
/// the log says what one needs (#272 review rounds 11 and 14). 📖 Nor is one
/// queued while the player's LIST ME is off for this network
/// (chia_listing.rs), which is asked each time, a knock being a Phone Book
/// write; the log says that instead ([`no_knock_reason`]). 🚪 The request is
/// kept for half an hour then ([`keep_knock`]), so a player who turns LIST ME
/// on after this dial need not wait for a later one to fail as well. Nothing
/// is written while it is off. A lobby dish with no mojo ready is the
/// publisher's to report.
///
/// 📞 Asked too by this node's clock, while no call to the computer is made
/// ([`knock_without_a_call`]). It goes by when the knock was last asked for, by
/// either of them, which is noted here.
#[cfg(feature = "chia-read")]
fn ask_for_knock(hub: &SharedHub, room: &str, target: &str) -> Option<String> {
    if !hub.chia_rooms.lock().unwrap().get(room).is_some_and(|cap| cap.may_use_cards()) {
        return None;
    }
    let (ck_host, kx_host) = hub.peers.lock().unwrap().card_keys_of(target)?;
    hub.knock_asks.lock().unwrap().asked_for(target, chia_knock::Moment::now());
    let req = chia_knock::KnockRequest { room: room.to_string(), host: target.to_string(), ck_host, kx_host, attempts: 0 };
    let publishing = hub.knock_publishing.load(std::sync::atomic::Ordering::Relaxed);
    if !publishing || !list_me_on(hub) {
        let (why, detail) = no_knock_reason(chia_network::net(), publishing);
        if let Some(kept) = keep_knock(hub, req) {
            println!(
                "⛓️ ChiaHub rung-6: {target} unreachable by every path — a knock through the chain for room {room} would reach it, but this node cannot write one: {why} ({kept})"
            );
        }
        return Some(detail);
    }
    if chia_knock::enqueue(&mut hub.knock_queue.lock().unwrap(), req) {
        println!(
            "⛓️ ChiaHub rung-6: {target} unreachable by every path — a knock for room {room} is queued (written once per era; both sides dial on its confirmation height)"
        );
    }
    Some("no route; knocking through the chain".to_string())
}

/// 🚪 The knocks on the computers that did not answer, by this node's own clock:
/// each is seen to every half minute ([`knock_without_a_call`]), for as long as
/// the node runs.
#[cfg(feature = "chia-read")]
async fn knock_on_those_who_did_not_answer(hub: SharedHub) {
    let mut tick = tokio::time::interval(hub.calls.times().look);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tick.tick().await;
        for target in hub.calls.who_did_not_answer() {
            knock_without_a_call(&hub, &target);
        }
    }
}

/// 📞 Nobody answered the last call to the computer `target`, and there has been
/// no link since (calls.rs): the knock on it is asked for here, with no call, in
/// a room that the game wants a link with it in ([`wanted_in`]), ten minutes
/// after it was last asked for (`chia_knock::KnockAsks::is_due`).
///
/// A knock is asked for at the end of a call that nobody answered
/// ([`dial_peer_inner`]). While a computer was called for as long as it was
/// named, whatever a knock still waited for had come by the end of some later
/// call. Now that the calls end, or come once an hour at most, these would bring
/// none, or a late one:
/// - another room that the computer is named in, and that the player does not
///   wait for: the calls go by the computer, a knock is for a room, and the last
///   call may have been for a public one, where nobody is knocked on. The game
///   opens every room it has a pass to at its start, so one call then stands for
///   all the rooms that name the computer;
/// - the computer's card, come after the last call;
/// - LIST ME or the SSF wallet turned on more than half an hour after the last
///   call (`chia_knock::KEPT_FOR_SECS`);
/// - a knock given up after its tries, or confirmed outside its era
///   (`chia_knock::ASKED_AGAIN`);
/// - the next era.
///
/// Nor would a page's naming of the computer be a time to ask at: a page whose
/// room stands still names nobody for hours.
///
/// Nothing is asked for while a dial has the computer, whichever that is
/// (`hub.dialing`). A call goes on to the chain after its attempts, and can link
/// the two there: a knock written meanwhile would be a coin of the lobby dish
/// spent for nothing, and the host's one knock of the era. One is written for
/// each host and era, as ever (`chia_knock::KnockBook::knocked_this_era`), and
/// none while LIST ME is off. While Chia is off on this computer nothing is
/// asked for, as at the end of a call. The page is told nothing of it: it has
/// heard the end of the call, or hears from [`tell_owed`] that nobody answers.
///
/// Only for a computer that a page of the game names, and not for one that the
/// mesh alone does (its graft): that looks for further neighbors in a room that
/// somebody has let this computer into.
#[cfg(feature = "chia-read")]
fn knock_without_a_call(hub: &SharedHub, target: &PublicKey) {
    if chia_strict::strict() || hub.dialing.lock().unwrap().contains(target) {
        return;
    }
    let host = target.to_string();
    if !hub.knock_asks.lock().unwrap().is_due(&host, chia_knock::Moment::now()) {
        return;
    }
    let Some(room) = wanted_in(hub, target) else { return };
    // Knocked on in this era already, by the book: the publisher would drop
    // the request, and the log would say that one is queued.
    let era = hub.chia_peak.lock().unwrap().fresh(chia_resolve::unix_now()).map(chia_lane::era_of);
    if era.is_some_and(|era| hub.knocks.lock().unwrap().knocked_this_era(&host, era)) {
        return;
    }
    ask_for_knock(hub, &room, &host);
}

#[cfg(all(test, feature = "chia-read"))]
mod rooms_to_knock_in_tests {
    use super::rooms_to_knock_in;

    /// A dial that nobody answered asks for the knock in every room the player
    /// waits for whose pass names the computer, whatever room it was for: a
    /// computer is dialed once at a time, so the ask of such a room's page
    /// began no dial of its own. In its own room too, once, as it always did;
    /// save where a room's list began it, and the player does not wait there,
    /// or the computer waits for that room as they do.
    #[test]
    fn a_dial_asks_for_the_knock_wherever_the_player_waits_for_the_computer() {
        let rooms = |rooms: &[&str]| rooms.iter().map(|room| room.to_string()).collect::<Vec<_>>();
        // No list began it, or one says whether the computer has the room.
        let (no_list, has_it, waits_too) = (None, Some(true), Some(false));
        for from_list in [no_list, has_it] {
            assert_eq!(rooms_to_knock_in(rooms(&["asked last", "asked before"]), "asked before", from_list, true), ["asked last", "asked before"]);
            assert_eq!(rooms_to_knock_in(rooms(&["waited for"]), "waited for too", from_list, true), ["waited for", "waited for too"], "a pass that names it goes first");
            assert_eq!(rooms_to_knock_in(rooms(&[]), "waited for", from_list, true), ["waited for"], "and none need name it");
        }
        assert_eq!(rooms_to_knock_in(rooms(&["waited for"]), "shared", no_list, false), ["waited for", "shared"]);
        assert_eq!(rooms_to_knock_in(rooms(&["waited for"]), "shared", has_it, false), ["waited for"]);
        assert_eq!(rooms_to_knock_in(rooms(&[]), "shared", no_list, false), ["shared"], "nobody waits: the dial's own room, as ever");
        assert!(rooms_to_knock_in(rooms(&[]), "shared", has_it, false).is_empty(), "and none for one of a list, which has others");
        assert!(rooms_to_knock_in(rooms(&[]), "waited for", waits_too, true).is_empty(), "nor for one that waits there itself");
        assert_eq!(rooms_to_knock_in(rooms(&["waited for"]), "waited for", waits_too, true), ["waited for"], "unless a pass names it");
    }

    /// 📞 The call that calls.rs counts as the one nobody answered is a dial
    /// that goes on to the chain: every dial that no list began, and one of a
    /// list where the player waits for a room that the computer may let them
    /// into. A list's dial that ends with the ladder is not counted, nor is a
    /// try at the moment of two computers, which is dialed as one of a list:
    /// it would use up the one call that a computer is owed with a new
    /// record, or at that moment where it was linked with this one before,
    /// and the chain would never be asked. The count is taken in one place,
    /// and that place asks this.
    #[test]
    fn a_dial_of_a_list_that_ends_with_the_ladder_is_not_the_call_that_counts() {
        use super::is_a_whole_call;
        let rooms = |rooms: &[&str]| rooms.iter().map(|room| room.to_string()).collect::<Vec<_>>();
        let (no_list, has_it, waits_too) = (None, Some(true), Some(false));
        // A page's naming, the mesh or a look began it: always, whoever waits.
        assert!(is_a_whole_call(&rooms_to_knock_in(rooms(&[]), "shared", no_list, false)));
        assert!(is_a_whole_call(&rooms_to_knock_in(rooms(&["waited for"]), "shared", no_list, true)));
        // A list began it and nobody waits, or the computer waits as well.
        assert!(!is_a_whole_call(&rooms_to_knock_in(rooms(&[]), "shared", has_it, false)));
        assert!(!is_a_whole_call(&rooms_to_knock_in(rooms(&[]), "waited for", waits_too, true)));
        // A list began it, and the player waits: it goes on to the chain.
        assert!(is_a_whole_call(&rooms_to_knock_in(rooms(&[]), "waited for", has_it, true)));
        assert!(is_a_whole_call(&rooms_to_knock_in(rooms(&["waited for"]), "shared", has_it, false)));
        // (The words are joined here so that this test is not a second place.)
        let src = include_str!("main.rs");
        let told = ["hub.calls.", "unanswered("].concat();
        assert_eq!(src.matches(&told).count(), 1, "the book of calls is told of an unanswered call in one place");
        let place = ["    if is_a_whole_call(&ask_for) {\n        ", told.as_str(), "&target_pub_key, tried);\n    }\n"].concat();
        assert!(src.contains(&place), "and only of a whole call");
    }
}

#[cfg(all(test, feature = "chia-read"))]
mod no_knock_reason_tests {
    use super::no_knock_reason;
    use crate::chia_network::ChiaNet;

    /// On both networks alike (stage 4 design §4.5 (6)): with no publisher
    /// or no watcher, the build, wallet and watcher reason; with both, the
    /// player's switch, by its name and with the network's. Neither says the
    /// wallet does not pay: a knock is no longer the wallet's to pay for off
    /// a test network.
    #[test]
    fn rung_6_names_the_real_reason_no_knock_is_queued() {
        for net in ChiaNet::ALL {
            let (why, detail) = no_knock_reason(net, false);
            assert!(why.contains("SSF wallet on") && why.contains("SSF_CHIA_WATCH"), "{why}");
            assert_eq!(detail, "no route; this node cannot knock (publishing or the watcher off)");
            let (why, detail) = no_knock_reason(net, true);
            assert_eq!(why, format!("LIST ME is off for {}, and a knock is a Phone Book write (the SpacePhone's Network settings turn it on)", net.name()));
            assert_eq!(detail, format!("no route; LIST ME is off for {}, so this node writes no knock", net.name()));
            assert!(!why.contains("pays") && !why.contains("yet") && !detail.contains("yet"), "{why} / {detail}");
        }
    }
}

/// 🚪 Where the computer `target` may be, whom a dial with the addresses
/// `hinted` means: those, and what the endpoint has learned for it by itself
/// (the DHT's address record, for a dial that came with a node id alone).
async fn where_it_may_be(iroh_ep: &IrohEndpoint, target: &PublicKey, hinted: &[SocketAddr]) -> Vec<SocketAddr> {
    let mut hints = hinted.to_vec();
    if let Some(info) = iroh_ep.remote_info(*target).await {
        hints.extend(info.addrs().filter_map(|known| match known.addr() {
            iroh::TransportAddr::Ip(ip) => Some(*ip),
            _ => None,
        }));
    }
    hints
}

/// 🚪 What one dial knows of the openings toward this computer
/// (dht_knock.rs): nothing in a build without the knock.
#[cfg(feature = "chia-read")]
type Led = dht_knock::Led;
#[cfg(not(feature = "chia-read"))]
#[derive(Default)]
struct Led;

/// 📞 The addresses that the computer `target` cannot be at, as far as this
/// one can tell now (not_there.rs): its own, and those that its links with
/// other computers stand on.
fn ruled_out_for(hub: &SharedHub, iroh_ep: &IrohEndpoint, target: &PublicKey) -> not_there::RuledOut {
    #[cfg(feature = "chia-read")]
    let others = dht_knock::addrs_of_others(hub, target);
    #[cfg(not(feature = "chia-read"))]
    let others = {
        let _ = (hub, target);
        std::collections::HashSet::new()
    };
    not_there::RuledOut::new(not_there::Mine::of(iroh_ep), others)
}

/// 🚪 The addresses that a call to the computer `target` would go to (calls.rs
/// `known_at`), without those it cannot be at ([`ruled_out_for`]): for the
/// holds that a knock sets (chia_watch.rs `dialback_addrs`).
#[cfg(feature = "chia-read")]
pub(crate) fn called_at(hub: &SharedHub, iroh_ep: &IrohEndpoint, target: &PublicKey) -> Vec<SocketAddr> {
    ruled_out_for(hub, iroh_ep, target).left(&hub.calls.known_at(target))
}

/// What came of an attempt that had nowhere to go ([`nowhere_to_go`]).
enum Nowhere {
    /// The dial is over: its computer is linked by another path, or the room
    /// is gone.
    Over,
    /// There is somewhere to go after all.
    Go(EndpointAddr),
    /// Nothing, for as long as an attempt lasts that nobody answers.
    Unanswered,
}

/// 📞 An attempt of the dial to `target` that sends nothing (not_there.rs):
/// every address the dial has seen for it (`seen`) is this computer's own, or
/// one that another computer is linked on. It waits as long as an attempt
/// lasts that nobody answers, so the dial takes its usual time and the next
/// one begins no sooner. It waits less where the dial can go on: the address
/// lookup, asked once as for any attempt, names another address; the computer
/// opens toward this one (dht_knock.rs); or, looked at every second as a link
/// by another path is, one of its addresses is nobody else's any more.
async fn nowhere_to_go(hub: &SharedHub, iroh_ep: &IrohEndpoint, room_id: &str, target: PublicKey, seen: &std::collections::BTreeSet<SocketAddr>, led: &mut Led) -> Nowhere {
    let to = |addrs: Vec<SocketAddr>| addrs.into_iter().fold(EndpointAddr::new(target), EndpointAddr::with_ip_addr);
    let ruled_out = ruled_out_for(hub, iroh_ep, &target);
    let named = not_there::named(iroh_ep, target, &ruled_out);
    #[cfg(feature = "chia-read")]
    let opens = {
        let known: Vec<SocketAddr> = seen.iter().copied().collect();
        dht_knock::opens(hub, &target, std::time::Instant::now(), led, move || std::future::ready(known.clone()))
    };
    #[cfg(not(feature = "chia-read"))]
    let opens = {
        let _ = led;
        std::future::pending::<Vec<std::net::SocketAddrV4>>()
    };
    let unanswered = tokio::time::sleep(not_there::UNANSWERED);
    tokio::pin!(named, opens, unanswered);
    let mut look = tokio::time::interval(std::time::Duration::from_secs(1));
    loop {
        tokio::select! {
            () = &mut unanswered => return Nowhere::Unanswered,
            there = &mut named => return Nowhere::Go(there),
            back = &mut opens => return Nowhere::Go(to(back.into_iter().map(SocketAddr::V4).collect())),
            _ = look.tick() => {
                if !still_lacks(hub, room_id, &target) {
                    return Nowhere::Over;
                }
                let free = ruled_out_for(hub, iroh_ep, &target).left(seen);
                if !free.is_empty() {
                    return Nowhere::Go(to(free));
                }
            }
        }
    }
}

/// One attempt of a dial: to every address of `to` at once, for as long as the
/// endpoint waits for an answer. 🚪 And where the computer it means opens
/// toward this one meanwhile, a second dial goes there beside it: the first
/// sends ever more seldom, after fifteen seconds for the last time.
#[cfg(feature = "chia-read")]
async fn attempt_while_it_opens(
    hub: &SharedHub,
    iroh_ep: &IrohEndpoint,
    to: EndpointAddr,
    hinted: &[SocketAddr],
    led: &mut dht_knock::Led,
) -> std::result::Result<iroh::endpoint::Connection, iroh::endpoint::ConnectError> {
    use n0_future::StreamExt;
    let (target, began) = (to.id, std::time::Instant::now());
    let mut dials = n0_future::FuturesUnordered::new();
    dials.push(meant_for::dial(iroh_ep, to));
    loop {
        tokio::select! {
            Some(ended) = dials.next() => match ended {
                Err(e) if !dials.is_empty() => println!("🚪 DHT knock: no way to {} there ({e}); its dial goes on", target.fmt_short()),
                ended => return ended,
            },
            back = dht_knock::opens(hub, &target, began, led, || where_it_may_be(iroh_ep, &target, hinted)) => {
                let there = back.into_iter().fold(EndpointAddr::new(target), |to, addr| to.with_ip_addr(SocketAddr::V4(addr)));
                dials.push(meant_for::dial(iroh_ep, there));
            }
        }
    }
}

/// 📞 Whether a dial that nobody answered was a whole call, the kind that
/// calls.rs counts: one that goes on past the ladder, to the chain, in the
/// rooms of `ask_for` ([`rooms_to_knock_in`], and in a build without the
/// chain the dial's own room). That is every dial a page's naming, the mesh
/// or a look began, and one of a room's list only where the player waits
/// for a room that the computer may let them into. The other dials of a
/// list end with the ladder: the list has more computers to try.
fn is_a_whole_call(ask_for: &[String]) -> bool {
    !ask_for.is_empty()
}

/// 📞 Whether a dial of so many attempts is a try at the moment of two
/// computers ([`begin_try`]): the node's own, once an hour, and most often for
/// a computer that is off. The room's pages hear of one where it lands, and
/// not that it began or that nobody answered. A page shows a dial that gave
/// up in red and tells the player to look at their router, and for a try it
/// would do so once an hour, for a computer that is not there.
fn is_a_try(attempts: u32) -> bool {
    attempts < MAX_DIAL_ATTEMPTS
}

/// Bind the connection to `room_id` (so its inbound ticks fan out — issue #60
/// symptom 4), report dialing/connected/failed to the browser, rebuild the
/// EndpointAddr from the hints each attempt, and re-check remote_peers before
/// every attempt so a peer another path already linked is left alone.
/// `from_list`: the target is one of those on the room's list (room_list.rs),
/// and whether it has the room, by its entry there; or its beacon is lit
/// ([`dial_by_their_beacons`]), and it has. Nobody answering, such a
/// dial ends without asking the chain (rung 6): the list has others. It goes on
/// to it only for a room the player waits for (`rooms_to_knock_in`): this one,
/// where the target has it and can be knocked on, or one whose pass names the
/// target by its card. And the room's pages hear that one began, or gave up,
/// only while the room has no way in. A try at the moment of two computers is
/// dialed the same way ([`begin_try`]), as one that nothing says has the room.
/// `attempts`: how many the dial makes. [`MAX_DIAL_ATTEMPTS`], and fewer for
/// such a try, which the room's pages hear of only where it lands
/// ([`is_a_try`]).
async fn dial_peer_inner(
    hub: SharedHub,
    iroh_ep: IrohEndpoint,
    room_id: String,
    target_pub_key: PublicKey,
    target_str: String,
    relay_hints: Vec<String>,
    direct_hints: Vec<String>,
    dial_tier: u8,
    send: Option<std::sync::Arc<tokio::sync::Mutex<wtransport::SendStream>>>,
    from_list: Option<bool>,
    attempts: u32,
) {
    let has_a_link = |room: &str| hub.rooms.lock().unwrap().get(room).is_some_and(|room| !room.remote_peers.is_empty());
    let a_try = is_a_try(attempts);
    if !(a_try || from_list.is_some() && has_a_link(&room_id)) {
        report_dial_status(&hub, &send, &room_id, &target_str, "dialing", None).await;
    }
    // 🚪 While this dial runs, a knock through the DHT (dht_knock.rs): a
    // target behind a router that answers nobody sees it and opens toward us,
    // and one of the attempts below then lands. Nothing is sent for a target
    // that answers at once. Dropped, and the knocking stopped, the moment an
    // attempt lands, and otherwise when the dial ends, however it ends (the
    // chain's rung 6 below is still this dial, and its holds are helped by a
    // knock as the ladder's attempts are).
    #[cfg(feature = "chia-read")]
    let knocking = dht_knock::knock_while_dialing(&hub, &iroh_ep, &room_id, target_pub_key);
    let mut delay = std::time::Duration::from_millis(DIAL_BACKOFF_START_MS);
    let mut led = Led::default();
    let mut strangers = meant_for::Strangers::default();
    // 📞 The failed attempts, by what came of them. The log has a line for each,
    // or one for all where nobody answered the last dial either.
    let again = hub.unanswered.lock().unwrap().contains(&target_pub_key);
    let mut failed = std::collections::BTreeMap::<String, usize>::new();
    // 📞 Every address this dial has known for its computer, from its hints
    // and from the endpoint: the endpoint forgets them in time, and an attempt
    // that has nowhere to go but to them sends nothing (not_there.rs).
    let mut seen = std::collections::BTreeSet::<SocketAddr>::new();
    // 📞 When the last attempt began: a look at the computer's record that
    // came before it has missed nothing (calls.rs).
    let mut tried = std::time::Instant::now();
    let mut attempt = 1;
    while attempt <= attempts {
        if !still_lacks(&hub, &room_id, &target_pub_key) {
            // Already linked by another path, as where that computer's own dial
            // came first. The pages were told that this one began, and are to
            // ask the computer for what it has of the room.
            report_unasked(&hub, &room_id, &[target_pub_key]).await;
            return;
        }
        tried = std::time::Instant::now();

        let mut addr = EndpointAddr::new(target_pub_key);
        for relay_url_str in &relay_hints {
            match relay_url_str.parse::<RelayUrl>() {
                Ok(relay_url) => addr = addr.with_relay_url(relay_url),
                Err(e) => eprintln!("⚠️ Ignoring invalid relay hint '{}': {:?}", relay_url_str, e),
            }
        }
        let mut hinted: Vec<SocketAddr> = Vec::new();
        for direct_addr_str in &direct_hints {
            match direct_addr_str.parse::<SocketAddr>() {
                Ok(socket_addr) => hinted.push(socket_addr),
                Err(e) => eprintln!("⚠️ Ignoring invalid direct hint '{}': {:?}", direct_addr_str, e),
            }
        }
        // 📞 And where the latest record says it is that a look of this
        // node's own found (calls.rs): the endpoint's lookup goes by the first
        // answer it gets, which can be the record from before.
        for found in hub.calls.found(&target_pub_key) {
            if !hinted.contains(&found) {
                hinted.push(found);
            }
        }
        // 📞 The dial is handed no address where its computer cannot be: this
        // computer's own, or one that another computer is linked on
        // (not_there.rs). Where it may be is still learned from them, since
        // it can be behind the same router (dht_knock.rs `Led`).
        let hints = where_it_may_be(&iroh_ep, &target_pub_key, &hinted).await;
        seen.extend(hints.iter().copied());
        let ruled_out = ruled_out_for(&hub, &iroh_ep, &target_pub_key);
        for socket_addr in ruled_out.left(&hinted) {
            addr = addr.with_ip_addr(socket_addr);
        }
        // 🚪 The computer we knocked on opened toward us from an address its
        // router picked for us alone: dial it there too (dht_knock.rs
        // `CameIn`).
        #[cfg(feature = "chia-read")]
        for back in dht_knock::opened(&hub, &target_pub_key, &hints, &mut led) {
            addr = addr.with_ip_addr(SocketAddr::V4(back));
        }
        // 📞 An attempt that has nowhere to go sends nothing. It ends as one
        // that nobody answered, after as long, unless something comes up that
        // the dial can go by. One that knows of no address at all is not of
        // that kind: the endpoint looks its computer up.
        let nowhere = addr.is_empty() && ruled_out.leaves_nothing_of(&seen) && !not_there::by_relay(&iroh_ep, target_pub_key).await;
        let to = if nowhere {
            match nowhere_to_go(&hub, &iroh_ep, &room_id, target_pub_key, &seen, &mut led).await {
                Nowhere::Over => continue,
                Nowhere::Go(to) => Some(to),
                Nowhere::Unanswered => None,
            }
        } else {
            Some(addr)
        };
        let landed = match to {
            Some(to) => {
                #[cfg(feature = "chia-read")]
                let landed = attempt_while_it_opens(&hub, &iroh_ep, to, &hinted, &mut led).await;
                #[cfg(not(feature = "chia-read"))]
                let landed = meant_for::dial(&iroh_ep, to).await;
                landed.map_err(Some)
            }
            None => Err(None),
        };
        match landed {
            Ok(iroh_conn) => {
                // The dial landed: the knocking ends here, before anything is
                // waited for (the report below waits on the page's stream).
                #[cfg(feature = "chia-read")]
                drop(knocking);
                println!(
                    "🎯 Iroh connection secured to peer node (attempt {}/{}).",
                    attempt, attempts
                );
                {
                    let mut rooms = hub.rooms.lock().unwrap();
                    if let Some(room) = rooms.get_mut(&room_id) {
                        let hints = PeerHints { relay_urls: relay_hints.clone(), direct_addrs: direct_hints.clone() };
                        link_peer(&iroh_ep.id(), room, target_pub_key, MemberEntry::new(iroh_conn.clone(), dial_tier, hints));
                    }
                }
                name_the_room(&hub, &iroh_conn, &room_id);
                // The connection is read from before the pages are told: what
                // the peer answers to a page's question must find its reader,
                // however long the report below waits on a page's stream.
                let hub_out = hub.clone();
                let iroh_out = iroh_ep.clone();
                let room_out = room_id.clone();
                tokio::spawn(async move {
                    if let Err(e) =
                        handle_iroh_connection(hub_out, iroh_conn, iroh_out, Some(room_out)).await
                    {
                        eprintln!("⚠️ Outbound P2P peer loop closed: {:?}", e);
                    }
                });
                report_dial_status(&hub, &send, &room_id, &target_str, "connected", None).await;
                return;
            }
            // `ended` is the endpoint's word for an attempt that went out,
            // and nothing for one that had nowhere to go.
            Err(ended) => {
                let why = ended.as_ref().map_or_else(|| not_there::UNSENT.to_string(), |e| format!("{e:?}"));
                if !again {
                    eprintln!("⚠️ Dial attempt {attempt}/{attempts} to {target_str} failed: {why}");
                }
                *failed.entry(why).or_default() += 1;
                // 🚪 Where the computer may be, as far as this attempt has
                // shown. Asked now and not during the wait: the endpoint
                // forgets a wrong address only while nobody asks.
                let shown = where_it_may_be(&iroh_ep, &target_pub_key, &hinted).await;
                seen.extend(shown.iter().copied());
                #[cfg(feature = "chia-read")]
                led.learn(&shown);
                #[cfg(feature = "chia-read")]
                let openings = led.openings();
                #[cfg(not(feature = "chia-read"))]
                let openings = 0;
                // 📞 Another computer answered, one on an older version: that
                // was no attempt at the one this dial means (meant_for.rs).
                let on = if ended.as_ref().is_some_and(meant_for::another_answered) { strangers.answered(openings) } else { None };
                let wait = on.unwrap_or(delay);
                if on.is_none() {
                    attempt += 1;
                    delay = std::cmp::min(
                        delay * 2,
                        std::time::Duration::from_millis(DIAL_BACKOFF_CAP_MS),
                    );
                }
                if attempt <= attempts {
                    // Once it opens toward this computer, or has dialed it
                    // itself, there is nothing left to wait for.
                    #[cfg(feature = "chia-read")]
                    let opens = dht_knock::opens(&hub, &target_pub_key, std::time::Instant::now(), &mut led, || std::future::ready(Vec::new()));
                    #[cfg(not(feature = "chia-read"))]
                    let opens = std::future::pending::<()>();
                    tokio::select! {
                        () = tokio::time::sleep(wait) => {}
                        () = linked_by_another_path(&hub, &room_id, &target_pub_key) => {}
                        _ = opens => {}
                    }
                }
            }
        }
    }

    // Linked by another path while the last attempt ran.
    if linked_in_room(&hub, &room_id, &target_pub_key) {
        report_unasked(&hub, &room_id, &[target_pub_key]).await;
        return;
    }
    if again {
        let failed: Vec<String> = failed.iter().map(|(why, times)| format!("{times} × {why}")).collect();
        eprintln!("⚠️ Nobody answered for {target_str} this time either: {}", failed.join(", "));
    }
    hub.unanswered.lock().unwrap().insert(target_pub_key);

    // 🚪 One of those on the room's list ends here, save where the player
    // waits for this room and the target has it, or for one whose pass names
    // the target, and the chain may know the way (`rooms_to_knock_in`). For
    // another room the dial goes on in its name; the list says nothing of the
    // target there.
    let no_route = format!("no route after {attempts} attempts");
    #[cfg(feature = "chia-read")]
    let ask_for = rooms_to_ask_for(&hub, &room_id, &target_str, from_list);
    #[cfg(not(feature = "chia-read"))]
    let ask_for = if from_list.is_none() { vec![room_id.clone()] } else { Vec::new() };
    // 📞 The call that counts as the one nobody answered (calls.rs) is a
    // whole one: it goes on from here, to the chain where that is asked. A
    // computer is owed one such call when its record on the DHT is new, and
    // one that was linked with this computer before is owed one an hour, at
    // the moment that the two have in common. A dial that a room's list
    // began and that ends here is not counted, nor is a try at that moment
    // (`begin_try`): it would use that call up, with the chain never asked.
    if is_a_whole_call(&ask_for) {
        hub.calls.unanswered(&target_pub_key, tried);
    }
    let (room_id, from_list) = if ask_for.contains(&room_id) {
        (room_id, from_list)
    } else {
        if !a_try && !has_a_link(&room_id) {
            report_dial_status(&hub, &send, &room_id, &target_str, "failed", Some(&no_route)).await;
        }
        match ask_for.into_iter().next() {
            Some(waited_for) => (waited_for, Some(false)),
            None => return,
        }
    };

    // [ChiaHub rung-6 fall-through] (Slice 5b, hold window since #231 P1). The
    // direct dial ladder is exhausted: rungs 1–4 (mDNS/DHT/hub/gossip/punch)
    // found no route. "Identity known, route unknown" is exactly the state the
    // chain makes recoverable with zero live infrastructure. If the browser
    // delivered this room's key (Slice 3) and the room is not public space
    // (N8/D6), resolve the target's CURRENT presence from testnet11 and HOLD the
    // dial on its public addrs: one attempt every 15 s for 3 min, so the other
    // side's own hold (its watcher sees us a beat later) finds our pinhole warm.
    // The resolve is a ~19s block query, so it runs OFF the `rooms` lock and only
    // after the fast ladder gave up — the chain is an address book, never a pipe.
    // ⛓️ While Chia is off on this computer (chia_strict.rs) rung 6 returns at
    // once: no resolve, no knock, no beacon, the dial ending as it would in a
    // build without the chain.
    #[cfg(feature = "chia-read")]
    if chia_strict::strict() {
        if !again {
            println!("⛓️ ChiaHub rung-6: {target_str} unreachable by every direct path. Chia is off on this computer, so the chain is not asked.");
        }
        report_dial_status(&hub, &send, &room_id, &target_str, "failed", Some(&no_route)).await;
        return;
    }
    #[cfg(feature = "chia-read")]
    {
        // #231 P6a, FIRST: the target's PER-NODE presence, when its contact card
        // is in the address book (we met it in a private room before). Found by
        // the node's own key and the chain's era, whatever room this dial is
        // for. A hold that lands settles the dial; one that fails falls through
        // to the room-keyed v1 record below, which is tried only when it names
        // addresses the contact-key hold did not (v1 republishes on every
        // address change at once, the v2 record is debounced and capped).
        let mut held_by_ck: Option<Vec<SocketAddr>> = None;
        let target_ck = hub.peers.lock().unwrap().ck_of(&target_str);
        if let Some(ck) = target_ck {
            // The node's own network: its hints and seals are that network's
            // (stage 4 design §3.5).
            match chia_resolve::resolve_presence_by_ck(chia_network::net(), &ck, &target_str).await {
                Ok(Some(rec)) => {
                    let addrs = chia_public_dial_addrs(&rec.addrs);
                    if addrs.is_empty() {
                        println!("⛓️ ChiaHub rung-6: {target_str} found by contact key, but its presence record carries no public addr");
                    } else {
                        println!(
                            "⛓️ ChiaHub rung-6: {target_str} found by contact key — {} public addr(s), holding the dial for {}s",
                            addrs.len(),
                            chia_watch::HOLD_WINDOW.as_secs()
                        );
                        let ok = hold_dial(
                            hub.clone(),
                            iroh_ep.clone(),
                            room_id.clone(),
                            target_pub_key,
                            target_str.clone(),
                            addrs.clone(),
                            dial_tier,
                            send.clone(),
                        )
                        .await;
                        // Recorded from the link itself: `ok` is also true when the
                        // room went away mid-hold, which is neither contact nor failure.
                        let linked = linked_in_room(&hub, &room_id, &target_pub_key);
                        if linked || !ok {
                            let now = chia_resolve::unix_now();
                            let mut book = hub.peers.lock().unwrap();
                            if linked {
                                book.note_ok(&target_str, now);
                            } else {
                                book.note_fail(&target_str, now);
                            }
                            let _ = book.save(std::path::Path::new(chia_contact::PEERS_FILE));
                        }
                        if ok {
                            return;
                        }
                        let mut sorted = addrs;
                        sorted.sort();
                        held_by_ck = Some(sorted);
                    }
                }
                Ok(None) => println!("⛓️ ChiaHub rung-6: no presence record under {target_str}'s contact key this era or last"),
                Err(e) => eprintln!("⛓️ ChiaHub rung-6 contact-key resolve error: {e:#}"),
            }
        }
        // 🕳️ The room's v1 record, on a test network only
        // (`chia_resolve::reads_v1`): off one no station writes a v1 record,
        // and the lookup would only show a full node which private room this
        // station is dialing in.
        let chia_cap = hub.chia_rooms.lock().unwrap().get(&room_id).cloned();
        if let Some(cap) = chia_cap {
            if cap.may_read() && chia_resolve::reads_v1(chia_network::net()) {
                match chia_resolve::resolve_target(&cap.room_key, &target_str).await {
                    Ok(Some(rec)) => {
                        let addrs = chia_public_dial_addrs(&rec.addrs);
                        let same_as_held = held_by_ck.as_ref().is_some_and(|held| {
                            let mut sorted = addrs.clone();
                            sorted.sort();
                            &sorted == held
                        });
                        if addrs.is_empty() {
                            println!("⛓️ ChiaHub rung-6: resolved {target_str} but no public addr survived the trust filter");
                        } else if same_as_held {
                            println!("⛓️ ChiaHub rung-6: the room record names the same addresses the contact-key hold just tried — not holding again");
                        } else {
                            println!(
                                "⛓️ ChiaHub rung-6: resolved {target_str} on-chain — {} public addr(s), holding the dial for {}s",
                                addrs.len(),
                                chia_watch::HOLD_WINDOW.as_secs()
                            );
                            // hold_dial reports its own outcome to the browser.
                            let ok = hold_dial(
                                hub.clone(),
                                iroh_ep.clone(),
                                room_id.clone(),
                                target_pub_key,
                                target_str.clone(),
                                addrs,
                                dial_tier,
                                send.clone(),
                            )
                            .await;
                            // The dial as a whole reached the peer (judged on the room,
                            // since a vanished room also ends the hold with `true`): the
                            // failure the contact-key leg noted above was a stale v2
                            // address, not an unreachable peer, and must not count
                            // toward pruning.
                            if held_by_ck.is_some() && linked_in_room(&hub, &room_id, &target_pub_key) {
                                let mut book = hub.peers.lock().unwrap();
                                if book.peers.contains_key(&target_str) {
                                    book.note_ok(&target_str, chia_resolve::unix_now());
                                    let _ = book.save(std::path::Path::new(chia_contact::PEERS_FILE));
                                }
                            }
                            // Settled only when the peer linked (or the room went
                            // away, which `ok` also says). A hold on stale v1
                            // addresses falls through to the knock below, as the
                            // contact-key hold does: returning here left a host
                            // with stale addresses never knocked on (#272 review).
                            if ok {
                                return;
                            }
                        }
                    }
                    Ok(None) => {}
                    Err(e) => eprintln!("⛓️ ChiaHub rung-6 resolve error: {e:#}"),
                }
            }
        }
    }

    // #231 P6b: the ladder AND the chain holds are exhausted. Two last resorts,
    // by the room's posture.
    #[cfg(feature = "chia-read")]
    {
        // A private room whose host we hold a card for: KNOCK
        // (`ask_for_knock`). 🚪 First in the rooms the player waits for whose
        // pass names the target, whatever room this dial was for. All of them
        // are asked for before a page is told of one, since that waits on the
        // page's stream.
        let asked: Vec<(String, String)> = rooms_to_ask_for(&hub, &room_id, &target_str, from_list)
            .into_iter()
            .filter_map(|room| ask_for_knock(&hub, &room, &target_str).map(|said| (room, said)))
            .collect();
        let mut told = false;
        for (room, said) in asked {
            let own = room == room_id;
            report_dial_status(&hub, if own { &send } else { &None }, &room, &target_str, "failed", Some(&said)).await;
            told |= own;
        }
        if told {
            return;
        }
        // The WELCOME room (the bundled key): no inbox, no knock (N8). Dial
        // those whose BEACON is lit instead (D7), its public entry points
        // this era, by node id through the DHT, so the room is reached
        // through any of them and its relay — additive, only after the pass's
        // own hints failed, since the beacon hint is anyone's to fill. Few
        // dials end here: a newcomer's pass names nobody, and whoever does not
        // answer is not called for long (calls.rs). So the room's list asks for
        // them as well (`beacons_too` in room_list.rs).
        beacon_fallback(&hub, &iroh_ep, &room_id);
    }

    if !(from_list.is_some() && has_a_link(&room_id)) {
        report_dial_status(&hub, &send, &room_id, &target_str, "failed", Some(&no_route)).await;
    }
}

/// #231 P6b/D7: computers dialed for their beacons at a time, and the places
/// for them. One read's dials can still run when the next one's begin, where
/// the computer has slept in between.
#[cfg(feature = "chia-read")]
pub const BEACON_DIALS: usize = 3;
#[cfg(feature = "chia-read")]
static BEACON_PLACES: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(BEACON_DIALS);

/// #231 P6b/D7: what the reads of the welcome room's beacons have come to, per
/// room id. Who asks for one: [`beacon_fallback`]. Which of those asks begins
/// one: beacon_reads.rs.
#[cfg(feature = "chia-read")]
static BEACON_READS: std::sync::LazyLock<Mutex<HashMap<String, beacon_reads::Reads>>> = std::sync::LazyLock::new(Mutex::default);

/// What `ask` learns from the reads of `room_id`'s beacons.
#[cfg(feature = "chia-read")]
fn of_beacon_reads<T>(room_id: &str, ask: impl FnOnce(&mut beacon_reads::Reads) -> T) -> T {
    ask(BEACON_READS.lock().unwrap().entry(room_id.to_string()).or_default())
}

/// Is `room_id` the welcome room, by the cap that this computer's page gave for
/// it? A beacon advertises a node, not membership in any other room: dialed for
/// another public room it would open a relay-only room with no doc and nobody
/// in it (#272 review round 3), so no other room is reached by one.
#[cfg(feature = "chia-read")]
fn is_the_welcome_room(hub: &HubState, room_id: &str) -> bool {
    hub.chia_rooms.lock().unwrap().get(room_id).is_some_and(chia_rooms::ChiaRoomCap::is_welcome)
}

/// Where the beacons were read for a page that waits for a way in no longer
/// ([`waits_for_a_way_into`]), the next wait begins anew. Looked at in every
/// pass of the loop of the rooms' lists (room_list.rs), and whenever the beacons
/// are asked for, since that loop does not run in every node.
#[cfg(feature = "chia-read")]
pub(crate) fn rest_the_beacons(hub: &HubState) {
    let read_for: Vec<String> = BEACON_READS.lock().unwrap().keys().cloned().collect();
    for room_id in read_for {
        if !waits_for_a_way_into(hub, &room_id) {
            of_beacon_reads(&room_id, beacon_reads::Reads::rest);
        }
    }
}

/// #231 P6b/D7: the WELCOME room's last resort, while a page of this computer
/// waits for a way into it ([`waits_for_a_way_into`]), and no other room's: read
/// whose beacon is lit ([`whose_beacon_is_lit`]) and dial those computers
/// ([`dial_by_their_beacons`]), in a task of its own. Every beacon serves that
/// room ([`chia_publish::serves_welcome_room`]). Nothing at all while Chia is off
/// on this computer (chia_strict.rs).
///
/// Asked for by the room's list, for as long as that leads nowhere (room_list.rs
/// `beacons_too`), and at the end of a dial there that nobody answered, save one
/// to a computer on that list or one dialed for its beacon. How often it reads,
/// and whom it dials first: beacon_reads.rs.
#[cfg(feature = "chia-read")]
pub(crate) fn beacon_fallback(hub: &SharedHub, iroh_ep: &IrohEndpoint, room_id: &str) {
    if !is_the_welcome_room(hub, room_id) {
        return;
    }
    rest_the_beacons(hub);
    if !waits_for_a_way_into(hub, room_id) {
        return;
    }
    let Some(first) = of_beacon_reads(room_id, |reads| reads.begins(chia_knock::Moment::now())) else { return };
    // Said once: a computer with no way in asks again and again.
    if chia_strict::strict() {
        if first {
            println!("⛓️ ChiaHub beacons: there is no way into room {room_id} now. Chia is off on this computer, so no beacon is read.");
        }
        return;
    }
    if first {
        println!("⛓️ ChiaHub beacons: there is no way into room {room_id} now; reading whose beacon is lit. While that leads nowhere they are read again after ten minutes, then after twenty, and so on up to four hours");
    }
    let (hub, iroh_ep, room_id) = (hub.clone(), iroh_ep.clone(), room_id.to_string());
    tokio::spawn(async move {
        let lit = whose_beacon_is_lit(&room_id).await;
        dial_by_their_beacons(&hub, &iroh_ep, &room_id, lit).await;
    });
}

/// #231 P6b/D7: the beacons of this era and the last, in the order in which their
/// computers are dialed for `room_id` (beacon_reads.rs `in_turn`). None where the
/// read did not come about, which that room's next one goes by.
#[cfg(feature = "chia-read")]
async fn whose_beacon_is_lit(room_id: &str) -> Vec<chia_resolve::FoundItem<chia_lane::BeaconV2>> {
    // A beacon is signed by the node it names and checked when decoded, so the
    // chain is only its carrier: the first reachable peer will do (plan §14 (5)),
    // as for the presence reader and the watcher.
    let client = chia_chain::connect_carrier();
    let now = chia_resolve::unix_now();
    // The node's own network's beacon hints (stage 4 design §3.5).
    let read = match chia_resolve::peak_height(&client).await {
        Some(peak) => chia_resolve::read_beacons(chia_network::net(), &client, peak, now).await,
        None => Err(anyhow!("no full node said how high the chain is")),
    };
    match read {
        Ok(found) => {
            of_beacon_reads(room_id, beacon_reads::Reads::came_about);
            if found.is_empty() {
                println!("⛓️ ChiaHub beacons: nobody beacons this era or last — room {room_id} stays unreached by the chain");
            }
            beacon_reads::in_turn(found, |lit| lit.item.era, &mut rand::thread_rng())
        }
        Err(e) => {
            if of_beacon_reads(room_id, |reads| reads.failed(chia_knock::Moment::now())) {
                eprintln!("⛓️ ChiaHub beacons: read failed: {e:#}. It is tried again after a minute at the soonest, then after two, and so on up to ten");
            }
            Vec::new()
        }
    }
}

/// #231 P6b/D7: dial the computers whose beacons are `lit`, for the welcome room
/// `room_id` and [`BEACON_DIALS`] of them at a time, until all were dialed or no
/// page waits for a way in any more ([`waits_for_a_way_into`]): the read before
/// it takes a while, and so do the dials.
///
/// Each is dialed as one of those on the room's list is (room_list.rs `dial`),
/// on its own single-flight claim: by its id alone and with a knock through the
/// DHT, since it can be behind a router that lets nobody in by now. It is an
/// unvetted member, for anybody can light a beacon.
#[cfg(feature = "chia-read")]
async fn dial_by_their_beacons(hub: &SharedHub, iroh_ep: &IrohEndpoint, room_id: &str, lit: Vec<chia_resolve::FoundItem<chia_lane::BeaconV2>>) {
    for beacon in lit {
        let Ok(place) = BEACON_PLACES.acquire().await else { return };
        if !waits_for_a_way_into(hub, room_id) {
            return;
        }
        let node = beacon.item.node_id;
        if node == iroh_ep.id() || linked_in_room(hub, room_id, &node) || !hub.dialing.lock().unwrap().insert(node) {
            continue;
        }
        of_beacon_reads(room_id, |reads| reads.dials(chia_knock::Moment::now()));
        println!(
            "⛓️ ChiaHub beacons: dialing beacon {} for room {room_id} (era {}, by node id through the DHT)",
            &node.to_string()[..16],
            beacon.item.era
        );
        let (hub, iroh_ep, room_id) = (hub.clone(), iroh_ep.clone(), room_id.to_string());
        tokio::spawn(async move {
            let relays = hub.configured_relays.clone();
            dial_peer_inner(hub.clone(), iroh_ep, room_id.clone(), node, node.to_string(), relays, Vec::new(), TIER_UNVETTED, None, Some(true), MAX_DIAL_ATTEMPTS).await;
            release_dial(&hub, node);
            // The room comes a moment after the link: nobody else is dialed
            // in between.
            if linked_in_room(&hub, &room_id, &node) {
                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
            }
            drop(place);
        });
    }
}

/// #231 P6b: hand this node's own contact card to the local tabs of `room_id`
/// (kind `card`, node-local lane), so the browser can carry it in the room's
/// passes. Sent whenever a live private cap for the room is accepted.
#[cfg(feature = "chia-read")]
async fn broadcast_own_card(hub: &SharedHub, room_id: &str) {
    let card = chia_contact::make_card(&hub.secret_key, &hub.contact_key, chia_resolve::unix_now());
    let Ok(payload) = serde_json::to_vec(&card) else { return };
    broadcast_loopback_envelope(hub, room_id, "card", payload).await;
}

/// #231 P1 HOLD WINDOW: dial `target` at `addrs` every `HOLD_PERIOD` for up to
/// `HOLD_WINDOW` (15 s × 180 s), until the connection lands or another path
/// links the peer first. The repeated Initials keep OUR NAT pinhole warm while
/// the other side's own hold — started a few beats later by its watcher, the
/// symmetric trigger — does the same, so two NATed nodes meet with no live
/// introducer. `addrs` arrive public-only from [`chia_public_dial_addrs`]; the
/// first attempt tries the IPv6 ones alone (see below), later attempts all of
/// them. The CALLER owns the `hub.dialing` single-flight claim. Reports
/// dialing/connected/failed to the browser; returns true on link, and also when
/// the hold became moot (another path linked first, or the room is gone), so
/// callers judge contact by [`linked_in_room`], not by the return value.
#[cfg(feature = "chia-read")]
pub(crate) async fn hold_dial(
    hub: SharedHub,
    iroh_ep: IrohEndpoint,
    room_id: String,
    target_pub_key: PublicKey,
    target_str: String,
    addrs: Vec<SocketAddr>,
    dial_tier: u8,
    send: Option<std::sync::Arc<tokio::sync::Mutex<wtransport::SendStream>>>,
) -> bool {
    use chia_watch::{HOLD_PERIOD, HOLD_WINDOW};
    let started_hold = std::time::Instant::now();
    let deadline = started_hold + HOLD_WINDOW;
    report_dial_status(&hub, &send, &room_id, &target_str, "dialing", Some("chain hold")).await;
    // IPv6 FIRST, for real: iroh keeps an endpoint's addresses in a set, so the
    // order we add them in says nothing about the order it probes them. The
    // first attempt therefore carries the IPv6 addresses ALONE when there are
    // any (a v6 path needs no punch and lands or fails fast); every later
    // attempt carries both families, which iroh probes together.
    let v6_only: Vec<SocketAddr> = addrs.iter().copied().filter(|sa| sa.is_ipv6()).collect();
    let mut attempt = 0u32;
    loop {
        attempt += 1;
        let still_needs = {
            let rooms = hub.rooms.lock().unwrap();
            rooms
                .get(&room_id)
                .map(|room| !room.remote_peers.contains_key(&target_pub_key))
                .unwrap_or(false)
        };
        if !still_needs {
            // Linked by another path, which the pages are told of, or the room
            // is gone.
            report_unasked(&hub, &room_id, &[target_pub_key]).await;
            return true;
        }
        let this_attempt: &[SocketAddr] =
            if attempt == 1 && !v6_only.is_empty() && v6_only.len() < addrs.len() { &v6_only } else { &addrs };
        let mut addr = EndpointAddr::new(target_pub_key);
        for sa in this_attempt {
            addr = addr.with_ip_addr(*sa);
        }
        let attempt_started = std::time::Instant::now();
        // Each attempt is bounded by ONE period, so a hung attempt (the NAT
        // drops every Initial, the usual failure) never stretches the cadence:
        // the next Initial leaves on the 15 s beat whatever happened to the
        // last one. A handshake that needs longer than 15 s has already lost.
        match tokio::time::timeout(HOLD_PERIOD, meant_for::dial(&iroh_ep, addr)).await {
            Ok(Ok(iroh_conn)) => {
                println!(
                    "🎯 ChiaHub hold: connection secured to {target_str} on attempt {attempt} after {}s",
                    started_hold.elapsed().as_secs()
                );
                {
                    let mut rooms = hub.rooms.lock().unwrap();
                    if let Some(room) = rooms.get_mut(&room_id) {
                        let hints = PeerHints { relay_urls: vec![], direct_addrs: addrs.iter().map(|s| s.to_string()).collect() };
                        link_peer(&iroh_ep.id(), room, target_pub_key, MemberEntry::new(iroh_conn.clone(), dial_tier, hints));
                    }
                }
                name_the_room(&hub, &iroh_conn, &room_id);
                // Read from first, reported second, as in `dial_peer_inner`.
                let hub_out = hub.clone();
                let iroh_out = iroh_ep.clone();
                let room_out = room_id.clone();
                tokio::spawn(async move {
                    if let Err(e) = handle_iroh_connection(hub_out, iroh_conn, iroh_out, Some(room_out)).await {
                        eprintln!("⚠️ ChiaHub-introduced peer loop closed: {:?}", e);
                    }
                });
                report_dial_status(&hub, &send, &room_id, &target_str, "connected", None).await;
                return true;
            }
            Ok(Err(e)) => {
                if attempt == 1 || attempt % 4 == 0 {
                    eprintln!("⛓️ ChiaHub hold: attempt {attempt} to {target_str} failed: {e:?}");
                }
            }
            Err(_) => {
                if attempt == 1 || attempt % 4 == 0 {
                    eprintln!("⛓️ ChiaHub hold: attempt {attempt} to {target_str} timed out");
                }
            }
        }
        let now = std::time::Instant::now();
        if now >= deadline {
            break;
        }
        let elapsed = now.saturating_duration_since(attempt_started);
        if elapsed < HOLD_PERIOD {
            tokio::time::sleep(std::cmp::min(HOLD_PERIOD - elapsed, deadline.saturating_duration_since(now))).await;
        }
        if std::time::Instant::now() >= deadline {
            break;
        }
    }
    report_dial_status(
        &hub,
        &send,
        &room_id,
        &target_str,
        "failed",
        Some(&format!("chain hold: no link after {attempt} attempts in {}s", HOLD_WINDOW.as_secs())),
    )
    .await;
    // Another path may have linked the peer since the last attempt began.
    linked_in_room(&hub, &room_id, &target_pub_key)
}

/// Handles one node↔node iroh connection. Returns a BOXED future because the
/// gossip mesh-upgrade path spawns this function recursively — a plain
/// `async fn` cannot name its own future type (E0283 cycle).
fn handle_iroh_connection(
    hub: SharedHub,
    connection: iroh::endpoint::Connection,
    iroh_ep: IrohEndpoint,
    preset_room: Option<String>,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<()>> + Send>> {
    Box::pin(async move {
    let remote_id = connection.remote_id();
    let self_id = iroh_ep.id();
    hub.unanswered.lock().unwrap().remove(&remote_id);
    hub.calls.linked(&remote_id, std::time::Instant::now());
    // Room binding (issue #60 symptom 4): a connection we DIALED already knows
    // its room, so pre-seed it. Without this, chosen_room stayed None on the
    // dialing side and its inbound-datagram gate (below) silently dropped every
    // tick the remote peer sent — the joiner saw the host's ticks vanish while
    // the accepting side (whose chosen_room gets set by the peer's first bi
    // stream) still saw the joiner. Inbound-accepted conns still pass None and
    // learn their room from the first ysync stream, exactly as before.
    let chosen_room: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(preset_room));

    // Split the two lanes into INDEPENDENT tasks. Racing them in one
    // tokio::select! starved the reliable ysync lane: a peer streaming 20Hz
    // movement ticks kept read_datagram() perpetually ready, so accept_bi() was
    // cancelled every loop iteration before it could accept a single stream — the
    // joiner received the host's TICKS (avatar spawned) but never its ysync STATE
    // (players map, chat, roomInfo). Separate loops let both lanes make progress.
    {
        let connection = connection.clone();
        let hub = hub.clone();
        let chosen_room = chosen_room.clone();
        tokio::spawn(async move {
            // Unreliable Datagram lane routing incoming ticks directly to browser WebTransport
            loop {
                let datagram = match connection.read_datagram().await {
                    Ok(d) => d,
                    Err(_) => break,
                };
                // M5.1: ANY inbound datagram from this peer proves liveness — a tick
                // OR the 6-byte heartbeat (which then falls through the tick parse
                // below as a non-tick and is harmlessly ignored). Brief lock, dropped
                // at once; never nested with the tick-dedup cache.
                {
                    let room_id_snapshot = chosen_room.lock().unwrap().clone();
                    if let Some(ref room_id) = room_id_snapshot {
                        if let Some(room) = hub.rooms.lock().unwrap().get_mut(room_id) {
                            match room.remote_peers.get_mut(&remote_id) {
                                Some(m) => m.last_seen = std::time::Instant::now(),
                                // Re-admit a pruned-but-LIVE peer (review HIGH): a transient
                                // heartbeat gap can prune a peer whose QUIC connection + this
                                // reader are still alive; without re-admission that hardens into
                                // a permanent one-way partition (we'd never relay to it again).
                                None => link_peer(&self_id, room, remote_id, MemberEntry::new(connection.clone(), TIER_UNVETTED, PeerHints::default())),
                            }
                        }
                    }
                }
                // 📞 A call's sound frame from a linked node: to this node's
                // tabs in the room, and on while its TTL lasts (as a tick).
                if let Some((ttl, origin_lane_id, frame)) = parse_mesh_media(&datagram) {
                    if !media_lane_on()
                        || !hub.tick_seen.lock().unwrap().check_and_insert(tick_seen_key(&origin_lane_id, frame))
                    {
                        continue;
                    }
                    let room_id_snapshot = chosen_room.lock().unwrap().clone();
                    if let Some(ref room_id) = room_id_snapshot {
                        let rooms = hub.rooms.lock().unwrap();
                        if let Some(room) = rooms.get(room_id) {
                            let to_tabs = tab_media(&origin_lane_id, frame);
                            for (_, wt_conn) in &room.local_connections {
                                let _ = wt_conn.send_datagram(&to_tabs[..]);
                            }
                            if ttl >= 1 {
                                let on = mesh_media(ttl - 1, &origin_lane_id, frame);
                                for (peer_id, member) in room.remote_peers.iter().filter(|(_, m)| m.in_mesh) {
                                    if *peer_id != remote_id {
                                        let _ = member.conn.send_datagram(on.clone().into());
                                    }
                                }
                            }
                        }
                    }
                    continue;
                }
                // M5.2: byte[0] is now a decrementing TTL, not a 0/1 hop flag.
                // 22B = [TTL][8B origin lane id][13B tick]; 14B = [TTL][13B tick]
                // (legacy, no sender id); 13B = bare legacy tick (no TTL → deliver
                // locally, never relay). Legacy ticks synthesize a per-node lane id
                // from the sender key — never aliased across nodes. origin_lane_id
                // keys the dedup cache.
                let (tick, ttl, origin_lane_id): (&[u8], u8, [u8; 8]) = if datagram.len() == 22 {
                    (&datagram[9..], datagram[0], datagram[1..9].try_into().unwrap())
                } else if datagram.len() == 14 {
                    // Legacy pre-M5.2 frame: byte[0] is an OLD 0/1 hop flag, NOT a
                    // TTL. Reading it AS a ttl made a version-mismatched peer's ticks
                    // parse as ttl 0/1 and get gated out of the relay below — so a
                    // joiner on an older node was invisible to sibling joiners' MOVEMENT
                    // (its chat still relayed, since ysync has no TTL). Grant a full
                    // flood budget instead; the dedup cache still kills loops.
                    (&datagram[1..], TICK_TTL_INIT, tick_lane_id(&[remote_id.as_bytes()]))
                } else if datagram.len() == 13 {
                    // Bare legacy tick, no TTL byte at all — same fix: full budget so a
                    // version-skewed joiner still reaches the rest of the room.
                    (&datagram[..], TICK_TTL_INIT, tick_lane_id(&[remote_id.as_bytes()]))
                } else {
                    (&datagram[..0], 0u8, [0u8; 8])
                };
                if tick.len() != 13 {
                    continue;
                }
                // M5.2 loop-kill — dedup BEFORE both local delivery and relay. The
                // key folds in the full 13B payload, so a wrapped u16 seq (recurs
                // every ~55 min per sender) can never alias a fresh tick and
                // false-drop it. Lifting the hop cap without this echo-storms in any
                // cycle: this is the hard constraint that makes the TTL flood safe.
                if !hub
                    .tick_seen
                    .lock()
                    .unwrap()
                    .check_and_insert(tick_seen_key(&origin_lane_id, tick))
                {
                    continue;
                }
                let room_id_snapshot = chosen_room.lock().unwrap().clone();
                if let Some(ref room_id) = room_id_snapshot {
                    let rooms = hub.rooms.lock().unwrap();
                    if let Some(room) = rooms.get(room_id) {
                        // Down to local browser tabs as [8B origin lane id][13B tick]
                        let mut addressed = Vec::with_capacity(8 + tick.len());
                        addressed.extend_from_slice(&origin_lane_id);
                        addressed.extend_from_slice(tick);
                        for (_, wt_conn) in &room.local_connections {
                            let _ = wt_conn.send_datagram(&addressed[..]);
                        }
                        // [M5.5-STUB: per-tick authorship — DEFERRED] origin_lane_id is
                        // minted by the unauthenticated tick_lane_id() and relayed VERBATIM
                        // below, so an admitted/compromised neighbor can forge any foreign
                        // origin_lane_id and flood it within its TTL budget. Closing this
                        // needs a periodic SIGNED epoch key binding origin_lane_id → a
                        // trusted pubkey, carried on the RELIABLE lane (a 64B Ed25519 sig
                        // can't fit the 13/22B datagram budget — it must be amortized
                        // per-epoch, not per-tick) and verified here before relay. The
                        // browser can't participate (it holds no tick-lane key), so this is
                        // a node-only seam. Deferred per m345-v029-build-plan §M5.5: for the
                        // 3–8 node trusted rooms this release targets, spoof resistance rests
                        // on neighbor-trust + TTL + dedup, which is an acceptable interim.
                        //
                        // M5.2 multi-hop flood: while TTL allows, relay the tick with a
                        // decremented TTL to the bounded NEIGHBOR set (M5.3 in_mesh),
                        // except the peer we received it from. The dedup above (not the
                        // back-edge filter alone) is what kills 3rd-node return loops.
                        // Relay while any budget remains (was `ttl > 1`): the DEDUP
                        // cache above — not the TTL — is what kills return loops (M5.2
                        // note), so a ttl==1 frame should still get its single hop out
                        // to the neighbor set instead of dying one node short. A
                        // genuinely exhausted frame (ttl 0) still stops here.
                        if ttl >= 1 {
                            let mut relayed = Vec::with_capacity(1 + 8 + tick.len());
                            relayed.push(ttl.saturating_sub(1));
                            relayed.extend_from_slice(&origin_lane_id);
                            relayed.extend_from_slice(tick);
                            for (peer_id, member) in room.remote_peers.iter().filter(|(_, m)| m.in_mesh) {
                                if *peer_id != remote_id {
                                    let _ = member.conn.send_datagram(relayed.clone().into());
                                }
                            }
                        }
                    }
                }
            }
        });
    }

    // ── ysync (reliable bi-stream) lane — its OWN loop so ticks can't starve it ──
    // Multi-channel streams incoming from remote Iroh peers
    loop {
                let (mut _send, mut recv) = match connection.accept_bi().await {
                    Ok(s) => s,
                    Err(_) => break,
                };
                let hub_clone = hub.clone();
                let mut room_id_inner = chosen_room.lock().unwrap().clone();
                let connection_clone = connection.clone();
                let chosen_room_inner = chosen_room.clone();
                let iroh_clone = iroh_ep.clone();
                let self_id_inner = self_id;
                
                tokio::spawn(async move {
                    let mut length_buf = [0u8; 4];
                    loop {
                        if let Err(_) = recv.read_exact(&mut length_buf).await {
                            break;
                        }
                        let len = u32::from_le_bytes(length_buf) as usize;
                        let mut payload_buf = vec![0u8; len];
                        if let Err(_) = recv.read_exact(&mut payload_buf).await {
                            break;
                        }

                        let envelope: SsfEnvelope = match serde_json::from_slice(&payload_buf) {
                            Ok(env) => env,
                            _ => break,
                        };

                        if room_id_inner.is_none() {
                            room_id_inner = Some(envelope.room.clone());
                            *chosen_room_inner.lock().unwrap() = room_id_inner.clone();
                            let mut rooms = hub_clone.rooms.lock().unwrap();
                            // iroh-created room: relay-only until a local browser binds it.
                            let room = rooms.entry(envelope.room.clone()).or_insert_with(Room::new);
                            link_peer(&self_id_inner, room, remote_id, MemberEntry::new(connection_clone.clone(), TIER_UNVETTED, PeerHints::default()));
                        }

                        let room_id = room_id_inner.as_ref().unwrap();

                        // M5.1: a reliable frame from this peer proves liveness too, so an
                        // idle-but-connected neighbor (sends no ticks) isn't falsely pruned —
                        // and re-admits a pruned-but-live peer on its existing connection
                        // (review HIGH) so a transient prune can't become a permanent partition.
                        {
                            let mut rooms = hub_clone.rooms.lock().unwrap();
                            if let Some(room) = rooms.get_mut(room_id) {
                                match room.remote_peers.get_mut(&remote_id) {
                                    Some(m) => m.last_seen = std::time::Instant::now(),
                                    None => link_peer(&self_id_inner, room, remote_id, MemberEntry::new(connection_clone.clone(), TIER_UNVETTED, PeerHints::default())),
                                }
                            }
                        }

                        // M5.0: the signed CONTROL plane (roster/graft/prune/px/ihave/iwant),
                        // handled BEFORE the ysync dedup + relay so control messages (a) are
                        // never blind-flooded to the whole room — the amplifier the gossip
                        // mesh must never become — and (b) an IWANT is never swallowed by the
                        // dedup cache. Admission is STRICT and independent of SIG_MODE: a
                        // control envelope must be sig-Valid (not merely Unsigned, which
                        // warn-mode would wave through) or it is dropped, so a forged/unsigned
                        // roster entry can't hijack routing.
                        // ⛓️ Node-local lanes never arrive from a peer. `cap` (the room
                        // key + flags) and `faucet` (the dish's request and reply) are
                        // spoken only between this node and ITS loopback browser, and
                        // `bridge` only by this node to its tabs; none is ever relayed,
                        // so one coming in over iroh is a forgery. Dropped here, before
                        // dedup, the tab forward and the hub relay: forwarded, a peer's
                        // `faucet` envelope would reach the local tabs as if this node
                        // had answered, and a spoofed status could put an attacker's
                        // address under the dish's COPY button (#245 review, round 3).
                        if is_local_lane_kind(&envelope.kind) {
                            eprintln!(
                                "🔒 LANE-DROP {} from remote peer {} (node-local kind, never relayed)",
                                envelope.kind, remote_id
                            );
                            continue;
                        }

                        if is_control_kind(&envelope.kind) {
                            if control_should_admit(&envelope) {
                                dispatch_control(&hub_clone, &iroh_clone, room_id, remote_id, &envelope).await;
                            } else {
                                eprintln!(
                                    "🔒 CTRL-DROP {} (unsigned/invalid sig) from {}",
                                    envelope.kind, remote_id
                                );
                            }
                            continue;
                        }

                        // 🛑 The critical lane: a relayed ysync is forwarded to every mesh
                        // peer and local tab, and retained, BEFORE this node decodes it.
                        // Refuse a v1 update every page refuses here, ahead of the dedup
                        // gate, retain, the gossip dial, the tab forward, the hub relay and
                        // the merge — and never decode it (yrs 0.27.2 crashes on some).
                        // continue, so the peer's good later frames still apply.
                        if ysync_ingest_drop(&envelope, "iroh-in", &remote_id.to_string()) {
                            continue;
                        }

                        // 🌐 Relay-dedup gate (0.18.0): drop envelopes we've already seen so
                        // hub relaying can never echo-storm once meshes form. The origin
                        // identity travels in iroh_node_id (stamped by the origin node).
                        let origin_id_str = envelope
                            .iroh_node_id
                            .clone()
                            .unwrap_or_else(|| remote_id.to_string());
                        {
                            let key = envelope_seen_key(&origin_id_str, room_id, envelope.seq, &envelope.payload);
                            if !hub_clone.seen_envelopes.lock().unwrap().check_and_insert(key) {
                                continue;
                            }
                        }

                        // Slice 2 verify-before-apply (iroh path): under SSF_REQUIRE_SIG=reject
                        // a forged (signed-but-invalid) ysync is dropped BEFORE the gossip-dial,
                        // relay and merge — we act on nothing a bad signature carries; warn logs.
                        if envelope.kind == "ysync" && sig_should_drop(&envelope, "iroh-in") {
                            continue;
                        }

                        // M5.4: retain state-bearing envelopes (keyed by author+seq+payload,
                        // NOT origin+seq — sibling tabs share a node id) so a neighbor that
                        // missed this frame can pull it back via IWANT instead of a re-flood.
                        if envelope.kind == "ysync" {
                            let id = envelope_msg_id(&envelope.author, envelope.seq, &envelope.payload);
                            if let Some(room) = hub_clone.rooms.lock().unwrap().get_mut(room_id) {
                                room.retained.put(id, payload_buf.clone());
                            }
                        }

                        // 📇 Membership gossip → M5.0 SIGNED mesh-upgrade dial. A relayed
                        // envelope may introduce a THIRD party (origin ≠ this connection's
                        // peer). We still learn it and, if the smaller-id rule elects us, dial
                        // it — but the old inline `iroh_ep.connect()` here was the amplifier:
                        // it (a) dialed off ANY relayed bytes with no signature check, (b)
                        // bypassed the `hub.dialing` single-flight so a gossip burst for one
                        // peer stormed dials, and (c) ran the connect INLINE, stalling this
                        // ysync reader for the whole hole-punch. M5.0 closes all three:
                        //   • require the carrying envelope to be sig-Valid (never blind-dial
                        //     an unsigned/forged origin — a bad browser can still lie about a
                        //     key it could already reach, but not inject arbitrary targets);
                        //   • claim `hub.dialing` before dispatching;
                        //   • route through dial_peer_with_retry (bounded backoff, room-bind,
                        //     bridge status via broadcast since there's no single tab stream).
                        // The gossip-learned peer is also recorded as an INTRODUCED-tier graft
                        // candidate (M5.3) whether or not we dial right now. The signature
                        // covers the payload + author, NOT the iroh_node_id / direct_addrs: a
                        // relaying node can swap those, so it is dialed by its id alone (`meet`).
                        if let Ok(origin_key) = origin_id_str.parse::<PublicKey>() {
                            if origin_key != remote_id && verify_envelope_sig(&envelope) == SigVerdict::Valid {
                                meet(&hub_clone, &iroh_clone, room_id, origin_key);
                            }
                        }

                        // 🤝 A question for the room's state ends here as a rule if a page has
                        // been to the room on this computer: the node answers it from its own
                        // copy, whether the game is still open here or not (C2, room
                        // durability). A computer that was only on the way hands it on.
                        let step = sync_step(&envelope);
                        if step == Some(Step::Question) && room_doc(&hub_clone.rooms, room_id, true).is_some() {
                            let goes_on = ask_the_pages(&hub_clone, room_id, &remote_id, &envelope).await;
                            if let Some(answer) = answer(&hub_clone, room_id, &envelope, true).await {
                                let conn = connection_clone.clone();
                                tokio::spawn(async move { send_framed(&conn, &answer).await });
                            }
                            if !goes_on {
                                continue;
                            }
                        } else {
                            // Relayer/Bridge Pipeline: Forward stream updates down to local browser tab
                            send_to_pages(&hub_clone, room_id, &envelope, None);
                        }

                        // 🌐 Hub relay (0.18.0): forward to the room's OTHER remote peers so
                        // spokes see each other through a reachable member. The envelope is
                        // relayed UNCHANGED — the origin's identity and dial hints survive
                        // (that's the membership gossip). Dedup above stops echo loops.
                        // 🤝 What it says of the room's state is merged into this node's copy
                        // first, and handed on only if it is news to it (`hand_on_to`).
                        let news = merge_state(&hub_clone, room_id, &envelope).await;
                        let does = step == Some(Step::Answer) && does_one_that_waits(&hub_clone, room_id, &envelope).await;
                        let relay_targets = {
                            let mut rooms = hub_clone.rooms.lock().unwrap();
                            rooms.get_mut(room_id).map(|room| hand_on_to(room, &remote_id, &origin_id_str, &envelope.author, step, news, does)).unwrap_or_default()
                        };
                        if !relay_targets.is_empty() {
                            let frame = serde_json::to_vec(&envelope).unwrap();
                            for conn in relay_targets {
                                let frame = frame.clone();
                                tokio::spawn(async move { send_framed(&conn, &frame).await });
                            }
                        }
                    }
                });
    }
    Ok(())
    })
}

/// Push a bridge-status envelope to EVERY local browser in a room (used from
/// contexts that don't hold a specific browser stream, e.g. gossip mesh dials).
async fn broadcast_bridge_status(
    hub: &SharedHub,
    room_id: &str,
    target_node_id: &str,
    status: &str,
    detail: Option<&str>,
    mark: Option<Mark>,
) {
    broadcast_local_envelope(hub, room_id, "bridge", bridge_status_body(target_node_id, status, detail, mark)).await;
}

/// 📞 What the page goes by beside a `failed`, and never by the words that the
/// node says with it. A field of that name in the status, left out where there
/// is no mark. A page from before the marks reads either one as a failed dial.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Mark {
    /// No dial stands behind it: the computer is not called for now (calls.rs),
    /// and a page that has just named it is told so ([`NamedOnStream`]). The
    /// page counts it as one that nobody answers for, and says nothing of a dial
    /// that failed, since none was made.
    NotCalled,
    /// The dial was to a computer that was linked with this one since the node
    /// started, so many times. As a rule it has gone off, and the node calls it
    /// once for that by itself (`mesh_maintenance_loop`). So that is what the
    /// page says, once after each link, and its advice about routers comes
    /// second.
    LinkedBefore(u32),
}

/// The payload of a `bridge` status, as the game's page reads it
/// (`noteBridgeEnvelope` in main.ts): the computer, where its dial stands
/// (`dialing`, `connected` or `failed`), what the node says of it, and its
/// [`Mark`].
fn bridge_status_body(target_node_id: &str, status: &str, detail: Option<&str>, mark: Option<Mark>) -> Vec<u8> {
    let mut body = serde_json::json!({
        "target": target_node_id,
        "status": status,
        "detail": detail,
    });
    match mark {
        Some(Mark::NotCalled) => body["not_called"] = true.into(),
        Some(Mark::LinkedBefore(links)) => body["linked_before"] = links.into(),
        None => {}
    }
    body.to_string().into_bytes()
}

/// Push one node-authored envelope of a node-local `kind` (see
/// [`is_local_lane_kind`]) to EVERY browser connected to this node in a room.
async fn broadcast_local_envelope(hub: &SharedHub, room_id: &str, kind: &str, payload: Vec<u8>) {
    broadcast_tab_envelope(hub, room_id, kind, payload, |_| true).await;
}

/// [`broadcast_local_envelope`] to the LOOPBACK tabs alone (#272 review round
/// 3): `local_connections` also holds browsers that dialed this node from other
/// machines (the listener binds every interface), registered under whatever
/// room their first envelope named, so a frame that must stay on this machine
/// — the node's own contact card — picks its recipients by address, the test a
/// `cap` must pass to be believed.
#[cfg(feature = "chia-read")]
async fn broadcast_loopback_envelope(hub: &SharedHub, room_id: &str, kind: &str, payload: Vec<u8>) {
    broadcast_tab_envelope(hub, room_id, kind, payload, chia_rooms::cap_source_is_local).await;
}

async fn broadcast_tab_envelope(hub: &SharedHub, room_id: &str, kind: &str, payload: Vec<u8>, admit: impl Fn(&SocketAddr) -> bool) {
    let env = SsfEnvelope {
        v: 1,
        room: room_id.to_string(),
        kind: kind.to_string(),
        seq: 0,
        author: vec![],
        payload,
        sig: None,
        iroh_node_id: None,
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
        node_proof: None,
    };
    let Ok(bytes) = serde_json::to_vec(&env) else { return };
    let len_bytes = (bytes.len() as u32).to_le_bytes();
    let clients: Vec<Connection> = {
        let rooms = hub.rooms.lock().unwrap();
        rooms
            .get(room_id)
            .map(|r| r.local_connections.iter().filter(|(addr, _)| admit(addr)).map(|(_, c)| c.clone()).collect())
            .unwrap_or_default()
    };
    for wt_conn in clients {
        let bytes = bytes.clone();
        tokio::spawn(async move {
            if let Ok(opening) = wt_conn.open_bi().await {
                if let Ok((mut send_stream, _recv_stream)) = opening.await {
                    let _ = send_stream.write_all(&len_bytes).await;
                    let _ = send_stream.write_all(&bytes).await;
                }
            }
        });
    }
}

// ── 🏠 The house's loop (house.rs) ──────────────────────────────────────────

/// The `seq` of the house's own ysync envelopes: from a random start, so a
/// restart's first ones can't collide with the last run's in a peer's dedup.
static HOUSE_SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
/// The house's monotonic clock starts here (its ticks' `now`).
static HOUSE_CLOCK: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
/// The house's sends, one tick and its send at a time (the loop's or the
/// step-down's), and what the loop sent in the last [`HOUSE_RESEND_MS`]
/// (when, room, update), for the step-down to send again and wait on: a
/// Yjs update waits on every earlier one from the same doc, so one still in
/// a buffer when the node stops would hold the step-down back with it.
static HOUSE_SENDS: std::sync::OnceLock<tokio::sync::Mutex<std::collections::VecDeque<(u64, String, Vec<u8>)>>> = std::sync::OnceLock::new();
/// How long the loop's updates are kept to send again (a send on a working
/// connection lands well inside it; one that doesn't was lost anyway, and
/// the next sync carries it).
const HOUSE_RESEND_MS: u64 = 10_000;

fn house_sends() -> &'static tokio::sync::Mutex<std::collections::VecDeque<(u64, String, Vec<u8>)>> {
    HOUSE_SENDS.get_or_init(|| tokio::sync::Mutex::new(std::collections::VecDeque::new()))
}

fn house_now() -> u64 {
    HOUSE_CLOCK.get_or_init(std::time::Instant::now).elapsed().as_millis() as u64
}

/// Tick the house over every room this node serves, every house::TICK_MS,
/// and send what it wrote.
async fn house_loop(hub: SharedHub) {
    HOUSE_SEQ.store(rand::random::<u32>() >> 1, std::sync::atomic::Ordering::Relaxed);
    // Whether a pass of the fold in shadow is still running (one at a time, and none holds up the house).
    #[cfg(feature = "house-fold")]
    let shadow_busy = Arc::new(std::sync::atomic::AtomicBool::new(false));
    loop {
        tokio::time::sleep(std::time::Duration::from_millis(house::TICK_MS)).await;
        let mut sent = house_sends().lock().await;
        // Its checks are CPU work: off the runtime's threads.
        let hub_tick = hub.clone();
        let updates = match tokio::task::spawn_blocking(move || house_tick(&hub_tick)).await {
            Ok(updates) => updates,
            Err(e) => {
                eprintln!("🏠 house: its tick failed ({e})");
                Vec::new()
            }
        };
        let now = house_now();
        while sent.front().is_some_and(|(at, _, _)| now.saturating_sub(*at) > HOUSE_RESEND_MS) {
            sent.pop_front();
        }
        for (room_id, update) in updates {
            send_house_update(&hub, &room_id, update.clone(), false).await;
            sent.push_back((now, room_id, update));
        }
        // (The sends are done and the lock on them let go before the fold in shadow has its turn.)
        drop(sent);
        #[cfg(feature = "house-fold")]
        spawn_fold_shadow(&hub, &shadow_busy);
    }
}

/// Room `room_id`'s doc (a handle on the room's own; `served_only`: a room
/// this node serves), taken under the rooms lock and let go. Every room's
/// sync waits on that lock, so nothing transacts a doc holding it: a doc's
/// transaction (a tick of the house, a big room's diff) waits on, and holds,
/// that room alone.
fn room_doc(rooms: &Mutex<HashMap<String, Room>>, room_id: &str, served_only: bool) -> Option<Doc> {
    rooms.lock().unwrap().get(room_id).filter(|r| r.served || !served_only).map(|r| r.doc.clone())
}

/// The served rooms and their docs, as [`room_doc`] takes one.
fn served_docs(rooms: &Mutex<HashMap<String, Room>>) -> Vec<(String, Doc)> {
    let rooms = rooms.lock().unwrap();
    rooms.iter().filter(|(_, r)| r.served).map(|(id, r)| (id.clone(), r.doc.clone())).collect()
}

/// `f` on the runtime's blocking pool (None: it panicked). A doc's
/// transaction can be held a while (the house's pass, a big room's diff),
/// and a runtime thread waiting on it would hold up every task queued on
/// that thread, other rooms' among them.
async fn off_runtime<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    tokio::task::spawn_blocking(f).await.ok()
}

/// What room `room_id`'s doc holds past `sv` (a SyncStep2's diff): the doc
/// taken with the rooms lock let go ([`room_doc`]), read off the runtime's
/// threads ([`off_runtime`]).
async fn room_diff(rooms: &Mutex<HashMap<String, Room>>, room_id: &str, sv: StateVector, served_only: bool) -> Option<Vec<u8>> {
    let doc = room_doc(rooms, room_id, served_only)?;
    off_runtime(move || doc.transact().encode_diff_v1(&sv)).await
}

/// `update` merged into room `room_id`'s doc, the same way (None: no such
/// room), and whether it was news to it ([`merged`]).
async fn apply_to_room(rooms: &Mutex<HashMap<String, Room>>, room_id: &str, update: Update) -> Option<Result<bool, yrs::error::UpdateError>> {
    let doc = room_doc(rooms, room_id, false)?;
    let (merged, is_here) = off_runtime(move || (merged(&doc, update), the_room_is_in(&doc.transact()))).await?;
    if let Some(room) = rooms.lock().unwrap().get_mut(room_id).filter(|_| is_here) {
        room.comes_in();
    }
    Some(merged)
}

/// Is the room itself in the doc that `txn` reads? Then whose it is and what
/// it is called is on record, which a page goes by too (src/roomHolders.ts
/// `roomStateIn`). Something is there before that: a page that comes in writes
/// down its player and the rooms it knows. And a chat or a call, which goes
/// through the nodes as a room does, never has such a record.
fn the_room_is_in(txn: &impl yrs::ReadTxn) -> bool {
    use yrs::{Any, Map, Out};
    txn.get_map("roomInfo").is_some_and(|info| {
        matches!(info.get(txn, "owner"), Some(Out::Any(Any::String(owner))) if !owner.is_empty()) && info.get(txn, "name").is_some()
    })
}

/// `update` merged into `doc`. True if it brought anything that was not there:
/// something written, something deleted, or a part that waits for another one
/// that has not come yet. The state vector does not tell: it stops at a gap,
/// and what comes from behind one is taken in all the same.
fn merged(doc: &Doc, update: Update) -> Result<bool, yrs::error::UpdateError> {
    fn waiting(txn: &yrs::TransactionMut) -> (Option<(yrs::IdSet, yrs::IdSet)>, Option<yrs::IdSet>) {
        let store = txn.store();
        let parts = store.pending_update().map(|waits| (waits.update.insertions(true), waits.update.delete_set().clone()));
        (parts, store.pending_ds().cloned())
    }
    let mut txn = doc.transact_mut();
    let before = waiting(&txn);
    txn.apply_update(update)?;
    Ok(!txn.insert_set().is_empty() || !txn.delete_set().is_empty() || waiting(&txn) != before)
}

/// Merge what a sync frame says of the room's state into this node's copy.
/// True if it was news to it, and for any other frame.
async fn merge_state(hub: &SharedHub, room_id: &str, envelope: &SsfEnvelope) -> bool {
    if !matches!(sync_step(envelope), Some(Step::Answer | Step::Change)) {
        return true;
    }
    let Some(bytes) = sync_bytes(&envelope.payload) else { return true };
    // 🛑 Belt: never decode an update a page would refuse (the ingress
    // lanes drop it first, but this is the one shared merge path).
    if let Some(reason) = ingest_parity::pages_refuse(bytes) {
        REFUSED_INGEST.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        eprintln!("🛑 INGEST-DROP merge: {reason:?} for room {room_id} (a v1 update every page refuses)");
        return false;
    }
    let Ok(update) = Update::decode_v1(bytes) else { return true };
    match apply_to_room(&hub.rooms, room_id, update).await {
        Some(Ok(news)) => news,
        // What cannot be merged here may be merged elsewhere.
        _ => true,
    }
}

/// The y-sync steps: ask for the room's state, answer that, and tell of a
/// change to it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Step {
    /// SyncStep1: a state vector.
    Question = 0,
    /// SyncStep2: what the one that asked lacks.
    Answer = 1,
    /// Update.
    Change = 2,
}

/// The step of a sync frame (None: another kind of frame, or none known).
fn sync_step(envelope: &SsfEnvelope) -> Option<Step> {
    if envelope.kind != "ysync" {
        return None;
    }
    let (0, at) = read_var_uint(&envelope.payload, 0).ok()? else { return None };
    match read_var_uint(&envelope.payload, at).ok()?.0 {
        0 => Some(Step::Question),
        1 => Some(Step::Answer),
        2 => Some(Step::Change),
        _ => None,
    }
}

/// The state vector or the update in a sync frame.
fn sync_bytes(payload: &[u8]) -> Option<&[u8]> {
    let (_, kind) = read_var_uint(payload, 0).ok()?;
    let (_, step) = read_var_uint(payload, kind).ok()?;
    Some(read_length_and_slice(payload, kind + step).ok()?.0)
}

/// A sync frame that this node makes itself, ready to send. It has no player's
/// key, so the frame names no author. An answer it signs as built by this node
/// (🤝 C3, [`NodeProof`]): a visitor's page counts it as the room's own state
/// when the room lists this node among its holders, and so does a page here
/// with nobody else online. A node that only registered the room proves an
/// empty copy, which no page counts.
fn sync_frame(hub: &SharedHub, room_id: &str, seq: u32, step: Step, bytes: &[u8]) -> serde_json::Result<Vec<u8>> {
    let mut encoder = EncoderV1::new();
    encoder.write_var(0u32); // messageType = Sync
    encoder.write_var(step as u32);
    encoder.write_buf(bytes);
    let payload = encoder.to_vec();
    serde_json::to_vec(&SsfEnvelope {
        v: 1,
        room: room_id.to_string(),
        kind: "ysync".to_string(),
        seq,
        author: vec![],
        node_proof: (step == Step::Answer).then(|| node_proof(&hub.secret_key, room_id, seq, &payload)),
        payload,
        sig: None,
        iroh_node_id: Some(hub.secret_key.public().to_string()),
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
    })
}

/// A `question` came `from` another computer. This node answers it from its own
/// copy ([`answer`]), and gives it to the pages here where that may not do.
/// True if it is to be handed on to the neighbors too.
///
/// A node asks for what its copy lacks, and that is in the answer. A page asks
/// besides because it waits for the room, and takes it for the room's own only
/// from a computer that is on the room's record of its holders, or from another
/// page (src/network/YjsSync.ts `whenLinkedSynced`). So the pages here are
/// given its question where this computer is not on that record. And where it
/// asks again: then the answer was not enough, whatever the record says, as for
/// a page that does not go by it yet. And where the question was handed on: the
/// one that asks gets to know this computer by a page's answer, and dials it
/// ([`meet`]).
///
/// One that asks again may be linked with no computer that will do. So where no
/// page is here that could answer, or none did that will do since it last
/// asked, its question goes on until it gets to one: past the next computer as
/// well, if that will not do either.
async fn ask_the_pages(hub: &SharedHub, room_id: &str, from: &PublicKey, question: &SsfEnvelope) -> bool {
    let by_page = !question.author.is_empty();
    let handed_on = question.iroh_node_id.as_ref().is_some_and(|origin| *origin != from.to_string());
    let again = {
        let mut rooms = hub.rooms.lock().unwrap();
        let Some(room) = rooms.get_mut(room_id) else { return false };
        let is_here = room.is_here;
        let Some(member) = room.remote_peers.get_mut(from) else { return false };
        // From here on it is handed what does not come with the answer.
        member.has_ours |= is_here && !handed_on;
        by_page && member.page_asks()
    };
    if !by_page {
        return false;
    }
    let holds = holds_the_room(hub, room_id, &hub.secret_key.public().to_string()).await;
    if holds && !again && !handed_on {
        return false;
    }
    let (a_page_is_here, waited) = {
        let mut rooms = hub.rooms.lock().unwrap();
        let Some(room) = rooms.get_mut(room_id) else { return false };
        let waited = room.remote_peers.get_mut(from).and_then(|member| member.waits.replace(question.author.clone()));
        (!room.local_connections.is_empty(), waited.is_some())
    };
    send_to_pages(hub, room_id, question, None);
    if a_page_is_here { again && waited } else { again || !holds && handed_on }
}

/// Does a page elsewhere wait for an answer that came here by way of another
/// computer, and will this one do? It does if a page made it, or a computer
/// that is on the room's record ([`ask_the_pages`]).
async fn does_one_that_waits(hub: &SharedHub, room_id: &str, answer: &SsfEnvelope) -> bool {
    if !hub.rooms.lock().unwrap().get(room_id).is_some_and(|room| room.remote_peers.values().any(|member| member.waits.is_some())) {
        return false;
    }
    match proved_by(answer) {
        Some(node) => holds_the_room(hub, room_id, &node.to_string()).await,
        None => verify_envelope_sig(answer) == SigVerdict::Valid,
    }
}

/// Is the computer whose node id is `node` on the record of the room, as this
/// computer has it, as one that holds it?
#[cfg(feature = "chia-read")]
async fn holds_the_room(hub: &SharedHub, room_id: &str, node: &str) -> bool {
    let Some(doc) = room_doc(&hub.rooms, room_id, false) else { return false };
    let node = node.to_string();
    off_runtime(move || room_list::holds(&doc, &node)).await.unwrap_or(false)
}

/// A build without the rooms' lists does not read that record.
#[cfg(not(feature = "chia-read"))]
async fn holds_the_room(_hub: &SharedHub, _room_id: &str, _node: &str) -> bool {
    false
}

/// Give a frame to the pages that have the room open here, but not to the one
/// at the address `except`.
fn send_to_pages(hub: &SharedHub, room_id: &str, envelope: &SsfEnvelope, except: Option<SocketAddr>) {
    let pages: Vec<Connection> = {
        let rooms = hub.rooms.lock().unwrap();
        let Some(room) = rooms.get(room_id) else { return };
        room.local_connections.iter().filter(|(at, _)| Some(**at) != except).map(|(_, page)| page.clone()).collect()
    };
    if pages.is_empty() {
        return;
    }
    let frame = serde_json::to_vec(envelope).unwrap();
    for page in pages {
        let frame = frame.clone();
        tokio::spawn(async move {
            if let Ok(opening) = page.open_bi().await {
                if let Ok((mut send_stream, _recv_stream)) = opening.await {
                    let _ = send_stream.write_all(&(frame.len() as u32).to_le_bytes()).await;
                    let _ = send_stream.write_all(&frame).await;
                }
            }
        });
    }
}

/// This node's answer to a `question` for the room's state, from its own copy
/// (`served_only`: if a page has been to the room here).
async fn answer(hub: &SharedHub, room_id: &str, question: &SsfEnvelope, served_only: bool) -> Option<Vec<u8>> {
    let has = StateVector::decode_v1(sync_bytes(&question.payload)?).ok()?;
    let lacks = room_diff(&hub.rooms, room_id, has, served_only).await?;
    sync_frame(hub, room_id, question.seq.wrapping_add(1), Step::Answer, &lacks).ok()
}

/// Every served room's whole doc, for the disk, the same way.
async fn served_snapshots(rooms: &Mutex<HashMap<String, Room>>) -> Vec<(String, Vec<u8>)> {
    let docs = served_docs(rooms);
    off_runtime(move || docs.into_iter().map(|(id, doc)| (id, doc.transact().encode_diff_v1(&StateVector::default()))).collect())
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod ingest_wiring_tests {
    use super::*;

    /// A ysync payload: msgType 0, the given subtype, then the update's length
    /// and bytes. (Values are all < 128, so one varint byte each.)
    fn ysync(sub: u8, update: &[u8]) -> Vec<u8> {
        assert!(update.len() < 128);
        let mut p = vec![0u8, sub, update.len() as u8];
        p.extend_from_slice(update);
        p
    }

    /// The ysync framing feeds the parity guard the update bytes of a
    /// state-bearing frame, and lets a SyncStep1 handshake through.
    #[test]
    fn ysync_framing_refuses_only_state_frames_with_bad_updates() {
        // The crash update (a non-UTF-8 ContentString), wrapped as SyncStep2
        // and as Update — both refused.
        let crash = hex::decode("010101000401017403ff626300").unwrap();
        assert!(ysync_update_refused(&ysync(1, &crash)).is_some(), "SyncStep2 crash update");
        assert!(ysync_update_refused(&ysync(2, &crash)).is_some(), "Update crash update");

        // A clean update (a YMap set) — accepted.
        let clean = {
            let d = Doc::new();
            {
                let m = d.get_or_insert_map("m");
                let mut txn = d.transact_mut();
                yrs::Map::insert(&m, &mut txn, "k", "hello");
            }
            let txn = d.transact();
            txn.encode_state_as_update_v1(&yrs::StateVector::default())
        };
        assert!(ysync_update_refused(&ysync(1, &clean)).is_none(), "clean SyncStep2");
        assert!(ysync_update_refused(&ysync(2, &clean)).is_none(), "clean Update");

        // SyncStep1 (subtype 0) carries a state vector, not an update — never
        // refused, whatever its bytes, so the handshake still answers.
        assert!(ysync_update_refused(&ysync(0, &crash)).is_none(), "SyncStep1 not an update");

        // A non-ysync-sync payload (msgType != 0) — left alone.
        assert!(ysync_update_refused(&[9, 9, 9]).is_none());
    }

    /// `ysync_ingest_drop` bumps the counter once per refused frame and only
    /// for ysync envelopes.
    #[test]
    fn ingest_drop_counts_and_gates_on_kind() {
        let crash = hex::decode("010101000401017403ff626300").unwrap();
        let env = |kind: &str| SsfEnvelope {
            v: 1,
            room: "r".into(),
            kind: kind.into(),
            seq: 0,
            author: vec![],
            payload: ysync(2, &crash),
            sig: None,
            iroh_node_id: None,
            iroh_relay_urls: None,
            iroh_direct_addrs: None,
            trust_tier: None,
            iroh_member_hints: None,
            node_proof: None,
        };
        let before = REFUSED_INGEST.load(std::sync::atomic::Ordering::Relaxed);
        assert!(ysync_ingest_drop(&env("ysync"), "test", "peer"));
        assert!(!ysync_ingest_drop(&env("cap"), "test", "peer"), "non-ysync kind left alone");
        assert_eq!(REFUSED_INGEST.load(std::sync::atomic::Ordering::Relaxed), before + 1);
    }
}

#[cfg(test)]
mod page_frame_tests {
    use super::*;

    /// An endpoint on loopback that takes what is dialed to it, and a link to
    /// it from `dialer`.
    async fn linked(dialer: &IrohEndpoint) -> (IrohEndpoint, iroh::endpoint::Connection) {
        let dialed = loopback().await;
        let at = *dialed.bound_sockets().iter().find(|at| at.is_ipv4()).expect("an IPv4 socket");
        let accepting = tokio::spawn({
            let dialed = dialed.clone();
            async move { dialed.accept().await.expect("a dial").accept().expect("accepted").await.expect("a handshake") }
        });
        let conn = dialer.connect(EndpointAddr::new(dialed.id()).with_ip_addr(at), b"ssf").await.expect("the dial lands");
        accepting.await.expect("the accepting task");
        (dialed, conn)
    }

    async fn loopback() -> IrohEndpoint {
        let builder = IrohEndpoint::builder(Minimal).alpns(vec![b"ssf".to_vec()]);
        builder.bind_addr("127.0.0.1:0").expect("a loopback address").bind().await.expect("an endpoint on loopback")
    }

    fn an_empty_room() -> Room {
        Room { served: true, ..Room::new() }
    }

    /// The node ids of `count` computers, in no order.
    fn computers(count: usize) -> Vec<PublicKey> {
        (0..count).map(|n| SecretKey::from_bytes(&[n as u8 + 1; 32]).public()).collect()
    }

    /// A link, trusted by `tier`, to a computer that does not say with whom it
    /// is linked, as those with an older version do not.
    fn silent(conn: &iroh::endpoint::Connection, tier: u8) -> MemberEntry {
        let mut entry = MemberEntry::new(conn.clone(), tier, PeerHints::default());
        entry.since = entry.since.checked_sub(SAYS_WITHIN).expect("this machine is up for ten seconds");
        entry
    }

    /// 🤝 Eight computers a pass names have every place among the neighbors,
    /// each with a copy that does not count, and one more has a good one: the
    /// pages' next question reaches it too, whoever of the two dialed.
    #[tokio::test]
    async fn a_new_link_is_asked_once_where_the_neighbor_set_is_full() {
        let dialer = loopback().await;
        let ((_named, named), (_late, late)) = tokio::join!(linked(&dialer), linked(&dialer));
        let mut room = Room { is_here: true, ..an_empty_room() };
        // The late one stands across the circle from this computer, where no
        // neighbor is chosen for its place there.
        let mut peers = computers(D_HIGH + 2);
        peers.sort();
        let me = peers.remove(0);
        let late_one = peers.remove(D_HIGH / 2);
        let link = |room: &mut Room, peer, conn, tier| link_peer(&me, room, peer, silent(conn, tier));
        // To how many of the named ones a page's question or a change goes,
        // and to how many times the late one. Who is asked answers.
        let goes_to = |room: &mut Room, question: bool| {
            let targets = page_frame_targets(room, &[], Some(if question { Step::Question } else { Step::Change }), true, false);
            room.remote_peers.values_mut().for_each(|member| member.asked = None);
            [&named, &late].map(|link| targets.iter().filter(|to| to.remote_id() == link.remote_id()).count())
        };
        link(&mut room, late_one, &late, TIER_INTRODUCED);
        assert_eq!(goes_to(&mut room, true), [0, 1], "a neighbor, where there is a place");
        assert_eq!((goes_to(&mut room, true), goes_to(&mut room, false)), ([0, 1], [0, 1]), "and it stays one");
        // One that gave its place up again before a page asked.
        link(&mut room, late_one, &late, TIER_INTRODUCED);
        room.remote_peers.get_mut(&late_one).expect("linked").in_mesh = false;
        assert_eq!((goes_to(&mut room, true), goes_to(&mut room, true)), ([0, 1], [0, 0]));
        room.remote_peers.clear();

        for peer in &peers {
            link(&mut room, *peer, &named, TIER_ROOM);
        }
        assert_eq!(goes_to(&mut room, true), [D_HIGH, 0]);
        // It is dialed, and then it dials this computer too.
        for tier in [TIER_INTRODUCED, TIER_UNVETTED] {
            link(&mut room, late_one, &late, tier);
            assert_eq!(goes_to(&mut room, false), [D_HIGH, 0], "a change goes to the neighbors alone");
            assert_eq!(goes_to(&mut room, true), [D_HIGH, 1], "the question to the late one too");
            assert_eq!(goes_to(&mut room, true), [D_HIGH, 0], "and once");
        }
        // A page asks as soon as it hears of a link: that link is meant.
        room.remote_peers.get_mut(&late_one).expect("linked").since = std::time::Instant::now();
        room.remote_peers.get_mut(&late_one).expect("linked").to_ask = true;
        assert_eq!(goes_to(&mut room, true), [0, 1], "the others were asked before");
        assert_eq!(goes_to(&mut room, true), [D_HIGH, 0], "a page that still waits asks them all");
    }

    /// 🤝 All who are asked for a room send the whole of it to somebody who
    /// comes in. So two are asked, and others when these have answered or do
    /// not, whether a page here asks or the node.
    #[tokio::test]
    async fn a_room_is_asked_of_two_at_a_time() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let link_with = |room: &mut Room, count: usize| {
            for peer in computers(count) {
                link_peer(&dialer.id(), room, peer, MemberEntry::new(conn.clone(), TIER_ROOM, PeerHints::default()));
            }
        };
        let page_asks = |room: &mut Room| page_frame_targets(room, &[], Some(Step::Question), true, false).len();
        // So many of those that were asked answer, without having the room: the
        // last of them, for the first would be asked twice if one was.
        let answer = |room: &mut Room, many: usize| {
            let asked: Vec<PublicKey> = room.remote_peers.iter().filter(|(_, member)| member.is_to_answer()).map(|(id, _)| *id).collect();
            for one in &asked[asked.len() - many..] {
                hand_on_to(room, one, &one.to_string(), &[], Some(Step::Answer), false, false);
            }
        };
        let later = |room: &mut Room, by: std::time::Duration| {
            for member in room.remote_peers.values_mut() {
                let back = |at: std::time::Instant| at.checked_sub(by).expect("this machine is up for longer");
                (member.since, member.asked) = (back(member.since), member.asked.map(back));
            }
        };

        // A page asks at each link that comes up, and while it waits. The only
        // one there is to ask is not asked twice either.
        let mut room = an_empty_room();
        link_with(&mut room, 1);
        assert_eq!([(); 2].map(|()| page_asks(&mut room)), [1, 0]);
        let mut room = an_empty_room();
        link_with(&mut room, 6);
        assert_eq!([(); 2].map(|()| page_asks(&mut room)), [2, 0]);
        answer(&mut room, 1);
        assert_eq!([(); 2].map(|()| page_asks(&mut room)), [1, 0]);
        later(&mut room, ANSWERS_WITHIN);
        assert_eq!([(); 2].map(|()| page_asks(&mut room)), [2, 0]);
        // Once the room is here and all have answered, it asks everybody.
        room.is_here = true;
        answer(&mut room, 1);
        assert_eq!([(); 2].map(|()| page_asks(&mut room)), [1, 0]);
        answer(&mut room, 2);
        assert_eq!([(); 2].map(|()| page_asks(&mut room)), [6, 0]);

        // The node asks each of them, once.
        for member in room.remote_peers.values_mut() {
            member.says = Some(Links { copy: Some(true), ..Links::default() });
        }
        assert_eq!(due_now(&mut room).len(), 0);
        answer(&mut room, 6);
        for asks in [2, 2, 2, 0] {
            assert_eq!([(); 2].map(|()| due_now(&mut room).len()), [asks, 0]);
            answer(&mut room, asks);
        }
        // One that is asked and is linked once more is still to answer.
        assert_eq!(page_asks(&mut room), 6);
        link_with(&mut room, 6);
        assert_eq!(page_asks(&mut room), 0);
    }

    /// 🤝 A page that waits for the room asks them all in turn, whether those
    /// it has asked do not answer or have nothing of it, and whether the links
    /// are new or not: it may be the last one that has the room.
    #[tokio::test]
    async fn a_page_that_waits_asks_everybody_in_turn() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        for (they_answer, are_new) in [(false, false), (true, false), (true, true)] {
            let mut room = an_empty_room();
            for peer in computers(6) {
                let new = MemberEntry::new(conn.clone(), TIER_ROOM, PeerHints::default());
                link_peer(&dialer.id(), &mut room, peer, if are_new { new } else { silent(&conn, TIER_ROOM) });
            }
            let mut asks = || {
                page_frame_targets(&mut room, &[], Some(Step::Question), true, false);
                let asked: Vec<PublicKey> = room.remote_peers.iter().filter(|(_, member)| member.is_to_answer()).map(|(id, _)| *id).collect();
                for one in asked.iter().filter(|_| they_answer) {
                    hand_on_to(&mut room, one, &one.to_string(), &[], Some(Step::Answer), false, false);
                }
                for member in room.remote_peers.values_mut().filter(|_| !they_answer) {
                    member.asked = member.asked.and_then(|at| at.checked_sub(ANSWERS_WITHIN));
                }
                asked
            };
            for round in 0..2 {
                let asked: std::collections::HashSet<PublicKey> = (0..3).flat_map(|_| asks()).collect();
                assert_eq!(asked.len(), 6, "round {round}, they answer: {they_answer}, the links are new: {are_new}");
            }
        }
    }

    /// 🤝 A page whose own computer has the room asks nobody else who says what
    /// they have, however often it asks. The node does that by itself.
    #[tokio::test]
    async fn a_page_that_is_answered_here_asks_few_besides() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let mut room = Room { is_here: true, ..an_empty_room() };
        for (at, peer) in computers(6).into_iter().enumerate() {
            let mut member = MemberEntry::new(conn.clone(), TIER_ROOM, PeerHints::default());
            member.says = (at < 3).then(|| Links { copy: Some(true), ..Links::default() });
            link_peer(&dialer.id(), &mut room, peer, member);
        }
        let mut asks = |answered| {
            let asked = page_frame_targets(&mut room, &[], Some(Step::Question), true, answered).len();
            let silent = room.remote_peers.values().filter(|member| member.is_to_answer() && member.says.is_none()).count();
            room.remote_peers.values_mut().for_each(|member| member.asked = None);
            (asked, silent)
        };
        // Three that say nothing are asked, two at a time and once.
        assert_eq!([(); 3].map(|()| asks(true)), [(2, 2), (1, 1), (0, 0)]);
        // Where this node's answer does not do, the others are asked too.
        assert_eq!([(); 3].map(|()| asks(false)), [(2, 0), (1, 0), (6, 3)]);
    }

    /// 🤝 What is news to this computer goes to its neighbors, whether a page
    /// here says it or another computer. What is not they have already. An
    /// answer besides goes to whoever waits for one.
    #[tokio::test]
    async fn a_frame_goes_to_those_it_has_something_for() {
        let dialer = loopback().await;
        let ((_a, a), (_b, b), (_c, c), (_d, d)) = tokio::join!(linked(&dialer), linked(&dialer), linked(&dialer), linked(&dialer));
        let links = [a, b, c, d];
        let ids = links.each_ref().map(|link| link.remote_id());
        let mut room = an_empty_room();
        for link in &links {
            link_peer(&dialer.id(), &mut room, link.remote_id(), silent(link, TIER_ROOM));
        }
        // `b` has asked this computer for the room, or was given it. `d` is no
        // neighbor.
        room.remote_peers.get_mut(&ids[1]).expect("linked").has_ours = true;
        room.remote_peers.get_mut(&ids[3]).expect("linked").in_mesh = false;
        let named = |targets: Vec<iroh::endpoint::Connection>| {
            let at = |to: &iroh::endpoint::Connection| ids.iter().position(|id| *id == to.remote_id()).expect("one of the four");
            let mut at: Vec<char> = targets.iter().map(|to| ['a', 'b', 'c', 'd'][at(to)]).collect();
            at.sort();
            at.into_iter().collect::<String>()
        };

        use Step::{Answer, Change};
        // The players of the pages at `c` and `d` that wait for an answer.
        let players = [b"c", b"d"];
        let mut from_a_page = |step, news| {
            for (id, player) in ids[2..].iter().zip(players) {
                room.remote_peers.get_mut(id).expect("linked").waits = Some(player.to_vec());
            }
            [(); 2].map(|()| named(page_frame_targets(&mut room, b"a page here", step, news, false)))
        };
        assert_eq!(from_a_page(Some(Change), true), ["abc", "abc"]);
        assert_eq!(from_a_page(Some(Change), false), ["", ""]);
        // They get one, and wait no longer.
        assert_eq!(from_a_page(Some(Answer), true), ["abcd", "abc"]);
        assert_eq!(from_a_page(Some(Answer), false), ["cd", ""]);
        assert_eq!(from_a_page(None, true), ["abc", "abc"]);

        // From `a`, which made it itself or has it from `c`.
        let from_a = |room: &mut Room, origin: usize, step, news, does| named(hand_on_to(room, &ids[0], &ids[origin].to_string(), &[], step, news, does));
        for (step, news, origin, to) in [
            (Some(Change), true, 0, "bc"),
            (Some(Change), true, 2, "b"),
            (Some(Change), false, 0, ""),
            (Some(Answer), true, 0, "b"),
            (Some(Answer), false, 0, ""),
            (None, true, 0, "bc"),
        ] {
            assert_eq!(from_a(&mut room, origin, step, news, false), to, "{step:?}, news: {news}, made by {origin}");
        }
        // The pages at `c` and `d` wait still, for an answer that does. One of
        // their own player's page does not, whether it is here or elsewhere.
        assert_eq!(named(page_frame_targets(&mut room, players[0], Some(Answer), false, false)), "d");
        assert_eq!(named(hand_on_to(&mut room, &ids[0], &ids[0].to_string(), players[0], Some(Answer), false, true)), "");
        assert_eq!([(); 2].map(|()| from_a(&mut room, 0, Some(Answer), false, true)), ["c", ""]);
        // And when `c` has nothing of the room, it is handed what others answer.
        room.remote_peers.get_mut(&ids[2]).expect("linked").says = Some(Links { copy: Some(false), ..Links::default() });
        assert_eq!([true, false].map(|news| from_a(&mut room, 0, Some(Answer), news, false)), ["bc", ""]);
        // A computer that no page has been to the room on tells nobody what it
        // has, so it cannot say what the others lack.
        room.served = false;
        for step in [Some(Step::Question), Some(Answer), Some(Change), None] {
            assert_eq!([from_a(&mut room, 0, step, false, false), from_a(&mut room, 2, step, true, false)], ["bc", "b"], "{step:?}");
        }
    }

    /// 🤝 A page that asks again waits still. It asks at each connection that
    /// comes up besides, and those questions are one.
    #[tokio::test]
    async fn a_page_that_waits_asks_again() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let mut member = silent(&conn, TIER_ROOM);
        let asks_after = |secs| {
            member.page_asked = member.page_asked.and_then(|at| at.checked_sub(std::time::Duration::from_secs(secs)));
            member.page_asks()
        };
        assert_eq!([0, 0, 2, 2, 57, 0, 2].map(asks_after), [false, false, true, true, false, false, true]);
    }

    /// 🤝 Each new link is asked for the room once, or given it, and again when
    /// the computer at its other end starts anew.
    #[tokio::test]
    async fn two_linked_computers_have_the_same_of_the_room() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let peer = conn.remote_id();
        let mut room = an_empty_room();
        let up_for = |room: &mut Room, up: std::time::Duration| {
            let mut entry = MemberEntry::new(conn.clone(), TIER_ROOM, PeerHints::default());
            entry.since = entry.since.checked_sub(up).expect("this machine is up for longer");
            room.remote_peers.insert(peer, entry);
        };
        let mut n = 0;
        let mut says = |room: &mut Room, copy: Option<bool>, heard: bool| {
            n += 1;
            hear_links(&dialer.id(), room, peer, Links { n, with: vec![], heard, copy });
        };
        let due = |room: &mut Room, we_have: bool| {
            let member = room.remote_peers.get_mut(&peer).expect("linked");
            (member.due(we_have, true), member.has_ours)
        };
        let answers = |room: &mut Room| room.remote_peers.get_mut(&peer).expect("linked").answered = true;

        // One that has the room is asked, after a second.
        up_for(&mut room, std::time::Duration::ZERO);
        says(&mut room, Some(true), false);
        assert_eq!(due(&mut room, true), (None, false));
        up_for(&mut room, ASK_AFTER);
        assert_eq!(due(&mut room, true), (None, false), "it has not said that it has it");
        says(&mut room, Some(false), false);
        assert_eq!(due(&mut room, true), (None, false), "nor now");
        says(&mut room, Some(true), true);
        assert_eq!(due(&mut room, true), (Some(Due::Question), false));
        says(&mut room, Some(true), true);
        assert_eq!(due(&mut room, true), (None, false), "and once");
        // It has dropped this computer as silent and hears it again. It is asked
        // then, but not as long as an answer may still come.
        says(&mut room, Some(true), false);
        assert_eq!(due(&mut room, true), (None, false));
        answers(&mut room);
        assert_eq!(due(&mut room, true), (Some(Due::Question), false));

        // As long as the room is not here, what a page asked for is enough.
        up_for(&mut room, ASK_AFTER);
        says(&mut room, Some(true), false);
        assert_eq!(page_frame_targets(&mut room, &[], Some(Step::Question), true, false).len(), 1);
        answers(&mut room);
        assert_eq!((due(&mut room, false), due(&mut room, true)), ((None, false), (Some(Due::Question), false)));
        // Not where that one has answered without having it.
        up_for(&mut room, ASK_AFTER);
        says(&mut room, Some(true), false);
        page_frame_targets(&mut room, &[], Some(Step::Question), true, false);
        hand_on_to(&mut room, &peer, &peer.to_string(), &[], Some(Step::Answer), false, false);
        assert_eq!(due(&mut room, false), (Some(Due::Question), false));
        up_for(&mut room, ASK_AFTER);
        says(&mut room, Some(true), false);
        assert_eq!(due(&mut room, false), (Some(Due::Question), false));

        // In a chat none of the two ever has more than what is said there.
        up_for(&mut room, ASK_AFTER);
        says(&mut room, Some(false), false);
        page_frame_targets(&mut room, &[], Some(Step::Question), true, false);
        answers(&mut room);
        assert_eq!((due(&mut room, false), due(&mut room, false)), ((Some(Due::Question), false), (None, false)));
        // And if it is a room after all, it is asked again when it has it.
        answers(&mut room);
        says(&mut room, Some(true), true);
        assert_eq!((due(&mut room, false), due(&mut room, true)), ((None, false), (Some(Due::Question), false)));

        // An older version is asked, and is given the room once it is here.
        up_for(&mut room, ASK_AFTER);
        assert_eq!(due(&mut room, true), (None, false));
        up_for(&mut room, GIVE_AFTER);
        says(&mut room, None, true);
        let dues = [false, false, true, true].map(|we_have| due(&mut room, we_have));
        assert_eq!(dues, [(Some(Due::Question), false), (None, false), (Some(Due::Room), true), (None, true)]);
        // Not where a page has asked, here or there: by that they have it.
        up_for(&mut room, GIVE_AFTER);
        room.remote_peers.get_mut(&peer).expect("linked").to_ask = false;
        assert_eq!([true, true].map(|we_have| due(&mut room, we_have)), [(Some(Due::Room), true), (None, true)]);
        up_for(&mut room, GIVE_AFTER);
        room.remote_peers.get_mut(&peer).expect("linked").has_ours = true;
        assert_eq!([true, true].map(|we_have| due(&mut room, we_have)), [(Some(Due::Question), true), (None, true)]);
        // In a chat, where the room never is here, it is given what there is,
        // whether a page there has asked or not: what others answer later is
        // handed on to it from then on.
        up_for(&mut room, GIVE_ANYWAY);
        let member = room.remote_peers.get_mut(&peer).expect("linked");
        member.to_ask = false;
        member.page_asks();
        assert_eq!([(); 2].map(|()| due(&mut room, false)), [(Some(Due::Room), true), (None, true)]);
        // And if it is a room after all, it is given that when it is here.
        let dues = [(); 2].map(|()| {
            room.comes_in();
            due(&mut room, true)
        });
        assert_eq!(dues, [(Some(Due::Room), true), (None, true)]);
        up_for(&mut room, GIVE_AFTER);
        room.remote_peers.get_mut(&peer).expect("linked").has_ours = true;
        // One that a page has now opened the room on asks by itself from then on.
        says(&mut room, Some(false), true);
        assert_eq!(due(&mut room, true), (None, true));
        says(&mut room, Some(true), true);
        assert_eq!((due(&mut room, true), due(&mut room, true)), ((Some(Due::Question), true), (None, true)));

        // What it was given counts for a second connection to it as well, but
        // not for one that comes a while later: it may be there anew.
        for (up, has_ours) in [(std::time::Duration::ZERO, true), (NEW_FOR, false)] {
            up_for(&mut room, up);
            room.remote_peers.get_mut(&peer).expect("linked").has_ours = true;
            link_peer(&dialer.id(), &mut room, peer, MemberEntry::new(conn.clone(), TIER_ROOM, PeerHints::default()));
            assert_eq!(due(&mut room, true), (None, has_ours));
        }
    }

    /// 📞 Whom the room lacks is everybody that one of its pages named with its
    /// last word and that is not linked in it: each once, whoever named it, with
    /// the most addresses that one of them had for it.
    #[tokio::test]
    async fn a_room_lacks_whom_its_pages_named_last_and_who_is_not_linked() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let [x, y, z] = computers(3)[..] else { panic!("three computers") };
        let page = |port| SocketAddr::from(([127, 0, 0, 1], port));
        let by = |addrs: &[&str]| calls::How { room: "a".into(), addrs: addrs.iter().map(|addr| addr.to_string()).collect(), ..calls::How::default() };
        let lacks = |room: &Room| {
            let mut lacks: Vec<(PublicKey, usize)> = room.lacks().into_iter().map(|(peer, how)| (peer, how.addrs.len())).collect();
            lacks.sort();
            lacks
        };
        let each = |mut wanted: Vec<(PublicKey, usize)>| {
            wanted.sort();
            wanted
        };
        let mut room = an_empty_room();
        assert_eq!(lacks(&room), []);
        room.named.insert(page(1), vec![(x, by(&["203.0.113.1:1"])), (y, by(&[]))]);
        assert_eq!(lacks(&room), each(vec![(x, 1), (y, 0)]));
        // A second page knows more of one, less of another, and one more.
        room.named.insert(page(2), vec![(x, by(&[])), (y, by(&["203.0.113.2:1", "203.0.113.2:2"])), (z, by(&[]))]);
        assert_eq!(lacks(&room), each(vec![(x, 1), (y, 2), (z, 0)]));
        // Whoever is linked is not lacked, and is again when the link is gone.
        link_peer(&dialer.id(), &mut room, y, silent(&conn, TIER_ROOM));
        assert_eq!(lacks(&room), each(vec![(x, 1), (z, 0)]));
        room.remote_peers.clear();
        // A page's last word names nobody, and the other one is closed.
        room.named.insert(page(1), Vec::new());
        assert_eq!(lacks(&room), each(vec![(x, 0), (y, 2), (z, 0)]));
        room.named.remove(&page(2));
        assert_eq!(lacks(&room), []);
    }

    /// 📞 A computer that takes every call and is silent soon after is called by
    /// this one less and less often. A link that lasts ends that.
    #[test]
    fn after_links_that_do_not_last_the_calls_rest() {
        let [x, y] = computers(2)[..] else { panic!("two computers") };
        let start = std::time::Instant::now();
        let at = |minutes: u64| start + std::time::Duration::from_secs(60 * minutes);
        let short = LINK_LASTS - std::time::Duration::from_millis(1);
        let mut links = ShortLinks::default();
        for minute in 1..u64::from(SHORT_LINKS) {
            links.lost(x, short, at(minute));
            assert!(links.allow_a_call(&x, at(minute)));
        }
        links.lost(x, short, at(10));
        assert!(!links.allow_a_call(&x, at(11)) && links.allow_a_call(&x, at(12)), "as long as a link has to last");
        links.lost(x, short, at(30));
        assert!(!links.allow_a_call(&x, at(33)) && links.allow_a_call(&x, at(34)), "twice as long after one more");
        assert!(links.allow_a_call(&y, at(30)), "each computer by itself");
        for _ in 0..100 {
            links.lost(x, short, at(60));
        }
        assert!(!links.allow_a_call(&x, at(60 + 24 * 60)));
        links.lost(x, LINK_LASTS, at(70));
        links.lost(x, short, at(71));
        assert!(links.allow_a_call(&x, at(71)), "the count begins anew after one that lasted");
    }

    /// 📞 Whoever is lacked in several rooms is called first for one that the
    /// player waits for, and then for the one that they came into last. A room
    /// that the game only keeps open in the background comes after those, and so
    /// does what is everybody's.
    #[cfg(feature = "chia-read")]
    #[test]
    fn a_computer_is_called_first_for_the_room_the_player_is_in() {
        let cap = |seq, commons| crate::chia_rooms::ChiaRoomCap {
            room_key: [7; 32],
            public_room: Some(commons),
            share_card: true,
            pass_private: false,
            seq,
            restored: false,
            prefetch: false,
            commons,
        };
        let caps = HashMap::from([
            ("everybody's".to_string(), cap(40, true)),
            ("in the background".to_string(), cap(0, false)),
            ("left".to_string(), cap(20, false)),
            ("waited for".to_string(), cap(10, false)),
            ("where the player is".to_string(), cap(30, false)),
        ]);
        let mut rooms = ["everybody's", "in the background", "left", "waited for", "where the player is"];
        rooms.sort_by_key(|room| turn_of(room, &["waited for".to_string()], &caps));
        assert_eq!(rooms, ["waited for", "where the player is", "left", "everybody's", "in the background"]);
    }

    /// 🚪 A player waits for a room until a way in has brought it: a link to
    /// another who waits for it too has not, and neither has the copy that is
    /// here from an earlier visit while nobody answers.
    #[cfg(feature = "chia-read")]
    #[tokio::test]
    async fn a_link_to_another_who_waits_brings_nothing() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let mut room = an_empty_room();
        assert!(!room.is_brought(), "nobody there, and no room");
        link_peer(&dialer.id(), &mut room, computers(1)[0], silent(&conn, TIER_ROOM));
        assert!(!room.is_brought(), "somebody there, and no room");
        room.comes_in();
        assert!(room.is_brought());
        room.remote_peers.clear();
        assert!(!room.is_brought(), "the room from before, and nobody there");
    }

    /// 🤝 A computer may miss something while the links change, and so may
    /// others. So it asks one of its neighbors again once they have stood for a
    /// while, and from then on one after the other every few minutes: sooner or
    /// later it asks one that has it.
    #[tokio::test]
    async fn the_neighbors_are_asked_again_in_turn() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let ids = computers(6);
        // Three that have the room, one that is only on the way between others,
        // one that has not got it, and an older version, which says nothing.
        let a_room = |is_here: bool| {
            let mut room = Room { is_here, ..an_empty_room() };
            for (n, peer) in ids.iter().enumerate() {
                link_peer(&dialer.id(), &mut room, *peer, silent(&conn, TIER_ROOM));
                let copy = [Some(true), Some(true), Some(true), None, Some(false), None][n];
                if n != 5 {
                    hear_links(&dialer.id(), &mut room, *peer, Links { n: 1, heard: true, copy, ..Links::default() });
                }
            }
            room
        };
        // Who is asked in one turn and the next, and answers.
        let asks = |room: &mut Room| {
            [(); 2].map(|()| {
                if room.asks_one_again() {
                    ask_one_again(room);
                }
                due_now(room);
                let asked: Vec<PublicKey> = room.remote_peers.iter().filter(|(_, member)| member.is_to_answer()).map(|(id, _)| *id).collect();
                for one in &asked {
                    hand_on_to(room, one, &one.to_string(), &[], Some(Step::Answer), false, false);
                }
                asked
            })
        };
        let ago = |time: std::time::Duration| std::time::Instant::now().checked_sub(time).expect("this machine is up for longer");
        let many = |asked: [Vec<PublicKey>; 2]| asked.map(|asked| asked.len());
        let mut room = a_room(true);
        assert_eq!([(); 2].map(|()| many(asks(&mut room))), [[2, 2], [1, 0]], "all but the one that has not got it");
        room.links_changed = Some(ago(LINKS_STAND));
        assert_eq!([(); 2].map(|()| many(asks(&mut room))), [[1, 0], [0, 0]]);

        // Who is asked in the next `turns`, one in each, by their number. A
        // page here has asked them all before, and the links have just changed:
        // that does not hold it up, nor is it forgotten.
        let in_turn = |room: &mut Room, turns: usize| {
            let mut asked = Vec::new();
            for _ in 0..turns {
                room.remote_peers.values_mut().for_each(|member| member.to_ask = false);
                room.links_changed = Some(std::time::Instant::now());
                room.asked_one = ago(ASK_ONE_EVERY);
                let now = asks(room);
                assert_eq!((now.each_ref().map(Vec::len), room.links_changed.is_some()), ([1, 0], true));
                asked.extend(now.iter().flatten().filter_map(|id| ids.iter().position(|one| one == id)));
            }
            asked.sort_unstable();
            asked
        };
        assert_eq!(in_turn(&mut room, 8), [0, 0, 1, 1, 2, 2, 3, 3]);
        // An older version is asked where there is nobody else. One whose
        // answer is still to come is asked after that.
        ids[..4].iter().for_each(|one| drop(room.remote_peers.remove(one)));
        assert_eq!(in_turn(&mut room, 2), [5, 5]);
        room.remote_peers.get_mut(&ids[5]).expect("linked").ask();
        ask_one_again(&mut room);
        assert_eq!([(); 2].map(|()| many(asks(&mut room))), [[1, 1], [0, 0]], "the one it was asked before, and then this one");

        // As long as the room is not here, those that have it are asked, and
        // where there are none, everybody.
        let mut room = a_room(false);
        assert_eq!([(); 2].map(|()| many(asks(&mut room))), [[2, 2], [2, 0]]);
        assert_eq!(in_turn(&mut room, 6), [0, 0, 1, 1, 2, 2]);
        ids[..3].iter().for_each(|one| drop(room.remote_peers.remove(one)));
        assert_eq!(in_turn(&mut room, 6), [3, 3, 4, 4, 5, 5]);
    }

    /// A room of `count` computers where each has linked with those that were
    /// there before it, as far as `can` says that the later one can with the
    /// earlier. `trust(a, b)`: how far `a` trusts `b`.
    fn a_room_of(
        count: usize,
        conn: &iroh::endpoint::Connection,
        can: impl Fn(usize, usize) -> bool,
        trust: impl Fn(usize, usize) -> u8,
    ) -> Vec<(PublicKey, Room)> {
        let ids = computers(count);
        let mut rooms: Vec<(PublicKey, Room)> = ids.iter().map(|id| (*id, an_empty_room())).collect();
        for later in 0..count {
            for earlier in (0..later).filter(|earlier| can(later, *earlier)) {
                for (a, b) in [(later, earlier), (earlier, later)] {
                    link_peer(&ids[a], &mut rooms[a].1, ids[b], silent(conn, trust(a, b)));
                }
            }
        }
        rooms
    }

    /// Everybody in `rooms` but the `older` ones tells those it is linked with
    /// whom it is linked with.
    fn all_say_so(rooms: &mut [(PublicKey, Room)], older: impl Fn(usize) -> bool) {
        let said: Vec<(PublicKey, PublicKey, Links)> = rooms
            .iter_mut()
            .enumerate()
            .filter(|(n, _)| !older(*n))
            .flat_map(|(_, (id, room))| {
                let (id, with) = (*id, links_of(room));
                room.remote_peers.iter_mut().map(move |(to, member)| (id, *to, member.tell(with.clone(), None))).collect::<Vec<_>>()
            })
            .collect();
        for (from, to, links) in said {
            let (me, room) = rooms.iter_mut().find(|(id, _)| *id == to).expect("a computer of the room");
            hear_links(me, room, from, links);
        }
    }

    fn neighbors(room: &Room) -> std::collections::HashSet<PublicKey> {
        room.remote_peers.iter().filter(|(_, member)| member.in_mesh).map(|(id, _)| *id).collect()
    }

    /// The computers that do not get what the one that says something first
    /// hands on, each to its neighbors, within as many hops as a movement has.
    fn left_out(rooms: &[(PublicKey, Room)]) -> Vec<(usize, usize)> {
        let at: HashMap<PublicKey, usize> = rooms.iter().enumerate().map(|(n, (id, _))| (*id, n)).collect();
        let hands_to: Vec<Vec<usize>> = rooms.iter().map(|(_, room)| neighbors(room).iter().map(|id| at[id]).collect()).collect();
        let mut out = Vec::new();
        for speaker in 0..rooms.len() {
            let mut reached = vec![false; rooms.len()];
            reached[speaker] = true;
            let mut last = vec![speaker];
            for _ in 0..=TICK_TTL_INIT {
                last = last.iter().flat_map(|n| &hands_to[*n]).copied().filter(|n| !std::mem::replace(&mut reached[*n], true)).collect();
            }
            out.extend((0..rooms.len()).filter(|n| !reached[*n]).map(|n| (speaker, n)));
        }
        out
    }

    /// 🤝 A room has no center that hands everything on, and where all are
    /// linked with all each computer hands on to eight at most: whatever the
    /// passes name and whoever knows whom, what one says still gets to all.
    #[tokio::test]
    async fn what_one_says_gets_to_everybody_in_a_room_of_any_size() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        for count in [2, 9, 10, 12, 20, 40] {
            // Everybody's pass names the eight that were there first. Those
            // know each other, and did not dial who came with it.
            let a_pass_to_eight = |a: usize, b: usize| match (a < 8, b < 8) {
                (_, true) => TIER_ROOM,
                (true, false) => TIER_UNVETTED,
                (false, false) => [TIER_UNVETTED, TIER_INTRODUCED][(a + b) % 2],
            };
            // Two groups with passes of their own that found each other
            // through the room's list.
            let two_groups = |a: usize, b: usize| if a % 2 == b % 2 { TIER_ROOM } else { TIER_INTRODUCED };
            for trust in [&a_pass_to_eight as &dyn Fn(usize, usize) -> u8, &two_groups, &|_, _| TIER_UNVETTED] {
                let mut rooms = a_room_of(count, &conn, |_, _| true, trust);
                for they_say_so in [false, true] {
                    if they_say_so {
                        all_say_so(&mut rooms, |_| false);
                    }
                    let many = rooms.iter().map(|(_, room)| neighbors(room).len());
                    assert!(many.clone().all(|n| n == D_HIGH.min(count - 1)), "{count} computers: {:?}", many.collect::<Vec<_>>());
                    assert_eq!(left_out(&rooms), [], "of {count} computers");
                }
            }
        }
    }

    /// 🤝 Many a router lets nobody in, so not everybody can be linked with
    /// everybody. What one says gets to all that are joined by any links, and
    /// no more is handed on than that takes.
    #[tokio::test]
    async fn what_one_says_gets_to_those_whose_router_lets_nobody_in() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        // Who can link: with one that can be reached all others can, with
        // three, or only with some of the ten there are; and two groups that
        // have one link between them.
        let reachable = |many: usize| move |_: usize, b: usize| b < many;
        let some = |a: usize, b: usize| b < 10 && (a < 10 || (a * 7 + b * 3) % 5 < 2);
        let one_between = |a: usize, b: usize| a / 10 == b / 10 || (a, b) == (15, 6);
        let cases: [(usize, &dyn Fn(usize, usize) -> bool, usize); 4] =
            [(13, &reachable(1), 12), (20, &reachable(3), 19), (40, &some, 20), (20, &one_between, 9)];
        for (count, can, most) in cases {
            for trust in [&(|_, _| TIER_UNVETTED) as &dyn Fn(usize, usize) -> u8, &|a, b| (a.abs_diff(b) % 3) as u8] {
                let mut rooms = a_room_of(count, &conn, can, trust);
                assert_ne!(left_out(&rooms), [], "of {count} computers that do not say with whom they are linked");
                all_say_so(&mut rooms, |_| false);
                assert_eq!(left_out(&rooms), [], "of {count} computers");
                let many: Vec<usize> = rooms.iter().map(|(_, room)| neighbors(room).len()).collect();
                assert!(many.iter().all(|n| *n <= most), "{count} computers: {many:?}");
            }
        }
    }

    /// 🤝 An older version hands on to the first eight that came, whoever else
    /// needs it. What one with this version says gets to all others that have
    /// it, even where the older ones hand on nothing.
    #[tokio::test]
    async fn what_one_says_gets_past_older_versions() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let older: [fn(usize) -> bool; 3] = [|n| n % 2 == 1, |n| n < 10, |n| n % 9 > 0];
        for (count, older) in [12, 20, 40].into_iter().flat_map(|count| older.map(|older| (count, older))) {
            let mut rooms = a_room_of(count, &conn, |_, _| true, |_, _| TIER_UNVETTED);
            all_say_so(&mut rooms, older);
            for (_, (_, room)) in rooms.iter_mut().enumerate().filter(|(n, _)| older(*n)) {
                room.remote_peers.values_mut().for_each(|member| member.in_mesh = false);
            }
            let mut out = left_out(&rooms);
            out.retain(|(speaker, listener)| !older(*speaker) && !older(*listener));
            assert_eq!(out, [], "of {count} computers");
        }
    }

    /// A new link is a neighbor until the computer at its other end has said
    /// that it has a better way, and again once it has none.
    #[tokio::test]
    async fn a_link_has_no_place_where_a_better_way_is_known() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let mut peers = computers(D_HIGH + 2);
        peers.sort();
        let all: Vec<u64> = peers.iter().map(place).collect();
        // This computer and the late one stand across the circle.
        let me = peers.remove(0);
        let late_one = peers.remove(D_HIGH / 2);
        let mut room = an_empty_room();
        for peer in &peers {
            link_peer(&me, &mut room, *peer, silent(&conn, TIER_ROOM));
            hear_links(&me, &mut room, *peer, Links { n: 1, with: all.clone(), heard: true, copy: None });
        }
        let hears = |room: &mut Room, n, with: &[u64], heard| {
            hear_links(&me, room, late_one, Links { n, with: with.to_vec(), heard, copy: None });
            neighbors(room).contains(&late_one)
        };
        link_peer(&me, &mut room, late_one, MemberEntry::new(conn.clone(), TIER_UNVETTED, PeerHints::default()));
        assert_eq!(neighbors(&room).len(), D_HIGH + 1, "it has not said anything yet");
        assert!(!hears(&mut room, 5, &all, true));
        assert_eq!(neighbors(&room).len(), D_HIGH);
        // It has nobody else, or nobody that this computer is linked with.
        assert!(hears(&mut room, 6, &[place(&me)], true));
        assert!(!hears(&mut room, 7, &all, true));
        assert!(hears(&mut room, 8, &[place(&me), 1, 2, 3], true));
        assert_eq!(neighbors(&room).len(), D_HIGH + 1);
        // What it said before that, and what lands late, changes nothing.
        assert!(hears(&mut room, 7, &all, true));
        assert_eq!(room.remote_peers[&late_one].says.as_ref().map(|says| says.n), Some(8));

        // It is told once with whom this computer is linked, and again when it
        // does not know. The node ids of those it was not told of come with it.
        let with = links_of(&room);
        assert!(with.len() == D_HIGH + 1 && with.contains(&place(&late_one)) && !with.contains(&place(&me)));
        let tell = |room: &mut Room, with: &[u64]| {
            let told = links_told(room, &late_one, with).expect("linked");
            assert!(told.members.iter().all(|member| member.relay_urls.is_empty() && member.direct_addrs.is_empty()));
            (told.links.expect("whom it is linked with"), told.members.into_iter().map(|member| member.pubkey).collect::<Vec<_>>())
        };
        let one_less: Vec<u64> = with.iter().copied().filter(|link| *link != place(&peers[3])).collect();
        let (first, mut named) = tell(&mut room, &one_less);
        let (next, named_next) = tell(&mut room, &with);
        assert!(first.n < next.n && first.heard && next.with == with);
        named.sort();
        assert_eq!(named, { let mut all: Vec<String> = peers.iter().map(|peer| peer.to_string()).collect(); all.sort(); all });
        assert_eq!(named_next, [peers[3].to_string()]);
        assert_eq!(tell(&mut room, &with).1, [""; 0]);
        for (n, heard, told) in [(9, true, Some((with, Some(false)))), (10, false, None)] {
            hears(&mut room, n, &all, heard);
            assert_eq!(room.remote_peers[&late_one].told, told);
        }
    }

    /// A big room where trust makes no way shorter: everybody trusts those most
    /// who stand next to them on the circle, or everybody the same four.
    #[tokio::test]
    async fn a_movement_has_hops_enough_for_the_way_round_a_big_room() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        for count in [144, 250] {
            let mut ids = computers(count);
            ids.sort();
            let next_to_each_other = |a: usize, b: usize| (2..=3).contains(&a.abs_diff(b).min(count - a.abs_diff(b)));
            let one_of_four = |_: usize, b: usize| b < 4;
            for trusts in [&next_to_each_other as &dyn Fn(usize, usize) -> bool, &one_of_four] {
                let room_of = |a: usize| {
                    let mut room = an_empty_room();
                    for b in (0..count).filter(|b| *b != a) {
                        let tier = if trusts(a, b) { TIER_ROOM } else { TIER_UNVETTED };
                        room.remote_peers.insert(ids[b], silent(&conn, tier));
                    }
                    choose_neighbors(&ids[a], &mut room);
                    (ids[a], room)
                };
                let rooms: Vec<(PublicKey, Room)> = (0..count).map(room_of).collect();
                assert_eq!(left_out(&rooms), [], "of {count} computers");
            }
        }
    }

    /// With everybody in that room moving, a node knows a movement again for as
    /// long as its copies come: 16 hops of a quarter of a second. And it has
    /// forgotten it when its sender's numbers begin again.
    #[test]
    fn a_movement_is_known_again_for_as_long_as_it_goes_round() {
        let key = |n: usize| (n as u128).to_le_bytes();
        let meanwhile = 289 * 20 * (TICK_TTL_INIT as usize + 1) / 4;
        let mut seen = SeenCache::new(TICKS_SEEN);
        assert!((0..=meanwhile).all(|n| seen.check_and_insert(key(n))));
        assert!(!seen.check_and_insert(key(0)));
        assert!((meanwhile + 1..1 << 16).all(|n| seen.check_and_insert(key(n))));
        assert!(seen.check_and_insert(key(0)));
    }

    /// Whoever else is linked, the ones trusted most have the places that go by
    /// trust, and one trusted no more than a neighbor does not take its place.
    #[tokio::test]
    async fn a_trusted_neighbor_keeps_its_place() {
        let dialer = loopback().await;
        let (_other, conn) = linked(&dialer).await;
        let mut peers = computers(41);
        let me = peers.remove(0);
        let link = |room: &mut Room, peer: &PublicKey, tier| link_peer(&me, room, *peer, silent(&conn, tier));

        let mut room = an_empty_room();
        let (trusted, others) = peers.split_at(D_HIGH - D_CIRCLE);
        trusted.iter().for_each(|peer| link(&mut room, peer, TIER_INTRODUCED));
        for peer in others {
            link(&mut room, peer, TIER_UNVETTED);
            assert!(trusted.iter().all(|peer| neighbors(&room).contains(peer)));
        }

        let mut room = an_empty_room();
        for peer in &peers {
            let before = neighbors(&room);
            link(&mut room, peer, TIER_ROOM);
            if before.len() == D_HIGH {
                let circle = on_the_circle(&me, &room);
                assert!(neighbors(&room).difference(&before).all(|new| circle.contains(new)));
            }
        }
        // Nor does it lose its place where it dials this computer too: a
        // connection that comes in says nothing of trust.
        let before = neighbors(&room);
        for peer in &before {
            link(&mut room, peer, TIER_UNVETTED);
            assert_eq!(neighbors(&room), before);
            assert_eq!(room.remote_peers[peer].tier, TIER_ROOM);
        }
    }

    #[test]
    fn a_question_is_a_sync_frame_of_the_first_step() {
        let step = |payload: &[u8]| sync_step(&SsfEnvelope { payload: payload.to_vec(), ..a_sync_frame() });
        assert_eq!(step(&[0, 0, 1, 0]), Some(Step::Question));
        // An answer, an update, another kind of frame, and less than one.
        assert_eq!([&[0u8, 1, 1, 0][..], &[0, 2, 1, 0], &[1, 0], &[0], &[]].map(step), [Some(Step::Answer), Some(Step::Change), None, None, None]);
        assert_eq!(sync_step(&SsfEnvelope { kind: "cap".to_string(), ..a_sync_frame() }), None);
    }

    /// A page's question, from a page that has nothing of the room.
    fn a_sync_frame() -> SsfEnvelope {
        SsfEnvelope {
            v: 1,
            room: "r".to_string(),
            kind: "ysync".to_string(),
            seq: 0,
            author: vec![0; 32],
            payload: vec![0, 0, 1, 0],
            sig: None,
            iroh_node_id: None,
            iroh_relay_urls: None,
            iroh_direct_addrs: None,
            trust_tier: None,
            iroh_member_hints: None,
            node_proof: None,
        }
    }

    /// 🤝 What comes is news the first time, whichever way it comes: as the
    /// change itself, in all that somebody has of the room, before what was
    /// said earlier, or before what it hangs on.
    #[test]
    fn a_change_is_news_once() {
        use yrs::Map;
        let all_of = |doc: &Doc| doc.transact().encode_state_as_update_v1(&StateVector::default());
        let author = Doc::new();
        let map = author.get_or_insert_map("m");
        let change = |by: &Doc, what: &dyn Fn(&mut yrs::TransactionMut)| {
            let mut txn = by.transact_mut();
            what(&mut txn);
            txn.encode_update_v1()
        };
        let writes = |key: &'static str| change(&author, &|txn| drop(map.insert(txn, key, 1.0)));
        let [first, second, third] = ["a", "b", "c"].map(writes);
        let up_to_three = all_of(&author);
        let deletes = change(&author, &|txn| drop(map.remove(txn, "a")));
        // Another player writes over the author's third.
        let other = Doc::new();
        let others_map = other.get_or_insert_map("m");
        assert!(merged(&other, Update::decode_v1(&all_of(&author)).expect("an update")).expect("it is merged"));
        let over = change(&other, &|txn| drop(others_map.insert(txn, "c", 2.0)));
        let all = all_of(&other);

        let runs: [&[(&Vec<u8>, bool)]; 4] = [
            &[(&first, true), (&first, false), (&second, true), (&third, true), (&up_to_three, false), (&over, true), (&deletes, true), (&all, false)],
            // The third comes before the second, and is taken in.
            &[(&first, true), (&third, true), (&third, false), (&second, true), (&up_to_three, false), (&deletes, true), (&deletes, false), (&over, true)],
            // What it is written over, or what is deleted, is not here yet.
            &[(&over, true), (&over, false), (&deletes, true), (&deletes, false), (&up_to_three, true), (&over, false), (&deletes, false)],
            &[(&all, true), (&all, false), (&over, false), (&deletes, false), (&up_to_three, false), (&vec![0, 0], false)],
        ];
        for (run, frames) in runs.into_iter().enumerate() {
            let copy = Doc::new();
            for (at, (frame, is_news)) in frames.iter().enumerate() {
                let news = merged(&copy, Update::decode_v1(frame).expect("an update")).expect("it is merged");
                assert_eq!(news, *is_news, "run {run}, frame {at}");
            }
            assert!(!merged(&copy, Update::decode_v1(&all).expect("an update")).expect("it is merged"), "run {run}: it has all of it");
        }
    }
}

#[cfg(test)]
mod room_lock_tests {
    use super::*;
    use std::time::{Duration, Instant};
    use yrs::Map;

    fn room(doc: &Doc) -> Room {
        Room { doc: doc.clone(), served: true, ..Room::new() }
    }

    /// 🤝 What a page writes as it comes into a room does not make it the
    /// room. That comes with the record of whose it is and what it is called.
    #[tokio::test]
    async fn the_room_is_here_when_its_own_state_is() {
        let doc = Doc::new();
        let rooms = Mutex::new(HashMap::from([("a".to_string(), room(&doc))]));
        let mut said = Vec::new();
        for (map, key) in [("players", "me"), ("atlas", "home"), ("roomInfo", "name"), ("roomInfo", "owner"), ("furniture", "desk")] {
            let update = {
                let page = Doc::new();
                let map = page.get_or_insert_map(map);
                let mut txn = page.transact_mut();
                map.insert(&mut txn, key, "somebody");
                txn.encode_update_v1()
            };
            assert!(matches!(apply_to_room(&rooms, "a", Update::decode_v1(&update).unwrap()).await, Some(Ok(true))), "{key}");
            said.push(rooms.lock().unwrap()["a"].copy());
        }
        assert_eq!(said, [false, false, false, true, true].map(Some));
    }

    /// 🏠 A room's doc held (the house's pass, a big room's diff): every sync
    /// of that room waits on it with the rooms lock let go and off the
    /// runtime's threads, so another room's sync, the lock and the runtime
    /// itself never wait on it (one runtime thread here, as a busy node's
    /// threads can all be).
    #[tokio::test(flavor = "current_thread")]
    async fn a_sync_waiting_on_one_rooms_doc_holds_no_other_room() {
        let (a, b) = (Doc::new(), Doc::new());
        let rooms = Arc::new(Mutex::new(HashMap::from([("a".to_string(), room(&a)), ("b".to_string(), room(&b))])));
        let update = {
            let other = Doc::new();
            let m = other.get_or_insert_map("m");
            let mut txn = other.transact_mut();
            m.insert(&mut txn, "k", 1.0);
            txn.encode_update_v1()
        };
        // Room a's doc held for 600 ms on a thread of its own.
        let (held_tx, held) = std::sync::mpsc::channel();
        let holder = {
            let a = a.clone();
            std::thread::spawn(move || {
                let _txn = a.transact_mut();
                held_tx.send(()).unwrap();
                std::thread::sleep(Duration::from_millis(600));
            })
        };
        held.recv().unwrap();
        let t = Instant::now();
        let waiting = vec![
            {
                let rooms = rooms.clone();
                tokio::spawn(async move { room_diff(&rooms, "a", StateVector::default(), true).await.is_some() })
            },
            {
                let (rooms, update) = (rooms.clone(), update.clone());
                tokio::spawn(async move { matches!(apply_to_room(&rooms, "a", Update::decode_v1(&update).unwrap()).await, Some(Ok(true))) })
            },
            {
                let rooms = rooms.clone();
                tokio::spawn(async move { served_snapshots(&rooms).await.len() == 2 })
            },
        ];
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(t.elapsed() < Duration::from_millis(300), "the runtime goes on while they wait");
        assert!(waiting.iter().all(|w| !w.is_finished()), "each waits on room a's doc");
        assert!(rooms.try_lock().is_ok(), "with the rooms lock let go");
        assert!(room_diff(&rooms, "b", StateVector::default(), true).await.is_some());
        assert!(matches!(apply_to_room(&rooms, "b", Update::decode_v1(&update).unwrap()).await, Some(Ok(true))));
        assert!(t.elapsed() < Duration::from_millis(400), "room b's sync goes on");
        for w in waiting {
            assert!(w.await.unwrap());
        }
        holder.join().unwrap();
        let txn = a.transact();
        assert!(txn.get_map("m").is_some_and(|m| m.get(&txn, "k").is_some()), "room a's update went in once let go");
    }
}

/// One tick of the house over the served rooms: (room, update) for each it wrote in.
fn house_tick(hub: &SharedHub) -> Vec<(String, Vec<u8>)> {
    let Some(house) = hub.house.as_ref() else { return Vec::new() };
    let now = house_now();
    let wall = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let mut out = Vec::new();
    for (room_id, doc) in served_docs(&hub.rooms) {
        if let Some(update) = house::tick_room(house, &room_id, &doc, now, wall, false).update {
            out.push((room_id, update));
        }
    }
    out
}

/// 🧮 `SSF_HOUSE_FOLD=0` (or off, false, no) turns the fold in shadow off.
#[cfg(feature = "house-fold")]
fn house_fold_off_by_env() -> bool {
    fold_switched_off(std::env::var("SSF_HOUSE_FOLD").ok().as_deref())
}

/// Whether the value of `SSF_HOUSE_FOLD` (None: not set) turns the fold in shadow off.
#[cfg(feature = "house-fold")]
fn fold_switched_off(value: Option<&str>) -> bool {
    value.is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "off" | "false" | "no"))
}

#[cfg(all(test, feature = "house-fold"))]
mod house_fold_switch_tests {
    use super::fold_switched_off;

    #[test]
    fn the_fold_in_shadow_is_on_unless_the_switch_says_off() {
        assert!(!fold_switched_off(None), "not set: on");
        for on in ["", "1", "on", "true", "yes", "maybe", "00"] {
            assert!(!fold_switched_off(Some(on)), "{on:?}");
        }
        for off in ["0", "off", "OFF", "False", " no ", "No"] {
            assert!(fold_switched_off(Some(off)), "{off:?}");
        }
    }
}

/// 🔒 What is in the way of the house serving FAIR ONLY games now
/// (fair_only_switch.rs `Unable`), with whether the fold in shadow said at its
/// last pass that it is off for good ([`HubState::fold_down`]).
fn fair_only_unable(hub: &HubState) -> Option<fair_only_switch::Unable> {
    #[cfg(feature = "house-fold")]
    let fold = hub.fold_shadow.is_some();
    #[cfg(not(feature = "house-fold"))]
    let fold = false;
    let fold_down = hub.fold_down.load(std::sync::atomic::Ordering::Acquire);
    fair_only_switch::unable_of(cfg!(feature = "house-fold"), hub.house.is_some(), fold, fold_down)
}

/// 🔒 Tell the house whether to serve FAIR ONLY games: the switch on and
/// nothing in the way. Both are read under the house's lock, so a turn and a
/// pass of the fold that race leave the house as the later of them read them
/// (a turn that waited on the lock cannot serve the games again on a fold the
/// pass before it found down), and the fingerprint's mirror with it.
fn sync_fair_only(hub: &HubState) {
    let Some(house) = hub.house.as_ref() else {
        hub.fair_only_serving.store(false, std::sync::atomic::Ordering::Release);
        return;
    };
    let mut house = house::lock(house);
    let serve = fair_only_switch::serving(hub.fair_only.wanted(), fair_only_unable(hub));
    if house.serves_fair_only() != serve {
        house.serve_fair_only(serve);
    }
    hub.fair_only_serving.store(serve, std::sync::atomic::Ordering::Release);
}

/// 🔒 One turn of the FAIR ONLY switch for the SpacePhone's Network settings
/// (fair_only_switch.rs): the switch saves it and answers, the node says its
/// line, and the house is told. Blocking: it syncs a file and waits for the
/// house's lock (the route runs it on the blocking pool).
fn turn_fair_only(hub: &HubState, on: bool) -> (&'static str, serde_json::Value) {
    let unable = fair_only_unable(hub);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let turned = hub.fair_only.turn(on, now, unable);
    match &turned.line {
        Some(line) if turned.failed => eprintln!("{line}"),
        Some(line) => println!("{line}"),
        None => {}
    }
    sync_fair_only(hub);
    (turned.status, turned.body)
}

/// 🧮 One pass of the fold in shadow over the served rooms: what the house
/// found to follow in each room (the plan its last tick made), then the
/// shadow's pass. It reads the docs and writes none; a panic in it costs the
/// shadow its pass and nothing else. It runs after the house's tick has sent
/// what it wrote, and not inside it, so what it reads (megabytes a room) and
/// the worker it may start never hold up a reveal or the step-down.
#[cfg(feature = "house-fold")]
fn fold_shadow_pass(hub: &SharedHub) {
    let (Some(shadow), Some(house)) = (hub.fold_shadow.as_ref(), hub.house.as_ref()) else { return };
    // (The house, then the doc, as its own tick takes them. The time is asked as it is wanted: the pass may wait for a lock
    // or a doc, and a request posted by the time it began would be called unanswered the sooner.)
    let report = fold_shadow::tick_shadow_with(shadow, served_docs(&hub.rooms), &std::time::Instant::now, |room_id| house::lock(house).fold_plan(room_id));
    match report {
        Some(mut report) => {
            // 🔒 (And what the house's trims did with the answers: the shadow's lock is let go.)
            let c = house::lock(house).game_counts();
            (report.trims, report.sweeps, report.ends, report.cross_check_mismatches, report.row_put_backs) = (c.trims, c.sweeps, c.ends, c.cross_check_mismatches, c.row_put_backs);
            // 🔒 (A fold that stopped for good takes the house off the FAIR ONLY games: it would trim none of them again.)
            hub.fold_down.store(report.off.is_some(), std::sync::atomic::Ordering::Release);
            hub.fingerprint.lock().unwrap().house_fold = Some(report);
            sync_fair_only(hub);
        }
        None => eprintln!("🧮 fold-shadow: its pass failed; the house goes on"),
    }
}

/// Starts a pass of the fold in shadow on the blocking pool and goes on: none
/// when the last is still running.
#[cfg(feature = "house-fold")]
fn spawn_fold_shadow(hub: &SharedHub, busy: &Arc<std::sync::atomic::AtomicBool>) {
    use std::sync::atomic::Ordering;
    if hub.fold_shadow.is_none() || busy.swap(true, Ordering::AcqRel) {
        return;
    }
    // (Cleared when the pass ends however it ends.)
    struct Done(Arc<std::sync::atomic::AtomicBool>);
    impl Drop for Done {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release);
        }
    }
    let (hub, done) = (hub.clone(), Done(busy.clone()));
    tokio::task::spawn_blocking(move || {
        let _done = done;
        fold_shadow_pass(&hub);
    });
}

/// Step the house down in every served room now (house.rs step_down), and
/// send it: how many records it sent. Not inside a tick of the loop (it
/// waits for one to have sent). The loop's recent updates go again before
/// its own, and each room's as soon as it is written (a flood in one room
/// holds back no other's); then it waits until each tab and peer has
/// acknowledged all of them, at most `within_ms` from its start (the app
/// stops the node a second and a half after asking), since bytes still in a
/// buffer when the node stops are a void for nothing. A room still being
/// checked by then is left to finish, its records going out with the sync.
async fn house_step_down(hub: &SharedHub, within_ms: u64) -> usize {
    if hub.house.is_none() {
        return 0;
    }
    let started = std::time::Instant::now();
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_millis(within_ms);
    // Stepping down from now: a tick of the loop still running steps down
    // each room it has yet to reach (the flag is set as soon as its room's
    // tick lets the house go, off the runtime's threads).
    let hub_flag = hub.clone();
    tokio::task::spawn_blocking(move || {
        if let Some(house) = hub_flag.house.as_ref() {
            house::lock(house).begin_step_down();
        }
    });
    // That tick sends before the step-down does, within the deadline too.
    let Ok(mut sent) = tokio::time::timeout_at(deadline, house_sends().lock()).await else {
        eprintln!("🏠 house: the loop's tick ran past the step-down's {within_ms} ms; it steps down the rooms it reaches");
        return 0;
    };
    let mut sends = Vec::new();
    let now = house_now();
    for (_, room_id, update) in sent.drain(..).filter(|(at, _, _)| now.saturating_sub(*at) <= HOUSE_RESEND_MS) {
        sends.extend(send_house_update(hub, &room_id, update, true).await);
    }
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(String, Vec<u8>, usize)>();
    let hub_tick = hub.clone();
    let ticking = tokio::task::spawn_blocking(move || {
        if let Some(house) = hub_tick.house.as_ref() {
            house::step_down(house, served_docs(&hub_tick.rooms), house_now(), |room, update, n| {
                let _ = tx.send((room, update, n));
            });
        }
    });
    let mut wrote = 0;
    loop {
        match tokio::time::timeout_at(deadline, rx.recv()).await {
            Ok(Some((room_id, update, n))) => {
                wrote += n;
                sends.extend(send_house_update(hub, &room_id, update, true).await);
            }
            Ok(None) => {
                if let Err(e) = ticking.await {
                    eprintln!("🏠 house: its step-down failed ({e})");
                }
                break;
            }
            Err(_) => {
                eprintln!("🏠 house: a room still being checked {} ms on; stepping down with what went out", started.elapsed().as_millis());
                break;
            }
        }
    }
    let _ = tokio::time::timeout_at(deadline, futures_join(sends)).await;
    drop(sent);
    wrote
}

/// The first signal that stops the node, by name: Ctrl-C everywhere; on
/// unix SIGTERM too (a service manager's stop, `kill`); on Windows the
/// console closing, a log-off and a shutdown (each waits on the handler).
/// SIGHUP is left as it was: under `nohup` it is ignored, and stays so.
async fn stop_signal() -> &'static str {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut term = signal(SignalKind::terminate()).ok();
        tokio::select! {
            Ok(()) = tokio::signal::ctrl_c() => "SIGINT",
            Some(()) = async { term.as_mut()?.recv().await } => "SIGTERM",
            else => std::future::pending().await,
        }
    }
    #[cfg(windows)]
    {
        use tokio::signal::windows::{ctrl_close, ctrl_logoff, ctrl_shutdown};
        let mut close = ctrl_close().ok();
        let mut logoff = ctrl_logoff().ok();
        let mut shutdown = ctrl_shutdown().ok();
        tokio::select! {
            Ok(()) = tokio::signal::ctrl_c() => "Ctrl-C",
            Some(()) = async { close.as_mut()?.recv().await } => "the console closing",
            Some(()) = async { logoff.as_mut()?.recv().await } => "a log-off",
            Some(()) = async { shutdown.as_mut()?.recv().await } => "a shutdown",
            else => std::future::pending().await,
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = tokio::signal::ctrl_c().await;
        "Ctrl-C"
    }
}

/// How long a signal's step-down may take before the node stops all the
/// same (a second signal stops it at once).
const HOUSE_STOP_MS: u64 = 5_000;

/// A stop signal this soon after the first is the same stop, not a second
/// one. On Linux the desktop app asks for SIGTERM when it dies
/// (PR_SET_PDEATHSIG), and the kernel sends it again each time the node
/// passes from one of the dying app's threads to the next, all within a
/// few milliseconds; without this the second copy would cut the step-down
/// short. A player's second Ctrl-C after this still stops at once.
const STOP_AGAIN_AFTER_MS: u64 = 1_000;
// The window ends well inside the step-down's own time.
const _: () = assert!(STOP_AGAIN_AFTER_MS < HOUSE_STOP_MS - 500);

/// Whether a stop signal `since_first` after the first one counts as a
/// second stop.
fn counts_as_again(since_first: std::time::Duration) -> bool {
    since_first >= std::time::Duration::from_millis(STOP_AGAIN_AFTER_MS)
}

/// The next stop signal that [`counts_as_again`], by name. Earlier ones
/// are dropped: the handler stays installed, so they do not stop the node.
async fn stop_signal_again(first: std::time::Instant) -> &'static str {
    loop {
        let why = stop_signal().await;
        if counts_as_again(first.elapsed()) {
            return why;
        }
    }
}

/// On the first stop signal, step the house down, give the router its port
/// back (port_map.rs) and stop; on a second ([`STOP_AGAIN_AFTER_MS`] or more
/// later), or past [`HOUSE_STOP_MS`], stop at once. A step-down that fails
/// still stops the node: the signal's handler took the place of the default
/// one.
async fn stop_on_signal(hub: SharedHub) {
    let why = stop_signal().await;
    let first = std::time::Instant::now();
    println!("🏠 {why}: stepping the house down");
    let stepping = tokio::spawn(async move { tokio::join!(house_step_down(&hub, HOUSE_STOP_MS - 500), port_map::give_back(&hub.reach)).0 });
    tokio::select! {
        done = stepping => match done {
            Ok(wrote) => println!("🏠 House stepped down ({wrote} record(s)) — stopping"),
            Err(e) => eprintln!("🏠 house: its step-down failed ({e}) — stopping"),
        },
        again = stop_signal_again(first) => println!("🏠 {again} again — stopping now"),
        _ = tokio::time::sleep(std::time::Duration::from_millis(HOUSE_STOP_MS)) => {
            eprintln!("🏠 house: its step-down took over {HOUSE_STOP_MS} ms — stopping");
        }
    }
    std::process::exit(if why == "SIGTERM" { 143 } else { 130 });
}

#[cfg(test)]
mod stop_again_tests {
    use super::*;
    use std::time::Duration;

    /// The desktop app's death signal comes again within milliseconds as
    /// the dying app's threads exit: those copies are the first stop, and
    /// only a signal a second or more later stops the node at once.
    #[test]
    fn a_repeat_within_a_second_is_the_same_stop() {
        assert!(!counts_as_again(Duration::ZERO));
        assert!(!counts_as_again(Duration::from_millis(3)));
        assert!(!counts_as_again(Duration::from_millis(STOP_AGAIN_AFTER_MS - 1)));
        assert!(counts_as_again(Duration::from_millis(STOP_AGAIN_AFTER_MS)));
        assert!(counts_as_again(Duration::from_millis(HOUSE_STOP_MS)));
    }
}

async fn futures_join(handles: Vec<tokio::task::JoinHandle<()>>) {
    for h in handles {
        let _ = h.await;
    }
}

/// Send an update the house wrote into room `room_id`'s doc as the browsers'
/// updates go: a ysync frame (sync, update) to this node's own tabs and to
/// the room's mesh neighbours, kept for their lazy pulls and in the dedup
/// cache so an echo can't come back as new. Unsigned at the envelope, as the
/// node's other answers are: each record carries its own signature. With
/// `acked`, each send ends once the other side has acknowledged all of it.
async fn send_house_update(hub: &SharedHub, room_id: &str, update: Vec<u8>, acked: bool) -> Vec<tokio::task::JoinHandle<()>> {
    let mut encoder = EncoderV1::new();
    encoder.write_var(0u32); // messageType = Sync
    encoder.write_var(2u32); // syncSubType = Update
    encoder.write_buf(&update);
    let payload = encoder.to_vec();
    let seq = HOUSE_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let self_id = hub.secret_key.public().to_string();
    let env = SsfEnvelope {
        v: 1,
        room: room_id.to_string(),
        kind: "ysync".to_string(),
        seq,
        author: vec![],
        payload,
        sig: None,
        iroh_node_id: Some(self_id.clone()),
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
        // A sync update, not the SyncStep2 a holder proves it built.
        node_proof: None,
    };
    let Ok(bytes) = serde_json::to_vec(&env) else { return Vec::new() };
    hub.seen_envelopes
        .lock()
        .unwrap()
        .check_and_insert(envelope_seen_key(&self_id, room_id, seq, &env.payload));
    let (tabs, peers): (Vec<Connection>, Vec<iroh::endpoint::Connection>) = {
        let mut rooms = hub.rooms.lock().unwrap();
        let Some(room) = rooms.get_mut(room_id) else { return Vec::new() };
        room.retained.put(envelope_msg_id(&env.author, seq, &env.payload), bytes.clone());
        (
            room.local_connections.values().cloned().collect(),
            room.remote_peers.values().filter(|m| m.in_mesh).map(|m| m.conn.clone()).collect(),
        )
    };
    let len_bytes = (bytes.len() as u32).to_le_bytes();
    let mut sends = Vec::new();
    for wt_conn in tabs {
        let bytes = bytes.clone();
        sends.push(tokio::spawn(async move {
            if let Ok(opening) = wt_conn.open_bi().await {
                if let Ok((mut send_stream, _recv_stream)) = opening.await {
                    let wrote = send_stream.write_all(&len_bytes).await.is_ok() && send_stream.write_all(&bytes).await.is_ok();
                    if wrote && acked {
                        // FIN, done once the tab has acknowledged every byte
                        // (the page's reader ends the stream cleanly on it).
                        let _ = send_stream.finish().await;
                    }
                }
            }
        }));
    }
    for peer_conn in peers {
        let bytes = bytes.clone();
        sends.push(tokio::spawn(async move {
            if let Ok((mut send_stream, _recv_stream)) = peer_conn.open_bi().await {
                let wrote = send_stream.write_all(&len_bytes).await.is_ok() && send_stream.write_all(&bytes).await.is_ok();
                let _ = send_stream.finish(); // graceful FIN, not RESET (host->joiner fix)
                if wrote && acked {
                    // Resolves once the peer has acknowledged all of it.
                    let _ = send_stream.stopped().await;
                }
            }
        }));
    }
    sends
}

/// ⛓️ What a `faucet`, a `pay` or an `offer` request of the local browser
/// works with: this node's network, rooms and wallet as they are now.
#[cfg(feature = "chia-read")]
fn faucet_context(hub: &HubState) -> chia_faucet::FaucetContext<'_> {
    chia_faucet::FaucetContext {
        net: chia_network::net(),
        chia_off: chia_strict::strict(),
        rooms: &hub.chia_rooms,
        #[cfg(feature = "chia-publish")]
        wallet: hub.chia_wallet.lock().unwrap().clone(),
        #[cfg(feature = "chia-publish")]
        env: chia_wallet_switch::env_switch(),
        #[cfg(feature = "chia-publish")]
        turnable: bank_can_turn_on(chia_network::net()),
    }
}

/// ⛓️🥣 Answer a `faucet`, `pay`, `offer` or `shares` request on the stream it
/// came in on, as `kind` (same framing as every browser lane message:
/// `[u32-LE len][JSON SsfEnvelope]`, JSON payload). The request's `seq` is
/// echoed so the browser can drop a status answered out of order (its polls
/// run on independent streams).
#[cfg(feature = "chia-read")]
async fn write_local_reply<W: AsyncWriteExt + Unpin>(
    writer: &mut W,
    kind: &str,
    room_id: &str,
    seq: u32,
    reply: &impl Serialize,
) -> Result<()> {
    let env = SsfEnvelope {
        v: 1,
        room: room_id.to_string(),
        kind: kind.to_string(),
        seq,
        author: vec![],
        payload: serde_json::to_vec(reply)?,
        sig: None,
        iroh_node_id: None,
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
        node_proof: None,
    };
    let bytes = serde_json::to_vec(&env)?;
    writer.write_all(&(bytes.len() as u32).to_le_bytes()).await?;
    writer.write_all(&bytes).await?;
    Ok(())
}

/// Push a `bridge` status envelope to the local browser so the UI can show
/// whether the cross-machine dial is in flight / connected / failed instead
/// of failing silently (🐛 0.16.0: dial failures were console-only).
async fn write_bridge_status<W: AsyncWriteExt + Unpin>(
    writer: &mut W,
    room_id: &str,
    target_node_id: &str,
    status: &str,
    detail: Option<&str>,
    mark: Option<Mark>,
) -> Result<()> {
    let env = SsfEnvelope {
        v: 1,
        room: room_id.to_string(),
        kind: "bridge".to_string(),
        seq: 0,
        author: vec![],
        payload: bridge_status_body(target_node_id, status, detail, mark),
        sig: None,
        iroh_node_id: None,
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
        node_proof: None,
    };
    let bytes = serde_json::to_vec(&env)?;
    let len_bytes = (bytes.len() as u32).to_le_bytes();
    writer.write_all(&len_bytes).await?;
    writer.write_all(&bytes).await?;
    Ok(())
}

/// 🦊 What a `lane` envelope says: the lane id, in the hex the page reads off
/// an addressed tick (protocol.ts `unpackAddressedTick`).
fn lane_body(lane: &[u8; 8]) -> String {
    let hex: String = lane.iter().map(|b| format!("{b:02x}")).collect();
    serde_json::json!({ "lane": hex }).to_string()
}

/// 🦊 Tell a page the lane id its own movement ticks carry: this node tags
/// every tick a page sends with it before the room's other pages see it, and
/// the page cannot work it out (the id hashes this node's id with the page's
/// address as the node sees it). The page writes it into its players entry,
/// so the room's other pages can dress that fox in its player's outfit.
/// Local lane only (`is_local_lane_kind`): a peer cannot send one.
async fn write_lane_envelope<W: AsyncWriteExt + Unpin>(writer: &mut W, room_id: &str, lane: &[u8; 8]) -> Result<()> {
    let env = SsfEnvelope {
        v: 1,
        room: room_id.to_string(),
        kind: "lane".to_string(),
        seq: 0,
        author: vec![],
        payload: lane_body(lane).into_bytes(),
        sig: None,
        iroh_node_id: None,
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
        node_proof: None,
    };
    let bytes = serde_json::to_vec(&env)?;
    let len_bytes = (bytes.len() as u32).to_le_bytes();
    writer.write_all(&len_bytes).await?;
    writer.write_all(&bytes).await?;
    Ok(())
}

// ── Mesh control plane (M5.0/M5.1/M5.3/M5.4) ─────────────────────────────────

/// A member/candidate advertised in a `roster` / `px` / `mesh-join` control
/// payload: the peer's node id + trust tier. The two lists of addresses belong to
/// the frame's form alone: no node has ever filled them, and none reads them
/// ([`Candidate`]).
#[derive(Serialize, Deserialize)]
struct RosterMember {
    #[serde(rename = "pub")]
    pubkey: String,
    #[serde(default)]
    tier: u8,
    #[serde(default)]
    relay_urls: Vec<String>,
    #[serde(default)]
    direct_addrs: Vec<String>,
}
#[derive(Serialize, Deserialize, Default)]
struct RosterPayload {
    members: Vec<RosterMember>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    links: Option<Links>,
}

/// 🤝 In a `mesh-join`: the [`place`]s of the computers its sender is linked
/// with in the room.
#[derive(Serialize, Deserialize, Default)]
struct Links {
    /// Each frame rides a stream of its own, so they are numbered: the one
    /// with the highest number was sent last.
    n: u64,
    with: Vec<u64>,
    /// The sender knows whom the computer it tells this is linked with. If
    /// not, that one says so again: a peer that was dropped as silent and is
    /// heard once more starts anew.
    heard: bool,
    /// The sender has the room (`true`), or not yet ([`Room::is_here`]), and
    /// asks each computer it is linked with for what it lacks
    /// ([`MemberEntry::due`]). One that says neither asks nobody.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    copy: Option<bool>,
}
/// `ihave` / `iwant` payload: hex-encoded `MsgId`s.
#[derive(Serialize, Deserialize, Default)]
struct IdsPayload {
    ids: Vec<String>,
}

/// M5.0: control kinds ride the reliable lane and are handled (never blind-
/// flooded, never merged) BEFORE the ysync relay. Kept as a single predicate so
/// the reader loop's branch and any future sender agree on the set.
fn is_control_kind(kind: &str) -> bool {
    matches!(
        kind,
        "roster" | "mesh-join" | "graft" | "prune" | "px" | "ihave" | "iwant" | "contact" | "bb-have" | "bb-want" | "bb"
    )
}

/// Kinds this node speaks only with its own browser tabs (`cap`, `faucet`,
/// `pay`, `offer` and `shares` in from the loopback browser, `faucet`, `pay`,
/// `offer`, `shares`, `bridge` and `lane` out to the tabs). They are consumed
/// or authored locally and never relayed, so one arriving from a remote peer
/// is dropped at the iroh ingress before it can be forwarded to the tabs as
/// if the node had said it.
fn is_local_lane_kind(kind: &str) -> bool {
    matches!(kind, "cap" | "faucet" | "pay" | "offer" | "shares" | "bridge" | "card" | "board" | "lane")
}

/// M5.0 STRICT admission: a control envelope must be sig-Valid. Unlike
/// `sig_should_drop` (which honours SIG_MODE and passes Unsigned so legacy ysync
/// still merges), no/invalid signature is ALWAYS rejected here — the control
/// plane can never be opened to forgeries, regardless of SSF_REQUIRE_SIG.
fn control_should_admit(env: &SsfEnvelope) -> bool {
    verify_envelope_sig(env) == SigVerdict::Valid
}

/// M5.4 lazy-pull (IHAVE/IWANT adverts) is opt-in; default off ships the deduped
/// flood alone. Read once — env is stable for the process lifetime.
fn lazypull_enabled() -> bool {
    static LAZY: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *LAZY.get_or_init(|| std::env::var("SSF_MESH_LAZYPULL").ok().as_deref() == Some("1"))
}

/// SSF_MESH_DEBUG=1 prints a per-room mesh-state line each maintenance tick so a
/// multi-machine test can SEE the topology (who is connected to whom) — e.g. the
/// A–B–C line where C shows only B yet renders A's movement (multi-hop proof).
fn mesh_debug_enabled() -> bool {
    static DBG: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *DBG.get_or_init(|| std::env::var("SSF_MESH_DEBUG").ok().as_deref() == Some("1"))
}

/// M5.3: choose the room's neighbors anew among all it is linked with, on the
/// computer `me`. Up to [`D_HIGH`] of them are all neighbors. Of more,
/// [`D_CIRCLE`] are chosen by where their node ids stand ([`on_the_circle`]),
/// and as many as there are that have no better way ([`needs`]). Besides them
/// go those trusted most ([`MemberEntry::tier`]), the ones that are neighbors
/// already first.
///
/// By trust alone some are left out. Where everybody's pass names the same
/// eight computers, those eight have each other for neighbors, and whoever
/// came later hands on to them and is handed nothing. Two such groups in one
/// room can stay two, whatever links there are between them.
fn choose_neighbors(me: &PublicKey, room: &mut Room) {
    let mut chosen: Vec<PublicKey> = room.remote_peers.keys().copied().collect();
    if chosen.len() > D_HIGH {
        let mut first: std::collections::HashSet<PublicKey> = on_the_circle(me, room).into();
        // An older version, which does not say with whom it is linked, does not
        // choose like this either: it is nobody's better way.
        let linked: std::collections::HashSet<u64> =
            room.remote_peers.iter().filter(|(_, member)| member.says.is_some()).map(|(peer, _)| place(peer)).collect();
        first.extend(room.remote_peers.iter().filter(|(peer, member)| needs(peer, member, me, &linked)).map(|(peer, _)| *peer));
        chosen.sort_by_key(|peer| {
            let member = &room.remote_peers[peer];
            (!first.contains(peer), std::cmp::Reverse(member.tier), !member.in_mesh, *peer)
        });
        chosen.truncate(first.len() + D_HIGH - D_CIRCLE);
    }
    for (peer, member) in &mut room.remote_peers {
        member.in_mesh = chosen.contains(peer);
    }
}

/// Of the computers of a room with more than [`D_HIGH`] links, the four that
/// stand on the circle of all their node ids next to `me`, one either way,
/// and a stretch away from it, one either way.
///
/// The circle is the same for all who are linked with each other. So
/// everybody has the next one for a neighbor and is one, and what one says
/// goes round to all. With stretches of the square root of their number, about
/// as many hops as that are enough for it, which a movement has in a room of
/// up to 289 ([`TICK_TTL_INIT`]). Whoever picks a node id to stand next to
/// this computer's gets one of these places, but none of those that go by
/// trust.
fn on_the_circle(me: &PublicKey, room: &Room) -> [PublicKey; D_CIRCLE] {
    let mut from_here: Vec<PublicKey> = room.remote_peers.keys().copied().collect();
    from_here.sort_by_key(|peer| (peer < me, *peer));
    let round = from_here.len() + 1;
    let stretch = (round as f64).sqrt().round() as usize;
    [1, stretch, round - stretch, round - 1].map(|steps| from_here[steps - 1])
}

/// Where a node id stands on the circle, and what [`Links`] name it by.
fn place(node: &PublicKey) -> u64 {
    u64::from_be_bytes(node.as_bytes()[..8].try_into().expect("eight bytes"))
}

/// Has `peer` no better way to hear what is said in the room than from this
/// computer, `me`? It has one where a computer that both are `linked` with,
/// and that goes by this rule too, stands nearer to each of them on the circle
/// than they stand to each other.
///
/// Not everybody can be linked with everybody: many a router lets nobody in,
/// and those behind one have only the computers they can reach. Whatever links
/// there are, what one says gets to all who are joined by any of them. For of
/// the links that join two parts of the room, the one between the two that
/// stand nearest to each other is always kept, by both. In a room where all
/// are linked with all, only the next ones on the circle need each other.
fn needs(peer: &PublicKey, member: &MemberEntry, me: &PublicKey, linked: &std::collections::HashSet<u64>) -> bool {
    let Some(says) = &member.says else { return member.since.elapsed() < SAYS_WITHIN };
    let apart = |a: u64, b: u64| a.wrapping_sub(b).min(b.wrapping_sub(a));
    let (peer, me) = (place(peer), place(me));
    let nearer = |other: &u64| apart(*other, peer).max(apart(*other, me)) < apart(peer, me);
    !says.with.iter().any(|other| nearer(other) && linked.contains(other))
}

/// `peer` is one of the room's peers now, on the connection of `entry`, and
/// the neighbors are chosen with it among them.
fn link_peer(me: &PublicKey, room: &mut Room, peer: PublicKey, mut entry: MemberEntry) {
    // A second connection to a computer that is linked, as where each of the
    // two dials the other: it stays a neighbor, and is trusted as far as
    // before. It has what it was given, if it was linked only just now. After a
    // while it may be there anew instead, its first connection long dead, and
    // have missed what was sent on that.
    if let Some(before) = room.remote_peers.get_mut(&peer) {
        entry.in_mesh = before.in_mesh;
        entry.tier = entry.tier.max(before.tier);
        (entry.asked, entry.answered) = (before.asked, before.answered);
        entry.waits = before.waits.take();
        entry.has_ours = before.has_ours && before.since.elapsed() < NEW_FOR;
    }
    room.remote_peers.insert(peer, entry);
    room.candidates.remove(&peer);
    choose_neighbors(me, room);
}

/// With whom `room` is linked, in the order of their [`place`]s.
fn links_of(room: &Room) -> Vec<u64> {
    let mut with: Vec<u64> = room.remote_peers.keys().map(place).collect();
    with.sort_unstable();
    with
}

/// `peer` said with whom it is linked: the neighbors are chosen by that.
fn hear_links(me: &PublicKey, room: &mut Room, peer: PublicKey, mut links: Links) {
    let Some(member) = room.remote_peers.get_mut(&peer) else { return };
    // It starts anew with this computer, or has more of the room than it had.
    if !links.heard || links.copy > member.copy() {
        member.settled = false;
    }
    if !links.heard {
        member.told = None;
    }
    if member.says.as_ref().is_none_or(|before| before.n < links.n) {
        links.with.truncate(LINKS_HEARD);
        member.says = Some(links);
        choose_neighbors(me, room);
    }
}

/// What to tell `peer` of the room's links, `with` whom they are: all of them
/// by their [`place`], and the node ids of those that it was not told of yet.
///
/// That is how the computers of a room get to know each other: the one that
/// comes in hears whom the first computer it reaches is linked with, and those
/// hear of it at the same time, so that each side dials the other ([`meet`]).
/// No address goes with an id.
fn links_told(room: &mut Room, peer: &PublicKey, with: &[u64]) -> Option<RosterPayload> {
    let told = room.remote_peers.get(peer)?.told.as_ref().map(|(told, _)| told.clone()).unwrap_or_default();
    let new = room.remote_peers.keys().filter(|link| *link != peer && told.binary_search(&place(link)).is_err());
    let member = |link: &PublicKey| RosterMember { pubkey: link.to_string(), tier: TIER_INTRODUCED, relay_urls: vec![], direct_addrs: vec![] };
    let members = new.map(member).collect();
    let copy = room.copy();
    let links = room.remote_peers.get_mut(peer)?.tell(with.to_vec(), copy);
    Some(RosterPayload { members, links: Some(links) })
}

/// Say on `conn` which room it is for, and with whom this computer is linked
/// there: a `mesh-join`.
fn say_links(hub: &SharedHub, conn: iroh::endpoint::Connection, room_id: &str, links: RosterPayload) {
    let (hub, room_id) = (hub.clone(), room_id.to_string());
    let payload = serde_json::to_vec(&links).unwrap_or_default();
    tokio::spawn(async move { send_control(&hub, &conn, &room_id, "mesh-join", 0, payload).await });
}

/// The first frame on a connection this computer dialed, sent as soon as the
/// dial has landed ([`say_links`]). The computer at the other end knows the
/// room, and this one in it, from a frame alone. Until there is one it sends
/// no heartbeat, and over a link that gets no place in the neighbor set none
/// may go for long: that computer would be dropped as silent and be dialed
/// again at its next word in the room, over and over, with every page asking
/// the whole room for its state each time.
fn name_the_room(hub: &SharedHub, conn: &iroh::endpoint::Connection, room_id: &str) {
    let links = hub.rooms.lock().unwrap().get_mut(room_id).and_then(|room| {
        let with = links_of(room);
        links_told(room, &conn.remote_id(), &with)
    });
    say_links(hub, conn.clone(), room_id, links.unwrap_or_default());
}

/// What linked computers say to each other by themselves, looked after every
/// second, so that a computer that comes into a room and makes many links at
/// once does it for all of them in one go.
///
/// Where the links of a room have changed, every peer in it is told, so that
/// each knows whether it is needed ([`needs`]) and whom else to dial
/// ([`links_told`]). And what is due on a link is done ([`MemberEntry::due`]).
///
/// Each computer chooses its neighbors anew when the links change, for itself.
/// What is said in that moment may go past one of them, with every other
/// computer taking it for somebody else's neighbor. So once the links have
/// stood for a while, each asks one neighbor again, and from then on one after
/// the other every few minutes ([`Room::asks_one_again`]): whatever a computer
/// has missed, it does not lack it for good.
async fn tell_links_loop(hub: SharedHub) {
    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(1));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticker.tick().await;
        let (mut news, mut dues) = (Vec::new(), Vec::new());
        for (room_id, room) in hub.rooms.lock().unwrap().iter_mut() {
            let now = Some((links_of(room), room.copy()));
            let untold: Vec<PublicKey> = room.remote_peers.iter().filter(|(_, member)| member.told != now).map(|(peer, _)| *peer).collect();
            let (with, _) = now.unwrap_or_default();
            if !untold.is_empty() {
                room.links_changed = Some(std::time::Instant::now());
            }
            if room.asks_one_again() {
                ask_one_again(room);
            }
            for peer in untold {
                let conn = room.remote_peers[&peer].conn.clone();
                news.extend(links_told(room, &peer, &with).map(|links| (conn, room_id.clone(), links)));
            }
            dues.extend(due_now(room).into_iter().map(|(conn, due)| (conn, room_id.clone(), due)));
        }
        for (conn, room_id, links) in news {
            say_links(&hub, conn, &room_id, links);
        }
        for (conn, room_id, due) in dues {
            tokio::spawn(settle(hub.clone(), conn, room_id, due));
        }
    }
}

/// What is due on the links of `room` now ([`MemberEntry::due`]).
fn due_now(room: &mut Room) -> Vec<(iroh::endpoint::Connection, Due)> {
    let Some(we_have) = room.copy() else { return Vec::new() };
    let mut may_ask = room.may_ask();
    let mut dues = Vec::new();
    for member in room.remote_peers.values_mut() {
        let Some(due) = member.due(we_have, may_ask > 0) else { continue };
        may_ask -= usize::from(due == Due::Question);
        dues.push((member.conn.clone(), due));
    }
    dues
}

/// One of the room's neighbors is asked for what this computer lacks, at the
/// next turn: the one that was asked longest ago.
///
/// As long as the room is not here, those that say they have it come first.
/// Once it is, one that says it has not got it is left out, and an older
/// version comes last: it hands the question on to everybody, and each of them
/// answers.
fn ask_one_again(room: &mut Room) {
    let is_here = room.is_here;
    room.asked_one = std::time::Instant::now();
    room.links_changed.take_if(|at| at.elapsed() >= LINKS_STAND);
    let comes_last = |member: &MemberEntry| if is_here { member.says.is_none() } else { member.copy() != Some(true) };
    let has_nothing = |member: &MemberEntry| is_here && member.copy() == Some(false);
    let neighbors = room.remote_peers.values_mut().filter(|member| member.in_mesh && !has_nothing(member));
    if let Some(member) = neighbors.min_by_key(|member| (comes_last(member), member.asked)) {
        (member.settled, member.to_ask) = (false, true);
    }
}

/// Do what is `due` on a link of a room.
async fn settle(hub: SharedHub, conn: iroh::endpoint::Connection, room_id: String, due: Due) {
    let frame = match due {
        // A computer knows a frame again that it had before, so two questions
        // that ask the same differ by their time.
        Due::Question => {
            let Some(doc) = room_doc(&hub.rooms, &room_id, true) else { return };
            let Some(has) = off_runtime(move || doc.transact().state_vector().encode_v1()).await else { return };
            let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|at| at.as_millis() as u32).unwrap_or(0);
            sync_frame(&hub, &room_id, at, Step::Question, &has)
        }
        // A version that hands everything on to everybody does so once.
        Due::Room => {
            let Some(all) = room_diff(&hub.rooms, &room_id, StateVector::default(), true).await else { return };
            sync_frame(&hub, &room_id, 0, Step::Answer, &all)
        }
    };
    if let Ok(frame) = frame {
        send_framed(&conn, &frame).await;
    }
}

/// Whom a frame of one of the room's pages goes to. Its y-sync `step`, if it
/// is a sync frame, and whether it brought `news` to this computer's copy:
///
/// - **a question** goes to the neighbors, and to those that no page has asked
///   since they are linked ([`MemberEntry::to_ask`]). Where such a link has
///   only just come up, to those alone: a page asks when it hears of a link,
///   and the others were asked before. It goes to a few at a time
///   ([`ASKED_AT_ONCE`]), to each in turn, and to all of them only once the
///   room is here and everybody has answered who was asked: a page that asks
///   then waits still for an answer that will do ([`ask_the_pages`]). The node
///   itself asks those that are left out ([`MemberEntry::due`]).
///   Where this node's own answer does (`answered`), the page needs no other:
///   one that comes back to a room asks for it every two seconds for half a
///   minute, whatever it has of it (src/main.ts `backfillTick`). Then only
///   links that do not say what they have are asked, once, for the node does
///   not ask those by itself;
/// - **an answer** goes to the computers where another player's page than the
///   one that made it (`by`) waits for one, once ([`ask_the_pages`]);
/// - **a change** goes to the neighbors if it is news. A page sends all that
///   it has of the room with each question, and that is hardly ever news.
///
/// An answer that is news goes to the neighbors too, and so does anything
/// that is no sync frame.
fn page_frame_targets(room: &mut Room, by: &[u8], step: Option<Step>, news: bool, answered: bool) -> Vec<iroh::endpoint::Connection> {
    let new = |member: &MemberEntry| member.to_ask && member.since.elapsed() < NEW_FOR;
    let one_is_new = room.remote_peers.values().any(new);
    let mut may_ask = room.may_ask();
    let all = room.is_here && !one_is_new && may_ask == ASKED_AT_ONCE;
    let mut targets = Vec::new();
    // First come those that nobody here has asked yet, then the one that was
    // asked longest ago: it may be the last of them that has the room.
    let mut members: Vec<&mut MemberEntry> = room.remote_peers.values_mut().collect();
    members.sort_by_key(|member| member.asked);
    for member in members {
        let goes = match step {
            Some(Step::Question) if answered => member.to_ask && member.copy().is_none() && may_ask > 0 && !member.is_to_answer(),
            Some(Step::Question) if one_is_new && !new(member) => false,
            Some(Step::Question) => (member.in_mesh || member.to_ask) && (all || may_ask > 0 && !member.is_to_answer()),
            Some(Step::Answer) => member.waits_for(by) || news && member.in_mesh,
            Some(Step::Change) => news && member.in_mesh,
            None => member.in_mesh,
        };
        if !goes {
            continue;
        }
        if step == Some(Step::Question) {
            member.to_ask = false;
            member.ask();
            may_ask = may_ask.saturating_sub(1);
        }
        targets.push(member.conn.clone());
    }
    targets
}

/// Whom a frame is handed on to that came `from` one computer of the room and
/// was made at `origin`, `by` a player's page there if it has an author: the
/// neighbors but those two. A frame with something of the room's state in it
/// only if it brought `news` to this computer's copy. If it did not, they have
/// it: they were handed it when it was news, or got it with the answer to
/// their question.
///
/// What is in an answer was said some time ago, so of those that have the room
/// one that has not asked for it here yet need not be handed it either
/// ([`MemberEntry::has_ours`]). Whoever comes into a room gets all of it as
/// news, and would hand it to everybody there. An answer goes besides, if it
/// `does`, to those whose pages wait for one ([`does_one_that_waits`]).
///
/// A computer that no page has been to the room on is only on the way between
/// others. It asks and answers nobody, and hands everything on.
fn hand_on_to(room: &mut Room, from: &PublicKey, origin: &str, by: &[u8], step: Option<Step>, news: bool, does: bool) -> Vec<iroh::endpoint::Connection> {
    let all = !room.served || matches!(step, None | Some(Step::Question));
    if let Some(member) = room.remote_peers.get_mut(from).filter(|_| step == Some(Step::Answer)) {
        member.answered = true;
        // One that has answered without the room is asked again when it has it
        // ([`MemberEntry::due`]).
        member.to_ask |= !room.is_here;
    }
    let mut targets = Vec::new();
    for (peer, member) in &mut room.remote_peers {
        if peer == from || peer.to_string() == origin {
            continue;
        }
        let lacks_it = step == Some(Step::Change) || member.has_ours || member.copy() == Some(false);
        let waited = does && member.waits_for(by);
        if member.in_mesh && (all || news && lacks_it) || waited {
            targets.push(member.conn.clone());
        }
    }
    targets
}

/// 📇 `peer` is in the room too, as another computer of it said. It becomes a
/// graft candidate, trusted no further than one that was introduced, and is
/// dialed right away.
///
/// BOTH sides dial, whichever has the smaller id: a stateful IPv6 firewall
/// opens only for a flow the device itself started, so a one-sided dial is
/// dropped as unsolicited, and two firewalled computers never connect. Both
/// dialing opens both pinholes. iroh dedups the connection by node id and
/// `hub.dialing` single-flights each side, so that is bounded, not a storm.
///
/// SECURITY (review HIGH): by NODE ID ONLY, with EMPTY address hints: iroh
/// resolves the real route via the sovereign Mainline DHT + mDNS. Whoever
/// names a computer here could otherwise aim our QUIC handshake at an
/// arbitrary IP (reflection/amplification). A [`Candidate`] has no address
/// either, so neither do the graft's dial and what the book of calls has of it.
/// The browser-supplied roster (M4 member hints on the WT lane) still carries
/// addrs: that path is our own machine, not a third party.
fn meet(hub: &SharedHub, iroh_ep: &IrohEndpoint, room_id: &str, peer: PublicKey) {
    if peer == iroh_ep.id() {
        return;
    }
    {
        let mut rooms = hub.rooms.lock().unwrap();
        let Some(room) = rooms.get_mut(room_id).filter(|room| !room.remote_peers.contains_key(&peer)) else { return };
        if !room.candidates.contains_key(&peer) {
            insert_candidate_bounded(room, peer, Candidate { tier: TIER_INTRODUCED, cooldown_until: None });
        }
    }
    {
        let mut dialing = hub.dialing.lock().unwrap();
        if dialing.len() >= MEET_MOST || !dialing.insert(peer) {
            return;
        }
    }
    println!("📇 Peer {peer} is in the room too: mesh-upgrade dial");
    let (hub, iroh_ep, room_id) = (hub.clone(), iroh_ep.clone(), room_id.to_string());
    tokio::spawn(async move {
        dial_peer_with_retry(hub, iroh_ep, room_id, peer, peer.to_string(), vec![], vec![], TIER_INTRODUCED, None).await;
    });
}

fn msg_id_hex(id: &MsgId) -> String {
    hex::encode(id)
}
fn parse_msg_id(s: &str) -> Option<MsgId> {
    hex::decode(s).ok()?.as_slice().try_into().ok()
}

/// Build a node-signed control envelope: author = this node's iroh pubkey, sig
/// over the same canonical bytes the browser + Slice-2 verifier use. A receiver
/// runs `control_should_admit` → sig-Valid, so a forged roster can't be admitted.
fn node_signed_control(hub: &SharedHub, room: &str, kind: &str, seq: u32, payload: Vec<u8>) -> SsfEnvelope {
    let author = hub.secret_key.public().as_bytes().to_vec();
    let canonical = canonical_sign_bytes(1, room, kind, seq, &payload);
    let sig = hub.secret_key.sign(&canonical);
    let sig_b64 = base64::Engine::encode(&base64::prelude::BASE64_STANDARD, sig.to_bytes());
    SsfEnvelope {
        v: 1,
        room: room.to_string(),
        kind: kind.to_string(),
        seq,
        author,
        payload,
        sig: Some(sig_b64),
        iroh_node_id: Some(hub.secret_key.public().to_string()),
        iroh_relay_urls: None,
        iroh_direct_addrs: None,
        trust_tier: None,
        iroh_member_hints: None,
        node_proof: None,
    }
}

/// Send raw framed bytes ([len:u32 LE][bytes]) on a fresh bi-stream, with the
/// finish() the host→joiner fix requires (a dropped stream RESETs and the frame
/// is silently lost). Returns whether the whole frame was written and finished;
/// callers that must retry a lost frame (#231 P6a's contact card) look at it,
/// the fire-and-forget senders ignore it as before.
async fn send_framed(conn: &iroh::endpoint::Connection, bytes: &[u8]) -> bool {
    let Ok((mut send_stream, _recv)) = conn.open_bi().await else { return false };
    let l = (bytes.len() as u32).to_le_bytes();
    if send_stream.write_all(&l).await.is_err() || send_stream.write_all(bytes).await.is_err() {
        return false;
    }
    send_stream.finish().is_ok()
}

/// Build + node-sign a control envelope and send it on `conn`. True when the
/// frame went out whole.
async fn send_control(
    hub: &SharedHub,
    conn: &iroh::endpoint::Connection,
    room: &str,
    kind: &str,
    seq: u32,
    payload: Vec<u8>,
) -> bool {
    let env = node_signed_control(hub, room, kind, seq, payload);
    match serde_json::to_vec(&env) {
        Ok(bytes) => send_framed(conn, &bytes).await,
        Err(_) => false,
    }
}

/// M5.4: cap ids served per IWANT so one request can't drain the whole retained
/// store (a compromised admitted neighbor is the residual risk; the deduped flood
/// stays correct regardless — lazy-pull is an efficiency layer).
const IWANT_MAX_SERVE: usize = 64;

/// M5.0 dispatch for an ADMITTED (sig-Valid) control envelope. Locks are taken
/// briefly and DROPPED before any `.await` (send) — the classic lock-across-await
/// deadlock is the sharpest hazard on these new paths.
async fn dispatch_control(hub: &SharedHub, iroh_ep: &IrohEndpoint, room_id: &str, remote_id: PublicKey, env: &SsfEnvelope) {
    match env.kind.as_str() {
        // M5.3 candidate learning. A roster/px/join member is only a HINT: it is
        // recorded as a graft candidate (tier capped at introduced — a claim can't
        // mint direct trust).
        "roster" | "px" | "mesh-join" => {
            if let Ok(p) = serde_json::from_slice::<RosterPayload>(&env.payload) {
                // Whom a computer is linked with it says itself, like a graft or a
                // prune. Those it names are in the room now, and are dialed.
                let direct = env.author.as_slice() == remote_id.as_bytes();
                let mut linked = Vec::new();
                if let Some(room) = hub.rooms.lock().unwrap().get_mut(room_id) {
                    if let Some(links) = p.links.filter(|_| direct) {
                        hear_links(&hub.secret_key.public(), room, remote_id, links);
                    }
                    for m in p.members {
                        if let Ok(k) = m.pubkey.parse::<PublicKey>() {
                            if k != hub.secret_key.public() && !room.remote_peers.contains_key(&k) {
                                insert_candidate_bounded(room, k, Candidate { tier: m.tier.min(TIER_INTRODUCED), cooldown_until: None });
                                linked.push(k);
                            }
                        }
                    }
                }
                for peer in linked.into_iter().filter(|_| direct) {
                    meet(hub, iroh_ep, room_id, peer);
                }
            }
        }
        // #231 P6a: a peer's CONTACT CARD — its own, signed by its own key. The
        // envelope author must be the connection peer (as for graft/prune:
        // nobody hands out somebody else's card) and the card must name that
        // same peer. Filed in the address book under this room; never relayed,
        // never forwarded to the tabs (control kinds stop here).
        #[cfg(feature = "chia-read")]
        "contact" => {
            // Filed only where the room's cards are used (`may_use_cards`): a room
            // this process holds a live private cap for, or a private pass's word
            // on one whose posture is not yet known — never a public or bundled
            // room, not one restored from disk before the browser is back, and
            // not a room we hold no cap for at all (the first
            // envelope on a connection picks the room, so a peer can name any).
            // Without that, any visitor of a public room could file self-signed
            // identities until MAX_PEERS evicted the contacts that matter. Judged
            // before the signature, so a flood costs no verification; a card
            // dropped here comes again with the peer's next connection.
            let admitted = hub.chia_rooms.lock().unwrap().get(room_id).is_some_and(|cap| cap.may_use_cards());
            if env.author.as_slice() != remote_id.as_bytes() {
                eprintln!("🔒 CONTACT-DROP: card envelope not authored by the connection peer {remote_id}");
            } else if !admitted {
                eprintln!("🔒 CONTACT-DROP: card from {remote_id} in room {room_id}, which has no live private cap here");
            } else if let Ok(card) = serde_json::from_slice::<chia_contact::ContactCard>(&env.payload) {
                match chia_contact::verify_card(&card, chia_resolve::unix_now()) {
                    Ok(verified) if verified.node_id == remote_id => {
                        let changed = {
                            let mut book = hub.peers.lock().unwrap();
                            let changed = book.record_card(&verified, room_id);
                            // The card came over a live connection from this very
                            // peer: contact in itself, so the hold failures counted
                            // against it are forgiven — they would otherwise prune a
                            // peer we are talking to, a week after its card.
                            book.note_ok(&remote_id.to_string(), chia_resolve::unix_now());
                            if let Err(e) = book.save(std::path::Path::new(chia_contact::PEERS_FILE)) {
                                eprintln!("⛓️ ChiaHub contact: could not save {}: {e}", chia_contact::PEERS_FILE);
                            }
                            changed
                        };
                        if changed {
                            println!(
                                "📇 contact card from {} filed for room {room_id} — {}",
                                remote_id.to_string().chars().take(16).collect::<String>(),
                                chia_rooms::card_filed_words(chia_strict::strict(), false)
                            );
                        }
                    }
                    Ok(_) => eprintln!("🔒 CONTACT-DROP: card from {remote_id} names another node"),
                    Err(e) => eprintln!("🔒 CONTACT-DROP from {remote_id}: {e}"),
                }
            } else {
                eprintln!("🔒 CONTACT-DROP: malformed card from {remote_id}");
            }
        }
        // M5.3 link-state: graft/prune are about THIS direct link, so require the
        // signer to be the connection peer (a relay can't toggle someone else's
        // membership). Local in_mesh is authoritative for who WE eager-forward to.
        "graft" | "prune" => {
            if env.author.as_slice() == remote_id.as_bytes() {
                let want = env.kind == "graft";
                let mut rooms = hub.rooms.lock().unwrap();
                if let Some(room) = rooms.get_mut(room_id) {
                    if let Some(m) = room.remote_peers.get_mut(&remote_id) {
                        m.in_mesh = want;
                    }
                }
            }
        }
        // M5.4 lazy-pull. IHAVE → reply IWANT for ids we lack; IWANT → serve the
        // retained envelopes. Collect under the lock, send after dropping it.
        // Gated OFF by default (review MEDIUM): with the sender opt-in, the
        // RESPONDER must be gated too or an admitted peer could still drive
        // unbounded IWANT serves (pull-amplification) against a default node.
        "ihave" if lazypull_enabled() => {
            let want: Vec<String> = {
                let rooms = hub.rooms.lock().unwrap();
                match rooms.get(room_id) {
                    Some(room) => serde_json::from_slice::<IdsPayload>(&env.payload)
                        .map(|p| {
                            p.ids
                                .into_iter()
                                .filter(|hex| {
                                    parse_msg_id(hex)
                                        .map(|id| room.retained.get(&id).is_none())
                                        .unwrap_or(false)
                                })
                                .collect()
                        })
                        .unwrap_or_default(),
                    None => return,
                }
            };
            if want.is_empty() {
                return;
            }
            let conn = {
                let rooms = hub.rooms.lock().unwrap();
                rooms.get(room_id).and_then(|r| r.remote_peers.get(&remote_id)).map(|m| m.conn.clone())
            };
            if let Some(conn) = conn {
                let payload = serde_json::to_vec(&IdsPayload { ids: want }).unwrap_or_default();
                send_control(hub, &conn, room_id, "iwant", 0, payload).await;
            }
        }
        "iwant" if lazypull_enabled() => {
            let (conn, bodies): (Option<iroh::endpoint::Connection>, Vec<Vec<u8>>) = {
                let rooms = hub.rooms.lock().unwrap();
                match rooms.get(room_id) {
                    Some(room) => {
                        let conn = room.remote_peers.get(&remote_id).map(|m| m.conn.clone());
                        let bodies = serde_json::from_slice::<IdsPayload>(&env.payload)
                            .map(|p| {
                                p.ids
                                    .iter()
                                    .take(IWANT_MAX_SERVE)
                                    .filter_map(|hex| parse_msg_id(hex).and_then(|id| room.retained.get(&id)))
                                    .collect()
                            })
                            .unwrap_or_default();
                        (conn, bodies)
                    }
                    None => return,
                }
            };
            if let Some(conn) = conn {
                for body in bodies {
                    send_framed(&conn, &body).await;
                }
            }
        }
        // 📌 #315 board bundles. Only ever between the two ends of a link: a
        // relayed copy (an older node forwards kinds it doesn't know) is
        // dropped, never answered, so nobody can aim our serves elsewhere.
        #[cfg(feature = "chia-read")]
        "bb-have" | "bb-want" | "bb" if board_bundles::enabled() => {
            if env.author.as_slice() == remote_id.as_bytes() {
                board_control(hub, room_id, remote_id, env).await;
            }
        }
        _ => {}
    }
}

/// 📌 #315: the rooms this node holds a key for, grouped by key: rooms can
/// share one (a legacy pass takes the home room's, #336 review), and so
/// their tags. Sorted, so a log names the same room each time.
#[cfg(feature = "chia-read")]
fn board_rooms_by_key(hub: &SharedHub) -> Vec<([u8; 32], Vec<String>)> {
    let mut by_key: HashMap<[u8; 32], Vec<String>> = HashMap::new();
    for (room, cap) in hub.chia_rooms.lock().unwrap().iter() {
        by_key.entry(cap.room_key).or_default().push(room.clone());
    }
    let mut out: Vec<([u8; 32], Vec<String>)> = by_key.into_iter().collect();
    for (_, rooms) in out.iter_mut() {
        rooms.sort();
    }
    out.sort_by(|a, b| a.1.cmp(&b.1));
    out
}

/// 📌 #315: every tag this node can read (each key it holds, over the TTL's
/// days), and the key and rooms it opens as.
#[cfg(feature = "chia-read")]
fn board_tag_index(hub: &SharedHub, now: u64) -> HashMap<board_bundles::Tag, ([u8; 32], Vec<String>)> {
    let mut index = HashMap::new();
    for (key, rooms) in board_rooms_by_key(hub) {
        for tag in board_bundles::read_tags(&key, now) {
            index.insert(tag, (key, rooms.clone()));
        }
    }
    index
}

/// 📌 #315: one board-bundle control envelope from the connection's own peer.
#[cfg(feature = "chia-read")]
async fn board_control(hub: &SharedHub, room_id: &str, remote_id: PublicKey, env: &SsfEnvelope) {
    let now = chia_resolve::unix_now();
    let peer = remote_id.to_string();
    let conn = || {
        let rooms = hub.rooms.lock().unwrap();
        rooms.get(room_id).and_then(|r| r.remote_peers.get(&remote_id)).map(|m| m.conn.clone())
    };
    match env.kind.as_str() {
        // What the peer carries: ask for what we lack and would keep.
        "bb-have" => {
            let Ok(p) = serde_json::from_slice::<board_bundles::HavePayload>(&env.payload) else { return };
            let offered = board_bundles::parse_have(&p);
            let protected: std::collections::HashSet<board_bundles::Tag> = board_tag_index(hub, now).into_keys().collect();
            let want = {
                let mut lane = hub.board_bundles.lock().unwrap();
                lane.note_offered(&peer, &offered);
                lane.store.wanted(&offered, &protected, now)
            };
            if want.is_empty() {
                return;
            }
            if let Some(c) = conn() {
                let payload = board_bundles::WantPayload { ids: want.iter().map(hex::encode).collect() };
                send_control(hub, &c, room_id, "bb-want", 0, serde_json::to_vec(&payload).unwrap_or_default()).await;
            }
        }
        // What the peer asks for: serve it, within its window.
        "bb-want" => {
            let Ok(p) = serde_json::from_slice::<board_bundles::WantPayload>(&env.payload) else { return };
            let ids = board_bundles::parse_want(&p);
            let bundles = hub.board_bundles.lock().unwrap().serve(&peer, &ids, now);
            if bundles.is_empty() {
                return;
            }
            if let Some(c) = conn() {
                for b in bundles {
                    send_control(hub, &c, room_id, "bb", 0, b.to_bytes()).await;
                }
            }
        }
        // A bundle. Under a tag we can read, it must open as that room's.
        "bb" => {
            let Some(b) = board_bundles::Bundle::from_bytes(&env.payload) else {
                eprintln!("📌 BOARD-DROP: malformed bundle from {remote_id}");
                return;
            };
            // Charged before any work on it, so a bundle that won't open
            // costs its sender too (#332 review).
            if !hub.board_bundles.lock().unwrap().charge_peer(&peer, now) {
                eprintln!("📌 BOARD-DROP: bundle from {remote_id}: the peer is over its budget");
                return;
            }
            let index = board_tag_index(hub, now);
            // The room it opens as, under a tag we can read.
            let ours = match index.get(&b.tag) {
                Some((key, rooms)) => match rooms.iter().find(|room| board_bundles::open_bundle(key, room, &b).is_some()) {
                    Some(room) => Some(room.clone()),
                    None => {
                        eprintln!(
                            "📌 BOARD-DROP: a bundle from {remote_id} under room {}'s tag doesn't open as that room's",
                            rooms.join(", ")
                        );
                        return;
                    }
                },
                None => None,
            };
            let protected = index.into_keys().collect();
            let verdict = hub.board_bundles.lock().unwrap().admit_charged(&peer, b, now, &protected);
            match verdict {
                board_bundles::Admit::New => {
                    if let Some(room) = ours {
                        println!("📌 board bundle for room {room} from {}", peer.chars().take(16).collect::<String>());
                        board_bundles::nudge();
                    }
                }
                board_bundles::Admit::Known => {}
                board_bundles::Admit::Refused(why) => eprintln!("📌 BOARD-DROP: bundle from {remote_id}: {why}"),
            }
        }
        _ => {}
    }
}

/// 📌 #315: the board-bundle loop. Every minute, or soon after a nudge (a new
/// room key, a new bundle for one of our rooms), never twice in two seconds.
#[cfg(feature = "chia-read")]
async fn board_bundle_loop(hub: SharedHub) {
    let min_gap = std::time::Duration::from_secs(2);
    // The first pass waits for the browser's caps (or a nudge).
    let mut wait = std::time::Duration::from_secs(15);
    let mut last: Option<std::time::Instant> = None;
    loop {
        tokio::select! {
            _ = tokio::time::sleep(wait) => {}
            _ = board_bundles::NUDGE.notified() => {}
        }
        wait = std::time::Duration::from_secs(board_bundles::TICK_SECS);
        if let Some(since) = last.map(|t| t.elapsed()) {
            if since < min_gap {
                tokio::time::sleep(min_gap - since).await;
            }
        }
        last = Some(std::time::Instant::now());
        board_bundle_tick(&hub).await;
    }
}

/// 📌 #315: one pass: expire, publish what changed, advertise, feed the tabs.
#[cfg(feature = "chia-read")]
async fn board_bundle_tick(hub: &SharedHub) {
    use board_bundles::{BoardPlain, Tag};
    let now = chia_resolve::unix_now();
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(now * 1000);
    let self_id = hub.secret_key.public().to_string();
    let caps: Vec<(String, [u8; 32])> =
        hub.chia_rooms.lock().unwrap().iter().map(|(room, cap)| (room.clone(), cap.room_key)).collect();
    let rooms_by_key = board_rooms_by_key(hub);
    let protected: std::collections::HashSet<Tag> =
        caps.iter().flat_map(|(_, key)| board_bundles::read_tags(key, now)).collect();

    // Under the rooms lock: each served room's doc (a handle, read below),
    // one link per connected peer (any room), and the rooms' loopback tabs.
    let (docs, peers, tabs) = {
        let rooms = hub.rooms.lock().unwrap();
        let docs: Vec<(String, [u8; 32], Doc)> = caps
            .iter()
            .filter_map(|(room, key)| {
                let r = rooms.get(room)?;
                r.served.then(|| (room.clone(), *key, r.doc.clone()))
            })
            .collect();
        let mut peers: HashMap<PublicKey, (String, iroh::endpoint::Connection)> = HashMap::new();
        for (room_id, r) in rooms.iter() {
            for (k, m) in r.remote_peers.iter() {
                peers.entry(*k).or_insert_with(|| (room_id.clone(), m.conn.clone()));
            }
        }
        let tabs: HashMap<String, Vec<u8>> = caps
            .iter()
            .filter_map(|(room, _)| {
                let r = rooms.get(room)?;
                let mut addrs: Vec<String> = r
                    .local_connections
                    .keys()
                    .filter(|a| chia_rooms::cap_source_is_local(a))
                    .map(|a| a.to_string())
                    .collect();
                if addrs.is_empty() {
                    return None;
                }
                addrs.sort();
                Some((room.clone(), addrs.join("|").into_bytes()))
            })
            .collect();
        (docs, peers, tabs)
    };
    // Each board as our copy holds it, with the rooms lock let go and off the
    // runtime's threads: a doc's transaction (the house's pass) can hold one
    // a while, and its CLEARs' signatures are checked here.
    let contents: Vec<(String, [u8; 32], board_bundles::BoardContent)> = off_runtime(move || {
        docs.into_iter()
            .map(|(room, key, doc)| {
                let content = board_bundles::board_from_doc(&doc, &room, now_ms);
                (room, key, content)
            })
            .collect()
    })
    .await
    .unwrap_or_default();

    // Publish: a room's bundle goes out when its board changed, the day
    // turned, or six hours passed.
    {
        let mut lane = hub.board_bundles.lock().unwrap();
        lane.store.expire(now);
        // Junk carried under a room's tag before this node had its key goes
        // now, before our own bundle needs the room under that tag.
        for (key, rooms) in &rooms_by_key {
            let gone = lane.evict_unreadable(rooms, key, now);
            if gone > 0 {
                eprintln!("📌 dropped {gone} bundle(s) under room {}'s tags that don't open as its own", rooms.join(", "));
            }
        }
        for (room, key, content) in contents {
            if !lane.publish_due(&room, &content, now) {
                continue;
            }
            let at = lane.next_stamp(&room, now);
            let plain = BoardPlain {
                v: 1,
                room: room.clone(),
                publisher: self_id.clone(),
                at,
                notes: content.notes.clone(),
                down: content.down.clone(),
            };
            // Published only once the store keeps it (#332 review): a bundle
            // the store refuses (its tag full of bundles stamped ahead of
            // ours) or one that can't be sealed stays due for the next tick.
            match board_bundles::seal_fitting(&key, plain, &hub.secret_key) {
                Some(b) => match lane.store.admit(b, now, &protected) {
                    board_bundles::Admit::Refused(why) => {
                        eprintln!("📌 board bundle for room {room} not kept ({why}); trying again next tick");
                    }
                    _ => {
                        println!(
                            "📌 board bundle sealed for room {room}: {} note(s), {} take-down(s)",
                            content.notes.len(),
                            content.down.len()
                        );
                        lane.note_published(&room, &content, at);
                    }
                },
                None => eprintln!("📌 board bundle for room {room} could not be sealed; trying again next tick"),
            }
        }
    }

    // Advertise to every connected peer what it hasn't heard of yet.
    let connected: std::collections::HashSet<String> = peers.keys().map(|k| k.to_string()).collect();
    let adverts: Vec<(String, iroh::endpoint::Connection, Vec<u8>)> = {
        let mut lane = hub.board_bundles.lock().unwrap();
        lane.retain_peers(&connected);
        peers
            .into_iter()
            .filter_map(|(k, (room, conn))| {
                let items = lane.advert_for(&k.to_string(), now);
                (!items.is_empty())
                    .then(|| (room, conn, serde_json::to_vec(&board_bundles::have_payload(&items)).unwrap_or_default()))
            })
            .collect()
    };
    for (room, conn, payload) in adverts {
        let hub = hub.clone();
        tokio::spawn(async move {
            send_control(&hub, &conn, &room, "bb-have", 0, payload).await;
        });
    }

    // Our rooms' tabs: what other publishers sealed, when it changed.
    for (room, key) in &caps {
        let Some(fp) = tabs.get(room) else { continue };
        let view = hub.board_bundles.lock().unwrap().tab_view(room, key, &self_id, fp, now);
        if let Some(view) = view {
            let body = serde_json::json!({ "room": room, "notes": view.notes, "down": view.down });
            broadcast_loopback_envelope(hub, room, "board", body.to_string().into_bytes()).await;
        }
    }
}

/// 📞 The turn of `room` among those that a computer is lacked in: first those
/// that the player waits for (`awaited`), and then the one that they came into
/// last, by the rooms' keys (`caps`).
#[cfg(feature = "chia-read")]
fn turn_of(room: &str, awaited: &[String], caps: &HashMap<String, chia_rooms::ChiaRoomCap>) -> (bool, std::cmp::Reverse<u64>) {
    let entered = caps.get(room).map_or(0, |cap| cap.entered());
    (!awaited.iter().any(|waited| waited == room), std::cmp::Reverse(entered))
}

/// M5.1 + M5.3 + M5.4: the node's periodic mesh maintenance — its first-ever
/// liveness. Every `HEARTBEAT_INTERVAL_SECS` it: prunes peers silent past the
/// miss window; chooses the bounded neighbor set anew and grafts where it is
/// under D_LOW; heartbeats + IHAVE-adverts to
/// neighbors. All room mutation happens under the lock; every send/dial runs
/// AFTER the guard is dropped (no lock across await).
///
/// 📞 And it calls whoever answered the last time (calls.rs `answers`) in every
/// room where a page wants them and they are not linked ([`Room::lacks`]): once
/// when a link is lost, and once the computer is linked in one room for the
/// others too, one at each beat ([`turn_of`]). A page whose room stands still
/// names nobody, for hours at times, and it is not told that a link is lost.
async fn mesh_maintenance_loop(hub: SharedHub, iroh_ep: IrohEndpoint) {
    let mut ticker = tokio::time::interval(std::time::Duration::from_secs(HEARTBEAT_INTERVAL_SECS));
    let stale = std::time::Duration::from_secs(HEARTBEAT_INTERVAL_SECS * HEARTBEAT_MISS as u64);

    struct RoomWork {
        room: String,
        /// ALL connected peers — heartbeated for liveness so a connected-but-not-
        /// in-mesh peer isn't falsely pruned (liveness ≠ mesh membership).
        heartbeat_conns: Vec<iroh::endpoint::Connection>,
        /// in_mesh neighbors only — the bounded set that gets IHAVE adverts.
        neighbors: Vec<iroh::endpoint::Connection>,
        ihave_ids: Vec<MsgId>,
        /// 📞 Whom a page wants in the room, who is not linked there and answered
        /// the last time.
        again: Vec<(PublicKey, calls::How)>,
        graft: Vec<(PublicKey, u8)>,
        /// #231 P6a: connected peers that have not had our contact card yet.
        #[cfg(feature = "chia-read")]
        cards: Vec<(PublicKey, iroh::endpoint::Connection)>,
    }

    loop {
        ticker.tick().await;
        let mut work: Vec<RoomWork> = Vec::new();
        // #231 P6a: the rooms whose connected peers get our contact card — those
        // KNOWN private (never a bundled or PUBLIC room, N8). Snapshotted before
        // the rooms lock so the two locks are never nested.
        #[cfg(feature = "chia-read")]
        let sharing: std::collections::HashSet<String> = if chia_contact::share_card_enabled() && hub.contact_key_durable {
            hub.chia_rooms
                .lock()
                .unwrap()
                .iter()
                .filter(|(_, cap)| cap.may_share_card())
                .map(|(room, _)| room.clone())
                .collect()
        } else {
            std::collections::HashSet::new()
        };
        // 📞 The rooms the player waits for, by the one rule that says so
        // (`knock_awaited`). It is asked before the rooms' lock, as above:
        // the rule takes that lock itself.
        #[cfg(feature = "chia-read")]
        let awaited_rooms: Vec<String> = {
            let rooms: Vec<String> = hub.rooms.lock().unwrap().keys().cloned().collect();
            rooms.into_iter().filter(|room| knock_awaited(&hub, room)).collect()
        };
        {
            let now = std::time::Instant::now();
            let mut rooms = hub.rooms.lock().unwrap();
            for (room_id, room) in rooms.iter_mut() {
                // 📞 Before the prune: whoever falls silent now is called at the
                // next beat, unless they are heard by then on the link they have.
                let called = |peer: &PublicKey| hub.calls.answers(peer) && room.short_links.allow_a_call(peer, now);
                let again: Vec<(PublicKey, calls::How)> = room.lacks().into_iter().filter(|(peer, _)| called(peer)).map(|(peer, how)| (peer, how.clone())).collect();
                // M5.1 prune silent peers (drops the Connection → stops doomed sends).
                let dead: Vec<PublicKey> = room
                    .remote_peers
                    .iter()
                    .filter(|(_, m)| now.duration_since(m.last_seen) > stale)
                    .map(|(k, _)| *k)
                    .collect();
                for k in &dead {
                    if let Some(member) = room.remote_peers.remove(k).filter(|_| room.wants(k)) {
                        room.short_links.lost(*k, now.duration_since(member.since), now);
                    }
                    println!("💀 PRUNE peer {} (silent > {}s) in room {}", k, stale.as_secs(), room_id);
                    // 📞 It is called as before for a while (calls.rs).
                    hub.calls.lost(*k, now);
                }

                // M5.3: without those, others may be neighbors.
                choose_neighbors(&iroh_ep.id(), room);
                let neighbors_now = room.remote_peers.values().filter(|m| m.in_mesh).count();
                // Graft: still under D_LOW → dial trust-ranked candidates that are
                // NOT in dial cooldown (review LOW: a permanently-unreachable member
                // gossip keeps re-introducing must not be re-dialed every cycle).
                let mut graft = Vec::new();
                if neighbors_now < D_LOW {
                    let mut cands: Vec<(PublicKey, Candidate)> = room
                        .candidates
                        .iter()
                        .filter(|(_, c)| c.cooldown_until.map(|t| now >= t).unwrap_or(true))
                        .map(|(k, c)| (*k, c.clone()))
                        .collect();
                    cands.sort_by_key(|(_, c)| std::cmp::Reverse(c.tier));
                    // 📞 Only those that a call pays for, by the rule a page's
                    // naming goes by (calls.rs): one that nobody answered for
                    // is looked for on the DHT instead, and takes nobody's
                    // turn here.
                    #[cfg(feature = "chia-read")]
                    let awaited = awaited_rooms.contains(room_id);
                    #[cfg(not(feature = "chia-read"))]
                    let awaited = false;
                    let mut wanted = D_LOW - neighbors_now;
                    for (k, c) in cands {
                        if wanted == 0 {
                            break;
                        }
                        let how = || calls::How { room: room_id.clone(), tier: c.tier, ..calls::How::default() };
                        if hub.calls.ask(k, now, awaited, how).is_none() {
                            continue;
                        }
                        wanted -= 1;
                        if let Some(entry) = room.candidates.get_mut(&k) {
                            entry.cooldown_until = Some(now + GRAFT_COOLDOWN);
                        }
                        graft.push((k, c.tier));
                    }
                }

                // #231 P6a: our card goes to every connected peer of a private room
                // that has not had it yet; the entry is marked only once the send
                // succeeded (below), so a frame lost to a stream error is retried
                // next tick. This loop is the only sender, one tick at a time.
                #[cfg(feature = "chia-read")]
                let cards: Vec<(PublicKey, iroh::endpoint::Connection)> = if sharing.contains(room_id) {
                    room.remote_peers
                        .iter()
                        .filter(|(_, m)| !m.card_sent)
                        .map(|(k, m)| (*k, m.conn.clone()))
                        .collect()
                } else {
                    Vec::new()
                };
                let heartbeat_conns: Vec<iroh::endpoint::Connection> =
                    room.remote_peers.values().map(|m| m.conn.clone()).collect();
                let neighbors: Vec<iroh::endpoint::Connection> =
                    room.remote_peers.values().filter(|m| m.in_mesh).map(|m| m.conn.clone()).collect();
                let ihave_ids = room.retained.recent_ids(32);
                if mesh_debug_enabled() {
                    let ids: Vec<String> = room
                        .remote_peers
                        .keys()
                        .map(|k| k.to_string().chars().take(4).collect::<String>())
                        .collect();
                    let in_mesh_n = room.remote_peers.values().filter(|m| m.in_mesh).count();
                    println!(
                        "🕸️ MESH room={} peers=[{}] in_mesh={} candidates={}",
                        room_id,
                        ids.join(","),
                        in_mesh_n,
                        room.candidates.len(),
                    );
                }
                work.push(RoomWork {
                    room: room_id.clone(),
                    heartbeat_conns,
                    neighbors,
                    ihave_ids,
                    again,
                    graft,
                    #[cfg(feature = "chia-read")]
                    cards,
                });
            }
        }

        // 📞 A computer that is lacked in several rooms is called for one at a
        // time.
        #[cfg(feature = "chia-read")]
        {
            let caps = hub.chia_rooms.lock().unwrap();
            work.sort_by_key(|w| turn_of(&w.room, &awaited_rooms, &caps));
        }

        // Off-lock: heartbeats (datagram), IHAVE adverts (control), graft dials.
        #[cfg(feature = "chia-read")]
        let cards_started = std::time::Instant::now();
        for w in work {
            for conn in &w.heartbeat_conns {
                let _ = conn.send_datagram(HEARTBEAT_MAGIC.to_vec().into());
            }
            // #231 P6a: the contact card, node-signed like every control frame.
            // Only a peer whose frame went out whole, on the connection it still
            // holds, is marked as having it.
            #[cfg(feature = "chia-read")]
            if !w.cards.is_empty() {
                let card = chia_contact::make_card(&hub.secret_key, &hub.contact_key, chia_resolve::unix_now());
                if let Ok(payload) = serde_json::to_vec(&card) {
                    let mut delivered: Vec<(PublicKey, usize)> = Vec::new();
                    for (peer, conn) in &w.cards {
                        // The tick's card budget: `remote_peers` is not capped (only
                        // the mesh neighbors are) and a stalled send costs a whole
                        // `CARD_SEND_TIMEOUT`, so a room full of stalled connections
                        // must not keep every other room's heartbeats and prunes
                        // waiting. Unsent peers stay unmarked and get the card next tick.
                        if cards_started.elapsed() >= CARD_BATCH_BUDGET {
                            println!("📇 room {}: this tick's card budget is spent — the remaining contact cards go next tick", w.room);
                            break;
                        }
                        // Posture and ONE send under the gate: a cap turning this
                        // room public waits at most for the send in flight (bounded
                        // by `CARD_SEND_TIMEOUT`), lands between two sends, and the
                        // next check sees it — so no card authorized by a posture
                        // since replaced can leave, and the browser's caps never
                        // wait for a whole batch.
                        let sent = {
                            let _gate = hub.card_gate.lock().await;
                            let still_sharing =
                                hub.chia_rooms.lock().unwrap().get(&w.room).is_some_and(|cap| cap.may_share_card());
                            if !still_sharing {
                                println!("📇 room {} is no longer private — the remaining contact cards are not sent", w.room);
                                break;
                            }
                            tokio::time::timeout(
                                CARD_SEND_TIMEOUT,
                                send_control(&hub, conn, &w.room, "contact", 0, payload.clone()),
                            )
                            .await
                            .unwrap_or(false)
                        };
                        if sent {
                            delivered.push((*peer, conn.stable_id()));
                        } else {
                            eprintln!("📇 contact card to {peer} in room {} did not go out — retrying next tick", w.room);
                        }
                    }
                    if !delivered.is_empty() {
                        let mut rooms = hub.rooms.lock().unwrap();
                        if let Some(room) = rooms.get_mut(&w.room) {
                            for (peer, sent_on) in &delivered {
                                // The card went out on THAT connection. A peer that
                                // reconnected meanwhile holds a new entry (a new
                                // connection) that never saw it: left unmarked, it
                                // gets the card next tick.
                                if let Some(m) =
                                    room.remote_peers.get_mut(peer).filter(|m| m.conn.stable_id() == *sent_on)
                                {
                                    m.card_sent = true;
                                }
                            }
                        }
                        println!("📇 contact card sent to {} peer(s) in room {}", delivered.len(), w.room);
                    }
                }
            }
            // M5.4 lazy-pull adverts are OPT-IN (SSF_MESH_LAZYPULL=1). The deduped
            // TTL flood already converges state correctly on its own (the plan's
            // §5 confirms lazy-pull is an efficiency layer, not a correctness one);
            // shipping the pull sender OFF by default keeps the release to the
            // paths the two-machine test can actually exercise, while the retain
            // store + ihave/iwant handlers stay wired so flipping the flag Just Works.
            if lazypull_enabled() && !w.ihave_ids.is_empty() {
                let ids: Vec<String> = w.ihave_ids.iter().map(msg_id_hex).collect();
                if let Ok(payload) = serde_json::to_vec(&IdsPayload { ids }) {
                    for conn in &w.neighbors {
                        send_control(&hub, conn, &w.room, "ihave", 0, payload.clone()).await;
                    }
                }
            }
            for (k, how) in w.again {
                if may_call(&hub, k, &w.room, || how.clone()) && begin_call(&hub, &iroh_ep, k, how) {
                    println!("📞 {k} answered before and is not linked in room {}, where a page wants it: it is called", w.room);
                }
            }
            for (k, tier) in w.graft {
                let claimed = hub.dialing.lock().unwrap().insert(k);
                if claimed {
                    println!("🌿 GRAFT dial to candidate {} (tier {}) in room {}", k, tier, w.room);
                    let hub_g = hub.clone();
                    let iroh_g = iroh_ep.clone();
                    let room_g = w.room.clone();
                    let target = k.to_string();
                    tokio::spawn(async move {
                        dial_peer_with_retry(
                            hub_g, iroh_g, room_g, k, target, Vec::new(), Vec::new(), tier, None,
                        )
                        .await;
                    });
                }
            }
        }
    }
}

/// 🛑 How many ingress frames the parity guard has refused (observability;
/// read by a test). Bumped once per refused frame at any lane.
static REFUSED_INGEST: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// 🛑 If this ysync payload is a state-bearing frame (SyncStep2 or Update)
/// whose update bytes **every page refuses** (ingest_parity::pages_refuse),
/// the reason; else `None` — a SyncStep1 handshake (a state vector, not an
/// update, no string-decode crash surface), or an update a page accepts. Never
/// calls `Update::decode_v1`, so it is safe on the raw bytes of a frame that
/// would crash the decoder.
fn ysync_update_refused(payload: &[u8]) -> Option<ingest_parity::Refuse> {
    let (msg_type, n1) = read_var_uint(payload, 0).ok()?;
    if msg_type != 0 {
        return None;
    }
    let (sub, n2) = read_var_uint(payload, n1).ok()?;
    if sub != 1 && sub != 2 {
        return None; // SyncStep1 (state vector) or unknown subtype — not an update
    }
    let (update, _) = read_length_and_slice(payload, n1 + n2).ok()?;
    ingest_parity::pages_refuse(update)
}

/// 🛑 True (and logs + counts once) when a ysync `envelope` carries an update
/// every page refuses, so the caller must drop it **before** relaying,
/// retaining, seeding the dedup cache, or merging it. `lane` names the ingress
/// for the log.
fn ysync_ingest_drop(envelope: &SsfEnvelope, lane: &str, remote: &str) -> bool {
    if envelope.kind != "ysync" {
        return false;
    }
    match ysync_update_refused(&envelope.payload) {
        Some(reason) => {
            REFUSED_INGEST.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            eprintln!("🛑 INGEST-DROP {lane}: {reason:?} from {remote} (a v1 update every page refuses)");
            true
        }
        None => false,
    }
}

fn read_var_uint(bytes: &[u8], mut cursor: usize) -> Result<(u32, usize)> {
    let mut value: u32 = 0;
    let mut shift = 0;
    let start = cursor;
    loop {
        if cursor >= bytes.len() {
            return Err(anyhow!("Unexpected EOF parsing varint"));
        }
        let byte = bytes[cursor];
        cursor += 1;
        value |= ((byte & 0x7f) as u32) << shift;
        if byte & 0x80 == 0 {
            break;
        }
        shift += 7;
        if shift >= 32 {
            return Err(anyhow!("Varint too long"));
        }
    }
    Ok((value, cursor - start))
}

/// The bytes at `cursor` that their length stands before, **borrowed**, and how
/// many both take. The parity guard reads the update bytes read-only and returns
/// before the borrow ends, so an ingress frame — including a mesh duplicate the
/// dedup gate later drops — is not copied in full just to be checked.
fn read_length_and_slice(bytes: &[u8], mut cursor: usize) -> Result<(&[u8], usize)> {
    let (len, bytes_read) = read_var_uint(bytes, cursor)?;
    cursor += bytes_read;
    let len = len as usize;
    if cursor + len > bytes.len() {
        return Err(anyhow!("Unexpected EOF reading buffer payload with size {}", len));
    }
    Ok((&bytes[cursor..cursor + len], bytes_read + len))
}

/// A request header's value (the first one by that name, case-blind).
fn header_value(req: &str, name: &str) -> Option<String> {
    req.lines().skip(1).find_map(|line| {
        let (key, value) = line.split_once(':')?;
        key.trim().eq_ignore_ascii_case(name).then(|| value.trim().to_string())
    })
}

/// 🏦 The SSF wallet switch as the fingerprint shows it (chia_wallet_switch.rs).
fn wallet_switch_view(hub: &HubState) -> (chia_wallet_switch::WalletSwitch, Option<String>) {
    let net = chia_network::net();
    let backup = chia_wallet_switch::backup_of(net.is_test(), shell_channel::started());
    #[cfg(feature = "chia-publish")]
    {
        // One read of the key for both the switch's state and the address,
        // then the meta, then the memo: `turn_wallet` writes the memo, then
        // the meta, then the key, so no answer pairs a loaded key with the
        // memo from before the turn (KEEP IT ON for a wallet that was just
        // saved on), or with no meta (On without `mnemonic`).
        let key = hub.chia_wallet.lock().unwrap().clone();
        let meta = *hub.wallet_meta.lock().unwrap();
        let memo = hub.wallet_switch.lock().unwrap().clone();
        let loaded = key.is_some();
        let facts = match (loaded, meta) {
            (true, Some(meta)) => chia_wallet_switch::KeyFacts {
                mnemonic: true,
                backed_up: meta.backed_up,
                reminted: meta.reminted,
                at_rest: meta.at_rest,
                at_rest_next: chia_at_rest::next_lock(chia_at_rest::policy(), chia_at_rest::os_store().map(|s| s.protect())),
                rewrapped: meta.rewrapped,
                ..Default::default()
            },
            (true, None) => chia_wallet_switch::KeyFacts::default(),
            // The files only while the wallet is off: TURN ON's wording.
            (false, _) => {
                let on_disk = |name: &str| net.path(name).try_exists().unwrap_or(false);
                chia_wallet_switch::KeyFacts {
                    identity_on_disk: on_disk(chia_wallet_switch::IDENTITY_FILE),
                    legacy_on_disk: on_disk(chia_wallet_switch::LEGACY_SEED_FILE),
                    ..Default::default()
                }
            }
        };
        let view = chia_wallet_switch::view(true, chia_wallet_switch::env_switch(), loaded, &memo, &facts, backup);
        (view, key.as_ref().map(|sk| chia_wallet::receive_address(net, sk)))
    }
    #[cfg(not(feature = "chia-publish"))]
    {
        let _ = hub;
        let memo = chia_wallet_switch::SwitchMemo::default();
        let facts = chia_wallet_switch::KeyFacts::default();
        (chia_wallet_switch::view(false, chia_wallet_switch::env_switch(), false, &memo, &facts, backup), None)
    }
}

/// 🛑 Whether an env test hook whose variable `var` holds `raw` runs on
/// `net`, and the line said when it is set and refused. The hooks run on a
/// test network only (stage 4 design §4.5 (3)): the craps hook writes
/// plaintext, and the claim-and-write hook spends a lobby dish coin under a
/// hint anyone can compute from a constant in the source. The resolve hook
/// writes nothing, but asks a full node for the hint of a room key computed
/// the same way, which no player's station asks for. (The publish hook that
/// wrote under that key, `SSF_CHIA_PUBLISH_TEST`, went with the v1 room
/// record's writer, §13 row 12: only an older build writes there.) Like the
/// hooks, `1` alone sets one.
#[cfg(feature = "chia-read")]
fn test_hook(net: chia_network::ChiaNet, var: &str, raw: Option<&str>) -> (bool, Option<String>) {
    match raw {
        Some("1") if net.is_test() => (true, None),
        Some("1") => (false, Some(format!("⛓️ ChiaHub: {var}=1 is ignored on {}. The test hooks run on a test network only.", net.name()))),
        _ => (false, None),
    }
}

/// [`test_hook`] for the environment's `var`: says the refusal, if any, and
/// returns whether the hook runs.
#[cfg(feature = "chia-read")]
fn test_hook_on(net: chia_network::ChiaNet, var: &str) -> bool {
    let (runs, refused) = test_hook(net, var, std::env::var(var).ok().as_deref());
    if let Some(line) = refused {
        eprintln!("{line}");
    }
    runs
}

#[cfg(all(test, feature = "chia-read"))]
mod test_hook_tests {
    use super::test_hook;
    use crate::chia_network::ChiaNet;

    /// Stage 4 design §4.5 (3), on both networks: a hook set to `1` runs on
    /// a test network and is refused, with one line, off one; any other
    /// value runs nothing anywhere and says nothing. No environment is read.
    #[test]
    fn the_env_test_hooks_run_on_a_test_network_only() {
        for var in ["SSF_CHIA_CRAPS_FAIR_TEST", "SSF_CHIA_CLAIM_WRITE_TEST", "SSF_CHIA_RESOLVE_TEST"] {
            for net in ChiaNet::ALL {
                for raw in [None, Some(""), Some("0"), Some("true"), Some(" 1")] {
                    assert_eq!(test_hook(net, var, raw), (false, None), "{var}={raw:?} on {net:?}");
                }
                let (runs, line) = test_hook(net, var, Some("1"));
                assert_eq!(runs, net.is_test(), "{var} on {net:?}");
                if net.is_test() {
                    assert_eq!(line, None);
                } else {
                    assert_eq!(
                        line.as_deref(),
                        Some(format!("⛓️ ChiaHub: {var}=1 is ignored on Chia mainnet. The test hooks run on a test network only.").as_str())
                    );
                }
            }
        }
    }

    /// The read-only hook starts through the same rule as the two that
    /// write (docs/TDD/ChiaLanePrivacy.md §7): this file's one place that
    /// starts it asks `test_hook_on` first. Read from the source, since the
    /// start is in `main` itself.
    #[test]
    fn the_resolve_hook_starts_through_the_rule() {
        let source = include_str!("main.rs");
        // Joined here so that this test's own lines are not counted.
        let plan = ["chia_plan", "resolve_hook"].join(".");
        let start = format!("if {plan} && test_hook_on(chia_net, \"SSF_CHIA_RESOLVE_TEST\") {{");
        assert_eq!(source.matches(&start).count(), 1, "the hook's start asks the rule");
        assert_eq!(source.matches(&plan).count(), 1, "and nothing else starts it");
    }
}

/// The lines a loaded wallet prints, at startup or when the Bank turns it on:
/// what the load did, its key fingerprint and receive address, with the
/// beacon lit (`beacon_on`: the hub's switch, chia_beacon_switch.rs) the
/// beacon's line (which names no address, [`beacon_lines`]),
/// on a test network what burner keys do, a note where the retired
/// SSF_CHIA_BURNERS is still set, and with SSF_CHIA_AUDIT set to `1`, the
/// audit's notice and the beacon key's address
/// (`chia_publish::audit_wallet_lines`). Never the words.
#[cfg(feature = "chia-publish")]
fn announce_wallet(net: chia_network::ChiaNet, id: &chia_wallet::WalletIdentity, beacon_on: bool) {
    chia_wallet::log_receive_address(net, id);
    // #231 P6b/D7: the beacon role pays from a key of its own, derived from
    // the wallet key (so it changes with a re-mint). The lobby dish funds
    // it, and its line names no address (stage 4 design §4.5 (8)).
    if beacon_on {
        say_beacon(net);
    }
    // Stage 4 design §8 (2), §13 row 12: on a test network, what burner
    // keys do there (off one, the money line says it once). And where the
    // variable that once turned them off is still set, that it is no longer
    // read: said on stderr, since a run that set it to `0` expected the
    // SSF wallet to pay.
    if let Some(line) = chia_publish::burners_line(net) {
        println!("{line}");
    }
    if let Some(note) = chia_publish::burners_env_note(std::env::var_os(chia_publish::BURNERS_ENV).as_deref()) {
        eprintln!("{note}");
    }
    // Stage 4 design §11: the sign-off review's audit, with SSF_CHIA_AUDIT
    // set to `1` alone: its notice, and with the beacon on the address of
    // the beacon's key. Nothing is said otherwise.
    for line in chia_publish::audit_wallet_lines(net, chia_publish::audit(), beacon_on, &id.wallet) {
        println!("{line}");
    }
}

/// ⛓️ Say the beacon's line, and off a test network its warning
/// ([`beacon_lines`]): where a wallet loads with the beacon lit, and where
/// a beacon is lit with the wallet loaded ([`turn_beacon`]).
#[cfg(feature = "chia-publish")]
fn say_beacon(net: chia_network::ChiaNet) {
    let (line, warning) = beacon_lines(net);
    println!("{line}");
    if let Some(warning) = warning {
        eprintln!("{warning}");
    }
}

/// ⛓️ The beacon's startup line, and off a test network its warning
/// (stage 2, question 6): the node id it writes in the clear comes from
/// `iroh_node_id.key`, which every network shares, so a node that beacons on
/// testnet11 too writes the same id on both chains and can be linked across
/// them. The lobby dish funds the beacon's key, so the line names no
/// address and asks for no funding, on every network (stage 4 design §4.5
/// (8)).
#[cfg(feature = "chia-publish")]
fn beacon_lines(net: chia_network::ChiaNet) -> (String, Option<String>) {
    let line = "⛓️ ChiaHub beacon: on — it writes this node's id in the clear once per era while inbound-verified, from a key of its own that the lobby dish funds; it needs no funding".to_string();
    // The warning is of the link the node id makes. The beacon guard keeps
    // one data folder's two beacons 14 days apart (§4.5 (7)); it is no
    // promise that the two chains are never linked, so the warning stays.
    let warning = (!net.is_test()).then(|| {
        format!(
            "⛓️ ChiaHub beacon: on {} it writes the same node id as on {} (iroh_node_id.key is shared by every network), so a node that also beacons on {} can be linked across the two chains. Leave the beacon out here to keep them apart.",
            net.name(),
            chia_network::ChiaNet::Testnet11.name(),
            chia_network::ChiaNet::Testnet11.name(),
        )
    });
    (line, warning)
}

#[cfg(all(test, feature = "chia-publish"))]
mod beacon_line_tests {
    use super::beacon_lines;
    use crate::chia_network::ChiaNet;

    const DISH: &str = "⛓️ ChiaHub beacon: on — it writes this node's id in the clear once per era while inbound-verified, from a key of its own that the lobby dish funds; it needs no funding";

    /// Stage 4 design §4.5 (8): the beacon is written from a key of its own
    /// that the lobby dish funds, on every network, so its line names no
    /// address and asks for no funding. (An older build's testnet11 line
    /// asked the operator to fund the beacon's own wallet at a faucet, and
    /// named its address.)
    #[test]
    fn the_beacons_line_names_no_address_and_asks_for_no_funding_on_any_network() {
        for net in ChiaNet::ALL {
            let (line, warning) = beacon_lines(net);
            assert_eq!(line, DISH, "{net:?}");
            for old in ["fund ", "paid from", "real XCH", "xch1", "faucet"] {
                assert!(!line.contains(old), "{net:?}: {old:?} in {line}");
            }
            assert_eq!(warning.is_some(), !net.is_test(), "{net:?}: the warning is of a network of real coins");
        }
    }

    /// Mainnet, where the beacon is written from its own key as everywhere
    /// (stage 4 design §13 row 10), adds the warning that the beacon links
    /// this node's id across the two chains. The warning names no address.
    #[test]
    fn the_mainnet_beacon_warns_that_it_links_the_node_id_across_chains() {
        assert_eq!(beacon_lines(ChiaNet::Testnet11), (DISH.to_string(), None));
        let (line, warning) = beacon_lines(ChiaNet::Mainnet);
        assert_eq!(line, DISH);
        let warning = warning.expect("mainnet warns");
        assert_eq!(
            warning,
            "⛓️ ChiaHub beacon: on Chia mainnet it writes the same node id as on testnet11 (iroh_node_id.key is shared by every network), so a node that also beacons on testnet11 can be linked across the two chains. Leave the beacon out here to keep them apart."
        );
        assert!(!warning.contains("once it writes"), "it writes there now: {warning}");
        assert!(!warning.contains("xch1") && !warning.contains("fund"), "{warning}");
    }
}

/// 🏦 The Bank's facts of a wallet just loaded (blocking: it reads the saved
/// flag): whether its words are marked saved, where an unreadable flag
/// counts as not and says so, and whether this load retired a raw seed.
#[cfg(feature = "chia-publish")]
fn wallet_meta_of(net: chia_network::ChiaNet, id: &chia_wallet::WalletIdentity) -> chia_wallet_switch::WalletMeta {
    let backed_up = match chia_wallet_switch::saved_for(&net.path(chia_wallet_switch::SAVED_FILE), id.fingerprint) {
        Ok(saved) => saved,
        Err(why) => {
            eprintln!("🏦 SSF wallet: {why} — the Bank counts the 24 words as not backed up");
            false
        }
    };
    chia_wallet_switch::WalletMeta {
        fingerprint: id.fingerprint,
        backed_up,
        reminted: id.retired.is_some(),
        revealed_page: false,
        revealed_shell: false,
        at_rest: id.at_rest,
        rewrapped: false,
    }
}

/// 🏦 Whether the Bank's TURN ON or CREATE can bring the wallet on now
/// ([`chia_wallet_switch::bank_can_turn_on`]): a load may mint one, or an
/// identity is on disk. One that cannot be looked at counts as there, so
/// the Bank is offered and the load says why.
#[cfg(feature = "chia-publish")]
fn bank_can_turn_on(net: chia_network::ChiaNet) -> bool {
    let on_disk = net.path(chia_wallet_switch::IDENTITY_FILE).try_exists().unwrap_or(true);
    chia_wallet_switch::bank_can_turn_on(net.is_test(), shell_channel::live(), on_disk)
}

/// 🏦 What the Bank is told when the startup load fails: the load's error,
/// except on the desktop app's own node (its channel will serve) when the
/// load only refused to mint off a test network. The startup load never
/// mints there, since the channel is not live until its thread has answered
/// the app; a new wallet comes at the player's word (the Bank's CREATE, or LET
/// FRIENDS FIND ME in ACCESS), so the Bank shows CREATE and no error. A headless
/// node keeps the refusal, which says only the desktop app makes one.
#[cfg(feature = "chia-publish")]
fn startup_load_error(error: &str, app_channel_serves: bool) -> Option<String> {
    if app_channel_serves && error == chia_wallet::MINT_NEEDS_APP {
        return None;
    }
    Some(format!("the wallet could not be loaded at startup: {error}"))
}

#[cfg(all(test, feature = "chia-publish"))]
mod startup_load_error_tests {
    use super::startup_load_error;
    use crate::chia_wallet::MINT_NEEDS_APP;

    /// On the app's own mainnet node the startup load's refusal to mint is
    /// no error: the Bank's CREATE makes the wallet once the channel is
    /// live. Elsewhere, and for every other error, the Bank is told.
    #[test]
    fn the_apps_own_node_with_no_wallet_on_disk_shows_create_not_an_error() {
        assert_eq!(startup_load_error(MINT_NEEDS_APP, true), None);
        assert_eq!(
            startup_load_error(MINT_NEEDS_APP, false).as_deref(),
            Some("the wallet could not be loaded at startup: On Chia mainnet a new SSF wallet is made only in the desktop app, which can show its 24 words.")
        );
        assert_eq!(startup_load_error("disk full", true).as_deref(), Some("the wallet could not be loaded at startup: disk full"));
    }
}

/// 🏦 Load the wallet (minting it once), then lock its file if its words are
/// saved ([`lock_if_due`]): at startup and when the Bank turns it on.
/// Blocking. A `SSF_WALLET_AT_REST` that is neither `os` nor `none` loads
/// nothing, so a typo cannot quietly leave a file in the clear. Off a test
/// network a new wallet is minted only while the desktop app's channel is
/// live ([`chia_wallet_switch::may_mint`] over [`shell_channel::live`], not
/// the sticky `started`): only once the channel's thread has answered the
/// app, so never at startup, and never after the channel closed. A node the
/// app left running mints nothing whose words no window can show. An
/// identity on disk still loads.
#[cfg(feature = "chia-publish")]
fn load_wallet() -> Result<(chia_wallet::WalletIdentity, chia_wallet_switch::WalletMeta)> {
    let net = chia_network::net();
    let policy = chia_at_rest::policy().map_err(|why| anyhow!(why))?;
    let mut id = chia_wallet::load_or_mint_wallet(
        net,
        &net.path(chia_wallet_switch::IDENTITY_FILE),
        &net.path(chia_wallet_switch::LEGACY_SEED_FILE),
        chia_wallet_switch::may_mint(net.is_test(), shell_channel::live()),
    )?;
    let mut meta = wallet_meta_of(net, &id);
    lock_if_due(&mut meta, policy);
    id.at_rest = meta.at_rest;
    Ok((id, meta))
}

/// 🔒 Lock the loaded wallet's file with this computer's store when its
/// words are saved, it is still in the clear and the policy allows it
/// (chia_at_rest::should_wrap), and note in `meta` what the file is now.
/// Blocking; one at a time in this process. A lock that does not land
/// changes nothing and is tried again at the next start.
#[cfg(feature = "chia-publish")]
fn lock_if_due(meta: &mut chia_wallet_switch::WalletMeta, policy: chia_at_rest::Policy) {
    static LOCKING: Mutex<()> = Mutex::new(());
    let _one = LOCKING.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let store = chia_at_rest::os_store().map(|s| s.protect());
    if !chia_at_rest::should_wrap(meta.backed_up, meta.at_rest, policy, store) {
        return;
    }
    // should_wrap said yes, so there is a store.
    let protect = store.unwrap_or_default();
    let net = chia_network::net();
    let identity = net.path(chia_wallet_switch::IDENTITY_FILE);
    let outcome = chia_wallet::wrap_at_rest(net, &identity, meta.fingerprint, policy);
    chia_wallet::log_wrapped(&identity, &outcome, protect);
    match outcome {
        chia_wallet::Wrapped::Done { .. } => {
            meta.at_rest = protect;
            meta.rewrapped = true;
        }
        chia_wallet::Wrapped::Already(at_rest) => meta.at_rest = at_rest,
        chia_wallet::Wrapped::OtherWallet | chia_wallet::Wrapped::Skipped(_) => {}
    }
}

/// 🔒 Right after the player marked the words of `key` saved: lock the
/// file, then keep what it is now in the hub's meta (for the same key only).
#[cfg(feature = "chia-publish")]
async fn lock_after_save(hub: &SharedHub, key: u32) {
    let Ok(policy) = chia_at_rest::policy() else {
        return;
    };
    let Some(meta) = *hub.wallet_meta.lock().unwrap() else {
        return;
    };
    if meta.fingerprint != key {
        return;
    }
    let locked = tokio::task::spawn_blocking(move || {
        let mut meta = meta;
        lock_if_due(&mut meta, policy);
        meta
    })
    .await;
    if let Ok(locked) = locked {
        if let Some(m) = hub.wallet_meta.lock().unwrap().as_mut() {
            if m.fingerprint == key {
                m.at_rest = locked.at_rest;
                m.rewrapped |= locked.rewrapped;
            }
        }
    }
}

/// Start the heartbeat publisher for the loaded wallet: at startup, or when
/// the Bank turns the wallet on. Once per run — the wallet goes from none to
/// a key once, and both callers start it right after.
#[cfg(feature = "chia-publish")]
fn start_publisher(hub: &SharedHub, iroh_endpoint: &IrohEndpoint, chia_sk: chia_bls::SecretKey) {
    // The knock queue has its consumer (#272 review round 11) — and
    // rung 6 queues a knock only while the watcher runs too (round
    // 14): the watcher judges a sent knock by the chain's word and
    // dials at its rendezvous; without it the knock spends a coin and
    // the host alone dials. `SSF_CHIA_WATCH=0` keeps knocks off.
    //
    // 🛑 The SSF wallet pays for no knock on any network (stage 4 design
    // §4.5 (1), §13 row 12): a knock is written from a burner key of its
    // own, which the lobby dish funds, so the queue has its consumer on
    // every network. Whether a knock may be
    // written at all is the player's LIST ME (chia_listing.rs), which rung
    // 6 asks at each dial and the heartbeat at each tick.
    let net = chia_network::net();
    if chia_knock::knocks_available(true, chia_watch::watch_enabled()) {
        hub.knock_publishing.store(true, std::sync::atomic::Ordering::Relaxed);
    } else {
        println!("{}", watcher_off_knock_line(net));
    }
    let hub_hb = hub.clone();
    let iroh_hb = iroh_endpoint.clone();
    let iroh_sk_hb = hub.secret_key.clone();
    // ⛓️ Stage 4 design §3.4: the heartbeat is handed the publisher's keys,
    // made here from the wallet key for the process's network, and no
    // wallet key: the keys keep none, on any network. The hub still holds
    // the wallet key for the Bank and the dish (`HubState::chia_wallet`),
    // and the publisher's code reads it nowhere (`chia_publish/keys.rs`).
    let keys = chia_publish::PublisherKeys::of(net, chia_sk);
    tokio::spawn(async move {
        chia_publish::heartbeat_loop(hub_hb, iroh_hb, iroh_sk_hb, keys).await;
    });
}

/// The line said when the watcher is off, so no knock is written. Presence
/// publishes as before on a test network; off one it is written only while
/// the player's LIST ME is on (chia_listing.rs), so the line promises none
/// there and says what it follows.
#[cfg(feature = "chia-publish")]
fn watcher_off_knock_line(net: chia_network::ChiaNet) -> String {
    let presence = if net.is_test() { "; presence publishes as before" } else { "; its listing follows LIST ME" };
    format!(
        "⛓️ ChiaHub knock: the watcher is off (SSF_CHIA_WATCH=0), so this node writes no knock — a knock needs the watcher to confirm it and to dial at its rendezvous{presence}"
    )
}

#[cfg(all(test, feature = "chia-publish"))]
mod watcher_off_line_tests {
    use super::watcher_off_knock_line;
    use crate::chia_network::ChiaNet;

    /// testnet11 keeps its line whole; off a test network it promises no
    /// presence, which is written there only while LIST ME is on, and says
    /// so.
    #[test]
    fn the_watcher_off_line_promises_presence_on_a_test_network_only() {
        assert_eq!(
            watcher_off_knock_line(ChiaNet::Testnet11),
            "⛓️ ChiaHub knock: the watcher is off (SSF_CHIA_WATCH=0), so this node writes no knock — a knock needs the watcher to confirm it and to dial at its rendezvous; presence publishes as before"
        );
        assert_eq!(
            watcher_off_knock_line(ChiaNet::Mainnet),
            "⛓️ ChiaHub knock: the watcher is off (SSF_CHIA_WATCH=0), so this node writes no knock — a knock needs the watcher to confirm it and to dial at its rendezvous; its listing follows LIST ME"
        );
    }
}

/// 🏦 The line said once the Bank's TURN ON has loaded the wallet and
/// remembered it, with whether LIST ME is on for the network (`listed`,
/// chia_listing.rs). Publishing starts within a minute where LIST ME is on.
/// Off a test network the SSF wallet pays for no chain write (stage 4
/// design §4.5 (1), `chia_publish::money_memo_refusal`), and the line says
/// who does: the lobby dish, through keys of the station's own. With LIST
/// ME off the line says the station writes no listing and no knock, and
/// where that is changed. It never says that the node only reads the chain:
/// its beacon, where the operator turned it on, is written from a key of
/// its own.
#[cfg(feature = "chia-publish")]
fn bank_on_line(net: chia_network::ChiaNet, listed: bool) -> String {
    let name = net.name();
    match (chia_publish::money_memo_refusal(net).is_none(), listed) {
        (true, true) => "🏦 SSF wallet: turned on in the Bank — publishing starts within a minute, and it is back on at the next start".to_string(),
        (true, false) => format!(
            "🏦 SSF wallet: turned on in the Bank — LIST ME is off for {name}, so this station writes no listing and no knock there until it is turned on in the SpacePhone's Network settings; the wallet is back on at the next start"
        ),
        (false, true) => format!(
            "🏦 SSF wallet: turned on in the Bank — on {name} it pays for no chain write: this station's listing and knocks are written from keys of its own that the lobby dish funds, starting within a minute; the wallet is back on at the next start"
        ),
        (false, false) => format!(
            "🏦 SSF wallet: turned on in the Bank — on {name} it pays for no chain write, and this station writes no listing and no knock there until LIST ME is turned on in the SpacePhone's Network settings; the wallet is back on at the next start"
        ),
    }
}

#[cfg(all(test, feature = "chia-publish"))]
mod bank_on_line_tests {
    use super::bank_on_line;
    use crate::chia_network::ChiaNet;

    /// testnet11 with LIST ME on keeps its line whole. With LIST ME off, on
    /// either network, the Bank's TURN ON promises no listing and no knock
    /// and says where LIST ME is turned on. Off a test network with LIST ME
    /// on it says the wallet does not pay and who does. No line says the
    /// node only reads the chain, since a beacon the operator turned on is
    /// written from a key of its own.
    #[test]
    fn the_bank_promises_publishing_only_where_list_me_is_on() {
        assert_eq!(
            bank_on_line(ChiaNet::Testnet11, true),
            "🏦 SSF wallet: turned on in the Bank — publishing starts within a minute, and it is back on at the next start"
        );
        assert_eq!(
            bank_on_line(ChiaNet::Testnet11, false),
            "🏦 SSF wallet: turned on in the Bank — LIST ME is off for testnet11, so this station writes no listing and no knock there until it is turned on in the SpacePhone's Network settings; the wallet is back on at the next start"
        );
        assert_eq!(
            bank_on_line(ChiaNet::Mainnet, true),
            "🏦 SSF wallet: turned on in the Bank — on Chia mainnet it pays for no chain write: this station's listing and knocks are written from keys of its own that the lobby dish funds, starting within a minute; the wallet is back on at the next start"
        );
        assert_eq!(
            bank_on_line(ChiaNet::Mainnet, false),
            "🏦 SSF wallet: turned on in the Bank — on Chia mainnet it pays for no chain write, and this station writes no listing and no knock there until LIST ME is turned on in the SpacePhone's Network settings; the wallet is back on at the next start"
        );
        for net in ChiaNet::ALL {
            for listed in [true, false] {
                let line = bank_on_line(net, listed);
                assert!(!line.contains("only reads") && !line.contains(" yet"), "{line}");
                assert_eq!(line.contains("writes no listing and no knock"), !listed, "{line}");
            }
        }
    }
}

/// 🏦 Turn the SSF wallet on or off for the Bank app (chia_wallet_switch.rs).
///
/// 🆕 Whether the only wallet on this network's disk is a raw seed from
/// before the 24 words: no start turns that one on unasked
/// (chia_wallet_switch::starts_unasked). A file that cannot be probed counts
/// as there.
#[cfg(feature = "chia-publish")]
fn wallet_legacy_only(net: chia_network::ChiaNet) -> bool {
    let there = |name: &str| net.path(name).try_exists().unwrap_or(true);
    there(chia_wallet_switch::LEGACY_SEED_FILE) && !there(chia_wallet_switch::IDENTITY_FILE)
}

/// On, when the wallet is not loaded: mint or load the 24-word identity
/// (retiring a raw seed from before the words), restore the wallet lease
/// (under its gate, before anything can spend), remember the switch, and
/// only then hand the meta and the key to the hub and start the publisher,
/// the startup order. On while loaded only remembers it. Off remembers it
/// off: the wallet stays on until the node stops, since the publisher cannot
/// stop mid-run. One turn at a time; a failure leaves the wallet as it was
/// and its words for the Bank.
#[cfg(feature = "chia-publish")]
async fn turn_wallet(hub: &SharedHub, iroh_endpoint: &IrohEndpoint, on: bool) -> Result<(), String> {
    let net = chia_network::net();
    let env = chia_wallet_switch::env_switch();
    let refusal = || chia_wallet_switch::turn_refusal(true, chia_strict::off_source(), env, on);
    if let Some(why) = refusal() {
        return Err(why.to_string());
    }
    let _turn = hub.wallet_turn.lock().await;
    // ⛓️ Asked again under the lock: Chia turned off in the game while this
    // turn waited for it refuses a TURN ON here, before anything loads.
    // The in-game off takes the lock once before it closes the lane
    // (`turn_lane`), so no turn that began before it is still running then.
    if let Some(why) = refusal() {
        return Err(why.to_string());
    }
    let switch_file = net.path(chia_wallet_switch::SWITCH_FILE);
    let switch_path = switch_file.as_path();
    let now = chia_resolve::unix_now();
    let fail = |why: String| -> Result<(), String> {
        eprintln!("🏦 SSF wallet: {why}");
        hub.wallet_switch.lock().unwrap().error = Some(why.clone());
        Err(why)
    };
    // A save that failed: the memo takes what the file now holds, read back,
    // and the words say so. With no file there, where a start turns the
    // wallet on unasked, the memo and the words say on: the next start with
    // Chia on brings it back (chia_wallet_switch::after_failed_turn).
    let failed_save = |target: bool, e: std::io::Error, lead: &str| -> String {
        let previous = {
            let memo = hub.wallet_switch.lock().unwrap();
            (memo.remembered, memo.auto)
        };
        let unasked_without = chia_wallet_switch::starts_unasked(net.is_test(), false, env, None, wallet_legacy_only(net));
        let (remembered, auto, why) = chia_wallet_switch::after_failed_turn(
            target,
            &e.to_string(),
            chia_wallet_switch::chosen(switch_path),
            previous,
            chia_strict::strict(),
            env,
            unasked_without,
        );
        let why = format!("{lead}{why}");
        eprintln!("🏦 SSF wallet: {why}");
        *hub.wallet_switch.lock().unwrap() = chia_wallet_switch::SwitchMemo { remembered, error: Some(why.clone()), auto };
        why
    };
    if !on {
        // While Chia is off, off a test network, no switch file is created,
        // but one an earlier run left is saved off, on purpose. On a test
        // network the off is always saved: with no file there the next
        // start with Chia on would turn the wallet on unasked
        // (`remember_off`).
        let strict = chia_strict::strict();
        if let Err(e) = chia_wallet_switch::remember_off(switch_path, strict, net.is_test(), now) {
            return Err(failed_save(false, e, ""));
        }
        *hub.wallet_switch.lock().unwrap() = chia_wallet_switch::SwitchMemo { remembered: false, error: None, auto: false };
        // The words follow starts_on at the next start with Chia on:
        // SSF_CHIA_LANE=1 turns the wallet on there whatever the switch
        // says. A wallet stays on until the node stops only where one is
        // loaded (while Chia is off, one loaded before an in-game off).
        let loaded = hub.chia_wallet.lock().unwrap().is_some();
        println!("{}", chia_wallet_switch::turned_off_line(strict, env, loaded));
        return Ok(());
    }
    let loaded = hub.chia_wallet.lock().unwrap().is_some();
    if !loaded {
        let minted = tokio::task::spawn_blocking(load_wallet).await;
        let (id, meta) = match minted {
            Ok(Ok(loaded)) => loaded,
            Ok(Err(e)) => return fail(format!("the wallet could not be loaded: {e:#}")),
            Err(e) => return fail(format!("the wallet could not be loaded ({e})")),
        };
        announce_wallet(net, &id, hub.beacon.on());
        let chia_sk = id.wallet.clone();
        drop(id);
        // The lease's parking outlives the process (see startup): restored
        // before the key reaches anything that spends, under the lease's gate
        // so the watcher's reconcile does not run beside it.
        {
            let _gate = chia_publish::WALLET_LEASE.lock().await;
            chia_publish::WALLET_LEASE.restore(&net.path(chia_wallet_switch::LEASE_FILE), chia_publish::Payer::of(&chia_sk));
            chia_offer::BOOK.restore(&net.path(chia_offer::OFFERS_FILE), &chia_publish::WALLET_LEASE);
        }
        // The memo, then the meta, then the key: the fingerprint reads the
        // key, then the meta, then the memo (wallet_switch_view), so every
        // answer is one wallet state.
        let saved = match chia_wallet_switch::remember(switch_path, true, now) {
            Ok(()) => {
                *hub.wallet_switch.lock().unwrap() = chia_wallet_switch::SwitchMemo { remembered: true, error: None, auto: false };
                true
            }
            Err(e) => {
                failed_save(true, e, "the wallet is on for this run, but ");
                false
            }
        };
        *hub.wallet_meta.lock().unwrap() = Some(meta);
        *hub.chia_wallet.lock().unwrap() = Some(chia_sk.clone());
        start_publisher(hub, iroh_endpoint, chia_sk);
        if saved {
            println!("{}", bank_on_line(net, hub.list_me.on()));
        }
        return Ok(());
    }
    if let Err(e) = chia_wallet_switch::remember(switch_path, true, now) {
        return Err(failed_save(true, e, ""));
    }
    *hub.wallet_switch.lock().unwrap() = chia_wallet_switch::SwitchMemo { remembered: true, error: None, auto: false };
    println!("🏦 SSF wallet: kept on in the Bank — it is back on at the next start");
    Ok(())
}

/// ⛓️ Turn Chia off or back on for the SpacePhone's Network settings
/// (chia_strict.rs, the process's switch), and say so. Off saves
/// `chia_lane_off.json`, holds Chia off for this run, waits for a wallet
/// turn under way to end (a TURN ON waiting for its lock then refuses,
/// `turn_wallet`), closes the process's lane and answers once it is closed:
/// every connection to a Chia full node is closed, and every request after
/// is refused. On removes the file; Chia comes back at the next start. A
/// wallet loaded before the off stays loaded until the node stops and
/// publishes nothing, and the log says so.
async fn turn_lane(hub: &SharedHub, on: bool) -> (&'static str, serde_json::Value) {
    let turned = chia_strict::process()
        .turn(on, chia_strict::unix_now(), || async move {
            #[cfg(feature = "chia-publish")]
            drop(hub.wallet_turn.lock().await);
            #[cfg(feature = "chia-read")]
            chia_chain::close_lane().await;
        })
        .await;
    match &turned.line {
        Some(line) if turned.failed => eprintln!("{line}"),
        Some(line) => println!("{line}"),
        None => {}
    }
    #[cfg(feature = "chia-publish")]
    if turned.turned_off && hub.chia_wallet.lock().unwrap().is_some() {
        println!("{}", chia_wallet_switch::HOT_OFF_WALLET_WORDS);
    }
    #[cfg(not(feature = "chia-publish"))]
    let _ = hub;
    (turned.status, turned.body)
}

/// 📖 One turn of LIST ME for the SpacePhone's Network settings
/// (chia_listing.rs): the switch saves it and answers, and the node says its
/// line. Turned off, the knocks rung 6 queued and the publisher has not yet
/// written are dropped, and so are those it kept for a turn of this switch
/// (`chia_knock::KnockAsks`): the player's word covers them too. While the
/// game wants a link with such a computer its knock is asked for anew, and kept
/// for the next turn to on ([`knock_without_a_call`]; all of it is in memory
/// only). A build that only reads the chain has no switch.
fn turn_listing(hub: &SharedHub, on: bool) -> (&'static str, serde_json::Value) {
    #[cfg(feature = "chia-publish")]
    {
        let turned = hub.list_me.turn(on, chia_listing::unix_now(), chia_strict::strict());
        match &turned.line {
            Some(line) if turned.failed => eprintln!("{line}"),
            Some(line) => println!("{line}"),
            None => {}
        }
        if !hub.list_me.on() {
            hub.knock_queue.lock().unwrap().clear();
        }
        // Turned off by the player: the kept ones go too. A turn to on
        // that failed leaves them for the next one.
        if !on {
            hub.knock_asks.lock().unwrap().forget_kept();
        }
        (turned.status, turned.body)
    }
    #[cfg(not(feature = "chia-publish"))]
    {
        let _ = (hub, on);
        ("409 Conflict", serde_json::json!({ "ok": false, "error": chia_listing::UNBUILT_WORDS }))
    }
}

/// 🔦 One turn of the beacon switch for the SpacePhone's Network settings
/// (chia_beacon_switch.rs): the switch saves it and answers, and the node
/// says its line. Put out, the arm's last look is shown no longer. Lit with
/// a wallet already loaded, the node says what that wallet's load says
/// where the beacon is lit at the start: the beacon's own line (and off a
/// test network its warning), and with SSF_CHIA_AUDIT set to `1` the
/// beacon key's address. With no wallet loaded yet, the load says them. A
/// build that only reads the chain has no switch.
fn turn_beacon(hub: &SharedHub, on: bool) -> (&'static str, serde_json::Value) {
    #[cfg(feature = "chia-publish")]
    {
        let net = chia_network::net();
        let turned = hub.beacon.turn(on, chia_listing::unix_now(), chia_strict::strict());
        match &turned.line {
            Some(line) if turned.failed => eprintln!("{line}"),
            Some(line) => println!("{line}"),
            None => {}
        }
        if !hub.beacon.on() {
            hub.beacon_status.lock().unwrap().take();
        }
        if turned.newly_lit {
            let wallet = hub.chia_wallet.lock().unwrap().clone();
            if let Some(wallet) = wallet {
                say_beacon(net);
                if let Some(line) = chia_publish::audit_beacon_lit_line(net, chia_publish::audit(), &wallet) {
                    println!("{line}");
                }
            }
        }
        (turned.status, turned.body)
    }
    #[cfg(not(feature = "chia-publish"))]
    {
        let _ = (hub, on);
        ("409 Conflict", serde_json::json!({ "ok": false, "error": chia_beacon_switch::UNBUILT_WORDS }))
    }
}

/// 🏦 One words answer, for a page `app_page` passed (the HTTP route) or for
/// the desktop app over its channel (shell_channel.rs): the reveal of the
/// loaded wallet's 24 words, or the player's "I saved them". Both askers run
/// this one body, so the reveal and the save (and the lock that follows a
/// save) cannot drift apart; `asker` only decides NativeOnly and whose
/// saved mark a reveal arms (chia_wallet_switch::Asker).
///
/// Neither takes the turn lock once the wallet is loaded: the key never
/// changes in a run after that, so a double tap or a KEEP IT ON beside it
/// gets no spurious "turning". The reveal reads the identity file again (the
/// node keeps no copy of the words) and shows it only when it still makes
/// the loaded key. Its body is built by hand in a buffer wiped when dropped.
///
/// What to answer is decided in chia_wallet_switch.rs (`words_step`,
/// `words_match`, `after_failed_mark`); this only does the reads and writes
/// those decisions call for.
#[cfg(feature = "chia-publish")]
async fn words_answer(
    hub: &SharedHub,
    asker: chia_wallet_switch::Asker,
    ask: chia_wallet_switch::WordsAsk,
) -> (&'static str, zeroize::Zeroizing<String>) {
    use chia_wallet_switch::{saved_answer, FailedMark, WordsStep, BACKUP_MISMATCH, BACKUP_UNREADABLE};
    let plain = |(status, body): (&'static str, serde_json::Value)| (status, zeroize::Zeroizing::new(body.to_string()));
    let refuse = |status: &'static str, error: &str| plain((status, serde_json::json!({ "ok": false, "error": error })));
    // The key, then the meta: `turn_wallet` writes the meta before the key.
    let key = hub.chia_wallet.lock().unwrap().clone();
    let meta = *hub.wallet_meta.lock().unwrap();
    let loaded = key.zip(meta);
    // Not loaded: a turn holding the lock may be loading it right now.
    let turning = loaded.is_none() && hub.wallet_turn.try_lock().is_err();
    let net = chia_network::net();
    // Who asked, in the log (never the words).
    let who = match asker {
        chia_wallet_switch::Asker::Page { .. } => "the Bank",
        chia_wallet_switch::Asker::Shell => "the desktop app",
    };
    match chia_wallet_switch::words_step(ask, loaded, turning, asker) {
        WordsStep::Refuse(why) => plain(why.answer()),
        WordsStep::SavedIdempotent => plain(saved_answer(&wallet_switch_view(hub).0, None)),
        WordsStep::ReadFile { wallet: key, fingerprint } => {
            let identity = net.path(chia_wallet_switch::IDENTITY_FILE);
            let read = tokio::task::spawn_blocking(move || chia_wallet::reveal_words(net, &identity)).await;
            let rev = match read {
                Ok(Ok(rev)) => rev,
                // The reader's refusals are fixed sentences that never quote
                // the file; the page still gets only the fixed answer.
                Ok(Err(e)) => {
                    eprintln!("🏦 SSF wallet: {who} asked for the 24 words, but they could not be read: {e:#}");
                    return refuse("500 Internal Server Error", BACKUP_UNREADABLE);
                }
                Err(e) => {
                    eprintln!("🏦 SSF wallet: {who} asked for the 24 words, but reading them stopped ({e})");
                    return refuse("500 Internal Server Error", BACKUP_UNREADABLE);
                }
            };
            if !chia_wallet_switch::words_match(rev.fingerprint, &rev.wallet, fingerprint, &key.public_key()) {
                eprintln!(
                    "🏦 SSF wallet: {who} asked for the 24 words, but {} no longer makes the wallet in use (key fingerprint {} on disk, {} loaded); nothing is shown",
                    net.path(chia_wallet_switch::IDENTITY_FILE).display(),
                    rev.fingerprint,
                    fingerprint
                );
                return refuse("500 Internal Server Error", BACKUP_MISMATCH);
            }
            // Checked again after the read, under the meta's lock: an I SAVED
            // that landed meanwhile (another tab's, or the app's) wins. It
            // arms this asker's saved mark only.
            let landed = chia_wallet_switch::reveal_lands(hub.wallet_meta.lock().unwrap().as_mut(), fingerprint, asker);
            if let Err(why) = landed {
                return plain(why.answer());
            }
            println!("🏦 SSF wallet: {who} showed the 24 words (key fingerprint {fingerprint})");
            ("200 OK", chia_wallet::reveal_body(&rev, &chia_wallet::receive_address(net, &key)))
        }
        WordsStep::WriteFlag { key: asked } => {
            let mark = || {
                if let Some(m) = hub.wallet_meta.lock().unwrap().as_mut() {
                    if m.fingerprint == asked {
                        m.backed_up = true;
                    }
                }
                match asker {
                    chia_wallet_switch::Asker::Page { .. } => println!(
                        "🏦 SSF wallet: the player marked the 24 words saved (key fingerprint {asked}); the Bank does not show them again"
                    ),
                    chia_wallet_switch::Asker::Shell => println!(
                        "🏦 SSF wallet: the player marked the 24 words saved in the desktop app (key fingerprint {asked}); they are not shown again"
                    ),
                }
            };
            let flag = net.path(chia_wallet_switch::SAVED_FILE);
            let now = chia_resolve::unix_now();
            let save_at = flag.clone();
            let saved = tokio::task::spawn_blocking(move || chia_wallet_switch::remember_saved(&save_at, asked, now)).await;
            let failed = match saved {
                Ok(Ok(())) => {
                    mark();
                    lock_after_save(hub, asked).await;
                    return plain(saved_answer(&wallet_switch_view(hub).0, None));
                }
                Ok(Err(e)) => e.to_string(),
                Err(e) => e.to_string(),
            };
            // A failed save does not show the flag is missing (the replace
            // can land and the directory sync after it fail): read it back.
            let reread = tokio::task::spawn_blocking(move || chia_wallet_switch::saved_for(&flag, asked))
                .await
                .unwrap_or_else(|e| Err(e.to_string()));
            match chia_wallet_switch::after_failed_mark(&failed, reread) {
                FailedMark::Landed { note } => {
                    mark();
                    eprintln!("🏦 SSF wallet: the saved mark was written but not confirmed on disk ({failed})");
                    lock_after_save(hub, asked).await;
                    plain(saved_answer(&wallet_switch_view(hub).0, Some(&note)))
                }
                FailedMark::Lost { error } => {
                    eprintln!("🏦 SSF wallet: the saved mark could not be written ({failed})");
                    refuse("500 Internal Server Error", &error)
                }
            }
        }
    }
}

/// 🖥️ One answer for the desktop app's channel (shell_channel.rs), on the
/// channel's own thread: `hello` from the fingerprint's view of the wallet,
/// the loaded key's address and whether Chia is off now (the same live read
/// as the fingerprint's `chia_lane`), `reveal` and `saved` from
/// [`words_answer`] as [`chia_wallet_switch::Asker::Shell`], the HTTP route's
/// own body. Only the body goes back (the HTTP status is the route's); a
/// refusal is a fixed sentence. `rt` is the node's runtime, which runs the
/// async body.
fn shell_answer(hub: &SharedHub, rt: &tokio::runtime::Handle, op: shell_channel::Op) -> zeroize::Zeroizing<String> {
    let ask = match op {
        shell_channel::Op::Hello => {
            let (view, address) = wallet_switch_view(hub);
            return shell_channel::hello_body(chia_network::net(), &view, address.as_deref(), chia_strict::strict());
        }
        shell_channel::Op::Reveal => chia_wallet_switch::WordsAsk::Reveal,
        shell_channel::Op::Saved(key) => chia_wallet_switch::WordsAsk::Saved(key),
    };
    #[cfg(feature = "chia-publish")]
    {
        rt.block_on(words_answer(hub, chia_wallet_switch::Asker::Shell, ask)).1
    }
    #[cfg(not(feature = "chia-publish"))]
    {
        let _ = (rt, ask);
        zeroize::Zeroizing::new(serde_json::json!({ "ok": false, "error": chia_wallet_switch::UNBUILT_WORDS }).to_string())
    }
}

async fn start_http_api_server(hub: SharedHub, iroh_endpoint: IrohEndpoint) {
    let mut port = 8080;
    let mut listener = None;
    while port <= 8081 {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        match tokio::net::TcpListener::bind(addr).await {
            Ok(l) => {
                listener = Some((l, port));
                break;
            }
            Err(e) => {
                eprintln!("⚠️ Failed to bind HTTP API server on port {}: {:?}", port, e);
                port += 1;
            }
        }
    }
    
    let (listener, bound_port) = match listener {
        Some((l, p)) => (l, p),
        None => {
            eprintln!("⚠️ Failed to bind HTTP API server on both 8080 and 8081.");
            return;
        }
    };

    println!("🌍 Local HTTP API server listening on http://127.0.0.1:{}", bound_port);
    #[cfg(feature = "chia-publish")]
    chia_offer::splash::api_listens_at(bound_port);
    loop {
        let (mut socket, _) = match listener.accept().await {
            Ok(s) => s,
            Err(_) => continue,
        };
        let hub_clone = hub.clone();
        let iroh_snapshot = iroh_endpoint.clone();
        tokio::spawn(async move {
            // The whole request head, up to its blank line: a blob URL's
            // query and an upload's headers can outgrow one small read. What
            // follows the head is the start of an upload's body.
            let mut buf = Vec::with_capacity(1024);
            let mut chunk = [0u8; 4096];
            let head_end = loop {
                if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break i;
                }
                if buf.len() >= blob_lane::MAX_HEAD {
                    return;
                }
                match tokio::time::timeout(std::time::Duration::from_secs(10), socket.read(&mut chunk)).await {
                    Ok(Ok(n)) if n > 0 => buf.extend_from_slice(&chunk[..n]),
                    _ => return,
                }
            };
            let req = String::from_utf8_lossy(&buf[..head_end]).into_owned();
            let body_start: Vec<u8> = buf.get(head_end + 4..).map(<[u8]>::to_vec).unwrap_or_default();
            
            let req_lines: Vec<&str> = req.lines().collect();
            let mut origin_header = None;
            for line in req_lines {
                if line.to_ascii_lowercase().starts_with("origin:") {
                    origin_header = Some(line["origin:".len()..].trim().to_string());
                    break;
                }
            }

            // S1 CORS allowlist v2 (2026-07-08): any LOOPBACK page origin is allowed on
            // ANY port — a remote website can never present a loopback Origin, and dev
            // servers drift ports (Vite 5173→5174…). Non-loopback origins (public /
            // staging web lane) come from the SSF_ALLOWED_ORIGINS env (comma-separated),
            // never from code. Tauri WebView origins covered on all platforms
            // (tauri://localhost on macOS/Linux, http(s)://tauri.localhost on Windows).
            let origin_allowed = |origin: &str| -> bool {
                if origin.eq_ignore_ascii_case("tauri://localhost") {
                    return true;
                }
                let host = origin
                    .strip_prefix("http://")
                    .or_else(|| origin.strip_prefix("https://"))
                    .map(|rest| rest.split('/').next().unwrap_or(rest))
                    .map(|host_port| {
                        if let Some(v6) = host_port.strip_prefix('[') {
                            v6.split(']').next().unwrap_or(v6).to_string()
                        } else {
                            host_port.split(':').next().unwrap_or(host_port).to_string()
                        }
                    });
                if let Some(host) = host {
                    if host.eq_ignore_ascii_case("localhost")
                        || host == "127.0.0.1"
                        || host == "::1"
                        || host.eq_ignore_ascii_case("tauri.localhost")
                    {
                        return true;
                    }
                }
                std::env::var("SSF_ALLOWED_ORIGINS")
                    .map(|raw| raw.split(',').map(str::trim).any(|o| o.eq_ignore_ascii_case(origin)))
                    .unwrap_or(false)
            };

            let origin_ok = origin_header.as_deref().is_some_and(origin_allowed);
            let cors_origin = match origin_header {
                Some(ref o) if origin_allowed(o) => {
                    format!("Access-Control-Allow-Origin: {}\r\nVary: Origin\r\n", o)
                }
                _ => String::new(),
            };

            // 📦 The blob lane's routes (blob_lane.rs) — its gate is its own:
            // an allowed Origin AND this launch's token.
            if let Some(head) = blob_lane::parse_head(&req) {
                if head.method != "OPTIONS" && blob_lane::is_blob_route(&head.path) {
                    blob_lane::handle_http(
                        hub_clone.blobs.clone(), hub_clone.clone(), iroh_snapshot.clone(),
                        &mut socket, head, &body_start, origin_ok, &cors_origin,
                    ).await;
                    return;
                }
                // 📝 The page's note on the DHT (dht_note.rs): sealed and signed
                // by the page, so an allowed Origin is its whole gate.
                if head.method != "OPTIONS" && dht_note::is_route(&head.path) {
                    dht_note::handle_http(hub_clone.own_dht.clone(), &mut socket, head, &body_start, origin_ok, &cors_origin).await;
                    return;
                }
                // 📣 An offer that a Splash program on this computer heard
                // (chia_offer/splash.rs). That one is no page, so the route is
                // shut to all of them.
                #[cfg(feature = "chia-publish")]
                if chia_offer::splash::is_route(&head.path) {
                    let no = chia_offer::closed(chia_network::net(), chia_strict::strict()).map(|(_, words)| words);
                    chia_offer::splash::handle_http(&chia_offer::BOOK, no, bound_port, chia_resolve::unix_now(), &mut socket, head, &body_start).await;
                    return;
                }
                // 🧲 The torrent lane's routes (torrent_lane.rs), behind the
                // same gate; a node built without the feature says so.
                if head.method != "OPTIONS" && head.path.starts_with("/api/torrent/") {
                    #[cfg(feature = "torrent")]
                    torrent_lane::handle_http(hub_clone.blobs.clone(), &mut socket, head, &body_start, origin_ok, &cors_origin).await;
                    #[cfg(not(feature = "torrent"))]
                    blob_lane::reply(
                        &mut socket, "501 Not Implemented", &cors_origin,
                        &blob_lane::err_json("this node was built without the torrent feature"),
                    ).await;
                    return;
                }
            }

            if req.starts_with("GET /api/fingerprint") {
                // 🏦 The switch's view first, outside the fingerprint's lock:
                // it reads the wallet and the identity files on its own.
                let (wallet_view, wallet_address) = wallet_switch_view(&hub_clone);
                let fp_json = {
                    // 🐛 0.16.0 fix: refresh direct-addr hints from the LIVE endpoint
                    // view on every request. The router's port, QAD-observed and
                    // external addresses appear AFTER startup; a boot-time snapshot
                    // meant invites never carried the public-reachable addresses.
                    let live_direct_addrs: Vec<String> = iroh_snapshot
                        .addr()
                        .ip_addrs()
                        .filter(|sock| !sock.ip().is_unspecified())
                        .map(|sock| sock.to_string())
                        .collect();
                    let mut fp = hub_clone.fingerprint.lock().unwrap();
                    if !live_direct_addrs.is_empty() {
                        fp.iroh_direct_addrs = live_direct_addrs;
                    }
                    // R1: reachability is classified LIVE per request too —
                    // the auto loop and port_map.rs both change state
                    // minutes after startup.
                    fp.reachability = classify_reachability(&hub_clone.reach, &fp.iroh_direct_addrs);
                    // #231 P6b: whether this node hands out its card, live too
                    // — the browser keeps the card it was handed, and must not
                    // carry it after a restart with sharing off (#272 review
                    // round 3).
                    #[cfg(feature = "chia-read")]
                    {
                        fp.share_card = hub_clone.contact_key_durable && chia_contact::share_card_enabled();
                    }
                    fp.chia_wallet = Some(wallet_view);
                    fp.chia_address = wallet_address;
                    // ⛓️🏦 The wallet's receive address, live too: a wallet is
                    // loaded at startup or when the Bank turns it on, and this
                    // is the one place the browser learns where its node is
                    // paid (never a pass, never a card).
                    // (Set with the switch's view above, from the same read.)
                    // ⛓️ Whether Chia is off on this computer, live too.
                    fp.chia_lane = Some(chia_strict::view());
                    #[cfg(feature = "chia-publish")]
                    {
                        // 📖 LIST ME on this network, live too: a turn in
                        // the Network settings shows at the next read.
                        fp.chia_listing = Some(hub_clone.list_me.view());
                        // 🔦 The beacon switch, live too, with what the
                        // publisher's last look at a lit beacon found.
                        fp.chia_beacon = Some(hub_clone.beacon.view().with(*hub_clone.beacon_status.lock().unwrap()));
                        // 📖 And the Phone Book listing state the publisher
                        // mirrored on its last tick, for the top bar's icon.
                        fp.chia_presence = hub_clone.presence_status.lock().unwrap().clone();
                    }
                    // 📦 The blob lane's token, for this machine's own page
                    // only: an origin the API does not grant cannot read the
                    // answer (no Access-Control-Allow-Origin for it), and a
                    // request with no Origin at all is a local process, not a
                    // web page.
                    fp.blob_cap = hub_clone.blobs.as_ref().map(|b| b.cap.clone());
                    fp.torrent = cfg!(feature = "torrent") && hub_clone.blobs.is_some();
                    // 🔒 The FAIR ONLY switch, live too, and the fold's
                    // letters with it: `p` and `q` exactly while the house
                    // serves the games, so a page offers SET FAIR ONLY only
                    // then (no wait on the house's lock: its mirror).
                    fp.fair_only = Some(hub_clone.fair_only.view(fair_only_unable(&hub_clone)));
                    let serving = hub_clone.fair_only_serving.load(std::sync::atomic::Ordering::Acquire);
                    if let Some(fold) = fp.house_fold.as_mut() {
                        fair_only_switch::advertise(fold, serving);
                    }
                    serde_json::to_string(&*fp).unwrap()
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\n\
                     Content-Type: application/json\r\n\
                     {}Access-Control-Allow-Methods: GET, OPTIONS\r\n\
                     Access-Control-Allow-Headers: *\r\n\
                     Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {}",
                    cors_origin,
                    fp_json.len(),
                    fp_json
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("POST /api/house/stepdown") {
                // 🏠 The app asks before it stops the node (src-tauri): a
                // local process sends no Origin; a page must be one the API
                // grants, so no website can make the house leave.
                let (status, body) = if origin_header.is_none() || origin_ok {
                    // 🔓 The router gets its port back meanwhile.
                    let (wrote, ()) = tokio::join!(house_step_down(&hub_clone, 900), port_map::give_back(&hub_clone.reach));
                    ("200 OK", format!("{{\"ok\":true,\"wrote\":{wrote}}}"))
                } else {
                    ("403 Forbidden", "{\"ok\":false}".to_string())
                };
                let response = format!(
                    "HTTP/1.1 {status}\r\n\
                     Content-Type: application/json\r\n\
                     {cors_origin}Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("POST ")
                && chia_wallet_switch::is_words_target(req.split_whitespace().nth(1).unwrap_or(""))
            {
                // 🏦 The Bank's BACK UP (chia_wallet_switch.rs): show the 24
                // words of the loaded wallet, or record that the player saved
                // them. Only a browser page whose exact origin
                // SSF_BANK_DEV_PAGES names may ask (`app_page`: stricter than
                // the switch's `local_page`); the desktop app's own page may
                // not, as the app shows the words in its own window. The
                // gate runs before anything reads the identity file. An
                // answer the gate passed is readable by that one origin only;
                // its refusal by whatever origin the API grants, so a dev
                // page reads why.
                let target = req.split_whitespace().nth(1).unwrap_or("");
                let host_header = header_value(&req, "host");
                let origin = origin_header.as_deref();
                // ⛓️ Off a test network the page never shows the words, and
                // nor does it on any network while the desktop app's channel
                // is on (the app shows them itself): a 409 for every ask,
                // before the page gate and before any file is read, whatever
                // SSF_BANK_DEV_PAGES names.
                let page_allowed = chia_wallet_switch::page_allowed(chia_network::net().is_test(), shell_channel::started());
                let gate = chia_wallet_switch::words_gate(
                    page_allowed,
                    target,
                    origin,
                    host_header.as_deref(),
                    bound_port,
                    chia_wallet_switch::dev_pages(),
                );
                let passed = gate == chia_wallet_switch::WordsGate::Pass;
                let allow_origin = chia_wallet_switch::words_allow_origin(passed, origin, origin_ok);
                if let chia_wallet_switch::WordsGate::NativeOnly((status, body)) = gate {
                    let body = body.to_string();
                    let head = chia_wallet_switch::words_reply_head(status, allow_origin, body.len());
                    let _ = socket.write_all(head.as_bytes()).await;
                    let _ = socket.write_all(body.as_bytes()).await;
                } else if !passed {
                    let body = serde_json::json!({ "ok": false, "error": chia_wallet_switch::BACKUP_PAGE_ONLY }).to_string();
                    let head = chia_wallet_switch::words_reply_head("403 Forbidden", allow_origin, body.len());
                    let _ = socket.write_all(head.as_bytes()).await;
                    let _ = socket.write_all(body.as_bytes()).await;
                } else {
                    let bad_ask = || serde_json::json!({ "ok": false, "error": chia_wallet_switch::BACKUP_BAD_ASK }).to_string();
                    #[cfg(feature = "chia-publish")]
                    let (status, body) = match chia_wallet_switch::words_asked(target) {
                        Some(ask) => words_answer(&hub_clone, chia_wallet_switch::Asker::Page { allowed: page_allowed }, ask).await,
                        None => ("400 Bad Request", zeroize::Zeroizing::new(bad_ask())),
                    };
                    #[cfg(not(feature = "chia-publish"))]
                    let (status, body) = match chia_wallet_switch::words_asked(target) {
                        Some(_) => (
                            "409 Conflict",
                            serde_json::json!({ "ok": false, "error": chia_wallet_switch::UNBUILT_WORDS }).to_string(),
                        ),
                        None => ("400 Bad Request", bad_ask()),
                    };
                    // The head and the body apart: the reveal's body holds the
                    // words and is wiped when dropped, so it is never copied
                    // into a plain string with its head.
                    let head = chia_wallet_switch::words_reply_head(status, allow_origin, body.len());
                    let _ = socket.write_all(head.as_bytes()).await;
                    let _ = socket.write_all(body.as_bytes()).await;
                }
            } else if req.starts_with("POST /api/chia/wallet?") || req.starts_with("POST /api/chia/wallet ") {
                // 🏦 The Bank app's SSF wallet switch (chia_wallet_switch.rs):
                // `on=1` turns the wallet on now (its 24-word identity minted
                // the first time) and remembers it; `on=0` remembers it off for the next
                // start. Only this machine's own game page may ask: an allowed
                // loopback or desktop-app Origin, never a web origin or none,
                // sent to a loopback Host on this port (no re-bound name).
                let target = req.split_whitespace().nth(1).unwrap_or("");
                let host_header = header_value(&req, "host");
                let local = chia_wallet_switch::local_page(origin_header.as_deref(), host_header.as_deref(), bound_port);
                // An on that names the network and the node it was confirmed
                // for is taken only by that node on that network.
                let node_id = hub_clone.fingerprint.lock().unwrap().iroh_node_id.clone();
                let (status, body) = match chia_wallet_switch::turn_gate(local, target, chia_network::net(), &node_id) {
                    Ok(on) => {
                        #[cfg(feature = "chia-publish")]
                        let turned = turn_wallet(&hub_clone, &iroh_snapshot, on).await;
                        #[cfg(not(feature = "chia-publish"))]
                        let turned: Result<(), String> = {
                            let _ = on;
                            Err(chia_wallet_switch::UNBUILT_WORDS.to_string())
                        };
                        chia_wallet_switch::turn_answer(turned, &wallet_switch_view(&hub_clone).0)
                    }
                    Err(refused) => refused,
                };
                let body = body.to_string();
                let response = format!(
                    "HTTP/1.1 {status}\r\n\
                     Content-Type: application/json\r\n\
                     {cors_origin}Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("POST /api/chia/lane?") || req.starts_with("POST /api/chia/lane ") {
                // ⛓️ The SpacePhone's Chia switch (chia_strict.rs): `on=0`
                // turns Chia off on this computer now and at every start
                // until it is turned back on, answering once the lane is
                // closed; `on=1` brings it back at the next start (refused
                // while SSF_NO_CHIA_LANE holds it off). Behind the wallet
                // switch's gate: only this machine's own game page may ask.
                let target = req.split_whitespace().nth(1).unwrap_or("");
                let host_header = header_value(&req, "host");
                let local = chia_wallet_switch::local_page(origin_header.as_deref(), host_header.as_deref(), bound_port);
                let (status, body) = match chia_strict::lane_gate(local, target) {
                    Ok(on) => turn_lane(&hub_clone, on).await,
                    Err(refused) => refused,
                };
                let body = body.to_string();
                let response = format!(
                    "HTTP/1.1 {status}\r\n\
                     Content-Type: application/json\r\n\
                     {cors_origin}Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("POST /api/chia/listing?") || req.starts_with("POST /api/chia/listing ") {
                // 📖 The SpacePhone's LIST ME switch (chia_listing.rs): `on=1`
                // lets this station write its Phone Book listing and its
                // knocks on the node's network from the publisher's next
                // tick, `on=0` stops both at once (and the saved bundles of
                // writes already sent stop going to the peers again,
                // chia_publish.rs `Resend`), and either is remembered for
                // that network alone. Behind the wallet switch's gate: only
                // this machine's own game page may ask.
                let target = req.split_whitespace().nth(1).unwrap_or("");
                let host_header = header_value(&req, "host");
                let local = chia_wallet_switch::local_page(origin_header.as_deref(), host_header.as_deref(), bound_port);
                // An on names the network and the node it was confirmed
                // for, and is taken only by that node on that network.
                let node_id = hub_clone.fingerprint.lock().unwrap().iroh_node_id.clone();
                let (status, body) = match chia_listing::listing_gate(local, target, chia_network::net(), &node_id) {
                    Ok(on) => turn_listing(&hub_clone, on),
                    Err(refused) => refused,
                };
                let body = body.to_string();
                let response = format!(
                    "HTTP/1.1 {status}\r\n\
                     Content-Type: application/json\r\n\
                     {cors_origin}Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("POST /api/house/fair-only?") || req.starts_with("POST /api/house/fair-only ") {
                // 🔒 The SpacePhone's FAIR ONLY switch (fair_only_switch.rs):
                // `on=1` lets this node's house serve the FAIR ONLY games at
                // its owner's tables from its next tick, `on=0` has it step
                // down there and stop, and either is remembered. Behind the wallet switch's gate: only
                // this machine's own game page may ask.
                let target = req.split_whitespace().nth(1).unwrap_or("");
                let host_header = header_value(&req, "host");
                let local = chia_wallet_switch::local_page(origin_header.as_deref(), host_header.as_deref(), bound_port);
                // Either turn names the node it was confirmed for, and is taken only by that node.
                let node_id = hub_clone.fingerprint.lock().unwrap().iroh_node_id.clone();
                let (status, body) = match fair_only_switch::fair_only_gate(local, target, &node_id) {
                    // (Off the async workers: the turn syncs a file and waits for the house's lock, which its tick holds.)
                    Ok(on) => {
                        let hub = hub_clone.clone();
                        tokio::task::spawn_blocking(move || turn_fair_only(&hub, on))
                            .await
                            .unwrap_or_else(|_| ("500 Internal Server Error", serde_json::json!({ "ok": false, "error": fair_only_switch::TURN_FAILED_WORDS })))
                    }
                    Err(refused) => refused,
                };
                let body = body.to_string();
                let response = format!(
                    "HTTP/1.1 {status}\r\n\
                     Content-Type: application/json\r\n\
                     {cors_origin}Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("POST /api/chia/beacon?") || req.starts_with("POST /api/chia/beacon ") {
                // 🔦 The SpacePhone's beacon switch (chia_beacon_switch.rs):
                // `on=1` lets this node write its welcome-room beacon on its
                // network from the publisher's next tick, `on=0` stops it,
                // and either is remembered for that network alone. Behind
                // the wallet switch's gate: only this machine's own game
                // page may ask.
                let target = req.split_whitespace().nth(1).unwrap_or("");
                let host_header = header_value(&req, "host");
                let local = chia_wallet_switch::local_page(origin_header.as_deref(), host_header.as_deref(), bound_port);
                // An on names the network and the node it was confirmed
                // for, and is taken only by that node on that network.
                let node_id = hub_clone.fingerprint.lock().unwrap().iroh_node_id.clone();
                let (status, body) = match chia_beacon_switch::beacon_gate(local, target, chia_network::net(), &node_id) {
                    Ok(on) => turn_beacon(&hub_clone, on),
                    Err(refused) => refused,
                };
                let body = body.to_string();
                let response = format!(
                    "HTTP/1.1 {status}\r\n\
                     Content-Type: application/json\r\n\
                     {cors_origin}Content-Length: {}\r\n\
                     Connection: close\r\n\r\n\
                     {body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else if req.starts_with("OPTIONS ") {
                // Access-Control-Allow-Private-Network answers Chromium PNA/LNA
                // preflights when a public-origin page dials this loopback API
                // (harmless for loopback-origin pages, which skip the gate).
                let response = format!(
                    "HTTP/1.1 204 No Content\r\n\
                     {}Access-Control-Allow-Methods: GET, HEAD, POST, OPTIONS\r\n\
                     Access-Control-Allow-Headers: *\r\n\
                     Access-Control-Allow-Private-Network: true\r\n\
                     Connection: close\r\n\r\n",
                    cors_origin
                );
                let _ = socket.write_all(response.as_bytes()).await;
            } else {
                // With the API's CORS answer, so a page that asks an older
                // node for a route it lacks reads the 404 (and can say the
                // node is older) instead of a failed fetch.
                let response = format!(
                    "HTTP/1.1 404 No Found\r\n\
                     {cors_origin}Connection: close\r\n\r\n"
                );
                let _ = socket.write_all(response.as_bytes()).await;
            }
        });
    }
}
