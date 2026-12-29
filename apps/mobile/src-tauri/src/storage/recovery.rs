//! Recovery copies, under `<app data>/recovery/`. A copy is one of two:
//!
//! - the whole document as it would be saved, `<docKey>.bin`;
//! - the document as it was opened, `<docKey>.<copyId>.base`, and a log of what was done to it,
//!   `<docKey>.<copyId>.edits`, which only grows. What is in the log is the page's own matter.
//!
//! `<docKey>.meta.json` says which one counts. It is replaced as one file, and only once the copy it
//! names can be read; the copy before that one is deleted after it. So whenever the app ends, the
//! last whole copy is there. A docKey has no dot in it: what is before the first one is the docKey.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::storage::parts::move_file;
use crate::storage::recent::now_millis;
use crate::storage::session::MobileDocFormat;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::SystemTime;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryEntry {
    pub doc_key: String,
    pub format: MobileDocFormat,
    pub title: String,
    pub updated_at: u64,
    pub size_bytes: usize,
    /// There when the copy is a document and a log of its edits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edits: Option<RecoveryEdits>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryEdits {
    pub copy_id: String,
    pub document_bytes: u64,
}

/// Goes with the piece that makes a state in the log whole.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryState {
    pub format: MobileDocFormat,
    pub title: String,
}

/// The document of a new copy: its bytes, or a file that is moved to its place.
pub enum RecoveryDocument<'a> {
    Bytes(&'a [u8]),
    File(&'a Path),
}

enum Meta {
    Missing,
    /// It is there, and tells nothing: what lies beside it is left alone.
    Unreadable,
    Entry(RecoveryEntry),
}

impl Meta {
    fn copy_id(&self) -> Option<&str> {
        match self {
            Self::Entry(entry) => entry.edits.as_ref().map(|edits| edits.copy_id.as_str()),
            _ => None,
        }
    }
}

pub struct RecoveryStore {
    dir: PathBuf,
    /// Held by whatever changes the folder.
    changing: Mutex<()>,
}

impl RecoveryStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            dir: app_data_dir.join("recovery"),
            changing: Mutex::new(()),
        }
    }

    fn change(&self) -> MutexGuard<'_, ()> {
        self.changing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn validate_key(doc_key: &str) -> MobileResult<()> {
        if doc_key.is_empty()
            || doc_key.len() > 80
            || !doc_key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.recovery.invalidKey",
                "invalid docKey",
            ));
        }
        Ok(())
    }

    fn meta_path(&self, doc_key: &str) -> PathBuf {
        self.dir.join(format!("{doc_key}.meta.json"))
    }

    fn data_path(&self, doc_key: &str) -> PathBuf {
        self.dir.join(format!("{doc_key}.bin"))
    }

    fn base_path(&self, doc_key: &str, copy_id: &str) -> PathBuf {
        self.dir.join(format!("{doc_key}.{copy_id}.base"))
    }

    fn edits_path(&self, doc_key: &str, copy_id: &str) -> PathBuf {
        self.dir.join(format!("{doc_key}.{copy_id}.edits"))
    }

    /// Whether the files of the copy that `entry` names are there.
    fn is_there(&self, entry: &RecoveryEntry) -> bool {
        match &entry.edits {
            None => self.data_path(&entry.doc_key).exists(),
            Some(RecoveryEdits { copy_id, .. }) => {
                self.base_path(&entry.doc_key, copy_id).exists()
                    && self.edits_path(&entry.doc_key, copy_id).exists()
            }
        }
    }

    fn meta(&self, doc_key: &str) -> Meta {
        match fs::read(self.meta_path(doc_key)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Meta::Missing,
            Err(_) => Meta::Unreadable,
            Ok(json) => serde_json::from_slice(&json).map_or(Meta::Unreadable, Meta::Entry),
        }
    }

    /// The names of the files in the folder, by docKey.
    fn names(&self) -> BTreeMap<String, Vec<String>> {
        let mut names: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for item in fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            if !item.file_type().is_ok_and(|kind| kind.is_file()) {
                continue;
            }
            let name = item.file_name().to_string_lossy().to_string();
            let key = name.split('.').next().unwrap_or(&name).to_string();
            names.entry(key).or_default().push(name);
        }
        names
    }

    fn remove(&self, name: &str) {
        let _ = fs::remove_file(self.dir.join(name));
    }

    pub fn write(
        &self,
        doc_key: &str,
        format: MobileDocFormat,
        title: &str,
        bytes: &[u8],
    ) -> MobileResult<RecoveryEntry> {
        self.put(doc_key, format, title, bytes.len(), |tmp| fs::write(tmp, bytes))
    }

    /// The copy lies in the file `src` already, which is moved.
    pub fn write_from_path(
        &self,
        doc_key: &str,
        format: MobileDocFormat,
        title: &str,
        src: &Path,
    ) -> MobileResult<RecoveryEntry> {
        let size = fs::metadata(src)
            .map_err(|e| failed("mobile.recovery.writeFailed", e))?
            .len() as usize;
        self.put(doc_key, format, title, size, |tmp| move_file(src, tmp))
    }

    /// Fills a temporary file and gives it the copy's name: the copy before it stays until then.
    fn put(
        &self,
        doc_key: &str,
        format: MobileDocFormat,
        title: &str,
        size_bytes: usize,
        fill: impl FnOnce(&Path) -> io::Result<()>,
    ) -> MobileResult<RecoveryEntry> {
        Self::validate_key(doc_key)?;
        let _changing = self.change();
        self.make_dir()?;
        let data_tmp = self.dir.join(format!("{doc_key}.bin.tmp"));
        fill(&data_tmp).map_err(|e| failed("mobile.recovery.writeFailed", e))?;
        fs::rename(&data_tmp, self.data_path(doc_key)).map_err(|e| {
            let _ = fs::remove_file(&data_tmp);
            failed("mobile.recovery.renameFailed", e)
        })?;

        let entry = RecoveryEntry {
            doc_key: doc_key.to_string(),
            format,
            title: title.to_string(),
            updated_at: now_millis(),
            size_bytes,
            edits: None,
        };
        self.write_meta(&entry)?;
        self.remove_other_copies(&entry);
        Ok(entry)
    }

    fn make_dir(&self) -> MobileResult<()> {
        fs::create_dir_all(&self.dir).map_err(|e| failed("mobile.recovery.dirFailed", e))
    }

    fn write_meta(&self, entry: &RecoveryEntry) -> MobileResult<()> {
        let json = serde_json::to_string_pretty(entry)
            .map_err(|e| failed("mobile.recovery.encodeFailed", e))?;
        let tmp = self.dir.join(format!("{}.meta.json.tmp", entry.doc_key));
        File::create(&tmp)
            .and_then(|mut file| {
                file.write_all(json.as_bytes())?;
                file.sync_all()
            })
            .map_err(|e| failed("mobile.recovery.metaWriteFailed", e))?;
        fs::rename(&tmp, self.meta_path(&entry.doc_key)).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            failed("mobile.recovery.metaRenameFailed", e)
        })
    }

    /// Deletes every copy of the document but the one its meta file names now.
    fn remove_other_copies(&self, entry: &RecoveryEntry) {
        let keep = entry.edits.as_ref().map(|edits| edits.copy_id.as_str());
        for name in self.names().remove(&entry.doc_key).unwrap_or_default() {
            let other = match edits_file(&name) {
                Some(copy_id) => keep != Some(copy_id),
                None => name.ends_with(".bin") && keep.is_some(),
            };
            if other {
                self.remove(&name);
            }
        }
    }

    /// Begins a copy that is a document and a log. It counts, and the one before it goes, with the
    /// first state that is whole.
    pub fn begin(&self, doc_key: &str, document: RecoveryDocument<'_>) -> MobileResult<String> {
        Self::validate_key(doc_key)?;
        self.make_dir()?;
        let copy_id = Uuid::new_v4().hyphenated().to_string();
        let base = self.base_path(doc_key, &copy_id);
        // On the disk before it has its place: the copy before it is deleted for it. Large files
        // take a while, and nothing waits for this one.
        if let RecoveryDocument::File(src) = document {
            OpenOptions::new()
                .write(true)
                .open(src)
                .and_then(|file| file.sync_all())
                .map_err(|e| failed("mobile.recovery.writeFailed", e))?;
        }
        let _changing = self.change();
        // one begun earlier that never came to a state; the page has given it up
        let meta = self.meta(doc_key);
        if !matches!(meta, Meta::Unreadable) {
            for name in self.names().remove(doc_key).unwrap_or_default() {
                if edits_file(&name).is_some_and(|of| meta.copy_id() != Some(of)) {
                    self.remove(&name);
                }
            }
        }
        let written = match document {
            RecoveryDocument::File(src) => move_file(src, &base),
            RecoveryDocument::Bytes(bytes) => File::create(&base).and_then(|mut file| {
                file.write_all(bytes)?;
                file.sync_all()
            }),
        }
        .and_then(|()| File::create(self.edits_path(doc_key, &copy_id)));
        if let Err(e) = written {
            let _ = fs::remove_file(&base);
            return Err(failed("mobile.recovery.writeFailed", e));
        }
        Ok(copy_id)
    }

    /// Adds a piece to the log, at `offset`: what lies after it was cut short. Gives the new length.
    pub fn append(
        &self,
        doc_key: &str,
        copy_id: &str,
        offset: u64,
        chunk: &[u8],
        state: Option<&RecoveryState>,
    ) -> MobileResult<u64> {
        Self::validate_key(doc_key)?;
        let copy_id = Uuid::try_parse(copy_id)
            .map_err(|e| unknown_copy(e.to_string()))?
            .hyphenated()
            .to_string();
        let _changing = self.change();
        let document_bytes = fs::metadata(self.base_path(doc_key, &copy_id))
            .map_err(|e| unknown_copy(e.to_string()))?
            .len();
        let mut log = OpenOptions::new()
            .write(true)
            .open(self.edits_path(doc_key, &copy_id))
            .map_err(|e| unknown_copy(e.to_string()))?;
        let length = log
            .metadata()
            .map_err(|e| failed("mobile.recovery.writeFailed", e))?
            .len();
        if length < offset {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.recovery.outOfOrder",
                format!("a piece for {offset} came at {length}"),
            ));
        }
        (|| {
            if length > offset {
                log.set_len(offset)?;
            }
            log.seek(SeekFrom::Start(offset))?;
            log.write_all(chunk)?;
            if state.is_some() { log.sync_all() } else { Ok(()) }
        })()
        .map_err(|e| failed("mobile.recovery.writeFailed", e))?;
        let bytes = offset + chunk.len() as u64;
        if let Some(state) = state {
            let entry = RecoveryEntry {
                doc_key: doc_key.to_string(),
                format: state.format,
                title: state.title.clone(),
                updated_at: now_millis(),
                size_bytes: (document_bytes + bytes) as usize,
                edits: Some(RecoveryEdits {
                    copy_id,
                    document_bytes,
                }),
            };
            self.write_meta(&entry)?;
            self.remove_other_copies(&entry);
        }
        Ok(bytes)
    }

    pub fn list(&self) -> MobileResult<Vec<RecoveryEntry>> {
        if !self.dir.exists() {
            return Ok(Vec::new());
        }
        let mut entries = Vec::new();
        for item in fs::read_dir(&self.dir).map_err(|e| failed("mobile.recovery.listFailed", e))? {
            let Ok(dir_entry) = item else { continue };
            let name = dir_entry.file_name().to_string_lossy().to_string();
            if !name.ends_with(".meta.json") {
                continue;
            }
            if let Ok(text) = fs::read_to_string(dir_entry.path())
                && let Ok(parsed) = serde_json::from_str::<RecoveryEntry>(&text)
                && self.is_there(&parsed)
            {
                entries.push(parsed);
            }
        }
        entries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(entries)
    }

    /// The whole document of a copy that is one.
    pub fn read(&self, doc_key: &str) -> MobileResult<Vec<u8>> {
        Self::validate_key(doc_key)?;
        if self.meta(doc_key).copy_id().is_some() {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.recovery.readFailed",
                "the copy is a document and a log of its edits",
            ));
        }
        read_file(&self.data_path(doc_key))
    }

    pub fn read_document(&self, doc_key: &str) -> MobileResult<Vec<u8>> {
        read_file(&self.base_path(doc_key, &self.counting_copy(doc_key)?))
    }

    pub fn read_edits(&self, doc_key: &str) -> MobileResult<Vec<u8>> {
        read_file(&self.edits_path(doc_key, &self.counting_copy(doc_key)?))
    }

    fn counting_copy(&self, doc_key: &str) -> MobileResult<String> {
        Self::validate_key(doc_key)?;
        self.meta(doc_key)
            .copy_id()
            .map(str::to_string)
            .ok_or_else(|| unknown_copy("the document has no copy with a log"))
    }

    pub fn discard(&self, doc_key: &str) -> MobileResult<()> {
        Self::validate_key(doc_key)?;
        let _changing = self.change();
        self.remove_all(doc_key);
        Ok(())
    }

    /// The meta file goes before a document and its log: without it they are deleted at the next
    /// start, should the app end here. A `.bin` is not, so it goes first.
    fn remove_all(&self, doc_key: &str) {
        let _ = fs::remove_file(self.data_path(doc_key));
        let _ = fs::remove_file(self.meta_path(doc_key));
        for name in self.names().remove(doc_key).unwrap_or_default() {
            self.remove(&name);
        }
    }

    pub(crate) fn dir(&self) -> &Path {
        &self.dir
    }

    /// Moves the recovery copy of a renamed document to its new docKey and updates its title. One
    /// that has no state yet goes along: the page goes on with it under the new docKey.
    pub(crate) fn rekey(&self, old_key: &str, new_key: &str, new_title: &str) -> MobileResult<()> {
        if Self::validate_key(old_key).is_err() || Self::validate_key(new_key).is_err() {
            return Ok(());
        }
        let _changing = self.change();
        let meta = self.meta(old_key);
        if let Meta::Entry(entry) = &meta
            && old_key == new_key
        {
            return self.write_meta(&RecoveryEntry {
                title: new_title.to_string(),
                ..entry.clone()
            });
        }
        let names = self.names().remove(old_key).unwrap_or_default();
        let old_meta = format!("{old_key}.meta.json");
        let moved: Vec<&String> = names
            .iter()
            .filter(|name| **name != old_meta && !name.ends_with(".tmp"))
            .collect();
        if old_key == new_key || moved.is_empty() {
            return Ok(());
        }
        let has_copy = names.contains(&old_meta) || moved.iter().any(|name| name.ends_with(".bin"));
        if has_copy {
            // of a document that was there under this name before
            self.remove_all(new_key);
        }
        // The new meta file comes first and the old one goes last: one of them names what is there.
        match &meta {
            Meta::Entry(entry) => self.write_meta(&RecoveryEntry {
                doc_key: new_key.to_string(),
                title: new_title.to_string(),
                ..entry.clone()
            })?,
            Meta::Unreadable => {
                let _ = fs::rename(self.meta_path(old_key), self.meta_path(new_key));
            }
            Meta::Missing => {}
        }
        for name in moved {
            fs::rename(
                self.dir.join(name),
                self.dir.join(format!("{new_key}{}", &name[old_key.len()..])),
            )
            .map_err(|e| failed("mobile.recovery.renameFailed", e))?;
        }
        self.remove(&old_meta);
        Ok(())
    }

    /// Deletes recovery copies whose files were all last modified before `cutoff`, except
    /// `keep`'s. Returns the bytes freed.
    pub(crate) fn clear_older_than(&self, cutoff: SystemTime, keep: Option<&str>) -> u64 {
        let _changing = self.change();
        let mut freed = 0;
        for (key, names) in self.names() {
            let files: Vec<_> = names
                .iter()
                .map(|name| self.dir.join(name))
                .filter_map(|path| fs::metadata(&path).ok().map(|meta| (path, meta)))
                .collect();
            let all_old = files
                .iter()
                .all(|(_, meta)| meta.modified().is_ok_and(|at| at < cutoff));
            if !all_old || keep == Some(key.as_str()) {
                continue;
            }
            for (path, meta) in files {
                if fs::remove_file(&path).is_ok() {
                    freed += meta.len();
                }
            }
        }
        freed
    }

    /// Deletes what an app that ended left behind: documents and logs no meta file names, and
    /// temporary files. Nothing is under way when the app starts.
    pub(crate) fn clean_up(&self) {
        let _changing = self.change();
        for (key, names) in self.names() {
            let meta = self.meta(&key);
            if matches!(meta, Meta::Unreadable) {
                continue;
            }
            for name in &names {
                if name.ends_with(".tmp")
                    || edits_file(name).is_some_and(|of| meta.copy_id() != Some(of))
                {
                    self.remove(name);
                }
            }
        }
    }
}

/// The copyId in the name of a `.base` or an `.edits`.
fn edits_file(name: &str) -> Option<&str> {
    let (_, rest) = name.split_once('.')?;
    rest.strip_suffix(".base")
        .or_else(|| rest.strip_suffix(".edits"))
}

fn read_file(path: &Path) -> MobileResult<Vec<u8>> {
    fs::read(path).map_err(|e| {
        MobileError::with_detail(
            MobileErrorCode::PermissionDenied,
            "mobile.recovery.readFailed",
            e.to_string(),
        )
    })
}

fn failed(key: &str, e: impl std::fmt::Display) -> MobileError {
    MobileError::with_detail(MobileErrorCode::InternalError, key, e.to_string())
}

fn unknown_copy(detail: impl Into<String>) -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InvalidArgument,
        "mobile.recovery.unknownCopy",
        detail,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn store() -> (tempfile::TempDir, RecoveryStore) {
        let tmp = tempfile::tempdir().unwrap();
        let store = RecoveryStore::new(tmp.path().to_path_buf());
        (tmp, store)
    }

    /// A copy with one state, and its copyId.
    fn with_log(store: &RecoveryStore, key: &str, log: &[u8]) -> String {
        let copy = store.begin(key, RecoveryDocument::Bytes(b"document")).unwrap();
        let state = RecoveryState {
            format: MobileDocFormat::Pdf,
            title: "a.pdf".into(),
        };
        store.append(key, &copy, 0, log, Some(&state)).unwrap();
        copy
    }

    /// In order: a folder gives its files in one of its own.
    fn names(store: &RecoveryStore) -> Vec<String> {
        let mut names: Vec<String> = store.names().into_values().flatten().collect();
        names.sort();
        names
    }

    fn age(store: &RecoveryStore, name: &str) {
        let file = OpenOptions::new().write(true).open(store.dir.join(name)).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(3600)).unwrap();
    }

    #[test]
    fn a_renamed_document_takes_its_copy_along() {
        let (_tmp, store) = store();
        let copy = with_log(&store, "old", b"log");
        with_log(&store, "new", b"of a file that was there before");
        store.rekey("old", "new", "b.pdf").unwrap();
        let listed = store.list().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!((listed[0].doc_key.as_str(), listed[0].title.as_str()), ("new", "b.pdf"));
        assert_eq!(store.read_edits("new").unwrap(), b"log");
        assert_eq!(store.read_document("new").unwrap(), b"document");
        assert_eq!(names(&store).len(), 3, "{:?}", names(&store));
        // the page goes on with it
        assert_eq!(store.append("new", &copy, 3, b"!", None).unwrap(), 4);
        let err = store.append("old", &copy, 3, b"!", None).unwrap_err();
        assert_eq!(err.message_key, "mobile.recovery.unknownCopy");

        store.rekey("new", "new", "c.pdf").unwrap();
        assert_eq!(store.list().unwrap()[0].title, "c.pdf");
        assert_eq!(store.read_edits("new").unwrap(), b"log!");
    }

    #[test]
    fn a_copy_without_a_state_goes_along_and_deletes_nothing() {
        let (_tmp, store) = store();
        let copy = store.begin("old", RecoveryDocument::Bytes(b"document")).unwrap();
        with_log(&store, "new", b"there before");
        store.rekey("old", "new", "b.pdf").unwrap();
        assert_eq!(store.read_edits("new").unwrap(), b"there before");
        assert_eq!(store.append("new", &copy, 0, b"x", None).unwrap(), 1);
    }

    #[test]
    fn a_whole_copy_of_a_renamed_document_goes_along() {
        let (_tmp, store) = store();
        store.write("old", MobileDocFormat::Md, "a.md", b"text").unwrap();
        with_log(&store, "new", b"there before");
        store.rekey("old", "new", "b.md").unwrap();
        assert_eq!(store.read("new").unwrap(), b"text");
        assert_eq!(names(&store), ["new.bin", "new.meta.json"]);
        store.rekey("nobody", "new", "c.md").unwrap();
        assert_eq!(store.read("new").unwrap(), b"text");
    }

    #[test]
    fn old_copies_are_cleared_whole_and_not_the_open_document() {
        let (_tmp, store) = store();
        for key in ["old", "open", "grows"] {
            with_log(&store, key, b"log");
        }
        store.write("whole", MobileDocFormat::Md, "a.md", b"text").unwrap();
        for name in names(&store) {
            if !(name.starts_with("grows") && name.ends_with(".edits")) {
                age(&store, &name);
            }
        }
        let before: u64 = names(&store)
            .iter()
            .filter(|name| name.starts_with("old") || name.starts_with("whole"))
            .map(|name| fs::metadata(store.dir.join(name)).unwrap().len())
            .sum();
        let cutoff = SystemTime::now() - Duration::from_secs(60);
        assert_eq!(store.clear_older_than(cutoff, Some("open")), before);
        let mut left: Vec<_> = store.list().unwrap().into_iter().map(|e| e.doc_key).collect();
        left.sort();
        assert_eq!(left, ["grows", "open"]);
        assert_eq!(names(&store).len(), 6);
    }

    #[test]
    fn a_start_deletes_what_nothing_names() {
        let (_tmp, store) = store();
        let copy = with_log(&store, "a", b"log");
        store.write("b", MobileDocFormat::Md, "b.md", b"text").unwrap();
        store.begin("b", RecoveryDocument::Bytes(b"no state")).unwrap();
        store.begin("c", RecoveryDocument::Bytes(b"no meta file")).unwrap();
        let unread = with_log(&store, "d", b"log");
        fs::write(store.meta_path("d"), b"{ cut sho").unwrap();
        for name in ["a.meta.json.tmp", "b.bin.tmp", "d.meta.json.tmp"] {
            fs::write(store.dir.join(name), b"half").unwrap();
        }
        store.clean_up();
        let left = names(&store);
        let mut kept = vec![
            format!("a.{copy}.base"),
            format!("a.{copy}.edits"),
            "a.meta.json".into(),
            "b.bin".into(),
            "b.meta.json".into(),
            format!("d.{unread}.base"),
            format!("d.{unread}.edits"),
            "d.meta.json".into(),
            "d.meta.json.tmp".into(),
        ];
        kept.sort();
        assert_eq!(left, kept, "the meta file of d cannot be read: nothing of d is touched");
    }

    #[test]
    fn a_copy_whose_files_are_not_both_there_is_not_listed() {
        let (_tmp, store) = store();
        for ending in ["base", "edits"] {
            let copy = with_log(&store, "a", b"log");
            assert_eq!(store.list().unwrap().len(), 1);
            fs::remove_file(store.dir.join(format!("a.{copy}.{ending}"))).unwrap();
            assert!(store.list().unwrap().is_empty());
        }
    }

    #[test]
    fn a_meta_file_of_the_versions_before_is_read() {
        let (_tmp, store) = store();
        fs::create_dir_all(&store.dir).unwrap();
        let json = r#"{"docKey":"a","format":"pdf","title":"a.pdf","updatedAt":5,"sizeBytes":4}"#;
        fs::write(store.meta_path("a"), json).unwrap();
        fs::write(store.data_path("a"), b"%PDF").unwrap();
        store.clean_up();
        assert_eq!(store.list().unwrap()[0].edits, None);
        assert_eq!(store.read("a").unwrap(), b"%PDF");
    }
}
