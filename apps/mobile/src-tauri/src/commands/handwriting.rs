//! Handwriting to text: passes on what the web side asks, after a look at the strokes. A rejection
//! is one of `HandwritingRefusal`'s words.

use std::sync::Arc;

use tauri::{AppHandle, Runtime};
use tauri_plugin_ieum_mobile::handwriting::{
    HandwritingRefusal, HandwritingState, InkArea, InkLine, InkReading, InkStroke,
    NativeHandwritingBridge,
};
use tauri_plugin_ieum_mobile::resolve_handwriting_bridge;

type Answer<T> = Result<T, HandwritingRefusal>;

/// The native call blocks, for minutes while a model is fetched.
async fn ask<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    question: impl FnOnce(&dyn NativeHandwritingBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    with(resolve_handwriting_bridge(app), question).await
}

async fn with<T: Send + 'static>(
    bridge: Arc<dyn NativeHandwritingBridge>,
    question: impl FnOnce(&dyn NativeHandwritingBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || question(bridge.as_ref()))
        .await
        .unwrap_or(Err(HandwritingRefusal::Failed))
}

#[tauri::command]
pub async fn mobile_handwriting_state<R: Runtime>(app: AppHandle<R>) -> Answer<HandwritingState> {
    ask(&app, |b| b.state()).await
}

#[tauri::command]
pub async fn mobile_handwriting_download<R: Runtime>(
    app: AppHandle<R>,
    tag: String,
    wifi_only: bool,
) -> Answer<()> {
    ask(&app, move |b| b.download(&tag, wifi_only)).await
}

#[tauri::command]
pub async fn mobile_handwriting_remove<R: Runtime>(app: AppHandle<R>, tag: String) -> Answer<()> {
    ask(&app, move |b| b.remove(&tag)).await
}

#[tauri::command]
pub async fn mobile_handwriting_recognize<R: Runtime>(
    app: AppHandle<R>,
    tag: String,
    strokes: Vec<InkStroke>,
    area: Option<InkArea>,
    before: String,
) -> Answer<InkReading> {
    let line = InkLine {
        tag,
        strokes,
        area,
        before,
    };
    if !line.is_whole() {
        return Err(HandwritingRefusal::Failed);
    }
    ask(&app, move |b| b.recognize(&line)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::handwriting::HostHandwritingBridge;

    #[test]
    fn a_device_that_cannot_says_so() {
        let bridge = Arc::new(HostHandwritingBridge);
        let state = tauri::async_runtime::block_on(with(bridge.clone(), |b| b.state())).unwrap();
        assert_eq!(state, HandwritingState::default());
        let refused = tauri::async_runtime::block_on(with(bridge, |b| b.download("ko", true)));
        assert_eq!(refused, Err(HandwritingRefusal::NotAvailable));
    }
}
