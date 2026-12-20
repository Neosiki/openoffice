//! A recording: the microphone's samples in, a session folder out.
//!
//! The platform runs one loop, several times a second, on a thread of its own
//! that the microphone's callback only fills a buffer for:
//!
//! 1. [`Recorder::push`] every piece of sound that is ready, stamped with the
//!    time **its last sample was captured**.
//! 2. [`Recorder::event`] whatever happened meanwhile.
//! 3. [`Recorder::poll`], then do the commands, and run the [`SyncJob`] on this
//!    thread or, better, on another one: a slow disk must not hold up the sound.
//!
//! The loop ends at [`Command::Finished`]. A program that is being shut down
//! sends [`Event::Finish`], polls, runs the job and may go.
//!
//! What a sudden end costs: the program alone, half a second (one page); the
//! power, what came after the last sync, four to five seconds.

use std::fs::{self, File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use crate::clock::{Now, from_iso, to_iso};
use crate::formats::RATES;
use crate::machine::{ClosedBreak, Command, Event, Limits, Machine, Notice, Platform, Saved};
use crate::mixer::Mixer;
pub use crate::mixer::Pcm;
use crate::opus_file::OpusWriter;
use crate::resample::Resampler;
use crate::session::{self, Device, FinishReason, Gap, OpenGap, Reason, Session, Sound, State};
use crate::speech::SpeechDetector;
use crate::{Error, PER_MS, RATE, Result};

/// Time between two syncs. With the half second a page waits and the sync's
/// own time this stays within the five seconds a power cut may cost.
const SYNC_EVERY_MS: i64 = 4_000;
/// How long a failed write waits before the next try.
const RETRY_MS: i64 = 500;
/// Encoded sound kept while the disk does not take it: about a quarter hour.
const MAX_HELD: usize = 4 << 20;
/// How long the end waits for a disk that does not answer. The sound that did
/// get there is whole, and opening the folder again repairs the rest.
const GIVE_UP_MS: i64 = 30_000;

#[derive(Debug, Clone)]
pub struct Options {
    pub platform: Platform,
    /// The microphone the person chose. `None` follows the system's default.
    pub microphone: Option<String>,
    /// Opus effort: 10 on a computer, 5 on a phone.
    pub complexity: i32,
    pub limits: Limits,
}

/// What to do after a [`Recorder::poll`].
#[must_use]
#[derive(Default)]
pub struct Step {
    pub commands: Vec<Command>,
    pub sync: Option<SyncJob>,
}

/// What the screen shows while recording.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub state: State,
    pub duration_ms: u64,
    /// The loudest sample since the last question, 0 to 1.
    pub level: f32,
    /// The microphone gives nothing but zeros.
    pub no_sound: bool,
    pub microphone: Option<Device>,
    pub open_gap: Option<OpenGap>,
    pub confirm_from_ms: Option<u64>,
}

#[derive(Default)]
struct Shared {
    /// The newest `session.json` that is on disk.
    done: AtomicU64,
    busy: AtomicBool,
    failed: AtomicBool,
}

/// Puts the sound so far and `session.json` safely on disk. May run anywhere;
/// the recorder hands out the next one only when this one is gone.
pub struct SyncJob {
    sound: Sync,
    json: Vec<u8>,
    number: u64,
    dir: PathBuf,
    shared: Arc<Shared>,
}

enum Sync {
    /// The file still being written.
    Running(File),
    /// The file that is complete, and the cut a person asked for, with the
    /// `session.json` that lets a recovery finish it.
    Last(PathBuf, Option<Cut>),
}

struct Cut {
    sounds: Vec<Sound>,
    keep: u64,
    json: Vec<u8>,
}

impl SyncJob {
    /// The recorder sees by itself that a job failed or was dropped. It tells
    /// the person and tries again.
    pub fn run(self) -> Result<()> {
        match &self.sound {
            Sync::Running(sound) => sound.sync_all()?,
            Sync::Last(path, cut) => {
                OpenOptions::new().write(true).open(path)?.sync_all()?;
                if let Some(cut) = cut {
                    session::write(&self.dir, &cut.json)?;
                    session::cut(&self.dir, &cut.sounds, cut.keep)?;
                }
            }
        }
        session::write(&self.dir, &self.json)?;
        self.shared.done.store(self.number, Ordering::Release);
        Ok(())
    }
}

impl Drop for SyncJob {
    fn drop(&mut self) {
        if self.shared.done.load(Ordering::Acquire) != self.number {
            self.shared.failed.store(true, Ordering::Release);
        }
        self.shared.busy.store(false, Ordering::Release);
    }
}

/// The sound file being written. Bytes the disk refuses wait here.
struct SoundFile {
    /// `None` once the recording has ended and everything is written.
    file: Option<File>,
    len: u64,
    held: Vec<u8>,
    retry_at: Option<i64>,
}

impl SoundFile {
    /// `true` when nothing waits any more.
    fn write(&mut self, now: Now) -> bool {
        if self.held.is_empty() {
            return true;
        }
        if self.retry_at.is_some_and(|t| now.boot_ms < t) {
            return false;
        }
        let Some(file) = &mut self.file else {
            return true;
        };
        // From the last good byte: a failed write may have left some behind.
        let done = file
            .seek(SeekFrom::Start(self.len))
            .and_then(|_| file.write_all(&self.held));
        match done {
            Ok(()) => {
                self.len += self.held.len() as u64;
                self.held.clear();
                self.held.shrink_to(1 << 16);
                self.retry_at = None;
                true
            }
            Err(_) => {
                self.retry_at = Some(now.boot_ms + RETRY_MS);
                false
            }
        }
    }
}

/// Sound from one opened microphone, until it ends or changes its format.
struct Stream {
    rate: u32,
    channels: u16,
    mixer: Mixer,
    resampler: Resampler,
    /// The note position it began at, and the break count then.
    from: u64,
    breaks: u64,
}

pub struct Recorder {
    dir: PathBuf,
    machine: Machine,
    writer: OpusWriter,
    file: SoundFile,
    /// Finished sound files, and the number of the one being written.
    sounds: Vec<Sound>,
    number: u32,
    /// Samples in the finished ones.
    before: u64,
    stream: Option<Stream>,
    speech: SpeechDetector,
    mono: Vec<f32>,
    out: Vec<f32>,
    peak: f32,

    /// The wall clock at the first sound, once there is one.
    started_ms: i64,
    started: bool,
    unknown: serde_json::Map<String, serde_json::Value>,

    shared: Arc<Shared>,
    /// Counts the versions of `session.json`.
    made: u64,
    /// What the newest one says, without the times that always run.
    said: Option<Session>,
    /// How much sound the last job covers, and when the next one is due.
    synced: u64,
    sync_at: i64,
    retry_at: i64,
    told_cannot_write: bool,
    ending: Option<Ending>,
    pending: Vec<Command>,
}

struct Ending {
    reason: FinishReason,
    give_up_at: i64,
    /// The version of `session.json` that ends it.
    version: Option<u64>,
    told: bool,
}

impl Recorder {
    /// Begins a recording in a folder that holds none yet. The microphone is
    /// asked for by the first [`Recorder::poll`].
    pub fn start(dir: &Path, options: &Options, now: Now) -> Result<Self> {
        let opened = session::open(dir)?;
        if opened.session.is_some() || opened.next != 1 {
            return Err(Error::Closed);
        }
        let machine = Machine::start(
            options.limits.clone(),
            options.platform,
            options.microphone.clone(),
            now,
        );
        Self::begin(dir, options, machine, Vec::new(), 1, now)
    }

    /// Goes on in a folder whose recorder died, in a new sound file. The time
    /// since its last sound becomes a break with the reason `why`. Not for a
    /// folder that is finished, and not while another recorder writes it.
    pub fn resume(dir: &Path, options: &Options, why: Reason, now: Now) -> Result<Self> {
        let opened = session::open(dir)?;
        let sounds: Vec<Sound> = opened
            .sounds
            .into_iter()
            .filter(|s| s.samples > 0)
            .collect();
        let samples: u64 = sounds.iter().map(|s| s.samples).sum();
        let duration_ms = samples / PER_MS;
        let session = match opened.session {
            Some(s) if s.state == State::Finished || s.version > session::VERSION => {
                return Err(Error::Closed);
            }
            s => s.unwrap_or_default(),
        };
        // The file says which time belonged to which place; what was recorded
        // since then, or lost since then, moves it.
        let last_wall = session
            .sound_until
            .as_deref()
            .and_then(from_iso)
            .map(|t| t + duration_ms as i64 - session.duration_ms as i64)
            .or_else(|| session::last_written(dir, &sounds))
            .map_or(now.wall_ms, |t| t.min(now.wall_ms));
        let at_wall = |wall_ms: i64| now.earlier((now.wall_ms - wall_ms).max(0));
        let saved = Saved {
            samples,
            state: session.state,
            gaps: session
                .gaps
                .iter()
                .map(|g| ClosedBreak {
                    at: (g.at_ms * PER_MS).min(samples),
                    length_ms: g.length_ms,
                    reason: g.reason.clone(),
                })
                .collect(),
            open: session
                .open_gap
                .as_ref()
                .and_then(|g| Some((g.reason.clone(), at_wall(from_iso(&g.since)?)))),
            last_sound: at_wall(last_wall),
            why,
            confirm_from: session.confirm_from_ms.map(|ms| (ms * PER_MS).min(samples)),
        };
        let machine = Machine::resume(
            options.limits.clone(),
            options.platform,
            options.microphone.clone(),
            saved,
            now,
        );
        let mut recorder = Self::begin(dir, options, machine, sounds, opened.next, now)?;
        recorder.started_ms = from_iso(&session.started_at)
            .filter(|t| *t > 0)
            .unwrap_or(last_wall - duration_ms as i64);
        recorder.started = true;
        recorder.unknown = session.unknown;
        Ok(recorder)
    }

    fn begin(
        dir: &Path,
        options: &Options,
        machine: Machine,
        sounds: Vec<Sound>,
        number: u32,
        now: Now,
    ) -> Result<Self> {
        let path = dir.join(session::file_name(number));
        if let Some(audio) = path.parent() {
            fs::create_dir_all(audio)?;
        }
        // Never over a file that is there.
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        let mut writer = OpusWriter::new(number, options.complexity)?;
        file.write_all(&writer.out)?;
        let file = SoundFile {
            file: Some(file),
            len: writer.out.len() as u64,
            held: Vec::new(),
            retry_at: None,
        };
        writer.out.clear();
        session::sync_dir(path.parent());
        Ok(Self {
            dir: dir.to_owned(),
            machine,
            writer,
            file,
            before: sounds.iter().map(|s| s.samples).sum(),
            sounds,
            number,
            stream: None,
            speech: SpeechDetector::default(),
            mono: Vec::new(),
            out: Vec::new(),
            peak: 0.0,
            started_ms: now.wall_ms,
            started: false,
            unknown: serde_json::Map::new(),
            shared: Arc::default(),
            made: 0,
            said: None,
            synced: 0,
            sync_at: now.boot_ms,
            retry_at: now.boot_ms,
            told_cannot_write: false,
            ending: None,
            pending: Vec::new(),
        })
    }

    /// Takes a piece of sound whose last sample was captured at `at`. Any rate,
    /// any number of channels, and both may change from piece to piece.
    pub fn push(&mut self, pcm: Pcm<'_>, rate: u32, channels: u16, at: Now) {
        let frames = pcm.len() / usize::from(channels.max(1));
        if frames == 0 || !RATES.contains(&rate) || self.ending.is_some() {
            return;
        }
        let length_ms = (frames as u64 * 1000).div_ceil(u64::from(rate)) as i64;
        let taken = self.machine.sound(at, length_ms);
        self.end_stream_if(|s, breaks| {
            s.breaks != breaks || s.rate != rate || s.channels != channels
        });
        if !taken {
            return;
        }
        if !self.started {
            self.started = true;
            self.started_ms = at.earlier(length_ms).wall_ms;
        }
        let breaks = self.machine.breaks();
        let from = self.machine.samples();
        let stream = self.stream.get_or_insert_with(|| Stream {
            rate,
            channels,
            mixer: Mixer::new(usize::from(channels)),
            resampler: Resampler::new(rate, RATE),
            from,
            breaks,
        });
        self.mono.clear();
        stream.mixer.push(pcm, &mut self.mono);
        let peak = self.mono.iter().fold(0f32, |m, v| m.max(v.abs()));
        self.peak = self.peak.max(peak);
        stream.resampler.push(&self.mono, &mut self.out);
        let samples = stream.from + stream.resampler.total();
        let speech = self.speech.push(&self.out);
        self.encode();
        self.machine.recorded(samples, peak == 0.0, speech);
        self.write(at);
    }

    /// Tells what happened. Hand over the sound that came before it first.
    pub fn event(&mut self, event: Event, now: Now) {
        if self.ending.is_none() {
            self.machine.event(event, now);
            self.after(now);
        }
    }

    /// Moves time on and returns what to do.
    pub fn poll(&mut self, now: Now) -> Step {
        if self.ending.is_none() {
            self.machine.poll(now);
        }
        self.after(now);
        self.write(now);
        if self.shared.failed.swap(false, Ordering::AcqRel) {
            self.cannot_write();
            self.said = None;
            self.retry_at = now.boot_ms + RETRY_MS;
        }
        let idle = !self.shared.busy.load(Ordering::Acquire) && now.boot_ms >= self.retry_at;
        let sync = if !idle {
            None
        } else if self.ending.is_some() {
            self.last_job()
        } else {
            self.next_job(now)
        };
        if sync.is_some() {
            self.shared.busy.store(true, Ordering::Release);
        }
        let done = self.shared.done.load(Ordering::Acquire);
        if done == self.made && self.file.held.is_empty() {
            self.told_cannot_write = false;
        }
        if let Some(e) = self.ending.as_mut().filter(|e| !e.told)
            && (e.version == Some(done) || now.boot_ms >= e.give_up_at)
        {
            e.told = true;
            self.pending.push(Command::Finished { reason: e.reason });
        }
        Step {
            commands: std::mem::take(&mut self.pending),
            sync,
        }
    }

    pub fn status(&mut self) -> Status {
        Status {
            state: self.machine.state(),
            duration_ms: self.machine.samples() / PER_MS,
            level: std::mem::take(&mut self.peak).min(1.0),
            no_sound: self.machine.no_sound(),
            microphone: self.machine.device().cloned(),
            open_gap: self.open_gap(),
            confirm_from_ms: self.machine.confirm_from_ms(),
        }
    }

    // ---- inside -----------------------------------------------------------

    fn encode(&mut self) {
        if self.writer.push(&self.out).is_err() {
            // libopus refuses only wrong arguments, and these never change.
            self.cannot_write();
        }
        self.out.clear();
        self.file.held.append(&mut self.writer.out);
    }

    fn end_stream_if(&mut self, ended: impl Fn(&Stream, u64) -> bool) {
        let breaks = self.machine.breaks();
        if let Some(mut stream) = self.stream.take_if(|s| ended(s, breaks)) {
            // The last samples are still inside the rate change.
            stream.resampler.finish(&mut self.out);
            self.encode();
            // A break may last for hours, so nothing waits for a full page.
            self.writer.flush();
            self.file.held.append(&mut self.writer.out);
        }
    }

    /// What follows from a change of the machine.
    fn after(&mut self, now: Now) {
        self.end_stream_if(|s, breaks| s.breaks != breaks);
        self.pending.extend(self.machine.take_commands());
        if let (Some(reason), None) = (self.machine.finished(), &self.ending) {
            if self.writer.finish().is_err() {
                self.cannot_write();
            }
            self.file.held.append(&mut self.writer.out);
            self.ending = Some(Ending {
                reason,
                give_up_at: now.boot_ms + GIVE_UP_MS,
                version: None,
                told: false,
            });
        }
    }

    fn write(&mut self, now: Now) {
        if !self.file.write(now) {
            self.cannot_write();
            if self.file.held.len() > MAX_HELD && self.ending.is_none() {
                self.machine.finish(FinishReason::Disk);
                self.after(now);
            }
        }
    }

    fn cannot_write(&mut self) {
        if !self.told_cannot_write {
            self.told_cannot_write = true;
            self.pending.push(Command::Notify {
                notice: Notice::CannotWrite,
            });
        }
    }

    /// A job when it is time for one, or at once when more than the length of
    /// the recording changed.
    fn next_job(&mut self, now: Now) -> Option<SyncJob> {
        let session = self.session();
        let said = Session {
            duration_ms: 0,
            sound_until: None,
            audio: Vec::new(),
            ..session.clone()
        };
        let changed = self.said.as_ref() != Some(&said);
        let due = now.boot_ms >= self.sync_at && self.synced != self.file.len;
        if !changed && !due {
            return None;
        }
        let Some(sound) = self.file.file.as_ref().and_then(|f| f.try_clone().ok()) else {
            self.shared.failed.store(true, Ordering::Release);
            return None;
        };
        self.said = Some(said);
        self.synced = self.file.len;
        self.sync_at = now.boot_ms + SYNC_EVERY_MS;
        self.made += 1;
        Some(self.job(Sync::Running(sound), &session))
    }

    /// The job that ends the recording, until it has worked.
    fn last_job(&mut self) -> Option<SyncJob> {
        let version = self.ending.as_ref().and_then(|e| e.version);
        let done = self.shared.done.load(Ordering::Acquire);
        if !self.file.held.is_empty() || version == Some(done) {
            return None;
        }
        // Windows does not replace a file that is open here.
        self.file.file = None;
        if version.is_none() {
            self.made += 1;
        }
        if let Some(e) = &mut self.ending {
            e.version = Some(self.made);
        }
        let mut session = self.session();
        let mut cut = None;
        if let Some(keep) = self.machine.cut() {
            let mut sounds = self.sounds.clone();
            sounds.push(Sound {
                number: self.number,
                samples: self.writer.samples(),
            });
            session.audio = session::pieces(&session::shortened(&sounds, keep));
            let marked = Session {
                cut_at_sample: Some(keep),
                ..session.clone()
            };
            cut = Some(Cut {
                sounds,
                keep,
                json: to_json(&marked),
            });
        }
        let path = self.dir.join(session::file_name(self.number));
        Some(self.job(Sync::Last(path, cut), &session))
    }

    fn job(&self, sound: Sync, session: &Session) -> SyncJob {
        SyncJob {
            sound,
            json: to_json(session),
            number: self.made,
            dir: self.dir.clone(),
            shared: Arc::clone(&self.shared),
        }
    }

    fn open_gap(&self) -> Option<OpenGap> {
        self.machine.open_break().map(|b| OpenGap {
            at_ms: b.at / PER_MS,
            reason: b.reason.clone(),
            since: to_iso(b.since.wall_ms),
        })
    }

    fn session(&self) -> Session {
        let samples = self.machine.samples();
        let mut sounds = self.sounds.clone();
        sounds.push(Sound {
            number: self.number,
            samples: samples.saturating_sub(self.before),
        });
        Session {
            version: session::VERSION,
            state: self.machine.state(),
            started_at: to_iso(self.started_ms),
            duration_ms: samples / PER_MS,
            sound_until: Some(to_iso(
                (self.machine.last_sound()).map_or(self.started_ms, |t| t.wall_ms),
            )),
            microphone: self.machine.device().cloned(),
            gaps: self
                .machine
                .gaps()
                .iter()
                .map(|g| Gap {
                    at_ms: g.at / PER_MS,
                    length_ms: g.length_ms,
                    reason: g.reason.clone(),
                })
                .collect(),
            open_gap: self.open_gap(),
            audio: session::pieces(&sounds),
            confirm_from_ms: self.machine.confirm_from_ms(),
            finish_reason: self.machine.finished(),
            cut_at_sample: None,
            unknown: self.unknown.clone(),
        }
    }
}

fn to_json(session: &Session) -> Vec<u8> {
    // Plain numbers, text and lists: there is nothing that could fail.
    serde_json::to_vec_pretty(session).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(t: i64) -> Now {
        Now {
            boot_ms: t,
            wall_ms: t,
        }
    }

    struct Run {
        rec: Recorder,
        t: i64,
        notices: usize,
        done: Option<FinishReason>,
    }

    impl Run {
        fn new(dir: &Path) -> Self {
            let options = Options {
                platform: Platform::Computer,
                microphone: None,
                complexity: 0,
                limits: Limits::default(),
            };
            Run {
                rec: Recorder::start(dir, &options, at(0)).unwrap(),
                t: 0,
                notices: 0,
                done: None,
            }
        }

        fn record(&mut self, tenths: usize) {
            for _ in 0..tenths {
                self.t += 100;
                self.rec.push(Pcm::F32(&[0.1; 4800]), RATE, 1, at(self.t));
                self.poll();
            }
        }

        fn poll(&mut self) {
            let step = self.rec.poll(at(self.t));
            for c in step.commands {
                match c {
                    Command::Notify {
                        notice: Notice::CannotWrite,
                    } => self.notices += 1,
                    Command::Finished { reason } => self.done = Some(reason),
                    _ => {}
                }
            }
            if let Some(job) = step.sync {
                let _ = job.run();
            }
        }
    }

    /// A handle that refuses to write, as a full or vanished disk does.
    fn refuse(run: &mut Run, dir: &Path) -> Option<File> {
        let refusing = File::open(dir.join("audio/0001.opus")).unwrap();
        run.rec.file.file.replace(refusing)
    }

    #[test]
    fn a_disk_that_refuses_for_a_while_costs_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let mut run = Run::new(dir.path());
        run.record(50);
        let good = refuse(&mut run, dir.path());
        run.record(600);
        assert_eq!(run.notices, 1);
        assert!(run.rec.file.held.len() > 10_000);
        run.rec.file.file = good;
        run.record(50);
        assert!(run.rec.file.held.is_empty());
        run.rec.event(
            Event::Finish {
                reason: FinishReason::Person,
            },
            at(run.t),
        );
        run.poll();
        run.poll();
        assert_eq!(run.done, Some(FinishReason::Person));
        let length = session::read(dir.path()).unwrap().duration_ms;
        assert_eq!(length, 70_000);
        let path = dir.path().join("audio/0001.opus");
        let measured = crate::opus_file::measure(File::open(path).unwrap()).unwrap();
        assert_eq!(measured.samples, 70 * u64::from(RATE));
    }

    #[test]
    fn a_disk_that_keeps_refusing_ends_it_with_what_it_has() {
        let dir = tempfile::tempdir().unwrap();
        let mut run = Run::new(dir.path());
        run.record(50);
        refuse(&mut run, dir.path());
        run.record(1);
        run.rec.file.held.resize(MAX_HELD, 0);
        run.record(10);
        assert_eq!(run.rec.status().state, State::Finished);
        assert_eq!(run.done, None, "it still tries");
        for _ in 0..350 {
            run.t += 100;
            run.poll();
        }
        assert_eq!(run.done, Some(FinishReason::Disk));
        drop(run);
        let s = session::recover(dir.path()).unwrap();
        assert!((4_000..5_000).contains(&s.duration_ms), "{}", s.duration_ms);
    }
}
