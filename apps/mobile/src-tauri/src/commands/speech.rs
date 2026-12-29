//! Reading aloud: passes on what the web side asks. A rejection is one of `SpeechRefusal`'s words.

use std::sync::Arc;

use tauri::{AppHandle, Runtime};
use tauri_plugin_ieum_mobile::resolve_speech_bridge;
use tauri_plugin_ieum_mobile::speech::{
    NativeSpeechBridge, SpeechPiece, SpeechRefusal, SpeechVoices,
};

type Answer<T> = Result<T, SpeechRefusal>;

/// The native call blocks while the phone starts its engine.
async fn ask<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    question: impl FnOnce(&dyn NativeSpeechBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    with(resolve_speech_bridge(app), question).await
}

async fn with<T: Send + 'static>(
    bridge: Arc<dyn NativeSpeechBridge>,
    question: impl FnOnce(&dyn NativeSpeechBridge) -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(move || question(bridge.as_ref()))
        .await
        .unwrap_or(Err(SpeechRefusal::Failed))
}

#[tauri::command]
pub async fn mobile_speech_voices<R: Runtime>(app: AppHandle<R>) -> Answer<SpeechVoices> {
    ask(&app, |b| b.voices()).await
}

#[tauri::command]
pub async fn mobile_speech_speak<R: Runtime>(
    app: AppHandle<R>,
    run: u64,
    pieces: Vec<SpeechPiece>,
) -> Answer<()> {
    ask(&app, move |b| b.speak(run, &pieces)).await
}

#[tauri::command]
pub async fn mobile_speech_stop<R: Runtime>(app: AppHandle<R>, run: u64) -> Answer<()> {
    ask(&app, move |b| b.stop(run)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::speech::HostSpeechBridge;

    #[test]
    fn a_device_without_an_engine_says_so() {
        let bridge = Arc::new(HostSpeechBridge);
        let voices = tauri::async_runtime::block_on(with(bridge.clone(), |b| b.voices())).unwrap();
        assert_eq!(voices.engine, None);
        let refused = tauri::async_runtime::block_on(with(bridge, |b| b.speak(1, &[])));
        assert_eq!(refused, Err(SpeechRefusal::NoEngine));
    }

    #[test]
    fn a_call_that_breaks_is_a_refusal() {
        let bridge = Arc::new(HostSpeechBridge);
        let broken = with(bridge, |_| -> Answer<()> { panic!("on purpose") });
        assert_eq!(
            tauri::async_runtime::block_on(broken),
            Err(SpeechRefusal::Failed)
        );
    }
}
