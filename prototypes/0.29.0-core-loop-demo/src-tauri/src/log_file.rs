//! 📝 The game's log on Windows.
//!
//! The released app has no console there (main.rs `windows_subsystem`), so whatever it and the node
//! printed was lost, and nobody could look up afterwards why two computers had not found each other.
//! Now it goes to `%LOCALAPPDATA%\StarStationFurlong\logs`: `game.log` is this run or the last one,
//! `game-1.log` the one before it, and so on. Nothing sends these files anywhere.
//!
//! The file becomes the app's own stdout and stderr, before anything is printed. The node gets that
//! stderr as it is spawned (shell_channel.rs `attach`), so it writes to the same file, also when the
//! app is gone. An output that leads somewhere, as with a developer's console, stays as it is.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// How many earlier runs stay.
const RUNS_BEFORE: usize = 5;

/// A file that gets longer than this…
const MOST: u64 = 8 << 20;
/// …keeps how the run began…
const FIRST: u64 = 64 << 10;
/// …and the newest.
const NEWEST: u64 = 4 << 20;

/// This run's file.
struct RunLog {
    /// Writes at the end, wherever that is by then. The app's and the node's outputs do so too.
    end: File,
    /// Reads it, and cuts it.
    whole: File,
    /// Its length after the last note of the time.
    noted: u64,
}

impl RunLog {
    fn open(dir: &Path, now: SystemTime) -> io::Result<RunLog> {
        fs::create_dir_all(dir)?;
        let of_run = |ago: usize| dir.join(if ago == 0 { "game.log".to_owned() } else { format!("game-{ago}.log") });
        for ago in (0..RUNS_BEFORE).rev() {
            // (Another game that still writes to its file goes on doing so under the new name.)
            let _ = fs::rename(of_run(ago), of_run(ago + 1));
        }
        let whole = OpenOptions::new().create(true).truncate(true).read(true).write(true).open(of_run(0))?;
        let end = OpenOptions::new().append(true).open(of_run(0))?;
        let mut log = RunLog { end, whole, noted: 0 };
        log.add(&format!(
            "📝 StarStation Furlong {}, started {} UTC.\n   \
             Nothing sends this file anywhere. It holds your wallet's address and internet addresses, yours and those of players you were connected with: think of that before you show it to anybody.\n   \
             A line with ⏱ says when the lines above it were written.\n",
            env!("CARGO_PKG_VERSION"),
            utc(now),
        ))?;
        log.noted = log.len()?;
        Ok(log)
    }

    fn len(&self) -> io::Result<u64> {
        Ok(self.whole.metadata()?.len())
    }

    /// In one piece, so that no line of the node's gets into it.
    fn add(&mut self, text: &str) -> io::Result<()> {
        self.end.write_all(text.as_bytes())
    }

    /// Notes the time if there is something new (the node's lines don't say it), and cuts a file
    /// that has got too long.
    fn look(&mut self, now: SystemTime) -> io::Result<()> {
        if self.len()? == self.noted {
            return Ok(());
        }
        self.add(&format!("⏱ {} UTC\n", utc(now)))?;
        if self.len()? > MOST {
            self.cut()?;
        }
        self.noted = self.len()?;
        Ok(())
    }

    /// Takes the middle out, in whole lines. (What is written just as it is taken out is lost.)
    fn cut(&mut self) -> io::Result<()> {
        let mut first = Vec::new();
        self.whole.seek(SeekFrom::Start(0))?;
        (&self.whole).take(FIRST).read_to_end(&mut first)?;
        first.truncate(first.iter().rposition(|&b| b == b'\n').map_or(0, |at| at + 1));
        let mut newest = Vec::new();
        self.whole.seek(SeekFrom::End(-(NEWEST as i64)))?;
        self.whole.read_to_end(&mut newest)?;
        let line = newest.iter().position(|&b| b == b'\n').map_or(0, |at| at + 1);
        self.whole.set_len(0)?;
        self.end.write_all(&[&first, "\n✂ Lines were taken out here, as this file had got too long.\n\n".as_bytes(), &newest[line..]].concat())
    }
}

/// `2026-12-27 20:31:05`.
fn utc(time: SystemTime) -> String {
    let secs = time.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
    // The calendar in spans of 400 years, each year from March on: a leap day is then its last
    // (Howard Hinnant's `civil_from_days`).
    let days = secs / 86_400 + 719_468;
    let (span, day) = (days / 146_097, days % 146_097);
    let year = (day - day / 1_460 + day / 36_524 - day / 146_096) / 365;
    let day = day - (365 * year + year / 4 - year / 100);
    let month = (5 * day + 2) / 153;
    let day = day - (153 * month + 2) / 5 + 1;
    let (month, next) = if month < 10 { (month + 3, 0) } else { (month - 9, 1) };
    format!("{}-{month:02}-{day:02} {:02}:{:02}:{:02}", span * 400 + year + next, secs / 3_600 % 24, secs / 60 % 60, secs % 60)
}

/// Sends what the app and the node print to this run's file in `dir`, unless it leads somewhere
/// already. Called before anything is printed or spawned. Where no file can be written the game
/// runs without one.
#[cfg(windows)]
pub fn start(dir: &Path) {
    use std::os::windows::io::IntoRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{GetFileType, FILE_TYPE_UNKNOWN};
    use windows_sys::Win32::System::Console::{GetStdHandle, SetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE};

    // An app from the desktop has none, or what stands there is no output at all.
    // SAFETY: both only look the value up, whatever it is.
    let lost = |output| unsafe { GetFileType(GetStdHandle(output)) == FILE_TYPE_UNKNOWN };
    let outputs = [STD_OUTPUT_HANDLE, STD_ERROR_HANDLE].into_iter().filter(|&output| lost(output)).collect::<Vec<_>>();
    if outputs.is_empty() {
        return;
    }
    let Ok(mut log) = RunLog::open(dir, SystemTime::now()) else { return };
    let Ok(file) = log.end.try_clone() else { return };
    let file = file.into_raw_handle();
    for output in outputs {
        // SAFETY: the handle is open, and never closed from here on.
        unsafe { SetStdHandle(output, file) };
    }
    let _ = std::thread::Builder::new().name("ssf-log".into()).spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(10));
        let _ = log.look(SystemTime::now());
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::time::Duration;

    /// A folder of the test's own, gone at its end. (Made before the files in it are opened, so
    /// they are closed by then, as Windows wants it.)
    struct Folder(PathBuf);

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    impl std::ops::Deref for Folder {
        type Target = Path;
        fn deref(&self) -> &Path {
            &self.0
        }
    }

    fn folder(name: &str) -> Folder {
        Folder(std::env::temp_dir().join(format!("ssf-log-{name}-{}", std::process::id())))
    }

    fn at(secs: u64) -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(secs)
    }

    #[test]
    fn a_time_is_written_out_in_utc() {
        assert_eq!(utc(at(0)), "1970-01-01 00:00:00");
        assert_eq!(utc(at(951_782_399)), "2000-02-28 23:59:59");
        assert_eq!(utc(at(951_782_400)), "2000-02-29 00:00:00");
        assert_eq!(utc(at(1_798_403_465)), "2026-12-27 20:31:05");
        assert_eq!(utc(at(1_798_761_599)), "2026-12-31 23:59:59");
        assert_eq!(utc(at(4_107_542_400)), "2100-03-01 00:00:00");
    }

    #[test]
    fn the_last_runs_stay_and_the_oldest_goes() {
        let dir = folder("runs");
        for run in 0..8 {
            RunLog::open(&dir, at(run * 86_400)).unwrap();
        }
        let started = |name: &str| fs::read_to_string(dir.join(name)).unwrap().lines().next().unwrap().split("started ").last().unwrap()[..10].to_owned();
        assert_eq!(started("game.log"), "1970-01-08");
        for ago in 1..=RUNS_BEFORE as u64 {
            assert_eq!(started(&format!("game-{ago}.log")), format!("1970-01-0{}", 8 - ago));
        }
        assert_eq!(fs::read_dir(&*dir).unwrap().count(), RUNS_BEFORE + 1);
    }

    #[test]
    fn another_game_goes_on_writing_to_its_own_file() {
        let dir = folder("two");
        let mut one = RunLog::open(&dir, at(0)).unwrap();
        let _two = RunLog::open(&dir, at(60)).unwrap();
        one.add("of the first\n").unwrap();
        assert!(fs::read_to_string(dir.join("game-1.log")).unwrap().ends_with("of the first\n"));
        assert!(!fs::read_to_string(dir.join("game.log")).unwrap().contains("of the first"));
    }

    #[test]
    fn the_time_is_noted_only_after_something_new() {
        let dir = folder("time");
        let mut log = RunLog::open(&dir, at(0)).unwrap();
        // (The node's output is a file of its own that writes at the end.)
        let mut node = OpenOptions::new().append(true).open(dir.join("game.log")).unwrap();
        log.look(at(10)).unwrap();
        node.write_all(b"dialing\n").unwrap();
        log.look(at(20)).unwrap();
        log.look(at(30)).unwrap();
        node.write_all(b"in\n").unwrap();
        log.look(at(40)).unwrap();
        let text = fs::read_to_string(dir.join("game.log")).unwrap();
        assert_eq!(text.lines().skip(3).collect::<Vec<_>>(), ["dialing", "⏱ 1970-01-01 00:00:20 UTC", "in", "⏱ 1970-01-01 00:00:40 UTC"]);
    }

    #[test]
    fn a_file_that_got_too_long_keeps_its_first_lines_and_the_newest() {
        let dir = folder("long");
        let mut log = RunLog::open(&dir, at(0)).unwrap();
        let mut node = OpenOptions::new().append(true).open(dir.join("game.log")).unwrap();
        let lines = |from: usize, to: usize| (from..to).map(|n| format!("line {n:07} of the node's\n")).collect::<String>();
        let count = MOST as usize / lines(0, 1).len();
        node.write_all(lines(0, count).as_bytes()).unwrap();
        log.look(at(10)).unwrap();
        // The node goes on at the end of what is left.
        node.write_all(lines(count, count + 1).as_bytes()).unwrap();
        log.look(at(20)).unwrap();
        let text = fs::read_to_string(dir.join("game.log")).unwrap();
        assert!(text.len() as u64 <= FIRST + NEWEST + 1_000, "{} left", text.len());
        assert!(text.starts_with("📝 StarStation Furlong ") && text.contains("\nline 0000000 of the node's\n"));
        assert_eq!(text.matches('✂').count(), 1);
        assert!(text.ends_with(&format!("{}⏱ 1970-01-01 00:00:10 UTC\n{}⏱ 1970-01-01 00:00:20 UTC\n", lines(count - 1_000, count), lines(count, count + 1))));
        assert!(text.lines().skip(3).all(|line| line.is_empty() || line.starts_with(['⏱', '✂']) || line.len() + 1 == lines(0, 1).len()), "whole lines");
    }

    /// The app of a release has no outputs: here a second copy of this test drops its own, starts
    /// the log, prints, and spawns something that prints, as the app spawns the node.
    #[cfg(windows)]
    #[test]
    fn what_the_app_and_the_node_print_is_in_the_file() {
        use std::process::{Command, Stdio};
        use windows_sys::Win32::System::Console::{SetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE};
        const DIR: &str = "SSF_LOG_FILE_TEST";
        if let Some(dir) = std::env::var_os(DIR) {
            for output in [STD_OUTPUT_HANDLE, STD_ERROR_HANDLE] {
                // SAFETY: no output is a value that it takes.
                unsafe { SetStdHandle(output, std::ptr::null_mut()) };
            }
            start(Path::new(&dir));
            // (Not `println!`: the test harness keeps that for itself.)
            writeln!(io::stdout(), "from the app").unwrap();
            writeln!(io::stderr(), "an error of the app's").unwrap();
            let node = Command::new("cmd").args(["/c", "echo from the node 1>&2"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit()).status();
            assert!(node.unwrap().success());
            return;
        }
        let dir = folder("outputs");
        let me = "log_file::tests::what_the_app_and_the_node_print_is_in_the_file";
        let status = Command::new(std::env::current_exe().unwrap()).args([me, "--exact"]).env(DIR, &*dir).status().unwrap();
        assert!(status.success());
        let text = fs::read_to_string(dir.join("game.log")).unwrap();
        for line in ["from the app", "an error of the app's", "from the node"] {
            assert!(text.lines().any(|l| l.trim_end() == line), "{line} is missing in: {text}");
        }
    }
}
