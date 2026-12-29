use super::*;
use crate::drive::bridge::DriveFileBridge;
use crate::drive::test_server::Server;
use crate::storage::MobileFileService;
use std::io::Write;
use std::time::Duration;
use tauri::async_runtime::block_on;
use tauri_plugin_ieum_mobile::auth::{DriveAuthError, DriveAuthGrant, DriveAuthRequest, HostAuthBridge};
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, NativeFileBridge};

struct Phone {
    root: tempfile::TempDir,
    server: Server,
    google: Arc<HostAuthBridge>,
    drive: Arc<DriveService>,
}

fn grant(token: &str, picked: Option<&str>) -> Result<DriveAuthGrant, DriveAuthError> {
    Ok(DriveAuthGrant {
        access_token: token.into(),
        scopes: vec![auth::DRIVE_SCOPE.into()],
        picked_file_ids: picked.map(str::to_string),
    })
}

impl Phone {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let server = Server::start();
        let google = Arc::new(HostAuthBridge::default());
        let drive = Self::service(&root, &server, &google);
        Self { root, server, google, drive }
    }

    fn service(root: &tempfile::TempDir, server: &Server, google: &Arc<HostAuthBridge>) -> Arc<DriveService> {
        let folder = root.path().join("drive");
        let http = http_client(true);
        let vault = SealedVault::new(folder.clone(), google.clone());
        let auth = Arc::new(DriveAuth::new(DriveClient::Play, google.clone(), vault, http.clone()));
        let api = Arc::new(DriveApi::new(auth.clone(), http).at(&server.origin));
        DriveService::with(folder, &root.path().join("cache"), google.clone(), auth, api, Arc::new(|| {}))
    }

    fn connected() -> Self {
        let phone = Self::new();
        phone.drive.set_training_ack(true).unwrap();
        phone.google.answer_drive(grant("t1", None));
        block_on(phone.drive.connect()).unwrap();
        phone
    }

    fn read(&self, id: &str) -> Result<DriveText, ReadRefusal> {
        block_on(self.drive.ai_read(id))
    }
}

fn key(result: MobileResult<impl Sized>) -> String {
    result.err().expect("a refusal").message_key
}

#[test]
fn nothing_runs_before_the_training_question_is_confirmed() {
    let phone = Phone::new();
    assert_eq!(key(block_on(phone.drive.connect())), "mobile.drive.training");
    assert!(phone.google.drive_requests().is_empty());

    let phone = Phone::connected();
    phone.server.put("a", "a.md", "text/markdown", b"1");
    phone.drive.set_training_ack(false).unwrap();
    assert_eq!(key(block_on(phone.drive.list(None, None))), "mobile.drive.notConnected");
    assert_eq!(key(block_on(phone.drive.open("a"))), "mobile.drive.notConnected");
    assert_eq!(key(block_on(phone.drive.pick())), "mobile.drive.training");
    assert_eq!(phone.read("a").unwrap_err(), ReadRefusal::Drive(DriveErrorKind::NotConnected));
}

#[test]
fn connecting_shows_who_it_is_and_lasts() {
    let phone = Phone::connected();
    let state = phone.drive.state();
    assert!(state.connected && state.ai_access && !state.expired);
    assert_eq!((state.name.as_str(), state.email.as_str()), ("이음", "a@b.kr"));
    let again = Phone::service(&phone.root, &phone.server, &phone.google);
    assert!(again.state().connected);
    // the next run asks Google for this account, without showing anything
    phone.google.answer_drive(grant("t2", None));
    block_on(again.list(None, None)).unwrap();
    let silent = DriveAuthRequest { account: Some("a@b.kr".into()), pick: false, interactive: false };
    assert_eq!(phone.google.drive_requests().last(), Some(&silent));
}

#[test]
fn picking_uses_the_same_account_and_gives_the_ids() {
    let phone = Phone::connected();
    phone.google.answer_drive(grant("t2", Some("x1,../y,x2")));
    assert_eq!(block_on(phone.drive.pick()).unwrap(), ["x1", "x2"]);
    let shown = DriveAuthRequest { account: Some("a@b.kr".into()), pick: true, interactive: true };
    assert_eq!(phone.google.drive_requests().last(), Some(&shown));
    phone.google.answer_drive(Err(DriveAuthError::Cancelled));
    assert_eq!(key(block_on(phone.drive.pick())), "mobile.drive.cancelled");
    assert!(phone.drive.state().connected);
}

#[test]
fn without_the_drive_scope_there_is_no_connection() {
    let phone = Phone::new();
    phone.drive.set_training_ack(true).unwrap();
    phone.google.answer_drive(Ok(DriveAuthGrant { access_token: "t".into(), ..DriveAuthGrant::default() }));
    assert_eq!(key(block_on(phone.drive.connect())), "mobile.drive.scope");
    assert!(!phone.drive.state().connected);
}

#[test]
fn a_token_google_no_longer_takes_is_replaced_once() {
    let phone = Phone::connected();
    phone.server.cloud.lock().unwrap().tokens = vec!["t2".into()];
    phone.google.answer_drive(grant("t2", None));
    block_on(phone.drive.list(None, None)).unwrap();
    assert_eq!(phone.google.cleared_drive_tokens(), ["t1"]);
}

#[test]
fn a_grant_that_ended_ends_the_connection_and_a_lost_network_does_not() {
    let phone = Phone::connected();
    phone.server.cloud.lock().unwrap().tokens = vec!["none".into()];
    phone.google.answer_drive(Err(DriveAuthError::Network));
    assert_eq!(key(block_on(phone.drive.list(None, None))), "mobile.drive.network");
    assert!(phone.drive.state().connected);
    // the bridge has no answer left: Google wants to ask the person again
    assert_eq!(key(block_on(phone.drive.list(None, None))), "mobile.drive.notConnected");
    let state = phone.drive.state();
    assert!(!state.connected && state.expired);
}

#[test]
fn disconnecting_forgets_the_token_and_the_account() {
    let phone = Phone::connected();
    block_on(phone.drive.disconnect()).unwrap();
    let state = phone.drive.state();
    assert!(!state.connected && !state.expired && state.email.is_empty() && state.training_ack);
    assert_eq!(phone.google.cleared_drive_tokens(), ["t1"]);
    let kept = fs::read_to_string(phone.root.path().join("drive/connection.json")).unwrap();
    assert!(!kept.contains("a@b.kr") && !kept.contains("t1"));
}

#[test]
fn a_drive_document_opens_saves_and_comes_back_like_any_other() {
    let phone = Phone::connected();
    phone.server.put("d1", "메모.md", "text/markdown", b"one");
    let platform = Arc::new(HostFileBridge::new());
    platform.set_cache_dir(phone.root.path().join("cache"));
    let bridge = Arc::new(DriveFileBridge::new(platform.clone(), phone.drive.files.clone()));
    let docs = MobileFileService::new(phone.root.path().join("app"), bridge.clone()).unwrap();

    let uri = block_on(phone.drive.open("d1")).unwrap();
    let session = docs.open_document_uri_for_test(&uri, None).unwrap();
    assert!(session.writable && !session.ephemeral);
    assert_eq!(session.name, "메모.md");
    let edited = phone.root.path().join("edited.md");
    fs::write(&edited, b"two").unwrap();
    docs.save_file_from_path(&session.session_id, &edited, None).unwrap();
    for _ in 0..400 {
        if phone.server.bytes("d1").unwrap() == b"two" {
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(phone.server.bytes("d1").unwrap(), b"two");

    let row = docs.list_recent_docs().unwrap().remove(0);
    assert_eq!(docs.open_recent_doc(&row.id).unwrap().doc_key, session.doc_key);
    // the phone's lists cannot rename or delete what lies in Drive
    assert!(bridge.delete_document(&uri).is_err() && bridge.rename_document(&uri, "b.md").is_err());
    assert_eq!(phone.server.bytes("d1").unwrap(), b"two");
    bridge.share_files(&[uri]).unwrap();
    assert_eq!(platform.last_shared_files().len(), 1);
}

#[test]
fn the_ai_reads_a_picked_file_and_leaves_nothing_behind() {
    let phone = Phone::connected();
    phone.server.put("a", "a.md", "text/markdown", "# 제목\n본문".as_bytes());
    let read = phone.read("a").unwrap();
    assert!(read.text.unwrap().contains("본문"));
    phone.server.put("h", "h.md", "text/markdown", br#"<span class="redact-span" data-redaction="">1</span>"#);
    assert_eq!(phone.read("h").unwrap_err(), ReadRefusal::Hidden);
    assert_eq!(fs::read_dir(phone.root.path().join("cache/ieum-tmp/drive")).unwrap().count(), 0);

    phone.server.put("p", "p.pdf", "application/pdf", b"%PDF-1.7");
    let pdf = phone.read("p").unwrap();
    assert!(pdf.text.is_none());
    let token = pdf.pdf.unwrap();
    assert_eq!(phone.drive.take_pdf(&token).unwrap(), b"%PDF-1.7");
    assert!(phone.drive.take_pdf(&token).is_err() && phone.drive.take_pdf("../a").is_err());

    phone.drive.set_ai_access(false).unwrap();
    assert!(phone.read("a").is_err() && block_on(phone.drive.ai_search("a", 5)).is_err());
}

#[test]
fn the_ai_reads_a_word_file() {
    let phone = Phone::connected();
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    zip.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
    let ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    let body = format!(r#"<w:document xmlns:w="{ns}"><w:body><w:p><w:r><w:t>회의 결과</w:t></w:r></w:p></w:body></w:document>"#);
    zip.write_all(body.as_bytes()).unwrap();
    let bytes = zip.finish().unwrap().into_inner();
    phone.server.put("g", "회의록", "application/vnd.google-apps.document", &bytes);
    assert_eq!(phone.read("g").unwrap().text.as_deref(), Some("회의 결과"));
}

#[test]
fn the_phone_app_signs_in_by_the_browser_on_ios() {
    let root = tempfile::tempdir().unwrap();
    let server = Server::start();
    let google = Arc::new(HostAuthBridge::default());
    let client = DriveClient::Browser { client_id: "1-a.apps.googleusercontent.com".into() };
    let make = || {
        let vault = SealedVault::new(root.path().into(), google.clone());
        DriveAuth::new(client.clone(), google.clone(), vault, reqwest::Client::new())
            .with_token_url(format!("{}/token", server.origin))
    };
    let vault = SealedVault::new(root.path().into(), google.clone());
    vault.write_sealed("google-drive", &serde_json::json!({ "refresh_token": "r1" })).unwrap();
    server.cloud.lock().unwrap().token_answers = vec![
        (503, String::new()),
        (200, r#"{"access_token":"t9","expires_in":3600}"#.into()),
        (400, r#"{"error":"invalid_grant"}"#.into()),
    ];
    let auth = make();
    assert_eq!(block_on(auth.token(None)), Err(auth::TokenError::Network));
    assert_eq!(block_on(auth.token(None)).as_deref(), Ok("t9"));
    assert_eq!(block_on(auth.token(None)).as_deref(), Ok("t9"), "kept while it lasts");
    let sent = server.cloud.lock().unwrap().calls.join("\n");
    assert!(sent.contains("refresh_token=r1") && !sent.contains("client_secret"));
    block_on(auth.rejected("t9"));
    assert_eq!(block_on(auth.token(None)), Err(auth::TokenError::Ended));
    // the sealed file holds nothing readable
    let sealed = fs::read(root.path().join("secrets/google-drive.sealed")).unwrap();
    assert!(!sealed.windows(2).any(|w| w == b"r1"));
    block_on(auth.forget()).unwrap();
    assert_eq!(block_on(make().token(None)), Err(auth::TokenError::Ended));
}
