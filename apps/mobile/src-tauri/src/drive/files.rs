//! Drive documents on this phone (decision 0033, `apps/shell/src/main/drive/drive-files.ts`).
//!
//! Opening one puts a copy in `<app data>/drive/files/<Drive id>/<name>`. Every editor saves it like
//! any other document, through the file bridge (`bridge.rs`), and `write` is the one place that
//! learns of a save: it marks the copy and uploads it.
//!
//! - Before a Drive file is replaced it is compared with what this copy was made from. When it has
//!   changed, is gone, or may not be edited by this account, the person is asked.
//! - Google's own documents are never overwritten: the first save makes an Office file beside them.
//! - A save that did not go up stays marked. It is tried again later in this run, when the app comes
//!   to the front, and at the next start.

use crate::drive::api::{DriveApi, DriveErrorKind, DriveFile, DriveResult, MAX_OPEN_BYTES, UploadTo};
use crate::drive::formats::{OpenPlan, copy_name, is_drive_id, name_with_ext, open_plan, upload_mime};
use crate::storage::MobileDocFormat;
use crate::storage::received::safe_name;
use crate::storage::recent::now_millis;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::Duration;
use tokio::sync::oneshot;

pub const DRIVE_URI_PREFIX: &str = "ieum-drive:";
/// Begins the names of files on their way.
const TEMP_MARK: &str = ".ieum-";
const PRUNE_AFTER_MS: u64 = 30 * 24 * 60 * 60 * 1000;
/// A save writes, reads back and may put the old contents back: it goes up once that is over.
const SAVE_SETTLES: Duration = Duration::from_millis(1500);
const RETRY_AFTER: [Duration; 3] =
    [Duration::from_secs(30), Duration::from_secs(120), Duration::from_secs(600)];
/// Opening a copy that is here waits this long to hear whether Drive has a newer one.
const FRESH_WAIT: Duration = Duration::from_secs(6);

/// The Drive id in an `ieum-drive:<id>` address.
pub fn drive_id_of(uri: &str) -> Option<&str> {
    uri.strip_prefix(DRIVE_URI_PREFIX).filter(|id| is_drive_id(id))
}

pub fn drive_uri(id: &str) -> String {
    format!("{DRIVE_URI_PREFIX}{id}")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveCopy {
    /// The Drive file the person opened.
    pub id: String,
    /// It is Google's own document, opened as an Office file.
    pub google: bool,
    /// Its name in Drive.
    pub name: String,
    pub parent: Option<String>,
    /// The copy's file name here.
    pub file_name: String,
    pub format: MobileDocFormat,
    /// Hash of what Drive held when this copy was last in step with it.
    pub synced_sha: String,
    /// Where saves go; `None` for a Google document that was not saved yet.
    pub target: Option<String>,
    pub target_md5: Option<String>,
    pub target_modified: String,
    /// Holds a save that Drive has not got.
    pub dirty: bool,
    /// The person keeps the changes on this phone only.
    pub detached: bool,
    pub opened_at: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum QuestionKind {
    Changed,
    ReadOnly,
    Gone,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DriveQuestion {
    pub id: u64,
    pub kind: QuestionKind,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DriveAnswer {
    Overwrite,
    /// A new file in Drive, named with this suffix.
    Copy(String),
    /// Stays on this phone for good.
    Keep,
    /// Asks again after the next save.
    Later,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub enum DriveNotice {
    /// A Google document's first save made this Office file.
    SavedOfficeCopy { name: String, copy_name: String },
    SavedCopy { name: String, copy_name: String },
    UploadFailed { name: String },
}

#[derive(Default)]
struct Live {
    copies: BTreeMap<String, DriveCopy>,
    /// Counts the saves of each copy in this run.
    revisions: HashMap<String, u64>,
    timers: HashMap<String, u64>,
    running: BTreeSet<String>,
    again: BTreeSet<String>,
    failures: HashMap<String, usize>,
    /// Answered with `Later`: not asked about until the next save.
    held: BTreeSet<String>,
    questions: Vec<(DriveQuestion, oneshot::Sender<DriveAnswer>)>,
    notices: Vec<DriveNotice>,
}

type Changed = Box<dyn Fn() + Send + Sync>;

pub struct DriveFiles {
    me: Weak<Self>,
    dir: PathBuf,
    index: PathBuf,
    api: Arc<DriveApi>,
    /// Connected, and the training question is confirmed: Drive may be asked.
    allowed: AtomicBool,
    seq: AtomicU64,
    live: Mutex<Live>,
    changed: Changed,
    settles: Duration,
}

fn sha_of(path: &Path) -> io::Result<String> {
    let mut hasher = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut hasher)?;
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Drive holds something else than what the copy was last in step with.
fn changed_since(copy: &DriveCopy, remote: &DriveFile) -> bool {
    match (&copy.target_md5, &remote.md5) {
        (Some(known), Some(now)) => known != now,
        _ => copy.target_modified != remote.modified,
    }
}

impl DriveFiles {
    pub fn new(root: &Path, api: Arc<DriveApi>, changed: Changed) -> Arc<Self> {
        Self::with_settle(root, api, changed, SAVE_SETTLES)
    }

    fn with_settle(root: &Path, api: Arc<DriveApi>, changed: Changed, settles: Duration) -> Arc<Self> {
        let index = root.join("files.json");
        let copies: BTreeMap<String, DriveCopy> = fs::read(&index)
            .ok()
            .and_then(|raw| serde_json::from_slice::<Vec<DriveCopy>>(&raw).ok())
            .unwrap_or_default()
            .into_iter()
            .filter(|c| is_drive_id(&c.id) && safe_name(&c.file_name) == c.file_name)
            .map(|c| (c.id.clone(), c))
            .collect();
        let files = Arc::new_cyclic(|me| Self {
            me: me.clone(),
            dir: root.join("files"),
            index,
            api,
            allowed: AtomicBool::new(false),
            seq: AtomicU64::new(0),
            live: Mutex::new(Live { copies, ..Live::default() }),
            changed,
            settles,
        });
        files.prune();
        files.tidy();
        files
    }

    /// Removes what a run that was cut off left half-written.
    fn tidy(&self) {
        for id in self.live().copies.keys() {
            for entry in fs::read_dir(self.dir.join(id)).into_iter().flatten().flatten() {
                if entry.file_name().to_string_lossy().starts_with(TEMP_MARK) {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }

    fn live(&self) -> MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path_of(&self, copy: &DriveCopy) -> PathBuf {
        self.dir.join(&copy.id).join(&copy.file_name)
    }

    fn save_index(&self, live: &Live) -> io::Result<()> {
        let rows: Vec<&DriveCopy> = live.copies.values().collect();
        if let Some(parent) = self.index.parent() {
            fs::create_dir_all(parent)?;
        }
        let tmp = self.index.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(&rows)?)?;
        fs::rename(&tmp, &self.index)
    }

    /// Copies not opened for a month go, unless they hold something Drive has not got.
    fn prune(&self) {
        let cutoff = now_millis().saturating_sub(PRUNE_AFTER_MS);
        self.remove_where(|c| c.opened_at < cutoff);
    }

    fn remove_where(&self, pred: impl Fn(&DriveCopy) -> bool) {
        let mut live = self.live();
        let gone: Vec<String> = live
            .copies
            .values()
            .filter(|c| !c.dirty && !c.detached && pred(c))
            .map(|c| c.id.clone())
            .collect();
        for id in &gone {
            live.copies.remove(id);
            let _ = fs::remove_dir_all(self.dir.join(id));
        }
        if !gone.is_empty() {
            let _ = self.save_index(&live);
        }
    }

    /// Removes the copies that Drive has as well, except `keep` (the open document).
    pub fn clear(&self, keep: Option<&str>) {
        self.remove_where(|c| Some(c.id.as_str()) != keep);
    }

    pub fn allow(&self, on: bool) {
        self.allowed.store(on, Ordering::SeqCst);
    }

    fn allowed(&self) -> bool {
        self.allowed.load(Ordering::SeqCst)
    }

    /// The copy's file, when it is on this phone.
    pub fn local_path(&self, id: &str) -> Option<PathBuf> {
        let live = self.live();
        live.copies.get(id).map(|c| self.path_of(c)).filter(|p| p.is_file())
    }

    /// Ids of the copies that hold a save Drive has not got, and of those kept on this phone.
    pub fn unsent(&self) -> (BTreeSet<String>, BTreeSet<String>) {
        let live = self.live();
        let of = |pred: fn(&DriveCopy) -> bool| {
            live.copies.values().filter(|c| pred(c)).map(|c| c.id.clone()).collect()
        };
        (of(|c| c.dirty && !c.detached), of(|c| c.detached))
    }

    // --- Opening -----------------------------------------------------------------------------

    /// Gets a Drive file onto this phone and answers with the id its copy goes by. A copy that is
    /// current, or holds something Drive has not got, stays as it is.
    pub async fn open(&self, id: &str) -> DriveResult<String> {
        if !is_drive_id(id) {
            return Err(DriveErrorKind::NotFound);
        }
        if !self.allowed() {
            return Err(DriveErrorKind::NotConnected);
        }
        let file = self.api.resolved(id).await?;
        self.bring(&file).await?;
        Ok(file.id)
    }

    async fn bring(&self, file: &DriveFile) -> DriveResult<()> {
        if !is_drive_id(&file.id) {
            return Err(DriveErrorKind::NotFound);
        }
        let known = self.live().copies.get(&file.id).cloned().filter(|c| self.path_of(c).is_file());
        if let Some(copy) = &known {
            if copy.dirty || copy.detached {
                self.touch(&copy.id);
                self.sync_later(&copy.id, Duration::ZERO);
                return Ok(());
            }
            // a Google document that was saved goes on in the Office file that save made
            if let Some(target) = copy.target.as_ref().filter(|_| copy.google) {
                match self.api.file(target).await {
                    Ok(office) => return self.refresh(copy, &office, None).await,
                    Err(DriveErrorKind::NotFound) => {}
                    Err(e) => return Err(e),
                }
            } else if copy.target.as_deref() == Some(file.id.as_str()) {
                return self.refresh(copy, file, Some(file)).await;
            }
            // else saves went to a new file in Drive: this one is opened afresh
        }
        let (format, export) = match open_plan(&file.name, &file.mime) {
            OpenPlan::Download(format) => (format, None),
            OpenPlan::Export(format) => (format, Some(format.mime())),
            OpenPlan::None => return Err(DriveErrorKind::Unsupported),
        };
        let google = export.is_some();
        // an unsaved Google document that has not changed since it was exported
        if let Some(copy) = known.filter(|c| google && c.target.is_none() && c.target_modified == file.modified) {
            self.touch(&copy.id);
            return Ok(());
        }
        let copy = DriveCopy {
            id: file.id.clone(),
            google,
            name: file.name.clone(),
            parent: file.parent.clone(),
            file_name: safe_name(&name_with_ext(&file.name, format)),
            format,
            synced_sha: String::new(),
            target: (!google).then(|| file.id.clone()),
            target_md5: file.md5.clone().filter(|_| !google),
            target_modified: file.modified.clone(),
            dirty: false,
            detached: false,
            opened_at: now_millis(),
        };
        self.fetch(copy, &file.id, export).await
    }

    /// Fetches `remote` again when it is no longer what `copy` was made from.
    async fn refresh(&self, copy: &DriveCopy, remote: &DriveFile, renamed: Option<&DriveFile>) -> DriveResult<()> {
        if !changed_since(copy, remote) {
            self.touch(&copy.id);
            return Ok(());
        }
        let mut next = copy.clone();
        if let Some(file) = renamed {
            next.name = file.name.clone();
            next.parent = file.parent.clone();
            next.file_name = safe_name(&name_with_ext(&file.name, copy.format));
        }
        next.target_md5 = remote.md5.clone();
        next.target_modified = remote.modified.clone();
        next.opened_at = now_millis();
        self.fetch(next, &remote.id, None).await
    }

    async fn fetch(&self, mut copy: DriveCopy, from: &str, export: Option<&str>) -> DriveResult<()> {
        let disk = |_| DriveErrorKind::Disk;
        let folder = self.dir.join(&copy.id);
        fs::create_dir_all(&folder).map_err(disk)?;
        let part = folder.join(format!("{TEMP_MARK}part-{}", self.seq.fetch_add(1, Ordering::SeqCst)));
        self.api.fetch(from, export, &part, MAX_OPEN_BYTES).await?;
        copy.synced_sha = sha_of(&part).map_err(disk)?;
        let mut live = self.live();
        // saved while the new contents were on their way: what was saved stays
        if live.copies.get(&copy.id).is_some_and(|c| c.dirty) {
            let _ = fs::remove_file(&part);
            return Ok(());
        }
        let before = live.copies.get(&copy.id).map(|c| self.path_of(c));
        let path = self.path_of(&copy);
        fs::rename(&part, &path).map_err(|e| {
            let _ = fs::remove_file(&part);
            disk(e)
        })?;
        if let Some(before) = before.filter(|p| *p != path) {
            let _ = fs::remove_file(before);
        }
        live.copies.insert(copy.id.clone(), copy);
        self.save_index(&live).map_err(disk)
    }

    fn touch(&self, id: &str) {
        let mut live = self.live();
        if let Some(copy) = live.copies.get_mut(id) {
            copy.opened_at = now_millis();
        }
        let _ = self.save_index(&live);
    }

    /// Opens a copy again (the recent list): the newer contents when Drive has them and answers
    /// soon, else what is here. `None` when it is not here and cannot be fetched. Blocks.
    pub fn reopen(&self, id: &str) -> Option<String> {
        let here = self.local_path(id).is_some();
        // `open` has just looked
        let looked = self.live().copies.get(id).is_some_and(|c| now_millis().saturating_sub(c.opened_at) < 5_000);
        if self.allowed() && !(here && looked) {
            let (tell, told) = std::sync::mpsc::channel();
            let (me, id) = (self.me.upgrade()?, id.to_string());
            // not `block_on`: whoever calls may stand on a runtime of its own
            tauri::async_runtime::spawn(async move {
                let file = me.api.resolved(&id);
                let file = if here {
                    tokio::time::timeout(FRESH_WAIT, file).await.unwrap_or(Err(DriveErrorKind::Network))
                } else {
                    file.await
                };
                if let Ok(file) = file {
                    let _ = me.bring(&file).await;
                }
                let _ = tell.send(());
            });
            let _ = told.recv();
        }
        self.local_path(id)?;
        self.live().copies.get(id).map(|c| c.file_name.clone())
    }

    // --- Saving --------------------------------------------------------------------------------

    /// Replaces a copy's contents with what `fill` puts into the file it is given, and sends it to
    /// Drive. The mark comes first: a phone that stops in between uploads once too often, not never.
    pub fn write(&self, id: &str, fill: impl FnOnce(&Path) -> io::Result<()>) -> io::Result<()> {
        let folder = self.dir.join(id);
        let tmp = folder.join(format!("{TEMP_MARK}writing-{}", self.seq.fetch_add(1, Ordering::SeqCst)));
        if self.live().copies.get(id).is_none() {
            return Err(io::Error::new(io::ErrorKind::NotFound, "not a Drive document of this phone"));
        }
        let written = fill(&tmp)
            .and_then(|()| fs::OpenOptions::new().write(true).open(&tmp)?.sync_all())
            .and_then(|()| {
                let mut live = self.live();
                let copy = live
                    .copies
                    .get_mut(id)
                    .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "the Drive copy was removed"))?;
                copy.dirty = true;
                let path = self.path_of(copy);
                *live.revisions.entry(id.to_string()).or_default() += 1;
                live.held.remove(id);
                self.save_index(&live)?;
                fs::rename(&tmp, path)
            });
        if written.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        self.sync_later(id, self.settles);
        written
    }

    /// Everything that waits is tried again: the app started, came to the front, or connected.
    pub fn wake(&self) {
        let waiting: Vec<String> = {
            let mut live = self.live();
            live.failures.clear();
            let ids = live.copies.values().filter(|c| c.dirty && !c.detached).map(|c| c.id.clone());
            ids.collect()
        };
        for id in waiting {
            self.sync_later(&id, Duration::ZERO);
        }
    }

    /// Uploads after `delay`; a newer call for the same copy takes the place of this one.
    fn sync_later(&self, id: &str, delay: Duration) {
        let Some(me) = self.me.upgrade() else { return };
        let turn = self.seq.fetch_add(1, Ordering::SeqCst);
        self.live().timers.insert(id.to_string(), turn);
        let id = id.to_string();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(delay).await;
            if me.live().timers.get(&id) == Some(&turn) {
                me.sync(&id).await;
            }
        });
    }

    /// One upload at a time for a copy; a save during it runs another after it.
    async fn sync(&self, id: &str) {
        {
            let mut live = self.live();
            if !live.running.insert(id.to_string()) {
                live.again.insert(id.to_string());
                return;
            }
        }
        loop {
            if let Err(kind) = self.sync_once(id).await {
                self.failed(id, kind);
            }
            let mut live = self.live();
            if !live.again.remove(id) {
                live.running.remove(id);
                break;
            }
        }
        (self.changed)();
    }

    fn failed(&self, id: &str, kind: DriveErrorKind) {
        let (name, count) = {
            let mut live = self.live();
            let Some(name) = live.copies.get(id).map(|c| c.name.clone()) else { return };
            let count = live.failures.entry(id.to_string()).or_default();
            *count += 1;
            (name, *count)
        };
        match kind {
            // waits for the connection to come back
            DriveErrorKind::NotConnected => {}
            DriveErrorKind::Forbidden | DriveErrorKind::TooLarge | DriveErrorKind::Disk => {
                self.tell(DriveNotice::UploadFailed { name });
            }
            _ => {
                if count == RETRY_AFTER.len() {
                    self.tell(DriveNotice::UploadFailed { name });
                }
                self.sync_later(id, RETRY_AFTER[(count - 1).min(RETRY_AFTER.len() - 1)]);
            }
        }
    }

    fn tell(&self, notice: DriveNotice) {
        self.live().notices.push(notice);
        (self.changed)();
    }

    async fn sync_once(&self, id: &str) -> DriveResult<()> {
        if !self.allowed() {
            return Ok(());
        }
        let (copy, revision) = {
            let live = self.live();
            let Some(copy) = live.copies.get(id).filter(|c| c.dirty && !c.detached).cloned() else {
                return Ok(());
            };
            if live.held.contains(id) {
                return Ok(());
            }
            (copy, live.revisions.get(id).copied().unwrap_or_default())
        };
        // an upload takes a while: it reads a snapshot, not the file the next save replaces
        let snapshot = self.dir.join(id).join(format!("{TEMP_MARK}sending-{}", self.seq.fetch_add(1, Ordering::SeqCst)));
        fs::copy(self.path_of(&copy), &snapshot).map_err(|_| DriveErrorKind::Disk)?;
        let sent = self.send(&copy, &snapshot, revision).await;
        let _ = fs::remove_file(&snapshot);
        sent
    }

    async fn send(&self, copy: &DriveCopy, snapshot: &Path, revision: u64) -> DriveResult<()> {
        let sha = sha_of(snapshot).map_err(|_| DriveErrorKind::Disk)?;
        if sha == copy.synced_sha {
            self.in_step(&copy.id, revision, |_| {});
            return Ok(());
        }
        let Some(target) = copy.target.as_deref() else {
            let name = name_with_ext(&copy.name, copy.format);
            let made = self.create(copy, &name, snapshot).await?;
            self.sent_to(&copy.id, revision, sha, made);
            self.tell(DriveNotice::SavedOfficeCopy { name: copy.name.clone(), copy_name: name });
            return Ok(());
        };
        let question = match self.api.file(target).await {
            Ok(remote) if !remote.can_edit => Some(QuestionKind::ReadOnly),
            Ok(remote) if changed_since(copy, &remote) => Some(QuestionKind::Changed),
            Ok(_) => None,
            Err(DriveErrorKind::NotFound) => Some(QuestionKind::Gone),
            Err(e) => return Err(e),
        };
        let answer = match question {
            Some(kind) => self.ask(kind, &copy.name).await,
            None => DriveAnswer::Overwrite,
        };
        match answer {
            DriveAnswer::Overwrite if question.is_none_or(|k| k == QuestionKind::Changed) => {
                let file = self.api.upload(UploadTo::Existing(target), snapshot, upload_mime(copy.format)).await?;
                self.sent_to(&copy.id, revision, sha, file);
            }
            DriveAnswer::Copy(suffix) => {
                let name = copy_name(&name_with_ext(&copy.name, copy.format), &suffix);
                let made = self.create(copy, &name, snapshot).await?;
                self.sent_to(&copy.id, revision, sha, made);
                self.tell(DriveNotice::SavedCopy { name: copy.name.clone(), copy_name: name });
            }
            DriveAnswer::Keep => {
                let mut live = self.live();
                if let Some(copy) = live.copies.get_mut(&copy.id) {
                    copy.detached = true;
                }
                let _ = self.save_index(&live);
            }
            DriveAnswer::Overwrite | DriveAnswer::Later => {
                self.live().held.insert(copy.id.clone());
            }
        }
        Ok(())
    }

    /// A new file beside the source; in My Drive when that folder is not one the app may use
    /// (`drive.file` covers picked files, not the folders they lie in).
    async fn create(&self, copy: &DriveCopy, name: &str, src: &Path) -> DriveResult<DriveFile> {
        let mime = upload_mime(copy.format);
        if let Some(parent) = copy.parent.as_deref() {
            match self.api.upload(UploadTo::New { name, parent: Some(parent) }, src, mime).await {
                Err(DriveErrorKind::Forbidden | DriveErrorKind::NotFound) => {}
                other => return other,
            }
        }
        self.api.upload(UploadTo::New { name, parent: None }, src, mime).await
    }

    fn sent_to(&self, id: &str, revision: u64, sha: String, file: DriveFile) {
        self.in_step(id, revision, |copy| {
            copy.synced_sha = sha;
            copy.target = Some(file.id);
            copy.target_md5 = file.md5;
            copy.target_modified = file.modified;
        });
    }

    /// The save numbered `revision` is in Drive; a later one still waits.
    fn in_step(&self, id: &str, revision: u64, change: impl FnOnce(&mut DriveCopy)) {
        let mut live = self.live();
        live.failures.remove(id);
        let latest = live.revisions.get(id).copied().unwrap_or_default() == revision;
        if let Some(copy) = live.copies.get_mut(id) {
            change(copy);
            copy.dirty = !latest;
        }
        let _ = self.save_index(&live);
    }

    // --- Questions and notices -------------------------------------------------------------------

    async fn ask(&self, kind: QuestionKind, name: &str) -> DriveAnswer {
        let (tell, told) = oneshot::channel();
        let id = self.seq.fetch_add(1, Ordering::SeqCst);
        self.live().questions.push((DriveQuestion { id, kind, name: name.to_string() }, tell));
        (self.changed)();
        told.await.unwrap_or(DriveAnswer::Later)
    }

    pub fn questions(&self) -> Vec<DriveQuestion> {
        self.live().questions.iter().map(|(q, _)| q.clone()).collect()
    }

    pub fn answer(&self, id: u64, answer: DriveAnswer) {
        let mut live = self.live();
        if let Some(at) = live.questions.iter().position(|(q, _)| q.id == id) {
            let (_, tell) = live.questions.remove(at);
            let _ = tell.send(answer);
        }
    }

    pub fn take_notices(&self) -> Vec<DriveNotice> {
        std::mem::take(&mut self.live().notices)
    }
}

#[cfg(test)]
#[path = "files_tests.rs"]
mod tests;
