//! iOS counterpart of `RendererRestart.kt`: when the system ends the web content process, the
//! page is loaded again instead of staying blank. Documents come back from their recovery
//! copies and scans from their drafts, as after any restart.

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Reloads allowed within `WINDOW`; a page that keeps dying is left alone.
const MAX_RELOADS: usize = 2;
const WINDOW: Duration = Duration::from_secs(60);

#[derive(Debug, Default)]
pub struct ReloadLimit(Mutex<Vec<Instant>>);

impl ReloadLimit {
    /// Counts one more ending and says whether to reload.
    pub fn allow(&self, now: Instant) -> bool {
        let mut times = self.0.lock().unwrap_or_else(|p| p.into_inner());
        times.retain(|at| now.duration_since(*at) < WINDOW);
        if times.len() >= MAX_RELOADS {
            return false;
        }
        times.push(now);
        true
    }
}

#[cfg(target_os = "ios")]
pub fn reload_when_terminated<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    let limit = ReloadLimit::default();
    builder.on_web_content_process_terminate(move |webview| {
        let reload = limit.allow(Instant::now());
        crate::device_log::warn(&format!("web content process ended, reload={reload}"));
        if reload && let Err(err) = webview.reload() {
            crate::device_log::warn(&format!("web content reload failed: {err}"));
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reloads_twice_a_minute_and_then_leaves_the_page_alone() {
        let limit = ReloadLimit::default();
        let start = Instant::now();
        assert!(limit.allow(start));
        assert!(limit.allow(start + Duration::from_secs(5)));
        assert!(!limit.allow(start + Duration::from_secs(10)));
        assert!(limit.allow(start + Duration::from_secs(61)));
        assert!(!limit.allow(start + Duration::from_secs(62)));
        assert!(limit.allow(start + Duration::from_secs(66)));
    }
}
