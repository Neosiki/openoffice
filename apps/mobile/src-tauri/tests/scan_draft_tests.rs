use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use flate2::{Compression, write::ZlibEncoder};
use ieumoffice_mobile_lib::commands::scan::{
    BatchPageOp, DraftSourceOrigin, MobileScanState, PageFlag, PageSettingsPatch, ScanDraftStore,
    import_scan_image_impl,
};
use ieumoffice_mobile_lib::error::MobileErrorCode;
use ieumoffice_mobile_lib::storage::MobileFileService;
use ieumoffice_mobile_lib::storage::home::{ClearStorageKind, HomeService};
use scan_engine::{
    Look, PageLayout, PagePart, Point, Quad, Quality, Rotation90, SourceKind, SourceSettings,
    SplitLine, SpreadOrder,
};
use std::fs;
use std::io::Write;
use std::sync::Arc;
use tauri_plugin_ieum_mobile::fs::HostFileBridge;
use tauri_plugin_ieum_mobile::scan::{HostScanBridge, NativeOcrBox, NativeOcrLine};

/// Builds a valid RGB PNG in memory without external fixtures.
fn make_png(width: u32, height: u32, mut pixel: impl FnMut(u32, u32) -> [u8; 3]) -> Vec<u8> {
    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xFFFF_FFFFu32;
        for &b in data {
            crc ^= u32::from(b);
            for _ in 0..8 {
                let mask = (crc & 1).wrapping_neg();
                crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            }
        }
        !crc
    }
    fn push_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let crc = crc32(&out[start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    let mut raw = Vec::with_capacity((height as usize) * (1 + (width as usize) * 3));
    for y in 0..height {
        raw.push(0);
        for x in 0..width {
            let [r, g, b] = pixel(x, y);
            raw.extend_from_slice(&[r, g, b]);
        }
    }
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(&raw).unwrap();
    let compressed = encoder.finish().unwrap();

    let mut png = Vec::new();
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    push_chunk(&mut png, b"IHDR", &ihdr);
    push_chunk(&mut png, b"IDAT", &compressed);
    push_chunk(&mut png, b"IEND", &[]);
    png
}

/// Generates a real JPEG by passing a synthetic PNG through `scan_engine::render`.
fn make_jpeg(width: u32, height: u32, color: [u8; 3]) -> Vec<u8> {
    let png = make_png(width, height, |_, _| color);
    let out = scan_engine::render(
        &png,
        &SourceSettings::default(),
        &scan_engine::PageSettings {
            look: Look::Clear,
            ..Default::default()
        },
        Quality::Original,
    )
    .unwrap();
    out.bytes
}

#[test]
fn draft_creation_on_first_page_and_full_lifecycle() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().join("app-data");
    let cache = tmp.path().join("cache");
    let store = ScanDraftStore::new(app_data.clone(), None);
    let session_state = MobileScanState::new(cache.join("ieum-tmp/scan"));

    assert!(store.list().unwrap().is_empty());
    let usage = store.storage_usage().unwrap();
    assert_eq!(usage.draft_count, 0);
    assert_eq!(usage.total_bytes, 0);

    // Preparing incoming for a new draft must not create any directory until a file lands.
    let prepared = store.prepare_incoming(None).unwrap();
    assert!(!app_data.join("scan-drafts").join(&prepared.draft_id).exists());
    let empty_ingest = store
        .ingest_incoming(&prepared.draft_id, Some("Empty"), false)
        .unwrap();
    assert!(empty_ingest.draft.is_none());
    assert_eq!(empty_ingest.ingested_sources, 0);
    assert!(!app_data.join("scan-drafts").join(&prepared.draft_id).exists());

    // Import one page into the legacy temp scan session and move it into a new draft.
    let jpg1 = make_jpeg(64, 80, [240, 235, 220]);
    let imported = import_scan_image_impl(
        &session_state,
        None,
        &B64.encode(&jpg1),
        64,
        80,
        String::new(),
    )
    .unwrap();

    let created = store
        .add_from_session(
            &session_state,
            None,
            &imported.session_id,
            &[imported.page.page_id.clone()],
            Some("Invoice 01"),
            false,
        )
        .unwrap();
    assert_eq!(created.draft.format_version, 1);
    assert_eq!(created.draft.name, "Invoice 01");
    assert_eq!(created.draft.sources.len(), 1);
    assert_eq!(created.draft.sources[0].origin, DraftSourceOrigin::DocumentScanner);
    assert_eq!(created.draft.pages.len(), 1);
    assert_eq!(created.added_page_ids.len(), 1);
    let p1 = created.draft.pages[0].id.clone();

    // Default document-scanner page with Quality::Original returns exact passthrough bytes.
    let rendered = store
        .render_page(&created.draft.id, &p1, Quality::Original)
        .unwrap();
    assert!(rendered.diagnostics.passthrough);
    assert_eq!(B64.decode(&rendered.bytes_base64).unwrap(), jpg1);

    // Add a photo to the same draft.
    let png2 = make_png(80, 100, |x, y| {
        if x > 10 && x < 70 && y > 10 && y < 90 {
            [250, 250, 250]
        } else {
            [20, 20, 20]
        }
    });
    let appended = store
        .add_photo(Some(&created.draft.id), &png2, None, false, false)
        .unwrap();
    assert_eq!(appended.draft.pages.len(), 2);
    assert_eq!(appended.draft.sources[1].origin, DraftSourceOrigin::Photo);
    let p2 = appended.added_page_ids[0].clone();

    // Read untouched original source bytes.
    let src2 = store
        .read_source(&created.draft.id, &appended.draft.sources[1].id)
        .unwrap();
    assert_eq!(src2.mime, "image/png");
    assert_eq!(B64.decode(&src2.bytes_base64).unwrap(), png2);

    // Rename, reorder, edit page settings, batch rotate, and generate thumbnail.
    let renamed = store.rename(&created.draft.id, "Receipt Pack").unwrap();
    assert_eq!(renamed.name, "Receipt Pack");

    let reordered = store
        .reorder_pages(&created.draft.id, &[p2.clone(), p1.clone()])
        .unwrap();
    assert_eq!(reordered.pages[0].id, p2);
    assert_eq!(reordered.pages[1].id, p1);

    let quad = Quad {
        top_left: Point::new(0.1, 0.1),
        top_right: Point::new(0.9, 0.1),
        bottom_right: Point::new(0.9, 0.9),
        bottom_left: Point::new(0.1, 0.9),
    };
    let updated_p1 = store
        .update_page_settings(
            &created.draft.id,
            &p1,
            PageSettingsPatch {
                quad: Some(Some(quad)),
                fine_rotation: Some(1.5),
                rotation90: Some(Rotation90::Deg90),
                look: Some(Look::Gray),
                reset: None,
            },
        )
        .unwrap();
    let p1_view = updated_p1.pages.iter().find(|p| p.id == p1).unwrap();
    assert_eq!(p1_view.settings.look, Look::Gray);
    assert_eq!(p1_view.settings.rotation90, Rotation90::Deg90);
    assert_eq!(p1_view.settings.quad, Some(quad));

    // Modified page renders through scan-engine (non-passthrough) and writes cache.
    let rendered_gray = store
        .render_page(&created.draft.id, &p1, Quality::Compact)
        .unwrap();
    assert!(!rendered_gray.diagnostics.passthrough);
    let cache_dir = app_data
        .join("scan-drafts")
        .join(&created.draft.id)
        .join("cache");
    assert!(cache_dir.join(format!("{}.jpg", rendered_gray.cache_key)).exists());

    // Thumbnail renders and caches.
    let thumb = store.thumbnail(&created.draft.id, &p1, Some(128)).unwrap();
    assert!(!thumb.bytes_base64.is_empty());
    assert!(thumb.width <= 128 && thumb.height <= 128);

    // Batch rotate and clear quad.
    let batched = store
        .batch_update_pages(&created.draft.id, &[p1.clone(), p2.clone()], BatchPageOp::RotateCw90)
        .unwrap();
    assert_eq!(
        batched.pages.iter().find(|p| p.id == p1).unwrap().settings.rotation90,
        Rotation90::Deg180
    );
    assert_eq!(
        batched.pages.iter().find(|p| p.id == p2).unwrap().settings.rotation90,
        Rotation90::Deg90
    );

    // Reset page restores defaults (quad = None, rotation = 0, look = Original).
    let reset = store
        .update_page_settings(
            &created.draft.id,
            &p1,
            PageSettingsPatch {
                reset: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    let p1_reset = reset.pages.iter().find(|p| p.id == p1).unwrap();
    assert_eq!(p1_reset.settings.look, Look::Original);
    assert_eq!(p1_reset.settings.rotation90, Rotation90::Deg0);
    assert_eq!(p1_reset.settings.quad, None);

    // Storage usage reflects the persisted draft; reopening from a fresh store instance works.
    let usage = store.storage_usage().unwrap();
    assert_eq!(usage.draft_count, 1);
    assert!(usage.total_bytes > 0);

    let fresh = ScanDraftStore::new(app_data.clone(), None);
    let listed = fresh.list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].name, "Receipt Pack");
    assert_eq!(listed[0].page_count, 2);
    assert!(listed[0].thumb_base64.is_some());

    // Delete single draft and verify cleanup.
    fresh.delete(&created.draft.id).unwrap();
    assert!(fresh.list().unwrap().is_empty());
    assert_eq!(fresh.storage_usage().unwrap().draft_count, 0);
}

#[test]
fn draft_locking_prevents_concurrent_open() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let jpg = make_jpeg(48, 48, [200, 200, 200]);
    let created = store.add_photo(None, &jpg, Some("Locked"), false, false).unwrap();

    let first = store.open(&created.draft.id, Some("screen-a")).unwrap();
    assert!(store.list().unwrap()[0].is_open);

    // A different owner cannot open the same draft concurrently.
    let conflict = store.open(&created.draft.id, Some("screen-b")).unwrap_err();
    assert_eq!(conflict.code, MobileErrorCode::InvalidArgument);
    assert_eq!(conflict.message_key, "mobile.scan.draftAlreadyOpen");

    // Re-opening with the same owner succeeds.
    let same_owner = store.open(&created.draft.id, Some("screen-a")).unwrap();
    assert_eq!(same_owner.lock_token, first.lock_token);

    // Closing releases the lock so another caller can open it.
    store.close(&created.draft.id, Some(&first.lock_token)).unwrap();
    assert!(!store.list().unwrap()[0].is_open);
    let second = store.open(&created.draft.id, Some("screen-b")).unwrap();
    assert_ne!(second.lock_token, first.lock_token);
    store.close(&created.draft.id, Some(&second.lock_token)).unwrap();
}

#[test]
fn hidden_temp_draft_excluded_from_list_and_deleted_on_close_and_startup() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(40, 40, [220, 220, 220]);

    // Visible draft.
    let visible = store.add_photo(None, &jpg, Some("Keep Me"), false, false).unwrap();

    // Hidden temp draft #1: deleted immediately on close.
    let temp1 = store.create_temp(Some("Insert Temp"), None).unwrap();
    store
        .add_photo(Some(&temp1.draft.id), &jpg, None, true, false)
        .unwrap();
    assert!(app_data.join("scan-drafts").join(&temp1.draft.id).exists());
    assert_eq!(store.list().unwrap().len(), 1);
    assert_eq!(store.storage_usage().unwrap().draft_count, 1);

    store.close(&temp1.draft.id, Some(&temp1.lock_token)).unwrap();
    assert!(!app_data.join("scan-drafts").join(&temp1.draft.id).exists());

    // Hidden temp draft #2: left unclosed (simulating app crash) -> deleted on next startup.
    let temp2 = store.create_temp(Some("Crash Temp"), None).unwrap();
    store
        .add_photo(Some(&temp2.draft.id), &jpg, None, true, false)
        .unwrap();
    assert!(app_data.join("scan-drafts").join(&temp2.draft.id).exists());
    drop(store);

    let restarted = ScanDraftStore::new(app_data.clone(), None);
    assert!(!app_data.join("scan-drafts").join(&temp2.draft.id).exists());
    assert!(app_data.join("scan-drafts").join(&visible.draft.id).exists());
    assert_eq!(restarted.list().unwrap().len(), 1);
    assert_eq!(restarted.list().unwrap()[0].id, visible.draft.id);
}

#[test]
fn incoming_drop_zone_ingests_completed_shots_and_discards_incomplete() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);

    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();

    let shot1 = make_jpeg(80, 60, [245, 245, 240]);
    let shot2 = make_jpeg(60, 80, [235, 240, 245]);

    fs::write(target.incoming_dir.join("cap-001.jpg"), &shot1).unwrap();
    fs::write(
        target.incoming_dir.join("cap-001.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "spread",
                "split": { "topX": 0.5, "bottomX": 0.5 },
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": false
        })
        .to_string(),
    )
    .unwrap();

    fs::write(target.incoming_dir.join("cap-002.jpg"), &shot2).unwrap();
    fs::write(
        target.incoming_dir.join("cap-002.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "single",
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": true
        })
        .to_string(),
    )
    .unwrap();

    // Incomplete / half-written files that must be discarded.
    fs::write(target.incoming_dir.join(".cap-003.jpg.tmp"), b"partial").unwrap();
    fs::write(target.incoming_dir.join("cap-004.part"), b"partial").unwrap();
    fs::write(target.incoming_dir.join("cap-005.jpg"), b"\xFF\xD8truncated").unwrap();

    let ingested = store
        .ingest_incoming(&target.draft_id, Some("Book Scan"), false)
        .unwrap();
    assert_eq!(ingested.ingested_sources, 2);
    assert_eq!(ingested.discarded_incomplete, 3);
    let draft = ingested.draft.expect("draft created from incoming shots");
    assert_eq!(draft.sources.len(), 2);
    assert_eq!(draft.pages.len(), 3);
    assert_eq!(draft.pages[0].part, PagePart::Left);
    assert_eq!(draft.pages[1].part, PagePart::Right);
    assert_eq!(draft.pages[0].settings.look, Look::Clear);
    assert_eq!(draft.pages[1].settings.look, Look::Clear);
    assert_eq!(draft.pages[2].part, PagePart::Whole);
    assert_eq!(draft.pages[2].settings.look, Look::Clear);
    assert!(draft.pages[2].flags.contains(&PageFlag::PossibleDuplicate));

    // Incoming folder is clean after ingestion.
    let remaining: Vec<_> = fs::read_dir(&target.incoming_dir).unwrap().collect();
    assert!(remaining.is_empty());

    // Simulate crash before return: completed incoming files without draft.json are recovered on list().
    let target2 = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target2.incoming_dir).unwrap();
    fs::write(target2.incoming_dir.join("cap-001.jpg"), &shot1).unwrap();
    let restarted = ScanDraftStore::new(app_data, None);
    let listed = restarted.list().unwrap();
    assert_eq!(listed.len(), 2);
    assert!(listed.iter().any(|d| d.id == target2.draft_id && d.page_count == 1));
}

#[test]
fn ocr_cache_uses_engine_key_and_invalidates_on_page_edit() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let scan_bridge = HostScanBridge::new();
    let jpg = make_jpeg(64, 80, [255, 255, 255]);

    let created = store.add_photo(None, &jpg, Some("OCR Test"), false, false).unwrap();
    let draft_id = &created.draft.id;
    let page_id = &created.draft.pages[0].id;
    let expected_key = scan_engine::cache_key(
        &created.draft.sources[0].sha256,
        &created.draft.sources[0].settings,
        &created.draft.pages[0].settings,
    );

    let miss = store.read_ocr(draft_id, page_id).unwrap();
    assert!(!miss.hit);
    assert_eq!(miss.cache_key, expected_key);
    assert!(miss.lines.is_none());

    let line1 = NativeOcrLine {
        text: "Hello Scan".into(),
        box_rect: NativeOcrBox {
            x0: 0.1,
            y0: 0.7,
            x1: 0.5,
            y1: 0.8,
        },
        confidence: Some(0.96),
    };
    scan_bridge.push_ocr_result(Ok(vec![line1.clone()]));
    let first_ocr = store
        .recognize_page(draft_id, page_id, &scan_bridge, &["en-US".into()])
        .unwrap();
    assert!(!first_ocr.cached);
    assert_eq!(first_ocr.cache_key, expected_key);
    assert_eq!(first_ocr.lines, vec![line1.clone()]);
    assert_eq!(scan_bridge.recorded_ocr_calls().len(), 1);

    // Second call hits cache without invoking native OCR again.
    let second_ocr = store
        .recognize_page(draft_id, page_id, &scan_bridge, &["en-US".into()])
        .unwrap();
    assert!(second_ocr.cached);
    assert_eq!(second_ocr.lines, vec![line1.clone()]);
    assert_eq!(scan_bridge.recorded_ocr_calls().len(), 1);

    // Changing page look changes the cache key and invalidates OCR.
    store
        .update_page_settings(
            draft_id,
            page_id,
            PageSettingsPatch {
                look: Some(Look::Bw),
                ..Default::default()
            },
        )
        .unwrap();
    let after_edit = store.read_ocr(draft_id, page_id).unwrap();
    assert!(!after_edit.hit);
    assert_ne!(after_edit.cache_key, expected_key);

    // Direct write_ocr persists under the new key.
    let line2 = NativeOcrLine {
        text: "Updated".into(),
        ..line1
    };
    let written = store
        .write_ocr(draft_id, page_id, &[line2.clone()])
        .unwrap();
    assert_eq!(written.cache_key, after_edit.cache_key);
    let hit_again = store.read_ocr(draft_id, page_id).unwrap();
    assert!(hit_again.hit);
    assert_eq!(hit_again.lines.unwrap(), vec![line2]);
}

#[test]
fn source_settings_change_rebuilds_pages_and_cleans_dropped_ocr() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(100, 60, [250, 250, 250]);

    let created = store.add_photo(None, &jpg, Some("Book Switch"), false, false).unwrap();
    let draft_id = created.draft.id.clone();
    let source_id = created.draft.sources[0].id.clone();
    let p0 = created.draft.pages[0].id.clone();

    // Rotate page 90 deg before switching from Document/Single -> Book/Spread.
    store
        .update_page_settings(
            &draft_id,
            &p0,
            PageSettingsPatch {
                rotation90: Some(Rotation90::Deg90),
                ..Default::default()
            },
        )
        .unwrap();

    let spread = store
        .update_source_settings(
            &draft_id,
            &source_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Spread,
                split: Some(SplitLine::vertical(0.5)),
                finger: true,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(spread.pages.len(), 2);
    assert_eq!(spread.pages[0].part, PagePart::Left);
    assert_eq!(spread.pages[1].part, PagePart::Right);
    // Switching Document -> Book adopts Clear look while keeping rotation on the existing page.
    assert_eq!(spread.pages[0].settings.rotation90, Rotation90::Deg90);
    assert_eq!(spread.pages[0].settings.look, Look::Clear);
    assert_eq!(spread.pages[1].settings.look, Look::Clear);

    // Left and right pages of the same source get distinct OCR cache keys.
    let sample_line = NativeOcrLine {
        text: "page".into(),
        box_rect: NativeOcrBox {
            x0: 0.1,
            y0: 0.1,
            x1: 0.4,
            y1: 0.2,
        },
        confidence: None,
    };
    let w_left = store
        .write_ocr(&draft_id, &spread.pages[0].id, &[sample_line.clone()])
        .unwrap();
    let w_right = store
        .write_ocr(&draft_id, &spread.pages[1].id, &[sample_line])
        .unwrap();
    assert_ne!(w_left.cache_key, w_right.cache_key);

    let ocr_dir = app_data.join("scan-drafts").join(&draft_id).join("ocr");
    assert_eq!(fs::read_dir(&ocr_dir).unwrap().count(), 2);

    // Changing spread order swaps page order.
    let swapped = store
        .update_source_settings(
            &draft_id,
            &source_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Spread,
                split: Some(SplitLine::vertical(0.5)),
                finger: true,
                order: SpreadOrder::RightFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(swapped.pages[0].part, PagePart::Right);
    assert_eq!(swapped.pages[1].part, PagePart::Left);

    // Reducing layout Spread -> Single drops the extra page and cleans up stale OCR files.
    let single = store
        .update_source_settings(
            &draft_id,
            &source_id,
            SourceSettings {
                kind: SourceKind::Book,
                layout: PageLayout::Single,
                split: None,
                finger: false,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(single.pages.len(), 1);
    assert_eq!(single.pages[0].part, PagePart::Whole);
    assert_eq!(fs::read_dir(&ocr_dir).unwrap().count(), 0);
}

#[test]
fn exported_badge_clears_on_edit_and_recent_names_keep_latest_five() {
    let tmp = tempfile::tempdir().unwrap();
    let store = ScanDraftStore::new(tmp.path().to_path_buf(), None);
    let jpg = make_jpeg(40, 40, [210, 210, 210]);
    let created = store.add_photo(None, &jpg, Some("Quiz 1"), false, false).unwrap();
    assert!(created.draft.exported_at.is_none());

    let exported = store
        .mark_exported(&created.draft.id, Some("Math Worksheet 1"))
        .unwrap();
    assert!(exported.exported_at.is_some());

    // Any edit clears exported_at.
    let edited = store.rename(&created.draft.id, "Quiz 2").unwrap();
    assert!(edited.exported_at.is_none());

    // Record 6 more names (total 7) -> keeps latest 5, deduplicates on re-record.
    for name in ["A", "B", "C", "D", "E", "F"] {
        store.record_recent_name(name).unwrap();
    }
    assert_eq!(
        store.recent_names().unwrap(),
        vec!["F", "E", "D", "C", "B"]
    );
    store.record_recent_name("C").unwrap();
    assert_eq!(
        store.recent_names().unwrap(),
        vec!["C", "F", "E", "D", "B"]
    );

    // delete_all removes drafts but preserves recent export names.
    let del = store.delete_all().unwrap();
    assert_eq!(del.deleted_count, 1);
    assert!(del.freed_bytes > 0);
    assert_eq!(
        store.recent_names().unwrap(),
        vec!["C", "F", "E", "D", "B"]
    );
}

#[test]
fn handles_unknown_format_version_missing_source_and_corrupt_json() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);
    let jpg = make_jpeg(48, 48, [230, 230, 230]);

    // 1. Unknown formatVersion is refused on open and flagged in list.
    let future_dir = app_data.join("scan-drafts").join("future-draft");
    fs::create_dir_all(&future_dir).unwrap();
    fs::write(
        future_dir.join("draft.json"),
        r#"{"formatVersion":99,"name":"Future","createdAt":1,"updatedAt":2,"hidden":false,"sources":[],"pages":[]}"#,
    )
    .unwrap();
    let err = store.open("future-draft", None).unwrap_err();
    assert_eq!(err.message_key, "mobile.scan.draftUnsupportedVersion");

    // 2. Missing source file for one page lets open succeed with damaged flag and allows deleting it.
    let c = store.add_photo(None, &jpg, Some("Two Pages"), false, false).unwrap();
    let c2 = store
        .add_photo(Some(&c.draft.id), &jpg, None, false, false)
        .unwrap();
    let broken_source_file = c2.draft.sources[1].file.clone();
    let broken_page_id = c2.draft.pages[1].id.clone();
    let healthy_page_id = c2.draft.pages[0].id.clone();
    fs::remove_file(
        app_data
            .join("scan-drafts")
            .join(&c.draft.id)
            .join("sources")
            .join(&broken_source_file),
    )
    .unwrap();

    let opened = store.open(&c.draft.id, None).unwrap();
    assert!(opened.draft.has_damaged_pages);
    assert_eq!(opened.draft.damaged_page_ids, vec![broken_page_id.clone()]);
    assert!(!opened.draft.pages[0].damaged);
    assert!(opened.draft.pages[1].damaged);

    // Healthy page still renders; broken page fails with CorruptContainer.
    assert!(store.render_page(&c.draft.id, &healthy_page_id, Quality::Original).is_ok());
    let render_err = store
        .render_page(&c.draft.id, &broken_page_id, Quality::Original)
        .unwrap_err();
    assert_eq!(render_err.code, MobileErrorCode::CorruptContainer);

    // Deleting the damaged page clears has_damaged_pages.
    let cleaned = store.delete_pages(&c.draft.id, &[broken_page_id]).unwrap();
    assert!(!cleaned.has_damaged_pages);
    assert_eq!(cleaned.pages.len(), 1);
    store.close(&c.draft.id, Some(&opened.lock_token)).unwrap();

    // 3. Unparseable draft.json with no salvageable images fails with CorruptContainer.
    let broken_dir = app_data.join("scan-drafts").join("corrupt-empty");
    fs::create_dir_all(&broken_dir).unwrap();
    fs::write(broken_dir.join("draft.json"), "{ not valid json").unwrap();
    let corrupt_err = store.open("corrupt-empty", None).unwrap_err();
    assert_eq!(corrupt_err.code, MobileErrorCode::CorruptContainer);
    assert_eq!(corrupt_err.message_key, "mobile.scan.draftCorrupt");

    // 4. Unparseable draft.json WITH a valid image in sources/ salvages the readable page.
    let salvage_dir = app_data.join("scan-drafts").join("corrupt-salvage");
    fs::create_dir_all(salvage_dir.join("sources")).unwrap();
    fs::write(salvage_dir.join("draft.json"), "{ broken").unwrap();
    fs::write(salvage_dir.join("sources").join("src-1.jpg"), &jpg).unwrap();
    let salvaged = store.open("corrupt-salvage", None).unwrap();
    assert!(salvaged.draft.has_damaged_pages);
    assert_eq!(salvaged.draft.pages.len(), 1);
    assert!(!salvaged.draft.pages[0].damaged);
    store.close("corrupt-salvage", Some(&salvaged.lock_token)).unwrap();

    // List contains all drafts with accurate unsupported/damaged flags.
    let listed = store.list().unwrap();
    assert!(listed.iter().any(|d| d.id == "future-draft" && d.unsupported_version));
    assert!(listed.iter().any(|d| d.id == "corrupt-empty" && d.damaged));
}

#[test]
fn startup_ieum_tmp_cleanup_preserves_drafts_and_marks_ios_backup_exclusion() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().join("app-data");
    let cache_dir = tmp.path().join("cache");
    let bridge = Arc::new(HostFileBridge::new());
    bridge.set_cache_dir(cache_dir.clone());

    let store = ScanDraftStore::new(app_data.clone(), Some(bridge.as_ref()));
    let drafts_root = app_data.join("scan-drafts");
    assert!(
        bridge.backup_excluded_paths().contains(&drafts_root),
        "scan-drafts directory must be excluded from iOS backup"
    );

    let jpg = make_jpeg(48, 48, [220, 225, 230]);
    let created = store.add_photo(None, &jpg, Some("Survives Temp Wipe"), false, false).unwrap();
    let incoming_file = drafts_root
        .join(&created.draft.id)
        .join("incoming")
        .join("pending.jpg");
    fs::create_dir_all(incoming_file.parent().unwrap()).unwrap();
    fs::write(&incoming_file, &jpg).unwrap();

    // Put a stale file inside <cache>/ieum-tmp/scan so we see temp cleanup actually ran.
    let stale_temp = cache_dir.join("ieum-tmp/scan/old-session/page-001.jpg");
    fs::create_dir_all(stale_temp.parent().unwrap()).unwrap();
    fs::write(&stale_temp, b"stale").unwrap();

    // Run both MobileScanState startup cleanup and HomeService temp cleanup.
    let _scan_state = MobileScanState::for_bridge(bridge.as_ref());
    assert!(!stale_temp.exists(), "ieum-tmp/scan must be wiped on startup");

    let file_service = Arc::new(MobileFileService::new(app_data.clone(), bridge.clone()).unwrap());
    let home = HomeService::new(file_service, "0.1.0").unwrap();
    let _ = home.clear_storage(ClearStorageKind::Temp, None).unwrap();

    // Draft, its source files, and its incoming files remain intact.
    assert!(drafts_root.join(&created.draft.id).join("draft.json").exists());
    assert!(incoming_file.exists());
    let listed = store.list().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, created.draft.id);

    // delete_all removes draft subfolders while keeping scan-drafts/ root (preserving backup mark).
    store.delete_all().unwrap();
    assert!(drafts_root.is_dir());
}

#[test]
fn thumbnail_returns_diagnostics_persists_flags_and_preserves_possible_duplicate() {
    let tmp = tempfile::tempdir().unwrap();
    let app_data = tmp.path().to_path_buf();
    let store = ScanDraftStore::new(app_data.clone(), None);

    // A blank flat white image has no text lines and no spine shadow, so in Book + Spread
    // without a manual split line `scan_engine::thumbnail` emits `dewarp_failed` & `split_failed`.
    let blank_jpg = make_jpeg(160, 120, [245, 245, 245]);
    let target = store.prepare_incoming(None).unwrap();
    fs::create_dir_all(&target.incoming_dir).unwrap();
    fs::write(target.incoming_dir.join("cap-001.jpg"), &blank_jpg).unwrap();
    fs::write(
        target.incoming_dir.join("cap-001.meta.json"),
        serde_json::json!({
            "origin": "book-camera",
            "settings": {
                "formatVersion": 1,
                "kind": "book",
                "layout": "spread",
                "finger": true,
                "order": "left-first"
            },
            "possibleDuplicate": true
        })
        .to_string(),
    )
    .unwrap();

    let ingested = store
        .ingest_incoming(&target.draft_id, Some("Book Flags"), false)
        .unwrap();
    let draft = ingested.draft.unwrap();
    let p0_id = draft.pages[0].id.clone();
    let src_id = draft.sources[0].id.clone();
    assert_eq!(draft.pages[0].flags, vec![PageFlag::PossibleDuplicate]);

    // Mark exported first so we also verify thumbnail flag hydration does not wipe exported_at.
    let exported = store.mark_exported(&draft.id, Some("Book Flags")).unwrap();
    assert!(exported.exported_at.is_some());

    // Calling thumbnail computes engine diagnostics in one pass and persists flags to draft.json.
    let thumb = store.thumbnail(&draft.id, &p0_id, Some(200)).unwrap();
    assert!(thumb.diagnostics.dewarp_failed);
    assert!(thumb.diagnostics.split_failed);
    assert!(thumb.flags.contains(&PageFlag::DewarpFailed));
    assert!(thumb.flags.contains(&PageFlag::SplitFailed));
    assert!(thumb.flags.contains(&PageFlag::PossibleDuplicate));

    // Reopening from a fresh store instance reads the persisted flags straight from draft.json.
    let fresh = ScanDraftStore::new(app_data, None);
    let reopened = fresh.open(&draft.id, None).unwrap();
    assert!(reopened.draft.exported_at.is_some());
    assert!(reopened.draft.pages[0].flags.contains(&PageFlag::DewarpFailed));
    assert!(reopened.draft.pages[0].flags.contains(&PageFlag::SplitFailed));
    assert!(
        reopened.draft.pages[0]
            .flags
            .contains(&PageFlag::PossibleDuplicate)
    );
    fresh.close(&draft.id, Some(&reopened.lock_token)).unwrap();

    // Switching back to Document + Single clears dewarp/split flags on the next thumbnail pass.
    fresh
        .update_source_settings(
            &draft.id,
            &src_id,
            SourceSettings {
                kind: SourceKind::Document,
                layout: PageLayout::Single,
                split: None,
                finger: false,
                order: SpreadOrder::LeftFirst,
                ..Default::default()
            },
        )
        .unwrap();
    let thumb_doc = fresh.thumbnail(&draft.id, &p0_id, Some(200)).unwrap();
    assert!(!thumb_doc.diagnostics.dewarp_failed);
    assert!(!thumb_doc.diagnostics.split_failed);
    assert!(thumb_doc.flags.is_empty());
}
