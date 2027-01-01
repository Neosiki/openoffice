//! Writing down a sound a piece at a time, by the rules of
//! `packages/speech/host/pieces.mjs`, where they are explained: every voice is cut
//! out and heard by itself, brought to the same loudness, and so is what the
//! diarizer gave to nobody, when it is as loud as speech.
//!
//! Where a piece ends depends only on where it begins, on the voices and on the
//! sound, and a piece is heard on its own. So whoever goes on at the end of a
//! finished piece gets the very pieces an uninterrupted run would have given.

use serde::{Deserialize, Serialize};

use crate::Trouble;
use crate::heard::Stretch;
use crate::sound::{PER_MS, RATE};

pub use ieum_voice_words::Token;

/// The most a piece has. On a computer it is 90 seconds; here less is lost when a
/// phone stops.
pub const PIECE_MS: u64 = 30_000;
/// A piece may end sooner, between two turns, but not much.
const LEAST_PIECE_MS: u64 = 10_000;
/// Seconds at the end of a piece in which a quiet place is looked for.
const LOOK: f64 = 20.0;
/// Samples judged together when looking for a quiet place: 0.3 seconds.
const HUSH: usize = RATE * 3 / 10;
/// A voice that comes back so soon, with nobody else between, goes on.
const PAUSE_MS: u64 = 1500;
/// A voice found for less than this while another speaks is a mistake of the diarizer.
const FLASH_MS: u64 = 100;
/// Left around a voice: words begin and end more softly than they are told apart.
const EDGE_MS: u64 = 150;
/// There is no word in less.
const LEAST_MS: u64 = 100;
/// What nobody was given is heard when it is this long, and so loud against the voices.
const LEFT_MS: u64 = 1000;
const LEFT_LOUD: f64 = 0.3;
/// That many moments of it have to be as loud as is said of it: half a second.
const LEFT_LOUD_FRAMES: usize = RATE / 2 / FRAME;
/// Where the loud moments of a voice are brought to, and the highest gain for it.
const LOUD: f64 = 0.08;
const MOST_GAIN: f64 = 30.0;
const FRAME: usize = RATE / 50;

/// A finished piece, as it stands in `heard.json`. Times are note time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Piece {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    pub words: Vec<PieceWord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceWord {
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

/// The engine for words.
pub trait Ear {
    /// What one person says in this sound.
    fn hear(&mut self, pcm: &[f32]) -> Result<Vec<Token>, Trouble>;
}

/// Where to end a piece that has no better place: in its last seconds.
fn quiet_end(samples: &[f32], look: f64) -> usize {
    let reach = (look * RATE as f64).min(samples.len() as f64 / 3.0);
    quietest(samples, (samples.len() as f64 - reach).ceil() as usize)
}

/// The middle of the quietest moment from `at` on.
fn quietest(samples: &[f32], mut at: usize) -> usize {
    let (mut best, mut least) = (samples.len(), f64::INFINITY);
    while at + HUSH <= samples.len() {
        let sum = samples[at..at + HUSH]
            .iter()
            .fold(0f64, |sum, x| sum + f64::from(*x).powi(2));
        if sum < least {
            least = sum;
            best = at + HUSH / 2;
        }
        at += HUSH / 3;
    }
    best
}

/// The voices as they are heard, each going on over its short pauses.
pub fn turns_of(stretches: &[Stretch]) -> Vec<Stretch> {
    // Joined over the pauses, a few flashes would be a turn, and what was said in it would be heard
    // twice.
    let is_flash = |one: &Stretch| {
        one.end_ms.saturating_sub(one.start_ms) < FLASH_MS
            && stretches.iter().any(|s| {
                s.voice != one.voice && s.start_ms <= one.start_ms && s.end_ms >= one.end_ms
            })
    };
    let mut sorted: Vec<Stretch> = stretches.to_vec();
    sorted.retain(|one| !is_flash(one));
    sorted.sort_by_key(|s| s.start_ms);
    let mut turns: Vec<Stretch> = Vec::new();
    for one in sorted {
        match turns.last_mut() {
            Some(last)
                if last.voice == one.voice
                    && one.start_ms < last.end_ms.saturating_add(PAUSE_MS) =>
            {
                last.end_ms = last.end_ms.max(one.end_ms);
            }
            _ => turns.push(one),
        }
    }
    turns
}

/// The last time within this one in which nobody speaks, or one has just ended and the other not
/// begun. `None`: somebody speaks all the time.
fn between_turns(turns: &[Stretch], from_ms: u64, to_ms: u64) -> Option<(u64, u64)> {
    let (mut spoken_to, mut found) = (0, None);
    let end = (u64::MAX, u64::MAX);
    for (start, stop) in turns.iter().map(|t| (t.start_ms, t.end_ms)).chain([end]) {
        if start >= spoken_to {
            let (from, to) = (spoken_to.max(from_ms), start.min(to_ms));
            if from <= to {
                found = Some((from, to));
            }
        }
        if start > to_ms {
            break;
        }
        spoken_to = spoken_to.max(stop);
    }
    found
}

/// How loud each moment is, the quietest first.
fn moments_of(pcm: &[f32]) -> Vec<f64> {
    let mut moments: Vec<f64> = pcm
        .as_chunks::<FRAME>()
        .0
        .iter()
        .map(|frame| {
            let sum = frame.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>();
            (sum / FRAME as f64).sqrt()
        })
        .collect();
    moments.sort_by(f64::total_cmp);
    moments
}

/// What nine of ten moments of a voice stay below, so that a knock does not count. Too little to
/// tell is left as it is.
fn loudness_of(pcm: &[f32]) -> f64 {
    let moments = moments_of(pcm);
    let at = (0.9 * moments.len().saturating_sub(1) as f64) as usize;
    moments.get(at).copied().unwrap_or(LOUD)
}

/// The same for sound in which somebody may have spoken only for a moment.
fn loudest_of(pcm: &[f32]) -> f64 {
    let moments = moments_of(pcm);
    moments
        .iter()
        .rev()
        .nth(LEFT_LOUD_FRAMES)
        .copied()
        .unwrap_or(0.0)
}

/// A voice of this loudness as loud as the others, however far from the microphone.
fn evened(pcm: &[f32], loud: f64) -> Vec<f32> {
    let gain = (LOUD / loud.max(1e-6)).min(MOST_GAIN);
    if gain <= 1.0 {
        return pcm.to_vec();
    }
    pcm.iter()
        .map(|x| (f64::from(*x) * gain).clamp(-1.0, 1.0) as f32)
        .collect()
}

/// The sound between the parts of a piece that are heard. They are in the order they begin.
fn left_between(parts: &[(u64, u64)], start_ms: u64, end_ms: u64) -> Vec<(u64, u64)> {
    let (mut left, mut at) = (Vec::new(), start_ms);
    for &(from, to) in parts.iter().chain([&(end_ms, end_ms)]) {
        if from >= at + LEFT_MS {
            left.push((at, from));
        }
        at = at.max(to);
    }
    left
}

/// Letters of languages that put no space between words: Chinese, Japanese, Thai and Lao.
fn is_unspaced(c: char) -> bool {
    matches!(c,
        '\u{e01}'..='\u{e3a}' | '\u{e40}'..='\u{e5b}' | '\u{e81}'..='\u{edf}'
        | '\u{2e80}'..='\u{2fd5}' | '\u{3005}' | '\u{3007}' | '\u{3021}'..='\u{3029}'
        | '\u{3038}'..='\u{303b}' | '\u{3041}'..='\u{3096}' | '\u{309d}'..='\u{309f}'
        | '\u{30a1}'..='\u{30fa}' | '\u{30fd}'..='\u{30ff}' | '\u{31f0}'..='\u{31ff}'
        | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{fad9}'
        | '\u{ff66}'..='\u{ff6f}' | '\u{ff71}'..='\u{ff9d}' | '\u{20000}'..='\u{323af}')
}

/// The engine gives Korean by the syllable. What is written together is one word, except where a
/// language has no spaces: there every token keeps its time.
fn words_of(tokens: Vec<Token>) -> Vec<Token> {
    let mut words: Vec<Token> = Vec::new();
    for token in tokens {
        match words.last_mut() {
            Some(last)
                if token.joined
                    && !(last.text.ends_with(is_unspaced) && token.text.contains(is_unspaced)) =>
            {
                last.text.push_str(&token.text);
                last.to_ms = last.to_ms.max(token.to_ms);
            }
            last => {
                let joined = token.joined && last.is_some();
                words.push(Token { joined, ..token });
            }
        }
    }
    words
}

/// The note that is written down.
pub struct Note<'a> {
    pub duration_ms: u64,
    /// Where the recording was interrupted; no piece goes across.
    pub gaps: &'a [u64],
    /// Who speaks when ([`turns_of`]).
    pub turns: &'a [Stretch],
}

/// The turn that began last before this time, or else the first.
fn nearest_to(turns: &[Stretch], ms: u64) -> Option<&Stretch> {
    let before = turns.iter().rev().find(|turn| turn.start_ms <= ms);
    before.or(turns.first())
}

/// Writes down the piece that begins at `at`, which lies before the end of the note.
pub fn next_piece(
    note: &Note,
    at: u64,
    read: &mut dyn FnMut(u64, u64) -> Result<Vec<f32>, Trouble>,
    ear: &mut dyn Ear,
) -> Result<Piece, Trouble> {
    let gap = note.gaps.iter().copied().filter(|gap| *gap > at).min();
    let stop = note.duration_ms.min(gap.unwrap_or(u64::MAX));
    let whole = read(at, stop.min(at + PIECE_MS))?;
    let place = |ms: u64| ((ms - at) as usize * PER_MS).min(whole.len());
    let sound_of = |(from, to): (u64, u64)| &whole[place(from)..place(to)];
    let end_ms = if at + PIECE_MS < stop {
        match between_turns(note.turns, at + LEAST_PIECE_MS, at + PIECE_MS) {
            None => at + (quiet_end(&whole, LOOK) / PER_MS).max(1) as u64,
            Some((from, to)) if to - from < LEFT_MS => from.midpoint(to),
            // Somebody may speak there whom the diarizer missed.
            Some(nobody) => nobody.0 + (quietest(sound_of(nobody), 0) / PER_MS) as u64,
        }
    } else {
        stop
    };
    let mut parts = Vec::new();
    for turn in note.turns {
        if turn.end_ms <= at || turn.start_ms >= end_ms {
            continue;
        }
        let from = at.max(turn.start_ms.saturating_sub(EDGE_MS));
        let to = end_ms.min(turn.end_ms.saturating_add(EDGE_MS));
        if to.saturating_sub(from) >= LEAST_MS {
            parts.push((from, to));
        }
    }
    let mut words = Vec::new();
    let mut write = |part: (u64, u64), loud: f64| -> Result<(), Trouble> {
        let (from, to) = part;
        for word in words_of(ear.hear(&evened(sound_of(part), loud))?) {
            words.push(Token {
                from_ms: from + word.from_ms,
                to_ms: to.min(from + word.to_ms),
                ..word
            });
        }
        Ok(())
    };
    let mut louds = Vec::new();
    for &part in &parts {
        let loud = loudness_of(sound_of(part));
        louds.push(loud);
        write(part, loud)?;
    }
    let mut left = left_between(&parts, at, end_ms);
    if louds.is_empty() && !left.is_empty() {
        match nearest_to(note.turns, at) {
            Some(near) => {
                let to = near
                    .end_ms
                    .min(near.start_ms + PIECE_MS)
                    .min(note.duration_ms);
                louds.push(loudness_of(&read(near.start_ms, to)?));
            }
            // Nobody speaks in all of the note.
            None => left.clear(),
        }
    }
    louds.sort_by(f64::total_cmp);
    let voices = louds.get(louds.len() / 2).copied().unwrap_or(0.0);
    for part in left {
        let loud = loudest_of(sound_of(part));
        if loud >= LEFT_LOUD * voices {
            write(part, loud)?;
        }
    }
    // Two may speak at once, and what nobody was given was heard last.
    words.sort_by_key(|word| word.from_ms);
    let mut text = String::new();
    for word in &words {
        if !text.is_empty() && !word.joined {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
    let words = words.into_iter().map(|word| PieceWord {
        text: word.text,
        start_ms: word.from_ms,
        end_ms: word.to_ms,
    });
    Ok(Piece {
        start_ms: at,
        end_ms,
        text,
        words: words.collect(),
    })
}

#[cfg(test)]
mod tests;
