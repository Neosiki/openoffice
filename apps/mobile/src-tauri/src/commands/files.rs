use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::hwp::{HwpFixPayload, TabSpot};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use crate::storage::{
    HwpBackupEntry, MobileDocFormat, MobileDocSession, MobileFileService, MobileShareMode,
    PdfStageTarget, ReadFileBytesResult, RecentDocEntry, RecoveryDocument, RecoveryEntry,
    RecoveryState, RestoreBackupResult, RestoreTarget, SaveFileBytesResult, StagedParts, TextProbeResult, TextRangeResult,
};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Runtime, State};

#[derive(Debug, Clone, Serialize)]
pub struct OkResult {
    pub ok: bool,
}

#[tauri::command]
pub async fn mobile_clipboard_text<R: Runtime>(
    app: AppHandle<R>,
    text: Option<String>,
) -> Result<String, String> {
    let bridge = tauri_plugin_ieum_mobile::resolve_file_bridge(&app);
    tauri::async_runtime::spawn_blocking(move || bridge.clipboard_text(text.as_deref()))
        .await
        .map_err(|err| err.to_string())?
}

async fn run_blocking_file_op<T, F>(op: F) -> MobileResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> MobileResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(op)
        .await
        .map_err(|e| MobileError::with_detail(MobileErrorCode::InternalError, "mobile.internalError", e.to_string()))?
}

#[tauri::command]
pub fn mobile_create_untitled_session(
    state: State<'_, Arc<MobileFileService>>,
    format: MobileDocFormat,
) -> MobileResult<MobileDocSession> {
    state.create_untitled_session(format)
}

#[tauri::command]
pub async fn mobile_pick_open_file(
    state: State<'_, Arc<MobileFileService>>,
    exts: Vec<String>,
) -> MobileResult<MobileDocSession> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.pick_open_file(&exts)).await
}

#[tauri::command]
pub async fn mobile_open_recent_doc(
    state: State<'_, Arc<MobileFileService>>,
    id: String,
) -> MobileResult<MobileDocSession> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.open_recent_doc(&id)).await
}

#[tauri::command]
pub async fn mobile_consume_pending_open_intent(
    state: State<'_, Arc<MobileFileService>>,
) -> MobileResult<Option<MobileDocSession>> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.consume_pending_open_intent()).await
}

#[tauri::command]
pub async fn mobile_read_file_bytes(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
) -> MobileResult<ReadFileBytesResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.read_file_bytes(&session_id)).await
}

/// A PDF as raw bytes: as text in an answer they take several times as long to reach the page.
#[tauri::command]
pub async fn mobile_read_pdf_bytes(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
) -> MobileResult<tauri::ipc::Response> {
    let svc = state.inner().clone();
    let bytes = run_blocking_file_op(move || svc.read_pdf_bytes(&session_id)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Debug, Clone, Serialize)]
pub struct PartsBegun {
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PartsLength {
    pub bytes: u64,
}

/// Begins a file that comes piece by piece (`storage/parts.rs`).
#[tauri::command]
pub async fn mobile_parts_begin(
    state: State<'_, Arc<MobileFileService>>,
) -> MobileResult<PartsBegun> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || Ok(PartsBegun { id: svc.parts_begin()? })).await
}

#[tauri::command]
pub async fn mobile_parts_append(
    state: State<'_, Arc<MobileFileService>>,
    id: String,
    offset: u64,
    chunk_base64: String,
) -> MobileResult<PartsLength> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        Ok(PartsLength {
            bytes: svc.parts_append(&id, offset, &chunk_base64)?,
        })
    })
    .await
}

#[tauri::command]
pub async fn mobile_parts_discard(
    state: State<'_, Arc<MobileFileService>>,
    id: String,
) -> MobileResult<OkResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        svc.parts_discard(&id)?;
        Ok(OkResult { ok: true })
    })
    .await
}

/// Copies the PDF of a session among the staged files, from its own file.
#[tauri::command]
pub async fn mobile_parts_copy_document(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
) -> MobileResult<StagedParts> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.parts_copy_document(&session_id)).await
}

fn no_contents() -> MobileError {
    MobileError::with_detail(
        MobileErrorCode::InvalidArgument,
        "mobile.save.missingBytes",
        "neither bytesBase64 nor parts was given",
    )
}

#[tauri::command]
pub async fn mobile_text_probe(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    inline_max_bytes: usize,
) -> MobileResult<TextProbeResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.text_probe(&session_id, inline_max_bytes)).await
}

#[tauri::command]
pub async fn mobile_text_read_range(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    offset: u64,
    length: usize,
) -> MobileResult<TextRangeResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.text_read_range(&session_id, offset, length)).await
}

/// Opens the active protected HWP/HWPX document with a password (see `hwp_unlock`).
#[tauri::command]
pub async fn mobile_hwp_unlock(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    password: String,
) -> MobileResult<ReadFileBytesResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.hwp_unlock(&session_id, password)).await
}

#[tauri::command]
pub async fn mobile_hwp_new_tabs(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    bytes_base64: String,
    format: MobileDocFormat,
) -> MobileResult<Vec<TabSpot>> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.hwp_new_tabs(&session_id, &bytes_base64, format)).await
}

#[tauri::command]
pub async fn mobile_save_file_bytes(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    bytes_base64: Option<String>,
    parts: Option<StagedParts>,
    hwp_fix: Option<HwpFixPayload>,
) -> MobileResult<SaveFileBytesResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || match (parts, bytes_base64) {
        (Some(parts), _) => svc.save_file_from_path(&session_id, &svc.parts_path(&parts)?, hwp_fix),
        (None, Some(bytes)) => svc.save_file_bytes(&session_id, &bytes, hwp_fix),
        (None, None) => Err(no_contents()),
    })
    .await
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn mobile_save_as_file_bytes(
    state: State<'_, Arc<MobileFileService>>,
    session_id: Option<String>,
    suggested_name: String,
    format: MobileDocFormat,
    bytes_base64: Option<String>,
    parts: Option<StagedParts>,
    hwp_fix: Option<HwpFixPayload>,
    forbid_same_target: Option<bool>,
) -> MobileResult<MobileDocSession> {
    let svc = state.inner().clone();
    let forbid_same = forbid_same_target.unwrap_or(false);
    run_blocking_file_op(move || match (parts, bytes_base64) {
        (Some(parts), _) => svc.save_as_file_from_path_with_guard(
            session_id.as_deref(),
            &suggested_name,
            format,
            &svc.parts_path(&parts)?,
            hwp_fix,
            forbid_same,
        ),
        (None, Some(bytes)) => svc.save_as_file_bytes_with_guard(
            session_id.as_deref(),
            &suggested_name,
            format,
            &bytes,
            hwp_fix,
            forbid_same,
        ),
        (None, None) => Err(no_contents()),
    })
    .await
}

#[tauri::command]
pub async fn mobile_share_file(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    suggested_name: String,
    mode: MobileShareMode,
    bytes_base64: Option<String>,
    parts: Option<StagedParts>,
) -> MobileResult<OkResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        match (mode, parts) {
            (MobileShareMode::Edited, Some(parts)) => svc.share_edited_from_path(
                &session_id,
                &suggested_name,
                &svc.parts_path(&parts)?,
            )?,
            _ => svc.share_file(&session_id, &suggested_name, mode, bytes_base64.as_deref())?,
        }
        Ok(OkResult { ok: true })
    })
    .await
}

#[tauri::command]
pub fn mobile_list_recent_docs(
    state: State<'_, Arc<MobileFileService>>,
) -> MobileResult<Vec<RecentDocEntry>> {
    state.list_recent_docs()
}

#[tauri::command]
pub fn mobile_remove_recent_doc(
    state: State<'_, Arc<MobileFileService>>,
    id: String,
) -> MobileResult<OkResult> {
    state.remove_recent_doc(&id)?;
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn mobile_recovery_write(
    state: State<'_, Arc<MobileFileService>>,
    doc_key: String,
    format: MobileDocFormat,
    title: String,
    bytes_base64: Option<String>,
    parts: Option<StagedParts>,
) -> MobileResult<OkResult> {
    match (parts, bytes_base64) {
        (Some(parts), _) => {
            state.recovery_write_from_path(&doc_key, format, &title, &state.parts_path(&parts)?)?
        }
        (None, Some(bytes)) => state.recovery_write(&doc_key, format, &title, &bytes)?,
        (None, None) => return Err(no_contents()),
    }
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn mobile_recovery_list(
    state: State<'_, Arc<MobileFileService>>,
) -> MobileResult<Vec<RecoveryEntry>> {
    state.recovery_list()
}

#[tauri::command]
pub fn mobile_recovery_read(
    state: State<'_, Arc<MobileFileService>>,
    doc_key: String,
) -> MobileResult<String> {
    state.recovery_read(&doc_key)
}

#[tauri::command]
pub fn mobile_recovery_discard(
    state: State<'_, Arc<MobileFileService>>,
    doc_key: String,
) -> MobileResult<OkResult> {
    state.recovery_discard(&doc_key)?;
    Ok(OkResult { ok: true })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryBegun {
    pub copy_id: String,
}

/// Begins a recovery copy that is a document and a log of its edits (`storage/recovery.rs`).
#[tauri::command]
pub async fn mobile_recovery_begin(
    state: State<'_, Arc<MobileFileService>>,
    doc_key: String,
    bytes_base64: Option<String>,
    parts: Option<StagedParts>,
) -> MobileResult<RecoveryBegun> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        let copy_id = match (parts, bytes_base64) {
            (Some(parts), _) => {
                svc.recovery_begin(&doc_key, RecoveryDocument::File(&svc.parts_path(&parts)?))?
            }
            (None, Some(text)) => {
                let bytes = B64.decode(text).map_err(|e| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.decode.base64",
                        e.to_string(),
                    )
                })?;
                svc.recovery_begin(&doc_key, RecoveryDocument::Bytes(&bytes))?
            }
            (None, None) => return Err(no_contents()),
        };
        Ok(RecoveryBegun { copy_id })
    })
    .await
}

#[tauri::command]
pub async fn mobile_recovery_append(
    service: State<'_, Arc<MobileFileService>>,
    doc_key: String,
    copy_id: String,
    offset: u64,
    chunk_base64: String,
    state: Option<RecoveryState>,
) -> MobileResult<PartsLength> {
    let svc = service.inner().clone();
    run_blocking_file_op(move || {
        Ok(PartsLength {
            bytes: svc.recovery_append(&doc_key, &copy_id, offset, &chunk_base64, state.as_ref())?,
        })
    })
    .await
}

#[tauri::command]
pub async fn mobile_recovery_read_document(
    state: State<'_, Arc<MobileFileService>>,
    doc_key: String,
) -> MobileResult<tauri::ipc::Response> {
    let svc = state.inner().clone();
    let bytes = run_blocking_file_op(move || svc.recovery_read_document(&doc_key)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn mobile_recovery_read_edits(
    state: State<'_, Arc<MobileFileService>>,
    doc_key: String,
) -> MobileResult<tauri::ipc::Response> {
    let svc = state.inner().clone();
    let bytes = run_blocking_file_op(move || svc.recovery_read_edits(&doc_key)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn mobile_hwp_backup_list(
    state: State<'_, Arc<MobileFileService>>,
) -> MobileResult<Vec<HwpBackupEntry>> {
    state.hwp_backup_list()
}

#[tauri::command]
pub async fn mobile_hwp_backup_restore(
    state: State<'_, Arc<MobileFileService>>,
    backup_id: String,
    target: RestoreTarget,
) -> MobileResult<RestoreBackupResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || svc.hwp_backup_restore(&backup_id, target)).await
}

#[tauri::command]
pub fn mobile_hwp_backup_delete(
    state: State<'_, Arc<MobileFileService>>,
    backup_id: String,
) -> MobileResult<OkResult> {
    state.hwp_backup_delete(&backup_id)?;
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn mobile_set_openable_formats(
    state: State<'_, Arc<MobileFileService>>,
    exts: Vec<String>,
) -> MobileResult<OkResult> {
    state.set_openable_formats(&exts);
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn mobile_commit_session(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
) -> MobileResult<OkResult> {
    state.commit_session(&session_id);
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn mobile_discard_session(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
) -> MobileResult<OkResult> {
    state.discard_session(&session_id);
    Ok(OkResult { ok: true })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintStageBeginResult {
    pub stage_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintStageAppendResult {
    pub written: usize,
}

#[tauri::command]
pub async fn mobile_print_stage_begin(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
    suggested_name: String,
    target: PdfStageTarget,
    expected_bytes: Option<usize>,
) -> MobileResult<PrintStageBeginResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        let stage_id = svc.print_stage_begin(&session_id, &suggested_name, target, expected_bytes)?;
        Ok(PrintStageBeginResult { stage_id })
    })
    .await
}

#[tauri::command]
pub async fn mobile_print_stage_append(
    state: State<'_, Arc<MobileFileService>>,
    stage_id: String,
    chunk_base64: String,
) -> MobileResult<PrintStageAppendResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        let written = svc.print_stage_append(&stage_id, &chunk_base64)?;
        Ok(PrintStageAppendResult { written })
    })
    .await
}

/// `savedName` is present only for the `save` target: the file name the person picked.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintStageFinishResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved_name: Option<String>,
}

#[tauri::command]
pub async fn mobile_print_stage_finish(
    state: State<'_, Arc<MobileFileService>>,
    stage_id: String,
    session_id: String,
) -> MobileResult<PrintStageFinishResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        let saved_name = svc.print_stage_finish(&stage_id, &session_id)?;
        Ok(PrintStageFinishResult {
            ok: true,
            saved_name,
        })
    })
    .await
}

/// Prints, shares, or saves a PDF staged with the `hold` target; it stays held except after
/// printing. `savedName` as in `mobile_print_stage_finish`.
#[tauri::command]
pub async fn mobile_print_stage_send(
    state: State<'_, Arc<MobileFileService>>,
    stage_id: String,
    session_id: String,
    target: PdfStageTarget,
) -> MobileResult<PrintStageFinishResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        let saved_name = svc.print_stage_send(&stage_id, &session_id, target)?;
        Ok(PrintStageFinishResult {
            ok: true,
            saved_name,
        })
    })
    .await
}

#[tauri::command]
pub fn mobile_print_stage_abort(
    state: State<'_, Arc<MobileFileService>>,
    stage_id: String,
) -> MobileResult<OkResult> {
    state.print_stage_abort(&stage_id);
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub async fn mobile_print_session_pdf(
    state: State<'_, Arc<MobileFileService>>,
    session_id: String,
) -> MobileResult<OkResult> {
    let svc = state.inner().clone();
    run_blocking_file_op(move || {
        svc.print_session_pdf(&session_id)?;
        Ok(OkResult { ok: true })
    })
    .await
}
