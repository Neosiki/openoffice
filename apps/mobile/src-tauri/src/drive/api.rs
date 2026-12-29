//! The Drive v3 calls the phone makes (`packages/google-drive/src/drive-api.ts` on the PC). File
//! contents go between Google and a local file, never through memory as a whole or the WebView.

use crate::drive::auth::{DriveAuth, TokenError};
use crate::drive::formats::SHORTCUT_MIME;
use futures_util::StreamExt;
use reqwest::header::{AUTHORIZATION, CONTENT_LENGTH, CONTENT_TYPE, LOCATION};
use reqwest::{Method, Response};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const API: &str = "https://www.googleapis.com/drive/v3";
const UPLOAD_API: &str = "https://www.googleapis.com/upload/drive/v3";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const TRANSFER_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const CHUNK: usize = 256 * 1024;
const FILE_FIELDS: &str =
    "id,name,mimeType,modifiedTime,size,md5Checksum,parents,capabilities/canEdit,shortcutDetails";

/// The largest file the phone downloads to open, and the most the AI reads.
pub const MAX_OPEN_BYTES: u64 = 300 * 1024 * 1024;
pub const MAX_READ_BYTES: u64 = 30 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DriveErrorKind {
    NotConnected,
    NotFound,
    Forbidden,
    TooLarge,
    RateLimit,
    Network,
    /// The phone could not keep the file.
    Disk,
    /// No editor on the phone opens it.
    Unsupported,
}

pub type DriveResult<T> = Result<T, DriveErrorKind>;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub modified: String,
    pub size: Option<u64>,
    pub md5: Option<String>,
    pub parent: Option<String>,
    pub can_edit: bool,
    /// The file a shortcut leads to: its id and type.
    pub target: Option<(String, String)>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawFile {
    id: String,
    name: String,
    mime_type: String,
    #[serde(default)]
    modified_time: String,
    #[serde(default)]
    size: Option<String>,
    #[serde(default)]
    md5_checksum: Option<String>,
    #[serde(default)]
    parents: Vec<String>,
    #[serde(default)]
    capabilities: RawCapabilities,
    #[serde(default)]
    shortcut_details: Option<RawShortcut>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCapabilities {
    #[serde(default)]
    can_edit: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawShortcut {
    target_id: String,
    target_mime_type: String,
}

impl From<RawFile> for DriveFile {
    fn from(raw: RawFile) -> Self {
        let shortcut = raw.mime_type == SHORTCUT_MIME;
        Self {
            id: raw.id,
            name: raw.name,
            mime: raw.mime_type,
            modified: raw.modified_time,
            size: raw.size.and_then(|s| s.parse().ok()),
            md5: raw.md5_checksum,
            parent: raw.parents.into_iter().next(),
            can_edit: raw.capabilities.can_edit,
            target: raw
                .shortcut_details
                .filter(|_| shortcut)
                .map(|t| (t.target_id, t.target_mime_type)),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DriveAccount {
    pub name: String,
    pub email: String,
}

/// Where an upload goes.
pub enum UploadTo<'a> {
    Existing(&'a str),
    New { name: &'a str, parent: Option<&'a str> },
}

/// A value inside a Drive query. What a person or a model typed cannot change the query.
pub fn query_literal(value: &str) -> String {
    format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'"))
}

type Ended = Box<dyn Fn() + Send + Sync>;

pub struct DriveApi {
    auth: Arc<DriveAuth>,
    http: reqwest::Client,
    api: String,
    upload_api: String,
    account: Mutex<Option<String>>,
    /// Told when Google has ended the connection.
    ended: Mutex<Option<Ended>>,
}

impl DriveApi {
    pub fn new(auth: Arc<DriveAuth>, http: reqwest::Client) -> Self {
        Self {
            auth,
            http,
            api: API.to_string(),
            upload_api: UPLOAD_API.to_string(),
            account: Mutex::new(None),
            ended: Mutex::new(None),
        }
    }

    #[cfg(test)]
    pub fn at(mut self, origin: &str) -> Self {
        self.api = format!("{origin}/drive/v3");
        self.upload_api = format!("{origin}/upload/drive/v3");
        self
    }

    pub fn set_account(&self, email: Option<String>) {
        *self.account.lock().unwrap_or_else(|e| e.into_inner()) = email.filter(|e| !e.is_empty());
    }

    pub fn on_ended(&self, ended: Ended) {
        *self.ended.lock().unwrap_or_else(|e| e.into_inner()) = Some(ended);
    }

    async fn token(&self) -> DriveResult<String> {
        let account = self.account.lock().unwrap_or_else(|e| e.into_inner()).clone();
        self.auth.token(account.as_deref()).await.map_err(|e| match e {
            TokenError::Network => DriveErrorKind::Network,
            TokenError::Ended => {
                if let Some(ended) = self.ended.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
                    ended();
                }
                DriveErrorKind::NotConnected
            }
        })
    }

    /// Sends what `build` makes, once more with a new token when Google no longer takes this one.
    async fn send(
        &self,
        timeout: Duration,
        build: impl Fn(&reqwest::Client) -> DriveResult<reqwest::RequestBuilder>,
    ) -> DriveResult<Response> {
        for last in [false, true] {
            let token = self.token().await?;
            let response = build(&self.http)?
                .header(AUTHORIZATION, format!("Bearer {token}"))
                .timeout(timeout)
                .send()
                .await
                .map_err(|_| DriveErrorKind::Network)?;
            if response.status().as_u16() == 401 {
                self.auth.rejected(&token).await;
                if !last {
                    continue;
                }
            }
            return if response.status().is_success() { Ok(response) } else { Err(kind_of(response).await) };
        }
        Err(DriveErrorKind::NotConnected)
    }

    async fn json<T: serde::de::DeserializeOwned>(&self, path: &str, query: &[(&str, &str)]) -> DriveResult<T> {
        let url = format!("{}/{path}", self.api);
        let response = self.send(REQUEST_TIMEOUT, |http| Ok(http.get(&url).query(query))).await?;
        response.json().await.map_err(|_| DriveErrorKind::Network)
    }

    pub async fn account(&self) -> DriveResult<DriveAccount> {
        #[derive(Default, Deserialize)]
        #[serde(rename_all = "camelCase", default)]
        struct User {
            display_name: String,
            email_address: String,
        }
        #[derive(Deserialize)]
        struct About {
            #[serde(default)]
            user: User,
        }
        let about: About = self.json("about", &[("fields", "user(displayName,emailAddress)")]).await?;
        Ok(DriveAccount { name: about.user.display_name, email: about.user.email_address })
    }

    /// The files the app may open (picked, or made by it), the last viewed first; with `text`, a
    /// search among them. `drive.file` keeps both to those files (decision 0085).
    pub async fn list(
        &self,
        text: Option<&str>,
        page: Option<&str>,
        size: u32,
    ) -> DriveResult<(Vec<DriveFile>, Option<String>)> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Answer {
            #[serde(default)]
            files: Vec<serde_json::Value>,
            #[serde(default)]
            next_page_token: Option<String>,
        }
        let folder = query_literal(crate::drive::formats::FOLDER_MIME);
        let mut q = format!("mimeType != {folder} and trashed = false");
        if let Some(text) = text {
            let text = query_literal(text);
            q = format!("(name contains {text} or fullText contains {text}) and {q}");
        }
        let fields = format!("nextPageToken,files({FILE_FIELDS})");
        let size = size.clamp(1, 1000).to_string();
        let mut query = vec![
            ("q", q.as_str()),
            ("fields", &fields),
            ("pageSize", &size),
            ("supportsAllDrives", "true"),
            ("includeItemsFromAllDrives", "true"),
            ("corpora", "user"),
        ];
        // Drive refuses an order on a full-text search
        if text.is_none() {
            query.push(("orderBy", "viewedByMeTime desc"));
        }
        if let Some(page) = page {
            query.push(("pageToken", page));
        }
        let answer: Answer = self.json("files", &query).await?;
        // one row in a shape we do not know does not hide the others
        let files = answer
            .files
            .into_iter()
            .filter_map(|raw| serde_json::from_value::<RawFile>(raw).ok())
            .map(DriveFile::from)
            .collect();
        Ok((files, answer.next_page_token))
    }

    pub async fn file(&self, id: &str) -> DriveResult<DriveFile> {
        let query = [("fields", FILE_FIELDS), ("supportsAllDrives", "true")];
        Ok(self.json::<RawFile>(&format!("files/{id}"), &query).await?.into())
    }

    /// `file`, with a shortcut followed to what it leads to.
    pub async fn resolved(&self, id: &str) -> DriveResult<DriveFile> {
        let file = self.file(id).await?;
        match &file.target {
            Some((target, _)) => self.file(target).await,
            None => Ok(file),
        }
    }

    /// Puts a file's bytes into `dest`; with `export`, Google's own document in that type.
    pub async fn fetch(&self, id: &str, export: Option<&str>, dest: &Path, max: u64) -> DriveResult<()> {
        let response = match export {
            Some(mime) => {
                let url = format!("{}/files/{id}/export", self.api);
                self.send(TRANSFER_TIMEOUT, |http| Ok(http.get(&url).query(&[("mimeType", mime)]))).await?
            }
            None => {
                let url = format!("{}/files/{id}", self.api);
                let query = [("alt", "media"), ("supportsAllDrives", "true")];
                self.send(TRANSFER_TIMEOUT, |http| Ok(http.get(&url).query(&query))).await?
            }
        };
        if response.content_length().is_some_and(|len| len > max) {
            return Err(DriveErrorKind::TooLarge);
        }
        let written = write_capped(response, dest, max).await;
        if written.is_err() {
            let _ = std::fs::remove_file(dest);
        }
        written
    }

    /// Uploads the local file `src` through a resumable session, in one piece.
    pub async fn upload(&self, to: UploadTo<'_>, src: &Path, mime: &str) -> DriveResult<DriveFile> {
        let size = std::fs::metadata(src).map_err(|_| DriveErrorKind::Disk)?.len();
        let (method, url, about) = match to {
            UploadTo::Existing(id) => {
                (Method::PATCH, format!("{}/files/{id}", self.upload_api), serde_json::json!({}))
            }
            UploadTo::New { name, parent } => {
                let mut about = serde_json::json!({ "name": name });
                if let Some(parent) = parent {
                    about["parents"] = serde_json::json!([parent]);
                }
                (Method::POST, format!("{}/files", self.upload_api), about)
            }
        };
        let query = [("uploadType", "resumable"), ("supportsAllDrives", "true"), ("fields", FILE_FIELDS)];
        let start = self
            .send(REQUEST_TIMEOUT, |http| {
                Ok(http
                    .request(method.clone(), &url)
                    .query(&query)
                    .header("X-Upload-Content-Type", mime)
                    .header("X-Upload-Content-Length", size)
                    .json(&about))
            })
            .await?;
        // the token and the document go only to Google's own upload address
        let session = start
            .headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .filter(|address| address.starts_with(&format!("{}/", self.upload_api)))
            .ok_or(DriveErrorKind::Network)?
            .to_string();
        let done = self
            .send(TRANSFER_TIMEOUT, |http| {
                let file = std::fs::File::open(src).map_err(|_| DriveErrorKind::Disk)?;
                Ok(http
                    .put(&session)
                    .header(CONTENT_TYPE, mime)
                    .header(CONTENT_LENGTH, size)
                    .body(reqwest::Body::wrap_stream(pieces(file))))
            })
            .await?;
        done.json::<RawFile>().await.map(DriveFile::from).map_err(|_| DriveErrorKind::Network)
    }
}

fn pieces(file: std::fs::File) -> impl futures_util::Stream<Item = std::io::Result<Vec<u8>>> {
    futures_util::stream::unfold(Some(file), |file| async move {
        let mut file = file?;
        let mut piece = vec![0u8; CHUNK];
        match file.read(&mut piece) {
            Ok(0) => None,
            Ok(n) => {
                piece.truncate(n);
                Some((Ok(piece), Some(file)))
            }
            Err(e) => Some((Err(e), None)),
        }
    })
}

async fn write_capped(response: Response, dest: &Path, max: u64) -> DriveResult<()> {
    let mut file = std::fs::File::create(dest).map_err(|_| DriveErrorKind::Disk)?;
    let mut total = 0u64;
    let mut stream = response.bytes_stream();
    while let Some(piece) = stream.next().await {
        let piece = piece.map_err(|_| DriveErrorKind::Network)?;
        total += piece.len() as u64;
        if total > max {
            return Err(DriveErrorKind::TooLarge);
        }
        file.write_all(&piece).map_err(|_| DriveErrorKind::Disk)?;
    }
    file.sync_all().map_err(|_| DriveErrorKind::Disk)
}

async fn kind_of(response: Response) -> DriveErrorKind {
    match response.status().as_u16() {
        401 => DriveErrorKind::NotConnected,
        404 => DriveErrorKind::NotFound,
        429 => DriveErrorKind::RateLimit,
        403 => {
            let body: serde_json::Value = response.json().await.unwrap_or_default();
            let reasons: Vec<&str> = body["error"]["errors"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|e| e["reason"].as_str())
                .collect();
            if reasons.contains(&"exportSizeLimitExceeded") {
                DriveErrorKind::TooLarge
            } else if reasons.iter().any(|r| matches!(*r, "userRateLimitExceeded" | "rateLimitExceeded")) {
                DriveErrorKind::RateLimit
            } else {
                DriveErrorKind::Forbidden
            }
        }
        _ => DriveErrorKind::Network,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_query_literal_cannot_end_early() {
        assert_eq!(query_literal(r"a' or name contains '\"), r"'a\' or name contains \'\\'");
    }
}
