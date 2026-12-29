//! The platform's file bridge, with Drive documents answered here. A Drive document has the
//! address `ieum-drive:<Drive id>` and lies in the app's data folder; every editor reads and saves
//! it like any other document, and a save is what sends it to Drive (`files.rs`).

use crate::drive::files::{DriveFiles, drive_id_of};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri_plugin_ieum_mobile::app_update::PlayUpdateStatus;
use tauri_plugin_ieum_mobile::fs::{
    DeviceDocsAccess, FolderGrantState, INCOMING_RELATIVE_DIR, NativeDeviceDoc, NativeDirs, NativeFileBridge,
    NativeFolderEntry, NativeFsError, NativeFsErrorKind, NativeHomeError, NativeHomeErrorKind,
    NativeIncomingBatch, NativePdfTextResult, NativeWalkedFile, PickedFile, PickedFolder,
};
use tauri_plugin_ieum_mobile::input_access::InputAccess;

pub struct DriveFileBridge {
    inner: Arc<dyn NativeFileBridge>,
    files: Arc<DriveFiles>,
}

fn io_error(e: std::io::Error) -> NativeFsError {
    NativeFsError::new(NativeFsErrorKind::IoError, e.to_string())
}

/// Drive documents are renamed, copied and deleted in Drive, not from the phone's lists.
fn only_in_drive() -> NativeHomeError {
    NativeHomeError::new(NativeHomeErrorKind::NotSupportedHere, "a Google Drive document")
}

impl DriveFileBridge {
    pub fn new(inner: Arc<dyn NativeFileBridge>, files: Arc<DriveFiles>) -> Self {
        Self { inner, files }
    }

    fn local(&self, id: &str) -> Result<PathBuf, NativeFsError> {
        self.files.local_path(id).ok_or_else(|| {
            NativeFsError::new(NativeFsErrorKind::PermissionDenied, "the Drive document is not on this phone")
        })
    }
}

impl NativeFileBridge for DriveFileBridge {
    fn open_persistent_uri(&self, uri: &str) -> Result<PickedFile, NativeFsError> {
        let Some(id) = drive_id_of(uri) else {
            return self.inner.open_persistent_uri(uri);
        };
        let name = self.files.reopen(id).ok_or_else(|| {
            NativeFsError::new(NativeFsErrorKind::PermissionDenied, "the Drive document is not on this phone")
        })?;
        Ok(PickedFile { uri: uri.to_string(), name, writable: true, ephemeral: false })
    }

    fn read_uri_bytes(&self, uri: &str) -> Result<Vec<u8>, NativeFsError> {
        match drive_id_of(uri) {
            Some(id) => std::fs::read(self.local(id)?).map_err(io_error),
            None => self.inner.read_uri_bytes(uri),
        }
    }

    fn read_uri_bytes_bounded(&self, uri: &str, max_bytes: usize) -> Result<Option<Vec<u8>>, NativeFsError> {
        let Some(id) = drive_id_of(uri) else {
            return self.inner.read_uri_bytes_bounded(uri, max_bytes);
        };
        let path = self.local(id)?;
        if std::fs::metadata(&path).map_err(io_error)?.len() > max_bytes as u64 {
            return Ok(None);
        }
        std::fs::read(path).map(Some).map_err(io_error)
    }

    fn write_uri_bytes_atomic(&self, uri: &str, bytes: &[u8]) -> Result<(), NativeFsError> {
        match drive_id_of(uri) {
            Some(id) => self.files.write(id, |to| std::fs::write(to, bytes)).map_err(io_error),
            None => self.inner.write_uri_bytes_atomic(uri, bytes),
        }
    }

    fn copy_uri_to_file(&self, uri: &str, dest: &Path) -> Result<u64, NativeFsError> {
        match drive_id_of(uri) {
            Some(id) => std::fs::copy(self.local(id)?, dest).map_err(io_error),
            None => self.inner.copy_uri_to_file(uri, dest),
        }
    }

    fn stream_file_to_uri(&self, uri: &str, src: &Path) -> Result<u64, NativeFsError> {
        let Some(id) = drive_id_of(uri) else {
            return self.inner.stream_file_to_uri(uri, src);
        };
        self.files.write(id, |to| std::fs::copy(src, to).map(|_| ())).map_err(io_error)?;
        std::fs::metadata(src).map(|m| m.len()).map_err(io_error)
    }

    fn rename_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
        match drive_id_of(uri) {
            Some(_) => Err(only_in_drive()),
            None => self.inner.rename_document(uri, new_name),
        }
    }

    fn copy_document(&self, uri: &str, new_name: &str) -> Result<String, NativeHomeError> {
        match drive_id_of(uri) {
            Some(_) => Err(only_in_drive()),
            None => self.inner.copy_document(uri, new_name),
        }
    }

    fn delete_document(&self, uri: &str) -> Result<(), NativeHomeError> {
        match drive_id_of(uri) {
            Some(_) => Err(only_in_drive()),
            None => self.inner.delete_document(uri),
        }
    }

    /// The share sheet takes files from the app cache only: Drive documents go there first.
    fn share_files(&self, uris: &[String]) -> Result<(), NativeHomeError> {
        let mut items = Vec::with_capacity(uris.len());
        for uri in uris {
            let Some(id) = drive_id_of(uri) else {
                items.push(uri.clone());
                continue;
            };
            let from = self.local(id).map_err(NativeHomeError::from)?;
            let folder = self
                .inner
                .native_dirs()?
                .cache_dir
                .join(INCOMING_RELATIVE_DIR)
                .join(format!("drive-{}", uuid::Uuid::new_v4()));
            let to = folder.join(from.file_name().unwrap_or_default());
            std::fs::create_dir_all(&folder)
                .and_then(|()| std::fs::copy(&from, &to))
                .map_err(|e| NativeHomeError::new(NativeHomeErrorKind::IoError, e.to_string()))?;
            items.push(to.to_string_lossy().to_string());
        }
        self.inner.share_files(&items)
    }

    // --- Everything else is the platform's. A method of the trait that is missing here would answer
    // with the trait's default instead of the platform (the test below counts them). ---

    fn clipboard_text(&self, text: Option<&str>) -> Result<String, String> {
        self.inner.clipboard_text(text)
    }
    fn pick_open_file(&self, exts: &[String]) -> Result<PickedFile, NativeFsError> {
        self.inner.pick_open_file(exts)
    }
    fn create_save_file(&self, suggested_name: &str, mime: &str) -> Result<PickedFile, NativeFsError> {
        self.inner.create_save_file(suggested_name, mime)
    }
    fn share_file_bytes(&self, suggested_name: &str, mime: &str, bytes: &[u8]) -> Result<(), NativeFsError> {
        self.inner.share_file_bytes(suggested_name, mime, bytes)
    }
    fn take_pending_open_intent(&self) -> Option<PickedFile> {
        self.inner.take_pending_open_intent()
    }
    fn enqueue_incoming_url(&self, url: &str, open_in_place: bool) -> bool {
        self.inner.enqueue_incoming_url(url, open_in_place)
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
    fn check_folder_grant_with_refresh(&self, folder_uri: &str) -> (FolderGrantState, Option<String>) {
        self.inner.check_folder_grant_with_refresh(folder_uri)
    }
    fn list_folder(&self, folder_uri: &str, sub_path: &[String]) -> Result<Vec<NativeFolderEntry>, NativeHomeError> {
        self.inner.list_folder(folder_uri, sub_path)
    }
    fn take_incoming_batch(&self) -> Option<NativeIncomingBatch> {
        self.inner.take_incoming_batch()
    }
    fn set_keep_screen_on(&self, on: bool) -> Result<(), NativeHomeError> {
        self.inner.set_keep_screen_on(on)
    }
    fn set_app_theme(&self, theme: &str) -> Result<(), NativeHomeError> {
        self.inner.set_app_theme(theme)
    }
    fn input_access(&self) -> InputAccess {
        self.inner.input_access()
    }
    fn play_update_status(&self) -> PlayUpdateStatus {
        self.inner.play_update_status()
    }
    fn start_play_update(&self) -> Result<(), NativeHomeError> {
        self.inner.start_play_update()
    }
    fn store_region(&self) -> Option<String> {
        self.inner.store_region()
    }
    fn open_external_url(&self, url: &str) -> Result<(), NativeHomeError> {
        self.inner.open_external_url(url)
    }
    fn native_dirs(&self) -> Result<NativeDirs, NativeHomeError> {
        self.inner.native_dirs()
    }
    fn print_pdf_from_path(&self, path: &Path, job_name: &str) -> Result<(), NativeFsError> {
        self.inner.print_pdf_from_path(path, job_name)
    }
    fn share_file_from_path(&self, path: &Path, suggested_name: &str, mime: &str) -> Result<(), NativeFsError> {
        self.inner.share_file_from_path(path, suggested_name, mime)
    }
    fn render_pdf_thumbnail(&self, src: &Path, dest_png: &Path, max_px: u32) -> Result<bool, NativeFsError> {
        self.inner.render_pdf_thumbnail(src, dest_png, max_px)
    }
    fn device_docs_access(&self) -> DeviceDocsAccess {
        self.inner.device_docs_access()
    }
    fn request_device_docs_access(&self) -> DeviceDocsAccess {
        self.inner.request_device_docs_access()
    }
    fn list_device_docs(&self, exts: &[String]) -> Result<Vec<NativeDeviceDoc>, NativeHomeError> {
        self.inner.list_device_docs(exts)
    }
    fn walk_folder_tree(
        &self,
        folder_uri: &str,
        sub_path: &[String],
        exts: &[String],
    ) -> Result<Vec<NativeWalkedFile>, NativeHomeError> {
        self.inner.walk_folder_tree(folder_uri, sub_path, exts)
    }
    fn extract_pdf_pages(&self, src: &Path) -> Result<Option<NativePdfTextResult>, NativeFsError> {
        self.inner.extract_pdf_pages(src)
    }
    fn exclude_from_backup(&self, path: &Path) -> Result<(), NativeFsError> {
        self.inner.exclude_from_backup(path)
    }
}

#[cfg(test)]
mod tests {
    fn methods(source: &str, from: &str) -> std::collections::BTreeSet<String> {
        let body = &source[source.find(from).unwrap()..];
        let body = &body[..body.find("\n}").unwrap()];
        body.lines()
            .filter_map(|line| line.strip_prefix("    fn "))
            .map(|rest| rest.split('(').next().unwrap().to_string())
            .collect()
    }

    #[test]
    fn every_method_of_the_platform_bridge_is_passed_on() {
        let platform = include_str!("../../plugins/tauri-plugin-ieum-mobile/src/fs.rs");
        assert_eq!(
            methods(include_str!("bridge.rs"), "impl NativeFileBridge for DriveFileBridge"),
            methods(platform, "pub trait NativeFileBridge"),
        );
    }
}
