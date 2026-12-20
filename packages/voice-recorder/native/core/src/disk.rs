//! The few things a recording asks of the disk, so that a test can put a worse
//! one in its place, and the lock that keeps a second recorder out.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, Write};
use std::path::Path;
use std::time::Duration;

use crate::{Error, Result};

/// Held for as long as a recorder lives, or a recovery runs. It is empty and
/// stays in the folder; what counts is the system's lock on it, which goes away
/// with the process however that ends.
const LOCK: &str = "recorder.lock";
/// A virus scanner or a backup holds a file for a moment.
const TRIES: usize = 10;
const BETWEEN: Duration = Duration::from_millis(50);

pub(crate) trait Handle: Write + Seek + Send {
    /// Returns once everything written so far survives a power cut.
    fn sync(&self) -> io::Result<()>;
    /// Another handle to the same file, for another thread to sync.
    fn twin(&self) -> io::Result<Box<dyn Handle>>;
}

pub(crate) trait Disk: Send + Sync {
    /// `new`: fails when the file is there. Otherwise it is emptied.
    fn create(&self, path: &Path, new: bool) -> io::Result<Box<dyn Handle>>;
    fn open(&self, path: &Path) -> io::Result<Box<dyn Handle>>;
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
}

impl Handle for File {
    fn sync(&self) -> io::Result<()> {
        self.sync_all()
    }

    fn twin(&self) -> io::Result<Box<dyn Handle>> {
        Ok(Box::new(self.try_clone()?))
    }
}

pub(crate) struct Real;

impl Disk for Real {
    fn create(&self, path: &Path, new: bool) -> io::Result<Box<dyn Handle>> {
        let mut options = OpenOptions::new();
        options.write(true);
        if new {
            options.create_new(true);
        } else {
            options.create(true).truncate(true);
        }
        Ok(Box::new(options.open(path)?))
    }

    fn open(&self, path: &Path) -> io::Result<Box<dyn Handle>> {
        Ok(Box::new(OpenOptions::new().write(true).open(path)?))
    }

    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }
}

/// Another program has the file open and does not share it. Only Windows does
/// that: access denied, sharing violation, lock violation.
fn held_elsewhere(e: &io::Error) -> bool {
    cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33))
}

/// Tries again for half a second while another program holds a file. Only for
/// opening a folder, never while sound comes in.
pub(crate) fn patiently<T>(mut work: impl FnMut() -> Result<T>) -> Result<T> {
    for _ in 1..TRIES {
        match work() {
            Err(Error::Io(e)) if held_elsewhere(&e) => std::thread::sleep(BETWEEN),
            other => return other,
        }
    }
    match work() {
        Err(Error::Io(e)) if held_elsewhere(&e) => Err(Error::Locked),
        other => other,
    }
}

/// The lock on a session folder. Dropping it lets the folder go.
pub(crate) struct Lock {
    _file: Option<File>,
}

impl Lock {
    pub fn take(dir: &Path) -> Result<Lock> {
        let file = patiently(|| {
            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(false);
            Ok(options.open(dir.join(LOCK))?)
        })?;
        match try_lock(&file) {
            Ok(true) => Ok(Lock { _file: Some(file) }),
            Ok(false) => Err(Error::InUse),
            // Some network drives know no locks. Recording matters more.
            Err(_) => Ok(Lock { _file: None }),
        }
    }
}

#[cfg(unix)]
fn try_lock(file: &File) -> io::Result<bool> {
    use std::os::fd::AsRawFd;
    // SAFETY: the descriptor is open for as long as `file` is borrowed.
    if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } == 0 {
        return Ok(true);
    }
    let e = io::Error::last_os_error();
    if e.kind() == io::ErrorKind::WouldBlock {
        Ok(false)
    } else {
        Err(e)
    }
}

#[cfg(not(unix))]
fn try_lock(file: &File) -> io::Result<bool> {
    match file.try_lock() {
        Ok(()) => Ok(true),
        Err(fs::TryLockError::WouldBlock) => Ok(false),
        Err(fs::TryLockError::Error(e)) => Err(e),
    }
}
