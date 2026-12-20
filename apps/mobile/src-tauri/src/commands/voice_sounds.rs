//! Sound files for voice notes: taking one that the person picks into a note, and stretches of any
//! sound for the player. A rejection is one of `SoundRefusal`'s words.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_ieum_mobile::fs::{NativeFileBridge, NativeFsErrorKind, PickedFile};
use tauri_plugin_ieum_mobile::recorder::is_session_id;
use tauri_plugin_ieum_mobile::sounds::{
    Answer, NativeSoundsBridge, PICKED, Prepared, SoundRefusal, SoundStretch,
};
use tauri_plugin_ieum_mobile::{
    resolve_file_bridge, resolve_recorder_bridge, resolve_sounds_bridge,
};

/// What may hold a sound. Videos are here for the sound in them.
const KINDS: [&str; 16] = [
    "m4a", "mp3", "wav", "aac", "flac", "ogg", "oga", "opus", "webm", "weba", "mp4", "m4b", "m4v",
    "mov", "3gp", "3g2",
];
const WORK_DIR: &str = "ieum-tmp/voice";
const LOOK: Duration = Duration::from_millis(100);
/// A player asks for minutes, not for hours.
const LONGEST_MS: u64 = 10 * 60 * 1000;

/// The file that is being copied. There is one at a time.
static COPYING: Mutex<Option<Copying>> = Mutex::new(None);

#[derive(Clone)]
struct Copying {
    session: String,
    to: PathBuf,
    stop: Arc<AtomicBool>,
}

fn copying() -> Option<Copying> {
    let copying = COPYING.lock().unwrap_or_else(PoisonError::into_inner);
    copying.clone()
}

fn set_copying(now: Option<Copying>) {
    *COPYING.lock().unwrap_or_else(PoisonError::into_inner) = now;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Picked {
    /// As the person knows it.
    pub name: String,
    pub bytes: u64,
}

/// `copying` counts bytes and does not know how many there will be; `reading` counts samples.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ImportState {
    pub step: &'static str,
    pub done: u64,
    pub whole: u64,
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Answer<T> + Send + 'static,
) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or(Err(SoundRefusal::Failed))
}

fn folder(data: &Path, session: &str) -> Answer<PathBuf> {
    if !is_session_id(session) {
        return Err(SoundRefusal::Failed);
    }
    let folder = data.join("voice/sessions").join(session);
    // The web side makes it first, with a note that says it is not whole yet.
    if folder.is_dir() {
        Ok(folder)
    } else {
        Err(SoundRefusal::Gone)
    }
}

fn data<R: Runtime>(app: &AppHandle<R>) -> Answer<PathBuf> {
    app.path().app_data_dir().map_err(|_| SoundRefusal::Failed)
}

/// A new name in the app's cache, where the file bridge may write.
fn work_file<R: Runtime>(app: &AppHandle<R>, ending: &str) -> Answer<PathBuf> {
    let cache = app.path().app_cache_dir();
    let dir = cache.map_err(|_| SoundRefusal::Failed)?.join(WORK_DIR);
    fs::create_dir_all(&dir).map_err(|_| SoundRefusal::Disk)?;
    Ok(dir.join(format!("{}.{ending}", uuid::Uuid::new_v4())))
}

/// On an iPhone a file is decoded in the app, which must not be put at risk while it records.
fn is_free<R: Runtime>(app: &AppHandle<R>) -> Answer<()> {
    if cfg!(target_os = "ios") {
        let state = resolve_recorder_bridge(app).state();
        if state.is_ok_and(|s| s.session.is_some()) {
            return Err(SoundRefusal::Recording);
        }
    }
    Ok(())
}

/// Copies the picked file to `to`. The bridge cannot be interrupted: when somebody stops this, the
/// copy goes on alone for a while, and then takes itself away.
fn copy(bridge: &Arc<dyn NativeFileBridge>, file: &PickedFile, mine: &Copying) -> Answer<u64> {
    let (done, ended) = channel();
    let (bridge, uri, copying) = (Arc::clone(bridge), file.uri.clone(), mine.clone());
    thread::spawn(move || {
        let copied = bridge.copy_uri_to_file(&uri, &copying.to);
        let stopped = copying.stop.load(Ordering::SeqCst);
        if done.send(copied).is_err() || stopped {
            let _ = fs::remove_file(&copying.to);
        }
    });
    let copied = loop {
        match ended.recv_timeout(LOOK) {
            _ if mine.stop.load(Ordering::SeqCst) => return Err(SoundRefusal::Stopped),
            Ok(copied) => break copied,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return Err(SoundRefusal::Failed),
        }
    };
    copied.map_err(|e| match e.kind {
        NativeFsErrorKind::IoError => SoundRefusal::Disk,
        _ => SoundRefusal::Gone,
    })
}

/// Puts the copy where the library looks for it.
fn take_in(copy: &Path, folder: &Path) -> Answer<()> {
    let place = folder.join(PICKED);
    let moved = || {
        if let Some(audio) = place.parent() {
            fs::create_dir_all(audio)?;
        }
        fs::rename(copy, &place)
    };
    moved().map_err(|e| match e.kind() {
        ErrorKind::NotFound => SoundRefusal::Gone,
        _ => SoundRefusal::Disk,
    })
}

/// Asks the person for a sound file and copies it into the folder of the note, which has to be there.
/// `null`: they picked none.
#[tauri::command]
pub async fn mobile_voice_import<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<Option<Picked>> {
    let folder = folder(&data(&app)?, &session)?;
    is_free(&app)?;
    let bridge = resolve_file_bridge(&app);
    let mine = Copying {
        session,
        to: work_file(&app, "sound")?,
        stop: Arc::default(),
    };
    blocking(move || {
        let file = match bridge.pick_open_file(&KINDS.map(String::from)) {
            Ok(file) => file,
            Err(e) if e.kind == NativeFsErrorKind::UserCancelled => return Ok(None),
            Err(_) => return Err(SoundRefusal::Gone),
        };
        set_copying(Some(mine.clone()));
        let copied = copy(&bridge, &file, &mine);
        set_copying(None);
        let taken = copied.and_then(|bytes| take_in(&mine.to, &folder).map(|()| bytes));
        if taken.is_err() && !mine.stop.load(Ordering::SeqCst) {
            let _ = fs::remove_file(&mine.to);
        }
        Ok(Some(Picked {
            name: file.name,
            bytes: taken?,
        }))
    })
    .await
}

/// Reads the copied file from end to end, and says what the note has to know about it. What is not
/// compressed is compressed on the way.
#[tauri::command]
pub async fn mobile_voice_import_prepare<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<Prepared> {
    let folder = folder(&data(&app)?, &session)?;
    is_free(&app)?;
    let bridge = resolve_sounds_bridge(&app);
    blocking(move || bridge.prepare(&folder)).await
}

#[tauri::command]
pub async fn mobile_voice_import_state<R: Runtime>(app: AppHandle<R>) -> Answer<ImportState> {
    let bridge = resolve_sounds_bridge(&app);
    blocking(move || Ok(state(bridge.as_ref()))).await
}

fn state(bridge: &dyn NativeSoundsBridge) -> ImportState {
    if let Some(copying) = copying() {
        return ImportState {
            step: "copying",
            done: fs::metadata(copying.to).map_or(0, |m| m.len()),
            whole: 0,
        };
    }
    let now = bridge.progress();
    ImportState {
        step: "reading",
        done: now.done,
        whole: now.whole,
    }
}

/// Ends either step. The command that waits is rejected with `stopped`, and the folder is the web
/// side's to delete.
#[tauri::command]
pub async fn mobile_voice_import_stop<R: Runtime>(
    app: AppHandle<R>,
    session: String,
) -> Answer<()> {
    match copying() {
        Some(copying) if copying.session == session => copying.stop.store(true, Ordering::SeqCst),
        Some(_) => {}
        None => {
            let bridge = resolve_sounds_bridge(&app);
            blocking(move || {
                bridge.stop();
                Ok(())
            })
            .await?;
        }
    }
    Ok(())
}

/// A sound of ours: in a session folder, or a copy of a note.
fn is_ours(file: &str) -> bool {
    let parts: Vec<&str> = file.split('/').collect();
    match parts[..] {
        ["voice", "open" | "build", name] => !matches!(name, "" | "." | ".."),
        ["voice", "sessions", session, "audio", name] => {
            is_session_id(session) && !matches!(name, "" | "." | "..")
        }
        _ => false,
    }
}

fn wav(
    bridge: &dyn NativeSoundsBridge,
    data: &Path,
    what: &SoundStretch,
    to: &Path,
) -> Answer<Vec<u8>> {
    let long = what.to_ms.saturating_sub(what.from_ms) > LONGEST_MS;
    if long || !is_ours(&what.file) || what.file.contains([':', '\\']) {
        return Err(SoundRefusal::Failed);
    }
    let played = bridge.play(data, what, to);
    let bytes = played.and_then(|()| fs::read(to).map_err(|_| SoundRefusal::Disk));
    let _ = fs::remove_file(to);
    bytes
}

/// A whole WAV file (one channel, 16 bits, 24 000 Hz) of a stretch of a sound, in times of that
/// sound. What lies behind its end is left out.
#[tauri::command]
pub async fn mobile_voice_sound<R: Runtime>(
    app: AppHandle<R>,
    file: String,
    at: Option<u64>,
    length: Option<u64>,
    from_ms: u64,
    to_ms: u64,
) -> Answer<Response> {
    let (data, to) = (data(&app)?, work_file(&app, "wav")?);
    let bridge = resolve_sounds_bridge(&app);
    let what = SoundStretch {
        file,
        at,
        length,
        from_ms,
        to_ms,
    };
    let bytes = blocking(move || wav(bridge.as_ref(), &data, &what, &to)).await?;
    Ok(Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_ieum_mobile::fs::HostFileBridge;
    use tauri_plugin_ieum_mobile::sounds::HostSoundsBridge;

    fn stretch(file: &str) -> SoundStretch {
        SoundStretch {
            file: file.into(),
            at: None,
            length: None,
            from_ms: 0,
            to_ms: 1_000,
        }
    }

    #[test]
    fn a_player_reaches_the_sounds_of_notes_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let bridge = HostSoundsBridge::default();
        *bridge.wav.lock().unwrap() = Some(b"RIFF".to_vec());
        let to = dir.path().join("x.wav");
        let ask = |what: &SoundStretch| wav(&bridge, dir.path(), what, &to);
        for file in [
            "voice/sessions/a-1/audio/0001.m4a",
            "voice/open/n.voicenote",
        ] {
            assert_eq!(ask(&stretch(file)).unwrap(), b"RIFF");
            assert!(!to.exists());
        }
        for file in [
            "voice/sessions/../audio/a",
            "voice/sessions/a/audio/..",
            "voice/sessions/a/note.json",
            "voice/models/x",
            "voice/open/",
            "/voice/open/x",
            "voice/open/c:x",
            "settings.json",
            "",
        ] {
            assert_eq!(ask(&stretch(file)), Err(SoundRefusal::Failed), "{file}");
        }
        let long = SoundStretch {
            to_ms: LONGEST_MS + 1,
            ..stretch("voice/open/n.voicenote")
        };
        assert_eq!(ask(&long), Err(SoundRefusal::Failed));
    }

    #[test]
    fn a_copy_goes_into_a_folder_that_is_there() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(folder(dir.path(), "a"), Err(SoundRefusal::Gone));
        assert_eq!(folder(dir.path(), "../a"), Err(SoundRefusal::Failed));
        fs::create_dir_all(dir.path().join("voice/sessions/a")).unwrap();
        let folder = folder(dir.path(), "a").unwrap();
        let copy = dir.path().join("copy");
        fs::write(&copy, "sound").unwrap();
        take_in(&copy, &folder).unwrap();
        assert_eq!(fs::read(folder.join(PICKED)).unwrap(), b"sound");
        assert_eq!(take_in(&copy, &folder), Err(SoundRefusal::Gone));
    }

    #[test]
    fn a_copy_that_is_stopped_is_taken_away() {
        let dir = tempfile::tempdir().unwrap();
        let mine = Copying {
            session: "a".into(),
            to: dir.path().join("copy"),
            stop: Arc::default(),
        };
        mine.stop.store(true, Ordering::SeqCst);
        let bridge: Arc<dyn NativeFileBridge> = Arc::new(HostFileBridge::new());
        let file = PickedFile {
            uri: "content://none".into(),
            name: "a.m4a".into(),
            writable: false,
            ephemeral: true,
        };
        assert_eq!(copy(&bridge, &file, &mine), Err(SoundRefusal::Stopped));
        thread::sleep(LOOK);
        assert!(!mine.to.exists());
        mine.stop.store(false, Ordering::SeqCst);
        assert!(copy(&bridge, &file, &mine).is_err());
    }

    #[test]
    fn the_state_says_which_step_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let to = dir.path().join("copy");
        fs::write(&to, "1234567").unwrap();
        let bridge = HostSoundsBridge::default();
        set_copying(Some(Copying {
            session: "a".into(),
            to,
            stop: Arc::default(),
        }));
        let now = state(&bridge);
        set_copying(None);
        assert_eq!((now.step, now.done, now.whole), ("copying", 7, 0));
        assert_eq!(state(&bridge).step, "reading");
    }
}
