//! A Drive on the loopback address for the tests: files in memory, the calls the app makes, and
//! nothing else. No test reaches Google.

use sha1::Digest;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

#[derive(Clone, Default)]
pub struct Stored {
    pub name: String,
    pub mime: String,
    pub bytes: Vec<u8>,
    pub modified: u32,
    pub read_only: bool,
}

#[derive(Default)]
pub struct Cloud {
    pub files: BTreeMap<String, Stored>,
    /// "METHOD path" of every request, oldest first.
    pub calls: Vec<String>,
    /// Access tokens Google takes; empty takes any.
    pub tokens: Vec<String>,
    /// Answers of the token address, first come first served: status and body.
    pub token_answers: Vec<(u16, String)>,
    /// The next answers to anything but the token address.
    pub failures: Vec<u16>,
    /// The upload session address points somewhere else.
    pub stray_session: bool,
    sessions: BTreeMap<String, (Option<String>, String)>,
}

pub struct Server {
    pub origin: String,
    pub cloud: Arc<Mutex<Cloud>>,
}

impl Server {
    /// Runs on tauri's runtime, which the code under test uses as well.
    pub fn start() -> Self {
        let cloud = Arc::new(Mutex::new(Cloud::default()));
        let shared = cloud.clone();
        let (tell, told) = std::sync::mpsc::channel();
        tauri::async_runtime::spawn(async move {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let origin = format!("http://{}", listener.local_addr().unwrap());
            tell.send(origin.clone()).unwrap();
            while let Ok((socket, _)) = listener.accept().await {
                tauri::async_runtime::spawn(answer(socket, shared.clone(), origin.clone()));
            }
        });
        Self { origin: told.recv().unwrap(), cloud }
    }

    pub fn put(&self, id: &str, name: &str, mime: &str, bytes: &[u8]) {
        let mut cloud = self.cloud.lock().unwrap();
        let modified = cloud.files.get(id).map_or(1, |f| f.modified + 1);
        cloud.files.insert(
            id.to_string(),
            Stored { name: name.into(), mime: mime.into(), bytes: bytes.into(), modified, read_only: false },
        );
    }

    pub fn bytes(&self, id: &str) -> Option<Vec<u8>> {
        self.cloud.lock().unwrap().files.get(id).map(|f| f.bytes.clone())
    }

    pub fn named(&self, name: &str) -> Option<Stored> {
        self.cloud.lock().unwrap().files.values().find(|f| f.name == name).cloned()
    }

    pub fn calls(&self, part: &str) -> usize {
        self.cloud.lock().unwrap().calls.iter().filter(|c| c.contains(part)).count()
    }
}

fn json_of(id: &str, file: &Stored) -> serde_json::Value {
    let mut out = serde_json::json!({
        "id": id, "name": file.name, "mimeType": file.mime,
        "modifiedTime": format!("2026-12-27T00:00:{:02}Z", file.modified),
        "parents": ["folder1"], "capabilities": { "canEdit": !file.read_only },
    });
    if !file.mime.starts_with("application/vnd.google-apps.") {
        let md5: String = sha1::Sha1::digest(&file.bytes).iter().map(|b| format!("{b:02x}")).collect();
        out["size"] = file.bytes.len().to_string().into();
        out["md5Checksum"] = md5.into();
    }
    out
}

async fn read_request(socket: &mut TcpStream) -> Option<(String, Vec<u8>)> {
    let mut raw = Vec::new();
    let mut piece = [0u8; 16 * 1024];
    loop {
        let n = socket.read(&mut piece).await.ok()?;
        if n == 0 {
            return None;
        }
        raw.extend_from_slice(&piece[..n]);
        let Some(end) = raw.windows(4).position(|w| w == b"\r\n\r\n") else { continue };
        let head = String::from_utf8_lossy(&raw[..end]).into_owned();
        let length: usize = head
            .lines()
            .find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap()))
            .unwrap_or(0);
        while raw.len() < end + 4 + length {
            let n = socket.read(&mut piece).await.ok()?;
            raw.extend_from_slice(&piece[..n]);
        }
        return Some((head, raw[end + 4..].to_vec()));
    }
}

async fn answer(mut socket: TcpStream, cloud: Arc<Mutex<Cloud>>, origin: String) {
    let Some((head, body)) = read_request(&mut socket).await else { return };
    let (status, headers, out) = respond(&head, body, &cloud, &origin);
    let head = format!("HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n{headers}\r\n", out.len());
    let _ = socket.write_all(head.as_bytes()).await;
    let _ = socket.write_all(&out).await;
    let _ = socket.shutdown().await;
}

fn respond(head: &str, body: Vec<u8>, cloud: &Mutex<Cloud>, origin: &str) -> (u16, String, Vec<u8>) {
    let mut cloud = cloud.lock().unwrap();
    let first = head.lines().next().unwrap_or_default();
    let (method, target) = first.split_once(' ').unwrap();
    let url = url::Url::parse(&format!("{origin}{}", target.split(' ').next().unwrap())).unwrap();
    let path = url.path().to_string();
    let query: BTreeMap<String, String> = url.query_pairs().into_owned().collect();
    cloud.calls.push(format!("{method} {path} {}", String::from_utf8_lossy(&body[..body.len().min(400)])));
    let json = |v: serde_json::Value| (200, String::new(), v.to_string().into_bytes());
    let none = |status: u16| (status, String::new(), b"{}".to_vec());
    if path == "/token" {
        let (status, text) = if cloud.token_answers.is_empty() {
            (500, String::new())
        } else {
            cloud.token_answers.remove(0)
        };
        return (status, String::new(), text.into_bytes());
    }
    if !cloud.failures.is_empty() {
        return none(cloud.failures.remove(0));
    }
    let token = head.lines().find_map(|l| l.strip_prefix("authorization: Bearer ")).unwrap_or_default();
    if token.is_empty() || !(cloud.tokens.is_empty() || cloud.tokens.iter().any(|t| t == token)) {
        return none(401);
    }
    if path == "/drive/v3/about" {
        return json(serde_json::json!({ "user": { "displayName": "이음", "emailAddress": "a@b.kr" } }));
    }
    if path == "/drive/v3/files" {
        let files: Vec<_> = cloud.files.iter().map(|(id, f)| json_of(id, f)).collect();
        return json(serde_json::json!({ "files": files }));
    }
    if let Some(rest) = path.strip_prefix("/drive/v3/files/") {
        let (id, export) = rest.strip_suffix("/export").map_or((rest, false), |id| (id, true));
        let Some(file) = cloud.files.get(id) else { return none(404) };
        if export || query.get("alt").is_some_and(|a| a == "media") {
            return (200, String::new(), file.bytes.clone());
        }
        return json(json_of(id, file));
    }
    if let Some(session) = path.strip_prefix("/upload/drive/v3/session/") {
        let Some((existing, name)) = cloud.sessions.remove(session) else { return none(404) };
        let id = existing.unwrap_or_else(|| format!("made{}", cloud.files.len()));
        let mut file = cloud.files.get(&id).cloned().unwrap_or(Stored {
            name,
            mime: "application/octet-stream".into(),
            ..Stored::default()
        });
        file.bytes = body;
        file.modified += 1;
        let out = json_of(&id, &file);
        cloud.files.insert(id, file);
        return json(out);
    }
    if path.starts_with("/upload/drive/v3/files") {
        let existing = path.strip_prefix("/upload/drive/v3/files/").map(str::to_string);
        let about: serde_json::Value = serde_json::from_slice(&body).unwrap();
        // a folder the app may not see
        if about["parents"][0] == "folder1" {
            return none(404);
        }
        if existing.as_ref().is_some_and(|id| !cloud.files.contains_key(id)) {
            return none(404);
        }
        let session = format!("s{}", cloud.calls.len());
        cloud.sessions.insert(session.clone(), (existing, about["name"].as_str().unwrap_or_default().to_string()));
        let host = if cloud.stray_session { "http://127.0.0.1:9" } else { origin };
        return (200, format!("Location: {host}/upload/drive/v3/session/{session}\r\n"), Vec::new());
    }
    none(500)
}
