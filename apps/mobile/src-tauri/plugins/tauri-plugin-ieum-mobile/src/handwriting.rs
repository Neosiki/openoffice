//! Handwriting to text on the phone, as the web side sees it.
//!
//! Android has ML Kit's digital ink recognition, with a model to fetch for each language. An iPhone
//! has Vision, which reads a picture of the strokes. The window event `ieum:handwriting` tells the
//! page that a model has come or gone; it carries nothing.

use std::fmt;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime};

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct HandwritingState {
    /// `mlkit` or `vision`. `None`: nothing here reads handwriting.
    pub engine: Option<String>,
    /// The languages that can be read now, by the engine's names.
    pub ready: Vec<String>,
    pub downloading: Vec<String>,
}

/// One stroke of the pen. `y` grows downwards.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InkStroke {
    pub x: Vec<f32>,
    pub y: Vec<f32>,
    /// Milliseconds. `None` when they are not known.
    #[serde(default)]
    pub t: Option<Vec<i64>>,
}

/// The room for a line, in the unit of the strokes.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct InkArea {
    pub width: f32,
    pub height: f32,
}

/// One line of writing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InkLine {
    /// The language, by the engine's name.
    pub tag: String,
    pub strokes: Vec<InkStroke>,
    pub area: Option<InkArea>,
    /// The text right before it.
    pub before: String,
}

impl InkLine {
    /// The native side takes the lengths for granted.
    pub fn is_whole(&self) -> bool {
        let strokes = self.strokes.iter().all(|stroke| {
            let points = stroke.x.len();
            points > 0
                && stroke.y.len() == points
                && stroke.t.as_ref().is_none_or(|t| t.len() == points)
                && stroke.x.iter().chain(&stroke.y).all(|at| at.is_finite())
        });
        let area = self
            .area
            .is_none_or(|a| a.width > 0.0 && a.height > 0.0 && (a.width + a.height).is_finite());
        !self.strokes.is_empty() && strokes && area
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InkCandidate {
    pub text: String,
    /// Higher is better. `None` when the engine does not say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score: Option<f32>,
}

/// The likeliest first.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct InkReading {
    pub candidates: Vec<InkCandidate>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum HandwritingRefusal {
    Offline,
    /// Only Wi-Fi was allowed.
    NoWifi,
    Space,
    /// The model of this language is not on the phone.
    NoModel,
    /// The engine does not read this language, or there is none.
    NotAvailable,
    Failed,
}

impl HandwritingRefusal {
    /// The first word of what a native call is rejected with, as in `OFFLINE: no network`.
    const CODES: [(&'static str, Self); 5] = [
        ("OFFLINE", Self::Offline),
        ("NO_WIFI", Self::NoWifi),
        ("NO_SPACE", Self::Space),
        ("NO_MODEL", Self::NoModel),
        ("NOT_AVAILABLE", Self::NotAvailable),
    ];

    pub fn from_message(message: &str) -> Self {
        let code = message.split(':').next();
        let found = Self::CODES.iter().find(|(name, _)| code == Some(name));
        found.map_or(Self::Failed, |(_, refusal)| *refusal)
    }
}

impl fmt::Display for HandwritingRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.serialize(f)
    }
}

impl std::error::Error for HandwritingRefusal {}

pub trait NativeHandwritingBridge: Send + Sync {
    /// Must not start ML Kit: a person who was not told of it yet may be asking.
    fn state(&self) -> Result<HandwritingState, HandwritingRefusal>;
    /// Returns when the model is there, which may take minutes.
    fn download(&self, tag: &str, wifi_only: bool) -> Result<(), HandwritingRefusal>;
    fn remove(&self, tag: &str) -> Result<(), HandwritingRefusal>;
    fn recognize(&self, line: &InkLine) -> Result<InkReading, HandwritingRefusal>;
}

/// Where there is no phone: nothing reads handwriting.
#[derive(Default)]
pub struct HostHandwritingBridge;

impl NativeHandwritingBridge for HostHandwritingBridge {
    fn state(&self) -> Result<HandwritingState, HandwritingRefusal> {
        Ok(HandwritingState::default())
    }

    fn download(&self, _: &str, _: bool) -> Result<(), HandwritingRefusal> {
        Err(HandwritingRefusal::NotAvailable)
    }

    fn remove(&self, _: &str) -> Result<(), HandwritingRefusal> {
        Err(HandwritingRefusal::NotAvailable)
    }

    fn recognize(&self, _: &InkLine) -> Result<InkReading, HandwritingRefusal> {
        Err(HandwritingRefusal::NotAvailable)
    }
}

/// `IeumHandwritingPlugin.kt` and `IeumHandwritingPlugin.swift`.
#[cfg(mobile)]
struct PhoneHandwritingBridge<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(mobile)]
impl<R: Runtime> PhoneHandwritingBridge<R> {
    fn call<T: serde::de::DeserializeOwned>(
        &self,
        command: &str,
        args: impl Serialize,
    ) -> Result<T, HandwritingRefusal> {
        self.0
            .run_mobile_plugin(command, args)
            .map_err(|e| HandwritingRefusal::from_message(&e.to_string()))
    }
}

#[cfg(mobile)]
impl<R: Runtime> NativeHandwritingBridge for PhoneHandwritingBridge<R> {
    fn state(&self) -> Result<HandwritingState, HandwritingRefusal> {
        self.call("state", ())
    }

    fn download(&self, tag: &str, wifi_only: bool) -> Result<(), HandwritingRefusal> {
        let args = serde_json::json!({ "tag": tag, "wifiOnly": wifi_only });
        self.call("download", args)
    }

    fn remove(&self, tag: &str) -> Result<(), HandwritingRefusal> {
        self.call("remove", serde_json::json!({ "tag": tag }))
    }

    fn recognize(&self, line: &InkLine) -> Result<InkReading, HandwritingRefusal> {
        self.call("recognize", line)
    }
}

struct HandwritingBridgeHandle(Arc<dyn NativeHandwritingBridge>);

/// Returns the bridge registered by [`init_handwriting`], or a host stub in tests.
pub fn resolve_handwriting_bridge<R: Runtime>(
    app: &AppHandle<R>,
) -> Arc<dyn NativeHandwritingBridge> {
    app.try_state::<HandwritingBridgeHandle>()
        .map(|s| s.0.clone())
        .unwrap_or_else(|| Arc::new(HostHandwritingBridge))
}

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_ieum_handwriting);

/// Initializes the plugin that reads handwriting (`ieum-handwriting`). It does not start ML Kit.
pub fn init_handwriting<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ieum-handwriting")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let bridge = PhoneHandwritingBridge(api.register_android_plugin(
                "com.ieumoffice.mobile.plugin",
                "IeumHandwritingPlugin",
            )?);
            #[cfg(target_os = "ios")]
            let bridge =
                PhoneHandwritingBridge(api.register_ios_plugin(init_plugin_ieum_handwriting)?);
            #[cfg(not(mobile))]
            let bridge = {
                let _ = api;
                HostHandwritingBridge
            };
            app.manage(HandwritingBridgeHandle(Arc::new(bridge)));
            Ok(())
        })
        .build()
}
