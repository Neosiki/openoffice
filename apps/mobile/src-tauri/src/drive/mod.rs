//! Google Drive on the phone: the connection, the picked files, their copies and the AI's reading
//! (decisions 0033 and 0085 on the PC). The WebView gets names, ids and states; tokens stay here.

pub mod api;
pub mod auth;
pub mod bridge;
pub mod files;
pub mod formats;
pub mod hiding;
#[cfg(test)]
pub(crate) mod test_server;
#[cfg(test)]
mod tests;

use crate::drive::api::{DriveApi, DriveErrorKind, DriveFile, DriveResult, MAX_READ_BYTES};
use crate::drive::auth::{ConnectFailure, DriveAuth, DriveClient};
use crate::drive::files::{DriveFiles, DriveNotice, DriveQuestion};
use crate::drive::formats::{EntryKind, OpenPlan, entry_kind, is_drive_id, open_plan};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::search::service::extract_document_by_format;
use crate::search::types::ExtractOutcome;
use crate::secrets::SealedVault;
use crate::storage::MobileDocFormat;
use crate::storage::home::disk::tree_size;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use tauri_plugin_ieum_mobile::auth::NativeAuthBridge;

/// Tells the WebView to read the state again. It carries nothing.
pub const DRIVE_EVENT: &str = "mobile:drive-changed";

/// What is kept about the connection between runs. No token is in it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Kept {
    connected: bool,
    /// Google ended the connection; shown until the next one.
    expired: bool,
    name: String,
    email: String,
    /// The person confirmed that the AI accounts used with Drive files do not train on them.
    training_ack: bool,
    /// The AI may search and read the picked files. On until turned off.
    ai_access: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveState {
    pub connected: bool,
    pub expired: bool,
    pub name: String,
    pub email: String,
    pub training_ack: bool,
    pub ai_access: bool,
    /// Copies with a save that Drive has not got.
    pub waiting: usize,
    /// What the copies take on this phone.
    pub copies_bytes: u64,
    pub questions: Vec<DriveQuestion>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveEntry {
    pub id: String,
    pub name: String,
    #[serde(flatten)]
    pub kind: EntryKind,
    pub modified_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    pub can_edit: bool,
    /// Its copy holds a save that is not in Drive yet.
    pub waiting: bool,
    /// Its copy's changes stay on this phone.
    pub kept_here: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveList {
    pub files: Vec<DriveEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_page: Option<String>,
}

/// A file's text for the AI, or the PDF the WebView reads it from.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveText {
    pub name: String,
    /// The same for as long as the file has not changed.
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Give this to `take_pdf`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pdf: Option<String>,
}

/// Why the AI did not get a file's text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadRefusal {
    Drive(DriveErrorKind),
    /// It may hold parts that are hidden from AI.
    Hidden,
    Unreadable,
}

impl From<DriveErrorKind> for ReadRefusal {
    fn from(kind: DriveErrorKind) -> Self {
        Self::Drive(kind)
    }
}

type Changed = Arc<dyn Fn() + Send + Sync>;

pub struct DriveService {
    me: Weak<Self>,
    bridge: Arc<dyn NativeAuthBridge>,
    auth: Arc<DriveAuth>,
    api: Arc<DriveApi>,
    pub files: Arc<DriveFiles>,
    kept_path: PathBuf,
    kept: Mutex<Kept>,
    read_dir: PathBuf,
    changed: Changed,
}

/// The HTTP client of every Drive request. Downloads may be passed on to another Google host over
/// https; reqwest leaves the token behind when the host changes.
fn http_client(plain_too: bool) -> reqwest::Client {
    let policy = reqwest::redirect::Policy::custom(move |hop| {
        if hop.previous().len() > 5 || !(plain_too || hop.url().scheme() == "https") {
            hop.stop()
        } else {
            hop.follow()
        }
    });
    reqwest::Client::builder().redirect(policy).build().expect("the TLS backend is built in")
}

impl DriveService {
    pub fn new(
        client: DriveClient,
        app_data_dir: &Path,
        cache_dir: &Path,
        bridge: Arc<dyn NativeAuthBridge>,
        changed: Changed,
    ) -> Arc<Self> {
        let root = app_data_dir.join("drive");
        let http = http_client(false);
        let vault = SealedVault::new(root.clone(), bridge.clone());
        let auth = Arc::new(DriveAuth::new(client, bridge.clone(), vault, http.clone()));
        let api = Arc::new(DriveApi::new(auth.clone(), http));
        Self::with(root, cache_dir, bridge, auth, api, changed)
    }

    fn with(
        root: PathBuf,
        cache_dir: &Path,
        bridge: Arc<dyn NativeAuthBridge>,
        auth: Arc<DriveAuth>,
        api: Arc<DriveApi>,
        changed: Changed,
    ) -> Arc<Self> {
        let kept_path = root.join("connection.json");
        let kept: Kept =
            fs::read(&kept_path).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default();
        let read_dir = cache_dir.join("ieum-tmp/drive");
        let _ = fs::remove_dir_all(&read_dir);
        let told = changed.clone();
        let files = DriveFiles::new(&root, api.clone(), Box::new(move || told()));
        api.set_account(Some(kept.email.clone()));
        let service = Arc::new_cyclic(|me: &Weak<Self>| {
            let ended = me.clone();
            api.on_ended(Box::new(move || {
                if let Some(service) = ended.upgrade() {
                    service.ended();
                }
            }));
            Self {
                me: me.clone(),
                bridge,
                auth,
                api: api.clone(),
                files,
                kept_path,
                kept: Mutex::new(kept),
                read_dir,
                changed,
            }
        });
        service.follow();
        service.files.wake();
        service
    }

    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn change(&self, change: impl FnOnce(&mut Kept)) -> MobileResult<()> {
        {
            let mut kept = self.kept();
            let mut next = kept.clone();
            change(&mut next);
            let failed = |e: std::io::Error| {
                MobileError::with_detail(MobileErrorCode::InternalError, "mobile.drive.disk", e.to_string())
            };
            fs::create_dir_all(self.kept_path.parent().expect("a file in a folder")).map_err(failed)?;
            let tmp = self.kept_path.with_extension("json.tmp");
            fs::write(&tmp, serde_json::to_vec_pretty(&next).unwrap_or_default()).map_err(failed)?;
            fs::rename(&tmp, &self.kept_path).map_err(failed)?;
            *kept = next;
        }
        self.follow();
        (self.changed)();
        Ok(())
    }

    fn usable(&self) -> bool {
        let kept = self.kept();
        kept.connected && kept.training_ack
    }

    fn follow(&self) {
        self.files.allow(self.usable());
    }

    fn ended(&self) {
        let _ = self.change(|kept| {
            kept.expired = kept.connected;
            kept.connected = false;
        });
    }

    pub fn state(&self) -> DriveState {
        let kept = self.kept().clone();
        DriveState {
            connected: kept.connected,
            expired: kept.expired,
            name: kept.name,
            email: kept.email,
            training_ack: kept.training_ack,
            ai_access: kept.ai_access.unwrap_or(true),
            waiting: self.files.unsent().0.len(),
            copies_bytes: tree_size(self.files.dir()),
            questions: self.files.questions(),
        }
    }

    pub fn set_training_ack(&self, on: bool) -> MobileResult<()> {
        self.change(|kept| kept.training_ack = on)?;
        self.files.wake();
        Ok(())
    }

    pub fn set_ai_access(&self, on: bool) -> MobileResult<()> {
        self.change(|kept| kept.ai_access = Some(on))
    }

    // --- Connecting and picking ------------------------------------------------------------------

    pub async fn connect(&self) -> MobileResult<()> {
        self.round(false, None).await.map(|_| ())
    }

    /// Google's file picker. Answers with the ids of the chosen files.
    pub async fn pick(&self) -> MobileResult<Vec<String>> {
        let account = {
            let kept = self.kept();
            if !kept.connected {
                return Err(refused(DriveErrorKind::NotConnected));
            }
            Some(kept.email.clone()).filter(|email| !email.is_empty())
        };
        self.round(true, account).await
    }

    async fn round(&self, pick: bool, account: Option<String>) -> MobileResult<Vec<String>> {
        if !self.kept().training_ack {
            return Err(MobileError::new(MobileErrorCode::AuthDenied, "mobile.drive.training"));
        }
        let bridge = self.bridge.clone();
        let supported = tauri::async_runtime::spawn_blocking(move || bridge.drive_auth_supported()).await;
        if !supported.unwrap_or(false) {
            return Err(not_connected(ConnectFailure::Unsupported));
        }
        let picked = self.auth.sign_in(pick, account.as_deref()).await.map_err(not_connected)?;
        if account.is_none() {
            // who this is; asked again with the next state when Drive does not answer now
            self.api.set_account(None);
            let who = self.api.account().await.unwrap_or_default();
            self.api.set_account(Some(who.email.clone()));
            self.change(|kept| {
                kept.connected = true;
                kept.expired = false;
                kept.name = who.name;
                kept.email = who.email;
            })?;
        }
        self.files.wake();
        Ok(picked)
    }

    /// The app came to the front.
    pub fn wake(&self) {
        self.files.wake();
        let nameless = {
            let kept = self.kept();
            kept.connected && kept.email.is_empty()
        };
        if let Some(me) = self.me.upgrade().filter(|_| nameless) {
            tauri::async_runtime::spawn(async move {
                if let Ok(who) = me.api.account().await {
                    me.api.set_account(Some(who.email.clone()));
                    let _ = me.change(|kept| {
                        kept.name = who.name;
                        kept.email = who.email;
                    });
                }
            });
        }
    }

    pub async fn disconnect(&self) -> MobileResult<()> {
        self.change(|kept| {
            kept.connected = false;
            kept.expired = false;
            kept.name.clear();
            kept.email.clear();
        })?;
        self.api.set_account(None);
        self.auth.forget().await
    }

    // --- Files -----------------------------------------------------------------------------------

    fn ready(&self) -> DriveResult<()> {
        if self.usable() { Ok(()) } else { Err(DriveErrorKind::NotConnected) }
    }

    pub async fn list(&self, text: Option<&str>, page: Option<&str>) -> MobileResult<DriveList> {
        self.ready().map_err(refused)?;
        let text = text.map(clip).filter(|t| !t.is_empty());
        let (files, next_page) = self.api.list(text.as_deref(), page, 100).await.map_err(refused)?;
        let (waiting, kept_here) = self.files.unsent();
        let files = files
            .into_iter()
            .map(|file| {
                let (id, mime) = shown(&file);
                DriveEntry {
                    kind: entry_kind(&file.name, &mime),
                    waiting: waiting.contains(&id),
                    kept_here: kept_here.contains(&id),
                    id,
                    name: file.name,
                    modified_at: file.modified,
                    size_bytes: file.size,
                    can_edit: file.can_edit,
                }
            })
            .collect();
        Ok(DriveList { files, next_page })
    }

    /// Gets the file onto the phone. Answers with the address it opens at.
    pub async fn open(&self, id: &str) -> MobileResult<String> {
        self.ready().map_err(refused)?;
        self.files.open(id).await.map(|id| files::drive_uri(&id)).map_err(refused)
    }

    pub fn take_notices(&self) -> Vec<DriveNotice> {
        self.files.take_notices()
    }

    // --- The AI (reads only) ---------------------------------------------------------------------

    fn ai_ready(&self) -> DriveResult<()> {
        self.ready()?;
        if self.kept().ai_access.unwrap_or(true) { Ok(()) } else { Err(DriveErrorKind::NotConnected) }
    }

    pub async fn ai_search(&self, text: &str, limit: u32) -> DriveResult<Vec<DriveEntry>> {
        self.ai_ready()?;
        let text = clip(text);
        if text.is_empty() {
            return Ok(Vec::new());
        }
        let (files, _) = self.api.list(Some(&text), None, limit.clamp(1, 20)).await?;
        Ok(files
            .into_iter()
            .map(|file| {
                let (id, mime) = shown(&file);
                DriveEntry {
                    kind: entry_kind(&file.name, &mime),
                    id,
                    name: file.name,
                    modified_at: file.modified,
                    size_bytes: file.size,
                    can_edit: file.can_edit,
                    waiting: false,
                    kept_here: false,
                }
            })
            .collect())
    }

    /// A picked file's text. The download lives only as long as the reading.
    pub async fn ai_read(&self, id: &str) -> Result<DriveText, ReadRefusal> {
        self.ai_ready()?;
        if !is_drive_id(id) {
            return Err(DriveErrorKind::NotFound.into());
        }
        let file = self.api.resolved(id).await?;
        let (format, export) = match open_plan(&file.name, &file.mime) {
            OpenPlan::Download(format) => (format, None),
            OpenPlan::Export(format) => (format, Some(format.mime())),
            OpenPlan::None => return Err(DriveErrorKind::Unsupported.into()),
        };
        fs::create_dir_all(&self.read_dir).map_err(|_| DriveErrorKind::Disk)?;
        let token = uuid::Uuid::new_v4().to_string();
        let path = self.read_dir.join(format!("{token}.{}", format.ext()));
        self.api.fetch(&file.id, export, &path, MAX_READ_BYTES).await?;
        let mut answer = DriveText {
            name: file.name,
            version: format!("{}|{}", file.md5.unwrap_or_default(), file.modified),
            text: None,
            pdf: None,
        };
        if format == MobileDocFormat::Pdf {
            answer.pdf = Some(token);
            return Ok(answer);
        }
        let read = path.clone();
        let text = tauri::async_runtime::spawn_blocking(move || {
            if hiding::may_hide(&read, format) {
                return Err(ReadRefusal::Hidden);
            }
            match extract_document_by_format(&read, format, &AtomicBool::new(false)) {
                Ok(ExtractOutcome::Ok(blocks)) => {
                    let lines: Vec<String> = blocks.into_iter().map(|b| b.text).collect();
                    Ok(lines.join("\n"))
                }
                _ => Err(ReadRefusal::Unreadable),
            }
        })
        .await
        .unwrap_or(Err(ReadRefusal::Unreadable));
        let _ = fs::remove_file(&path);
        answer.text = Some(text?);
        Ok(answer)
    }

    /// The PDF `ai_read` left for the WebView, once.
    pub fn take_pdf(&self, token: &str) -> DriveResult<Vec<u8>> {
        let token = uuid::Uuid::parse_str(token).map_err(|_| DriveErrorKind::NotFound)?;
        let path = self.read_dir.join(format!("{token}.pdf"));
        let bytes = fs::read(&path).map_err(|_| DriveErrorKind::NotFound)?;
        let _ = fs::remove_file(path);
        Ok(bytes)
    }
}

/// A shortcut stands for the file it leads to.
fn shown(file: &DriveFile) -> (String, String) {
    file.target.clone().unwrap_or_else(|| (file.id.clone(), file.mime.clone()))
}

fn clip(text: &str) -> String {
    text.trim().chars().take(200).collect()
}

/// A refusal as the WebView gets it: `mobile.drive.<why>`.
pub fn refused(kind: DriveErrorKind) -> MobileError {
    use DriveErrorKind::*;
    let (code, key) = match kind {
        NotConnected => (MobileErrorCode::SignedOut, "mobile.drive.notConnected"),
        NotFound => (MobileErrorCode::PermissionDenied, "mobile.drive.notFound"),
        Forbidden => (MobileErrorCode::PermissionDenied, "mobile.drive.forbidden"),
        TooLarge => (MobileErrorCode::FileTooLarge, "mobile.drive.tooLarge"),
        RateLimit => (MobileErrorCode::RateLimited, "mobile.drive.rateLimit"),
        Network => (MobileErrorCode::NetworkError, "mobile.drive.network"),
        Disk => (MobileErrorCode::InternalError, "mobile.drive.disk"),
        Unsupported => (MobileErrorCode::InvalidArgument, "mobile.drive.unsupported"),
    };
    MobileError::new(code, key)
}

fn not_connected(why: ConnectFailure) -> MobileError {
    let (code, key) = match why {
        ConnectFailure::Cancelled => (MobileErrorCode::UserCancelled, "mobile.drive.cancelled"),
        ConnectFailure::Denied => (MobileErrorCode::AuthDenied, "mobile.drive.denied"),
        ConnectFailure::Scope => (MobileErrorCode::AuthDenied, "mobile.drive.scope"),
        ConnectFailure::Network => (MobileErrorCode::NetworkError, "mobile.drive.network"),
        ConnectFailure::Unsupported => (MobileErrorCode::AuthNotConfigured, "mobile.drive.noPlayServices"),
    };
    MobileError::new(code, key)
}
