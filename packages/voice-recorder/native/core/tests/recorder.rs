//! Recording into a real folder, and what is left of it after a sudden end.

#![allow(clippy::unwrap_used, clippy::panic)]

mod common;

use std::fs;
use std::io::Write;

use common::*;
use ieum_voice_core::machine::{Command, Event, Notice};
use ieum_voice_core::recorder::{Pcm, Recorder};
use ieum_voice_core::session::{FinishReason, Gap, Reason, State, recover};
use ieum_voice_core::{Error, PER_MS};
use tempfile::tempdir;

const LONG: i64 = 10 * 60_000;

#[test]
fn what_goes_in_is_what_comes_out() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    assert!(r.commands.contains(&Command::Open { device: None }));
    r.record(12_340);
    let s = r.finish();
    assert_eq!(s.state, State::Finished);
    assert_eq!(s.finish_reason, Some(FinishReason::Person));
    assert_eq!(s.duration_ms, 12_340);
    assert_eq!(s.started_at, ieum_voice_core::clock::to_iso(WALL));
    assert_eq!(s.audio.len(), 1);
    assert!(s.gaps.is_empty() && s.open_gap.is_none());
    let x = sound(dir.path(), &s);
    assert_eq!(x.len() as u64, 12_340 * PER_MS);
    assert_is_input(&x, 0);
    // Nothing is left to do, and a recovery finds nothing to change.
    let before = fs::read(dir.path().join("session.json")).unwrap();
    assert_eq!(recover(dir.path()).unwrap(), s);
    assert_eq!(fs::read(dir.path().join("session.json")).unwrap(), before);
}

#[test]
fn rate_and_channels_may_change_at_any_time() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    let mut exact = 0f64;
    for (rate, channels) in [
        (48_000u32, 4u16),
        (44_100, 2),
        (16_000, 1),
        (96_000, 2),
        (44_100, 1),
    ] {
        for _ in 0..100 {
            r.t += 10;
            let frames = rate as usize / 100;
            let x: Vec<i16> = (0..frames)
                .flat_map(|i| {
                    let at = exact + i as f64 * 48_000.0 / f64::from(rate);
                    let v = (voice(at.round() as u64) * 32_767.0) as i16;
                    std::iter::repeat_n(v, usize::from(channels))
                })
                .collect();
            exact += frames as f64 * 48_000.0 / f64::from(rate);
            r.rec.push(Pcm::I16(&x), rate, channels, now(r.t));
            r.poll();
        }
    }
    let s = r.finish();
    assert_eq!(s.duration_ms, 5_000);
    assert!(s.gaps.is_empty());
    let x = sound(dir.path(), &s);
    assert_eq!(x.len(), 5 * 48_000);
    assert_is_input(&x, 0);
}

#[test]
fn a_crash_at_any_moment_costs_less_than_a_second() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    for step in 0..60 {
        r.record(10 + step * 7 / 10 * 10);
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        let s = recover(copy.path()).unwrap();
        let recorded = r.given / PER_MS;
        assert!(
            recorded - s.duration_ms < 560,
            "{recorded} {}",
            s.duration_ms
        );
        assert_eq!(
            (s.state, s.finish_reason),
            (State::Finished, Some(FinishReason::Recovered))
        );
        let x = sound(copy.path(), &s);
        assert_eq!(x.len() as u64 / PER_MS, s.duration_ms);
        if x.len() > 48_000 {
            assert_is_input(&x, 0);
        }
    }
}

#[test]
fn a_power_cut_costs_less_than_five_seconds() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    for step in 0..40u64 {
        r.record(970);
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        // What was not synced may be missing, half there, or full of zeros.
        for (path, len) in &r.synced {
            let path = copy.path().join("audio").join(path.file_name().unwrap());
            let all = fs::read(&path).unwrap();
            let mut f = fs::File::create(&path).unwrap();
            f.write_all(&all[..*len as usize]).unwrap();
            let tail = &all[*len as usize..];
            match step % 4 {
                0 => {}
                1 => f.write_all(&tail[..tail.len() / 2]).unwrap(),
                2 => f.write_all(&vec![0; tail.len()]).unwrap(),
                _ => f.write_all(&vec![0xff; 70_000]).unwrap(),
            }
        }
        let s = recover(copy.path()).unwrap();
        let lost = r.given / PER_MS - s.duration_ms;
        assert!(lost < 5_000, "{lost}");
        let x = sound(copy.path(), &s);
        assert_eq!(x.len() as u64 / PER_MS, s.duration_ms);
    }
    assert!(r.jobs <= 12, "synced {} times in 39 seconds", r.jobs);
}

#[test]
fn opens_after_a_cut_at_random_places_of_a_long_recording() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(120_000);
    let path = &sound_files(dir.path())[0];
    let all = fs::read(path).unwrap();
    let copy = tempdir().unwrap();
    copy_dir(dir.path(), copy.path());
    let target = copy.path().join("audio/0001.opus");
    let mut seed = 12_345u64;
    for _ in 0..300 {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        let end = (seed >> 33) as usize % all.len();
        fs::write(&target, &all[..end]).unwrap();
        let s = recover(copy.path()).unwrap();
        // 4 kB a second, and less than a page is lost.
        let there = end as f64 / all.len() as f64 * 120_000.0;
        assert!(
            (s.duration_ms as f64 - there).abs() < 2_500.0,
            "{} {there}",
            s.duration_ms
        );
        fs::remove_file(copy.path().join("session.json")).unwrap();
    }
}

#[test]
fn a_folder_without_a_readable_session_file_still_gives_its_sound() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(3_000);
    drop(r);
    fs::write(dir.path().join("session.json"), b"{\"version\":1,\"sta").unwrap();
    fs::write(dir.path().join("session.json.tmp"), b"half").unwrap();
    fs::write(dir.path().join("audio/0002.opus"), b"").unwrap();
    fs::write(dir.path().join("audio/notes.txt"), b"?").unwrap();
    let s = recover(dir.path()).unwrap();
    assert!((2_480..3_000).contains(&s.duration_ms));
    assert_eq!(s.audio.len(), 1);
    assert!(s.started_at.starts_with("20"), "{}", s.started_at);
    assert_eq!(session(dir.path()), s);
    let empty = tempdir().unwrap();
    assert_eq!(recover(empty.path()).unwrap().duration_ms, 0);
}

#[test]
fn a_newer_session_file_is_read_and_not_written() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(3_000);
    drop(r);
    let text = br#"{"version":2,"state":"levitating","startedAt":"2026-12-20T05:30:00.000Z"}"#;
    fs::write(dir.path().join("session.json"), text).unwrap();
    let bytes = fs::read(dir.path().join("audio/0001.opus")).unwrap();
    let s = recover(dir.path()).unwrap();
    assert!(s.duration_ms > 2_400);
    assert_eq!(fs::read(dir.path().join("session.json")).unwrap(), text);
    assert_eq!(fs::read(dir.path().join("audio/0001.opus")).unwrap(), bytes);
    let again = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(0));
    assert!(matches!(again, Err(Error::Closed)));
}

#[test]
fn never_starts_over_a_recording_that_is_there() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    drop(r);
    assert!(Recorder::start(dir.path(), &options(), now(0)).is_err());
    fs::remove_file(dir.path().join("session.json")).unwrap();
    assert!(Recorder::start(dir.path(), &options(), now(0)).is_err());
}

#[test]
fn goes_on_in_a_second_file_after_the_recorder_died() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(7_300);
    r.call(3_000);
    r.record(5_200);
    let t = r.t;
    drop(r);

    let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t + 900)).unwrap();
    let mut r = Rig::with(rec, dir.path(), t + 900);
    r.given = 12_500 * PER_MS;
    r.record(4_000);
    let s = r.finish();
    assert_eq!(s.audio.len(), 2);
    assert_eq!(s.audio[1].file, "audio/0002.opus");
    assert_eq!(s.audio[1].start_ms, s.audio[0].duration_ms);
    let first = s.audio[0].duration_ms;
    assert!((12_000..=12_500).contains(&first));
    assert_eq!(s.gaps.len(), 2);
    assert_eq!(
        s.gaps[0],
        Gap {
            at_ms: 7_300,
            length_ms: 3_000,
            reason: Reason::Call
        }
    );
    let gap = &s.gaps[1];
    assert_eq!((gap.at_ms, &gap.reason), (first, &Reason::Recorder));
    // Time away, and the sound that was lost: the whole is as long as the clock.
    assert_eq!(gap.length_ms + first, 12_500 + 900);
    assert_eq!(s.started_at, ieum_voice_core::clock::to_iso(WALL));
    let x = sound(dir.path(), &s);
    assert_eq!(x.len() as u64 / PER_MS, s.duration_ms);
    assert_is_input(&x[x.len() - 4_000 * PER_MS as usize..], 12_500 * PER_MS);
}

#[test]
fn dies_again_and_again() {
    let dir = tempdir().unwrap();
    let mut t = 0;
    for n in 0..6u32 {
        let mut r = if n == 0 {
            Rig::start(dir.path())
        } else {
            let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t)).unwrap();
            Rig::with(rec, dir.path(), t)
        };
        // Every third one dies before any sound.
        if n % 3 != 2 {
            r.record(1_500);
        }
        t = r.t + 400;
    }
    let s = recover(dir.path()).unwrap();
    assert_eq!(s.audio.len(), 4);
    assert!(s.duration_ms > 4 * 980);
    let total: u64 = s.gaps.iter().map(|g| g.length_ms).sum();
    // The breaks make up for what each crash lost, but for the last one.
    let clock = 4 * 1_500 + 4 * 400;
    let told = s.duration_ms + total;
    assert!(
        (clock - 560..=clock).contains(&told),
        "{told} of {clock}: {s:?}"
    );
}

#[test]
fn a_pause_and_a_question_live_through_a_crash() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.call(LONG + 100);
    r.record(3_000);
    r.event(Event::Pause);
    let s = session(dir.path());
    assert_eq!((s.state, s.confirm_from_ms), (State::Paused, Some(5_000)));
    assert_eq!(s.open_gap.as_ref().unwrap().at_ms, 8_000);
    let t = r.t + 60_000;
    drop(r);
    let rec = Recorder::resume(dir.path(), &options(), Reason::Recorder, now(t)).unwrap();
    let mut r = Rig::with(rec, dir.path(), t);
    assert!(
        r.commands.is_empty(),
        "a pause does not open the microphone"
    );
    r.event(Event::Resume);
    r.record(2_000);
    assert_eq!(r.rec.status().confirm_from_ms, Some(5_000));
    r.event(Event::DiscardAndFinish {
        confirm_from_ms: 5_000,
    });
    let s = r.end();
    assert_eq!((s.duration_ms, s.audio.len(), s.gaps.len()), (5_000, 1, 0));
    assert_eq!(sound_files(dir.path()).len(), 1, "the later file is gone");
    assert_eq!(sound(dir.path(), &s).len() as u64, 5_000 * PER_MS);
}

#[test]
fn discarding_cuts_to_the_sample() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(7_330);
    r.call(LONG + 100);
    r.record(61_230);
    let whole = {
        let copy = tempdir().unwrap();
        copy_dir(dir.path(), copy.path());
        sound(copy.path(), &recover(copy.path()).unwrap())
    };
    r.event(Event::DiscardAndFinish {
        confirm_from_ms: 7_330,
    });
    let s = r.end();
    assert_eq!(
        (s.duration_ms, s.cut_at_sample, s.gaps.len()),
        (7_330, None, 0)
    );
    let x = sound(dir.path(), &s);
    assert_eq!(x.len() as u64, 7_330 * PER_MS);
    assert_eq!(x, whole[..x.len()]);
    assert_eq!(recover(dir.path()).unwrap(), s);
}

#[test]
fn a_cut_that_a_power_cut_stopped_is_finished_later() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(7_330);
    r.call(LONG + 100);
    r.record(10_000);
    // The session file says what to cut, the sound is still whole.
    let mut s = session(dir.path());
    s.cut_at_sample = Some(7_330 * PER_MS);
    s.state = State::Finished;
    drop(r);
    fs::write(
        dir.path().join("session.json"),
        serde_json::to_vec(&s).unwrap(),
    )
    .unwrap();
    let s = recover(dir.path()).unwrap();
    assert_eq!((s.duration_ms, s.cut_at_sample), (7_330, None));
    assert_eq!(session(dir.path()).cut_at_sample, None);
}

#[test]
fn the_app_gone_for_ten_minutes_ends_it_with_all_the_sound() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(5_000);
    r.event(Event::AppLeft);
    r.record(LONG);
    let s = r.end();
    assert_eq!(s.finish_reason, Some(FinishReason::AppAbsent));
    assert_eq!(s.duration_ms, 5_000 + LONG as u64);
}

#[test]
fn a_silent_microphone_is_told_and_recorded() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    for _ in 0..1_200 {
        r.t += 10;
        r.rec.push(Pcm::I16(&[0; 441]), 44_100, 1, now(r.t));
        r.poll();
    }
    assert_eq!(r.notices(), [Notice::NoSound]);
    assert!(r.rec.status().no_sound);
    assert_eq!(r.finish().duration_ms, 12_000);
}

#[test]
fn a_job_that_was_never_run_is_handed_out_again() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    r.rec.event(Event::Pause, now(r.t));
    assert!(
        r.rec.poll(now(r.t)).sync.is_some(),
        "dropped without running"
    );
    r.silent(1_000);
    assert_eq!(session(dir.path()).state, State::Paused);
}

#[test]
fn a_rate_that_makes_no_sense_is_not_recorded() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.rec.push(Pcm::F32(&[0.5; 480]), 4_000_000_000, 1, now(10));
    r.rec.push(Pcm::F32(&[0.5; 480]), 0, 0, now(10));
    assert_eq!(r.finish().duration_ms, 0);
}

#[test]
fn status_tells_level_and_time() {
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    let s = r.rec.status();
    assert_eq!((s.duration_ms, s.state), (1_000, State::Recording));
    assert!(s.level > 0.1 && s.level <= 1.0);
    assert!(r.rec.status().level < f32::EPSILON);
}

/// Another program that reads the file without sharing it, as some virus
/// scanners do.
#[cfg(windows)]
#[test]
fn a_locked_session_file_is_written_later() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempdir().unwrap();
    let mut r = Rig::start(dir.path());
    r.record(1_000);
    let lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(dir.path().join("session.json"))
        .unwrap();
    r.rec.event(Event::Pause, now(r.t));
    let mut failed = 0;
    for _ in 0..30 {
        r.t += 100;
        let step = r.rec.poll(now(r.t));
        r.commands.extend(step.commands);
        failed += usize::from(step.sync.is_some_and(|j| j.run().is_err()));
    }
    assert!((4..=8).contains(&failed), "{failed}");
    assert_eq!(r.notices(), [Notice::CannotWrite]);
    drop(lock);
    r.silent(1_000);
    assert_eq!(session(dir.path()).state, State::Paused);
    assert_eq!(r.finish().duration_ms, 1_000);
}
