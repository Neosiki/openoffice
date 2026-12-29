//! The contents of a file that come from the WebView piece by piece. One message with a whole file
//! in it holds the page still for seconds (47 MB: two), so a large file is put together here, in the
//! app's own cache folder, and the command that writes it is given the number of the staged file
//! instead of the bytes. Several can be under way at once: a recovery copy and a save do not touch
//! each other's. The page deletes what it staged, whether the command went well or not; what an
//! ended app left is deleted when it starts again.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const PARTS_RELATIVE_DIR: &str = "ieum-tmp/parts";

/// A staged file, as the commands that take one are given it. `bytes` is how long it has to be.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedParts {
    pub id: String,
    pub bytes: u64,
}

pub struct PartsStore {
    dir: PathBuf,
}

impl PartsStore {
    pub fn new(cache_dir: &Path) -> Self {
        Self {
            dir: cache_dir.join(PARTS_RELATIVE_DIR),
        }
    }

    /// The file of a number that `begin` gave out; nothing else names a file here.
    pub(crate) fn file(&self, id: &str) -> MobileResult<PathBuf> {
        let id = Uuid::try_parse(id).map_err(|e| invalid("mobile.parts.unknown", e.to_string()))?;
        Ok(self.dir.join(format!("{}.part", id.hyphenated())))
    }

    pub fn begin(&self) -> MobileResult<String> {
        fs::create_dir_all(&self.dir).map_err(io_err)?;
        let id = Uuid::new_v4().hyphenated().to_string();
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(self.file(&id)?)
            .map_err(io_err)?;
        Ok(id)
    }

    /// Adds a piece that begins at `offset`, which is where the file ends so far. Gives its new length.
    pub fn append(&self, id: &str, offset: u64, chunk_base64: &str) -> MobileResult<u64> {
        let path = self.file(id)?;
        let chunk = B64
            .decode(chunk_base64)
            .map_err(|e| invalid("mobile.decode.base64", e.to_string()))?;
        let mut file = OpenOptions::new()
            .append(true)
            .open(&path)
            .map_err(|e| invalid("mobile.parts.unknown", e.to_string()))?;
        let length = file.metadata().map_err(io_err)?.len();
        if length != offset {
            return Err(invalid(
                "mobile.parts.outOfOrder",
                format!("a piece for {offset} came at {length}"),
            ));
        }
        file.write_all(&chunk).map_err(io_err)?;
        Ok(length + chunk.len() as u64)
    }

    /// Where the staged file lies, once it is whole.
    pub fn whole(&self, parts: &StagedParts) -> MobileResult<PathBuf> {
        let path = self.file(&parts.id)?;
        let length = fs::metadata(&path)
            .map_err(|e| invalid("mobile.parts.unknown", e.to_string()))?
            .len();
        if length != parts.bytes {
            return Err(invalid(
                "mobile.parts.incomplete",
                format!("{length} of {} bytes", parts.bytes),
            ));
        }
        Ok(path)
    }

    /// Deletes a staged file; one that is gone already is no error.
    pub fn discard(&self, id: &str) -> MobileResult<()> {
        match fs::remove_file(self.file(id)?) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(io_err(e)),
            _ => Ok(()),
        }
    }

    /// Nothing is under way when the app starts.
    pub fn clear(&self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

/// Moves a file; it is copied where the two places are not on one volume.
pub(crate) fn move_file(from: &Path, to: &Path) -> std::io::Result<()> {
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    if let Err(e) = fs::copy(from, to) {
        let _ = fs::remove_file(to);
        return Err(e);
    }
    let _ = fs::remove_file(from);
    Ok(())
}

fn invalid(key: &str, detail: impl Into<String>) -> MobileError {
    MobileError::with_detail(MobileErrorCode::InvalidArgument, key, detail)
}

fn io_err(e: std::io::Error) -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InternalError,
        "mobile.fs.ioError",
        e.to_string(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, PartsStore) {
        let tmp = tempfile::tempdir().unwrap();
        let store = PartsStore::new(tmp.path());
        (tmp, store)
    }

    #[test]
    fn puts_the_pieces_together_in_order() {
        let (_tmp, store) = store();
        let id = store.begin().unwrap();
        assert_eq!(store.append(&id, 0, &B64.encode(b"one ")).unwrap(), 4);
        assert_eq!(store.append(&id, 4, &B64.encode(b"two")).unwrap(), 7);
        let path = store.whole(&StagedParts { id, bytes: 7 }).unwrap();
        assert_eq!(fs::read(path).unwrap(), b"one two");
    }

    #[test]
    fn holds_an_empty_file() {
        let (_tmp, store) = store();
        let id = store.begin().unwrap();
        let path = store.whole(&StagedParts { id, bytes: 0 }).unwrap();
        assert_eq!(fs::read(path).unwrap(), b"");
    }

    #[test]
    fn refuses_a_piece_out_of_order_and_a_file_that_is_not_whole() {
        let (_tmp, store) = store();
        let id = store.begin().unwrap();
        store.append(&id, 0, &B64.encode(b"abc")).unwrap();
        for offset in [0, 2, 9] {
            let err = store.append(&id, offset, &B64.encode(b"x")).unwrap_err();
            assert_eq!(err.message_key, "mobile.parts.outOfOrder");
        }
        let err = store
            .whole(&StagedParts {
                id: id.clone(),
                bytes: 4,
            })
            .unwrap_err();
        assert_eq!(err.message_key, "mobile.parts.incomplete");
        assert!(store.whole(&StagedParts { id, bytes: 3 }).is_ok());
    }

    #[test]
    fn keeps_files_that_are_staged_at_once_apart() {
        let (_tmp, store) = store();
        let (a, b) = (store.begin().unwrap(), store.begin().unwrap());
        store.append(&a, 0, &B64.encode(b"copy")).unwrap();
        store.append(&b, 0, &B64.encode(b"save")).unwrap();
        store.discard(&a).unwrap();
        store.discard(&a).unwrap();
        assert!(store.append(&a, 4, &B64.encode(b"x")).is_err());
        let path = store.whole(&StagedParts { id: b, bytes: 4 }).unwrap();
        assert_eq!(fs::read(path).unwrap(), b"save");
    }

    #[test]
    fn names_no_file_but_its_own() {
        let (tmp, store) = store();
        store.begin().unwrap();
        let other = tmp.path().join("ieum-tmp/other.part");
        fs::write(&other, b"kept").unwrap();
        for id in ["../other", "", "..\\other", "C:/x"] {
            assert!(store.discard(id).is_err());
            assert!(store.append(id, 0, "").is_err());
            assert!(
                store
                    .whole(&StagedParts {
                        id: id.into(),
                        bytes: 4
                    })
                    .is_err()
            );
        }
        store.clear();
        assert_eq!(fs::read(&other).unwrap(), b"kept");
        assert!(!tmp.path().join(PARTS_RELATIVE_DIR).exists());
    }
}
