use super::folders::{Folders, Remove};
use super::notes::{Compared, Notes};
use crate::storage::{MobileDocFormat, MobileFileService};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use std::fs;
use std::path::Path;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::{HostFileBridge, MockPickedDoc};

struct Phone {
    dir: tempfile::TempDir,
    bridge: Arc<HostFileBridge>,
    service: Arc<MobileFileService>,
    notes: Notes,
    folders: Folders,
}

impl Phone {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let bridge = Arc::new(HostFileBridge::new());
        bridge.set_cache_dir(dir.path().join("cache"));
        let service =
            Arc::new(MobileFileService::new(dir.path().join("data"), bridge.clone()).unwrap());
        let data = dir.path().join("data");
        Self {
            notes: Notes::new(&data, service.clone()),
            folders: Folders::new(&data.join("voice")),
            dir,
            bridge,
            service,
        }
    }

    fn path(&self, file: &str) -> std::path::PathBuf {
        self.dir.path().join("data").join(file)
    }

    /// A recording that has ended.
    fn recorded(&self, name: &str) {
        self.folders
            .write(name, "note.json", r#"{"id":"n","kind":"recording"}"#)
            .unwrap();
        let dir = self.path(&format!("voice/sessions/{name}"));
        fs::create_dir_all(dir.join("audio")).unwrap();
        fs::write(dir.join("audio/0001.opus"), b"sound").unwrap();
        fs::write(dir.join("session.json"), r#"{"state":"finished","durationMs":3000}"#).unwrap();
        fs::write(dir.join("recorder.lock"), b"").unwrap();
        fs::write(dir.join("heard.json"), "\n{}\n").unwrap();
    }

    fn opened(&self, bytes: &[u8]) -> crate::storage::MobileDocSession {
        self.bridge.set_next_pick_open(MockPickedDoc {
            uri: "content://docs/회의.voicenote".into(),
            name: "회의.voicenote".into(),
            bytes: bytes.to_vec(),
            writable: true,
            ephemeral: false,
        });
        self.service.pick_open_file(&["voicenote".into()]).unwrap()
    }
}

fn has(path: &Path, file: &str) -> bool {
    path.join(file).exists()
}

#[test]
fn a_folder_tells_what_it_holds_and_goes_only_when_nobody_holds_it() {
    let phone = Phone::new();
    assert_eq!(phone.folders.list().unwrap(), []);
    phone.recorded("a");
    let [a] = &phone.folders.list().unwrap()[..] else {
        panic!("one folder");
    };
    assert_eq!((a.name.as_str(), a.sound_bytes, a.finished_ms), ("a", 5, Some(3000)));
    assert!(a.created_ms > 1_700_000_000_000);
    assert!(a.note.as_ref().unwrap().contains("recording"));

    let dir = phone.path("voice/sessions/a");
    let recorder = fs::File::open(dir.join("recorder.lock")).unwrap();
    recorder.lock().unwrap();
    for what in [Remove::Folder, Remove::Sound] {
        let refused = phone.folders.remove("a", what).unwrap_err();
        assert_eq!(refused.message_key, "mobile.voice.inUse");
    }
    phone.folders.remove("a", Remove::Text).unwrap();
    assert!(has(&dir, "audio/0001.opus") && has(&dir, "note.json"));
    drop(recorder);

    phone.folders.write("a", "draft.json", "{}").unwrap();
    phone.folders.remove("a", Remove::Draft).unwrap();
    assert!(!has(&dir, "draft.json"));
    phone.folders.remove("a", Remove::Sound).unwrap();
    assert!(!has(&dir, "audio") && !has(&dir, "session.json") && has(&dir, "heard.json"));
    phone.folders.remove("a", Remove::Text).unwrap();
    assert!(!dir.exists());
    phone.folders.remove("a", Remove::Folder).unwrap();
}

#[test]
fn nothing_outside_of_the_folders_can_be_named() {
    let phone = Phone::new();
    for name in ["", "..", "a/../b", "C:", "a.b"] {
        assert!(phone.folders.write(name, "note.json", "{}").is_err(), "{name}");
        assert!(phone.folders.remove(name, Remove::Folder).is_err(), "{name}");
    }
    for file in ["session.json", "heard.json", "../note.json", "audio/0001.opus"] {
        assert!(phone.folders.write("a", file, "{}").is_err(), "{file}");
    }
    for file in [
        "voice/places.json",
        "voice/sessions/a/note.json",
        "voice/sessions/../audio/x",
        "../x",
        "voice/open/../places.json",
        "voice/open/a:b",
    ] {
        assert!(phone.notes.bytes(file, 0, 1).is_err(), "{file}");
    }
}

#[test]
fn a_deletion_that_was_cut_short_is_finished() {
    let phone = Phone::new();
    for (name, note) in [
        ("gone", r#"{"gone":true,"kind":"recording"}"#),
        ("text", r#"{"kind":"transcribe"}"#),
        ("kept", r#"{"kind":"recording"}"#),
    ] {
        phone.recorded(name);
        phone.folders.write(name, "note.json", note).unwrap();
    }
    phone.folders.tidy();
    let mut left = phone.folders.list().unwrap();
    left.sort_by(|a, b| a.name.cmp(&b.name));
    let left: Vec<_> = left.iter().map(|f| (f.name.as_str(), f.sound_bytes)).collect();
    assert_eq!(left, [("kept", 5), ("text", 0)]);
}

#[test]
fn a_note_is_read_from_a_copy_and_written_back_whole() {
    let phone = Phone::new();
    phone.recorded("a");
    let session = phone.opened(b"0123456789");
    let copy = phone.notes.open(&session.session_id).unwrap();
    assert_eq!((copy.key.as_str(), copy.size), (session.doc_key.as_str(), 10));
    assert_eq!(phone.notes.bytes(&copy.file, 2, 3).unwrap(), B64.encode(b"234"));
    assert!(phone.notes.bytes(&copy.file, 8, 3).is_err());
    let same = |file: &str| phone.notes.compare(&copy.key, file).unwrap();
    assert_eq!(same(&copy.file), Compared::Same);

    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"head ")).unwrap();
    let sound = "voice/sessions/a/audio/0001.opus";
    let crc = phone.notes.add_part(&build, sound, 0, 5).unwrap();
    assert_eq!(crc, phone.notes.checksum(sound, 0, 5).unwrap());
    phone.notes.add_part(&build, &copy.file, 7, 3).unwrap();
    // The old note stays when the new one does not get there.
    phone.bridge.corrupt_next_stream();
    assert!(phone.notes.write(&copy.key, &build).is_err());
    assert_eq!(same(&copy.file), Compared::Same);

    let written = phone.notes.write(&copy.key, &build).unwrap();
    let uri = "content://docs/회의.voicenote";
    assert_eq!(phone.bridge.read_stored_uri(uri).unwrap(), b"head sound789");
    assert_eq!((written.size, written.name.as_str()), (13, "회의.voicenote"));
    assert_eq!(same(&written.file), Compared::Same);
    assert_eq!(same(&copy.file), Compared::Changed);

    phone.notes.forget(std::slice::from_ref(&written.file));
    assert!(phone.notes.bytes(&written.file, 0, 1).is_ok());
    assert!(phone.notes.bytes(&copy.file, 0, 1).is_err());
    assert_eq!(phone.notes.names()[&copy.key], "회의.voicenote");
    assert!(phone.notes.exists(&copy.key) && !phone.notes.exists("other"));
    phone.bridge.revoke_uri(uri);
    assert!(!phone.notes.exists(&copy.key));
    assert_eq!(same(&written.file), Compared::Gone);
}

#[test]
fn a_new_note_goes_where_the_person_wants_it() {
    let phone = Phone::new();
    let untitled = phone
        .service
        .create_untitled_session(MobileDocFormat::Voicenote)
        .unwrap();
    phone.bridge.set_next_save_as_uri("content://docs/new.voicenote");
    let picked = phone.notes.pick("new.voicenote").unwrap().unwrap();
    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"note")).unwrap();
    phone.bridge.corrupt_next_stream();
    assert!(phone.notes.write(&picked.key, &build).is_err());
    phone.notes.write(&picked.key, &build).unwrap();
    let saved = phone
        .notes
        .saved_as(&untitled.session_id, &picked.key)
        .unwrap();
    assert_eq!(saved.doc_key, picked.key);
    assert_eq!(saved.format, MobileDocFormat::Voicenote);
    assert!(phone.notes.exists(&picked.key));
    // From now on it is written like any other.
    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"again")).unwrap();
    phone.notes.write(&picked.key, &build).unwrap();
    let there = phone.bridge.read_stored_uri("content://docs/new.voicenote");
    assert_eq!(there.unwrap(), b"again");
}

#[test]
fn a_copy_goes_to_another_app_under_the_name_of_the_note() {
    let phone = Phone::new();
    let build = phone.notes.build().unwrap();
    phone.notes.add(&build, &B64.encode(b"note")).unwrap();
    phone.notes.share(&build, "../회의.voicenote").unwrap();
    let (name, mime, bytes) = phone.bridge.last_shared_meta().unwrap();
    assert_eq!((name.as_str(), bytes.as_slice()), ("회의.voicenote", &b"note"[..]));
    assert_eq!(mime, MobileDocFormat::Voicenote.mime());
    assert!(phone.notes.share(&build, "회의.voicenote").is_err());
    // A document that was made of it is sent as what it is.
    for (name, mime) in [
        ("회의.hwpx", MobileDocFormat::Hwpx.mime()),
        ("회의.srt", "application/x-subrip"),
    ] {
        let build = phone.notes.build().unwrap();
        phone.notes.share(&build, name).unwrap();
        assert_eq!(phone.bridge.last_shared_meta().unwrap().1, mime);
    }
}
