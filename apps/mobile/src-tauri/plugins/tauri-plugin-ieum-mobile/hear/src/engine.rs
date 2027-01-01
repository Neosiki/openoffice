//! The two speech engines, and what of them is used here.

use std::path::PathBuf;
use std::thread::available_parallelism;

use ieum_voice_words::Unusable;
use transcribe_cpp::{
    Backend, CancelToken, DiarizeOptions, DiarizeSession, DiarizeSessionOptions, Error, Model,
    ModelOptions,
};

use crate::Trouble;
use crate::heard::Stretch;
use crate::models::{self, Models};
use crate::pieces::{Ear, Token};

/// Gives the sound part by part, and nothing when it is over.
pub type Parts<'a> = &'a mut dyn FnMut() -> Result<Option<Vec<f32>>, Trouble>;

/// What loads a model keeps it only as long as its result lives, so there is never
/// more than one large model in memory.
pub trait Engine: Send {
    fn voices(&mut self) -> Result<Box<dyn Voices>, Trouble>;
    /// `language`: a code that [`models::language`] gives.
    fn words(&mut self, language: &'static str) -> Result<Box<dyn Ear>, Trouble>;
}

pub trait Voices {
    /// Who speaks when in one sound. The end of a stretch may lie behind the end of it.
    fn tell_apart(&mut self, parts: Parts) -> Result<Vec<Stretch>, Trouble>;
}

pub struct Speech {
    models: Models,
    stop: CancelToken,
}

/// Half of the cores, so that the rest of the phone does not wait. But all of three or fewer: that
/// is what Samsung leaves to an app that is not on the screen (measured on a Galaxy S21), and on
/// those one thread took four times as long as three.
fn threads_on(cores: usize) -> usize {
    if cores <= 3 {
        cores.max(1)
    } else {
        (cores / 2).min(4)
    }
}

fn threads() -> usize {
    threads_on(available_parallelism().map_or(1, usize::from))
}

fn trouble(e: Error) -> Trouble {
    match e {
        Error::Aborted { .. } => Trouble::Stopped,
        _ => Trouble::Engine,
    }
}

impl Speech {
    /// `stop` ends what the engine is doing at the moment.
    pub fn new(models: Models, stop: CancelToken) -> Self {
        Self { models, stop }
    }

    fn path(&self, model: &models::Model) -> Result<PathBuf, Trouble> {
        self.models.find(model).ok_or(Trouble::NoModel)
    }

    /// The engine would not take it.
    fn refused(&self, model: &models::Model) -> Trouble {
        if self.models.drop_damaged(model) {
            Trouble::NoModel
        } else {
            Trouble::Model
        }
    }
}

impl Engine for Speech {
    fn voices(&mut self) -> Result<Box<dyn Voices>, Trouble> {
        let path = self.path(&models::DIARIZE)?;
        let options = ModelOptions {
            backend: Backend::Cpu,
            ..Default::default()
        };
        let model = Model::load_with(path, &options).map_err(|_| self.refused(&models::DIARIZE))?;
        let mut session = model
            .diarize_session_with(&DiarizeSessionOptions {
                n_threads: i32::try_from(threads()).unwrap_or(1),
            })
            .map_err(trouble)?;
        session.set_cancel_token(&self.stop);
        Ok(Box::new(session))
    }

    fn words(&mut self, language: &'static str) -> Result<Box<dyn Ear>, Trouble> {
        let model = models::transcribe(language).ok_or(Trouble::Model)?;
        let loaded = ieum_voice_words::load(&self.path(model)?, threads());
        let Ok(Ok(models)) = loaded else {
            return Err(self.refused(model));
        };
        Ok(Box::new(Words {
            models,
            language,
            stop: self.stop.clone(),
        }))
    }
}

impl Voices for DiarizeSession {
    fn tell_apart(&mut self, parts: Parts) -> Result<Vec<Stretch>, Trouble> {
        let mut stream = self.stream(&DiarizeOptions::default()).map_err(trouble)?;
        while let Some(part) = parts()? {
            stream.feed(&part).map_err(trouble)?;
        }
        let found = stream.flush().map_err(trouble)?.segments;
        let time = |ms: i64| u64::try_from(ms).unwrap_or(0);
        let stretches = found.into_iter().map(|s| Stretch {
            voice: s.speaker_id,
            start_ms: time(s.t0_ms),
            end_ms: time(s.t1_ms),
        });
        Ok(stretches.collect())
    }
}

struct Words {
    models: ieum_voice_words::Models,
    language: &'static str,
    stop: CancelToken,
}

impl Ear for Words {
    /// It cannot be interrupted, but what it is given is short.
    fn hear(&mut self, pcm: &[f32]) -> Result<Vec<Token>, Trouble> {
        if self.stop.is_cancelled() {
            return Err(Trouble::Stopped);
        }
        let heard = ieum_voice_words::hear(&self.models, self.language, pcm);
        if self.stop.is_cancelled() {
            return Err(Trouble::Stopped);
        }
        heard.map_err(|Unusable| Trouble::Engine)
    }
}

#[cfg(test)]
mod tests {
    use super::threads_on;

    #[test]
    fn a_phone_that_gives_few_cores_gets_a_thread_on_each() {
        let threads: Vec<_> = (0..=10).map(threads_on).collect();
        assert_eq!(threads, [1, 1, 2, 3, 2, 2, 3, 3, 4, 4, 4]);
    }
}
