//! 🏦 The SSF wallet switch: the SpacePhone Bank turns the node's Chia wallet
//! on (#335 stage 1; amends #231 D3).
//!
//! Until this switch, a node held a Chia wallet only when it was started with
//! `SSF_CHIA_LANE=1` in its environment, which a player of the desktop app
//! never sees. The switch moved into the game: the Bank's TURN ON (CREATE the
//! first time, when no identity is on disk) loads the wallet, minting its
//! 24-word identity ([`IDENTITY_FILE`]) once, and the node remembers the
//! choice in [`SWITCH_FILE`] beside it, so it is back on at the next start.
//! A raw seed from before the words ([`LEGACY_SEED_FILE`]) is retired when
//! the wallet turns on, and a new wallet made from 24 words takes its place.
//!
//! 🆕 On a test network the wallet is on unless the player turned it off: a
//! node that finds no switch file at its start (nobody has turned the switch
//! on this network) loads the wallet by itself, minting it when none is on
//! disk, and saves the switch on with a mark that says so ([`starts_unasked`],
//! [`SwitchFile::auto`]). The Bank then says how the wallet came on, and its
//! TURN OFF holds from the next start, as for any wallet. Without a wallet a
//! station can read the Phone Book but cannot list itself or knock, and since
//! stage 4 PR 12 the wallet pays for neither. Off a test network nothing
//! changes: a wallet there is made at the player's word in the desktop app, by
//! the Bank's CREATE or by ACCESS's LET FRIENDS FIND ME (the page's findMe.ts),
//! which asks the same switch and names the node and the network it was
//! confirmed for ([`turn_gate`]). A raw seed from before the words is left to
//! the Bank's CREATE alone, with its warning: replacing a wallet is never done
//! unasked.
//!
//! The environment still decides first. `SSF_CHIA_LANE=1` holds the wallet on
//! for that run (and is not remembered); any other non-empty value holds it
//! off, and the Bank cannot override that (`SSF_CHIA_LANE=0` is the
//! operator's hard off switch); unset or empty leaves it to the Bank's switch.
//! A node built without `chia-publish` holds no wallet whatever is set.
//! Chia off on this computer (chia_strict.rs: `SSF_NO_CHIA_LANE`, or the
//! Chia switch in the SpacePhone's Network settings) wins over all of it:
//! off at the start, the wallet does not load, even with `SSF_CHIA_LANE=1`,
//! and the Bank's TURN ON is refused ([`STRICT_WORDS`],
//! [`SETTING_STRICT_WORDS`]). A wallet loaded before Chia is turned off in
//! the game stays loaded until the node stops, and publishes nothing.
//!
//! On is hot: the node loads the wallet, restores its lease and starts the
//! publisher without a restart. Off is cold: it is remembered and takes effect
//! at the next start, because the publisher cannot stop in the middle of a
//! run, and spends it already sent are settled by the lease either way.
//!
//! 🏦 BACK UP: while the wallet is on and its words are not marked saved, the
//! Bank shows the 24 words (`POST /api/chia/words`) and records the player's
//! "I saved them" ([`SAVED_FILE`], `POST /api/chia/words/saved?key=`). Only
//! a browser page whose exact origin the operator lists in
//! `SSF_BANK_DEV_PAGES` ([`dev_pages`]) may ask ([`app_page`]); the desktop
//! app's own page may not, because the app shows the words in its own
//! window. Once saved, the page never shows them again.
//!
//! 🖥️ The desktop app can ask too, over the spawned node's own stdin and
//! stdout (shell_channel.rs), with the same rules ([`Asker::Shell`]). While
//! its channel is on, the page reveal and the page's saved mark are refused
//! on every network ([`page_allowed`]), and a reveal arms only the saved mark
//! of whoever asked for it.
//!
//! 🔒 Once saved, the node also locks the identity file with this computer's
//! store where it has one (chia_at_rest.rs: Windows DPAPI; on a Mac, a key
//! in the user's login keychain), and the fingerprint
//! says how the file keeps its key ([`AtRest`]).
//!
//! ⛓️ The SSF wallet starts, turns and reads alike on every Chia network
//! (chia_network.rs). What differs off a test network (mainnet) is who may
//! see the words and when a wallet is made. The page reveal of the 24 words
//! is refused there for good ([`WordsRefusal::NativeOnly`]), before anything
//! is read, whatever `SSF_BANK_DEV_PAGES` names, so only the desktop app's
//! own window shows them. A new wallet is made there only while the desktop
//! app's channel is live ([`may_mint`], shell_channel::live: a channel whose
//! app went away counts as off), so no wallet exists whose words nothing can
//! show; a wallet already on disk loads either way.
//!
//! Everything a decision rests on is a pure function here, so the startup
//! block, the loopback route and the fingerprint agree and are tested without
//! touching the process environment.

use std::ffi::OsStr;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// The Bank's switch, remembered beside the wallet's identity in the node's
/// data folder (its CWD, the same bare-path convention as `iroh_node_id.key`).
/// This file and the four below are per network: each is opened at
/// `ChiaNet::path(name)`, so a testnet "remembered on" never starts a wallet
/// on another network.
pub const SWITCH_FILE: &str = "chia_wallet.json";

/// The wallet's identity: 32 bytes of BIP39 entropy, its 24 words
/// (chia_wallet.rs mints it once; the only rewrite is the lock once its
/// words are saved, chia_at_rest.rs, which keeps the same wallet). Its presence the
/// Bank shows as TURN ON rather than CREATE: that wallet, and its address,
/// come back.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const IDENTITY_FILE: &str = "chia_identity.json";

/// A raw 32-byte seed from before the 24 words. Nothing writes it any more:
/// turning the wallet on archives it (`chia_identity.seed.retired-<unix>`)
/// and makes a new wallet from 24 words.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const LEGACY_SEED_FILE: &str = "chia_identity.seed";

/// The player's "I saved the 24 words", for one key fingerprint (never
/// anything secret). Deleting it brings the Bank's BACK UP back.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const SAVED_FILE: &str = "chia_words_saved.json";

/// The wallet lease's parking (chia_publish.rs), restored when the wallet
/// loads, before anything can spend from it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const LEASE_FILE: &str = "wallet_lease.json";

/// 🔒 How the identity file keeps its key on disk (its `protect`).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AtRest {
    /// In the clear (owner-only on Unix).
    #[default]
    None,
    /// Locked by Windows DPAPI to this Windows account on this PC.
    Dpapi,
    /// Locked with a key in this Mac user's login keychain
    /// (chia_at_rest/keychain_lock.rs).
    Keychain,
}

/// What the node's environment says about the wallet, read once.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnvSwitch {
    /// `SSF_CHIA_LANE` unset or empty: the Bank's switch decides.
    Unset,
    /// `SSF_CHIA_LANE=1`: on for this run, whatever the switch says.
    On,
    /// Any other value: off, and the Bank cannot turn it on.
    Off,
}

/// Classify a raw `SSF_CHIA_LANE` value. Exactly `1` is on, as it always was;
/// anything else that is set (`0`, `true`, a stray space) is off, so nothing
/// that kept a node off before turns it on now.
pub fn env_switch_of(raw: Option<&OsStr>) -> EnvSwitch {
    match raw {
        None => EnvSwitch::Unset,
        Some(v) if v.is_empty() => EnvSwitch::Unset,
        Some(v) if v == OsStr::new("1") => EnvSwitch::On,
        Some(_) => EnvSwitch::Off,
    }
}

/// The process's `SSF_CHIA_LANE`, read once: the startup line, the startup
/// block, the route and the fingerprint all see the same value.
pub fn env_switch() -> EnvSwitch {
    static ENV: std::sync::OnceLock<EnvSwitch> = std::sync::OnceLock::new();
    *ENV.get_or_init(|| env_switch_of(std::env::var_os("SSF_CHIA_LANE").as_deref()))
}

/// Whether the wallet loads when the node starts: never while Chia is off
/// (`strict`, chia_strict.rs), then the environment, then the switch the
/// Bank remembered.
pub fn starts_on(built: bool, strict: bool, env: EnvSwitch, remembered: bool) -> bool {
    built
        && !strict
        && match env {
            EnvSwitch::On => true,
            EnvSwitch::Off => false,
            EnvSwitch::Unset => remembered,
        }
}

/// A build without the `chia-publish` feature.
pub const UNBUILT_WORDS: &str = "this build of the node only reads the chain, so it cannot hold a wallet";
/// `SSF_CHIA_LANE` holds the wallet off.
pub const OFF_WORDS: &str =
    "the SSF wallet is switched off on this node by SSF_CHIA_LANE in its environment; the Bank cannot turn it on";
/// `SSF_CHIA_LANE=1` holds the wallet on.
pub const HELD_WORDS: &str =
    "SSF_CHIA_LANE=1 in the node's environment holds the SSF wallet on; start the node without it to let the Bank turn it off";
/// `SSF_NO_CHIA_LANE` holds Chia off on this computer, the wallet with it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const STRICT_WORDS: &str =
    "Chia is off on this computer (SSF_NO_CHIA_LANE in the node's environment), so the Bank cannot turn the SSF wallet on";
/// The Chia switch in the SpacePhone's Network settings holds Chia off on
/// this computer, the wallet with it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const SETTING_STRICT_WORDS: &str =
    "Chia is off on this computer (the Chia switch in the SpacePhone's Network settings), so the Bank cannot turn the SSF wallet on";

/// Why a turn the Bank asked for is refused, or `None` when it may go ahead.
/// Turning off while the environment holds it off only clears the switch,
/// and turning on while it is held on only remembers it: both are allowed.
/// While Chia is off (`strict` names what holds it off, chia_strict.rs)
/// turning on is refused whatever `SSF_CHIA_LANE` says, and turning off
/// only clears the switch.
pub fn turn_refusal(built: bool, strict: Option<crate::chia_strict::OffSource>, env: EnvSwitch, on: bool) -> Option<&'static str> {
    if !built {
        return Some(UNBUILT_WORDS);
    }
    if let Some(source) = strict {
        return on.then_some(match source {
            crate::chia_strict::OffSource::Env => STRICT_WORDS,
            crate::chia_strict::OffSource::Setting => SETTING_STRICT_WORDS,
        });
    }
    match (env, on) {
        (EnvSwitch::Off, true) => Some(OFF_WORDS),
        (EnvSwitch::On, false) => Some(HELD_WORDS),
        _ => None,
    }
}

/// The line the node prints when Chia is turned off in the game while a
/// wallet is loaded (main.rs `turn_lane`): the wallet stays loaded, and its
/// publisher asks first at every tick, so it publishes nothing.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const HOT_OFF_WALLET_WORDS: &str =
    "🏦 SSF wallet: Chia is off on this computer, so the wallet publishes nothing; it stays loaded until the node stops";

/// What the faucet dish says when the node holds no wallet, for `doing`
/// ("take or give", "take a mojo", "give"): where the switch is, what holds
/// it off, or, where the Bank cannot bring one on (`turnable` is
/// [`bank_can_turn_on`]: false off a test network with no live desktop app
/// channel and no wallet on disk), who makes one on `net`.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn no_wallet_words(env: EnvSwitch, net: crate::chia_network::ChiaNet, turnable: bool, doing: &str) -> String {
    match env {
        EnvSwitch::Off => format!(
            "this node's SSF wallet is switched off (SSF_CHIA_LANE in its environment), so it cannot {doing}"
        ),
        _ if !turnable => format!(
            "this node holds no SSF wallet, and on {} it makes a new one only when the Star Station desktop app started it, so it cannot {doing}",
            net.name()
        ),
        _ => format!("this node's SSF wallet is not on yet: turn it on in the SpacePhone's 🏦 BANK to {doing}"),
    }
}

/// The switch file's contents.
#[derive(Serialize, Deserialize, Debug, Default, Clone, PartialEq, Eq)]
pub struct SwitchFile {
    pub on: bool,
    /// When it was last turned, unix seconds (for the operator reading it).
    #[serde(default)]
    pub at: u64,
    /// On, and the node turned it on by itself at a start that found no
    /// switch file ([`starts_unasked`]); no turn in the Bank has been saved
    /// since. An older node reads the file without it, as on.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto: bool,
}

/// What the switch file says, or `Ok(None)` when there is none: nobody has
/// turned the switch on this network, in the Bank or by a start of the node
/// ([`starts_unasked`]). `Err` with the reason when it exists and cannot be
/// read, so the node starts with the wallet off and says why rather than
/// guessing.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn chosen(path: &Path) -> Result<Option<SwitchFile>, String> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<SwitchFile>(&bytes)
            .map(Some)
            .map_err(|e| format!("{} is not a wallet switch the node can read ({e})", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{} cannot be read ({e})", path.display())),
    }
}

/// Whether the switch file says on ([`chosen`]): `Ok(false)` when there is
/// none. For the tests: the node asks [`chosen`], since on a test network
/// no file is not an off ([`starts_unasked`], [`after_failed_turn`]).
#[cfg(test)]
pub fn remembered(path: &Path) -> Result<bool, String> {
    chosen(path).map(|file| file.is_some_and(|f| f.on))
}

/// What the switch file says at startup ([`chosen`]), or `Ok(None)` unread
/// while Chia is off on this computer (`strict`): the wallet does not start
/// whatever the file says ([`starts_on`], [`starts_unasked`]), and the
/// Bank's view of a wallet that is not loaded never shows it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn chosen_at_start(path: &Path, strict: bool) -> Result<Option<SwitchFile>, String> {
    if strict {
        return Ok(None);
    }
    chosen(path)
}

/// 🆕 Whether the node turns its SSF wallet on by itself at this start: on a
/// test network, with Chia on, `SSF_CHIA_LANE` unset, and no switch file
/// (`chosen` is [`chosen_at_start`]'s answer: a file that says off holds,
/// and one that cannot be read counts as off, so the caller never asks with
/// it). Never where the only wallet on disk is a raw seed from before the 24
/// words (`legacy_only`): turning on would retire it for a new wallet at a
/// new address, which the Bank's CREATE does with a warning and a start
/// does not do unasked. Off a test network a wallet is made only for the
/// desktop app that can show its words ([`may_mint`]), at the player's word: by
/// the Bank's CREATE or by ACCESS's LET FRIENDS FIND ME.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn starts_unasked(test_net: bool, strict: bool, env: EnvSwitch, chosen: Option<&SwitchFile>, legacy_only: bool) -> bool {
    test_net && !strict && env == EnvSwitch::Unset && chosen.is_none() && !legacy_only
}

/// 🆕 The node's line at a start that turned the wallet on unasked
/// ([`starts_unasked`]). `minted`: this start made the wallet; otherwise one
/// from before was on disk and came back.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn unasked_line(net_name: &str, minted: bool) -> String {
    let which = if minted { "this start made one, from 24 words" } else { "the one on disk came back" };
    format!(
        "🏦 SSF wallet: on by itself — on {net_name} a node keeps an SSF wallet unless it is turned off in the SpacePhone's Bank, and no choice was saved here, so {which}; TURN OFF in the Bank holds from the next start"
    )
}

/// 🆕 The memo after a start that turned the wallet on unasked tried to
/// save the switch ([`remember_unasked`]). Saved: on, with the mark. Not
/// saved: what the file now holds, read back (`reread`), since a failed
/// save can still have landed. With no file the next start decides as this
/// one did, so the wallet comes back and the memo says on; a file that
/// cannot be read starts it off, and the memo carries why.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn unasked_memo(saved: Result<(), String>, reread: impl FnOnce() -> Result<Option<SwitchFile>, String>) -> SwitchMemo {
    let on = SwitchMemo { remembered: true, error: None, auto: true };
    match saved {
        Ok(()) => on,
        Err(_) => match reread() {
            Ok(None) => on,
            Ok(Some(file)) => SwitchMemo { remembered: file.on, error: None, auto: file.on && file.auto },
            Err(why) => SwitchMemo { remembered: false, error: Some(why), auto: false },
        },
    }
}

/// 🆕 Whether the memo keeps the unasked mark after a Bank turn's save
/// failed: only where the switch still reads on (`remembered`,
/// [`after_failed_save`]'s answer) and the file, read back, still carries
/// the mark. A file that cannot be read keeps what the memo held.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn auto_after_failed_save(remembered: bool, reread: Result<Option<SwitchFile>, String>, previous: bool) -> bool {
    remembered
        && match reread {
            Ok(file) => file.is_some_and(|f| f.on && f.auto),
            Err(_) => previous,
        }
}

/// Remember the switch as the Bank turned it: written whole (a temporary
/// file renamed over it), owner-only, like every file beside the identity.
/// It carries no [`SwitchFile::auto`]: a turn in the Bank is the player's.
#[cfg(feature = "chia-publish")]
pub fn remember(path: &Path, on: bool, now: u64) -> std::io::Result<()> {
    save(path, &SwitchFile { on, at: now, auto: false })
}

/// 🆕 Remember the switch on after a start that turned the wallet on
/// unasked ([`starts_unasked`]), with the mark that says so.
#[cfg(feature = "chia-publish")]
pub fn remember_unasked(path: &Path, now: u64) -> std::io::Result<()> {
    save(path, &SwitchFile { on: true, at: now, auto: true })
}

#[cfg(feature = "chia-publish")]
fn save(path: &Path, file: &SwitchFile) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(file).map_err(std::io::Error::other)?;
    crate::chia_contact::write_private(path, &bytes)
}

/// Remember the switch off, for the Bank's TURN OFF: `Ok(true)` when the
/// file was written. While Chia is off on this computer (`strict`), off a
/// test network, a missing file already reads as off ([`remembered`]), so
/// none is created. On a test network (`test_net`) a missing file is no
/// off: the next start with Chia on would turn the wallet on unasked
/// ([`starts_unasked`]), so the off is saved there even while Chia is off.
/// An existing `chia_wallet.json` is saved off while Chia is off on every
/// network, and that is deliberate: the player's off then holds at the next
/// start with Chia on, unless `SSF_CHIA_LANE=1` is in the node's
/// environment there, which turns the wallet on whatever the switch says
/// ([`starts_on`], [`turned_off_line`]). If that save fails, the Bank's
/// route reads the file back to say what it now holds
/// ([`after_failed_save`]). So with Chia off, a TURN OFF still writes this
/// Chia file, and may read it.
#[cfg(feature = "chia-publish")]
pub fn remember_off(path: &Path, strict: bool, test_net: bool, now: u64) -> std::io::Result<bool> {
    if strict && !test_net && !path.try_exists().unwrap_or(true) {
        return Ok(false);
    }
    remember(path, false, now).map(|()| true)
}

/// What the switch holds after a save of `target` failed with `err`, and how
/// to say so: read back from the file (`reread`), because a failed save does
/// not show the old value is still there (the replace can land and the
/// directory sync after it fail). Unreadable, the memo keeps `previous` and
/// says it does not know. While Chia is off on this computer (`strict`) with
/// `SSF_CHIA_LANE=1` (`env`), an off written but not confirmed is said of
/// the switch, not the wallet: the environment still turns the wallet on at
/// a start with Chia on, whatever the switch says ([`starts_on`],
/// [`STILL_ON_WORDS`]).
pub fn after_failed_save(
    target: bool,
    err: &str,
    reread: Result<bool, String>,
    previous: bool,
    strict: bool,
    env: EnvSwitch,
) -> (bool, String) {
    match reread {
        Ok(false) if !target && strict && env == EnvSwitch::On => (
            false,
            format!("the switch was written but not confirmed on disk ({err}), so it should read off at the next start, but {STILL_ON_WORDS}"),
        ),
        Ok(now) if now == target => (
            now,
            format!(
                "the switch was written but not confirmed on disk ({err}), so the wallet should {} at the next start",
                if target { "come back on" } else { "stay off" }
            ),
        ),
        Ok(now) => (
            now,
            format!(
                "the switch could not be saved ({err}), so the wallet {} at the next start",
                if now { "comes back on" } else { "starts off" }
            ),
        ),
        Err(read) => (
            previous,
            format!("the switch could not be saved ({err}) or read back ({read}), so whether the wallet is on at the next start is not known"),
        ),
    }
}

/// 🆕 What the memo holds after a Bank turn's save of `target` failed with
/// `err`, and how to say so: `(remembered, auto, why)`. The file is read
/// back whole (`reread`, [`chosen`]), because no file is not an off where a
/// start turns the wallet on unasked. `unasked_without` is
/// [`starts_unasked`] of this node at a start with Chia on and no switch
/// file: there, with no file read back (the unasked start's own save never
/// landed, or the file went since), the next start decides as that one did
/// and the wallet comes back on with the mark, whatever was asked, so an
/// off is never said to hold (#436 review). Every other case is
/// [`after_failed_save`]'s, the mark kept as [`auto_after_failed_save`]
/// says. `previous` is the memo's `(remembered, auto)` before the turn.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn after_failed_turn(
    target: bool,
    err: &str,
    reread: Result<Option<SwitchFile>, String>,
    previous: (bool, bool),
    strict: bool,
    env: EnvSwitch,
    unasked_without: bool,
) -> (bool, bool, String) {
    if unasked_without && matches!(reread, Ok(None)) {
        let off = if target { "" } else { "the off does not hold: " };
        return (
            true,
            true,
            format!(
                "the switch could not be saved ({err}), and with no switch file this node turns the wallet on by itself, so {off}the wallet comes back on at the next start with Chia on"
            ),
        );
    }
    let says_on = reread.as_ref().map(|file| file.as_ref().is_some_and(|f| f.on)).map_err(Clone::clone);
    let (remembered, why) = after_failed_save(target, err, says_on, previous.0, strict, env);
    (remembered, auto_after_failed_save(remembered, reread, previous.1), why)
}

/// What `SSF_CHIA_LANE=1` does at a start with Chia on (no
/// `SSF_NO_CHIA_LANE`, and the Chia switch in the SpacePhone's Network
/// settings on, chia_strict.rs), whatever the Bank's switch says
/// ([`starts_on`]): said where a TURN OFF would otherwise read as an off at
/// that start ([`turned_off_line`], [`after_failed_save`]), so remembering
/// the switch off is never said as overriding the environment. A start
/// without `SSF_NO_CHIA_LANE` alone is not one: the in-game switch can hold
/// Chia off there.
pub const STILL_ON_WORDS: &str =
    "SSF_CHIA_LANE=1 in the node's environment still turns the wallet on at a start with Chia on";

/// The line the node prints once the Bank's TURN OFF is saved
/// ([`remember_off`]), while Chia is off on this computer (`strict`) or not,
/// with `SSF_CHIA_LANE` read as `env`, and `loaded` whether a wallet is
/// loaded this run. Off is cold: a wallet loaded this run stays on until the
/// node stops. While Chia is off it publishes nothing: one is loaded then
/// only where Chia was turned off in the game after it loaded
/// (chia_strict.rs), and it stays loaded until the node stops. None is
/// loaded while the turn never brought one on this run (`SSF_CHIA_LANE`
/// holding it off, the Bank's switch off at the start, or Chia off at the
/// start). Whether the wallet comes on at the next start with Chia on is
/// [`starts_on`] with the switch off, and `SSF_CHIA_LANE=1` turns it on
/// there whatever the switch says ([`STILL_ON_WORDS`]). Without Chia off,
/// `SSF_CHIA_LANE=1` refuses the turn before this ([`turn_refusal`]); its
/// line is here so that every case says what that start does.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn turned_off_line(strict: bool, env: EnvSwitch, loaded: bool) -> String {
    let now = match (strict, loaded) {
        (true, true) => "Chia is off on this computer, so it publishes nothing; it stays loaded until the node stops",
        (true, false) => "Chia is off on this computer, so it is not on",
        (false, true) => "it stays on until the node stops",
        (false, false) => "it is not on",
    };
    if starts_on(true, false, env, false) {
        format!("🏦 SSF wallet: turned off in the Bank — {now}; the Bank's switch is off, but {STILL_ON_WORDS}")
    } else if loaded {
        format!("🏦 SSF wallet: turned off in the Bank — {now} and does not come back at the next start")
    } else {
        format!("🏦 SSF wallet: turned off in the Bank — {now}, and it does not come back at the next start")
    }
}

/// The route's answer to a turn: its status line and body, with the switch's
/// view after the turn as `wallet` (the Bank reads `ok` and `error`; the view
/// rides along for anything that wants the state without a second request).
pub fn turn_answer(turned: Result<(), String>, wallet: &WalletSwitch) -> (&'static str, serde_json::Value) {
    match turned {
        Ok(()) => ("200 OK", serde_json::json!({ "ok": true, "wallet": wallet })),
        Err(error) => ("409 Conflict", serde_json::json!({ "ok": false, "error": error, "wallet": wallet })),
    }
}

/// The switch's state as the Bank reads it.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WalletState {
    /// The node was built without publishing.
    Unbuilt,
    /// `SSF_CHIA_LANE` holds it off.
    Off,
    /// Not on, and the Bank may turn it on.
    Ready,
    /// The wallet is loaded.
    On,
}

/// 🏦 The SSF wallet switch in the loopback fingerprint (`chia_wallet`), for
/// this machine's own Bank app: which state, and the facts its words need.
/// Always compiled, like the fingerprint that carries it.
/// Never carries the words, the entropy, the key fingerprint or an old
/// address: only flags.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct WalletSwitch {
    pub state: WalletState,
    /// Ready: the 24-word identity from an earlier run is on disk, so turning
    /// on brings back that wallet and its address rather than minting a new one.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub seed: bool,
    /// Ready, with no identity: a raw seed from before the 24 words is on
    /// disk, and turning on retires it for a new wallet at a new address.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub legacy: bool,
    /// On: it is back on at the node's next start (the switch is remembered,
    /// or `SSF_CHIA_LANE=1` holds it on).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub stays: bool,
    /// On: `SSF_CHIA_LANE=1` holds it on, so the Bank cannot turn it off.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub held: bool,
    /// On, and not `held`: the node turned it on by itself at a start that
    /// found no choice saved ([`starts_unasked`]), and no turn in the Bank
    /// has been saved since. The Bank says so. An older node never sends it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto: bool,
    /// On: the wallet is made from 24 words the node keeps, so the Bank can
    /// back them up. Ready: turning on makes (or loads) a wallet from 24
    /// words, so CREATE can promise them. The capability marker: an older
    /// node never sends it, and its CREATE makes a raw seed.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub mnemonic: bool,
    /// On, with `mnemonic`: the player marked these words saved, so the Bank
    /// stops asking and never shows them again.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub backed_up: bool,
    /// On: this run's load retired a raw-seed wallet, so the address is new.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reminted: bool,
    /// On, with `mnemonic`: how the wallet's file keeps its key on disk.
    /// An older node never sends it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at_rest: Option<AtRest>,
    /// On, with the file in the clear: the lock it gets once its words are
    /// saved (the next start retries one that did not land). None when this
    /// computer has no store or `SSF_WALLET_AT_REST=none`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at_rest_next: Option<AtRest>,
    /// On: this run locked the file, so copies of the folder made before
    /// still hold the key in the clear.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub rewrapped: bool,
    /// Why the last turn failed, in the node's words (Ready or On only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Who can show the 24 words of this node's wallet ([`backup_of`]): a
    /// hint for the page, never a secret. An older node never sends it.
    #[serde(default)]
    pub backup: Backup,
}

/// 🖥️ Who shows the 24 words, as the fingerprint says it.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Backup {
    /// The desktop app, over its channel: the page reveal is refused.
    Native,
    /// A page whose origin `SSF_BANK_DEV_PAGES` names, on a test network
    /// with no channel. The desktop app's own page is never shown the words
    /// ([`app_page`]); the Bank there says why.
    Page,
    /// Neither: a network that is not a test network, with no channel.
    #[default]
    None,
}

/// The fingerprint's [`Backup`]: `native` while the desktop app's channel is
/// on, `page` on a test network without it, `none` otherwise.
pub fn backup_of(test_net: bool, channel: bool) -> Backup {
    if channel {
        Backup::Native
    } else if test_net {
        Backup::Page
    } else {
        Backup::None
    }
}

/// The node's memory of the switch between turns: whether the file says on,
/// why the last turn (or the load at startup) failed, and whether the on is
/// the node's own, from a start that turned the wallet on unasked
/// ([`SwitchFile::auto`]).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SwitchMemo {
    pub remembered: bool,
    pub error: Option<String>,
    pub auto: bool,
}

/// What the node knows of the wallet's files and key for the fingerprint:
/// the files on disk while it is not loaded, the hub's [`WalletMeta`] of the
/// loaded key while it is.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct KeyFacts {
    /// `chia_identity.json` is on disk.
    pub identity_on_disk: bool,
    /// `chia_identity.seed` is on disk.
    pub legacy_on_disk: bool,
    /// The loaded wallet came from the 24-word identity.
    pub mnemonic: bool,
    /// The saved-flag file holds the loaded key's fingerprint.
    pub backed_up: bool,
    /// This run's load retired a raw seed.
    pub reminted: bool,
    /// How the loaded wallet's file keeps its key on disk.
    pub at_rest: AtRest,
    /// The lock a file in the clear gets once its words are saved.
    pub at_rest_next: Option<AtRest>,
    /// This run locked the loaded wallet's file.
    pub rewrapped: bool,
}

/// The fingerprint's view, from the facts the node holds. `backup` rides in
/// every state ([`backup_of`]).
pub fn view(built: bool, env: EnvSwitch, loaded: bool, memo: &SwitchMemo, facts: &KeyFacts, backup: Backup) -> WalletSwitch {
    let state = if !built {
        WalletState::Unbuilt
    } else if loaded {
        WalletState::On
    } else if env == EnvSwitch::Off {
        WalletState::Off
    } else {
        WalletState::Ready
    };
    let on = state == WalletState::On;
    let ready = state == WalletState::Ready;
    WalletSwitch {
        state,
        seed: ready && facts.identity_on_disk,
        legacy: ready && !facts.identity_on_disk && facts.legacy_on_disk,
        stays: on && (env == EnvSwitch::On || memo.remembered),
        held: on && env == EnvSwitch::On,
        auto: on && env != EnvSwitch::On && memo.auto,
        // Every wallet this build turns on comes from 24 words.
        mnemonic: ready || (on && facts.mnemonic),
        backed_up: on && facts.mnemonic && facts.backed_up,
        reminted: on && facts.reminted,
        at_rest: (on && facts.mnemonic).then_some(facts.at_rest),
        at_rest_next: (on && facts.mnemonic && facts.at_rest == AtRest::None).then_some(facts.at_rest_next).flatten(),
        rewrapped: on && facts.mnemonic && facts.rewrapped,
        error: matches!(state, WalletState::Ready | WalletState::On).then(|| memo.error.clone()).flatten(),
        backup,
    }
}

/// What the page asks of the route: the turn, and where it names them, the
/// network its player confirmed an on for, by its id
/// (`chia_network::ChiaNet::id`), and the node, by its iroh node id.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TurnAsk<'a> {
    pub on: bool,
    pub confirmed_for: Option<(&'a str, &'a str)>,
}

/// The route's query: `on=1` turns the wallet on, `on=0` off, nothing else.
/// An on may name what it was confirmed for, as LIST ME's does
/// (`on=1&net=<network id>&node=<iroh node id>`): both, in this order. The
/// step LET FRIENDS FIND ME in the SpacePhone's ACCESS names them (the page's
/// findMe.ts), whose one CONFIRM makes a wallet and then turns LIST ME on. The
/// Bank's own TURN ON does not.
pub fn turn_asked(target: &str) -> Option<TurnAsk<'_>> {
    let (path, query) = target.split_once('?')?;
    if path != "/api/chia/wallet" {
        return None;
    }
    match query {
        "on=1" => Some(TurnAsk { on: true, confirmed_for: None }),
        "on=0" => Some(TurnAsk { on: false, confirmed_for: None }),
        _ => {
            let (net, node) = query.strip_prefix("on=1&net=")?.split_once("&node=")?;
            let one_value = |value: &str| !value.contains(['&', '=']);
            (one_value(net) && one_value(node)).then_some(TurnAsk { on: true, confirmed_for: Some((net, node)) })
        }
    }
}

/// The route's refusal for a request from anything but this computer's own
/// game page ([`local_page`]).
pub const TURN_PAGE_ONLY: &str = "only this computer's own Star Station page can turn the SSF wallet";
/// The route's refusal for a query it does not know.
pub const TURN_BAD_ASK: &str = "ask with on=1 or on=0";
/// The route's refusal of an on confirmed for another node. ACCESS says this,
/// and the next one, after "Your SSF wallet could not be made:".
pub const TURN_OTHER_NODE: &str = "it was confirmed for another node than the one that answers now";
/// The route's refusal of an on confirmed for another network than this node
/// runs on.
pub fn turn_other_network(net: crate::chia_network::ChiaNet) -> String {
    format!("it was confirmed for another network than the one the node on your computer runs on now ({})", net.name())
}

/// The route's gate and query: `Ok(on)` for a turn to make, or the refusal's
/// status and body. `local` is [`local_page`]. An on that names the network
/// and the node its player read the warning of is taken only by that node on
/// that network (`net`, `node_id`: this node's own): one started at the same
/// port meanwhile, or on another network, makes no wallet nobody confirmed
/// there. An off, and the Bank's on, name neither.
pub fn turn_gate(local: bool, target: &str, net: crate::chia_network::ChiaNet, node_id: &str) -> Result<bool, (&'static str, serde_json::Value)> {
    let refused = |status: &'static str, error: &str| Err((status, serde_json::json!({ "ok": false, "error": error })));
    if !local {
        return refused("403 Forbidden", TURN_PAGE_ONLY);
    }
    let Some(ask) = turn_asked(target) else {
        return refused("400 Bad Request", TURN_BAD_ASK);
    };
    match ask.confirmed_for {
        Some((asked, _)) if asked != net.id() => refused("409 Conflict", &turn_other_network(net)),
        Some((_, asked)) if asked != node_id => refused("409 Conflict", TURN_OTHER_NODE),
        _ => Ok(ask.on),
    }
}

/// Whether a request to turn the wallet comes from this machine's own game
/// page. Its Origin must be a loopback page or the desktop app's WebView,
/// never a web origin `SSF_ALLOWED_ORIGINS` lets read the API, and never
/// missing (a local process may read the fingerprint, but turning a wallet on
/// is the player's tap). Its Host must be a loopback name on the API's own
/// port: a page that re-bound its own domain to 127.0.0.1 sends that domain.
pub fn local_page(origin: Option<&str>, host: Option<&str>, port: u16) -> bool {
    let (Some(origin), Some(host)) = (origin, host) else {
        return false;
    };
    let origin = origin.trim();
    let page_ok = if origin.eq_ignore_ascii_case("tauri://localhost") {
        true
    } else {
        // Browsers send the scheme in lower case; read it case-blind anyway.
        let after = |scheme: &str| {
            origin
                .get(..scheme.len())
                .filter(|p| p.eq_ignore_ascii_case(scheme))
                .map(|_| &origin[scheme.len()..])
        };
        let rest = after("http://").or_else(|| after("https://")).unwrap_or("");
        // An Origin is scheme://host[:port], with no path. `tauri.localhost`
        // is the desktop app's page only on Windows, where WebView2 serves it
        // with no port; elsewhere the app is `tauri://localhost`, and a
        // browser that sends `tauri.localhost` to DNS could be answered with
        // any site, so the name is not taken there.
        match loopback_host_port(rest) {
            Some((name, port)) => {
                (cfg!(windows) && port.is_none() && name.eq_ignore_ascii_case("tauri.localhost")) || is_loopback_name(name)
            }
            None => false,
        }
    };
    page_ok && is_local_host(host, port)
}

/// Whether `host`, as a request names where it goes, is this computer's own
/// `port`. (A name that a website had pointed here is not.)
pub fn is_local_host(host: &str, port: u16) -> bool {
    matches!(loopback_host_port(host.trim()), Some((name, Some(p))) if is_loopback_name(name) && p == port)
}

/// 🏦 BACK UP: the Bank's two words routes, both `POST` with no body and no
/// custom header (simple requests, no preflight), and deliberately outside
/// `/api/chia/wallet`, so the switch's route never answers them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WordsAsk {
    /// `POST /api/chia/words`: show the 24 words of the loaded wallet.
    Reveal,
    /// `POST /api/chia/words/saved?key=<fingerprint>`: the player saved the
    /// words of that key.
    Saved(u32),
}

/// Whether a request target belongs to the words routes (and is answered by
/// them, with a 400 when it asks for nothing they know).
pub fn is_words_target(target: &str) -> bool {
    target == "/api/chia/words" || target.starts_with("/api/chia/words/") || target.starts_with("/api/chia/words?")
}

/// The words route's ask: the reveal with no query, or the saved mark with
/// exactly one `key`, decimal digits only, that fits a u32.
pub fn words_asked(target: &str) -> Option<WordsAsk> {
    if target == "/api/chia/words" {
        return Some(WordsAsk::Reveal);
    }
    let digits = target.strip_prefix("/api/chia/words/saved?key=")?;
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse::<u32>().ok().map(WordsAsk::Saved)
}

/// The exact origins of browser pages the operator lets show the 24 words
/// (`SSF_BANK_DEV_PAGES`, comma-separated, such as `http://localhost:5173`
/// for `tauri dev` or vite). Unset, no page may: the desktop app shows the
/// words in its own window, never through a page.
pub fn dev_pages_of(raw: Option<&OsStr>) -> Vec<String> {
    raw.and_then(OsStr::to_str)
        .map(|s| {
            s.split(',')
                .map(|o| o.trim().trim_end_matches('/'))
                .filter(|o| !o.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// The process's `SSF_BANK_DEV_PAGES`, read once, like `SSF_CHIA_LANE`.
pub fn dev_pages() -> &'static [String] {
    static PAGES: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    PAGES.get_or_init(|| dev_pages_of(std::env::var_os("SSF_BANK_DEV_PAGES").as_deref()))
}

/// Whether a words request comes from a page the operator named: stricter
/// than [`local_page`] (whose Host and port rules it keeps), it takes only an
/// origin listed exactly (case-blind) in `dev_pages` (`SSF_BANK_DEV_PAGES`).
/// A loopback page on another port (another project's dev server, a
/// notebook) never reads the words unless the operator names it.
///
/// The desktop app's own page (`tauri://localhost`, or
/// `http(s)://tauri.localhost` on Windows) is not taken: the app shows the
/// words in its own backup window, over its channel to the node it started,
/// and never through this route. Any program on this computer can send
/// those two origins, so taking them would let it read the words.
///
/// Known gap, accepted for testnet, and only where the operator lists a
/// page: any program on this computer, of any OS account, can send that
/// page's origin too. A page off a test network, or any page while the
/// desktop app's channel is on, is refused before this check
/// ([`words_gate`]). The channel never runs it.
pub fn app_page(origin: Option<&str>, host: Option<&str>, port: u16, dev_pages: &[String]) -> bool {
    if !local_page(origin, host, port) {
        return false;
    }
    let Some(origin) = origin.map(str::trim) else {
        return false;
    };
    dev_pages.iter().any(|d| d.eq_ignore_ascii_case(origin))
}

/// The head of every words-route answer: never cached, never sniffed, and
/// readable only by `allow_origin` (the origin [`app_page`] accepted, or for
/// its refusal the one the API grants), never a wider rule.
pub fn words_reply_head(status: &str, allow_origin: Option<&str>, len: usize) -> String {
    let cors = match allow_origin {
        Some(o) if !o.is_empty() && !o.bytes().any(|b| b.is_ascii_control()) => {
            format!("Access-Control-Allow-Origin: {o}\r\n")
        }
        _ => String::new(),
    };
    format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: application/json\r\n\
         Cache-Control: no-store\r\n\
         X-Content-Type-Options: nosniff\r\n\
         {cors}Vary: Origin\r\n\
         Content-Length: {len}\r\n\
         Connection: close\r\n\r\n"
    )
}

/// The words routes' refusals, in the Bank's words (a read-only build
/// answers every ask that passes the gate with [`UNBUILT_WORDS`]).
pub const BACKUP_PAGE_ONLY: &str = "this page cannot be shown the 24 words: the Star Station desktop app shows them \
     in its own window (a browser page needs its origin in SSF_BANK_DEV_PAGES in the node's environment)";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_TURNING: &str = "the wallet is turning; tap SHOW again in a moment";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_NOT_ON: &str = "the SSF wallet is not on, so there are no words to show";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_SAVED: &str = "these words were marked saved, so the Bank does not show them again";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_MISMATCH: &str = "the words on disk do not make the wallet in use, so they are not shown";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_KEY_CHANGED: &str = "the wallet changed since these words were shown; tap SHOW again";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_NOT_SHOWN: &str = "tap SHOW first: your node has not shown these words since it started";
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub const BACKUP_UNREADABLE: &str =
    "your node could not read its 24 words from chia_identity.json, so nothing is shown; the node's log says why";
/// Any page's words ask on a network that is not a test network, or on any
/// network while the desktop app's channel is on.
pub const BACKUP_NATIVE_ONLY: &str = "Only the desktop app shows these 24 words, in its own window. This page cannot.";
pub const BACKUP_BAD_ASK: &str = "ask /api/chia/words or /api/chia/words/saved?key=<fingerprint>";

/// The saved flag's contents: a key fingerprint, nothing secret.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct SavedFile {
    /// The key fingerprint whose words the player marked saved.
    pub key: u32,
    /// When, unix seconds (for the operator reading it).
    #[serde(default)]
    pub at: u64,
}

/// Whether the player marked the words of `key` saved: `Ok(false)` when
/// there is no flag, or it names another key (a wallet made since), `Err`
/// with the reason when it exists and cannot be read, which the caller
/// counts as not saved and says so.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn saved_for(path: &Path, key: u32) -> Result<bool, String> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<SavedFile>(&bytes)
            .map(|f| f.key == key)
            .map_err(|e| format!("{} is not a saved flag the node can read ({e})", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("{} cannot be read ({e})", path.display())),
    }
}

/// Remember that the words of `key` are saved: written whole, owner-only,
/// like the switch.
#[cfg(feature = "chia-publish")]
pub fn remember_saved(path: &Path, key: u32, now: u64) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(&SavedFile { key, at: now }).map_err(std::io::Error::other)?;
    crate::chia_contact::write_private(path, &bytes)
}

/// 🏦 What the hub keeps beside the loaded wallet key for the Bank (never
/// the words or the entropy): the fingerprint of its words, whether the
/// player marked them saved, whether this run's load retired a raw seed,
/// whether the page and the desktop app each showed the words since the
/// node started, how the file keeps its key, and whether this run locked it.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WalletMeta {
    pub fingerprint: u32,
    pub backed_up: bool,
    pub reminted: bool,
    /// The page showed the words this run: the page's I SAVED may follow.
    pub revealed_page: bool,
    /// The desktop app showed them over its channel: its saved mark may
    /// follow. Never armed by a page reveal, and never arms one.
    pub revealed_shell: bool,
    pub at_rest: AtRest,
    pub rewrapped: bool,
}

#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
impl WalletMeta {
    /// Whether `asker` itself showed the words this run.
    pub fn revealed_to(&self, asker: Asker) -> bool {
        match asker {
            Asker::Page { .. } => self.revealed_page,
            Asker::Shell => self.revealed_shell,
        }
    }
}

/// 🖥️ Who asks for the words: a page over the HTTP route, or the desktop
/// app over its channel (shell_channel.rs).
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Asker {
    /// A page; `allowed` is [`page_allowed`]: false refuses every ask with
    /// [`WordsRefusal::NativeOnly`], first.
    Page { allowed: bool },
    /// The desktop app, over the pipes it spawned the node with. Never
    /// NativeOnly; every other rule is the page's.
    Shell,
}

/// Whether a page may ask for the words at all: only on a test network,
/// and only while the desktop app's channel is off (then only the app
/// shows them, on every network).
pub fn page_allowed(test_net: bool, channel: bool) -> bool {
    test_net && !channel
}

/// Whether a load may mint a new wallet when none is on disk: on a test
/// network, or while the desktop app's channel is live (`channel` is
/// shell_channel::live, never the sticky `started`: the app can show the
/// words only while it still holds the channel). A mainnet node the app did
/// not start, or one the app left running, loads an identity that exists
/// and never makes one.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn may_mint(test_net: bool, channel: bool) -> bool {
    test_net || channel
}

/// Whether the Bank's TURN ON or CREATE can bring a wallet on: a load may
/// mint one ([`may_mint`]), or an identity is on disk to load. Off a test
/// network with no live desktop app channel and no identity, it cannot.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn bank_can_turn_on(test_net: bool, channel: bool, identity_on_disk: bool) -> bool {
    may_mint(test_net, channel) || identity_on_disk
}

/// 🏦 Where one words ask goes, decided against the loaded wallet: an answer
/// now, or the one piece of I/O the route does next. `K` is the loaded
/// wallet key, carried through untouched, so the reveal holds the key its
/// words are checked against.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WordsStep<K> {
    /// A 409 now ([`WordsRefusal::answer`]).
    Refuse(WordsRefusal),
    /// A saved mark already recorded: 200 with the switch's view
    /// ([`saved_answer`]), nothing written.
    SavedIdempotent,
    /// The reveal: read the identity file again, and show its words only
    /// when they make `wallet`, the loaded key, whose words' fingerprint is
    /// `fingerprint` ([`words_match`]).
    ReadFile { wallet: K, fingerprint: u32 },
    /// The saved mark: write the flag for `key`, the loaded key's
    /// fingerprint ([`after_failed_mark`] when the write fails).
    WriteFlag { key: u32 },
}

/// The words asks refused before any I/O, each a 409.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WordsRefusal {
    /// A page ask that is not allowed ([`page_allowed`]): the network is not
    /// a test network, or the desktop app's channel is on, so only the app
    /// shows the words, never a page. Checked first, before any file is
    /// read, and `SSF_BANK_DEV_PAGES` does not lift it. Never for
    /// [`Asker::Shell`].
    NativeOnly,
    /// No wallet, and a turn holds the lock (it may be loading one).
    Turning,
    /// No wallet.
    NotOn,
    /// A reveal once the words are marked saved: the page never shows them
    /// again, and the answer says so with `saved: true`.
    AlreadySaved,
    /// A saved mark for another key than the loaded one.
    KeyChanged,
    /// A saved mark before this run showed the words.
    NotShown,
}

impl WordsRefusal {
    /// The refusal's status line and body.
    pub fn answer(self) -> (&'static str, serde_json::Value) {
        let refuse = |error: &str| ("409 Conflict", serde_json::json!({ "ok": false, "error": error }));
        match self {
            WordsRefusal::NativeOnly => refuse(BACKUP_NATIVE_ONLY),
            WordsRefusal::Turning => refuse(BACKUP_TURNING),
            WordsRefusal::NotOn => refuse(BACKUP_NOT_ON),
            WordsRefusal::AlreadySaved => ("409 Conflict", serde_json::json!({ "ok": false, "saved": true, "error": BACKUP_SAVED })),
            WordsRefusal::KeyChanged => refuse(BACKUP_KEY_CHANGED),
            WordsRefusal::NotShown => refuse(BACKUP_NOT_SHOWN),
        }
    }
}

/// 🏦 Where a words ask goes. A page that is not allowed
/// ([`page_allowed`]: off a test network, or while the desktop app's
/// channel is on) gets [`WordsRefusal::NativeOnly`] for every ask, first;
/// the desktop app ([`Asker::Shell`]) never does.
/// `loaded` is the wallet key and its meta, or
/// none while no wallet is loaded; `turning` (whether a turn holds the lock)
/// counts only then. A reveal is refused once the words are marked saved and
/// otherwise reads the file. A saved mark checks the key first (a wallet
/// made since the words were shown wins, even over a flag already saved),
/// then answers a mark already recorded as done, and writes the flag only
/// for words this run showed to the same asker.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn words_step<K>(ask: WordsAsk, loaded: Option<(K, WalletMeta)>, turning: bool, asker: Asker) -> WordsStep<K> {
    if asker == (Asker::Page { allowed: false }) {
        return WordsStep::Refuse(WordsRefusal::NativeOnly);
    }
    let Some((wallet, meta)) = loaded else {
        return WordsStep::Refuse(if turning { WordsRefusal::Turning } else { WordsRefusal::NotOn });
    };
    match ask {
        WordsAsk::Reveal if meta.backed_up => WordsStep::Refuse(WordsRefusal::AlreadySaved),
        WordsAsk::Reveal => WordsStep::ReadFile { wallet, fingerprint: meta.fingerprint },
        WordsAsk::Saved(key) if key != meta.fingerprint => WordsStep::Refuse(WordsRefusal::KeyChanged),
        WordsAsk::Saved(_) if meta.backed_up => WordsStep::SavedIdempotent,
        WordsAsk::Saved(_) if !meta.revealed_to(asker) => WordsStep::Refuse(WordsRefusal::NotShown),
        WordsAsk::Saved(key) => WordsStep::WriteFlag { key },
    }
}

/// 🏦 The words route's first rule, before the page gate ([`app_page`]):
/// when pages are not `allowed` ([`page_allowed`]: off a test network, or
/// while the desktop app's channel is on), an ask is refused with
/// [`WordsRefusal::NativeOnly`] whatever page sends it and whatever
/// `SSF_BANK_DEV_PAGES` names. `None` lets the route go on as before (a
/// target that asks for nothing is still the gate's, then a 400).
pub fn native_only(allowed: bool, target: &str) -> Option<(&'static str, serde_json::Value)> {
    let ask = words_asked(target)?;
    match words_step::<()>(ask, None, false, Asker::Page { allowed }) {
        WordsStep::Refuse(WordsRefusal::NativeOnly) => Some(WordsRefusal::NativeOnly.answer()),
        _ => None,
    }
}

/// What the words route does with a request, decided before anything reads
/// the identity file.
#[derive(Debug, PartialEq)]
pub enum WordsGate {
    /// Pages not allowed (off a test network, or the desktop app's channel
    /// on): this answer, whatever page sent it.
    NativeOnly((&'static str, serde_json::Value)),
    /// The page gate ([`app_page`]) said no: a 403.
    Forbidden,
    /// The request goes on to be read.
    Pass,
}

/// 🏦 The words route's opening decision, in its order: [`native_only`]
/// first, so no origin and no `dev_pages` lifts it, then [`app_page`].
/// `allowed` is [`page_allowed`].
pub fn words_gate(
    allowed: bool,
    target: &str,
    origin: Option<&str>,
    host: Option<&str>,
    port: u16,
    dev_pages: &[String],
) -> WordsGate {
    if let Some(answer) = native_only(allowed, target) {
        return WordsGate::NativeOnly(answer);
    }
    if app_page(origin, host, port, dev_pages) {
        WordsGate::Pass
    } else {
        WordsGate::Forbidden
    }
}

/// 🏦 The reveal's last check, after the identity file was read, under the
/// lock of `meta` (the hub's, for the loaded key): a save that landed while
/// the file was read wins, so the words are not shown once they are marked
/// saved. Otherwise the run counts them as shown to `asker`, and to it
/// only, which its own I SAVED needs.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn reveal_lands(meta: Option<&mut WalletMeta>, fingerprint: u32, asker: Asker) -> Result<(), WordsRefusal> {
    match meta {
        None => Err(WordsRefusal::NotOn),
        Some(m) if m.fingerprint != fingerprint => Err(WordsRefusal::KeyChanged),
        Some(m) if m.backed_up => Err(WordsRefusal::AlreadySaved),
        Some(m) => {
            match asker {
                Asker::Page { .. } => m.revealed_page = true,
                Asker::Shell => m.revealed_shell = true,
            }
            Ok(())
        }
    }
}

/// Whether the words read back for a reveal make the wallet in use: both
/// the fingerprint and the wallet public key they make (`read_*`) equal the
/// loaded key's (`loaded_*`). Anything else is not shown.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn words_match<P: PartialEq>(read_fingerprint: u32, read_wallet: &P, loaded_fingerprint: u32, loaded_wallet: &P) -> bool {
    read_fingerprint == loaded_fingerprint && read_wallet == loaded_wallet
}

/// The saved route's 200: `ok`, the switch's view after the mark (with
/// `backed_up`), and `note` when the mark was written but not confirmed.
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn saved_answer(wallet: &WalletSwitch, note: Option<&str>) -> (&'static str, serde_json::Value) {
    let mut body = serde_json::json!({ "ok": true, "wallet": wallet });
    if let Some(note) = note {
        body["note"] = note.into();
    }
    ("200 OK", body)
}

/// What a saved mark whose write failed comes to, read back from the flag
/// like [`after_failed_save`] for the switch: a failed save does not show the
/// flag is missing (the replace can land and the directory sync after it
/// fail).
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FailedMark {
    /// The flag holds the key: the words count as saved (the route marks
    /// them backed up) and its 200 carries this note.
    Landed { note: String },
    /// It does not, or cannot be read back: a 500 with this error, and the
    /// words stay not saved, so the player can tap I SAVED again.
    Lost { error: String },
}

/// [`FailedMark`] of a flag write that failed with `err`, from the flag read
/// back for the same key (`reread`, [`saved_for`]).
#[cfg_attr(not(feature = "chia-publish"), allow(dead_code))]
pub fn after_failed_mark(err: &str, reread: Result<bool, String>) -> FailedMark {
    match reread {
        Ok(true) => FailedMark::Landed { note: format!("saved, but not confirmed on disk ({err})") },
        Ok(false) | Err(_) => FailedMark::Lost {
            error: format!("the Bank could not record it ({err}); your words are fine, tap I SAVED again"),
        },
    }
}

/// The origin a words answer is readable by: once [`app_page`] `passed`,
/// that exact origin and never a wider rule; for its 403, the origin only
/// when the API grants it (`granted`, every route's `cors_origin` rule), so
/// a dev page not yet in `SSF_BANK_DEV_PAGES` reads why.
pub fn words_allow_origin(passed: bool, origin: Option<&str>, granted: bool) -> Option<&str> {
    if passed {
        origin
    } else {
        origin.filter(|_| granted)
    }
}

fn is_loopback_name(name: &str) -> bool {
    name.eq_ignore_ascii_case("localhost") || name == "127.0.0.1" || name == "::1"
}

/// `name[:port]` or `[v6][:port]`, refusing anything with a path, user info or
/// a port that is not a number.
fn loopback_host_port(s: &str) -> Option<(&str, Option<u16>)> {
    if s.is_empty() || s.contains(['/', '@', '?', '#', ' ']) {
        return None;
    }
    let (name, port) = if let Some(v6) = s.strip_prefix('[') {
        let (name, after) = v6.split_once(']')?;
        match after {
            "" => (name, None),
            p => (name, Some(p.strip_prefix(':')?)),
        }
    } else {
        match s.split_once(':') {
            Some((name, p)) => (name, Some(p)),
            None => (s, None),
        }
    };
    let port = match port {
        Some(p) => Some(p.parse::<u16>().ok()?),
        None => None,
    };
    Some((name, port))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The view on a test network with the desktop app's channel off
    /// (`backup: page`), where most tests here run.
    fn view(built: bool, env: EnvSwitch, loaded: bool, memo: &SwitchMemo, facts: &KeyFacts) -> WalletSwitch {
        super::view(built, env, loaded, memo, facts, backup_of(true, false))
    }

    /// A switch in `state` with every flag clear, on a test network.
    fn sw(state: WalletState) -> WalletSwitch {
        WalletSwitch {
            state,
            seed: false,
            legacy: false,
            stays: false,
            held: false,
            auto: false,
            mnemonic: false,
            backed_up: false,
            reminted: false,
            at_rest: None,
            at_rest_next: None,
            rewrapped: false,
            error: None,
            backup: Backup::Page,
        }
    }

    #[test]
    fn the_environment_classifies_as_it_did_and_unset_leaves_it_to_the_bank() {
        assert_eq!(env_switch_of(None), EnvSwitch::Unset);
        assert_eq!(env_switch_of(Some(OsStr::new(""))), EnvSwitch::Unset);
        assert_eq!(env_switch_of(Some(OsStr::new("1"))), EnvSwitch::On);
        for off in ["0", "true", "yes", " 1", "1 ", "on", "2"] {
            assert_eq!(env_switch_of(Some(OsStr::new(off))), EnvSwitch::Off, "{off:?} kept a node off before, and still does");
        }
    }

    #[test]
    fn the_wallet_starts_with_the_node_when_the_environment_or_the_switch_says_so() {
        use EnvSwitch::*;
        assert!(starts_on(true, false, On, false), "SSF_CHIA_LANE=1 needs no switch");
        assert!(starts_on(true, false, Unset, true), "the Bank's switch, remembered");
        assert!(!starts_on(true, false, Unset, false), "never turned on");
        assert!(!starts_on(true, false, Off, true), "SSF_CHIA_LANE=0 overrides the switch");
        assert!(!starts_on(false, false, On, true), "a read-only build never loads a wallet");
    }

    /// 🆕 With no choice saved, a test-network node turns its wallet on by
    /// itself, and nothing else does: a saved off or on is a choice, Chia off
    /// and `SSF_CHIA_LANE` decide first, mainnet waits for the player's word,
    /// and a raw seed from before the 24 words is never replaced unasked.
    #[test]
    fn a_wallet_nobody_chose_starts_by_itself_on_a_test_network_only() {
        use EnvSwitch::*;
        let off = SwitchFile { on: false, at: 1, auto: false };
        let on = SwitchFile { on: true, at: 1, auto: false };
        let unasked = SwitchFile { on: true, at: 1, auto: true };
        assert!(starts_unasked(true, false, Unset, None, false), "testnet11, Chia on, nothing set, nothing saved");
        assert!(!starts_unasked(false, false, Unset, None, false), "mainnet: a wallet is made at the player's word alone");
        assert!(!starts_unasked(true, true, Unset, None, false), "Chia off on this computer wins");
        assert!(!starts_unasked(true, false, Off, None, false), "SSF_CHIA_LANE=0 holds it off");
        assert!(!starts_unasked(true, false, On, None, false), "SSF_CHIA_LANE=1 is the operator's own on, and saves nothing");
        assert!(!starts_unasked(true, false, Unset, None, true), "a raw seed from before the words is left to the Bank");
        for file in [&off, &on, &unasked] {
            assert!(!starts_unasked(true, false, Unset, Some(file), false), "a saved switch is a choice: {file:?}");
        }
        // Every other combination with any one of the holds in place.
        for test_net in [false, true] {
            for strict in [false, true] {
                for env in [Unset, On, Off] {
                    for chosen in [None, Some(&off), Some(&on)] {
                        for legacy_only in [false, true] {
                            let alone = test_net && !strict && env == Unset && chosen.is_none() && !legacy_only;
                            assert_eq!(starts_unasked(test_net, strict, env, chosen, legacy_only), alone);
                            // What the start then does: on by the file, by
                            // the environment, or unasked; never while Chia
                            // is off or under a hard off.
                            let unasked = starts_unasked(test_net, strict, env, chosen, legacy_only);
                            let starts = starts_on(true, strict, env, chosen.is_some_and(|f| f.on) || unasked);
                            assert!(!(starts && (strict || env == Off)), "{test_net} {strict} {env:?} {chosen:?} {legacy_only}");
                            if chosen == Some(&off) && env != On {
                                assert!(!starts, "the player's off holds wherever the environment does not turn it on");
                            }
                        }
                    }
                }
            }
        }
    }

    /// 🆕 The switch file carries the mark only for an on the node made, and
    /// a file from before it, or from the Bank, reads without one.
    #[test]
    fn the_switch_file_marks_an_on_the_node_made_and_reads_without_the_mark() {
        let unasked = SwitchFile { on: true, at: 5, auto: true };
        assert_eq!(serde_json::to_string(&unasked).unwrap(), r#"{"on":true,"at":5,"auto":true}"#);
        assert_eq!(serde_json::to_string(&SwitchFile { on: true, at: 5, auto: false }).unwrap(), r#"{"on":true,"at":5}"#, "the Bank's file is as it was");
        assert_eq!(serde_json::from_str::<SwitchFile>(r#"{"on":true,"at":5}"#).unwrap(), SwitchFile { on: true, at: 5, auto: false });
        assert_eq!(serde_json::from_str::<SwitchFile>(r#"{"on":true,"at":5,"auto":true}"#).unwrap(), unasked);
        let dir = std::env::temp_dir().join(format!("ssf-wallet-switch-unasked-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(SWITCH_FILE);
        assert_eq!(chosen(&path), Ok(None), "no file: nobody chose");
        std::fs::write(&path, br#"{"on":false}"#).unwrap();
        assert_eq!(chosen(&path), Ok(Some(SwitchFile { on: false, at: 0, auto: false })), "an off is a choice");
        #[cfg(feature = "chia-publish")]
        {
            remember_unasked(&path, 7).unwrap();
            assert_eq!(chosen(&path), Ok(Some(SwitchFile { on: true, at: 7, auto: true })));
            assert_eq!(remembered(&path), Ok(true), "and it is back on at the next start, by the file");
            remember(&path, true, 8).unwrap();
            assert_eq!(chosen(&path), Ok(Some(SwitchFile { on: true, at: 8, auto: false })), "a turn in the Bank drops the mark");
            remember_unasked(&path, 9).unwrap();
            remember(&path, false, 10).unwrap();
            assert_eq!(chosen(&path), Ok(Some(SwitchFile { on: false, at: 10, auto: false })), "and so does TURN OFF");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 🆕 After an unasked start the memo says on with the mark when the
    /// save landed, and otherwise what the file holds: with no file the next
    /// start decides the same way, so the wallet still comes back.
    #[test]
    fn the_memo_after_an_unasked_start_follows_the_file_when_its_save_failed() {
        let on = SwitchMemo { remembered: true, error: None, auto: true };
        assert_eq!(unasked_memo(Ok(()), || panic!("a save that landed is not read back")), on);
        assert_eq!(unasked_memo(Err("disk full".into()), || Ok(None)), on, "no file: the next start is unasked again");
        assert_eq!(unasked_memo(Err("x".into()), || Ok(Some(SwitchFile { on: true, at: 1, auto: true }))), on, "the save landed after all");
        assert_eq!(
            unasked_memo(Err("x".into()), || Ok(Some(SwitchFile { on: true, at: 1, auto: false }))),
            SwitchMemo { remembered: true, error: None, auto: false }
        );
        assert_eq!(
            unasked_memo(Err("x".into()), || Ok(Some(SwitchFile { on: false, at: 1, auto: false }))),
            SwitchMemo { remembered: false, error: None, auto: false },
            "an off written meanwhile holds"
        );
        assert_eq!(
            unasked_memo(Err("x".into()), || Err("torn".into())),
            SwitchMemo { remembered: false, error: Some("torn".into()), auto: false },
            "a file that cannot be read starts the wallet off, and the Bank is told why"
        );
        // After a Bank turn's save failed, the mark stays only with an on
        // the file still marks.
        let marked = || Ok(Some(SwitchFile { on: true, at: 1, auto: true }));
        assert!(auto_after_failed_save(true, marked(), false));
        assert!(!auto_after_failed_save(false, marked(), true), "the switch reads off");
        assert!(!auto_after_failed_save(true, Ok(Some(SwitchFile { on: true, at: 1, auto: false })), true), "the Bank's on landed");
        assert!(!auto_after_failed_save(true, Ok(None), true));
        assert!(auto_after_failed_save(true, Err("torn".into()), true), "unreadable: what the memo held");
        assert!(!auto_after_failed_save(true, Err("torn".into()), false));
    }

    /// 🆕 The Bank is told the wallet came on by itself only while it is on
    /// for that reason: not while `SSF_CHIA_LANE=1` holds it, and never for a
    /// wallet that is not loaded.
    #[test]
    fn the_unasked_mark_rides_only_with_a_wallet_that_is_on_and_not_held() {
        use EnvSwitch::*;
        let memo = SwitchMemo { remembered: true, error: None, auto: true };
        let loaded = KeyFacts { mnemonic: true, ..KeyFacts::default() };
        let v = view(true, Unset, true, &memo, &loaded);
        assert!(v.auto && v.stays && !v.held);
        assert!(serde_json::to_string(&v).unwrap().contains(r#""stays":true,"auto":true,"#));
        let held = view(true, On, true, &memo, &loaded);
        assert!(held.held && !held.auto, "the environment holds it on: that is the reason said");
        for (built, env, is_loaded) in [(true, Unset, false), (true, Off, false), (false, Unset, false)] {
            assert!(!view(built, env, is_loaded, &memo, &KeyFacts::default()).auto, "{built} {env:?}");
        }
        let turned = SwitchMemo { auto: false, ..memo };
        let v = view(true, Unset, true, &turned, &loaded);
        assert!(!v.auto);
        assert!(!serde_json::to_string(&v).unwrap().contains("auto"), "absent, not false: an older page reads the switch as before");
    }

    #[test]
    fn the_unasked_start_says_whether_it_made_the_wallet_and_how_to_turn_it_off() {
        assert_eq!(
            unasked_line("testnet11", true),
            "🏦 SSF wallet: on by itself — on testnet11 a node keeps an SSF wallet unless it is turned off in the SpacePhone's Bank, and no choice was saved here, so this start made one, from 24 words; TURN OFF in the Bank holds from the next start"
        );
        let came_back = unasked_line("testnet11", false);
        assert!(came_back.contains("the one on disk came back") && !came_back.contains("made one"), "{came_back}");
    }

    #[test]
    fn a_turn_is_refused_only_against_the_build_or_the_environment() {
        use EnvSwitch::*;
        assert_eq!(turn_refusal(true, None, Unset, true), None);
        assert_eq!(turn_refusal(true, None, Unset, false), None);
        assert_eq!(turn_refusal(true, None, Off, true), Some(OFF_WORDS));
        assert_eq!(turn_refusal(true, None, Off, false), None, "clearing the switch under a hard off is harmless");
        assert_eq!(turn_refusal(true, None, On, true), None, "remembering while held on is harmless");
        assert_eq!(turn_refusal(true, None, On, false), Some(HELD_WORDS));
        assert_eq!(turn_refusal(false, None, Unset, true), Some(UNBUILT_WORDS));
        assert_eq!(turn_refusal(false, None, Unset, false), Some(UNBUILT_WORDS));
    }

    /// ⛓️ Chia off (`SSF_NO_CHIA_LANE` or the in-game switch,
    /// chia_strict.rs) wins over every other switch: the wallet never
    /// starts, not with `SSF_CHIA_LANE=1` nor a remembered switch, and the
    /// Bank's TURN ON is refused with the words of what holds Chia off.
    /// Turning off only clears the switch, as under a hard off.
    #[test]
    fn chia_off_keeps_the_wallet_off_whatever_else_is_set() {
        use crate::chia_strict::OffSource;
        use EnvSwitch::*;
        for env in [Unset, On, Off] {
            for remembered in [false, true] {
                assert!(!starts_on(true, true, env, remembered), "{env:?}, remembered {remembered}");
            }
            for (source, words) in [(OffSource::Env, STRICT_WORDS), (OffSource::Setting, SETTING_STRICT_WORDS)] {
                assert_eq!(turn_refusal(true, Some(source), env, true), Some(words), "{env:?} {source:?}");
                assert_eq!(turn_refusal(true, Some(source), env, false), None, "{env:?} {source:?}: clearing the switch is harmless");
                assert_eq!(turn_refusal(false, Some(source), env, true), Some(UNBUILT_WORDS), "a read-only build says only that");
            }
        }
        for words in [STRICT_WORDS, SETTING_STRICT_WORDS] {
            assert!(words.starts_with(crate::chia_strict::OFF_WORDS), "{words}");
        }
        assert!(STRICT_WORDS.contains("SSF_NO_CHIA_LANE"));
        assert!(SETTING_STRICT_WORDS.contains(crate::chia_strict::source_words(OffSource::Setting)));
    }

    #[test]
    fn the_dish_points_at_the_bank_unless_the_environment_holds_the_wallet_off() {
        use crate::chia_network::ChiaNet;
        let ready = no_wallet_words(EnvSwitch::Unset, ChiaNet::Testnet11, true, "take or give");
        assert!(ready.contains("🏦 BANK") && ready.ends_with("to take or give"), "{ready}");
        assert!(!ready.contains("SSF_CHIA_LANE"), "a player is not told about environment variables: {ready}");
        let off = no_wallet_words(EnvSwitch::Off, ChiaNet::Testnet11, true, "give");
        assert!(off.contains("SSF_CHIA_LANE") && off.ends_with("cannot give"), "{off}");
        assert!(!off.contains("BANK"), "the Bank cannot help under a hard off: {off}");
        assert_eq!(no_wallet_words(EnvSwitch::Off, ChiaNet::Mainnet, false, "give"), off, "a hard off is the reason first");
    }

    /// 🖥️ Off a test network with no live desktop app channel and no
    /// wallet on disk, the Bank offers no switch (bankWallet.ts
    /// createInAppText), so the dish does not send the player there: it
    /// says who makes one. A wallet on disk, or the app's channel, brings
    /// the Bank back.
    #[test]
    fn the_dish_names_the_desktop_app_where_the_bank_cannot_make_a_wallet() {
        use crate::chia_network::ChiaNet;
        assert!(!bank_can_turn_on(false, false, false), "mainnet, no channel, nothing on disk");
        assert!(bank_can_turn_on(false, false, true), "a wallet on disk loads");
        assert!(bank_can_turn_on(false, true, false), "the app's channel mints");
        assert!(bank_can_turn_on(true, false, false), "a test network mints");
        for env in [EnvSwitch::Unset, EnvSwitch::On] {
            let none = no_wallet_words(env, ChiaNet::Mainnet, bank_can_turn_on(false, false, false), "take a mojo");
            assert_eq!(
                none,
                "this node holds no SSF wallet, and on Chia mainnet it makes a new one only when the Star Station desktop app started it, so it cannot take a mojo"
            );
            assert!(!none.contains("BANK"), "{none}");
            for turnable in [bank_can_turn_on(false, false, true), bank_can_turn_on(false, true, false)] {
                let bank = no_wallet_words(env, ChiaNet::Mainnet, turnable, "take a mojo");
                assert_eq!(bank, "this node's SSF wallet is not on yet: turn it on in the SpacePhone's 🏦 BANK to take a mojo");
            }
        }
    }

    #[test]
    fn the_switch_file_is_remembered_and_an_unreadable_one_is_reported_not_guessed() {
        let dir = std::env::temp_dir().join(format!("ssf-wallet-switch-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(SWITCH_FILE);
        assert_eq!(remembered(&path), Ok(false), "no file: never turned on");
        std::fs::write(&path, br#"{"on":true,"at":1730000000}"#).unwrap();
        assert_eq!(remembered(&path), Ok(true));
        std::fs::write(&path, br#"{"on":false}"#).unwrap();
        assert_eq!(remembered(&path), Ok(false), "`at` is optional");
        std::fs::write(&path, b"{\"on\":tr").unwrap();
        let err = remembered(&path).unwrap_err();
        assert!(err.contains(SWITCH_FILE), "{err}");
        #[cfg(feature = "chia-publish")]
        {
            remember(&path, true, 7).unwrap();
            assert_eq!(remembered(&path), Ok(true), "a torn file is replaced whole");
            remember(&path, false, 8).unwrap();
            assert_eq!(remembered(&path), Ok(false));
            let left: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
            assert_eq!(left, vec![std::ffi::OsString::from(SWITCH_FILE)], "no temporary file left behind");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// ⛓️ While Chia is off on this computer the switch file is not read at
    /// startup (an unreadable one is not reported either), and TURN OFF
    /// creates none where there was none; one an earlier run left is still
    /// saved off. With Chia on, both are as before.
    #[test]
    fn while_chia_is_off_the_switch_file_is_not_read_at_start_and_turning_off_creates_none() {
        let dir = std::env::temp_dir().join(format!("ssf-wallet-switch-off-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(SWITCH_FILE);
        std::fs::write(&path, b"{\"on\":tr").unwrap();
        assert_eq!(chosen_at_start(&path, true), Ok(None), "not read while Chia is off");
        assert!(chosen_at_start(&path, false).is_err(), "read, and reported, with Chia on");
        std::fs::write(&path, br#"{"on":true}"#).unwrap();
        assert_eq!(chosen_at_start(&path, false), Ok(Some(SwitchFile { on: true, at: 0, auto: false })));
        #[cfg(feature = "chia-publish")]
        {
            for test_net in [false, true] {
                std::fs::write(&path, br#"{"on":true}"#).unwrap();
                assert!(remember_off(&path, true, test_net, 9).unwrap(), "a file an earlier run left is saved off");
                assert_eq!(remembered(&path), Ok(false));
                std::fs::remove_file(&path).unwrap();
            }
            assert!(!remember_off(&path, true, false, 10).unwrap(), "off a test network: nothing to clear");
            assert!(!path.exists(), "no chia_wallet.json created there while Chia is off");
            // On a test network a missing file is no off (`starts_unasked`),
            // so the off is written even while Chia is off, and holds.
            assert!(remember_off(&path, true, true, 10).unwrap());
            let saved = chosen(&path).unwrap();
            assert_eq!(saved, Some(SwitchFile { on: false, at: 10, auto: false }));
            assert!(!starts_unasked(true, false, EnvSwitch::Unset, saved.as_ref(), false), "the off holds at the next start with Chia on");
            std::fs::remove_file(&path).unwrap();
            for test_net in [false, true] {
                assert!(remember_off(&path, false, test_net, 11).unwrap());
                assert_eq!(remembered(&path), Ok(false), "with Chia on, TURN OFF writes the switch as before");
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_turn_answers_ok_or_the_refusal_with_the_switch_as_an_object() {
        let on = WalletSwitch { stays: true, ..sw(WalletState::On) };
        let (status, body) = turn_answer(Ok(()), &on);
        assert_eq!(status, "200 OK");
        assert_eq!(body.to_string(), r#"{"ok":true,"wallet":{"backup":"page","state":"on","stays":true}}"#);
        let off = sw(WalletState::Off);
        let (status, body) = turn_answer(Err(OFF_WORDS.to_string()), &off);
        assert_eq!(status, "409 Conflict");
        assert_eq!(body["ok"], false);
        assert_eq!(body["error"], OFF_WORDS);
        assert_eq!(body["wallet"], serde_json::json!({ "state": "off", "backup": "page" }));
    }

    #[test]
    fn a_failed_save_reports_what_the_file_holds_not_what_was_asked() {
        use EnvSwitch::*;
        let (on, why) = after_failed_save(true, "dir sync failed", Ok(true), false, false, Unset);
        assert!(on && why.contains("not confirmed") && why.contains("come back on"), "{why}");
        let (on, why) = after_failed_save(true, "disk full", Ok(false), false, false, Unset);
        assert!(!on && why.contains("starts off"), "{why}");
        let (on, why) = after_failed_save(false, "disk full", Ok(true), true, false, Unset);
        assert!(on && why.contains("comes back on"), "an off that did not land leaves it on: {why}");
        let (on, why) = after_failed_save(false, "dir sync failed", Ok(false), true, false, Unset);
        assert!(!on && why.contains("stay off"), "{why}");
        let (on, why) = after_failed_save(true, "disk full", Err("unreadable".into()), true, false, Unset);
        assert!(on && why.contains("not known"), "unreadable keeps the memo: {why}");
        assert!(!after_failed_save(true, "x", Err("y".into()), false, false, Unset).0);
    }

    /// 🆕 A Bank turn whose save failed and left no switch file, where a
    /// start turns the wallet on unasked (#436 review): the memo says on,
    /// with the mark, and the words never promise an off, since the next
    /// start with Chia on brings the wallet back. Where no start is unasked,
    /// or a file is there, the answer is `after_failed_save`'s as before.
    #[test]
    fn a_failed_turn_with_no_switch_file_never_promises_an_off_the_next_start_undoes() {
        use EnvSwitch::*;
        for strict in [false, true] {
            for previous in [(true, true), (false, false)] {
                let (on, auto, why) = after_failed_turn(false, "disk full", Ok(None), previous, strict, Unset, true);
                assert!(on && auto, "{why}");
                assert!(why.contains("the off does not hold") && why.contains("comes back on at the next start with Chia on"), "{why}");
                assert!(!why.contains("stay off") && !why.contains("starts off") && !why.contains("read off"), "{why}");
            }
        }
        let (on, auto, why) = after_failed_turn(true, "disk full", Ok(None), (true, true), false, Unset, true);
        assert!(on && auto && why.contains("comes back on") && !why.contains("does not hold"), "{why}");
        // No start is unasked here (off a test network, SSF_CHIA_LANE set,
        // or only a raw seed on disk): no file reads as off, as it did.
        for (target, previous) in [(false, (true, true)), (true, (false, false))] {
            let (on, auto, why) = after_failed_turn(target, "disk full", Ok(None), previous, false, Unset, false);
            assert_eq!((on, why), after_failed_save(target, "disk full", Ok(false), previous.0, false, Unset));
            assert!(!auto);
        }
        // A file is there: it decides, whatever a start without one would do.
        let file = |on: bool, auto: bool| Ok(Some(SwitchFile { on, at: 1, auto }));
        for unasked in [false, true] {
            let (on, auto, why) = after_failed_turn(false, "dir sync failed", file(false, false), (true, true), false, Unset, unasked);
            assert!(!on && !auto && why.contains("stay off"), "the off landed: {why}");
            let (on, auto, why) = after_failed_turn(false, "disk full", file(true, true), (true, true), false, Unset, unasked);
            assert!(on && auto && why.contains("comes back on"), "the off did not land, and the node's on is still marked: {why}");
            let (on, auto, _) = after_failed_turn(true, "dir sync failed", file(true, false), (true, true), false, Unset, unasked);
            assert!(on && !auto, "the Bank's on landed: the on is the player's");
            let (on, auto, why) = after_failed_turn(false, "disk full", Err("torn".into()), (true, true), false, Unset, unasked);
            assert!(on && auto && why.contains("not known"), "unreadable keeps the memo: {why}");
        }
        // Chia off with SSF_CHIA_LANE=1: no start is unasked (`starts_unasked`
        // wants it unset), so the environment's words stand.
        assert!(!starts_unasked(true, false, On, None, false));
        let (on, _, why) = after_failed_turn(false, "dir sync failed", file(false, false), (false, false), true, On, false);
        assert!(!on && why.contains(STILL_ON_WORDS), "{why}");
    }

    /// ⛓️ A TURN OFF while Chia is off with `SSF_CHIA_LANE=1` saved but not
    /// confirmed (#372 review, round 4): the words say the switch should
    /// read off, never that the wallet stays off, since the next start with
    /// Chia on turns it on ([`starts_on`]). Every other environment, and a
    /// save that did not land, keep their words.
    #[test]
    fn a_failed_off_under_chia_off_never_promises_an_off_the_environment_overrides() {
        use EnvSwitch::*;
        assert!(starts_on(true, false, On, false), "the next start with Chia on loads the wallet");
        let (on, why) = after_failed_save(false, "dir sync failed", Ok(false), false, true, On);
        assert!(!on, "{why}");
        assert_eq!(
            why,
            "the switch was written but not confirmed on disk (dir sync failed), so it should read off at the next start, but SSF_CHIA_LANE=1 in the node's environment still turns the wallet on at a start with Chia on"
        );
        assert!(!why.contains("stay off") && !why.contains("starts off"), "{why}");
        for env in [Unset, Off] {
            assert_eq!(
                after_failed_save(false, "dir sync failed", Ok(false), false, true, env),
                after_failed_save(false, "dir sync failed", Ok(false), false, false, Unset),
                "{env:?}: the switch, or SSF_CHIA_LANE, keeps the wallet off"
            );
        }
        for (reread, previous) in [(Ok(true), true), (Err("unreadable".to_string()), true)] {
            assert_eq!(
                after_failed_save(false, "disk full", reread.clone(), previous, true, On),
                after_failed_save(false, "disk full", reread, previous, false, Unset),
                "an off that did not land, or a switch that cannot be read, promises no off"
            );
        }
    }

    /// The line a TURN OFF prints (#372 review, round 4) says what the next
    /// start with Chia on does, as [`starts_on`] decides it with the switch
    /// off and `SSF_CHIA_LANE` as this run read it, and what the wallet is
    /// now, for every case of Chia off, the environment and a wallet loaded
    /// or not: it never promises an off that start ignores, nor a wallet on
    /// that is not. While Chia is off it says the wallet is not on, or, for
    /// one loaded before Chia was turned off in the game, that it publishes
    /// nothing and stays loaded until the node stops; otherwise, that it
    /// stays on until the node stops only when one is loaded. Chia on with
    /// `SSF_CHIA_LANE=1` refuses the turn, so its line is never printed.
    #[test]
    fn the_turn_off_line_says_what_the_next_start_does() {
        use EnvSwitch::*;
        for strict in [false, true] {
            for env in [Unset, On, Off] {
                for loaded in [false, true] {
                    let line = turned_off_line(strict, env, loaded);
                    let back = starts_on(true, false, env, false);
                    let case = format!("strict {strict}, {env:?}, loaded {loaded}: {line}");
                    assert_eq!(line.contains("does not come back at the next start"), !back, "{case}");
                    assert_eq!(line.contains(STILL_ON_WORDS), back, "{case}");
                    assert_eq!(line.contains("Chia is off on this computer, so it is not on"), strict && !loaded, "{case}");
                    assert_eq!(
                        line.contains("Chia is off on this computer, so it publishes nothing; it stays loaded until the node stops"),
                        strict && loaded,
                        "{case}"
                    );
                    assert_eq!(line.contains("it stays on until the node stops"), !strict && loaded, "{case}");
                    assert_eq!(line.contains("— it is not on"), !strict && !loaded, "{case}");
                    assert!(!starts_on(true, true, env, false), "a start that keeps Chia off never loads it");
                }
            }
        }
        let plain = "🏦 SSF wallet: turned off in the Bank — it stays on until the node stops and does not come back at the next start";
        let chia_off = "🏦 SSF wallet: turned off in the Bank — Chia is off on this computer, so it is not on, and it does not come back at the next start";
        assert_eq!(turned_off_line(false, Unset, true), plain);
        assert_eq!(
            turned_off_line(false, Off, false),
            "🏦 SSF wallet: turned off in the Bank — it is not on, and it does not come back at the next start",
            "SSF_CHIA_LANE=0 loads no wallet, so none stays on"
        );
        assert_eq!(
            turned_off_line(false, Unset, false),
            "🏦 SSF wallet: turned off in the Bank — it is not on, and it does not come back at the next start",
            "a wallet the switch kept off at the start is not on"
        );
        assert_eq!(turned_off_line(true, Unset, false), chia_off);
        assert_eq!(turned_off_line(true, Off, false), chia_off);
        assert_eq!(
            turned_off_line(true, On, false),
            "🏦 SSF wallet: turned off in the Bank — Chia is off on this computer, so it is not on; the Bank's switch is off, but SSF_CHIA_LANE=1 in the node's environment still turns the wallet on at a start with Chia on"
        );
        assert_eq!(
            turned_off_line(true, Unset, true),
            "🏦 SSF wallet: turned off in the Bank — Chia is off on this computer, so it publishes nothing; it stays loaded until the node stops and does not come back at the next start",
            "a wallet loaded before Chia was turned off in the game"
        );
        for source in [crate::chia_strict::OffSource::Env, crate::chia_strict::OffSource::Setting] {
            assert_eq!(turn_refusal(true, Some(source), On, false), None, "the TURN OFF that line answers is taken");
        }
        assert_eq!(turn_refusal(true, None, On, false), Some(HELD_WORDS), "the turn whose line is never printed");
    }

    #[test]
    fn the_bank_reads_one_state_and_only_the_facts_that_state_needs() {
        use EnvSwitch::*;
        let memo = |remembered, error: Option<&str>| SwitchMemo { remembered, error: error.map(str::to_string), auto: false };
        let identity = KeyFacts { identity_on_disk: true, ..KeyFacts::default() };
        let none = KeyFacts::default();
        let v = view(false, On, false, &memo(true, Some("x")), &identity);
        assert_eq!(v, sw(WalletState::Unbuilt));
        let v = view(true, Off, false, &memo(true, Some("x")), &identity);
        assert_eq!(v, sw(WalletState::Off));
        let v = view(true, Unset, false, &memo(false, None), &identity);
        assert_eq!(v, WalletSwitch { seed: true, mnemonic: true, ..sw(WalletState::Ready) });
        let v = view(true, Unset, false, &memo(false, Some("disk full")), &none);
        assert_eq!(v.error.as_deref(), Some("disk full"), "a failed turn says why");
        let v = view(true, Unset, true, &memo(true, None), &identity);
        assert_eq!(v, WalletSwitch { stays: true, ..sw(WalletState::On) });
        let v = view(true, Unset, true, &memo(false, None), &identity);
        assert!(!v.stays, "turned off in the Bank: on until the node stops");
        let v = view(true, On, true, &memo(false, None), &identity);
        assert!(v.stays && v.held, "held on by SSF_CHIA_LANE=1");

        let json = serde_json::to_string(&view(true, Unset, false, &memo(false, None), &none)).unwrap();
        assert_eq!(json, r#"{"state":"ready","mnemonic":true,"backup":"page"}"#, "flags ride only when set; Ready says TURN ON makes 24 words");
        let json = serde_json::to_string(&view(true, On, true, &memo(false, Some("e")), &none)).unwrap();
        assert_eq!(json, r#"{"state":"on","stays":true,"held":true,"error":"e","backup":"page"}"#);
        let back: WalletSwitch = serde_json::from_str(r#"{"state":"unbuilt"}"#).unwrap();
        assert_eq!(back.state, WalletState::Unbuilt);
    }

    #[test]
    fn the_route_takes_on_or_off_and_nothing_else() {
        let bare = |on| Some(TurnAsk { on, confirmed_for: None });
        assert_eq!(turn_asked("/api/chia/wallet?on=1"), bare(true));
        assert_eq!(turn_asked("/api/chia/wallet?on=0"), bare(false));
        assert_eq!(turn_asked("/api/chia/wallet?on=1&net=mainnet&node=abc"), Some(TurnAsk { on: true, confirmed_for: Some(("mainnet", "abc")) }));
        for bad in [
            "/api/chia/wallet",
            "/api/chia/wallet?",
            "/api/chia/wallet?on=true",
            "/api/chia/wallet?on=1&x=2",
            "/api/chia/walletx?on=1",
            "/api/chia/wallet/?on=1",
            // One of the two alone, a third beside them, either twice, and an off.
            "/api/chia/wallet?on=1&net=mainnet",
            "/api/chia/wallet?on=1&node=abc",
            "/api/chia/wallet?on=1&net=mainnet&node=abc&x=2",
            "/api/chia/wallet?on=1&net=mainnet&net=testnet11&node=abc",
            "/api/chia/wallet?on=1&net=mainnet&node=abc&node=abd",
            "/api/chia/wallet?on=0&net=mainnet&node=abc",
            "/api/chia/listing?on=1&net=mainnet&node=abc",
        ] {
            assert_eq!(turn_asked(bad), None, "{bad}");
        }
    }

    #[test]
    fn an_on_that_says_what_it_was_confirmed_for_is_taken_only_there() {
        use crate::chia_network::ChiaNet;
        // The player read the warning of one node on one network and tapped
        // CONFIRM. The node that answers may be another by then, started at
        // the same port, or this one on another network: it makes no wallet.
        let refused = |status: &'static str, error: &str| Err((status, serde_json::json!({ "ok": false, "error": error })));
        for net in ChiaNet::ALL {
            let on = |net: ChiaNet, node: &str| format!("/api/chia/wallet?on=1&net={}&node={node}", net.id());
            assert_eq!(turn_gate(true, &on(net, "abc"), net, "abc"), Ok(true), "{net:?}");
            for other in ChiaNet::ALL.into_iter().filter(|other| *other != net) {
                assert_eq!(turn_gate(true, &on(other, "abc"), net, "abc"), refused("409 Conflict", &turn_other_network(net)), "{other:?} asked of {net:?}");
            }
            for node in ["another", ""] {
                assert_eq!(turn_gate(true, &on(net, node), net, "abc"), refused("409 Conflict", TURN_OTHER_NODE), "{node:?}");
            }
            // The network is judged first: its words name where the node runs.
            assert_eq!(turn_gate(true, "/api/chia/wallet?on=1&net=nowhere&node=another", net, "abc"), refused("409 Conflict", &turn_other_network(net)));
            // The Bank's turns name neither.
            assert_eq!(turn_gate(true, "/api/chia/wallet?on=1", net, "abc"), Ok(true));
            assert_eq!(turn_gate(true, "/api/chia/wallet?on=0", net, "abc"), Ok(false));
            // Not this computer's page: refused before the query is read.
            for target in [on(net, "abc").as_str(), "/api/chia/wallet?on=0", "/api/chia/wallet?on=9"] {
                assert_eq!(turn_gate(false, target, net, "abc"), refused("403 Forbidden", TURN_PAGE_ONLY));
            }
            assert_eq!(turn_gate(true, "/api/chia/wallet?on=9", net, "abc"), refused("400 Bad Request", TURN_BAD_ASK));
            assert!(turn_other_network(net).contains(net.name()));
        }
    }

    #[test]
    fn only_this_machines_own_page_on_a_loopback_host_may_turn_the_wallet() {
        let ok = |o: &str, h: &str| local_page(Some(o), Some(h), 8080);
        assert!(ok("http://localhost:5173", "127.0.0.1:8080"), "the dev server");
        assert!(ok("http://127.0.0.1:4173", "127.0.0.1:8080"));
        assert!(ok("http://[::1]:5173", "[::1]:8080"));
        assert!(ok("tauri://localhost", "127.0.0.1:8080"), "the desktop app on macOS and Linux");
        // The desktop app on Windows, and only there: elsewhere the name is a
        // DNS answer, not the app.
        assert_eq!(ok("http://tauri.localhost", "127.0.0.1:8080"), cfg!(windows), "the desktop app on Windows");
        assert_eq!(ok("https://tauri.localhost", "localhost:8080"), cfg!(windows));
        assert!(!ok("http://tauri.localhost:8000", "127.0.0.1:8080"), "WebView2 serves the app with no port");
        assert!(ok("HTTP://LOCALHOST:5173", "LocalHost:8080"), "names are case-blind");

        assert!(!local_page(None, Some("127.0.0.1:8080"), 8080), "no Origin: a local process, not the player's tap");
        assert!(!local_page(Some("http://localhost:5173"), None, 8080), "no Host");
        assert!(!ok("https://example.com", "127.0.0.1:8080"), "a website, even one SSF_ALLOWED_ORIGINS lets read the API");
        assert!(!ok("http://localhost.example.com", "127.0.0.1:8080"));
        assert!(!ok("http://127.0.0.1.example.com:80", "127.0.0.1:8080"));
        assert!(!ok("null", "127.0.0.1:8080"), "a sandboxed or file page");
        assert!(!ok("http://localhost:5173/path", "127.0.0.1:8080"));
        assert!(!ok("http://user@localhost:5173", "127.0.0.1:8080"));
        assert!(!ok("http://localhost:5173", "rebound.example.com:8080"), "a page that re-bound its own name to 127.0.0.1");
        assert!(!ok("http://localhost:5173", "127.0.0.1:8081"), "another port's API");
        assert!(!ok("http://localhost:5173", "127.0.0.1"), "a Host without the port");
        assert!(!ok("http://localhost:5173", "127.0.0.1:80x"));
        assert!(!ok("http://localhost:5173", "[::1]"));
        assert!(local_page(Some("http://localhost:5173"), Some("127.0.0.1:8081"), 8081), "the API on its second port");
    }

    /// 🏦 The 24-word flags: `seed` and `legacy` only while Ready, the
    /// words' own flags only while On, and `mnemonic` in both (Ready: what
    /// TURN ON makes; On: what is loaded), in the order the Bank's parser reads.
    #[test]
    fn the_words_flags_ride_only_in_the_state_they_describe() {
        use EnvSwitch::*;
        let memo = |remembered| SwitchMemo { remembered, error: None, auto: false };
        let all = KeyFacts { identity_on_disk: true, legacy_on_disk: true, mnemonic: true, backed_up: true, reminted: true, ..KeyFacts::default() };
        let legacy = KeyFacts { legacy_on_disk: true, ..KeyFacts::default() };

        let json = |v: &WalletSwitch| serde_json::to_string(v).unwrap();
        assert_eq!(json(&view(true, Unset, false, &memo(false), &legacy)), r#"{"state":"ready","legacy":true,"mnemonic":true,"backup":"page"}"#);
        let v = view(true, Unset, false, &memo(false), &all);
        assert_eq!(json(&v), r#"{"state":"ready","seed":true,"mnemonic":true,"backup":"page"}"#, "an identity on disk wins: turning on loads it, and retires the raw seed");
        for state in [view(false, Unset, false, &memo(true), &all), view(true, Off, false, &memo(true), &all)] {
            assert_eq!(json(&state), format!(r#"{{"state":"{}","backup":"page"}}"#, if state.state == WalletState::Off { "off" } else { "unbuilt" }));
        }

        let reminted = KeyFacts { mnemonic: true, reminted: true, ..KeyFacts::default() };
        assert_eq!(json(&view(true, Unset, true, &memo(true), &reminted)), r#"{"state":"on","stays":true,"mnemonic":true,"reminted":true,"at_rest":"none","backup":"page"}"#);
        let saved = KeyFacts { mnemonic: true, backed_up: true, ..KeyFacts::default() };
        assert_eq!(json(&view(true, Unset, true, &memo(true), &saved)), r#"{"state":"on","stays":true,"mnemonic":true,"backed_up":true,"at_rest":"none","backup":"page"}"#);
        let v = view(true, On, true, &memo(false), &all);
        assert_eq!(json(&v), r#"{"state":"on","stays":true,"held":true,"mnemonic":true,"backed_up":true,"reminted":true,"at_rest":"none","backup":"page"}"#);
        let v = view(true, Unset, true, &memo(true), &KeyFacts { backed_up: true, ..KeyFacts::default() });
        assert!(!v.backed_up, "backed up means these words, which a wallet not made from them has not");
        assert!(!view(true, Unset, true, &memo(true), &KeyFacts { identity_on_disk: true, legacy_on_disk: true, ..KeyFacts::default() }).seed);

        let back: WalletSwitch = serde_json::from_str(r#"{"state":"on","mnemonic":true}"#).unwrap();
        assert!(back.mnemonic && !back.backed_up);
        let back: WalletSwitch = serde_json::from_str(r#"{"state":"on"}"#).unwrap();
        assert!(!back.mnemonic, "an older node never sends it");
        assert!(!json(&v).contains("words"), "the fingerprint never carries the words, nor a flag named after them");
    }

    /// 🔒 How the file keeps its key rides only while On with the 24 words;
    /// the lock to come only while it is still in the clear.
    #[test]
    fn the_at_rest_flags_ride_only_for_a_loaded_24_word_wallet() {
        use EnvSwitch::*;
        let memo = SwitchMemo { remembered: true, error: None, auto: false };
        let json = |v: &WalletSwitch| serde_json::to_string(v).unwrap();
        let clear = KeyFacts { mnemonic: true, at_rest_next: Some(AtRest::Dpapi), ..KeyFacts::default() };
        assert_eq!(
            json(&view(true, Unset, true, &memo, &clear)),
            r#"{"state":"on","stays":true,"mnemonic":true,"at_rest":"none","at_rest_next":"dpapi","backup":"page"}"#
        );
        let locked = KeyFacts { mnemonic: true, backed_up: true, at_rest: AtRest::Dpapi, at_rest_next: Some(AtRest::Dpapi), rewrapped: true, ..KeyFacts::default() };
        assert_eq!(
            json(&view(true, Unset, true, &memo, &locked)),
            r#"{"state":"on","stays":true,"mnemonic":true,"backed_up":true,"at_rest":"dpapi","rewrapped":true,"backup":"page"}"#,
            "a locked file has no lock to come"
        );
        let linux = KeyFacts { mnemonic: true, ..KeyFacts::default() };
        assert_eq!(json(&view(true, Unset, true, &memo, &linux)), r#"{"state":"on","stays":true,"mnemonic":true,"at_rest":"none","backup":"page"}"#);
        // Not loaded, or not from 24 words: nothing to say about its file.
        for v in [view(true, Unset, false, &memo, &locked), view(true, Unset, true, &memo, &KeyFacts { mnemonic: false, ..locked })] {
            assert!(v.at_rest.is_none() && v.at_rest_next.is_none() && !v.rewrapped, "{v:?}");
        }
        let back: WalletSwitch = serde_json::from_str(r#"{"state":"on","mnemonic":true}"#).unwrap();
        assert_eq!(back.at_rest, None, "an older node never sends it");
    }

    /// 🔒 A Mac's lock rides as `keychain`, both as the lock a file has and
    /// as the lock it gets once its words are saved, and reads back the same.
    #[test]
    fn the_keychain_lock_rides_as_keychain() {
        use EnvSwitch::*;
        let memo = SwitchMemo { remembered: true, error: None, auto: false };
        let json = |v: &WalletSwitch| serde_json::to_string(v).unwrap();
        let clear = KeyFacts { mnemonic: true, at_rest_next: Some(AtRest::Keychain), ..KeyFacts::default() };
        assert_eq!(
            json(&view(true, Unset, true, &memo, &clear)),
            r#"{"state":"on","stays":true,"mnemonic":true,"at_rest":"none","at_rest_next":"keychain","backup":"page"}"#
        );
        let locked = KeyFacts { mnemonic: true, backed_up: true, at_rest: AtRest::Keychain, at_rest_next: Some(AtRest::Keychain), rewrapped: true, ..KeyFacts::default() };
        assert_eq!(
            json(&view(true, Unset, true, &memo, &locked)),
            r#"{"state":"on","stays":true,"mnemonic":true,"backed_up":true,"at_rest":"keychain","rewrapped":true,"backup":"page"}"#,
            "a locked file has no lock to come"
        );
        let back: WalletSwitch = serde_json::from_str(r#"{"state":"on","mnemonic":true,"at_rest":"keychain","at_rest_next":"keychain"}"#).unwrap();
        assert_eq!((back.at_rest, back.at_rest_next), (Some(AtRest::Keychain), Some(AtRest::Keychain)));
        assert_eq!(serde_json::to_string(&AtRest::Keychain).unwrap(), r#""keychain""#);
    }

    #[test]
    fn the_words_routes_take_the_reveal_or_one_key_and_nothing_else() {
        assert_eq!(words_asked("/api/chia/words"), Some(WordsAsk::Reveal));
        assert_eq!(words_asked("/api/chia/words/saved?key=1234567890"), Some(WordsAsk::Saved(1234567890)));
        assert_eq!(words_asked("/api/chia/words/saved?key=0"), Some(WordsAsk::Saved(0)));
        assert_eq!(words_asked("/api/chia/words/saved?key=4294967295"), Some(WordsAsk::Saved(u32::MAX)));
        for bad in [
            "/api/chia/words/",
            "/api/chia/words?",
            "/api/chia/words?x",
            "/api/chia/words?key=1",
            "/api/chia/words/saved",
            "/api/chia/words/saved?",
            "/api/chia/words/saved?key=",
            "/api/chia/words/saved?key=+1",
            "/api/chia/words/saved?key=-1",
            "/api/chia/words/saved?key=4294967296",
            "/api/chia/words/saved?key=1&x=2",
            "/api/chia/words/saved?x=2&key=1",
            "/api/chia/words/saved?key=1&key=2",
            "/api/chia/words/saved?key= 1",
            "/api/chia/words/saved?key=0x1f",
            "/api/chia/words/saved/?key=1",
            "/api/chia/wordsx",
        ] {
            assert_eq!(words_asked(bad), None, "{bad}");
        }
        for ours in ["/api/chia/words", "/api/chia/words/", "/api/chia/words?x", "/api/chia/words/saved?key=1"] {
            assert!(is_words_target(ours), "{ours}");
        }
        for not_ours in ["/api/chia/wordsx", "/api/chia/wallet?on=1", "/api/chia/word"] {
            assert!(!is_words_target(not_ours), "{not_ours}");
        }
    }

    #[test]
    fn the_words_routes_are_not_under_the_switch_path() {
        for target in ["/api/chia/words", "/api/chia/words/saved?key=1"] {
            assert!(!target.starts_with("/api/chia/wallet"), "{target}");
            assert_eq!(turn_asked(target), None, "{target}");
        }
        assert!(!is_words_target("/api/chia/wallet?on=1"));
    }

    #[test]
    fn the_saved_flag_is_for_one_key_and_an_unreadable_one_is_reported() {
        let dir = std::env::temp_dir().join(format!("ssf-words-saved-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(SAVED_FILE);
        assert_eq!(saved_for(&path, 7), Ok(false), "no flag: not saved");
        std::fs::write(&path, br#"{"key":3781984839,"at":1730000000}"#).unwrap();
        assert_eq!(saved_for(&path, 3781984839), Ok(true));
        assert_eq!(saved_for(&path, 1532878573), Ok(false), "a flag for another key: a wallet made since");
        std::fs::write(&path, br#"{"key":"#).unwrap();
        let err = saved_for(&path, 3781984839).unwrap_err();
        assert!(err.contains(SAVED_FILE), "{err}");
        assert!(!saved_for(&path, 3781984839).unwrap_or(false), "the caller counts unreadable as not saved");
        #[cfg(feature = "chia-publish")]
        {
            let switch = dir.join(SWITCH_FILE);
            remember(&switch, true, 1).unwrap();
            remember_saved(&path, 1532878573, 9).unwrap();
            assert_eq!(saved_for(&path, 1532878573), Ok(true), "a torn flag is replaced whole");
            assert_eq!(saved_for(&path, 3781984839), Ok(false));
            assert_eq!(remembered(&switch), Ok(true), "the switch is untouched");
            let mut left: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
            left.sort();
            assert_eq!(left, vec![std::ffi::OsString::from(SWITCH_FILE), std::ffi::OsString::from(SAVED_FILE)]);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_operator_names_exact_dev_pages() {
        assert!(dev_pages_of(None).is_empty());
        assert!(dev_pages_of(Some(OsStr::new(""))).is_empty());
        assert_eq!(dev_pages_of(Some(OsStr::new("http://localhost:5173"))), vec!["http://localhost:5173"]);
        assert_eq!(
            dev_pages_of(Some(OsStr::new(" http://localhost:5173/ , ,http://127.0.0.1:1420"))),
            vec!["http://localhost:5173", "http://127.0.0.1:1420"]
        );
        assert_eq!(dev_pages_of(Some(OsStr::new("1"))), vec!["1"], "the old on-switch names no page, so no page passes");
    }

    #[test]
    fn only_a_named_dev_page_may_read_the_words() {
        let none: Vec<String> = vec![];
        let dev = dev_pages_of(Some(OsStr::new("http://localhost:5173")));
        let ok = |o: &str, h: &str, pages: &[String]| app_page(Some(o), Some(h), 8080, pages);
        // The desktop app's own page is refused on every OS: the app shows
        // the words in its backup window, and any program can send these.
        for pages in [&none, &dev] {
            for app in ["tauri://localhost", "TAURI://LOCALHOST", "http://tauri.localhost", "https://tauri.localhost", "http://tauri.localhost:8000"] {
                for host in ["127.0.0.1:8080", "localhost:8080"] {
                    assert!(!ok(app, host, pages), "{app} {host} {pages:?}");
                }
            }
        }
        // An operator who names the app's origin is taken at their word, as
        // for any listed page that local_page accepts.
        let named = dev_pages_of(Some(OsStr::new("tauri://localhost")));
        assert!(ok("tauri://localhost", "127.0.0.1:8080", &named));

        assert!(!ok("http://localhost:5173", "127.0.0.1:8080", &none), "a loopback page needs the operator's word");
        assert!(ok("http://localhost:5173", "127.0.0.1:8080", &dev), "the named dev page");
        assert!(ok("HTTP://LOCALHOST:5173", "127.0.0.1:8080", &dev), "case-blind");
        assert!(!ok("http://localhost:5174", "127.0.0.1:8080", &dev), "another port's page");
        assert!(!ok("http://127.0.0.1:5173", "127.0.0.1:8080", &dev), "exactly the named origin");
        assert!(!ok("http://localhost:8888", "127.0.0.1:8080", &dev), "a notebook on loopback");

        for pages in [&none, &dev] {
            assert!(!ok("https://example.com", "127.0.0.1:8080", pages), "a website");
            assert!(!ok("null", "127.0.0.1:8080", pages), "a sandboxed or file page");
            assert!(!app_page(None, Some("127.0.0.1:8080"), 8080, pages), "no Origin: a local process");
            assert!(!app_page(Some("http://localhost:5173"), None, 8080, pages), "no Host");
            assert!(!ok("http://localhost:5173", "rebound.example.com:8080", pages), "a re-bound Host");
            assert!(!ok("http://localhost:5173", "127.0.0.1:8081", pages), "another port's API");
        }
        let web = dev_pages_of(Some(OsStr::new("https://example.com")));
        assert!(!ok("https://example.com", "127.0.0.1:8080", &web), "a web origin never passes, listed or not");
    }

    #[test]
    fn a_words_answer_is_never_cached_and_readable_only_by_the_page_that_asked() {
        let head = words_reply_head("200 OK", Some("tauri://localhost"), 42);
        assert!(head.starts_with("HTTP/1.1 200 OK\r\n"), "{head}");
        for line in [
            "Content-Type: application/json\r\n",
            "Cache-Control: no-store\r\n",
            "X-Content-Type-Options: nosniff\r\n",
            "Access-Control-Allow-Origin: tauri://localhost\r\n",
            "Vary: Origin\r\n",
            "Content-Length: 42\r\n",
            "Connection: close\r\n",
        ] {
            assert!(head.contains(line), "{line:?} in {head}");
        }
        assert!(head.ends_with("\r\n\r\n"));
        assert_eq!(head.matches("Access-Control-Allow-Origin").count(), 1);
        let head = words_reply_head("403 Forbidden", None, 7);
        assert!(!head.contains("Access-Control-Allow-Origin"), "{head}");
        assert!(head.contains("Cache-Control: no-store\r\n") && head.contains("Vary: Origin\r\n"));
        let head = words_reply_head("403 Forbidden", Some("http://x\r\nSet-Cookie: a=b"), 7);
        assert!(!head.contains("Set-Cookie"), "no header can be smuggled: {head}");
    }

    #[test]
    fn the_backup_refusals_name_what_to_do() {
        assert!(BACKUP_PAGE_ONLY.contains("SSF_BANK_DEV_PAGES") && BACKUP_PAGE_ONLY.contains("24 words"));
        assert!(BACKUP_TURNING.contains("SHOW again") && BACKUP_KEY_CHANGED.contains("SHOW again"));
        assert!(BACKUP_NOT_SHOWN.contains("tap SHOW first"));
        for w in [BACKUP_PAGE_ONLY, BACKUP_TURNING, BACKUP_NOT_ON, BACKUP_SAVED, BACKUP_MISMATCH, BACKUP_KEY_CHANGED, BACKUP_NOT_SHOWN, BACKUP_UNREADABLE, BACKUP_BAD_ASK, BACKUP_NATIVE_ONLY] {
            assert!(!w.contains('"') && !w.contains('\\'), "plain words in a JSON string: {w}");
        }
    }

    /// The loaded wallet's meta for the words-route table: key fingerprint 7,
    /// shown to the page (`page`) and to the desktop app (`shell`) or not.
    fn meta(backed_up: bool, page: bool, shell: bool) -> WalletMeta {
        WalletMeta { fingerprint: 7, backed_up, reminted: false, revealed_page: page, revealed_shell: shell, ..WalletMeta::default() }
    }

    /// The meta with the words shown to `asker` alone, or to nobody.
    fn shown_to(asker: Asker, backed_up: bool, revealed: bool) -> WalletMeta {
        match asker {
            Asker::Page { .. } => meta(backed_up, revealed, false),
            Asker::Shell => meta(backed_up, false, revealed),
        }
    }

    /// The askers every words rule but NativeOnly applies to alike.
    const ASKERS: [Asker; 2] = [Asker::Page { allowed: true }, Asker::Shell];
    const PAGE: Asker = Asker::Page { allowed: true };

    #[test]
    fn with_no_wallet_loaded_a_words_ask_is_turning_or_not_on() {
        for asker in ASKERS {
            for ask in [WordsAsk::Reveal, WordsAsk::Saved(7)] {
                assert_eq!(words_step::<()>(ask, None, true, asker), WordsStep::Refuse(WordsRefusal::Turning), "{ask:?} {asker:?}");
                assert_eq!(words_step::<()>(ask, None, false, asker), WordsStep::Refuse(WordsRefusal::NotOn), "{ask:?} {asker:?}");
            }
            // A turn beside a loaded wallet (KEEP IT ON) is not "turning": the
            // key never changes in a run once loaded.
            assert_eq!(words_step(WordsAsk::Saved(7), Some(((), meta(true, false, false))), true, asker), WordsStep::SavedIdempotent);
            assert_eq!(words_step(WordsAsk::Reveal, Some(("key", meta(false, false, false))), true, asker), WordsStep::ReadFile { wallet: "key", fingerprint: 7 });
        }
    }

    #[test]
    fn a_reveal_reads_the_file_until_the_words_are_marked_saved() {
        for asker in ASKERS {
            let step = |m| words_step(WordsAsk::Reveal, Some(("key", m)), false, asker);
            for (page, shell) in [(false, false), (true, false), (false, true), (true, true)] {
                assert_eq!(step(meta(false, page, shell)), WordsStep::ReadFile { wallet: "key", fingerprint: 7 }, "shown again until saved: {asker:?}");
                assert_eq!(step(meta(true, page, shell)), WordsStep::Refuse(WordsRefusal::AlreadySaved), "saved: never shown again, to either: {asker:?}");
            }
        }
    }

    /// A save that lands while the reveal reads the file (another tab's I
    /// SAVED) wins: the words are not shown after they are marked saved. A
    /// reveal that lands arms its own asker's mark only.
    #[test]
    fn a_reveal_lands_only_while_the_words_are_not_marked_saved() {
        let mut m = meta(false, false, false);
        assert_eq!(reveal_lands(Some(&mut m), 7, PAGE), Ok(()));
        assert_eq!(m, meta(false, true, false), "shown to the page: the page's I SAVED may follow, not the app's");
        let mut m = meta(false, false, false);
        assert_eq!(reveal_lands(Some(&mut m), 7, Asker::Shell), Ok(()));
        assert_eq!(m, meta(false, false, true), "shown in the app: the app's mark may follow, not the page's");
        let mut m = meta(false, true, false);
        assert_eq!(reveal_lands(Some(&mut m), 7, Asker::Shell), Ok(()));
        assert_eq!(m, meta(false, true, true), "each keeps its own");
        for asker in ASKERS {
            let mut saved = meta(true, false, false);
            assert_eq!(reveal_lands(Some(&mut saved), 7, asker), Err(WordsRefusal::AlreadySaved));
            assert_eq!(saved, meta(true, false, false));
            let mut other = meta(false, false, false);
            assert_eq!(reveal_lands(Some(&mut other), 8, asker), Err(WordsRefusal::KeyChanged));
            assert_eq!(other, meta(false, false, false));
            assert_eq!(reveal_lands(None, 7, asker), Err(WordsRefusal::NotOn));
        }
    }

    #[test]
    fn a_saved_mark_checks_the_key_then_saved_then_shown() {
        use WordsStep::*;
        // (asked key, backed_up, revealed to this asker) → step, in the route's order.
        let table = [
            ((8, true, true), Refuse(WordsRefusal::KeyChanged)),
            ((8, true, false), Refuse(WordsRefusal::KeyChanged)),
            ((8, false, true), Refuse(WordsRefusal::KeyChanged)),
            ((8, false, false), Refuse(WordsRefusal::KeyChanged)),
            ((7, true, false), SavedIdempotent),
            ((7, true, true), SavedIdempotent),
            ((7, false, false), Refuse(WordsRefusal::NotShown)),
            ((7, false, true), WriteFlag { key: 7 }),
        ];
        for asker in ASKERS {
            for ((asked, backed_up, revealed), want) in table {
                assert_eq!(
                    words_step(WordsAsk::Saved(asked), Some(((), shown_to(asker, backed_up, revealed))), false, asker),
                    want,
                    "{asker:?}: key {asked}, backed_up {backed_up}, revealed {revealed}"
                );
            }
        }
    }

    /// 🖥️ A page reveal never arms the desktop app's saved mark, and the
    /// app's reveal never arms the page's: a page script that can trigger a
    /// testnet reveal cannot mark the words saved for the app.
    #[test]
    fn a_reveal_arms_only_the_saved_mark_of_whoever_asked() {
        let mark = |m, asker| words_step(WordsAsk::Saved(7), Some(((), m)), false, asker);
        assert_eq!(mark(meta(false, true, false), Asker::Shell), WordsStep::Refuse(WordsRefusal::NotShown), "a page reveal does not arm the app");
        assert_eq!(mark(meta(false, false, true), PAGE), WordsStep::Refuse(WordsRefusal::NotShown), "the app's reveal does not arm the page");
        assert_eq!(mark(meta(false, true, false), PAGE), WordsStep::WriteFlag { key: 7 });
        assert_eq!(mark(meta(false, false, true), Asker::Shell), WordsStep::WriteFlag { key: 7 });
        // The same through reveal_lands, as the route runs it.
        let mut m = meta(false, false, false);
        reveal_lands(Some(&mut m), 7, PAGE).unwrap();
        assert_eq!(mark(m, Asker::Shell), WordsStep::Refuse(WordsRefusal::NotShown));
        let mut m = meta(false, false, false);
        reveal_lands(Some(&mut m), 7, Asker::Shell).unwrap();
        assert_eq!(mark(m, PAGE), WordsStep::Refuse(WordsRefusal::NotShown));
        assert_eq!(mark(m, Asker::Shell), WordsStep::WriteFlag { key: 7 });
        // Once saved by either, neither is shown the words again.
        for asker in ASKERS {
            assert_eq!(words_step(WordsAsk::Reveal, Some(((), meta(true, true, true))), false, asker), WordsStep::Refuse(WordsRefusal::AlreadySaved));
        }
    }

    /// 🖥️ The desktop app is never NativeOnly, on any network and with any
    /// wallet; a page that is not allowed always is, first; an allowed page
    /// and the app then take the same step.
    #[test]
    fn the_app_is_never_native_only_and_a_page_not_allowed_always_is() {
        for ask in [WordsAsk::Reveal, WordsAsk::Saved(7), WordsAsk::Saved(8)] {
            for turning in [false, true] {
                let mut loads: Vec<Option<((), WalletMeta)>> = vec![None];
                for backed_up in [false, true] {
                    for page in [false, true] {
                        for shell in [false, true] {
                            loads.push(Some(((), meta(backed_up, page, shell))));
                        }
                    }
                }
                for loaded in loads {
                    let app = words_step(ask, loaded, turning, Asker::Shell);
                    assert_ne!(app, WordsStep::Refuse(WordsRefusal::NativeOnly), "{ask:?} {loaded:?}");
                    let blocked = words_step(ask, loaded, turning, Asker::Page { allowed: false });
                    assert_eq!(blocked, WordsStep::Refuse(WordsRefusal::NativeOnly), "{ask:?} {loaded:?}");
                    // The same rules once each reads its own shown flag.
                    let mirrored = loaded.map(|(k, m)| (k, WalletMeta { revealed_page: m.revealed_shell, revealed_shell: m.revealed_page, ..m }));
                    assert_eq!(words_step(ask, mirrored, turning, PAGE), app, "{ask:?} {loaded:?}");
                }
            }
        }
    }

    #[test]
    fn a_page_is_allowed_only_on_a_test_network_with_no_channel_and_a_mint_needs_one_or_the_other() {
        assert!(page_allowed(true, false), "testnet, no app channel: the page reveal, as before");
        assert!(!page_allowed(true, true), "the app's channel is on: only the app shows the words");
        assert!(!page_allowed(false, false), "mainnet: never the page");
        assert!(!page_allowed(false, true));
        assert!(may_mint(true, false) && may_mint(true, true) && may_mint(false, true));
        assert!(!may_mint(false, false), "a mainnet node the app did not start never mints");
    }

    /// 🖥️ The fingerprint's `backup`, in every state's JSON: `native` with the
    /// channel, `page` on a test network without it, `none` otherwise.
    #[test]
    fn the_fingerprint_says_who_shows_the_words() {
        assert_eq!(backup_of(true, true), Backup::Native);
        assert_eq!(backup_of(false, true), Backup::Native);
        assert_eq!(backup_of(true, false), Backup::Page);
        assert_eq!(backup_of(false, false), Backup::None);
        let memo = SwitchMemo::default();
        let facts = KeyFacts { mnemonic: true, ..KeyFacts::default() };
        for (backup, word) in [(Backup::Native, "native"), (Backup::Page, "page"), (Backup::None, "none")] {
            for (built, loaded) in [(true, true), (true, false), (false, false)] {
                let v = super::view(built, EnvSwitch::Unset, loaded, &memo, &facts, backup);
                let json = serde_json::to_string(&v).unwrap();
                assert!(json.ends_with(&format!(r#","backup":"{word}"}}"#)), "{json}");
                let back: WalletSwitch = serde_json::from_str(&json).unwrap();
                assert_eq!(back, v);
            }
        }
        let json = serde_json::to_string(&super::view(true, EnvSwitch::Unset, true, &memo, &facts, Backup::Native)).unwrap();
        assert_eq!(json, r#"{"state":"on","mnemonic":true,"at_rest":"none","backup":"native"}"#);
        assert!(serde_json::from_str::<WalletSwitch>(r#"{"state":"on","backup":"shell"}"#).is_err(), "only the three values");
    }

    /// The crate's `println!` (main.rs) is the one this out-of-line module
    /// sees, as in every module of the crate.
    #[test]
    fn the_crate_println_reaches_this_module() {
        assert!(std::hint::black_box(println!(@ssf_shell_channel_probe)));
    }

    #[test]
    fn a_words_refusal_is_a_409_and_only_the_saved_one_says_saved() {
        let cases = [
            (WordsRefusal::NativeOnly, BACKUP_NATIVE_ONLY),
            (WordsRefusal::Turning, BACKUP_TURNING),
            (WordsRefusal::NotOn, BACKUP_NOT_ON),
            (WordsRefusal::AlreadySaved, BACKUP_SAVED),
            (WordsRefusal::KeyChanged, BACKUP_KEY_CHANGED),
            (WordsRefusal::NotShown, BACKUP_NOT_SHOWN),
        ];
        for (why, error) in cases {
            let (status, body) = why.answer();
            assert_eq!(status, "409 Conflict", "{why:?}");
            if why == WordsRefusal::AlreadySaved {
                assert_eq!(body, serde_json::json!({ "ok": false, "saved": true, "error": error }));
            } else {
                assert_eq!(body, serde_json::json!({ "ok": false, "error": error }), "{why:?}");
            }
        }
    }

    #[test]
    fn a_reveal_shows_only_words_that_make_the_loaded_key() {
        assert!(words_match(7, &"pk", 7, &"pk"));
        assert!(!words_match(8, &"pk", 7, &"pk"), "another fingerprint on disk");
        assert!(!words_match(7, &"other", 7, &"pk"), "the same fingerprint, another wallet key");
        assert!(!words_match(8, &"other", 7, &"pk"));
    }

    #[test]
    fn a_saved_mark_answers_with_the_view_and_a_note_only_when_unconfirmed() {
        let saved = WalletSwitch { stays: true, mnemonic: true, backed_up: true, ..sw(WalletState::On) };
        let (status, body) = saved_answer(&saved, None);
        assert_eq!(status, "200 OK");
        assert_eq!(body, serde_json::json!({ "ok": true, "wallet": { "state": "on", "stays": true, "mnemonic": true, "backed_up": true, "backup": "page" } }));

        // The write failed but the flag holds the key: a 200, the view with
        // `backed_up`, and the note.
        let FailedMark::Landed { note } = after_failed_mark("dir sync failed", Ok(true)) else {
            panic!("a flag read back with the key is saved");
        };
        assert_eq!(note, "saved, but not confirmed on disk (dir sync failed)");
        let (status, body) = saved_answer(&saved, Some(&note));
        assert_eq!(status, "200 OK");
        assert_eq!(body["ok"], true);
        assert_eq!(body["wallet"]["backed_up"], true);
        assert_eq!(body["note"], note.as_str());
        assert_eq!(body.as_object().unwrap().len(), 3);

        // Not written, or unreadable: the 500, and the words stay not saved.
        let lost = FailedMark::Lost { error: "the Bank could not record it (disk full); your words are fine, tap I SAVED again".into() };
        assert_eq!(after_failed_mark("disk full", Ok(false)), lost, "the flag holds another key or none");
        assert_eq!(after_failed_mark("disk full", Err("unreadable".into())), lost, "unreadable counts as not written");
    }

    #[test]
    fn a_words_answer_is_readable_by_the_page_that_passed_or_the_granted_one_for_its_403() {
        assert_eq!(words_allow_origin(true, Some("tauri://localhost"), true), Some("tauri://localhost"));
        assert_eq!(
            words_allow_origin(true, Some("http://localhost:5173"), false),
            Some("http://localhost:5173"),
            "the exact origin app_page passed, whatever the wider rule says"
        );
        assert_eq!(words_allow_origin(false, Some("http://localhost:5174"), true), Some("http://localhost:5174"), "a 403 a dev page can read");
        assert_eq!(words_allow_origin(false, Some("https://example.com"), false), None, "a 403 a website cannot read");
        assert_eq!(words_allow_origin(false, None, false), None);
        assert_eq!(words_allow_origin(true, None, false), None);
    }

    /// ⛓️ Mainnet is not gated: on every network the wallet starts, turns and
    /// reads as the environment and the Bank's switch say, so SSF_CHIA_LANE=1
    /// or a remembered switch starts it on mainnet too, and the Bank reads
    /// Ready or On there, never a state of its own. What still differs off a
    /// test network is who shows the words (`backup`: the desktop app or
    /// nobody, never the page) and who may mint ([`may_mint`]).
    #[test]
    fn mainnet_starts_turns_and_reads_the_wallet_as_testnet11_does() {
        use crate::chia_network::ChiaNet;
        use EnvSwitch::*;
        assert!(starts_on(true, false, On, false), "SSF_CHIA_LANE=1 starts it on any network");
        assert!(starts_on(true, false, Unset, true), "and so does a remembered switch");
        assert!(!starts_on(true, false, Off, true));
        for env in [Unset, On, Off] {
            assert_eq!(turn_refusal(true, None, env, true), (env == Off).then_some(OFF_WORDS), "{env:?}");
            assert_eq!(turn_refusal(false, None, env, true), Some(UNBUILT_WORDS), "{env:?}");
        }
        let memo = SwitchMemo { remembered: true, error: None, auto: false };
        let on_disk = KeyFacts { identity_on_disk: true, ..KeyFacts::default() };
        let loaded = KeyFacts { mnemonic: true, ..KeyFacts::default() };
        for net in ChiaNet::ALL {
            for channel in [false, true] {
                let backup = backup_of(net.is_test(), channel);
                let word = match backup {
                    Backup::Native => "native",
                    Backup::Page => "page",
                    Backup::None => "none",
                };
                let ready = super::view(true, Unset, false, &memo, &on_disk, backup);
                assert_eq!(serde_json::to_string(&ready).unwrap(), format!(r#"{{"state":"ready","seed":true,"mnemonic":true,"backup":"{word}"}}"#), "{net:?} channel={channel}");
                let on = super::view(true, Unset, true, &memo, &loaded, backup);
                assert_eq!(serde_json::to_string(&on).unwrap(), format!(r#"{{"state":"on","stays":true,"mnemonic":true,"at_rest":"none","backup":"{word}"}}"#), "{net:?} channel={channel}");
                assert_eq!(super::view(true, Off, false, &memo, &on_disk, backup).state, WalletState::Off, "SSF_CHIA_LANE=0 still holds it off");
                if !net.is_test() {
                    assert_ne!(backup, Backup::Page, "off a test network the page never shows the words");
                    assert_eq!(may_mint(net.is_test(), channel), channel, "a mainnet mint needs the desktop app's channel");
                }
            }
        }
        // `gated` was mainnet's state until the desktop app showed the words
        // itself; no network has it now.
        assert!(serde_json::from_str::<WalletSwitch>(r#"{"state":"gated"}"#).is_err());
        let unset = no_wallet_words(Unset, ChiaNet::Mainnet, true, "take a mojo");
        assert_eq!(unset, "this node's SSF wallet is not on yet: turn it on in the SpacePhone's 🏦 BANK to take a mojo");
        assert!(!unset.contains("mainnet"), "{unset}");
    }

    /// 🏦 On a network that is not a test network, or on a test network
    /// while the desktop app's channel is on, every page ask is NativeOnly,
    /// ahead of every other rule: never ReadFile or WriteFlag, the only steps
    /// that open a file, whatever wallet is loaded.
    #[test]
    fn off_a_test_network_a_words_ask_is_native_only_before_any_file_is_read() {
        for (test_net, channel) in [(false, false), (false, true), (true, true)] {
            let asker = Asker::Page { allowed: page_allowed(test_net, channel) };
            for ask in [WordsAsk::Reveal, WordsAsk::Saved(7), WordsAsk::Saved(8)] {
                for turning in [false, true] {
                    assert_eq!(words_step::<()>(ask, None, turning, asker), WordsStep::Refuse(WordsRefusal::NativeOnly), "{ask:?}");
                    for (backed_up, page, shell) in [(false, false, false), (false, true, false), (false, false, true), (true, false, false), (true, true, true)] {
                        let step = words_step(ask, Some(("key", meta(backed_up, page, shell))), turning, asker);
                        assert_eq!(step, WordsStep::Refuse(WordsRefusal::NativeOnly), "{ask:?} {backed_up} {page} {shell} test_net={test_net} channel={channel}");
                        let on_test = words_step(ask, Some(("key", meta(backed_up, page, shell))), turning, Asker::Page { allowed: page_allowed(true, false) });
                        assert_ne!(on_test, WordsStep::Refuse(WordsRefusal::NativeOnly), "a test network with no channel keeps its rules");
                    }
                }
            }
        }
        let (status, body) = WordsRefusal::NativeOnly.answer();
        assert_eq!(status, "409 Conflict");
        assert_eq!(body, serde_json::json!({ "ok": false, "error": "Only the desktop app shows these 24 words, in its own window. This page cannot." }));
    }

    /// The route asks [`native_only`] before [`app_page`]: it takes no
    /// origin and no dev pages, so no page and no SSF_BANK_DEV_PAGES lifts it,
    /// on mainnet and, while the desktop app's channel is on, on testnet too.
    #[test]
    fn the_route_refuses_the_words_off_a_test_network_before_the_page_gate() {
        for target in ["/api/chia/words", "/api/chia/words/saved?key=7"] {
            assert_eq!(native_only(false, target), Some(WordsRefusal::NativeOnly.answer()), "{target}");
            assert_eq!(native_only(true, target), None, "an allowed page goes on to the page gate: {target}");
        }
        for bad in ["/api/chia/words/", "/api/chia/words?x", "/api/chia/words/saved?key="] {
            assert_eq!(native_only(false, bad), None, "an ask for nothing is still the gate's, then a 400: {bad}");
        }

        // The route's own decision, [`words_gate`], as main.rs matches it:
        // mainnet with or without the channel, and testnet with it, refuse
        // every origin; testnet without it keeps the page gate.
        let none: Vec<String> = vec![];
        let dev = dev_pages_of(Some(OsStr::new("http://localhost:5173")));
        let host = Some("127.0.0.1:8080");
        let origins = [
            None,
            Some("tauri://localhost"),
            Some("http://tauri.localhost"),
            Some("https://tauri.localhost"),
            Some("http://localhost:5173"),
            Some("http://127.0.0.1:4173"),
            Some("https://example.com"),
            Some("null"),
        ];
        let refused = [(false, false), (false, true), (true, true)];
        for pages in [&none, &dev] {
            for origin in origins {
                let page = if app_page(origin, host, 8080, pages) { WordsGate::Pass } else { WordsGate::Forbidden };
                for target in ["/api/chia/words", "/api/chia/words/saved?key=7"] {
                    for (test_net, channel) in refused {
                        assert_eq!(
                            words_gate(page_allowed(test_net, channel), target, origin, host, 8080, pages),
                            WordsGate::NativeOnly(WordsRefusal::NativeOnly.answer()),
                            "{target} {origin:?} {pages:?} test_net={test_net} channel={channel}"
                        );
                    }
                    assert_eq!(words_gate(page_allowed(true, false), target, origin, host, 8080, pages), page, "a test network with no channel keeps the page gate");
                }
                for (test_net, channel) in refused {
                    assert_eq!(words_gate(page_allowed(test_net, channel), "/api/chia/words/", origin, host, 8080, pages), page, "an ask for nothing is the gate's");
                }
            }
        }
        assert_eq!(words_gate(true, "/api/chia/words", Some("tauri://localhost"), host, 8080, &none), WordsGate::Forbidden, "the app's page, with no channel");
        assert_eq!(words_gate(true, "/api/chia/words", Some("http://tauri.localhost"), host, 8080, &dev), WordsGate::Forbidden);
        assert_eq!(words_gate(true, "/api/chia/words", Some("https://tauri.localhost"), host, 8080, &dev), WordsGate::Forbidden);
        assert_eq!(words_gate(true, "/api/chia/words", Some("http://localhost:5173"), host, 8080, &dev), WordsGate::Pass);
        assert_eq!(words_gate(true, "/api/chia/words", Some("https://example.com"), host, 8080, &dev), WordsGate::Forbidden);
        assert_eq!(
            words_gate(page_allowed(true, true), "/api/chia/words", Some("tauri://localhost"), host, 8080, &none),
            WordsGate::NativeOnly(WordsRefusal::NativeOnly.answer()),
            "the desktop app's own page too, while its channel is on"
        );
    }
}
