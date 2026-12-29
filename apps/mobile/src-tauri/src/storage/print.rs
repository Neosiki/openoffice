//! Chunked PDF staging and native print/share execution for all mobile editors.
//!
//! Large PDFs never travel across the Tauri IPC boundary as one giant base64 string: the
//! WebView opens a stage tied to the active document session, streams 4 MiB chunks into a
//! cache file, and finishes by invoking the OS print spooler (`ieum-tmp/print`), the OS
//! share sheet (`<cache>/shared`), or the system "create file" dialog (save a copy). Protected sessions (encrypted/distribution HWP,
//! encrypted PDF, or encrypted workbooks) are refused here in Rust before any file is written.

use crate::error::{MobileError, MobileErrorCode, MobileResult};
use crate::storage::{LocalSource, MobileDocFormat};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri_plugin_ieum_mobile::fs::{
    NativeFileBridge, NativeFsError, NativeFsErrorKind, PRINT_WORK_RELATIVE_DIR, PickedFile,
    write_new_uri_from_file,
};
use uuid::Uuid;

/// Hard upper bound for a PDF handed over as bytes (32 MiB) to protect low-RAM mobile devices:
/// the WebView holds such a PDF whole. A held PDF (`PdfStageTarget::Hold`) is written page by
/// page and only ever read as a file, so it has no bound (decision 0271).
pub const MAX_PRINT_PDF_BYTES: usize = 32 * 1024 * 1024;
const PDF_MAGIC: &[u8; 5] = b"%PDF-";
const PDF_MIME: &str = "application/pdf";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PdfStageTarget {
    Print,
    Share,
    /// Writes the PDF to a new file the person picks in the system "create file" dialog.
    Save,
    /// Keeps the PDF as a file until it is aborted; `send` prints, shares, or saves it.
    Hold,
}

/// Folder of a held PDF under the share folder until it is first shared.
const HELD_DIR_PREFIX: &str = "held-";
/// Folder of a PDF another app was given: it may still be reading it.
const SHARED_DIR_PREFIX: &str = "pdf-";
/// A shared PDF is deleted at the first app start this long after it was made.
const SHARED_KEEP: Duration = Duration::from_secs(24 * 60 * 60);

/// Snapshot of the session facts Rust needs to enforce protection rules without holding
/// the session mutex while doing disk I/O.
#[derive(Debug, Clone)]
pub struct PrintSessionContext {
    pub session_id: String,
    pub format: MobileDocFormat,
    pub name: String,
    pub uri: Option<String>,
    pub(crate) local: Option<LocalSource>,
    pub encrypted: bool,
    pub distribution: bool,
}

struct ActiveStage {
    session_id: String,
    target: PdfStageTarget,
    suggested_name: String,
    path: PathBuf,
    parent_dir_to_clean: Option<PathBuf>,
    written: usize,
    header_checked: bool,
    /// Another app was given this file: it is left for that app when the stage ends.
    shared: bool,
    /// A `send` is using the file; an abort meanwhile waits for it.
    sending: bool,
    aborted: bool,
}

#[derive(Default)]
pub struct PrintStagingService {
    stages: Mutex<HashMap<String, ActiveStage>>,
}

impl PrintStagingService {
    pub fn new() -> Self {
        Self::default()
    }

    /// Removes leftover staged print files from previous app runs.
    pub fn cleanup_stale_print_dir(&self, cache_dir: &Path) {
        let dir = cache_dir.join(PRINT_WORK_RELATIVE_DIR);
        let Ok(entries) = std::fs::read_dir(&dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let _ = std::fs::remove_dir_all(&path);
            } else {
                let _ = std::fs::remove_file(&path);
            }
        }
    }

    /// Removes PDFs left in the share folder: held ones of earlier runs, which nobody else has,
    /// and shared ones old enough that the app that got them is done.
    pub fn cleanup_stale_shared_pdfs(&self, share_dir: &Path) {
        let Ok(entries) = std::fs::read_dir(share_dir) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let old = || {
                entry
                    .metadata()
                    .and_then(|meta| meta.modified())
                    .ok()
                    .and_then(|at| at.elapsed().ok())
                    .is_some_and(|age| age > SHARED_KEEP)
            };
            if name.starts_with(HELD_DIR_PREFIX) || (name.starts_with(SHARED_DIR_PREFIX) && old()) {
                let _ = std::fs::remove_dir_all(entry.path());
            }
        }
    }

    fn drop_held(&self) {
        let mut guard = self.stages.lock().unwrap();
        guard.retain(|_, stage| {
            let done = stage.target == PdfStageTarget::Hold && !stage.sending;
            if done {
                cleanup_stage_files(stage);
            }
            !done
        });
    }

    /// Starts a chunked PDF upload for printing or sharing.
    pub fn begin(
        &self,
        ctx: &PrintSessionContext,
        suggested_name: &str,
        target: PdfStageTarget,
        expected_bytes: Option<usize>,
        bridge: &dyn NativeFileBridge,
    ) -> MobileResult<String> {
        enforce_session_printable(ctx)?;
        if let Some(expected) = expected_bytes
            && target != PdfStageTarget::Hold
            && expected > MAX_PRINT_PDF_BYTES
        {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.tooLarge",
                format!("PDF exceeds the {MAX_PRINT_PDF_BYTES}-byte mobile print/share limit"),
            ));
        }

        let dirs = bridge.native_dirs().map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.detail)
        })?;
        let pdf_name = sanitize_pdf_name(if suggested_name.trim().is_empty() {
            &ctx.name
        } else {
            suggested_name
        });
        let stage_id = Uuid::new_v4().to_string();

        let (path, parent_dir_to_clean) = match target {
            PdfStageTarget::Print | PdfStageTarget::Save => {
                let print_dir = dirs.cache_dir.join(PRINT_WORK_RELATIVE_DIR);
                std::fs::create_dir_all(&print_dir).map_err(io_err)?;
                (print_dir.join(format!("{stage_id}-{pdf_name}")), None)
            }
            PdfStageTarget::Share => {
                let share_dir = dirs
                    .share_temp_dir
                    .join(format!("{SHARED_DIR_PREFIX}{stage_id}"));
                std::fs::create_dir_all(&share_dir).map_err(io_err)?;
                (share_dir.join(&pdf_name), Some(share_dir))
            }
            PdfStageTarget::Hold => {
                // One at a time: a page that was reloaded meanwhile cannot close the last one.
                self.drop_held();
                let held_dir = dirs
                    .share_temp_dir
                    .join(format!("{HELD_DIR_PREFIX}{stage_id}"));
                std::fs::create_dir_all(&held_dir).map_err(io_err)?;
                (held_dir.join(&pdf_name), Some(held_dir))
            }
        };

        // Pre-create an empty file so append fails fast if storage is unwritable.
        File::create(&path).map_err(io_err)?;

        let mut guard = self.stages.lock().unwrap();
        guard.insert(
            stage_id.clone(),
            ActiveStage {
                session_id: ctx.session_id.clone(),
                target,
                suggested_name: pdf_name,
                path,
                parent_dir_to_clean,
                written: 0,
                header_checked: false,
                shared: false,
                sending: false,
                aborted: false,
            },
        );
        Ok(stage_id)
    }

    /// Appends one base64-encoded chunk to an open stage.
    pub fn append(&self, stage_id: &str, chunk_base64: &str) -> MobileResult<usize> {
        let bytes = B64.decode(chunk_base64).map_err(|e| {
            MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.decode.base64",
                e.to_string(),
            )
        })?;

        let mut guard = self.stages.lock().unwrap();
        let Some(stage) = guard.get_mut(stage_id) else {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.stageNotFound",
                "unknown print stage id",
            ));
        };

        let next_total = stage.written.saturating_add(bytes.len());
        if stage.target != PdfStageTarget::Hold && next_total > MAX_PRINT_PDF_BYTES {
            let removed = guard.remove(stage_id).expect("checked above");
            cleanup_stage_files(&removed);
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.tooLarge",
                format!("PDF exceeds the {MAX_PRINT_PDF_BYTES}-byte mobile print/share limit"),
            ));
        }

        if !stage.header_checked && stage.written + bytes.len() >= PDF_MAGIC.len() {
            let mut prefix = Vec::with_capacity(PDF_MAGIC.len());
            if stage.written > 0 {
                let mut existing = File::open(&stage.path).map_err(io_err)?;
                let mut head = vec![0u8; stage.written.min(PDF_MAGIC.len())];
                existing.read_exact(&mut head).map_err(io_err)?;
                prefix.extend_from_slice(&head);
            }
            let need = PDF_MAGIC.len().saturating_sub(prefix.len());
            prefix.extend_from_slice(&bytes[..need.min(bytes.len())]);
            if prefix.as_slice() != PDF_MAGIC {
                let removed = guard.remove(stage_id).expect("checked above");
                cleanup_stage_files(&removed);
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.print.invalidPdf",
                    "staged bytes do not start with a PDF header",
                ));
            }
            stage.header_checked = true;
        }

        let mut file = OpenOptions::new()
            .append(true)
            .open(&stage.path)
            .map_err(io_err)?;
        file.write_all(&bytes).map_err(io_err)?;
        file.flush().map_err(io_err)?;
        stage.written = next_total;
        Ok(stage.written)
    }

    /// Finalizes the stage and triggers native printing, PDF sharing, or saving a copy.
    /// Returns the picked file name for `Save`, `None` for `Print` and `Share`.
    pub fn finish(
        &self,
        stage_id: &str,
        session_id: &str,
        format: MobileDocFormat,
        bridge: &dyn NativeFileBridge,
    ) -> MobileResult<Option<String>> {
        self.finish_with_target_guard(stage_id, session_id, format, bridge, &|_| false)
    }

    /// Like `finish`; for `Save`, `is_original_target` refuses a picked file that is the open
    /// document itself, so the original is never overwritten.
    pub fn finish_with_target_guard(
        &self,
        stage_id: &str,
        session_id: &str,
        format: MobileDocFormat,
        bridge: &dyn NativeFileBridge,
        is_original_target: &dyn Fn(&PickedFile) -> bool,
    ) -> MobileResult<Option<String>> {
        let stage = {
            let mut guard = self.stages.lock().unwrap();
            let matches_session = guard
                .get(stage_id)
                .is_some_and(|s| s.session_id == session_id);
            if !matches_session {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.print.stageNotFound",
                    "unknown or mismatched print stage",
                ));
            }
            guard.remove(stage_id).expect("checked above")
        };

        if stage.written < PDF_MAGIC.len() || !stage.header_checked {
            cleanup_stage_files(&stage);
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.invalidPdf",
                "staged PDF is empty or missing a PDF header",
            ));
        }

        // Defense-in-depth: refuse encrypted PDFs even if a staged PDF-format session slipped past JS checks.
        if format == MobileDocFormat::Pdf
            && let Err(err) = validate_pdf_file_unencrypted(&stage.path)
        {
            cleanup_stage_files(&stage);
            return Err(err);
        }

        let result = match stage.target {
            PdfStageTarget::Print => bridge
                .print_pdf_from_path(&stage.path, &stage.suggested_name)
                .map(|()| None)
                .map_err(map_print_fs_error),
            PdfStageTarget::Share => bridge
                .share_file_from_path(&stage.path, &stage.suggested_name, PDF_MIME)
                .map(|()| None)
                .map_err(map_print_fs_error),
            PdfStageTarget::Hold => {
                cleanup_stage_files(&stage);
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.print.stageNotFound",
                    "a held PDF is sent, not finished",
                ));
            }
            PdfStageTarget::Save => {
                // The staged file is ours alone: delete it whether saving worked or not.
                let work_dir = stage
                    .path
                    .parent()
                    .map(Path::to_path_buf)
                    .unwrap_or_else(std::env::temp_dir);
                let saved = save_staged_pdf(
                    &stage.path,
                    &stage.suggested_name,
                    &work_dir,
                    bridge,
                    is_original_target,
                );
                cleanup_stage_files(&stage);
                return saved.map(Some);
            }
        };
        if result.is_err() {
            cleanup_stage_files(&stage);
        }
        result
    }

    /// Prints, shares, or saves a held PDF from its file, without loading it. Printing takes the
    /// file and ends the hold; after sharing or saving it can be sent again. Returns the picked
    /// file name for `Save`.
    pub fn send(
        &self,
        stage_id: &str,
        session_id: &str,
        target: PdfStageTarget,
        bridge: &dyn NativeFileBridge,
        is_original_target: &dyn Fn(&PickedFile) -> bool,
    ) -> MobileResult<Option<String>> {
        let (path, name) = {
            let mut guard = self.stages.lock().unwrap();
            let stage = guard
                .get_mut(stage_id)
                .filter(|s| {
                    s.session_id == session_id && s.target == PdfStageTarget::Hold && !s.sending
                })
                .ok_or_else(|| {
                    MobileError::with_detail(
                        MobileErrorCode::InvalidArgument,
                        "mobile.print.stageNotFound",
                        "unknown, mismatched, or busy held PDF",
                    )
                })?;
            if !stage.header_checked {
                return Err(MobileError::with_detail(
                    MobileErrorCode::InvalidArgument,
                    "mobile.print.invalidPdf",
                    "held PDF is empty or missing a PDF header",
                ));
            }
            if target == PdfStageTarget::Share && !stage.shared {
                // Its folder is no longer ours alone. The name stays from now on: the other app
                // may read it again, and sharing twice gives the same file.
                share_folder_of(stage)?;
            }
            stage.sending = true;
            (stage.path.clone(), stage.suggested_name.clone())
        };
        let result = self.send_file(&path, &name, target, bridge, is_original_target);
        let ended = {
            let mut guard = self.stages.lock().unwrap();
            let done = guard.get_mut(stage_id).is_some_and(|stage| {
                stage.sending = false;
                stage.aborted || target == PdfStageTarget::Print
            });
            if done { guard.remove(stage_id) } else { None }
        };
        if let Some(stage) = ended {
            cleanup_stage_files(&stage);
        }
        result
    }

    fn send_file(
        &self,
        path: &Path,
        name: &str,
        target: PdfStageTarget,
        bridge: &dyn NativeFileBridge,
        is_original_target: &dyn Fn(&PickedFile) -> bool,
    ) -> MobileResult<Option<String>> {
        let print_dir = bridge
            .native_dirs()
            .map_err(|e| {
                MobileError::with_detail(
                    MobileErrorCode::InternalError,
                    "mobile.fs.ioError",
                    e.detail,
                )
            })?
            .cache_dir
            .join(PRINT_WORK_RELATIVE_DIR);
        std::fs::create_dir_all(&print_dir).map_err(io_err)?;
        match target {
            PdfStageTarget::Share => bridge
                .share_file_from_path(path, name, PDF_MIME)
                .map(|()| None)
                .map_err(map_print_fs_error),
            PdfStageTarget::Save => {
                save_staged_pdf(path, name, &print_dir, bridge, is_original_target).map(Some)
            }
            PdfStageTarget::Print => {
                // The system prints from the print folder and deletes the file when it is done.
                let dest = print_dir.join(format!("{}-{name}", Uuid::new_v4()));
                std::fs::rename(path, &dest).map_err(io_err)?;
                let printed = bridge
                    .print_pdf_from_path(&dest, name)
                    .map(|()| None)
                    .map_err(map_print_fs_error);
                if printed.is_err() {
                    let _ = std::fs::remove_file(&dest);
                }
                printed
            }
            PdfStageTarget::Hold => Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.stageNotFound",
                "a held PDF can be printed, shared, or saved",
            )),
        }
    }

    /// Cancels an in-flight stage and deletes its temporary file, unless another app was given
    /// it (`cleanup_stale_shared_pdfs` deletes that one later). A file being sent goes after that.
    pub fn abort(&self, stage_id: &str) {
        let removed = {
            let mut guard = self.stages.lock().unwrap();
            match guard.get_mut(stage_id) {
                Some(stage) if stage.sending => {
                    stage.aborted = true;
                    None
                }
                _ => guard.remove(stage_id),
            }
        };
        if let Some(stage) = removed {
            cleanup_stage_files(&stage);
        }
    }

    /// Prints an unmodified PDF session directly from its source file without routing bytes
    /// through the WebView. Encrypted PDFs are refused before invoking the OS print spooler.
    pub fn print_unmodified_session_pdf(
        &self,
        ctx: &PrintSessionContext,
        bridge: &dyn NativeFileBridge,
    ) -> MobileResult<()> {
        if ctx.format != MobileDocFormat::Pdf {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.invalidPdf",
                "direct session printing is only supported for PDF sessions",
            ));
        }
        enforce_session_printable(ctx)?;

        let dirs = bridge.native_dirs().map_err(|e| {
            MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.detail)
        })?;
        let print_dir = dirs.cache_dir.join(PRINT_WORK_RELATIVE_DIR);
        std::fs::create_dir_all(&print_dir).map_err(io_err)?;
        let pdf_name = sanitize_pdf_name(&ctx.name);
        let dest = print_dir.join(format!("{}-{pdf_name}", Uuid::new_v4()));

        let copied = if let Some(local) = &ctx.local {
            let bytes = local.read_bounded(MAX_PRINT_PDF_BYTES)?;
            std::fs::write(&dest, &bytes).map_err(io_err)?;
            bytes.len() as u64
        } else if let Some(uri) = ctx.uri.as_deref() {
            bridge.copy_uri_to_file(uri, &dest).map_err(map_print_fs_error)?
        } else {
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.noOriginalFile",
                "untitled PDF session has no original file on disk",
            ));
        };

        if copied as usize > MAX_PRINT_PDF_BYTES {
            let _ = std::fs::remove_file(&dest);
            return Err(MobileError::with_detail(
                MobileErrorCode::InvalidArgument,
                "mobile.print.tooLarge",
                format!("PDF exceeds the {MAX_PRINT_PDF_BYTES}-byte mobile print limit"),
            ));
        }

        let check = validate_pdf_file_unencrypted(&dest);
        if let Err(err) = check {
            let _ = std::fs::remove_file(&dest);
            return Err(err);
        }

        let res = bridge
            .print_pdf_from_path(&dest, &pdf_name)
            .map_err(map_print_fs_error);
        if res.is_err() {
            let _ = std::fs::remove_file(&dest);
        }
        res
    }
}

/// Checks whether raw PDF bytes carry an `/Encrypt` dictionary entry (indicating a password-
/// or permissions-encrypted PDF). Used by both printing and thumbnail extraction.
pub fn pdf_bytes_have_encrypt_dict(bytes: &[u8]) -> bool {
    const NEEDLE: &[u8] = b"/Encrypt";
    if bytes.len() < NEEDLE.len() {
        return false;
    }
    let mut pos = 0;
    while pos + NEEDLE.len() <= bytes.len() {
        if let Some(rel) = bytes[pos..].windows(NEEDLE.len()).position(|w| w == NEEDLE) {
            let end = pos + rel + NEEDLE.len();
            let next = bytes.get(end).copied();
            // A PDF name token `/Encrypt` ends at whitespace, delimiter, or EOF.
            let is_boundary = match next {
                None => true,
                Some(b) => {
                    b.is_ascii_whitespace()
                        || matches!(b, b'<' | b'>' | b'[' | b']' | b'(' | b')' | b'/' | b'%')
                }
            };
            if is_boundary {
                return true;
            }
            pos = end;
        } else {
            break;
        }
    }
    false
}

/// Asks for a new file through the system "create file" dialog and streams the staged PDF
/// into it. Returns the name the person picked (or the suggested one if none is reported).
fn save_staged_pdf(
    path: &Path,
    suggested_name: &str,
    work_dir: &Path,
    bridge: &dyn NativeFileBridge,
    is_original_target: &dyn Fn(&PickedFile) -> bool,
) -> MobileResult<String> {
    let picked = bridge
        .create_save_file(suggested_name, PDF_MIME)
        .map_err(map_print_fs_error)?;
    if is_original_target(&picked) {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.saveAs.sameAsOriginal",
            "the picked file is the open document; a PDF copy must go to a new file",
        ));
    }
    write_new_uri_from_file(bridge, &picked.uri, path, work_dir)
        .map_err(map_print_fs_error)?;
    Ok(if picked.name.trim().is_empty() {
        suggested_name.to_string()
    } else {
        picked.name
    })
}

fn validate_pdf_file_unencrypted(path: &Path) -> MobileResult<()> {
    let bytes = std::fs::read(path).map_err(io_err)?;
    if bytes.len() < PDF_MAGIC.len() || &bytes[..PDF_MAGIC.len()] != PDF_MAGIC {
        return Err(MobileError::with_detail(
            MobileErrorCode::InvalidArgument,
            "mobile.print.invalidPdf",
            "file does not have a valid PDF header",
        ));
    }
    if pdf_bytes_have_encrypt_dict(&bytes) {
        return Err(MobileError::with_detail(
            MobileErrorCode::PasswordProtected,
            "mobile.print.protectedRefused",
            "encrypted PDF documents cannot be printed through temp files",
        ));
    }
    Ok(())
}

fn enforce_session_printable(ctx: &PrintSessionContext) -> MobileResult<()> {
    if ctx.encrypted || ctx.distribution {
        return Err(MobileError::with_detail(
            MobileErrorCode::PasswordProtected,
            "mobile.print.protectedRefused",
            "encrypted or distribution documents cannot be printed or exported as PDF",
        ));
    }
    Ok(())
}

const KNOWN_DOC_EXTS: &[&str] = &[
    "hwp", "hwpx", "md", "markdown", "txt", "html", "htm", "xlsx", "xlsm", "xls", "csv", "pdf",
    "pptx", "epub", "docx", "odt",
];

/// Ensures a clean, path-safe `.pdf` file name while preserving dots inside versioned stems (e.g. `Report v1.2`).
pub fn sanitize_pdf_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c == '/' || c == '\\' || c == ':' || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    let stem = if trimmed.is_empty() {
        "document"
    } else if let Some((base, ext)) = trimmed.rsplit_once('.') {
        if !base.trim().is_empty()
            && KNOWN_DOC_EXTS.contains(&ext.trim().to_ascii_lowercase().as_str())
        {
            base.trim()
        } else {
            trimmed
        }
    } else {
        trimmed
    };
    format!("{stem}.pdf")
}

/// A new place for a file that another app is given; it is deleted at a start of the app a day later
/// (`cleanup_stale_shared_pdfs`).
pub(crate) fn shared_file_path(share_dir: &Path, suggested_name: &str) -> MobileResult<PathBuf> {
    let dir = share_dir.join(format!("{SHARED_DIR_PREFIX}{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).map_err(io_err)?;
    // as the bridge names a file it is given as bytes: "3/4 test.pdf" keeps all of its name
    let name = suggested_name.replace(['/', '\\'], "_");
    Ok(dir.join(if name.is_empty() { "document.pdf" } else { &name }))
}

/// Moves a held PDF to the folder of files other apps were given.
fn share_folder_of(stage: &mut ActiveStage) -> MobileResult<()> {
    let from = stage.parent_dir_to_clean.clone();
    let moved = from.as_deref().and_then(|dir| {
        let id = dir.file_name()?.to_str()?.strip_prefix(HELD_DIR_PREFIX)?;
        Some((
            dir.with_file_name(format!("{SHARED_DIR_PREFIX}{id}")),
            stage.path.file_name()?.to_owned(),
        ))
    });
    if let (Some(dir), Some((shared_dir, file))) = (from, moved) {
        std::fs::rename(&dir, &shared_dir).map_err(io_err)?;
        stage.path = shared_dir.join(file);
        stage.parent_dir_to_clean = Some(shared_dir);
    }
    stage.shared = true;
    Ok(())
}

fn cleanup_stage_files(stage: &ActiveStage) {
    if stage.shared {
        return;
    }
    let _ = std::fs::remove_file(&stage.path);
    if let Some(dir) = &stage.parent_dir_to_clean {
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// The person can only act on a full device when told so.
fn no_space(detail: impl Into<String>) -> MobileError {
    MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.noSpace", detail)
}

/// Whether a native write failed because the device is full (Android `ENOSPC`, Cocoa 640).
fn says_no_space(detail: &str) -> bool {
    let detail = detail.to_ascii_lowercase();
    ["enospc", "no space left", "code=640", "(os error 28)"]
        .iter()
        .any(|sign| detail.contains(sign))
}

fn io_err(e: std::io::Error) -> MobileError {
    if matches!(
        e.kind(),
        std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded
    ) {
        return no_space(e.to_string());
    }
    MobileError::with_detail(MobileErrorCode::InternalError, "mobile.fs.ioError", e.to_string())
}

fn map_print_fs_error(err: NativeFsError) -> MobileError {
    match err.kind {
        NativeFsErrorKind::UserCancelled => MobileError::with_detail(
            MobileErrorCode::UserCancelled,
            "mobile.userCancelled",
            err.detail,
        ),
        NativeFsErrorKind::PermissionDenied => MobileError::with_detail(
            MobileErrorCode::PermissionDenied,
            "mobile.fs.permissionDenied",
            err.detail,
        ),
        NativeFsErrorKind::ReadOnlyUri => MobileError::with_detail(
            MobileErrorCode::ReadOnlyUri,
            "mobile.fs.readOnlyUri",
            err.detail,
        ),
        NativeFsErrorKind::IoError if says_no_space(&err.detail) => no_space(err.detail),
        NativeFsErrorKind::IoError => MobileError::with_detail(
            MobileErrorCode::InternalError,
            "mobile.fs.ioError",
            err.detail,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::fs::{
        FolderGrantState, HostFileBridge, MockPickedDoc, NativeDirs, NativeFolderEntry,
        NativeHomeError, NativeIncomingBatch, PickedFile, PickedFolder,
    };

    fn sample_pdf() -> Vec<u8> {
        b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n".to_vec()
    }

    fn make_ctx(format: MobileDocFormat, encrypted: bool, distribution: bool) -> PrintSessionContext {
        PrintSessionContext {
            session_id: "sess-1".to_string(),
            format,
            name: "report.hwp".to_string(),
            uri: Some("content://docs/report.hwp".to_string()),
            local: None,
            encrypted,
            distribution,
        }
    }

    #[test]
    fn sanitize_pdf_name_replaces_extension_and_separators() {
        assert_eq!(sanitize_pdf_name("plan.hwpx"), "plan.pdf");
        assert_eq!(sanitize_pdf_name("a/b\\c:d.md"), "a_b_c_d.pdf");
        assert_eq!(sanitize_pdf_name("   "), "document.pdf");
        assert_eq!(sanitize_pdf_name("already.pdf"), "already.pdf");
        assert_eq!(sanitize_pdf_name("Report v1.2"), "Report v1.2.pdf");
    }

    #[test]
    fn refuses_encrypted_and_distribution_sessions_in_rust() {
        let bridge = HostFileBridge::new();
        let svc = PrintStagingService::new();

        let enc = make_ctx(MobileDocFormat::Hwp, true, false);
        let err = svc
            .begin(&enc, "report.pdf", PdfStageTarget::Print, Some(100), &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::PasswordProtected);

        let dist = make_ctx(MobileDocFormat::Hwpx, false, true);
        let err = svc
            .begin(&dist, "report.pdf", PdfStageTarget::Share, Some(100), &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::PasswordProtected);
    }

    #[test]
    fn stages_chunks_and_prints_then_cleans_up_temp_file() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Md, false, false);

        let stage_id = svc
            .begin(&ctx, "notes.md", PdfStageTarget::Print, None, &bridge)
            .unwrap();
        let pdf = sample_pdf();
        svc.append(&stage_id, &B64.encode(&pdf[..10])).unwrap();
        svc.append(&stage_id, &B64.encode(&pdf[10..])).unwrap();
        svc.finish(&stage_id, "sess-1", MobileDocFormat::Md, &bridge).unwrap();

        let jobs = bridge.printed_pdfs();
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].0, "notes.pdf");
        assert_eq!(jobs[0].1, pdf);

        // HostFileBridge removes the staged print file on finish, mirroring native onFinish.
        let print_dir = tmp.path().join(PRINT_WORK_RELATIVE_DIR);
        let remaining: Vec<_> = std::fs::read_dir(&print_dir).unwrap().collect();
        assert!(remaining.is_empty());
    }

    #[test]
    fn stages_chunks_and_shares_pdf_with_pdf_mime() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Html, false, false);

        let stage_id = svc
            .begin(&ctx, "page.html", PdfStageTarget::Share, None, &bridge)
            .unwrap();
        let pdf = sample_pdf();
        svc.append(&stage_id, &B64.encode(&pdf)).unwrap();
        svc.finish(&stage_id, "sess-1", MobileDocFormat::Md, &bridge).unwrap();

        let shared = bridge.last_shared_meta().expect("shared PDF");
        assert_eq!(shared.0, "page.pdf");
        assert_eq!(shared.1, "application/pdf");
        assert_eq!(shared.2, pdf);
    }

    #[test]
    fn rejects_non_pdf_header_and_cleans_stage() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Md, false, false);

        let stage_id = svc
            .begin(&ctx, "fake.pdf", PdfStageTarget::Print, None, &bridge)
            .unwrap();
        let err = svc.append(&stage_id, &B64.encode(b"NOTAPDF")).unwrap_err();
        assert_eq!(err.message_key, "mobile.print.invalidPdf");
        assert!(svc.finish(&stage_id, "sess-1", MobileDocFormat::Md, &bridge).is_err());
    }

    #[test]
    fn rejects_oversized_pdf_on_begin() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwp, false, false);

        let err = svc
            .begin(
                &ctx,
                "huge.pdf",
                PdfStageTarget::Print,
                Some(MAX_PRINT_PDF_BYTES + 1),
                &bridge,
            )
            .unwrap_err();
        assert_eq!(err.message_key, "mobile.print.tooLarge");
    }

    #[test]
    fn direct_session_pdf_print_streams_original_and_blocks_encrypted_pdf() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();

        let plain_uri = "content://docs/plain.pdf";
        bridge.set_next_pick_open(MockPickedDoc {
            uri: plain_uri.to_string(),
            name: "plain.pdf".to_string(),
            bytes: sample_pdf(),
            writable: true,
            ephemeral: false,
        });
        let plain_ctx = PrintSessionContext {
            session_id: "s-plain".to_string(),
            format: MobileDocFormat::Pdf,
            name: "plain.pdf".to_string(),
            uri: Some(plain_uri.to_string()),
            local: None,
            encrypted: false,
            distribution: false,
        };
        svc.print_unmodified_session_pdf(&plain_ctx, &bridge)
            .unwrap();
        assert_eq!(bridge.printed_pdfs().len(), 1);

        let enc_uri = "content://docs/locked.pdf";
        bridge.set_next_pick_open(MockPickedDoc {
            uri: enc_uri.to_string(),
            name: "locked.pdf".to_string(),
            bytes: b"%PDF-1.7\ntrailer << /Root 1 0 R /Encrypt 2 0 R >>\n%%EOF".to_vec(),
            writable: true,
            ephemeral: false,
        });
        let enc_ctx = PrintSessionContext {
            session_id: "s-enc".to_string(),
            format: MobileDocFormat::Pdf,
            name: "locked.pdf".to_string(),
            uri: Some(enc_uri.to_string()),
            local: None,
            encrypted: false,
            distribution: false,
        };
        let err = svc
            .print_unmodified_session_pdf(&enc_ctx, &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::PasswordProtected);
        assert_eq!(bridge.printed_pdfs().len(), 1);
    }

    /// Wraps the host bridge to record "create file" requests and optionally report a cancel.
    struct SaveDialogBridge {
        inner: HostFileBridge,
        cancel: bool,
        picked_name: Option<String>,
        save_requests: Mutex<Vec<(String, String)>>,
        picked_uris: Mutex<Vec<String>>,
    }

    impl SaveDialogBridge {
        fn new(cache: &Path, cancel: bool, picked_name: Option<&str>) -> Self {
            let inner = HostFileBridge::new();
            inner.set_cache_dir(cache);
            Self {
                inner,
                cancel,
                picked_name: picked_name.map(str::to_string),
                save_requests: Mutex::new(Vec::new()),
                picked_uris: Mutex::new(Vec::new()),
            }
        }
    }

    impl NativeFileBridge for SaveDialogBridge {
        fn pick_open_file(&self, exts: &[String]) -> Result<PickedFile, NativeFsError> {
            self.inner.pick_open_file(exts)
        }
        fn create_save_file(
            &self,
            suggested_name: &str,
            mime: &str,
        ) -> Result<PickedFile, NativeFsError> {
            self.save_requests
                .lock()
                .unwrap()
                .push((suggested_name.to_string(), mime.to_string()));
            if self.cancel {
                return Err(NativeFsError::new(NativeFsErrorKind::UserCancelled, "closed"));
            }
            let mut picked = self.inner.create_save_file(suggested_name, mime)?;
            if let Some(name) = &self.picked_name {
                picked.name = name.clone();
            }
            self.picked_uris.lock().unwrap().push(picked.uri.clone());
            Ok(picked)
        }
        fn open_persistent_uri(&self, uri: &str) -> Result<PickedFile, NativeFsError> {
            self.inner.open_persistent_uri(uri)
        }
        fn read_uri_bytes(&self, uri: &str) -> Result<Vec<u8>, NativeFsError> {
            self.inner.read_uri_bytes(uri)
        }
        fn write_uri_bytes_atomic(&self, uri: &str, bytes: &[u8]) -> Result<(), NativeFsError> {
            self.inner.write_uri_bytes_atomic(uri, bytes)
        }
        fn share_file_bytes(
            &self,
            suggested_name: &str,
            mime: &str,
            bytes: &[u8],
        ) -> Result<(), NativeFsError> {
            self.inner.share_file_bytes(suggested_name, mime, bytes)
        }
        fn copy_uri_to_file(&self, uri: &str, dest: &Path) -> Result<u64, NativeFsError> {
            self.inner.copy_uri_to_file(uri, dest)
        }
        fn stream_file_to_uri(&self, uri: &str, src: &Path) -> Result<u64, NativeFsError> {
            self.inner.stream_file_to_uri(uri, src)
        }
        fn take_pending_open_intent(&self) -> Option<PickedFile> {
            self.inner.take_pending_open_intent()
        }
        fn pick_folder(&self) -> Result<PickedFolder, NativeHomeError> {
            self.inner.pick_folder()
        }
        fn release_folder(&self, folder_uri: &str) -> Result<(), NativeHomeError> {
            self.inner.release_folder(folder_uri)
        }
        fn check_folder_grant(&self, folder_uri: &str) -> FolderGrantState {
            self.inner.check_folder_grant(folder_uri)
        }
        fn list_folder(
            &self,
            folder_uri: &str,
            sub_path: &[String],
        ) -> Result<Vec<NativeFolderEntry>, NativeHomeError> {
            self.inner.list_folder(folder_uri, sub_path)
        }
        fn rename_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
            self.inner.rename_document(uri, new_name)
        }
        fn copy_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
            self.inner.copy_document(uri, new_name)
        }
        fn delete_document(&self, uri: &str) -> Result<(), NativeHomeError> {
            self.inner.delete_document(uri)
        }
        fn share_files(&self, uris: &[String]) -> Result<(), NativeHomeError> {
            self.inner.share_files(uris)
        }
        fn take_incoming_batch(&self) -> Option<NativeIncomingBatch> {
            self.inner.take_incoming_batch()
        }
        fn set_keep_screen_on(&self, on: bool) -> Result<(), NativeHomeError> {
            self.inner.set_keep_screen_on(on)
        }
        fn open_external_url(&self, url: &str) -> Result<(), NativeHomeError> {
            self.inner.open_external_url(url)
        }
        fn native_dirs(&self) -> Result<NativeDirs, NativeHomeError> {
            self.inner.native_dirs()
        }
    }

    fn print_dir_is_empty(cache: &Path) -> bool {
        let dir = cache.join(PRINT_WORK_RELATIVE_DIR);
        match std::fs::read_dir(&dir) {
            Ok(entries) => entries.count() == 0,
            Err(_) => true,
        }
    }

    #[test]
    fn save_is_refused_for_encrypted_and_distribution_sessions() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, None);
        let svc = PrintStagingService::new();

        let enc = make_ctx(MobileDocFormat::Hwp, true, false);
        let err = svc
            .begin(&enc, "report.pdf", PdfStageTarget::Save, Some(100), &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::PasswordProtected);

        let dist = make_ctx(MobileDocFormat::Hwpx, false, true);
        let err = svc
            .begin(&dist, "report.pdf", PdfStageTarget::Save, Some(100), &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::PasswordProtected);
        assert!(bridge.save_requests.lock().unwrap().is_empty());
    }

    #[test]
    fn save_rejects_oversized_and_non_pdf_bytes() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, None);
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Md, false, false);

        let err = svc
            .begin(&ctx, "big.md", PdfStageTarget::Save, Some(MAX_PRINT_PDF_BYTES + 1), &bridge)
            .unwrap_err();
        assert_eq!(err.message_key, "mobile.print.tooLarge");

        let stage_id = svc
            .begin(&ctx, "fake.md", PdfStageTarget::Save, None, &bridge)
            .unwrap();
        let err = svc.append(&stage_id, &B64.encode(b"NOTAPDF")).unwrap_err();
        assert_eq!(err.message_key, "mobile.print.invalidPdf");
        assert!(print_dir_is_empty(tmp.path()));
        assert!(bridge.save_requests.lock().unwrap().is_empty());
    }

    #[test]
    fn save_refuses_encrypted_pdf_bytes_for_pdf_sessions() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, None);
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Pdf, false, false);

        let stage_id = svc
            .begin(&ctx, "locked.pdf", PdfStageTarget::Save, None, &bridge)
            .unwrap();
        svc.append(
            &stage_id,
            &B64.encode(b"%PDF-1.7\ntrailer << /Root 1 0 R /Encrypt 2 0 R >>\n%%EOF"),
        )
        .unwrap();
        let err = svc
            .finish(&stage_id, "sess-1", MobileDocFormat::Pdf, &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::PasswordProtected);
        assert!(bridge.save_requests.lock().unwrap().is_empty());
        assert!(print_dir_is_empty(tmp.path()));
    }

    #[test]
    fn save_cancel_returns_user_cancelled_and_deletes_temp_file() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), true, None);
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwp, false, false);

        let stage_id = svc
            .begin(&ctx, "", PdfStageTarget::Save, None, &bridge)
            .unwrap();
        svc.append(&stage_id, &B64.encode(sample_pdf())).unwrap();
        let err = svc
            .finish(&stage_id, "sess-1", MobileDocFormat::Hwp, &bridge)
            .unwrap_err();
        assert_eq!(err.code, MobileErrorCode::UserCancelled);
        assert_eq!(
            bridge.save_requests.lock().unwrap().as_slice(),
            &[("report.pdf".to_string(), "application/pdf".to_string())]
        );
        assert!(print_dir_is_empty(tmp.path()));
    }

    #[test]
    fn save_writes_staged_bytes_to_picked_file_and_returns_picked_name() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, Some("My report (1).pdf"));
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwpx, false, false);

        let stage_id = svc
            .begin(&ctx, "plan v1.2.hwpx", PdfStageTarget::Save, None, &bridge)
            .unwrap();
        let pdf = sample_pdf();
        svc.append(&stage_id, &B64.encode(&pdf[..3])).unwrap();
        svc.append(&stage_id, &B64.encode(&pdf[3..])).unwrap();
        let saved = svc
            .finish(&stage_id, "sess-1", MobileDocFormat::Hwpx, &bridge)
            .unwrap();
        assert_eq!(saved.as_deref(), Some("My report (1).pdf"));

        assert_eq!(
            bridge.save_requests.lock().unwrap().as_slice(),
            &[("plan v1.2.pdf".to_string(), "application/pdf".to_string())]
        );
        let uri = bridge.picked_uris.lock().unwrap()[0].clone();
        assert_eq!(bridge.inner.read_stored_uri(&uri).unwrap(), pdf);
        // The original document was never written and nothing was printed or shared.
        assert!(bridge.inner.read_stored_uri("content://docs/report.hwp").is_none());
        assert!(bridge.inner.printed_pdfs().is_empty());
        assert!(bridge.inner.last_shared_meta().is_none());
        assert!(print_dir_is_empty(tmp.path()));
    }

    #[test]
    fn save_falls_back_to_suggested_name_when_picker_reports_none() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, Some("  "));
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Md, false, false);

        let stage_id = svc
            .begin(&ctx, "notes.md", PdfStageTarget::Save, None, &bridge)
            .unwrap();
        svc.append(&stage_id, &B64.encode(sample_pdf())).unwrap();
        let saved = svc
            .finish(&stage_id, "sess-1", MobileDocFormat::Md, &bridge)
            .unwrap();
        assert_eq!(saved.as_deref(), Some("notes.pdf"));
    }

    #[test]
    fn save_refuses_the_open_original_as_target_and_keeps_it_untouched() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, None);
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Pdf, false, false);

        let stage_id = svc
            .begin(&ctx, "report.pdf", PdfStageTarget::Save, None, &bridge)
            .unwrap();
        svc.append(&stage_id, &B64.encode(sample_pdf())).unwrap();
        let err = svc
            .finish_with_target_guard(&stage_id, "sess-1", MobileDocFormat::Pdf, &bridge, &|_| true)
            .unwrap_err();
        assert_eq!(err.message_key, "mobile.saveAs.sameAsOriginal");
        let uri = bridge.picked_uris.lock().unwrap()[0].clone();
        assert!(bridge.inner.read_stored_uri(&uri).unwrap().is_empty());
        assert!(print_dir_is_empty(tmp.path()));
    }

    #[test]
    fn print_and_share_finish_report_no_saved_name() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Md, false, false);

        for target in [PdfStageTarget::Print, PdfStageTarget::Share] {
            let stage_id = svc.begin(&ctx, "a.md", target, None, &bridge).unwrap();
            svc.append(&stage_id, &B64.encode(sample_pdf())).unwrap();
            let saved = svc
                .finish(&stage_id, "sess-1", MobileDocFormat::Md, &bridge)
                .unwrap();
            assert_eq!(saved, None);
        }
    }

    fn held(
        svc: &PrintStagingService,
        ctx: &PrintSessionContext,
        bridge: &dyn NativeFileBridge,
    ) -> String {
        let id = svc
            .begin(ctx, "long report.hwpx", PdfStageTarget::Hold, None, bridge)
            .unwrap();
        svc.append(&id, &B64.encode(sample_pdf())).unwrap();
        id
    }

    fn names_in(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .map(|entries| {
                entries
                    .flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default()
    }

    #[test]
    fn a_held_pdf_has_no_size_bound() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwp, false, false);
        let id = svc
            .begin(&ctx, "a.hwp", PdfStageTarget::Hold, Some(MAX_PRINT_PDF_BYTES * 2), &bridge)
            .unwrap();
        svc.append(&id, &B64.encode(sample_pdf())).unwrap();
        let chunk = B64.encode(vec![b' '; 3 * 1024 * 1024]);
        let mut written = 0;
        for _ in 0..12 {
            written = svc.append(&id, &chunk).unwrap();
        }
        assert!(written > MAX_PRINT_PDF_BYTES);
        svc.abort(&id);
        assert!(names_in(&tmp.path().join("shared")).is_empty());

        // The same amount as bytes for one target is still refused.
        let id = svc.begin(&ctx, "a.hwp", PdfStageTarget::Share, None, &bridge).unwrap();
        svc.append(&id, &B64.encode(sample_pdf())).unwrap();
        let refused = (0..12).find_map(|_| svc.append(&id, &chunk).err()).unwrap();
        assert_eq!(refused.message_key, "mobile.print.tooLarge");
    }

    #[test]
    fn a_held_pdf_is_saved_and_shared_more_than_once_and_left_for_the_app_that_got_it() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, None);
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwpx, false, false);
        let id = held(&svc, &ctx, &bridge);
        let shared_dir = tmp.path().join("shared");
        assert_eq!(names_in(&shared_dir), vec![format!("held-{id}")]);

        for _ in 0..2 {
            let saved = svc
                .send(&id, "sess-1", PdfStageTarget::Save, &bridge, &|_| false)
                .unwrap();
            assert_eq!(saved.as_deref(), Some("long report.pdf"));
            let uri = bridge.picked_uris.lock().unwrap().last().unwrap().clone();
            assert_eq!(bridge.inner.read_stored_uri(&uri).unwrap(), sample_pdf());
        }
        assert!(print_dir_is_empty(tmp.path()));

        for _ in 0..2 {
            svc.send(&id, "sess-1", PdfStageTarget::Share, &bridge, &|_| false)
                .unwrap();
            let shared = bridge.inner.last_shared_meta().unwrap();
            assert_eq!((shared.0.as_str(), shared.2), ("long report.pdf", sample_pdf()));
        }
        svc.abort(&id);
        assert_eq!(names_in(&shared_dir), vec![format!("pdf-{id}")]);
        assert!(svc.send(&id, "sess-1", PdfStageTarget::Save, &bridge, &|_| false).is_err());
    }

    #[test]
    fn closing_an_unshared_held_pdf_deletes_it_and_printing_takes_it() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwp, false, false);
        let shared_dir = tmp.path().join("shared");

        let id = held(&svc, &ctx, &bridge);
        svc.abort(&id);
        assert!(names_in(&shared_dir).is_empty());

        let id = held(&svc, &ctx, &bridge);
        svc.send(&id, "sess-1", PdfStageTarget::Print, &bridge, &|_| false)
            .unwrap();
        assert_eq!(bridge.printed_pdfs().last().unwrap().1, sample_pdf());
        assert!(names_in(&shared_dir).is_empty());
        assert!(print_dir_is_empty(tmp.path()));
    }

    #[test]
    fn a_held_pdf_belongs_to_its_session_and_never_replaces_the_original() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = SaveDialogBridge::new(tmp.path(), false, None);
        let svc = PrintStagingService::new();
        let locked = make_ctx(MobileDocFormat::Hwp, true, false);
        let refused = svc
            .begin(&locked, "a.hwp", PdfStageTarget::Hold, None, &bridge)
            .unwrap_err();
        assert_eq!(refused.code, MobileErrorCode::PasswordProtected);

        let ctx = make_ctx(MobileDocFormat::Hwp, false, false);
        let id = held(&svc, &ctx, &bridge);
        assert!(svc.send(&id, "other", PdfStageTarget::Save, &bridge, &|_| false).is_err());
        let same = svc
            .send(&id, "sess-1", PdfStageTarget::Save, &bridge, &|_| true)
            .unwrap_err();
        assert_eq!(same.message_key, "mobile.saveAs.sameAsOriginal");
        // It is still there for another try.
        svc.send(&id, "sess-1", PdfStageTarget::Save, &bridge, &|_| false)
            .unwrap();
    }

    #[test]
    fn the_next_start_deletes_held_pdfs_and_keeps_ones_just_shared() {
        let tmp = tempfile::tempdir().unwrap();
        let bridge = HostFileBridge::new();
        bridge.set_cache_dir(tmp.path());
        let svc = PrintStagingService::new();
        let ctx = make_ctx(MobileDocFormat::Hwp, false, false);
        let dropped = held(&svc, &ctx, &bridge);
        let given = held(&svc, &ctx, &bridge);
        svc.send(&given, "sess-1", PdfStageTarget::Share, &bridge, &|_| false)
            .unwrap();
        // A new one takes the place of the last.
        let left = held(&svc, &ctx, &bridge);
        assert!(svc.append(&dropped, "").is_err());
        let shared_dir = tmp.path().join("shared");
        std::fs::create_dir_all(shared_dir.join("orig-1")).unwrap();
        assert_eq!(names_in(&shared_dir).len(), 3);

        PrintStagingService::new().cleanup_stale_shared_pdfs(&shared_dir);
        let mut rest = names_in(&shared_dir);
        rest.sort();
        assert_eq!(rest, vec!["orig-1".to_string(), format!("pdf-{given}")]);
        assert!(!rest.contains(&format!("held-{left}")));
    }

    #[test]
    fn a_full_device_is_told_apart() {
        let full = io_err(std::io::Error::from(std::io::ErrorKind::StorageFull));
        assert_eq!(full.message_key, "mobile.fs.noSpace");
        let native = NativeFsError::new(
            NativeFsErrorKind::IoError,
            "write failed: ENOSPC (No space left on device)",
        );
        assert_eq!(map_print_fs_error(native).message_key, "mobile.fs.noSpace");
        let other = NativeFsError::new(NativeFsErrorKind::IoError, "write failed: EIO");
        assert_eq!(map_print_fs_error(other).message_key, "mobile.fs.ioError");
    }

    #[test]
    fn stage_target_serializes_lowercase_including_save() {
        assert_eq!(serde_json::to_string(&PdfStageTarget::Save).unwrap(), "\"save\"");
        let parsed: PdfStageTarget = serde_json::from_str("\"save\"").unwrap();
        assert_eq!(parsed, PdfStageTarget::Save);
    }
}
