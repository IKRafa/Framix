#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(windows)]
mod shell;

#[cfg(windows)]
fn main() { shell::run() }

#[cfg(not(windows))]
fn main() { eprintln!("Framix ditujukan untuk Windows 10/11."); }
