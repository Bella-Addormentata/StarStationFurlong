//! 🚪 A request to close the game that comes to the wrong window, on Windows.
//!
//! The event loop (tao) has a window of its own there. Nobody sees it, but Windows counts it as
//! visible, so a program that asks the game to close may take it for the game's: .NET's
//! `CloseMainWindow` does while the game is minimized. The request then closed that window and not
//! the game. And once the game's own window was closed too, the game and its node ran on unseen,
//! since the loop comes to its end through messages to the window it had lost.
//!
//! So such a request goes on to the game's own window, which takes it as a click on its X.

use std::ptr::{null, null_mut};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetWindowThreadProcessId, PostMessageW, WM_CLOSE};

/// The class of the loop's window (tao, `THREAD_EVENT_TARGET_WINDOW_CLASS`).
const LOOPS_WINDOW: &str = "Tao Thread Event Target";

/// Any number that tao doesn't use for the same window.
const SUBCLASS_ID: usize = 0x55F;

/// The window of the event loop that runs on this thread.
fn loops_window() -> Option<HWND> {
    let class: Vec<u16> = LOOPS_WINDOW.encode_utf16().chain([0]).collect();
    let mut window = null_mut();
    loop {
        // (Another program made with Tauri has a window of this class too.)
        // SAFETY: the class name ends in 0 and outlives the calls, which only look windows up.
        unsafe {
            window = FindWindowExW(null_mut(), window, class.as_ptr(), null());
            if window.is_null() {
                return None;
            }
            if GetWindowThreadProcessId(window, null_mut()) == GetCurrentThreadId() {
                return Some(window);
            }
        }
    }
}

/// From now on a request to close the event loop's window goes to `game`, the game's own. To be
/// called on the thread both belong to. False when the loop has no such window.
pub fn hand_on_to(game: HWND) -> bool {
    let Some(window) = loops_window() else { return false };
    // SAFETY: the window belongs to this thread, and `handed_on` takes `game` for no more than a
    // handle, which may be out of date by then.
    unsafe { SetWindowSubclass(window, Some(handed_on), SUBCLASS_ID, game as usize) != 0 }
}

unsafe extern "system" fn handed_on(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, game: usize) -> LRESULT {
    if message == WM_CLOSE {
        PostMessageW(game as HWND, WM_CLOSE, 0, 0);
        return 0;
    }
    DefSubclassProc(window, message, wparam, lparam)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, IsWindow, PeekMessageW, SendMessageW, MSG, PM_REMOVE};

    /// With the real event loop, so that a new version of tao that calls its window something else
    /// doesn't go unnoticed.
    #[test]
    fn a_request_to_close_the_loops_window_goes_to_the_games() {
        let _app = tauri::Builder::default().any_thread().build(tauri::generate_context!()).expect("an app without a window");
        let window = loops_window().expect("the event loop has a window of its own");
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        // SAFETY: plain calls on windows of this thread, with a class that Windows has itself.
        unsafe {
            let game = CreateWindowExW(0, class.as_ptr(), null(), 0, 0, 0, 0, 0, null_mut(), null_mut(), null_mut(), null());
            assert!(!game.is_null());
            assert!(hand_on_to(game));
            SendMessageW(window, WM_CLOSE, 0, 0);
            assert_ne!(IsWindow(window), 0, "the loop keeps its window");
            let mut asked: MSG = std::mem::zeroed();
            assert_ne!(PeekMessageW(&mut asked, game, WM_CLOSE, WM_CLOSE, PM_REMOVE), 0, "the game's window is asked to close");
            assert_eq!(asked.hwnd, game);
        }
    }
}
