// The app's own commands get an ACL manifest, so each is refused unless a
// capability grants it: capabilities/main.json gives the game page's window
// `open_backup` only, capabilities/reveal.json gives the backup window the
// two reveal commands only (permission names take dashes: allow-open-backup).
//
// ⛓️ A release names its Chia network in `SSF_RELEASE_NET` (release.yml).
// When that is set, the app must be built for exactly that network, or the
// build stops here: the `chia-mainnet` feature is handed to this crate
// through the bundler's command line, and a release whose flag was lost on
// the way would otherwise ship an app that starts its node on the test
// network. A build that passes says so in one warning line, so the release's
// own log shows that this check ran. Unset, as in every developer's build,
// nothing is checked and nothing is said.
const RELEASE_NET_ENV: &str = "SSF_RELEASE_NET";

fn main() {
    println!("cargo:rerun-if-env-changed={RELEASE_NET_ENV}");
    let built = if std::env::var_os("CARGO_FEATURE_CHIA_MAINNET").is_some() { "mainnet" } else { "testnet11" };
    if let Some(asked) = std::env::var_os(RELEASE_NET_ENV) {
        if asked != built {
            panic!(
                "{RELEASE_NET_ENV}={}, but this app is being built for {built}: the `chia-mainnet` feature decides its network (src/shell_channel.rs, SHELL_NET)",
                asked.to_string_lossy()
            );
        }
        println!("cargo:warning=this app is built for Chia {built}, as {RELEASE_NET_ENV} asks");
    }
    if let Err(e) = tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["open_backup", "backup_reveal", "backup_saved"])),
    ) {
        panic!("tauri-build: {e:#}");
    }
}
