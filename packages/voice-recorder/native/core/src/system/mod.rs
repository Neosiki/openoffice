//! The decoders of the system, called through its C functions: Android's
//! `libmediandk` and the iPhone's AudioToolbox. They decode AAC, which is left
//! to them; nothing else here asks the system for anything.
//!
//! On Android they may be called only in the process that opens sound files
//! (`:hearing`), because a bad file can end the process it is decoded in.

#[cfg(target_os = "android")]
mod android;
/// On a Mac only the tests use it: the app has Chromium there.
#[cfg(any(target_os = "ios", target_os = "macos"))]
pub mod apple;
#[cfg(any(target_os = "android", test))]
mod batch;

use crate::formats::aac::Make;

/// `None` where sounds in AAC are not opened.
#[must_use]
pub fn aac() -> Option<Make> {
    #[cfg(target_os = "android")]
    let make: Option<Make> = Some(std::sync::Arc::new(android::decoder));
    #[cfg(target_os = "ios")]
    let make: Option<Make> = Some(std::sync::Arc::new(apple::decoder));
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let make: Option<Make> = None;
    make
}
