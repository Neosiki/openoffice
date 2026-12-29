//! Scan PDFs whose pictures never pass through the WebView.
//!
//! The renderer builds the PDF around stand-ins (each JPEG's header plus a marker) and plans
//! which bytes and which staged picture files make up the finished file
//! (`tools/engine/scanPdfSplice.ts`). This side stages the pictures and writes the plan to
//! disk, one part after another, so memory use does not grow with the number of pages.

use super::{
    MobileScanState, ScanDraftStore, ScanPageBytesResult, ScanStagedPageResult, run_blocking,
};
use crate::commands::files::OkResult;
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use scan_engine::Quality;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, BufWriter, Read as _, Write as _};
use std::path::Path;
use std::sync::Arc;
use tauri::State;
use uuid::Uuid;

/// Most header bytes answered in one call.
const MAX_HEAD_BYTES: u64 = 4 * 1024 * 1024;

/// A draft page staged for a PDF. `page_id` is empty when the page is not a JPEG: nothing is
/// staged then, and the renderer embeds the whole picture.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftStagedPdfPage {
    pub session_id: Option<String>,
    pub page_id: Option<String>,
    pub size_bytes: u64,
    pub head_base64: String,
}

/// One run of the finished PDF: literal bytes, or a whole staged picture of a known size.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", untagged)]
pub enum ScanPdfPart {
    #[serde(rename_all = "camelCase")]
    Page { page_id: String, size_bytes: u64 },
    #[serde(rename_all = "camelCase")]
    Bytes { bytes_base64: String },
}

pub(in crate::commands::scan) fn output_io_err(err: io::Error) -> MobileError {
    let key = if err.kind() == io::ErrorKind::StorageFull {
        "mobile.scan.storageFull"
    } else {
        "mobile.scan.ioError"
    };
    MobileError::with_detail(MobileErrorCode::InternalError, key, err.to_string())
}

fn mismatch(detail: String) -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InvalidArgument,
        "mobile.scan.outputMismatch",
        detail,
    )
}

fn session_gone() -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::UserCancelled,
        "mobile.scan.cancelled",
        "scan session was discarded",
    )
}

/// First bytes of a staged picture, for a header longer than the first answer held.
pub fn read_page_head(
    state: &MobileScanState,
    session_id: &str,
    page_id: &str,
    length: u64,
) -> MobileResult<Vec<u8>> {
    let path = state.resolve_page_path(session_id, page_id)?;
    let mut head = Vec::new();
    File::open(&path)
        .and_then(|f| f.take(length.min(MAX_HEAD_BYTES)).read_to_end(&mut head))
        .map_err(output_io_err)?;
    Ok(head)
}

fn write_parts(
    state: &MobileScanState,
    session_id: &str,
    parts: &[ScanPdfPart],
    dest: &Path,
) -> MobileResult<u64> {
    let mut out = BufWriter::with_capacity(256 * 1024, File::create(dest).map_err(output_io_err)?);
    let mut written = 0u64;
    for part in parts {
        // Leaving the scan drops the session; a long write must not outlive it.
        if !state.has_session(session_id) {
            return Err(session_gone());
        }
        match part {
            ScanPdfPart::Bytes { bytes_base64 } => {
                let bytes = B64.decode(bytes_base64).map_err(|e| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.decode.base64",
                        e.to_string(),
                    )
                })?;
                out.write_all(&bytes).map_err(output_io_err)?;
                written += bytes.len() as u64;
            }
            ScanPdfPart::Page {
                page_id,
                size_bytes,
            } => {
                let path = state.resolve_page_path(session_id, page_id)?;
                let copied = File::open(&path)
                    .and_then(|mut f| io::copy(&mut f, &mut out))
                    .map_err(output_io_err)?;
                if copied != *size_bytes {
                    return Err(mismatch(format!(
                        "page {copied} bytes, planned {size_bytes}"
                    )));
                }
                written += copied;
            }
        }
    }
    out.into_inner()
        .map_err(|e| output_io_err(e.into_error()))?
        .sync_all()
        .map_err(output_io_err)?;
    Ok(written)
}

/// Writes the planned PDF inside the session, then drops the staged pictures it used. A
/// failure leaves no half-written result behind.
pub fn assemble_pdf_output(
    state: &MobileScanState,
    session_id: &str,
    parts: &[ScanPdfPart],
    size_bytes: u64,
) -> MobileResult<ScanStagedPageResult> {
    let (_, dir, _) = state.ensure_session(Some(session_id))?;
    let id = Uuid::new_v4().simple().to_string();
    let partial = dir.join(format!("out-{id}.part"));
    let file_name = format!("out-{id}.pdf");
    let result = write_parts(state, session_id, parts, &partial).and_then(|written| {
        if written != size_bytes {
            return Err(mismatch(format!(
                "wrote {written} bytes, planned {size_bytes}"
            )));
        }
        fs::rename(&partial, dir.join(&file_name)).map_err(output_io_err)
    });
    if let Err(err) = result {
        let _ = fs::remove_file(&partial);
        if !state.has_session(session_id) {
            let _ = fs::remove_dir_all(&dir);
        }
        return Err(err);
    }
    if !state.has_session(session_id) {
        let _ = fs::remove_dir_all(&dir);
        return Err(session_gone());
    }
    for part in parts {
        if let ScanPdfPart::Page { page_id, .. } = part
            && let Ok(path) = state.resolve_page_path(session_id, page_id)
        {
            let _ = fs::remove_file(path);
        }
    }
    Ok(ScanStagedPageResult {
        page_id: file_name,
        size_bytes,
    })
}

#[tauri::command]
pub async fn mobile_scan_draft_stage_pdf_page(
    store: State<'_, Arc<ScanDraftStore>>,
    session_state: State<'_, Arc<MobileScanState>>,
    draft_id: String,
    page_id: String,
    quality: Option<Quality>,
    session_id: Option<String>,
    head_bytes: u64,
) -> MobileResult<DraftStagedPdfPage> {
    let store = store.inner().clone();
    let state = session_state.inner().clone();
    run_blocking(move || {
        store.stage_pdf_page(
            state.as_ref(),
            &draft_id,
            &page_id,
            quality.unwrap_or(Quality::Original),
            session_id.as_deref(),
            head_bytes.min(MAX_HEAD_BYTES) as usize,
        )
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_read_page_head(
    session_state: State<'_, Arc<MobileScanState>>,
    session_id: String,
    page_id: String,
    length: u64,
) -> MobileResult<ScanPageBytesResult> {
    let state = session_state.inner().clone();
    run_blocking(move || {
        read_page_head(state.as_ref(), &session_id, &page_id, length).map(|head| {
            ScanPageBytesResult {
                bytes_base64: B64.encode(head),
            }
        })
    })
    .await
}

#[tauri::command]
pub async fn mobile_scan_assemble_pdf_output(
    session_state: State<'_, Arc<MobileScanState>>,
    session_id: String,
    parts: Vec<ScanPdfPart>,
    size_bytes: u64,
) -> MobileResult<ScanStagedPageResult> {
    let state = session_state.inner().clone();
    run_blocking(move || assemble_pdf_output(state.as_ref(), &session_id, &parts, size_bytes)).await
}

/// Hands a finished result to an editor as raw bytes (no base64, no JSON).
#[tauri::command]
pub async fn mobile_scan_read_output(
    session_state: State<'_, Arc<MobileScanState>>,
    session_id: String,
    page_id: String,
) -> MobileResult<tauri::ipc::Response> {
    let state = session_state.inner().clone();
    let bytes = run_blocking(move || {
        let path = state.resolve_page_path(&session_id, &page_id)?;
        fs::read(path).map_err(output_io_err)
    })
    .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Records that a scan PDF was built the old way, whole in WebView memory, and why.
#[tauri::command]
pub async fn mobile_scan_note_pdf_fallback(pages: u32, reason: String) -> MobileResult<OkResult> {
    let reason: String = reason
        .chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect();
    crate::device_log::warn(&format!(
        "scan pdf of {pages} pages built in WebView memory: {reason}"
    ));
    Ok(OkResult { ok: true })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session_with(files: &[(&str, &[u8])]) -> (tempfile::TempDir, MobileScanState, String) {
        let tmp = tempfile::tempdir().unwrap();
        let state = MobileScanState::new(tmp.path().join("scan"));
        let (id, dir, _) = state.ensure_session(None).unwrap();
        for (name, bytes) in files {
            fs::write(dir.join(name), bytes).unwrap();
        }
        (tmp, state, id)
    }

    fn page(id: &str, size: u64) -> ScanPdfPart {
        ScanPdfPart::Page {
            page_id: id.into(),
            size_bytes: size,
        }
    }

    fn bytes(b: &[u8]) -> ScanPdfPart {
        ScanPdfPart::Bytes {
            bytes_base64: B64.encode(b),
        }
    }

    fn names(state: &MobileScanState, id: &str) -> Vec<String> {
        let (_, dir, _) = state.ensure_session(Some(id)).unwrap();
        fs::read_dir(dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().into_string().unwrap())
            .collect()
    }

    #[test]
    fn parts_from_the_renderer_parse_as_pages_or_bytes() {
        let parts: Vec<ScanPdfPart> = serde_json::from_str(
            r#"[{"bytesBase64":"AQI="},{"pageId":"pdf-a.jpg","sizeBytes":3}]"#,
        )
        .unwrap();
        assert_eq!(parts, vec![bytes(&[1, 2]), page("pdf-a.jpg", 3)]);
    }

    #[test]
    fn writes_the_parts_in_order_and_drops_the_staged_pictures() {
        let (_tmp, state, id) = session_with(&[("a.jpg", b"AAA"), ("b.jpg", b"BB")]);
        let parts = [
            bytes(b"<"),
            page("a.jpg", 3),
            bytes(b"|"),
            page("b.jpg", 2),
            bytes(b">"),
        ];
        let done = assemble_pdf_output(&state, &id, &parts, 8).unwrap();
        assert!(done.page_id.ends_with(".pdf"));
        assert_eq!(done.size_bytes, 8);
        let path = state.resolve_page_path(&id, &done.page_id).unwrap();
        assert_eq!(fs::read(path).unwrap(), b"<AAA|BB>");
        assert_eq!(names(&state, &id), vec![done.page_id]);
    }

    #[test]
    fn a_picture_or_total_of_another_size_leaves_no_result_and_keeps_the_pictures() {
        let (_tmp, state, id) = session_with(&[("a.jpg", b"AAA")]);
        for (parts, size) in [(vec![page("a.jpg", 4)], 4), (vec![page("a.jpg", 3)], 9)] {
            let err = assemble_pdf_output(&state, &id, &parts, size).unwrap_err();
            assert_eq!(err.message_key, "mobile.scan.outputMismatch");
            assert_eq!(names(&state, &id), vec!["a.jpg".to_string()]);
        }
    }

    #[test]
    fn a_dropped_session_or_a_path_outside_it_is_refused() {
        let (tmp, state, id) = session_with(&[("a.jpg", b"AAA")]);
        fs::write(tmp.path().join("scan").join("other.jpg"), b"XXX").unwrap();
        assert!(assemble_pdf_output(&state, &id, &[page("../other.jpg", 3)], 3).is_err());
        state.discard_session(&id).unwrap();
        assert!(assemble_pdf_output(&state, &id, &[page("a.jpg", 3)], 3).is_err());
        assert!(!tmp.path().join("scan").join(&id).exists());
    }

    #[test]
    fn a_full_disk_has_its_own_message() {
        let full = output_io_err(io::Error::from(io::ErrorKind::StorageFull));
        assert_eq!(full.message_key, "mobile.scan.storageFull");
        let other = output_io_err(io::Error::from(io::ErrorKind::PermissionDenied));
        assert_eq!(other.message_key, "mobile.scan.ioError");
    }

    #[test]
    fn head_reads_only_what_was_asked() {
        let (_tmp, state, id) = session_with(&[("a.jpg", b"0123456789")]);
        assert_eq!(read_page_head(&state, &id, "a.jpg", 4).unwrap(), b"0123");
        assert_eq!(
            read_page_head(&state, &id, "a.jpg", 99).unwrap(),
            b"0123456789"
        );
    }
}
