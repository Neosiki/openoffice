//! OS-scanner pages that outlive the app.
//!
//! The document scanner runs in front of the app, which Android may stop meanwhile, and the
//! renderer that asked can be gone when the pages arrive. Each launch therefore writes into its
//! own folder under `<app_data>/scan-received/<sessionId>/`, which startup does not wipe:
//! - `launch.json`: where the pages belong
//! - `receiving`: the native side is copying pages; holds its process id
//! - `received`: the scanner is done, nothing more will be written
//!
//! `claim_received` moves folders nobody will ask for into drafts. A page keeps the same
//! source name however often that runs, so stopping at any point never adds one twice.
//!
//! Pages that cannot go into a draft (damaged, too large) do not hold up the others. They stay
//! in their folder as `<page>.unread` for `UNREAD_KEPT`, like the recovery copies of documents.

use super::draft_store::{AddedPages, ScanDraftStore, io_err, is_page_image_name, natural_cmp};
use super::{MobileScanState, validate_opaque_id};
use crate::error::MobileResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Folder under the app data directory holding scanner results on their way into a draft.
pub const SCAN_RECEIVED_DIR_NAME: &str = "scan-received";

const LAUNCH_FILE: &str = "launch.json";
const RECEIVING_FILE: &str = "receiving";
const RECEIVED_FILE: &str = "received";

/// How long a scanner that never answered may still deliver to a restarted app.
const LATE_RESULT_WINDOW: Duration = Duration::from_secs(24 * 60 * 60);

/// Name ending of a page no draft could take; it is not tried again.
const UNREAD_ENDING: &str = "unread";

/// How long such pages are kept, counted from the scan.
const UNREAD_KEPT: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// Pages that came into a draft after the app was closed while they were scanned, for the scan
/// home to tell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredPages {
    /// `None` when no page could be read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub draft_id: Option<String>,
    pub name: String,
    pub pages: usize,
    /// Pages no draft could take.
    pub unread: usize,
    /// They were on their way into a PDF ("scan into this PDF").
    pub from_insert: bool,
}

/// Where the pages of one scanner launch belong.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ReceiptTarget {
    pub draft_id: Option<String>,
    pub default_name: Option<String>,
    /// The pages go into the hidden draft of "scan into this PDF". When its screen is gone, that
    /// draft is on the scan home if it had pages; else these become one of their own.
    pub hidden: bool,
}

pub(in crate::commands::scan) fn open_receipt(
    dir: &Path,
    target: &ReceiptTarget,
) -> MobileResult<()> {
    fs::create_dir_all(dir).map_err(io_err)?;
    let json = serde_json::to_vec(target).map_err(io_err)?;
    fs::write(dir.join(LAUNCH_FILE), json).map_err(io_err)
}

pub(in crate::commands::scan) fn mark_received(dir: &Path) {
    let _ = fs::write(dir.join(RECEIVED_FILE), b"");
}

/// True when no process will write into this folder any more.
fn is_settled(dir: &Path, late_results: bool) -> bool {
    if dir.join(RECEIVED_FILE).exists() {
        return true;
    }
    if let Ok(pid) = fs::read_to_string(dir.join(RECEIVING_FILE)) {
        // Copied by this very process: wait for it. By a stopped one: keep what it finished.
        return pid.trim() != std::process::id().to_string();
    }
    if !late_results {
        return true;
    }
    older_than(dir, LATE_RESULT_WINDOW)
}

/// Whether the scan this folder belongs to was started longer ago than that.
fn older_than(dir: &Path, limit: Duration) -> bool {
    fs::metadata(dir.join(LAUNCH_FILE))
        .or_else(|_| fs::metadata(dir))
        .and_then(|m| m.modified())
        .is_ok_and(|at| {
            SystemTime::now()
                .duration_since(at)
                .is_ok_and(|age| age > limit)
        })
}

fn unread_name(page: &Path) -> PathBuf {
    let mut name = page.as_os_str().to_os_string();
    name.push(".");
    name.push(UNREAD_ENDING);
    PathBuf::from(name)
}

fn has_unread(dir: &Path) -> bool {
    fs::read_dir(dir).is_ok_and(|entries| {
        entries
            .flatten()
            .any(|e| e.path().extension().is_some_and(|x| x == UNREAD_ENDING))
    })
}

fn page_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.path().is_file())
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|name| is_page_image_name(name))
                .collect()
        })
        .unwrap_or_default();
    names.sort_by(|a, b| natural_cmp(a, b));
    names
}

impl ScanDraftStore {
    pub(in crate::commands::scan) fn note_recovered(&self, new: RecoveredPages) {
        let mut all = self.recovered.lock().unwrap_or_else(|p| p.into_inner());
        match all
            .iter_mut()
            .find(|old| new.draft_id.is_some() && old.draft_id == new.draft_id)
        {
            Some(old) => {
                old.pages += new.pages;
                old.unread += new.unread;
                old.from_insert |= new.from_insert;
            }
            None => all.push(new),
        }
    }

    /// What came back and was not handed over yet.
    pub fn take_recovered(&self) -> Vec<RecoveredPages> {
        std::mem::take(&mut *self.recovered.lock().unwrap_or_else(|p| p.into_inner()))
    }

    /// Moves scanner results whose app process or renderer is gone into drafts. Returns how many
    /// pages were added. What cannot be added now (no space, its draft is open) stays for later.
    pub fn claim_received(&self, state: &MobileScanState) -> usize {
        let Some(root) = state.received_root() else {
            return 0;
        };
        let _one_at_a_time = state.claim_guard();
        let Ok(entries) = fs::read_dir(root) else {
            return 0;
        };
        let mut added = 0;
        for entry in entries.flatten() {
            let dir = entry.path();
            let Some(id) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if !dir.is_dir()
                || validate_opaque_id(&id, "sessionId").is_err()
                || state.is_awaited(&id)
                || !is_settled(&dir, state.late_results())
            {
                continue;
            }
            match self.claim_one(&id, &dir) {
                Ok(Some(pages)) => {
                    added += pages;
                    state.forget_session(&id);
                    let left = has_unread(&dir) || !page_names(&dir).is_empty();
                    if !left || older_than(&dir, UNREAD_KEPT) {
                        let _ = fs::remove_dir_all(&dir);
                    }
                }
                Ok(None) => {}
                Err(err) => crate::device_log::warn(&format!(
                    "scanned pages kept for later: {}",
                    err.message_key
                )),
            }
        }
        added
    }

    /// `None`: not now. An error leaves every page where it is for the next try.
    fn claim_one(&self, id: &str, dir: &Path) -> MobileResult<Option<usize>> {
        let names = page_names(dir);
        if names.is_empty() {
            return Ok(Some(0));
        }
        let target: ReceiptTarget = fs::read(dir.join(LAUNCH_FILE))
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default();
        let draft_id = match &target.draft_id {
            Some(existing) if self.is_visible_draft(existing) => {
                if self.is_open(existing) {
                    return Ok(None);
                }
                existing.as_str()
            }
            // Its own draft, always the same one for the same launch.
            _ => id,
        };
        let pages: Vec<PathBuf> = names.iter().map(|name| dir.join(name)).collect();
        let name = target.default_name.as_deref();
        let AddedPages {
            new_sources,
            skipped,
            result,
        } = self.add_scanned_pages(draft_id, id, &pages, name, false, true)?;
        let has_pages = !result.draft.pages.is_empty();
        if !has_pages {
            self.delete(draft_id)?;
        }
        let unread = skipped
            .iter()
            .filter(|(_, err)| err.message_key != "mobile.scan.ioError")
            .count();
        if new_sources + unread > 0 {
            self.note_recovered(RecoveredPages {
                draft_id: has_pages.then(|| draft_id.to_string()),
                name: result.draft.name,
                pages: new_sources,
                unread,
                from_insert: target.hidden,
            });
        }
        // The draft is on disk, so its pages can go; what it could not take stays, set aside.
        for (index, page) in pages.iter().enumerate() {
            match skipped.iter().find(|(at, _)| *at == index) {
                // The disk did not give it this time: it keeps its name for the next try.
                Some((_, err)) if err.message_key == "mobile.scan.ioError" => {}
                Some((_, err)) if err.message_key != "mobile.scan.emptyImage" => {
                    let _ = fs::rename(page, unread_name(page));
                }
                _ => {
                    let _ = fs::remove_file(page);
                }
            }
        }
        crate::device_log::warn(&format!(
            "recovered {new_sources} scanned pages, {} could not be read",
            skipped.len()
        ));
        Ok(Some(new_sources))
    }
}

#[cfg(test)]
mod tests {
    use super::super::launch_scan_into;
    use super::*;
    use tauri_plugin_ieum_mobile::scan::{
        BookCameraLaunchOutcome, BookCameraLaunchRequest, HostScanBridge, MockScannedPage,
        NativeOcrLine, NativeScanBridge, NativeScanError, ScanCapability, ScannedPageFile,
    };

    const LATE: bool = true;

    fn jpeg(shade: u8) -> Vec<u8> {
        let img = scan_test_jpeg(shade);
        assert!(img.starts_with(&[0xFF, 0xD8]));
        img
    }

    /// A gray PNG run through the engine's own encoder, so no image crate is needed here.
    fn scan_test_jpeg(shade: u8) -> Vec<u8> {
        use std::io::Write as _;
        let mut raw = Vec::new();
        for _ in 0..24 {
            raw.push(0);
            raw.extend(std::iter::repeat_n(shade, 20 * 3));
        }
        let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
        z.write_all(&raw).unwrap();
        let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
        let mut ihdr = Vec::new();
        ihdr.extend(20u32.to_be_bytes());
        ihdr.extend(24u32.to_be_bytes());
        ihdr.extend([8, 2, 0, 0, 0]);
        for (kind, body) in [
            (b"IHDR", ihdr),
            (b"IDAT", z.finish().unwrap()),
            (b"IEND", Vec::new()),
        ] {
            let mut crc = flate2::Crc::new();
            crc.update(kind);
            crc.update(&body);
            png.extend((body.len() as u32).to_be_bytes());
            png.extend(kind);
            png.extend(&body);
            png.extend(crc.sum().to_be_bytes());
        }
        scan_engine::encode_upright_jpeg(&png, 90).unwrap()
    }

    struct App {
        tmp: tempfile::TempDir,
    }

    impl App {
        fn new() -> Self {
            Self {
                tmp: tempfile::tempdir().unwrap(),
            }
        }

        /// The app as it is right after its process starts.
        fn start(&self) -> (ScanDraftStore, MobileScanState) {
            let data = self.tmp.path().join("data");
            let state = MobileScanState::new(self.tmp.path().join("cache/scan"))
                .with_received(data.join(SCAN_RECEIVED_DIR_NAME), LATE);
            (ScanDraftStore::new(data, None), state)
        }

        fn receipts(&self) -> usize {
            fs::read_dir(self.tmp.path().join("data").join(SCAN_RECEIVED_DIR_NAME))
                .map(|e| e.count())
                .unwrap_or(0)
        }

        /// A launch whose process stopped while the scanner was in front.
        fn stopped_launch(&self, target: &ReceiptTarget) -> PathBuf {
            let id = uuid::Uuid::new_v4().to_string();
            let dir = self
                .tmp
                .path()
                .join("data")
                .join(SCAN_RECEIVED_DIR_NAME)
                .join(id);
            open_receipt(&dir, target).unwrap();
            dir
        }
    }

    fn deliver(dir: &Path, count: u8) {
        for n in 1..=count {
            fs::write(dir.join(format!("page-{n:03}.jpg")), jpeg(n * 9)).unwrap();
        }
        mark_received(dir);
    }

    fn only_draft(store: &ScanDraftStore) -> (String, usize) {
        let list = store.list().unwrap();
        assert_eq!(list.len(), 1);
        (list[0].name.clone(), list[0].page_count)
    }

    #[test]
    fn pages_that_arrive_after_a_restart_become_a_draft_once() {
        let app = App::new();
        let dir = app.stopped_launch(&ReceiptTarget {
            default_name: Some("영수증".into()),
            ..Default::default()
        });
        let (store, state) = app.start();
        assert_eq!(
            store.claim_received(&state),
            0,
            "the scanner may still answer"
        );
        assert!(dir.exists());
        deliver(&dir, 12);
        assert_eq!(store.claim_received(&state), 12);
        assert_eq!(only_draft(&store), ("영수증".to_string(), 12));
        let told = store.take_recovered();
        assert_eq!(told.len(), 1);
        assert_eq!(told[0].draft_id, Some(store.list().unwrap()[0].id.clone()));
        assert_eq!(
            (told[0].name.as_str(), told[0].pages, told[0].unread),
            ("영수증", 12, 0)
        );
        assert!(!told[0].from_insert);
        assert!(store.take_recovered().is_empty(), "told once");
        assert_eq!(store.claim_received(&state), 0);
        assert!(store.take_recovered().is_empty());
        assert_eq!(app.receipts(), 0);
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 0);
        assert_eq!(only_draft(&store).1, 12);
    }

    #[test]
    fn stopping_again_at_any_point_of_the_claim_adds_no_page_twice() {
        // The folder is put back after a whole claim (stopped before it was removed), and with
        // only some sources written and no draft file (stopped while copying).
        for sources_kept in [12usize, 5, 0] {
            let app = App::new();
            let dir = app.stopped_launch(&ReceiptTarget::default());
            deliver(&dir, 12);
            let copy = app.tmp.path().join("copy");
            fs::create_dir_all(&copy).unwrap();
            for e in fs::read_dir(&dir).unwrap().flatten() {
                fs::copy(e.path(), copy.join(e.file_name())).unwrap();
            }
            let (store, state) = app.start();
            assert_eq!(store.claim_received(&state), 12);
            let draft_id = store.list().unwrap()[0].id.clone();
            fs::rename(&copy, &dir).unwrap();
            if sources_kept < 12 {
                let draft = store.drafts_root().join(&draft_id);
                fs::remove_file(draft.join("draft.json")).unwrap();
                let mut files = page_names(&draft.join("sources"));
                for name in files.split_off(sources_kept) {
                    fs::remove_file(draft.join("sources").join(name)).unwrap();
                }
            }
            let (store, state) = app.start();
            store.claim_received(&state);
            assert_eq!(only_draft(&store).1, 12, "kept {sources_kept}");
            let opened = store.open(&draft_id, None, None).unwrap();
            assert_eq!(opened.draft.pages.len(), 12, "kept {sources_kept}");
            assert_eq!(app.receipts(), 0);
        }
    }

    #[test]
    fn pages_go_back_to_the_draft_they_were_scanned_for() {
        let app = App::new();
        let (store, _) = app.start();
        let draft = store
            .add_photo(None, &jpeg(200), Some("회의록"), false, false)
            .unwrap()
            .draft;
        let target = ReceiptTarget {
            draft_id: Some(draft.id.clone()),
            ..Default::default()
        };
        let dir = app.stopped_launch(&target);
        deliver(&dir, 3);
        let (store, state) = app.start();
        // Open on screen: adding behind its back would confuse it.
        let open = store.open(&draft.id, None, None).unwrap();
        assert_eq!(store.claim_received(&state), 0);
        store
            .close(&draft.id, Some(&open.lock_token), None)
            .unwrap();
        assert_eq!(store.claim_received(&state), 3);
        assert_eq!(only_draft(&store), ("회의록".to_string(), 4));

        // Deleted meanwhile: the pages get a draft of their own.
        let dir = app.stopped_launch(&target);
        deliver(&dir, 2);
        store.delete(&draft.id).unwrap();
        assert_eq!(store.claim_received(&state), 2);
        assert_eq!(only_draft(&store).1, 2);
    }

    #[test]
    fn pages_for_a_pdf_that_was_being_edited_become_a_visible_draft() {
        let app = App::new();
        let (store, _) = app.start();
        let temp = store.create_temp(None, None, None).unwrap();
        let dir = app.stopped_launch(&ReceiptTarget {
            draft_id: Some(temp.draft.id.clone()),
            default_name: Some("스캔".into()),
            hidden: true,
        });
        deliver(&dir, 2);
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 2);
        assert_eq!(only_draft(&store), ("스캔".to_string(), 2));
        assert!(store.take_recovered()[0].from_insert);
    }

    #[test]
    fn pages_scanned_before_and_during_the_stop_end_up_together() {
        let app = App::new();
        let (store, _) = app.start();
        let temp = store
            .create_temp(Some("스캔"), None, None)
            .unwrap()
            .draft
            .id;
        store
            .add_photo(Some(&temp), &jpeg(40), None, true, false)
            .unwrap();
        let dir = app.stopped_launch(&ReceiptTarget {
            draft_id: Some(temp.clone()),
            default_name: None,
            hidden: true,
        });
        deliver(&dir, 2);
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 2);
        assert_eq!(only_draft(&store), ("스캔".to_string(), 3));
        assert_eq!(
            store.take_recovered(),
            [RecoveredPages {
                draft_id: Some(temp),
                name: "스캔".into(),
                pages: 3,
                unread: 0,
                from_insert: true,
            }]
        );
    }

    #[test]
    fn a_copy_cut_off_by_a_stop_keeps_the_pages_it_finished() {
        let app = App::new();
        let dir = app.stopped_launch(&ReceiptTarget::default());
        fs::write(dir.join("page-001.jpg"), jpeg(10)).unwrap();
        fs::write(dir.join("page-002.jpg.part"), b"half").unwrap();
        let (store, state) = app.start();
        fs::write(dir.join(RECEIVING_FILE), std::process::id().to_string()).unwrap();
        assert_eq!(store.claim_received(&state), 0, "still being copied");
        fs::write(dir.join(RECEIVING_FILE), "0").unwrap();
        assert_eq!(store.claim_received(&state), 1);
        assert_eq!(app.receipts(), 0);
    }

    /// Moves the scan of a folder back in time.
    fn age(dir: &Path, days: u64) {
        let at = SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60);
        fs::File::options()
            .write(true)
            .open(dir.join(LAUNCH_FILE))
            .unwrap()
            .set_modified(at)
            .unwrap();
    }

    #[test]
    fn pages_no_draft_can_take_are_set_aside_and_the_others_get_in() {
        let app = App::new();
        let dir = app.stopped_launch(&ReceiptTarget::default());
        deliver(&dir, 5);
        let huge = vec![0xFF; crate::commands::scan::MAX_IMPORT_IMAGE_BYTES + 1];
        fs::write(dir.join("page-002.jpg"), b"not a picture").unwrap();
        fs::write(dir.join("page-003.jpg"), b"").unwrap();
        fs::write(dir.join("page-004.jpg"), &huge).unwrap();
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 2);
        assert_eq!(only_draft(&store).1, 2);
        let told = store.take_recovered();
        assert_eq!((told[0].pages, told[0].unread), (2, 3));
        // Kept as they are, but not tried again.
        let kept = |name: &str| fs::read(dir.join(name)).unwrap();
        assert_eq!(kept("page-002.jpg.unread"), b"not a picture");
        assert_eq!(kept("page-004.jpg.unread").len(), huge.len());
        assert!(page_names(&dir).is_empty());
        assert_eq!(store.claim_received(&state), 0);
        assert_eq!(only_draft(&store).1, 2);

        // Thirty days after the scan they go.
        age(&dir, 29);
        store.claim_received(&state);
        assert_eq!(app.receipts(), 1);
        age(&dir, 31);
        store.claim_received(&state);
        assert_eq!(app.receipts(), 0);
        assert_eq!(only_draft(&store).1, 2);
    }

    #[test]
    fn a_scan_with_no_readable_page_makes_no_draft() {
        let app = App::new();
        let dir = app.stopped_launch(&ReceiptTarget::default());
        fs::write(dir.join("page-001.jpg"), b"not a picture").unwrap();
        mark_received(&dir);
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 0);
        assert!(store.list().unwrap().is_empty());
        assert!(dir.join("page-001.jpg.unread").exists());
        let told = store.take_recovered();
        assert_eq!(
            (&told[0].draft_id, told[0].pages, told[0].unread),
            (&None, 0, 1)
        );
    }

    #[test]
    fn pages_wait_for_their_draft_however_old_they_are() {
        let app = App::new();
        let (store, _) = app.start();
        let draft = store
            .add_photo(None, &jpeg(9), None, false, false)
            .unwrap()
            .draft;
        let dir = app.stopped_launch(&ReceiptTarget {
            draft_id: Some(draft.id.clone()),
            ..Default::default()
        });
        deliver(&dir, 2);
        age(&dir, 400);
        let (store, state) = app.start();
        let open = store.open(&draft.id, None, None).unwrap();
        assert_eq!(store.claim_received(&state), 0);
        assert_eq!(page_names(&dir).len(), 2);
        store
            .close(&draft.id, Some(&open.lock_token), None)
            .unwrap();
        assert_eq!(store.claim_received(&state), 2);
    }

    #[test]
    fn a_cancelled_scan_leaves_nothing() {
        let app = App::new();
        let dir = app.stopped_launch(&ReceiptTarget::default());
        mark_received(&dir);
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 0);
        assert!(store.list().unwrap().is_empty());
        assert_eq!(app.receipts(), 0);
    }

    fn scanned(count: usize) -> Vec<MockScannedPage> {
        (0..count)
            .map(|n| MockScannedPage {
                bytes: jpeg(n as u8 * 11),
                width: 20,
                height: 24,
                thumb_base64: String::new(),
            })
            .collect()
    }

    #[test]
    fn a_result_its_renderer_never_took_is_claimed_by_the_next_one() {
        let app = App::new();
        let (store, state) = app.start();
        store.adopt_session("renderer-a").unwrap();
        state.adopt("renderer-a");
        let bridge = HostScanBridge::new();
        bridge.push_scanner_result(Ok(scanned(11)));
        launch_scan_into(&state, &bridge, None, Some(&ReceiptTarget::default())).unwrap();
        assert_eq!(
            store.claim_received(&state),
            0,
            "its renderer is still there"
        );
        state.adopt("renderer-a");
        assert_eq!(store.claim_received(&state), 0);
        state.adopt("renderer-b");
        assert_eq!(store.claim_received(&state), 11);
        assert_eq!(only_draft(&store).1, 11);
        assert_eq!(app.receipts(), 0);
    }

    #[test]
    fn camera_shots_their_renderer_never_took_are_kept_for_the_next_one() {
        let app = App::new();
        let (store, _state) = app.start();
        store.adopt_session("renderer-a").unwrap();
        let target = store.prepare_incoming(None).unwrap();
        fs::create_dir_all(&target.incoming_dir).unwrap();
        fs::write(target.incoming_dir.join("shot-0001.jpg"), jpeg(10)).unwrap();
        assert!(store.take_recovered().is_empty());
        store.adopt_session("renderer-b").unwrap();
        assert_eq!(only_draft(&store).1, 1);
        let told = store.take_recovered();
        assert_eq!(told.len(), 1);
        assert_eq!(told[0].draft_id, Some(target.draft_id));
        assert_eq!(told[0].pages, 1);
        // The same shots are not told or added again.
        store.adopt_session("renderer-c").unwrap();
        assert!(store.take_recovered().is_empty());
        assert_eq!(only_draft(&store).1, 1);
    }

    #[test]
    fn the_usual_way_adds_the_pages_and_leaves_no_receipt() {
        let app = App::new();
        let (store, state) = app.start();
        let bridge = HostScanBridge::new();
        bridge.push_scanner_result(Ok(scanned(2)));
        let done =
            launch_scan_into(&state, &bridge, None, Some(&ReceiptTarget::default())).unwrap();
        let ids: Vec<String> = done.pages.iter().map(|p| p.page_id.clone()).collect();
        let added = store
            .add_from_session(&state, None, &done.session_id, &ids, Some("A"), false)
            .unwrap();
        assert_eq!(added.added_page_ids.len(), 2);
        // Stopped before the session was discarded: the same pages are already there.
        let (store, state) = app.start();
        assert_eq!(store.claim_received(&state), 0);
        assert_eq!(only_draft(&store).1, 2);
        assert_eq!(app.receipts(), 0);

        bridge.push_scanner_result(Err(NativeScanError::new(
            tauri_plugin_ieum_mobile::scan::NativeScanErrorKind::UserCancelled,
            "cancelled",
        )));
        launch_scan_into(&state, &bridge, None, Some(&ReceiptTarget::default())).unwrap_err();
        assert_eq!(app.receipts(), 0);
    }

    /// The renderer dies while the scanner is in front, and a new one starts before it answers.
    struct NewRendererMeanwhile<'a>(&'a ScanDraftStore, &'a MobileScanState, Vec<u8>);

    impl NativeScanBridge for NewRendererMeanwhile<'_> {
        fn check_capability(&self) -> Result<ScanCapability, NativeScanError> {
            unreachable!()
        }
        fn launch_scanner(
            &self,
            dest: &Path,
            _start: u32,
        ) -> Result<Vec<ScannedPageFile>, NativeScanError> {
            fs::write(dest.join("page-001.jpg"), &self.2).unwrap();
            self.1.adopt("renderer-new");
            assert_eq!(
                self.0.claim_received(self.1),
                0,
                "the scanner is still in front"
            );
            Ok(vec![ScannedPageFile {
                file_name: "page-001.jpg".into(),
                width: 20,
                height: 24,
                thumb_base64: String::new(),
            }])
        }
        fn recognize_text(
            &self,
            _: &Path,
            _: &[String],
        ) -> Result<Vec<NativeOcrLine>, NativeScanError> {
            unreachable!()
        }
        fn launch_book_camera(
            &self,
            _: &BookCameraLaunchRequest,
        ) -> Result<BookCameraLaunchOutcome, NativeScanError> {
            unreachable!()
        }
    }

    #[test]
    fn a_result_for_a_renderer_that_died_during_the_scan_is_claimed() {
        let app = App::new();
        let (store, state) = app.start();
        state.adopt("renderer-old");
        let bridge = NewRendererMeanwhile(&store, &state, jpeg(77));
        launch_scan_into(&state, &bridge, None, Some(&ReceiptTarget::default())).unwrap();
        assert_eq!(store.claim_received(&state), 1);
        assert_eq!(only_draft(&store).1, 1);
    }
}
