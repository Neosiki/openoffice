//! The engine that writes down speech (`vendor/tinyasr`), as `ieum-voice-tool` and the
//! phones use it: a model is loaded from the file it was fetched as, and a sound
//! gives its words.

use std::fs;
use std::path::Path;

use miniz_oxide::inflate::decompress_to_vec_with_limit;
use tinyasr::{DEFAULT_BEAM, Files, Transcription, Word};

pub use tinyasr;
pub use tinyasr::Models;

/// Finds speech in the sound. Packed as the engine's own repository has it.
static DETECTOR: &[u8] = include_bytes!("../../../../../vendor/tinyasr/models/silero_vad.onnx.gz");
/// A larger file is no model of ours.
const MOST_MODEL: usize = 100 << 20;

/// The file is no model, or the model does not have the language.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unusable;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub text: String,
    pub from_ms: u64,
    pub to_ms: u64,
    /// It is written without a space before it.
    pub joined: bool,
}

impl From<&Word> for Token {
    fn from(word: &Word) -> Self {
        let ms = |seconds: f32| (f64::from(seconds) * 1000.0).round().max(0.0) as u64;
        Self {
            text: word.text.clone(),
            from_ms: ms(word.start),
            to_ms: ms(word.end),
            joined: word.join,
        }
    }
}

/// What a gzip file holds. Whoever fetched it has checked its hash, so its own check is left out.
fn unpacked(file: &[u8]) -> Option<Vec<u8>> {
    const NAMED: u8 = 8;
    let (head, rest) = file.split_first_chunk::<10>()?;
    if !head.starts_with(&[0x1f, 0x8b, 8]) || head[3] & !NAMED != 0 {
        return None;
    }
    let packed = if head[3] & NAMED == 0 {
        rest
    } else {
        rest.get(rest.iter().position(|b| *b == 0)? + 1..)?
    };
    decompress_to_vec_with_limit(packed, MOST_MODEL).ok()
}

/// The model in a file (`*.tzf.gz`). The error is about reading the file.
pub fn load(path: &Path, threads: usize) -> std::io::Result<Result<Models, Unusable>> {
    let file = fs::read(path)?;
    let models = || {
        let asr = unpacked(&file)?;
        let vad = unpacked(DETECTOR)?;
        let files = Files {
            asr: &asr,
            vad: &vad,
        };
        let mut models = Models::load(files).ok()?;
        models.set_threads(threads.clamp(1, 64));
        Some(models)
    };
    Ok(models().ok_or(Unusable))
}

/// The words of a whole sound of one person: 16 kHz, mono.
pub fn hear(models: &Models, language: &str, pcm: &[f32]) -> Result<Vec<Token>, Unusable> {
    let mut heard = Transcription::new(models, language, DEFAULT_BEAM).map_err(|_| Unusable)?;
    heard.push(pcm);
    heard.finish();
    Ok(heard.flatten().map(|word| Token::from(&word)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_that_is_no_model_is_told_from_one_that_is_not_there() {
        let dir = std::env::temp_dir().join(format!("ieum-words-{}", std::process::id()));
        fs::write(&dir, "not a model").ok();
        assert!(matches!(load(&dir, 1), Ok(Err(Unusable))));
        fs::remove_file(&dir).ok();
        assert!(load(&dir, 1).is_err());
    }

    #[test]
    fn the_detector_that_is_built_in_can_be_unpacked() {
        assert!(unpacked(DETECTOR).is_some_and(|model| model.len() > DETECTOR.len()));
    }
}
