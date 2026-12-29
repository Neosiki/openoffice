//! A recovery copy that is a document and a log of its edits (`storage/recovery.rs`): the last whole
//! state is always there, the document is the one the page has, and nothing is left of either once
//! the document is saved or was locked.

use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use ieumoffice_mobile_lib::error::{MobileErrorCode, MobileResult};
use ieumoffice_mobile_lib::storage::{
    MobileDocFormat, MobileFileService, RecoveryDocument, RecoveryState, StagedParts,
};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};

const URI: &str = "content://docs/book.pdf";
const DOCUMENT: &[u8] = b"%PDF-1.7\nTHE BOOK\n%%EOF\n";
const SAVED: &[u8] = b"%PDF-1.7\nTHE BOOK WITH A LINE\n%%EOF\n";
const LOCKED: &[u8] = b"%PDF-1.7\ntrailer\n<< /Encrypt 5 0 R /Root 1 0 R >>\n%%EOF\n";

struct Env {
    _tmp: tempfile::TempDir,
    bridge: Arc<HostFileBridge>,
    files: Arc<MobileFileService>,
    data: PathBuf,
    parts: PathBuf,
}

fn env() -> Env {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    let cache = tmp.path().join("cache");
    bridge.set_cache_dir(&cache);
    let data = tmp.path().join("data");
    let files = Arc::new(MobileFileService::new(data.clone(), bridge.clone()).unwrap());
    let parts = cache.join("ieum-tmp/parts");
    Env { _tmp: tmp, bridge, files, data, parts }
}

fn state() -> Option<RecoveryState> {
    Some(RecoveryState { format: MobileDocFormat::Pdf, title: "book.pdf".into() })
}

impl Env {
    /// Opens the document and gives its bytes to the page. Returns the sessionId and the docKey.
    fn open(&self, bytes: &[u8]) -> (String, String) {
        self.bridge.set_next_pick_open(MockPickedDoc {
            uri: URI.into(),
            name: "book.pdf".into(),
            bytes: bytes.to_vec(),
            writable: true,
            ephemeral: false,
        });
        let session = self.files.pick_open_file(&["pdf".into()]).unwrap();
        self.files.commit_session(&session.session_id);
        self.files.read_pdf_bytes(&session.session_id).unwrap();
        (session.session_id, session.doc_key)
    }

    fn begin(&self, doc_key: &str) -> String {
        self.files
            .recovery_begin(doc_key, RecoveryDocument::Bytes(DOCUMENT))
            .unwrap()
    }

    fn append(&self, key: &str, copy: &str, at: u64, bytes: &[u8], whole: bool) -> MobileResult<u64> {
        let state = state().filter(|_| whole);
        self.files
            .recovery_append(key, copy, at, &B64.encode(bytes), state.as_ref())
    }

    fn staged_count(&self) -> usize {
        fs::read_dir(&self.parts).map_or(0, |dir| dir.count())
    }

    /// The names in the recovery folder.
    fn kept(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(self.data.join("recovery")).map_or(vec![], |dir| {
            dir.map(|file| file.unwrap().file_name().into_string().unwrap())
                .collect()
        });
        names.sort();
        names
    }

    fn copy_error(&self, session: &str) -> String {
        let err = self.files.parts_copy_document(session).unwrap_err();
        assert_eq!(self.staged_count(), 0, "nothing is left of it");
        err.message_key
    }
}

#[test]
fn the_document_is_written_once_and_the_log_grows() {
    let e = env();
    let (session, key) = e.open(DOCUMENT);
    let parts = e.files.parts_copy_document(&session).unwrap();
    assert_eq!(parts.bytes, DOCUMENT.len() as u64);
    let path = e.files.parts_path(&parts).unwrap();
    let copy = e
        .files
        .recovery_begin(&key, RecoveryDocument::File(&path))
        .unwrap();
    assert_eq!(e.staged_count(), 0, "it was moved, not copied");
    assert!(e.files.recovery_list().unwrap().is_empty(), "no state yet");
    assert!(e.files.recovery_read_document(&key).is_err());

    assert_eq!(e.append(&key, &copy, 0, b"one ", false).unwrap(), 4);
    assert!(e.files.recovery_list().unwrap().is_empty(), "half a state");
    assert_eq!(e.append(&key, &copy, 4, b"state", true).unwrap(), 9);
    assert_eq!(e.append(&key, &copy, 9, b" and more", true).unwrap(), 18);

    let listed = e.files.recovery_list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].title, "book.pdf");
    assert_eq!(listed[0].size_bytes, DOCUMENT.len() + 18);
    let json = serde_json::to_value(&listed[0]).unwrap();
    assert_eq!(json["edits"]["copyId"], copy);
    assert_eq!(json["edits"]["documentBytes"], DOCUMENT.len());
    assert_eq!(e.files.recovery_read_document(&key).unwrap(), DOCUMENT);
    assert_eq!(e.files.recovery_read_edits(&key).unwrap(), b"one state and more");
    assert!(e.files.recovery_read(&key).is_err(), "it is no whole document");

    // the same after the app ended
    let again = MobileFileService::new(e.data.clone(), e.bridge.clone()).unwrap();
    assert_eq!(again.recovery_list().unwrap(), listed);
    assert_eq!(again.recovery_read_document(&key).unwrap(), DOCUMENT);
}

#[test]
fn what_was_cut_short_is_written_over() {
    let e = env();
    let (_, key) = e.open(DOCUMENT);
    let copy = e.begin(&key);
    e.append(&key, &copy, 0, b"whole", true).unwrap();
    e.append(&key, &copy, 5, b" a long piece that the rest never followed", false)
        .unwrap();
    assert!(
        e.files.recovery_read_edits(&key).unwrap().starts_with(b"whole"),
        "the state before it is there"
    );
    assert_eq!(e.append(&key, &copy, 5, b" again", true).unwrap(), 11);
    assert_eq!(e.files.recovery_read_edits(&key).unwrap(), b"whole again");
    assert_eq!(
        e.files.recovery_list().unwrap()[0].size_bytes,
        DOCUMENT.len() + 11
    );
}

#[test]
fn a_piece_after_a_gap_is_refused() {
    let e = env();
    let (_, key) = e.open(DOCUMENT);
    let copy = e.begin(&key);
    e.append(&key, &copy, 0, b"abc", true).unwrap();
    let err = e.append(&key, &copy, 4, b"x", true).unwrap_err();
    assert_eq!(err.message_key, "mobile.recovery.outOfOrder");
    assert_eq!(e.files.recovery_read_edits(&key).unwrap(), b"abc");
}

#[test]
fn a_copy_that_is_gone_is_told_apart() {
    let e = env();
    let (session, key) = e.open(DOCUMENT);
    let unknown = |copy: &str| {
        let err = e.append(&key, copy, 0, b"x", true).unwrap_err();
        assert_eq!(err.message_key, "mobile.recovery.unknownCopy");
        assert!(e.kept().is_empty(), "nothing comes back: {:?}", e.kept());
    };
    unknown("");
    unknown("../../other");
    unknown("0e3b1c62-6c57-4d3c-9d1b-0f3f7f0a7d11");
    let copy = e.begin(&key);
    e.append(&key, &copy, 0, b"x", true).unwrap();
    e.files.recovery_discard(&key).unwrap();
    unknown(&copy);
    let copy = e.begin(&key);
    e.append(&key, &copy, 0, b"x", true).unwrap();
    e.files
        .save_file_bytes(&session, &B64.encode(SAVED), None)
        .unwrap();
    unknown(&copy);
    assert!(e.files.recovery_read_document(&key).is_err());
    assert!(e.files.recovery_read_edits(&key).is_err());
}

#[test]
fn the_copy_before_stays_until_the_first_state_is_whole() {
    let e = env();
    let (_, key) = e.open(DOCUMENT);
    // as the versions up to 1.0.8 wrote it
    e.files
        .recovery_write(&key, MobileDocFormat::Pdf, "book.pdf", &B64.encode(SAVED))
        .unwrap();
    let whole = |e: &Env| B64.decode(e.files.recovery_read(&key).unwrap()).unwrap();
    let first = e.begin(&key);
    e.append(&key, &first, 0, b"half", false).unwrap();
    assert_eq!(whole(&e), SAVED);
    assert_eq!(e.files.recovery_list().unwrap()[0].edits, None);
    e.append(&key, &first, 4, b" and half", true).unwrap();
    assert!(!e.kept().contains(&format!("{key}.bin")));

    // and the same with the next that begins
    let second = e.begin(&key);
    e.append(&key, &second, 0, b"new", false).unwrap();
    assert_eq!(e.files.recovery_read_edits(&key).unwrap(), b"half and half");
    // one that the page gave up before a state does not stay beside them
    let third = e.begin(&key);
    assert_eq!(e.kept().len(), 5, "{:?}", e.kept());
    e.append(&key, &third, 0, b"newest", true).unwrap();
    assert_eq!(e.files.recovery_read_edits(&key).unwrap(), b"newest");
    assert_eq!(
        e.kept(),
        [
            format!("{key}.{third}.base"),
            format!("{key}.{third}.edits"),
            format!("{key}.meta.json"),
        ]
    );
}

#[test]
fn a_whole_copy_takes_the_place_of_a_document_and_its_log() {
    let e = env();
    let copy = e.begin("a");
    e.append("a", &copy, 0, b"x", true).unwrap();
    let other = e.begin("b");
    e.append("b", &other, 0, b"y", true).unwrap();
    e.files
        .recovery_write("a", MobileDocFormat::Md, "a.md", &B64.encode(b"text"))
        .unwrap();
    assert_eq!(e.files.recovery_read("a").unwrap(), B64.encode(b"text"));
    let of_a: Vec<_> = e.kept().into_iter().filter(|name| name.starts_with("a.")).collect();
    assert_eq!(of_a, ["a.bin", "a.meta.json"]);
    assert_eq!(e.files.recovery_read_edits("b").unwrap(), b"y");
}

#[test]
fn nothing_is_kept_of_a_locked_document() {
    let e = env();
    let (session, key) = e.open(LOCKED);
    assert_eq!(e.copy_error(&session), "mobile.recovery.protected");
    let err = e
        .files
        .recovery_begin(&key, RecoveryDocument::Bytes(LOCKED))
        .unwrap_err();
    assert_eq!(err.code, MobileErrorCode::PasswordProtected);
    assert!(e.kept().is_empty());

    // nor of one that is saved with a password while it is open
    let e = env();
    let (session, key) = e.open(DOCUMENT);
    e.files
        .save_file_bytes(&session, &B64.encode(LOCKED), None)
        .unwrap();
    assert_eq!(e.copy_error(&session), "mobile.recovery.protected");
    assert!(e.files.recovery_begin(&key, RecoveryDocument::Bytes(LOCKED)).is_err());

    // nor under another name
    let e = env();
    let (session, _) = e.open(LOCKED);
    e.bridge.set_next_save_as_uri("content://docs/copy.pdf");
    let copy = e
        .files
        .save_as_file_bytes(Some(&session), "copy.pdf", MobileDocFormat::Pdf, &B64.encode(LOCKED), None)
        .unwrap();
    assert_eq!(e.copy_error(&copy.session_id), "mobile.recovery.protected");
    let err = e.append(&copy.doc_key, "", 0, b"x", true).unwrap_err();
    assert_eq!(err.message_key, "mobile.recovery.protected");
}

#[test]
fn a_file_that_somebody_else_changed_is_not_copied() {
    let e = env();
    let (session, _) = e.open(DOCUMENT);
    let mut other = DOCUMENT.to_vec();
    other[12] ^= 1;
    e.bridge.change_document(URI, &other);
    assert_eq!(e.copy_error(&session), "mobile.parts.documentChanged");
    e.bridge.change_document(URI, DOCUMENT);
    assert!(e.files.parts_copy_document(&session).is_ok());
}

#[test]
fn a_document_the_page_never_had_is_not_copied() {
    let e = env();
    e.bridge.set_next_pick_open(MockPickedDoc {
        uri: URI.into(),
        name: "book.pdf".into(),
        bytes: DOCUMENT.to_vec(),
        writable: true,
        ephemeral: false,
    });
    let unread = e.files.pick_open_file(&["pdf".into()]).unwrap();
    assert_eq!(e.copy_error(&unread.session_id), "mobile.parts.documentChanged");
    assert_eq!(e.copy_error("nobody"), "mobile.session.notFound");

    let e = env();
    let untitled = e.files.create_untitled_session(MobileDocFormat::Pdf).unwrap();
    e.files.read_pdf_bytes(&untitled.session_id).unwrap();
    assert_eq!(e.copy_error(&untitled.session_id), "mobile.parts.documentChanged");

    let e = env();
    let text = e.files.create_untitled_session(MobileDocFormat::Md).unwrap();
    assert_eq!(e.copy_error(&text.session_id), "mobile.pdf.notPdf");
}

#[test]
fn after_a_save_the_page_has_what_was_saved() {
    let e = env();
    let (session, _) = e.open(DOCUMENT);
    let read = |parts: StagedParts| fs::read(e.files.parts_path(&parts).unwrap()).unwrap();
    e.files
        .save_file_bytes(&session, &B64.encode(SAVED), None)
        .unwrap();
    assert_eq!(read(e.files.parts_copy_document(&session).unwrap()), SAVED);

    let staged = |bytes: &[u8]| {
        let id = e.files.parts_begin().unwrap();
        let bytes = e.files.parts_append(&id, 0, &B64.encode(bytes)).unwrap();
        e.files.parts_path(&StagedParts { id, bytes }).unwrap()
    };
    e.files
        .save_file_from_path(&session, &staged(DOCUMENT), None)
        .unwrap();
    assert_eq!(read(e.files.parts_copy_document(&session).unwrap()), DOCUMENT);

    // the new session of a document that was saved under another name
    e.bridge.set_next_save_as_uri("content://docs/two.pdf");
    let two = e
        .files
        .save_as_file_from_path(Some(&session), "two.pdf", MobileDocFormat::Pdf, &staged(SAVED), None)
        .unwrap();
    assert_eq!(read(e.files.parts_copy_document(&two.session_id).unwrap()), SAVED);
    e.bridge.set_next_save_as_uri("content://docs/three.pdf");
    let three = e
        .files
        .save_as_file_bytes(
            Some(&two.session_id),
            "three.pdf",
            MobileDocFormat::Pdf,
            &B64.encode(DOCUMENT),
            None,
        )
        .unwrap();
    assert_eq!(read(e.files.parts_copy_document(&three.session_id).unwrap()), DOCUMENT);
}

#[test]
fn a_save_that_ends_while_the_file_is_copied_makes_the_copy_useless() {
    let e = env();
    let (session, _) = e.open(DOCUMENT);
    e.bridge.stall(URI, true);
    let copying = {
        let (files, session) = (e.files.clone(), session.clone());
        std::thread::spawn(move || files.parts_copy_document(&session))
    };
    while e.staged_count() == 0 {
        std::thread::yield_now();
    }
    e.files
        .save_file_bytes(&session, &B64.encode(SAVED), None)
        .unwrap();
    // the file is what the copy was begun for, as when it was read before the save wrote
    e.bridge.change_document(URI, DOCUMENT);
    e.bridge.stall(URI, false);
    let err = copying.join().unwrap().unwrap_err();
    assert_eq!(err.message_key, "mobile.parts.documentChanged");
    assert_eq!(e.staged_count(), 0);
}
