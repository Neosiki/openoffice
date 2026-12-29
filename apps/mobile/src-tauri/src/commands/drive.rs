//! Google Drive commands (`crate::drive`). A build without a Google client has no service: its
//! state is `null`, and the screens show nothing about Drive.

use crate::drive::api::DriveErrorKind;
use crate::drive::files::{DriveAnswer, DriveNotice, drive_id_of};
use crate::drive::{DriveEntry, DriveList, DriveService, DriveState, DriveText, ReadRefusal, refused};
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::storage::{MobileDocSession, MobileFileService};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;

/// `None` in a build without a Google client.
pub struct MobileDrive(pub Option<Arc<DriveService>>);

type Drive<'a> = State<'a, MobileDrive>;
type Files<'a> = State<'a, Arc<MobileFileService>>;

fn service(state: &Drive<'_>) -> MobileResult<Arc<DriveService>> {
    state.0.clone().ok_or_else(|| MobileError::new(MobileErrorCode::AuthNotConfigured, "mobile.drive.unavailable"))
}

#[tauri::command]
pub async fn mobile_drive_state(drive: Drive<'_>) -> MobileResult<Option<DriveState>> {
    Ok(drive.0.as_ref().map(|d| d.state()))
}

#[tauri::command]
pub async fn mobile_drive_set_training_ack(drive: Drive<'_>, on: bool) -> MobileResult<DriveState> {
    let drive = service(&drive)?;
    drive.set_training_ack(on)?;
    Ok(drive.state())
}

#[tauri::command]
pub async fn mobile_drive_set_ai_access(drive: Drive<'_>, on: bool) -> MobileResult<DriveState> {
    let drive = service(&drive)?;
    drive.set_ai_access(on)?;
    Ok(drive.state())
}

#[tauri::command]
pub async fn mobile_drive_connect(drive: Drive<'_>) -> MobileResult<DriveState> {
    let drive = service(&drive)?;
    drive.connect().await?;
    Ok(drive.state())
}

#[tauri::command]
pub async fn mobile_drive_disconnect(drive: Drive<'_>) -> MobileResult<DriveState> {
    let drive = service(&drive)?;
    drive.disconnect().await?;
    Ok(drive.state())
}

#[tauri::command]
pub async fn mobile_drive_pick(drive: Drive<'_>) -> MobileResult<Vec<String>> {
    service(&drive)?.pick().await
}

#[tauri::command]
pub async fn mobile_drive_list(
    drive: Drive<'_>,
    text: Option<String>,
    page: Option<String>,
) -> MobileResult<DriveList> {
    service(&drive)?.list(text.as_deref(), page.as_deref()).await
}

#[tauri::command]
pub async fn mobile_drive_open(drive: Drive<'_>, files: Files<'_>, id: String) -> MobileResult<MobileDocSession> {
    let uri = service(&drive)?.open(&id).await?;
    let files = files.inner().clone();
    tauri::async_runtime::spawn_blocking(move || files.open_document_uri(&uri, None))
        .await
        .map_err(|e| MobileError::with_detail(MobileErrorCode::InternalError, "mobile.internalError", e.to_string()))?
}

#[tauri::command]
pub async fn mobile_drive_wake(drive: Drive<'_>) -> MobileResult<()> {
    if let Some(drive) = &drive.0 {
        drive.wake();
    }
    Ok(())
}

#[tauri::command]
pub async fn mobile_drive_take_notices(drive: Drive<'_>) -> MobileResult<Vec<DriveNotice>> {
    Ok(drive.0.as_ref().map(|d| d.take_notices()).unwrap_or_default())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AnswerChoice {
    Overwrite,
    Copy,
    Keep,
    Later,
}

#[tauri::command]
pub async fn mobile_drive_answer(
    drive: Drive<'_>,
    id: u64,
    choice: AnswerChoice,
    copy_suffix: Option<String>,
) -> MobileResult<DriveState> {
    let drive = service(&drive)?;
    let suffix = || copy_suffix.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    drive.files.answer(
        id,
        match choice {
            AnswerChoice::Overwrite => DriveAnswer::Overwrite,
            AnswerChoice::Copy => DriveAnswer::Copy(suffix().unwrap_or_else(|| "(copy)".to_string())),
            AnswerChoice::Keep => DriveAnswer::Keep,
            AnswerChoice::Later => DriveAnswer::Later,
        },
    );
    Ok(drive.state())
}

/// The Drive id of the document a session shows, when it came from Drive.
fn drive_id(files: &MobileFileService, session_id: &str) -> MobileResult<Option<String>> {
    let (_, uri) = files.session_place(session_id)?;
    Ok(uri.as_deref().and_then(drive_id_of).map(str::to_string))
}

/// Removes the copies that Drive has as well; the open document's copy stays.
#[tauri::command]
pub async fn mobile_drive_clear_copies(
    drive: Drive<'_>,
    files: Files<'_>,
    open_session_id: Option<String>,
) -> MobileResult<DriveState> {
    let drive = service(&drive)?;
    let open = open_session_id.and_then(|id| drive_id(&files, &id).ok().flatten());
    drive.files.clear(open.as_deref());
    Ok(drive.state())
}

/// Whether a session shows a document from Drive (the AI gate asks, decision 0085).
#[tauri::command]
pub async fn mobile_drive_is_document(files: Files<'_>, session_id: String) -> MobileResult<bool> {
    Ok(drive_id(&files, &session_id)?.is_some())
}

/// The AI's tools answer with a reason the model can read, not with an error.
#[derive(Debug, Clone, Serialize)]
#[serde(untagged)]
pub enum AiAnswer<T> {
    Ok(T),
    Refused { error: String },
}

fn why(kind: DriveErrorKind) -> &'static str {
    use DriveErrorKind::*;
    match kind {
        NotConnected => "Google Drive is not available now.",
        NotFound => "No such Drive file, or this account cannot see it.",
        Forbidden => "This account may not download that Drive file.",
        TooLarge => "The Drive file is too large to read here.",
        RateLimit => "Google Drive asked to slow down; try again shortly.",
        Network => "Google Drive could not be reached.",
        Disk => "The phone could not keep the Drive file.",
        Unsupported => "That kind of Drive file cannot be read as text.",
    }
}

fn ai_refusal<T>(error: &str) -> AiAnswer<T> {
    AiAnswer::Refused { error: error.to_string() }
}

#[tauri::command]
pub async fn mobile_drive_ai_search(
    drive: Drive<'_>,
    text: String,
    limit: u32,
) -> MobileResult<AiAnswer<Vec<DriveEntry>>> {
    Ok(match service(&drive)?.ai_search(&text, limit).await {
        Ok(hits) => AiAnswer::Ok(hits),
        Err(kind) => ai_refusal(why(kind)),
    })
}

#[tauri::command]
pub async fn mobile_drive_ai_read(drive: Drive<'_>, id: String) -> MobileResult<AiAnswer<DriveText>> {
    Ok(match service(&drive)?.ai_read(&id).await {
        Ok(text) => AiAnswer::Ok(text),
        Err(ReadRefusal::Drive(kind)) => ai_refusal(why(kind)),
        Err(ReadRefusal::Hidden) => ai_refusal(
            "Not read: this file may hold parts its author hides from AI, and the phone cannot take them out. \
             The user can open it on a PC, or remove the hidden marks.",
        ),
        Err(ReadRefusal::Unreadable) => ai_refusal("The Drive file could not be read as text."),
    })
}

#[tauri::command]
pub async fn mobile_drive_ai_pdf(drive: Drive<'_>, token: String) -> MobileResult<tauri::ipc::Response> {
    service(&drive)?.take_pdf(&token).map(tauri::ipc::Response::new).map_err(refused)
}
