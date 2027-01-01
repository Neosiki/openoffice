//! `hear`: writes down speech, all of it on this computer.
//!
//! The program stays with its model and is asked on stdin. Every request is a
//! byte that names it, the number of samples as four bytes, and the samples:
//! 16 kHz mono, little-endian `f32`.
//!
//! ```text
//! P  a whole piece        {"words":[["text",fromMs,toMs,joined],...]}
//! S  more of what somebody is saying now
//!                         {"saying":"text"}   what is open so far; all of it may change
//!                         {"said":"text"}     a sentence that is over
//! F  no more of that      the rest of it, then {"over":true}
//! ```
//!
//! Every answer is a line of JSON on stdout; the first is `{"ready":true}`. The
//! end of stdin ends the program.

use std::fs;
use std::io::{self, BufReader, Read, Write};
use std::time::Instant;

use miniz_oxide::inflate::decompress_to_vec_with_limit;
use serde_json::{Value, json};
use tinyasr::{DEFAULT_BEAM, Event, Files, Models, Options, Session, Transcription, Word};

use super::{Answer, Args, Stop};

/// Finds speech in the sound. Packed as the engine's own repository has it.
static DETECTOR: &[u8] = include_bytes!("../../../../../vendor/tinyasr/models/silero_vad.onnx.gz");
/// Ten minutes: more than anybody sends at once.
const MOST_SAMPLES: usize = 16_000 * 600;
/// A larger file is no model of ours.
const MOST_MODEL: usize = 100 << 20;

pub fn hear(a: &Args) -> Answer {
    let (Some(path), Some(language)) = (&a.model, a.language.as_deref()) else {
        return Err(Stop::Usage("--model and --language are needed"));
    };
    let mut models = {
        let asr = unpacked(&fs::read(path)?).ok_or(Stop::Model)?;
        let vad = unpacked(DETECTOR).ok_or(Stop::Model)?;
        let files = Files {
            asr: &asr,
            vad: &vad,
        };
        Models::load(files).map_err(|_| Stop::Model)?
    };
    models.set_threads(a.threads.unwrap_or(1).clamp(1, 64) as usize);

    let mut from = BufReader::with_capacity(1 << 16, io::stdin().lock());
    let mut said: Option<Session> = None;
    tell(&json!({ "ready": true }))?;
    while let Some((what, samples)) = request(&mut from)? {
        match what {
            b'P' => {
                let mut heard =
                    Transcription::new(&models, language, DEFAULT_BEAM).map_err(|_| Stop::Model)?;
                heard.push(&samples);
                heard.finish();
                let words: Vec<Value> = heard.flatten().map(|word| timed(&word)).collect();
                tell(&json!({ "words": words }))?;
            }
            b'S' => {
                let session = match &mut said {
                    Some(session) => session,
                    none => none.insert(
                        Session::new(&models, language, timed_by_the_clock())
                            .map_err(|_| Stop::Model)?,
                    ),
                };
                tell_all(session.push(&samples))?;
            }
            b'F' => {
                if let Some(mut session) = said.take() {
                    tell_all(session.finish())?;
                }
                tell(&json!({ "over": true }))?;
            }
            _ => return Err(Stop::Usage("unknown request")),
        }
    }
    Ok(None)
}

/// On a slow computer it hears what is open less often, by how long it took.
fn timed_by_the_clock() -> Options {
    let began = Instant::now();
    Options {
        clock: Some(Box::new(move || began.elapsed().as_secs_f64())),
        ..Options::default()
    }
}

/// What a gzip file holds. Whoever fetched it has checked its hash, so its own check is left out.
fn unpacked(file: &[u8]) -> Option<Vec<u8>> {
    const NAMED: u8 = 8;
    const KNOWN: u8 = NAMED;
    let (head, rest) = file.split_first_chunk::<10>()?;
    if !head.starts_with(&[0x1f, 0x8b, 8]) || head[3] & !KNOWN != 0 {
        return None;
    }
    let packed = if head[3] & NAMED == 0 {
        rest
    } else {
        rest.get(rest.iter().position(|b| *b == 0)? + 1..)?
    };
    decompress_to_vec_with_limit(packed, MOST_MODEL).ok()
}

/// None: nobody asks any more.
fn request(from: &mut impl Read) -> Result<Option<(u8, Vec<f32>)>, Stop> {
    let mut what = [0u8; 1];
    if from.read(&mut what)? == 0 {
        return Ok(None);
    }
    let mut size = [0u8; 4];
    from.read_exact(&mut size)?;
    let count = u32::from_le_bytes(size) as usize;
    if count > MOST_SAMPLES {
        return Err(Stop::Usage("too much sound at once"));
    }
    let mut bytes = vec![0u8; count * 4];
    from.read_exact(&mut bytes)?;
    let samples = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        // What is no number would spoil all that follows it.
        .map(|x| {
            if x.is_finite() {
                x.clamp(-1.0, 1.0)
            } else {
                0.0
            }
        })
        .collect();
    Ok(Some((what[0], samples)))
}

fn tell(answer: &Value) -> io::Result<()> {
    let mut out = io::stdout().lock();
    writeln!(out, "{answer}")?;
    out.flush()
}

fn tell_all(events: Vec<Event>) -> io::Result<()> {
    for event in events {
        match event {
            Event::Commit(words) => tell(&json!({ "said": text(&words) }))?,
            Event::Partial { open, tail } => {
                let all: Vec<Word> = open.into_iter().chain(tail).collect();
                tell(&json!({ "saying": text(&all) }))?;
            }
            // Only with the paragraph model, which is not loaded; and what the engine thinks of a pause.
            Event::Replace(_) | Event::Eou { .. } => {}
        }
    }
    Ok(())
}

fn text(words: &[Word]) -> String {
    let mut out = String::new();
    for word in words {
        if !out.is_empty() && !word.join {
            out.push(' ');
        }
        out.push_str(&word.text);
    }
    out
}

fn timed(word: &Word) -> Value {
    let ms = |seconds: f32| (f64::from(seconds) * 1000.0).round().max(0.0) as u64;
    json!([word.text, ms(word.start), ms(word.end), word.join])
}
