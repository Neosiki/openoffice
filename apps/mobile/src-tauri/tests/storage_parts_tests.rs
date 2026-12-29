//! A large file that came from the WebView in pieces (`storage/parts.rs`) is written like one that
//! came with its command: the save, the save under another name, the shared copy and the recovery
//! copy, with the same refusals.

use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use ieumoffice_mobile_lib::storage::{MobileDocFormat, MobileFileService, StagedParts};
use std::path::PathBuf;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc, NativeFileBridge};

const URI: &str = "content://docs/book.pdf";
const ORIGINAL: &[u8] = b"%PDF-1.7\nORIGINAL\n";

struct Env {
    _tmp: tempfile::TempDir,
    bridge: Arc<HostFileBridge>,
    files: MobileFileService,
    data: PathBuf,
    parts: PathBuf,
}

fn env() -> Env {
    let tmp = tempfile::tempdir().unwrap();
    let bridge = Arc::new(HostFileBridge::new());
    let cache = tmp.path().join("cache");
    bridge.set_cache_dir(&cache);
    let data = tmp.path().join("data");
    let files = MobileFileService::new(data.clone(), bridge.clone()).unwrap();
    let parts = cache.join("ieum-tmp/parts");
    Env {
        _tmp: tmp,
        bridge,
        files,
        data,
        parts,
    }
}

impl Env {
    fn open(&self, writable: bool) -> (String, String) {
        self.bridge.set_next_pick_open(MockPickedDoc {
            uri: URI.into(),
            name: "book.pdf".into(),
            bytes: ORIGINAL.to_vec(),
            writable,
            ephemeral: false,
        });
        let session = self.files.pick_open_file(&["pdf".into()]).unwrap();
        self.files.commit_session(&session.session_id);
        (session.session_id, session.doc_key)
    }

    fn stage(&self, bytes: &[u8]) -> StagedParts {
        let id = self.files.parts_begin().unwrap();
        let mut offset = 0;
        for piece in bytes.chunks(300) {
            offset = self
                .files
                .parts_append(&id, offset, &B64.encode(piece))
                .unwrap();
        }
        StagedParts { id, bytes: offset }
    }

    fn staged_count(&self) -> usize {
        std::fs::read_dir(&self.parts).map_or(0, |dir| dir.count())
    }
}

fn edited() -> Vec<u8> {
    let mut bytes = b"%PDF-1.7\n".to_vec();
    bytes.extend((0..2_000u32).map(|i| (i * 7) as u8));
    bytes
}

#[test]
fn a_staged_file_is_saved_over_the_document() {
    let e = env();
    let (session, _) = e.open(true);
    let parts = e.stage(&edited());
    let src = e.files.parts_path(&parts).unwrap();
    e.files.save_file_from_path(&session, &src, None).unwrap();
    assert_eq!(e.bridge.read_stored_uri(URI).unwrap(), edited());
    e.files.parts_discard(&parts.id).unwrap();
    assert_eq!(e.staged_count(), 0);
}

#[test]
fn a_document_that_cannot_be_written_leaves_the_staged_file_for_a_new_one() {
    let e = env();
    let (session, _) = e.open(false);
    let parts = e.stage(&edited());
    let src = e.files.parts_path(&parts).unwrap();
    let err = e
        .files
        .save_file_from_path(&session, &src, None)
        .unwrap_err();
    assert_eq!(err.code, MobileErrorCode::ReadOnlyUri);
    e.bridge.set_next_save_as_uri("content://docs/copy.pdf");
    let copy = e
        .files
        .save_as_file_from_path_with_guard(
            Some(&session),
            "copy.pdf",
            MobileDocFormat::Pdf,
            &e.files.parts_path(&parts).unwrap(),
            None,
            false,
        )
        .unwrap();
    assert_ne!(copy.session_id, session);
    assert_eq!(
        e.bridge.read_stored_uri("content://docs/copy.pdf").unwrap(),
        edited()
    );
    assert_eq!(e.bridge.read_stored_uri(URI).unwrap(), ORIGINAL);
}

#[test]
fn a_file_picked_to_save_over_comes_back_when_the_write_breaks() {
    let e = env();
    let (session, _) = e.open(true);
    let other = "content://docs/other.pdf";
    e.bridge.set_next_pick_open(MockPickedDoc {
        uri: other.into(),
        name: "other.pdf".into(),
        bytes: b"%PDF-1.7\nSOMETHING ELSE\n".to_vec(),
        writable: true,
        ephemeral: false,
    });
    e.files.pick_open_file(&["pdf".into()]).unwrap();
    let parts = e.stage(&edited());
    let save_as = || {
        e.bridge.set_next_save_as_uri(other);
        e.files.save_as_file_from_path_with_guard(
            Some(&session),
            "other.pdf",
            MobileDocFormat::Pdf,
            &e.files.parts_path(&parts).unwrap(),
            None,
            false,
        )
    };
    e.bridge.fail_next_stream_after(700);
    save_as().unwrap_err();
    assert_eq!(
        e.bridge.read_stored_uri(other).unwrap(),
        b"%PDF-1.7\nSOMETHING ELSE\n"
    );
    save_as().unwrap();
    assert_eq!(e.bridge.read_stored_uri(other).unwrap(), edited());
}

#[test]
fn a_redacted_copy_is_not_written_over_the_original() {
    let e = env();
    let (session, _) = e.open(true);
    let parts = e.stage(&edited());
    e.bridge.set_next_save_as_uri(URI);
    let err = e
        .files
        .save_as_file_from_path_with_guard(
            Some(&session),
            "book-redacted.pdf",
            MobileDocFormat::Pdf,
            &e.files.parts_path(&parts).unwrap(),
            None,
            true,
        )
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.saveAs.sameAsOriginal");
    assert_eq!(e.bridge.read_stored_uri(URI).unwrap(), ORIGINAL);
}

#[test]
fn a_recovery_copy_is_moved_to_its_place_and_the_one_before_stays_until_then() {
    let e = env();
    let (_, doc_key) = e.open(true);
    let write = |bytes: &[u8]| {
        let parts = e.stage(bytes);
        let src = e.files.parts_path(&parts)?;
        e.files
            .recovery_write_from_path(&doc_key, MobileDocFormat::Pdf, "book.pdf", &src)
    };
    write(&edited()).unwrap();
    assert_eq!(
        B64.decode(e.files.recovery_read(&doc_key).unwrap())
            .unwrap(),
        edited()
    );
    assert_eq!(e.staged_count(), 0, "it was moved, not copied");
    let listed = e.files.recovery_list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].size_bytes, edited().len());

    // one that never became whole leaves the copy before it alone
    let id = e.files.parts_begin().unwrap();
    e.files.parts_append(&id, 0, &B64.encode(b"half")).unwrap();
    let err = e
        .files
        .parts_path(&StagedParts { id, bytes: 9 })
        .unwrap_err();
    assert_eq!(err.message_key, "mobile.parts.incomplete");
    assert_eq!(
        B64.decode(e.files.recovery_read(&doc_key).unwrap())
            .unwrap(),
        edited()
    );
}

#[test]
fn a_shared_copy_is_handed_over_whole() {
    let e = env();
    let (session, _) = e.open(true);
    let parts = e.stage(&edited());
    e.files
        .share_edited_from_path(&session, "book.pdf", &e.files.parts_path(&parts).unwrap())
        .unwrap();
    let (name, mime, bytes) = e.bridge.last_shared_meta().unwrap();
    assert_eq!(
        (name.as_str(), mime.as_str()),
        ("book.pdf", "application/pdf")
    );
    assert_eq!(bytes, edited());

    let parts = e.stage(&edited());
    let src = e.files.parts_path(&parts).unwrap();
    e.files
        .share_edited_from_path(&session, "3/4 test.pdf", &src)
        .unwrap();
    let shared = e.bridge.native_dirs().unwrap().share_temp_dir;
    let names: Vec<_> = std::fs::read_dir(shared)
        .unwrap()
        .flat_map(|dir| std::fs::read_dir(dir.unwrap().path()).unwrap())
        .map(|file| file.unwrap().file_name().into_string().unwrap())
        .collect();
    assert!(names.contains(&"3_4 test.pdf".to_string()), "{names:?}");
}

#[test]
fn what_an_ended_app_left_is_gone_at_the_next_start() {
    let e = env();
    e.stage(&edited());
    assert_eq!(e.staged_count(), 1);
    let _again = MobileFileService::new(e.data.clone(), e.bridge.clone()).unwrap();
    assert_eq!(e.staged_count(), 0);
}

#[test]
fn a_pdf_is_read_as_raw_bytes_like_as_text() {
    let e = env();
    let (session, _) = e.open(true);
    assert_eq!(e.files.read_pdf_bytes(&session).unwrap(), ORIGINAL);
    let text = e.files.read_file_bytes(&session).unwrap();
    assert_eq!(B64.decode(text.bytes_base64).unwrap(), ORIGINAL);
    assert!(e.files.read_pdf_bytes("nobody").is_err());
}
