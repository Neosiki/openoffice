//! Reading text aloud with the phone's own voices, as the web side sees it.
//!
//! The web side keeps the text and the place in it (`packages/mobile-bridge/src/speech`), and hands
//! over a few pieces at a time. What the phone tells while it reads goes straight to the page, as
//! the window event `ieum:speech`; it holds numbers and fixed words, never text.

use std::fmt;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

/// What reads: Android has the one that is chosen in its settings, an iPhone has its own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpeechEngine {
    pub id: String,
    pub name: String,
}

/// A voice that is on the phone and needs no network. No others are listed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpeechVoice {
    pub id: String,
    pub name: String,
    /// BCP-47.
    pub lang: String,
    /// Higher is better, on the same phone.
    pub quality: i32,
    /// What the phone takes for this language itself.
    pub preferred: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechVoices {
    /// `None`: nothing on the phone reads.
    pub engine: Option<SpeechEngine>,
    pub voices: Vec<SpeechVoice>,
    /// The longest text of one piece, in UTF-16 units.
    pub max_text: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpeechPiece {
    /// Names the piece in what is told about it.
    pub n: u32,
    pub text: String,
    /// The id of a voice.
    pub voice: String,
    /// 1 is the normal speed.
    pub rate: f32,
}

/// Why the phone does not read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SpeechRefusal {
    /// A voice note is being recorded.
    Recording,
    /// A call or another app has the sound.
    Busy,
    /// The app is not in front.
    Background,
    NoEngine,
    /// The voice is not on the phone, or needs the network.
    NoVoice,
    /// A newer run came before it.
    Late,
    Failed,
}

impl SpeechRefusal {
    /// The first word of what a native call is rejected with, as in `BUSY: another app has the sound`.
    const CODES: [(&'static str, Self); 6] = [
        ("RECORDING", Self::Recording),
        ("BUSY", Self::Busy),
        ("BACKGROUND", Self::Background),
        ("NO_ENGINE", Self::NoEngine),
        ("NO_VOICE", Self::NoVoice),
        ("LATE", Self::Late),
    ];

    pub fn from_message(message: &str) -> Self {
        let code = message.split(':').next();
        let found = Self::CODES.iter().find(|(name, _)| code == Some(name));
        found.map_or(Self::Failed, |(_, refusal)| *refusal)
    }
}

impl fmt::Display for SpeechRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.serialize(f)
    }
}

impl std::error::Error for SpeechRefusal {}

/// Runs are numbered, since two calls may arrive in the wrong order: a higher one drops what came
/// before it, and a lower one is [`SpeechRefusal::Late`]. What comes for a run that has ended, by
/// `stop` or by itself, is taken and dropped: the page knows the reason, or it is on its way.
pub trait NativeSpeechBridge: Send + Sync {
    /// Starts the engine, which may take a second or two.
    fn voices(&self) -> Result<SpeechVoices, SpeechRefusal>;
    /// Reads these after the pieces of the same run. Returns before they are read.
    fn speak(&self, run: u64, pieces: &[SpeechPiece]) -> Result<(), SpeechRefusal>;
    /// Ends this run and all before it, and gives the sound back to other apps.
    fn stop(&self, run: u64) -> Result<(), SpeechRefusal>;
}

/// Where there is no phone: nothing reads.
#[derive(Default)]
pub struct HostSpeechBridge;

impl NativeSpeechBridge for HostSpeechBridge {
    fn voices(&self) -> Result<SpeechVoices, SpeechRefusal> {
        Ok(SpeechVoices::default())
    }

    fn speak(&self, _: u64, _: &[SpeechPiece]) -> Result<(), SpeechRefusal> {
        Err(SpeechRefusal::NoEngine)
    }

    fn stop(&self, _: u64) -> Result<(), SpeechRefusal> {
        Ok(())
    }
}

/// `IeumSpeechPlugin.kt` and `IeumSpeechPlugin.swift`.
#[cfg(mobile)]
struct PhoneSpeechBridge<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(mobile)]
impl<R: Runtime> PhoneSpeechBridge<R> {
    fn call<T: serde::de::DeserializeOwned>(
        &self,
        command: &str,
        args: impl Serialize,
    ) -> Result<T, SpeechRefusal> {
        self.0
            .run_mobile_plugin(command, args)
            .map_err(|e| SpeechRefusal::from_message(&e.to_string()))
    }
}

#[cfg(mobile)]
impl<R: Runtime> NativeSpeechBridge for PhoneSpeechBridge<R> {
    fn voices(&self) -> Result<SpeechVoices, SpeechRefusal> {
        self.call("voices", ())
    }

    fn speak(&self, run: u64, pieces: &[SpeechPiece]) -> Result<(), SpeechRefusal> {
        self.call("speak", serde_json::json!({ "run": run, "pieces": pieces }))
    }

    fn stop(&self, run: u64) -> Result<(), SpeechRefusal> {
        self.call("stop", serde_json::json!({ "run": run }))
    }
}

struct SpeechBridgeHandle(Arc<dyn NativeSpeechBridge>);

/// Returns the bridge registered by [`init_speech`], or a host stub in tests.
pub fn resolve_speech_bridge<R: Runtime>(app: &AppHandle<R>) -> Arc<dyn NativeSpeechBridge> {
    app.try_state::<SpeechBridgeHandle>()
        .map(|s| s.0.clone())
        .unwrap_or_else(|| Arc::new(HostSpeechBridge))
}

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_ieum_speech);

/// Initializes the plugin that reads aloud (`ieum-speech`). It starts nothing on the phone yet.
pub fn init_speech<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-speech")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let bridge = PhoneSpeechBridge(
                api.register_android_plugin("com.ieumoffice.mobile.plugin", "IeumSpeechPlugin")?,
            );
            #[cfg(target_os = "ios")]
            let bridge = PhoneSpeechBridge(api.register_ios_plugin(init_plugin_ieum_speech)?);
            #[cfg(not(mobile))]
            let bridge = {
                let _ = api;
                HostSpeechBridge
            };
            app.manage(SpeechBridgeHandle(Arc::new(bridge)));
            Ok(())
        })
        .build()
}
