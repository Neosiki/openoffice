//! What a recording does when something happens to it: a break, a sleep, an
//! answer, a disk that fills up. Pure: time comes in, commands go out.
//!
//! Two questions exist, and they differ on purpose. After a long call or a
//! missing microphone the person is there, so recording goes on first and then
//! asks ([`Notice::AskAfterBreak`], `confirmFromMs`). After a long sleep the
//! laptop may be somewhere else, so it asks first ([`State::Asking`]).

use serde::{Deserialize, Serialize};

use crate::PER_MS;
use crate::clock::Now;
use crate::session::{Device, FinishReason, Reason, State};

/// The times and sizes that may be tuned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Limits {
    /// A break up to and including this long goes on by itself.
    pub long_break_ms: i64,
    /// How long the recording goes on without the app.
    pub app_absent_ms: i64,
    /// Nothing but zeros for longer than this is worth a notice.
    pub zero_sound_ms: u64,
    /// No speech, or a pause, for this long is worth a notice.
    pub forgotten_ms: u64,
    /// How long the chosen microphone must be back before it is used again.
    pub chosen_back_ms: i64,
    /// A microphone that gives nothing for this long is opened anew.
    pub stall_ms: i64,
    /// How long opening a microphone may take. Bluetooth takes seconds.
    pub open_ms: i64,
    /// Time between tries while no microphone works.
    pub retry_ms: i64,
    /// Nothing at all ran for this long: the computer, or the app, was asleep.
    pub hole_ms: i64,
    /// Free bytes below which to warn, and below which to finish.
    pub disk_warn: u64,
    pub disk_stop: u64,
    /// The same for a recording that was started on a disk fuller than that.
    pub disk_floor: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            long_break_ms: 10 * 60_000,
            app_absent_ms: 10 * 60_000,
            zero_sound_ms: 10_000,
            forgotten_ms: 30 * 60_000,
            chosen_back_ms: 10_000,
            stall_ms: 2_000,
            open_ms: 8_000,
            retry_ms: 3_000,
            hole_ms: 10_000,
            disk_warn: 400 << 20,
            disk_stop: 200 << 20,
            disk_floor: 20 << 20,
        }
    }
}

/// Free bytes below which the start screen should warn: three hours of sound
/// and what [`Limits::disk_stop`] leaves untouched.
pub const LOW_AT_START: u64 = (200 << 20) + (45 << 20);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    Computer,
    /// No sleep question: a phone that stops the app is a break like a call.
    Phone,
}

/// What the platform and the person tell the recorder.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Event {
    /// The microphones there are now, the system's default first.
    Devices {
        devices: Vec<Device>,
    },
    /// The microphone that was opened. Say it again when the system moves the
    /// stream to another one.
    Opened {
        device: Device,
    },
    OpenFailed {
        why: OpenError,
    },
    /// The stream ended with an error, or its microphone is gone.
    Lost,
    /// The system took the microphone away (a call, another app) and will say
    /// when it gives it back. Nothing is opened until then.
    Interrupted {
        reason: Reason,
    },
    InterruptionEnded,
    /// Resume after a pause, go on after a sleep, or the person opened the app
    /// the phone was waiting for.
    Resume,
    Pause,
    Finish {
        reason: FinishReason,
    },
    /// The answers to [`Notice::AskAfterBreak`]. `confirm_from_ms` says which
    /// question is answered: an answer to an older one does nothing.
    KeepRecording {
        confirm_from_ms: u64,
    },
    DiscardAndFinish {
        confirm_from_ms: u64,
    },
    AppLeft,
    AppCame,
    DiskFree {
        bytes: u64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OpenError {
    /// Missing, busy, broken.
    Failed,
    /// The system does not let this app use the microphone.
    NotAllowed,
    /// The phone does it only while the app is in front.
    NeedsPerson,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Command {
    /// Open this microphone (`null`: the system's default), closing any other.
    Open {
        device: Option<String>,
    },
    Close,
    Notify {
        notice: Notice,
    },
    /// Everything is on disk. The recorder is done and takes nothing more.
    Finished {
        reason: FinishReason,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Notice {
    /// Recording went on after a long break. Keep it, or cut it off there?
    AskAfterBreak {
        confirm_from_ms: u64,
        reason: Reason,
        length_ms: u64,
    },
    /// The computer slept for long. Go on, or finish here?
    AskAfterSleep {
        length_ms: u64,
    },
    /// Recording goes on with another microphone.
    Switched {
        device: Device,
    },
    /// No microphone works. Waiting for one.
    NoMicrophone,
    MicrophoneNotAllowed,
    /// Open the app to go on.
    OpenApp,
    /// The microphone gives nothing but zeros.
    NoSound,
    NoSpeech,
    PausedLong,
    DiskLow,
    /// The disk does not take the sound. It is kept in memory and tried again.
    CannotWrite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    Running,
    Paused,
    Asking,
    Finished(FinishReason),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mic {
    Closed,
    /// Asked for at this time.
    Opening(i64),
    Live,
    /// None works; try again at this time.
    Waiting(i64),
    /// The system has it.
    Held,
    NeedsPerson,
}

/// A break that is still going on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Break {
    pub reason: Reason,
    /// Where the sound stopped, in samples and on both clocks.
    pub at: u64,
    pub since: Now,
    /// A person ended it, so there is nothing to ask.
    by_person: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClosedBreak {
    pub at: u64,
    pub length_ms: u64,
    pub reason: Reason,
}

/// What a machine needs to go on where another one stopped.
pub struct Saved {
    pub samples: u64,
    pub state: State,
    pub gaps: Vec<ClosedBreak>,
    /// The break it was in, if any.
    pub open: Option<(Reason, Now)>,
    /// When the last sound was recorded, reckoned back from now because only
    /// the wall clock lived through the crash, and why there is none since.
    pub last_sound: Now,
    pub why: Reason,
    pub confirm_from: Option<u64>,
}

pub struct Machine {
    limits: Limits,
    platform: Platform,
    chosen: Option<String>,
    mode: Mode,
    mic: Mic,
    /// Note position in samples, and the end of the last sound.
    samples: u64,
    last_sound: Option<Now>,
    open: Option<Break>,
    gaps: Vec<ClosedBreak>,
    confirm_from: Option<u64>,
    cut: Option<u64>,
    /// The last time anything ran.
    seen: Now,

    devices: Option<Vec<Device>>,
    device: Option<Device>,
    /// The microphone sound last came from, to notice a switch.
    heard_from: Option<Device>,
    attempt: usize,
    told_no_microphone: bool,
    told_not_allowed: bool,
    /// Since when the chosen microphone has been back.
    chosen_back: Option<i64>,

    app_left: Option<i64>,
    paused_at: Option<i64>,
    /// Samples since the last one that was not zero, and since the last speech.
    zeros: u64,
    speechless: u64,
    told_no_sound: bool,
    told_no_speech: bool,
    told_paused: bool,
    told_disk: bool,
    disk_stop: Option<u64>,

    commands: Vec<Command>,
    /// Counts the breaks, so the writer knows when one stream of sound ended.
    breaks: u64,
}

impl Machine {
    pub fn start(limits: Limits, platform: Platform, chosen: Option<String>, now: Now) -> Self {
        let mut m = Self::idle(limits, platform, chosen, now);
        m.open_microphone(now);
        m
    }

    /// Goes on in a folder after the recorder was gone.
    pub fn resume(
        limits: Limits,
        platform: Platform,
        chosen: Option<String>,
        saved: Saved,
        now: Now,
    ) -> Self {
        let mut m = Self::idle(limits, platform, chosen, now);
        m.samples = saved.samples;
        m.gaps = saved.gaps;
        m.confirm_from = saved.confirm_from;
        let (reason, since) = saved.open.unwrap_or((saved.why, saved.last_sound));
        m.last_sound = Some(since);
        m.begin_break(reason, now);
        m.last_sound = Some(saved.last_sound);
        if let Some(open) = &mut m.open {
            open.by_person = saved.state == State::WaitingUser;
        }
        match saved.state {
            State::Paused => {
                m.mode = Mode::Paused;
                m.paused_at = Some(now.boot_ms);
            }
            State::Asking => m.mode = Mode::Asking,
            _ => m.open_microphone(now),
        }
        m
    }

    fn idle(limits: Limits, platform: Platform, chosen: Option<String>, now: Now) -> Self {
        Self {
            limits,
            platform,
            chosen,
            mode: Mode::Running,
            mic: Mic::Closed,
            samples: 0,
            last_sound: None,
            open: None,
            gaps: Vec::new(),
            confirm_from: None,
            cut: None,
            seen: now,
            devices: None,
            device: None,
            heard_from: None,
            attempt: 0,
            told_no_microphone: false,
            told_not_allowed: false,
            chosen_back: None,
            app_left: None,
            paused_at: None,
            zeros: 0,
            speechless: 0,
            told_no_sound: false,
            told_no_speech: false,
            told_paused: false,
            told_disk: false,
            disk_stop: None,
            commands: Vec::new(),
            breaks: 0,
        }
    }

    #[must_use]
    pub fn state(&self) -> State {
        match (self.mode, self.mic) {
            (Mode::Finished(_), _) => State::Finished,
            (Mode::Paused, _) => State::Paused,
            (Mode::Asking, _) => State::Asking,
            (Mode::Running, Mic::NeedsPerson) => State::WaitingUser,
            (Mode::Running, Mic::Waiting(_) | Mic::Held) => State::WaitingMicrophone,
            // Not called a recording while it only tries again and again.
            (Mode::Running, Mic::Opening(since))
                if self.told_no_microphone
                    || self.told_not_allowed
                    || self.seen.boot_ms - since > self.limits.stall_ms =>
            {
                State::WaitingMicrophone
            }
            (Mode::Running, _) => State::Recording,
        }
    }

    #[must_use]
    pub fn finished(&self) -> Option<FinishReason> {
        match self.mode {
            Mode::Finished(reason) => Some(reason),
            _ => None,
        }
    }

    /// Where the sound has to be cut after a discard.
    #[must_use]
    pub fn cut(&self) -> Option<u64> {
        self.cut
    }

    #[must_use]
    pub fn samples(&self) -> u64 {
        self.samples
    }

    #[must_use]
    pub fn gaps(&self) -> &[ClosedBreak] {
        &self.gaps
    }

    #[must_use]
    pub fn open_break(&self) -> Option<&Break> {
        // Before the first sound there is nothing to break.
        self.open.as_ref().filter(|b| b.at > 0)
    }

    #[must_use]
    pub fn confirm_from_ms(&self) -> Option<u64> {
        self.confirm_from.map(|s| s / PER_MS)
    }

    #[must_use]
    pub fn device(&self) -> Option<&Device> {
        self.device.as_ref()
    }

    #[must_use]
    pub fn no_sound(&self) -> bool {
        self.told_no_sound
    }

    pub(crate) fn last_sound(&self) -> Option<Now> {
        self.last_sound
    }

    pub(crate) fn breaks(&self) -> u64 {
        self.breaks
    }

    pub fn take_commands(&mut self) -> Vec<Command> {
        std::mem::take(&mut self.commands)
    }

    pub(crate) fn notify(&mut self, notice: Notice) {
        self.commands.push(Command::Notify { notice });
    }

    // ---- sound ----------------------------------------------------------

    /// A piece of sound is there, `length_ms` long and ending at `at`. `false`
    /// when it must not be recorded.
    pub fn sound(&mut self, at: Now, length_ms: i64) -> bool {
        let start = at.earlier(length_ms);
        self.wake(start, true);
        if at.boot_ms > self.seen.boot_ms {
            self.seen = at;
        }
        if self.mode != Mode::Running || !matches!(self.mic, Mic::Live | Mic::Opening(_)) {
            return false;
        }
        if let Some(last) = self.last_sound.filter(|_| self.open.is_none())
            && start.boot_ms - last.boot_ms > self.limits.stall_ms
        {
            // The loop was too busy to see that the microphone stood still.
            self.begin_break(Reason::Microphone, at);
        }
        self.end_break(start);
        self.mic = Mic::Live;
        self.attempt = 0;
        self.told_no_microphone = false;
        self.told_not_allowed = false;
        self.last_sound = Some(at);
        self.hear_device();
        true
    }

    /// The piece [`Machine::sound`] let through is written: the note is this
    /// long now.
    pub fn recorded(&mut self, samples: u64, all_zero: bool, speech: bool) {
        let more = samples.saturating_sub(self.samples);
        self.samples = samples;
        if all_zero {
            self.zeros += more;
            if self.zeros > self.limits.zero_sound_ms * PER_MS && !self.told_no_sound {
                self.told_no_sound = true;
                self.notify(Notice::NoSound);
            }
        } else {
            self.zeros = 0;
            self.told_no_sound = false;
        }
        if speech {
            self.speechless = 0;
            self.told_no_speech = false;
        } else {
            self.speechless += more;
            if self.speechless >= self.limits.forgotten_ms * PER_MS && !self.told_no_speech {
                self.told_no_speech = true;
                self.notify(Notice::NoSpeech);
            }
        }
    }

    fn hear_device(&mut self) {
        // A default microphone has no name until the platform says which it is.
        let Some(device) = self.device.clone() else {
            return;
        };
        if self.heard_from.as_ref().is_some_and(|h| h.id != device.id) {
            self.notify(Notice::Switched {
                device: device.clone(),
            });
        }
        self.heard_from = Some(device);
    }

    // ---- breaks ---------------------------------------------------------

    fn begin_break(&mut self, reason: Reason, now: Now) {
        if self.open.is_some() {
            return;
        }
        self.breaks += 1;
        let mut open = Break {
            reason,
            at: self.samples,
            since: self.last_sound.unwrap_or(now),
            by_person: false,
        };
        // No sound since the last break: it is the same one.
        if let Some(last) = self.gaps.pop_if(|g| g.at == open.at) {
            open.since = open.since.earlier(last.length_ms as i64);
            open.reason = last.reason;
        }
        self.open = Some(open);
    }

    /// Sound is back since `now`.
    fn end_break(&mut self, now: Now) {
        let Some(open) = self.open.take() else {
            return;
        };
        if open.at == 0 {
            return;
        }
        let length = (now.boot_ms - open.since.boot_ms).max(0);
        let length_ms = length as u64;
        if length > self.limits.long_break_ms && !open.by_person && self.confirm_from.is_none() {
            self.confirm_from = Some(open.at);
            self.notify(Notice::AskAfterBreak {
                confirm_from_ms: open.at / PER_MS,
                reason: open.reason.clone(),
                length_ms,
            });
        }
        if length_ms > 0 {
            self.gaps.push(ClosedBreak {
                at: open.at,
                length_ms,
                reason: open.reason,
            });
        }
    }

    /// Notices that nothing ran for a while.
    fn wake(&mut self, now: Now, sound: bool) {
        let hole = now.boot_ms - self.seen.boot_ms;
        if now.boot_ms > self.seen.boot_ms {
            self.seen = now;
        }
        if hole <= self.limits.hole_ms || self.mode != Mode::Running {
            return;
        }
        let was_live = matches!(self.mic, Mic::Live | Mic::Opening(_));
        if self.platform == Platform::Phone {
            if was_live {
                self.begin_break(Reason::System, now);
                if !sound {
                    self.open_microphone(now);
                }
            }
            return;
        }
        self.begin_break(Reason::Sleep, now);
        // Many short sleeps with nothing recorded between them are one long one.
        let slept = match &self.open {
            Some(b) if b.reason == Reason::Sleep => hole.max(now.boot_ms - b.since.boot_ms),
            _ => hole,
        };
        if slept > self.limits.long_break_ms {
            if let Some(open) = &mut self.open {
                open.reason = Reason::Sleep;
            }
            self.mode = Mode::Asking;
            self.confirm_from = None;
            self.close();
            self.notify(Notice::AskAfterSleep {
                length_ms: slept as u64,
            });
        } else if !sound && self.mic != Mic::Held {
            // A stream rarely survives a sleep, and does not always say so.
            self.attempt = 0;
            self.open_microphone(now);
        }
    }

    // ---- microphones ----------------------------------------------------

    /// What to try, best first. The chosen one is tried even when the list
    /// leaves it out: lists are late and sometimes wrong.
    fn candidates(&self) -> Vec<Option<String>> {
        let listed = self.devices.as_deref().unwrap_or(&[]);
        let others = listed
            .iter()
            .map(|d| Some(d.id.clone()))
            .filter(|id| *id != self.chosen);
        let there = self.chosen.is_none()
            || self.devices.is_none()
            || listed.iter().any(|d| Some(&d.id) == self.chosen.as_ref());
        let mut list = Vec::new();
        if there {
            list.push(self.chosen.clone());
        }
        list.extend(others);
        if !there {
            list.push(self.chosen.clone());
        }
        list
    }

    fn open_microphone(&mut self, now: Now) {
        let list = self.candidates();
        let device = list
            .get(self.attempt % list.len().max(1))
            .cloned()
            .flatten();
        self.device = device.as_ref().map(|id| self.describe(id));
        self.mic = Mic::Opening(now.boot_ms);
        self.commands.push(Command::Open { device });
    }

    fn describe(&self, id: &str) -> Device {
        let listed = self.devices.iter().flatten().find(|d| d.id == id);
        listed.cloned().unwrap_or_else(|| Device {
            id: id.to_owned(),
            name: String::new(),
        })
    }

    fn close(&mut self) {
        if self.mic != Mic::Closed {
            self.mic = Mic::Closed;
            self.commands.push(Command::Close);
        }
    }

    /// This microphone did not work: the next one, or a rest after the last.
    fn try_next(&mut self, now: Now) {
        self.attempt += 1;
        if self.attempt.is_multiple_of(self.candidates().len()) {
            if self.mic != Mic::Closed {
                self.commands.push(Command::Close);
            }
            self.mic = Mic::Waiting(now.boot_ms + self.limits.retry_ms);
            if !self.told_no_microphone {
                self.told_no_microphone = true;
                self.notify(Notice::NoMicrophone);
            }
        } else {
            self.open_microphone(now);
        }
    }

    fn set_devices(&mut self, devices: Vec<Device>, now: Now) {
        let chosen = self.chosen.clone();
        let has = |list: &[Device]| list.iter().any(|d| Some(&d.id) == chosen.as_ref());
        let before = self.devices.as_deref().is_none_or(has);
        let after = has(&devices);
        let new = devices
            .iter()
            .any(|d| !self.devices.iter().flatten().any(|o| o.id == d.id));
        if !after {
            self.chosen_back = None;
        } else if !before {
            self.chosen_back = Some(now.boot_ms);
        }
        self.devices = Some(devices);
        if let Some(device) = self.device.take() {
            let known = self.devices.iter().flatten().find(|d| d.id == device.id);
            self.device = Some(known.cloned().unwrap_or(device));
        }
        if new && self.mode == Mode::Running && matches!(self.mic, Mic::Waiting(_)) {
            self.attempt = 0;
            self.open_microphone(now);
        }
    }

    // ---- events ---------------------------------------------------------

    pub fn event(&mut self, event: Event, now: Now) {
        self.poll(now);
        if self.finished().is_some() {
            return;
        }
        let running = self.mode == Mode::Running;
        match event {
            Event::Devices { devices } => self.set_devices(devices, now),
            Event::Opened { device } => {
                if running {
                    self.device = Some(device);
                    if self.mic == Mic::Live {
                        self.hear_device();
                    }
                }
            }
            Event::OpenFailed { why } if running => {
                self.begin_break(Reason::Microphone, now);
                match why {
                    OpenError::NeedsPerson => {
                        if self.mic != Mic::NeedsPerson {
                            self.notify(Notice::OpenApp);
                        }
                        self.mic = Mic::NeedsPerson;
                    }
                    OpenError::NotAllowed => {
                        if !self.told_not_allowed {
                            self.told_not_allowed = true;
                            self.notify(Notice::MicrophoneNotAllowed);
                        }
                        self.mic = Mic::Waiting(now.boot_ms + self.limits.retry_ms);
                    }
                    OpenError::Failed => self.try_next(now),
                }
            }
            Event::Lost if running => {
                // A late word about a stream that was given up long ago.
                if matches!(self.mic, Mic::Live | Mic::Opening(_)) {
                    let opening = self.mic != Mic::Live;
                    self.begin_break(Reason::Microphone, now);
                    if opening {
                        self.try_next(now);
                    } else {
                        self.open_microphone(now);
                    }
                }
            }
            Event::Interrupted { reason } if running => {
                self.begin_break(reason.clone(), now);
                // The sound may have stopped before the system said why.
                if let Some(open) = &mut self.open
                    && matches!(open.reason, Reason::Microphone | Reason::System)
                {
                    open.reason = reason;
                }
                self.mic = Mic::Held;
            }
            Event::InterruptionEnded if running => {
                if self.mic == Mic::Held {
                    self.attempt = 0;
                    self.open_microphone(now);
                }
            }
            Event::OpenFailed { .. }
            | Event::Lost
            | Event::Interrupted { .. }
            | Event::InterruptionEnded => {}
            Event::Resume => self.resumed(now),
            Event::Pause => {
                if running {
                    self.begin_break(Reason::Pause, now);
                    if let Some(open) = &mut self.open {
                        open.reason = Reason::Pause;
                    }
                    self.mode = Mode::Paused;
                    self.paused_at = Some(now.boot_ms);
                    self.told_paused = false;
                    self.close();
                }
            }
            Event::Finish { reason } => self.finish(reason),
            Event::KeepRecording { confirm_from_ms } => {
                if self.confirm_from_ms() == Some(confirm_from_ms) {
                    self.confirm_from = None;
                }
            }
            Event::DiscardAndFinish { confirm_from_ms } => {
                if let Some(at) = self.confirm_from
                    && at / PER_MS == confirm_from_ms
                {
                    self.gaps.retain(|g| g.at < at);
                    self.samples = at;
                    self.cut = Some(at);
                    self.finish(FinishReason::Person);
                }
            }
            Event::AppLeft => {
                self.app_left.get_or_insert(now.boot_ms);
            }
            Event::AppCame => self.app_left = None,
            Event::DiskFree { bytes } => self.disk(bytes),
        }
    }

    fn resumed(&mut self, now: Now) {
        match (self.mode, self.mic) {
            (Mode::Paused | Mode::Asking, _)
            | (Mode::Running, Mic::NeedsPerson | Mic::Waiting(_) | Mic::Held) => {
                if let Some(open) = &mut self.open {
                    open.by_person = true;
                }
                self.mode = Mode::Running;
                self.paused_at = None;
                self.attempt = 0;
                self.open_microphone(now);
            }
            _ => {}
        }
    }

    fn disk(&mut self, bytes: u64) {
        let limits = &self.limits;
        let stop = *self.disk_stop.get_or_insert(if bytes < limits.disk_stop {
            limits.disk_floor
        } else {
            limits.disk_stop
        });
        if bytes < stop {
            self.finish(FinishReason::Disk);
        } else if bytes < limits.disk_warn && !self.told_disk {
            self.told_disk = true;
            self.notify(Notice::DiskLow);
        }
    }

    pub(crate) fn finish(&mut self, reason: FinishReason) {
        if self.finished().is_none() {
            self.close();
            // Whatever is unanswered is kept, and a break with nothing behind
            // it is none.
            self.open = None;
            self.confirm_from = None;
            self.breaks += 1;
            self.mode = Mode::Finished(reason);
        }
    }

    /// Looks at the clock. Call it several times a second, after handing over
    /// the sound that is ready: a long time without any call means sleep.
    pub fn poll(&mut self, now: Now) {
        self.wake(now, false);
        let now_ms = now.boot_ms;
        if self.finished().is_some() {
            return;
        }
        if self
            .app_left
            .is_some_and(|t| now_ms - t >= self.limits.app_absent_ms)
        {
            self.finish(FinishReason::AppAbsent);
            return;
        }
        if self.mode == Mode::Paused
            && !self.told_paused
            && self
                .paused_at
                .is_some_and(|t| (now_ms - t) as u64 >= self.limits.forgotten_ms)
        {
            self.told_paused = true;
            self.notify(Notice::PausedLong);
        }
        if self.mode != Mode::Running {
            return;
        }
        match self.mic {
            Mic::Live => {
                let silent = self.last_sound.map_or(0, |t| now_ms - t.boot_ms);
                if silent > self.limits.stall_ms {
                    self.begin_break(Reason::Microphone, now);
                    self.open_microphone(now);
                } else if self
                    .chosen_back
                    .is_some_and(|t| now_ms - t >= self.limits.chosen_back_ms)
                {
                    self.chosen_back = None;
                    if self.device.as_ref().map(|d| &d.id) != self.chosen.as_ref() {
                        self.begin_break(Reason::Microphone, now);
                        self.attempt = 0;
                        self.open_microphone(now);
                    }
                }
            }
            Mic::Opening(since) if now_ms - since > self.limits.open_ms => {
                self.begin_break(Reason::Microphone, now);
                self.try_next(now);
            }
            Mic::Waiting(until) if now_ms >= until => {
                // `attempt` stands at the start of the list again.
                self.open_microphone(now);
            }
            _ => {}
        }
    }
}
