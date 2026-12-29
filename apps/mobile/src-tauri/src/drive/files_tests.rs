use super::*;
use crate::drive::auth::{DriveAuth, DriveClient};
use crate::drive::test_server::Server;
use crate::secrets::SealedVault;
use std::time::Instant;
use tauri::async_runtime::block_on;
use tauri_plugin_ieum_mobile::auth::{DriveAuthGrant, HostAuthBridge};

const DOC: &str = "application/vnd.google-apps.document";

struct Phone {
    root: tempfile::TempDir,
    server: Server,
    files: Arc<DriveFiles>,
}

fn api_of(server: &Server, root: &Path) -> Arc<DriveApi> {
    let bridge = Arc::new(HostAuthBridge::default());
    for _ in 0..20 {
        bridge.answer_drive(Ok(DriveAuthGrant { access_token: "t".into(), ..DriveAuthGrant::default() }));
    }
    let http = reqwest::Client::new();
    let vault = SealedVault::new(root.to_path_buf(), bridge.clone());
    let auth = Arc::new(DriveAuth::new(DriveClient::Play, bridge, vault, http.clone()));
    Arc::new(DriveApi::new(auth, http).at(&server.origin))
}

impl Phone {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let server = Server::start();
        let files = Self::files_of(&server, root.path());
        Self { root, server, files }
    }

    fn files_of(server: &Server, root: &Path) -> Arc<DriveFiles> {
        let api = api_of(server, root);
        let files = DriveFiles::with_settle(root, api, Box::new(|| {}), Duration::from_millis(20));
        files.allow(true);
        files
    }

    fn open(&self, id: &str) -> DriveResult<String> {
        block_on(self.files.open(id))
    }

    fn save(&self, id: &str, bytes: &[u8]) {
        self.files.write(id, |to| fs::write(to, bytes)).unwrap();
    }

    fn here(&self, id: &str) -> Vec<u8> {
        fs::read(self.files.local_path(id).unwrap()).unwrap()
    }

    fn copy(&self, id: &str) -> DriveCopy {
        self.files.live().copies[id].clone()
    }

    fn question(&self) -> DriveQuestion {
        until(|| self.files.questions().into_iter().next())
    }
}

fn until<T>(mut look: impl FnMut() -> Option<T>) -> T {
    let start = Instant::now();
    loop {
        if let Some(found) = look() {
            return found;
        }
        assert!(start.elapsed() < Duration::from_secs(10), "waited in vain");
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn wait(look: impl Fn() -> bool) {
    until(|| look().then_some(()));
}

#[test]
fn a_save_goes_back_to_the_same_drive_file() {
    let phone = Phone::new();
    phone.server.put("a1", "계획.md", "text/markdown", b"one");
    assert_eq!(phone.open("a1").unwrap(), "a1");
    assert_eq!(phone.here("a1"), b"one");
    phone.save("a1", b"two");
    assert_eq!(phone.here("a1"), b"two");
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"two");
    // and once more: Drive now holds what this phone sent, which is no change of someone else's
    phone.save("a1", b"three");
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"three");
    assert!(phone.files.questions().is_empty());
}

#[test]
fn saving_the_same_contents_uploads_nothing() {
    let phone = Phone::new();
    phone.server.put("a1", "a.md", "text/markdown", b"one");
    phone.open("a1").unwrap();
    phone.save("a1", b"one");
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.calls("/upload/"), 0);
}

#[test]
fn a_file_changed_in_drive_is_not_overwritten_without_asking() {
    let phone = Phone::new();
    phone.server.put("a1", "a.md", "text/markdown", b"one");
    phone.open("a1").unwrap();
    phone.server.put("a1", "a.md", "text/markdown", b"theirs");
    phone.save("a1", b"mine");
    let asked = phone.question();
    assert_eq!((asked.kind, asked.name.as_str()), (QuestionKind::Changed, "a.md"));
    assert_eq!(phone.server.bytes("a1").unwrap(), b"theirs");
    phone.files.answer(asked.id, DriveAnswer::Copy("사본".into()));
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"theirs");
    assert_eq!(phone.server.named("a 사본.md").unwrap().bytes, b"mine");
    // opened from Drive again, it is the original
    phone.open("a1").unwrap();
    assert_eq!(phone.here("a1"), b"theirs");
    phone.save("a1", b"again");
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"again");
}

#[test]
fn overwrite_keep_and_later_do_what_they_say() {
    let phone = Phone::new();
    for id in ["over", "keep", "later"] {
        phone.server.put(id, "a.md", "text/markdown", b"one");
        phone.open(id).unwrap();
        phone.server.put(id, "a.md", "text/markdown", b"theirs");
    }
    phone.save("over", b"mine");
    phone.files.answer(phone.question().id, DriveAnswer::Overwrite);
    wait(|| !phone.copy("over").dirty);
    assert_eq!(phone.server.bytes("over").unwrap(), b"mine");

    phone.save("keep", b"mine");
    phone.files.answer(phone.question().id, DriveAnswer::Keep);
    wait(|| phone.copy("keep").detached);
    phone.save("keep", b"mine 2");
    phone.open("keep").unwrap();
    assert_eq!(phone.here("keep"), b"mine 2");

    phone.save("later", b"mine");
    phone.files.answer(phone.question().id, DriveAnswer::Later);
    wait(|| phone.files.live().held.contains("later"));
    phone.files.wake();
    std::thread::sleep(Duration::from_millis(100));
    assert!(phone.files.questions().is_empty());
    phone.save("later", b"mine 2");
    phone.question();
    assert_eq!(phone.server.bytes("keep").unwrap(), b"theirs");
    assert_eq!(phone.server.bytes("later").unwrap(), b"theirs");
}

#[test]
fn a_read_only_or_missing_file_is_never_overwritten() {
    let phone = Phone::new();
    phone.server.put("ro", "a.md", "text/markdown", b"one");
    phone.server.cloud.lock().unwrap().files.get_mut("ro").unwrap().read_only = true;
    phone.open("ro").unwrap();
    phone.save("ro", b"mine");
    let asked = phone.question();
    assert_eq!(asked.kind, QuestionKind::ReadOnly);
    phone.files.answer(asked.id, DriveAnswer::Overwrite);
    wait(|| phone.files.live().held.contains("ro"));
    assert_eq!(phone.server.bytes("ro").unwrap(), b"one");

    phone.server.put("gone", "b.md", "text/markdown", b"one");
    phone.open("gone").unwrap();
    phone.server.cloud.lock().unwrap().files.remove("gone");
    phone.save("gone", b"mine");
    assert_eq!(phone.question().kind, QuestionKind::Gone);
}

#[test]
fn a_google_document_is_saved_to_one_office_file() {
    let phone = Phone::new();
    phone.server.put("g1", "회의록", DOC, b"PK export");
    phone.open("g1").unwrap();
    assert!(phone.files.local_path("g1").unwrap().ends_with("회의록.docx"));
    phone.save("g1", b"PK edited");
    wait(|| !phone.copy("g1").dirty);
    assert_eq!(phone.server.bytes("g1").unwrap(), b"PK export");
    assert_eq!(phone.server.named("회의록.docx").unwrap().bytes, b"PK edited");
    let told = phone.files.take_notices();
    assert!(matches!(&told[..], [DriveNotice::SavedOfficeCopy { copy_name, .. }] if copy_name == "회의록.docx"));
    // the next opening and save go on in that file
    phone.open("g1").unwrap();
    assert_eq!(phone.here("g1"), b"PK edited");
    phone.save("g1", b"PK more");
    wait(|| !phone.copy("g1").dirty);
    assert_eq!(phone.server.named("회의록.docx").unwrap().bytes, b"PK more");
    assert_eq!(phone.server.cloud.lock().unwrap().files.len(), 2);
}

#[test]
fn opening_again_takes_the_newer_contents_but_never_drops_a_save() {
    let phone = Phone::new();
    phone.server.put("a1", "a.md", "text/markdown", b"one");
    phone.open("a1").unwrap();
    phone.open("a1").unwrap();
    assert_eq!(phone.server.calls("GET /drive/v3/files/a1"), 3, "unchanged: not fetched again");
    phone.server.put("a1", "새 이름.md", "text/markdown", b"two");
    phone.files.live().copies.get_mut("a1").unwrap().opened_at = 0;
    assert_eq!(phone.files.reopen("a1").as_deref(), Some("새 이름.md"));
    assert_eq!(phone.here("a1"), b"two");

    phone.files.allow(false);
    phone.save("a1", b"offline");
    std::thread::sleep(Duration::from_millis(100));
    phone.files.live().copies.get_mut("a1").unwrap().opened_at = 0;
    assert!(phone.files.reopen("a1").is_some());
    assert_eq!(phone.here("a1"), b"offline");
    assert_eq!(phone.files.unsent().0.len(), 1);
    phone.files.allow(true);
    phone.files.wake();
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"offline");
}

#[test]
fn a_save_left_by_the_last_run_goes_up_in_the_next() {
    let phone = Phone::new();
    phone.server.put("a1", "a.md", "text/markdown", b"one");
    phone.open("a1").unwrap();
    phone.files.allow(false);
    phone.save("a1", b"left");
    let half = phone.root.path().join("files/a1").join(format!("{TEMP_MARK}part-9"));
    fs::write(&half, b"x").unwrap();
    let next = Phone::files_of(&phone.server, phone.root.path());
    assert!(!half.exists());
    next.wake();
    wait(|| !next.live().copies["a1"].dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"left");
}

#[test]
fn clearing_and_pruning_keep_what_drive_has_not_got() {
    let phone = Phone::new();
    for id in ["clean", "open", "waits"] {
        phone.server.put(id, "a.md", "text/markdown", b"one");
        phone.open(id).unwrap();
    }
    phone.files.allow(false);
    phone.save("waits", b"mine");
    phone.files.clear(Some("open"));
    let left: Vec<String> = phone.files.live().copies.keys().cloned().collect();
    assert_eq!(left, ["open", "waits"]);
    assert!(!phone.root.path().join("files/clean").exists());
    // a copy that was cleared comes back from Drive
    assert_eq!(phone.files.reopen("clean"), None);
    phone.files.allow(true);
    assert_eq!(phone.files.reopen("clean").as_deref(), Some("a.md"));
}

#[test]
fn a_failed_upload_is_counted_and_a_stray_session_address_gets_nothing() {
    let phone = Phone::new();
    phone.server.put("a1", "a.md", "text/markdown", b"one");
    phone.open("a1").unwrap();
    phone.server.cloud.lock().unwrap().stray_session = true;
    phone.save("a1", b"two");
    wait(|| phone.files.live().failures.get("a1") == Some(&1));
    assert!(phone.copy("a1").dirty);
    phone.server.cloud.lock().unwrap().stray_session = false;
    phone.files.wake();
    wait(|| !phone.copy("a1").dirty);
    assert_eq!(phone.server.bytes("a1").unwrap(), b"two");
}

#[test]
fn names_and_ids_cannot_leave_the_folder() {
    let phone = Phone::new();
    phone.server.put("a1", "../../evil/x.md", "text/markdown", b"one");
    phone.open("a1").unwrap();
    assert!(phone.files.local_path("a1").unwrap().starts_with(phone.root.path().join("files/a1")));
    assert_eq!(phone.open("../a1"), Err(DriveErrorKind::NotFound));
    assert_eq!(drive_id_of("ieum-drive:../x"), None);
    assert_eq!(drive_id_of("ieum-drive:a1"), Some("a1"));
    assert!(phone.files.write("other", |_| Ok(())).is_err());
}

#[test]
fn an_unopenable_file_is_refused() {
    let phone = Phone::new();
    phone.server.put("z", "a.zip", "application/zip", b"PK");
    assert_eq!(phone.open("z"), Err(DriveErrorKind::Unsupported));
    phone.files.allow(false);
    assert_eq!(phone.open("z"), Err(DriveErrorKind::NotConnected));
}
