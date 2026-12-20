//! One note: who speaks when in all of it, then what is said from where the last
//! run ended. Everything that is done is in its file at once, so a job that was
//! stopped loses at most one piece.

use std::path::Path;

use serde::Deserialize;

use crate::Trouble;
use crate::engine::Engine;
use crate::heard::HeardFile;
use crate::level::Leveller;
use crate::models;
use crate::pieces::{Note, next_piece};
use crate::sound::{Sound, Sounds};

/// Each feed gives back every turn so far, so a long sound is fed in large parts.
const FEED_MS: u64 = 30_000;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    /// The folder `sessions/<session>`.
    pub session: String,
    /// Into `redo.json` instead of `heard.json`.
    #[serde(default)]
    pub redo: bool,
    /// Random: it names this result in the ids made from it.
    pub run: String,
    pub sounds: Vec<Sound>,
    pub duration_ms: u64,
    /// The times at which the recording was interrupted.
    #[serde(default)]
    pub gaps: Vec<u64>,
    /// `auto`, or a code. One the model does not know is `auto`.
    pub language: String,
    /// Where the words begin. Not looked at when there is a file to go on with.
    #[serde(default)]
    pub from_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Voices,
    Words,
}

impl Step {
    pub fn word(self) -> &'static str {
        match self {
            Step::Voices => "voices",
            Step::Words => "words",
        }
    }
}

/// Whoever may tell a job to rest or to end.
pub trait Control {
    /// Waits while the job is to rest. An error when it is to end or to let go of its models.
    fn go_on(&self) -> Result<(), Trouble>;
    fn reached(&self, step: Step, at_ms: u64);
}

/// `voice` is the folder `voice` in the app's data.
pub fn run(
    job: &Job,
    voice: &Path,
    engine: &mut dyn Engine,
    control: &dyn Control,
) -> Result<(), Trouble> {
    let data = voice.parent().ok_or(Trouble::Sound)?;
    let name = if job.redo { "redo.json" } else { "heard.json" };
    let mut file = HeardFile::open(&voice.join("sessions").join(&job.session).join(name))?;
    let mut sounds = Sounds::new(data, &job.sounds)?;
    if !file.progress.begun {
        file.start(&job.run, job.from_ms)?;
    }
    if !file.progress.voices {
        control.reached(Step::Voices, 0);
        let mut leveller = Leveller::default();
        let (mut at, mut ended) = (0, false);
        let mut stretches = engine.voices(&mut || {
            control.go_on()?;
            if at < job.duration_ms {
                control.reached(Step::Voices, at);
                let to = job.duration_ms.min(at + FEED_MS);
                let part = sounds.read(at, to)?;
                at = to;
                return Ok(Some(leveller.push(&part)));
            }
            let rest = if ended { None } else { Some(leveller.end()) };
            ended = true;
            Ok(rest)
        })?;
        for stretch in &mut stretches {
            stretch.end_ms = stretch.end_ms.min(job.duration_ms);
        }
        stretches.retain(|s| s.start_ms < s.end_ms);
        stretches.sort_by_key(|s| s.start_ms);
        file.voices(&stretches)?;
    }
    if file.progress.next_ms >= job.duration_ms {
        return Ok(());
    }
    control.reached(Step::Words, file.progress.next_ms);
    let language = models::language(&job.language);
    let mut ear = engine.words(language)?;
    let note = Note {
        duration_ms: job.duration_ms,
        gaps: &job.gaps,
        skip_silence: language.is_some(),
    };
    while file.progress.next_ms < job.duration_ms {
        let at = file.progress.next_ms;
        control.go_on()?;
        control.reached(Step::Words, at);
        match next_piece(
            &note,
            at,
            &mut |from, to| sounds.read(from, to),
            ear.as_mut(),
        ) {
            Ok(piece) => file.piece(&piece)?,
            // To rest at once the piece was given up. It is heard again, unless the job is to end.
            Err(Trouble::Stopped) => control.go_on()?,
            Err(other) => return Err(other),
        }
    }
    control.reached(Step::Words, job.duration_ms);
    Ok(())
}
