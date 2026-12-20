//! The recording itself: the loop between the microphones, the core, the disk
//! and the apps.
//!
//! What a recording does is decided in the core. Here is only who does it:
//!
//! * the sound thread of the system puts sound into a ring ([`crate::ring`]);
//! * this loop, on the main thread, takes it to the core and does what the core
//!   says. If it dies, the process dies, and the app sees that;
//! * one thread brings the sound safely to disk, however slow the disk is;
//! * others watch the microphones, the free space, the apps, and the system.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use ieum_voice_core::Error;
use ieum_voice_core::clock::{Now, from_iso};
use ieum_voice_core::machine::{Command, Event, Limits, Platform};
use ieum_voice_core::recorder::{Options, Pcm, Recorder, Status, Step, SyncJob};
use ieum_voice_core::session::{self, FinishReason, Reason, State};
use serde_json::{Value, json};

use crate::Failure;
use crate::channel::{self, Ask, Server, Why};
use crate::clock::now;
use crate::home::Home;
use crate::microphone::{self, Microphones};
use crate::os::{self, Power, PowerStatus, Process};
use crate::presence::Presence;

/// How long the loop waits for something to happen before it looks by itself.
const TURN: Duration = Duration::from_millis(40);
const SHOW_EVERY_MS: i64 = 100;
const POWER_EVERY_MS: i64 = 1_000;
const DISK_EVERY: Duration = Duration::from_secs(5);

#[derive(Debug)]
pub struct Order {
    pub home: Home,
    pub session: String,
    pub microphone: Option<String>,
    /// Go on in a folder whose recorder died.
    pub resume: bool,
    /// The app's process, and how to start the app again.
    pub app: u32,
    pub relaunch: Vec<String>,
}

enum News {
    Microphone(microphone::News),
    App(channel::News),
    AppGone(u32),
    DiskFree(u64),
    /// Dropping what came with it says that everything is on disk.
    SystemEnding(Sender<()>),
}

type TellEnding = Box<dyn Fn(Sender<()>) + Send + Sync>;
static SYSTEM_ENDING: OnceLock<TellEnding> = OnceLock::new();

/// Call it before any other thread starts.
pub fn listen_to_the_system() {
    os::on_system_end(os::tell_and_wait(|done| match SYSTEM_ENDING.get() {
        Some(tell) => tell(done),
        // Nothing is recorded yet.
        None => std::process::exit(0),
    }));
}

pub fn run(order: &Order) -> Result<(), Failure> {
    let _only_one = order.home.only_one()?;
    let dir = order.home.session(&order.session, !order.resume)?;
    let (tell, news) = channel::<News>();

    // First of all: a recording that nobody can reach could not be ended.
    let to_loop = tell.clone();
    let app = move |n| drop(to_loop.send(News::App(n)));
    let server = Server::start(&order.session, Arc::new(app)).map_err(|_| Failure::Io)?;
    let recorder = begin(order, &dir)?;
    order
        .home
        .say_how_to_reach(&order.session, &server.address)
        .map_err(|_| Failure::Io)?;

    let to_loop = tell.clone();
    let _ = SYSTEM_ENDING.set(Box::new(move |done| {
        let _ = to_loop.send(News::SystemEnding(done));
    }));
    let to_loop = tell.clone();
    let mic: microphone::Tell = Arc::new(move |n| drop(to_loop.send(News::Microphone(n))));
    microphone::watch(Arc::clone(&mic));
    watch_disk(dir, tell.clone());

    let mut work = Loop {
        recorder,
        microphones: Microphones::new(mic),
        server,
        presence: Presence::default(),
        power: Power::new(),
        powered: PowerStatus::default(),
        disk: Disk::default(),
        chosen: order.microphone.as_deref(),
        relaunch: &order.relaunch,
        tell,
        show_at: i64::MIN,
        power_at: i64::MIN,
        ending: Vec::new(),
        done: false,
    };
    work.run(&news, order.app);
    order.home.cannot_be_reached();
    work.server.close();
    Ok(())
}

fn begin(order: &Order, dir: &Path) -> Result<Recorder, Failure> {
    let options = Options {
        platform: Platform::Computer,
        microphone: order.microphone.clone(),
        complexity: 10,
        limits: Limits::default(),
    };
    let now = now();
    let made = if order.resume {
        let why = why_it_stopped(dir, &options.limits, now);
        Recorder::resume(dir, &options, why, now)
    } else {
        Recorder::start(dir, &options, now)
    };
    made.map_err(|e| match e {
        Error::Closed => Failure::Closed,
        Error::InUse => Failure::InUse,
        Error::Locked => Failure::Locked,
        _ => Failure::Io,
    })
}

/// An app that runs starts a dead recorder again within seconds. When far more
/// time has passed, the computer was asleep, and then the person is asked first.
fn why_it_stopped(dir: &Path, limits: &Limits, now: Now) -> Reason {
    let quiet_ms = session::read(dir)
        .ok()
        .flatten()
        .filter(|s| s.open_gap.is_none())
        .and_then(|s| from_iso(s.sound_until.as_deref()?))
        .map_or(0, |until| now.wall_ms - until);
    if quiet_ms > limits.long_break_ms {
        Reason::Sleep
    } else {
        Reason::Recorder
    }
}

fn watch_disk(dir: PathBuf, tell: Sender<News>) {
    let look = move || {
        #[cfg(feature = "test-input")]
        if let Some(rig) = crate::test_input::rig() {
            return (rig.free_bytes(), Duration::from_millis(50));
        }
        (os::free_bytes(&dir), DISK_EVERY)
    };
    std::thread::spawn(move || {
        loop {
            let (free, pause) = look();
            if free.is_some_and(|f| tell.send(News::DiskFree(f)).is_err()) {
                return;
            }
            std::thread::sleep(pause);
        }
    });
}

/// The thread that waits for the disk, so that the sound does not.
#[derive(Default)]
struct Disk(Option<Sender<SyncJob>>);

impl Disk {
    /// A job that is lost on the way is noticed by the recorder.
    fn run(&mut self, job: SyncJob) {
        let jobs = self.0.get_or_insert_with(|| {
            let (give, jobs) = channel::<SyncJob>();
            std::thread::spawn(move || {
                for job in jobs {
                    let _ = job.run();
                }
            });
            give
        });
        if jobs.send(job).is_err() {
            self.0 = None;
        }
    }
}

struct Loop<'a> {
    recorder: Recorder,
    microphones: Microphones,
    server: Server,
    presence: Presence,
    power: Power,
    powered: PowerStatus,
    disk: Disk,
    chosen: Option<&'a str>,
    relaunch: &'a [String],
    tell: Sender<News>,
    show_at: i64,
    power_at: i64,
    /// Let go once everything is on disk.
    ending: Vec<Sender<()>>,
    done: bool,
}

impl Loop<'_> {
    fn run(&mut self, news: &Receiver<News>, app: u32) {
        self.watch_app(app);
        // Until it attaches.
        self.recorder.event(Event::AppLeft, now());
        while !self.done {
            // It sleeps here, and whatever happens wakes it.
            let first = news.recv_timeout(TURN).ok();
            let heard: Vec<News> = first.into_iter().chain(news.try_iter()).collect();
            // The sound that came before the news comes first.
            self.fetch_sound();
            for n in heard {
                self.hear(n);
            }
            self.poll();
            self.look_after_the_app();
            self.show();
        }
    }

    fn fetch_sound(&mut self) {
        let recorder = &mut self.recorder;
        self.microphones
            .fetch(|number, values, rate, channels, at| {
                recorder.push(number, Pcm::F32(values), rate, channels, at);
            });
    }

    fn hear(&mut self, news: News) {
        let now = now();
        match news {
            News::Microphone(n) => {
                for event in self.microphones.news(n) {
                    self.recorder.event(event, now);
                }
            }
            News::DiskFree(bytes) => self.recorder.event(Event::DiskFree { bytes }, now),
            News::AppGone(pid) => self.presence.process_gone(pid, now.boot_ms),
            News::SystemEnding(done) => {
                self.ending.push(done);
                self.recorder.event(Event::SystemEnding, now);
            }
            News::App(channel::News::Came { client, pid }) => {
                if let Some(pid) = pid {
                    self.watch_app(pid);
                }
                self.presence.attached(now.boot_ms);
                self.recorder.event(Event::AppCame, now);
                let status = self.recorder.status();
                let status = self.with_power(&status);
                self.server.welcome(client, self.chosen, &status);
            }
            News::App(channel::News::Left) => {
                if self.presence.detached(now.boot_ms) {
                    self.recorder.event(Event::AppLeft, now);
                }
            }
            News::App(channel::News::Asked { client, id, ask }) => {
                let refused = self.ask(ask, now).err();
                self.server.answer(client, id, refused);
            }
        }
    }

    fn ask(&mut self, ask: Ask, now: Now) -> Result<(), Why> {
        let status = self.recorder.status();
        let is_open = |from| status.confirm_from_ms == Some(from);
        let event = match ask {
            Ask::Leave => {
                self.presence.leaves();
                return Ok(());
            }
            _ if status.state == State::Finished => return Err(Why::Finished),
            Ask::Pause => Event::Pause,
            Ask::Resume => Event::Resume,
            Ask::Finish => Event::Finish {
                reason: FinishReason::Person,
            },
            Ask::KeepRecording { confirm_from_ms } if is_open(confirm_from_ms) => {
                Event::KeepRecording { confirm_from_ms }
            }
            Ask::DiscardAndFinish { confirm_from_ms } if is_open(confirm_from_ms) => {
                Event::DiscardAndFinish { confirm_from_ms }
            }
            Ask::KeepRecording { .. } | Ask::DiscardAndFinish { .. } => {
                return Err(Why::OutOfDate);
            }
            #[cfg(feature = "test-input")]
            Ask::Test(change) => {
                if let Some(rig) = crate::test_input::rig() {
                    rig.change(change);
                }
                return Ok(());
            }
        };
        self.recorder.event(event, now);
        Ok(())
    }

    fn poll(&mut self) {
        let Step { commands, sync } = self.recorder.poll(now());
        for command in commands {
            match command {
                Command::Open {
                    number,
                    device,
                    keep_current,
                } => {
                    if !keep_current {
                        self.microphones.close(None);
                    }
                    self.microphones.open(number, device);
                }
                Command::Close { number } => self.microphones.close(number),
                Command::Notify { notice } => {
                    let news = json!({ "type": "notice", "notice": notice });
                    self.server.tell_all(&news);
                }
                Command::Finished { reason, complete } => {
                    self.done = true;
                    self.server.tell_all(&json!({
                        "type": "finished",
                        "reason": reason,
                        "complete": complete,
                    }));
                }
            }
        }
        if let Some(job) = sync {
            self.disk.run(job);
        }
    }

    /// Watches a process that is the app, until it ends.
    fn watch_app(&mut self, pid: u32) {
        if !self.presence.is_app(pid) {
            return;
        }
        // Held from here on, so that its number stays its own.
        let process = Process::open(pid);
        let tell = self.tell.clone();
        std::thread::spawn(move || {
            if let Some(process) = process {
                process.wait();
            }
            let _ = tell.send(News::AppGone(pid));
        });
    }

    fn look_after_the_app(&mut self) {
        if os::going_down() || !self.presence.poll(now().boot_ms) {
            return;
        }
        if let Some((program, args)) = self.relaunch.split_first() {
            // One that does not start is tried again like one that crashes.
            let _ = os::launch_free(program.as_ref(), args);
        }
    }

    fn with_power(&self, status: &Status) -> Value {
        let mut value = serde_json::to_value(status).unwrap_or_default();
        value["power"] = json!(self.powered);
        value
    }

    fn show(&mut self) {
        let t = now().boot_ms;
        if t < self.show_at {
            return;
        }
        self.show_at = t + SHOW_EVERY_MS;
        let status = self.recorder.status();
        if t >= self.power_at {
            self.power_at = t + POWER_EVERY_MS;
            // Paused, or waiting for an answer after a long sleep, nothing would
            // be lost by sleeping.
            let idle = matches!(status.state, State::Paused | State::Asking);
            self.powered = self.power.keep(!idle);
        }
        self.server.show_all(&self.with_power(&status));
    }
}
