//! Warnings for the device log (logcat on Android, stderr elsewhere). Never put document
//! names, text or paths in a message.

#[cfg(target_os = "android")]
pub fn warn(message: &str) {
    use std::ffi::{CString, c_char, c_int};
    #[link(name = "log")]
    unsafe extern "C" {
        fn __android_log_write(prio: c_int, tag: *const c_char, text: *const c_char) -> c_int;
    }
    const ANDROID_LOG_WARN: c_int = 5;
    if let Ok(text) = CString::new(message) {
        unsafe { __android_log_write(ANDROID_LOG_WARN, c"IeumMobile".as_ptr(), text.as_ptr()) };
    }
}

#[cfg(not(target_os = "android"))]
pub fn warn(message: &str) {
    eprintln!("[ieum-mobile] {message}");
}
