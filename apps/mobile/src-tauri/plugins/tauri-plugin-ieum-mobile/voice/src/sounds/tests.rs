#![allow(clippy::unwrap_used, clippy::panic)]

use std::sync::MutexGuard;
use std::thread;
use std::time::Duration;

use tempfile::TempDir;

use super::*;

/// There is one [`prepare`] at a time, and one way to stop it.
static ONE: Mutex<()> = Mutex::new(());

fn one() -> MutexGuard<'static, ()> {
    ONE.lock().unwrap_or_else(PoisonError::into_inner)
}

fn fixture(name: &str) -> Vec<u8> {
    let here = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dir = "../../../../../../packages/voice-recorder/native/core/tests/fixtures";
    fs::read(here.join(dir).join(name)).unwrap()
}

/// A work folder with a file that was just picked.
fn picked(bytes: &[u8]) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("audio")).unwrap();
    fs::write(dir.path().join("audio").join(PICKED), bytes).unwrap();
    dir
}

fn names(dir: &TempDir) -> Vec<String> {
    let list = fs::read_dir(dir.path().join("audio")).unwrap();
    let mut names: Vec<_> = list
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

/// A tone as a WAV at 16 kHz.
fn wav(seconds: u32) -> Vec<u8> {
    let samples: Vec<u8> = (0..seconds * 16_000)
        .map(|i| (f64::from(i) * 0.2).sin() * 9_000.0)
        .flat_map(|v| (v as i16).to_le_bytes())
        .collect();
    let mut b = wav_head(samples.len());
    b[24..28].copy_from_slice(&16_000u32.to_le_bytes());
    b.extend(samples);
    b
}

fn ask(dir: &TempDir, file: &str, from_ms: u64, to_ms: u64) -> Result<Vec<i16>, Why> {
    let what = Stretch {
        file: file.into(),
        at: None,
        length: None,
        from_ms,
        to_ms,
    };
    ask_for(dir, &what)
}

fn ask_for(dir: &TempDir, what: &Stretch) -> Result<Vec<i16>, Why> {
    let to = dir.path().join("out.wav");
    play(dir.path(), what, &to)?;
    let b = fs::read(to).unwrap();
    assert_eq!(b[..44], wav_head(b.len() - 44));
    let (x, _) = b[44..].as_chunks::<2>();
    Ok(x.iter().map(|b| i16::from_le_bytes(*b)).collect())
}

#[test]
fn what_is_compressed_stays_as_it_is() {
    let _one = one();
    for (name, file, ms) in [
        ("vbr.mp3", "audio/0001.mp3", 3_000),
        ("other.opus", "audio/0001.opus", 3_000),
        ("live.webm", "audio/0001.webm", 3_000),
        ("stereo.ogg", "audio/0001.ogg", 3_000),
    ] {
        let bytes = fixture(name);
        let dir = picked(&bytes);
        let done = prepare(dir.path()).unwrap();
        assert_eq!((done.file.as_str(), done.damaged), (file, false));
        assert!(done.duration_ms.abs_diff(ms) <= 25, "{done:?}");
        assert_eq!(fs::read(dir.path().join(file)).unwrap(), bytes);
        assert_eq!(names(&dir).len(), 1);
    }
}

#[test]
fn what_nothing_plays_in_time_is_compressed() {
    let _one = one();
    let mut holed = fixture("steady.mp3");
    holed[4_000..10_000].fill(0);
    for (bytes, ms, damaged) in [
        (wav(3), 3_000, false),
        (fixture("mono.flac"), 3_000, false),
        (fixture("lossless.m4a"), 3_000, false),
        (holed, 3_030, true),
    ] {
        let dir = picked(&bytes);
        let done = prepare(dir.path()).unwrap();
        assert_eq!(
            (done.file.as_str(), done.damaged),
            ("audio/0001.opus", damaged)
        );
        assert!(done.duration_ms.abs_diff(ms) <= 5, "{done:?}");
        assert_eq!(names(&dir), ["0001.opus"]);
        let (seen, whole) = progress();
        assert_eq!(seen, whole);
        let x = ask(&dir, &done.file, 0, 99_999).unwrap();
        assert!((x.len() as u64 / 24).abs_diff(done.duration_ms) <= 1);
    }
}

#[test]
fn what_is_not_opened_says_why_and_leaves_nothing() {
    let _one = one();
    let mut locked = fixture("aac.m4a");
    let at = locked.windows(4).position(|w| w == b"mp4a").unwrap();
    locked[at..at + 4].copy_from_slice(b"drms");
    let mut broken = fixture("lossless.m4a");
    broken.truncate(broken.len() / 2);
    for (bytes, why) in [
        (b"hello, this is a letter".to_vec(), "not-a-sound"),
        (Vec::new(), "empty"),
        (wav(0), "empty"),
        (fixture("amr.3gp"), "amr"),
        (locked, "drm"),
        (broken, "damaged"),
    ] {
        let dir = picked(&bytes);
        assert_eq!(prepare(dir.path()).unwrap_err(), why);
        assert!(names(&dir).is_empty(), "{why}");
    }
    let none = tempfile::tempdir().unwrap();
    assert_eq!(prepare(none.path()).unwrap_err(), "gone");
}

#[test]
fn one_that_is_stopped_leaves_nothing() {
    let _one = one();
    let dir = picked(&wav(1_200));
    let done = thread::scope(|scope| {
        let work = scope.spawn(|| prepare(dir.path()));
        while progress().0 == 0 && !work.is_finished() {
            thread::sleep(Duration::from_millis(1));
        }
        stop();
        work.join().unwrap()
    });
    assert_eq!(done.unwrap_err(), "stopped");
    assert!(names(&dir).is_empty());
    // The next one does not stop for that.
    let dir = picked(&wav(1));
    assert!(prepare(dir.path()).is_ok());
}

#[test]
fn a_player_gets_stretches_that_fit_together() {
    let _one = one();
    for name in ["vbr.mp3", "other.opus", "live.webm", "stereo.ogg"] {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(name), fixture(name)).unwrap();
        let whole = ask(&dir, name, 0, 60_000).unwrap();
        assert!((whole.len() / 24).abs_diff(3_000) <= 40, "{name}");
        let loudest = whole.iter().map(|v| v.unsigned_abs()).max().unwrap();
        let mut parts = Vec::new();
        for from in (0..4_000).step_by(700) {
            parts.extend(ask(&dir, name, from, from + 700).unwrap());
        }
        assert_eq!(parts.len(), whole.len(), "{name}");
        for (a, b) in parts.iter().zip(&whole) {
            assert!(a.abs_diff(*b) < loudest / 14, "{name}: {a} {b}");
        }
        assert!(ask(&dir, name, 9_000, 10_000).unwrap().is_empty());
        assert!(ask(&dir, name, 500, 500).unwrap().is_empty());
    }
}

#[test]
fn a_player_gets_the_sound_inside_a_note() {
    let _one = one();
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("voice")).unwrap();
    let sound = fixture("other.opus");
    let note = [b"PK and more".to_vec(), sound.clone(), vec![9; 50]].concat();
    fs::write(dir.path().join("voice/a.voicenote"), note).unwrap();
    fs::write(dir.path().join("alone.opus"), &sound).unwrap();
    let mut what = Stretch {
        file: "voice/a.voicenote".into(),
        at: Some(11),
        length: Some(sound.len() as u64),
        from_ms: 1_000,
        to_ms: 2_000,
    };
    let inside = ask_for(&dir, &what).unwrap();
    assert_eq!(inside.len(), 24_000);
    assert_eq!(inside, ask(&dir, "alone.opus", 1_000, 2_000).unwrap());
    // A file that took the place of another one is another sound.
    fs::write(dir.path().join("alone.opus"), fixture("vbr.mp3")).unwrap();
    assert_ne!(inside, ask(&dir, "alone.opus", 1_000, 2_000).unwrap());
    for (file, why) in [
        ("voice/b.voicenote", "gone"),
        ("../a", "gone"),
        ("/etc/hosts", "gone"),
        ("", "gone"),
        ("c:a", "gone"),
    ] {
        what.file = file.into();
        assert_eq!(ask_for(&dir, &what).unwrap_err(), why, "{file}");
    }
    fs::write(dir.path().join("text"), "no sound").unwrap();
    assert_eq!(ask(&dir, "text", 0, 10).unwrap_err(), "not-a-sound");
    assert!(!dir.path().join("out.wav").exists());
    close();
}

#[test]
fn the_door_speaks_json() {
    let _one = one();
    let dir = picked(&fixture("vbr.mp3"));
    let said = door::prepare(dir.path().to_str().unwrap());
    assert!(
        said.contains(r#""ok":{"#) && said.contains(r#""file":"audio/0001.mp3""#),
        "{said}"
    );
    assert_eq!(door::prepare("nowhere"), r#"{"why":"gone"}"#);
    let what = r#"{"file":"audio/0001.mp3","fromMs":0,"toMs":100}"#;
    let to = dir.path().join("x.wav");
    let done = door::play(dir.path().to_str().unwrap(), what, to.to_str().unwrap());
    assert_eq!(done, r#"{"ok":null}"#);
    assert_eq!(fs::metadata(&to).unwrap().len(), 44 + 2 * 2_400);
    assert_eq!(door::play("x", "{}", "y"), r#"{"why":"failed"}"#);
    assert!(door::progress().starts_with(r#"{"done":"#));
}
