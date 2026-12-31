//! Writing down a sound a piece at a time, by the rules of
//! `packages/speech/host/pieces.mjs`, where they are explained: every voice is cut
//! out and heard by itself, brought to the same loudness.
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
/// Left around a voice: words begin and end more softly than they are told apart.
const EDGE_MS: u64 = 150;
/// There is no word in less.
const LEAST_MS: u64 = 100;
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

/// Where to end a piece: the middle of the quietest moment of its last seconds.
fn quiet_end(samples: &[f32], look: f64) -> usize {
    let reach = (look * RATE as f64).min(samples.len() as f64 / 3.0);
    let mut at = (samples.len() as f64 - reach).ceil() as usize;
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
    let mut sorted = stretches.to_vec();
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

/// The last moment in this time at which nobody speaks, or one has just ended and the other not
/// begun. `None`: somebody speaks all the time.
fn between_turns(turns: &[Stretch], from_ms: u64, to_ms: u64) -> Option<u64> {
    let (mut spoken_to, mut found) = (0, None);
    let end = (u64::MAX, u64::MAX);
    for (start, stop) in turns.iter().map(|t| (t.start_ms, t.end_ms)).chain([end]) {
        if start >= spoken_to {
            let (from, to) = (spoken_to.max(from_ms), start.min(to_ms));
            if from <= to {
                found = Some(from.midpoint(to));
            }
        }
        if start > to_ms {
            break;
        }
        spoken_to = spoken_to.max(stop);
    }
    found
}

/// A voice as loud as the others, however far from the microphone. The loudness that nine of ten of
/// its moments stay below counts, so that a knock does not.
fn evened(pcm: &[f32]) -> Vec<f32> {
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
    let Some(last) = moments.len().checked_sub(1) else {
        return pcm.to_vec();
    };
    let loud = moments[(0.9 * last as f64) as usize];
    let gain = (LOUD / loud.max(1e-6)).min(MOST_GAIN);
    if gain <= 1.0 {
        return pcm.to_vec();
    }
    pcm.iter()
        .map(|x| (f64::from(*x) * gain).clamp(-1.0, 1.0) as f32)
        .collect()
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
    let end_ms = if at + PIECE_MS < stop {
        between_turns(note.turns, at + LEAST_PIECE_MS, at + PIECE_MS)
            .unwrap_or_else(|| at + (quiet_end(&whole, LOOK) / PER_MS).max(1) as u64)
    } else {
        stop
    };
    let mut words = Vec::new();
    for turn in note.turns {
        if turn.end_ms <= at || turn.start_ms >= end_ms {
            continue;
        }
        let from = at.max(turn.start_ms.saturating_sub(EDGE_MS));
        let to = end_ms.min(turn.end_ms.saturating_add(EDGE_MS));
        if to.saturating_sub(from) < LEAST_MS {
            continue;
        }
        let place = |ms: u64| ((ms - at) as usize * PER_MS).min(whole.len());
        for word in words_of(ear.hear(&evened(&whole[place(from)..place(to)]))?) {
            words.push(Token {
                from_ms: from + word.from_ms,
                to_ms: to.min(from + word.to_ms),
                ..word
            });
        }
    }
    // Two may speak at once.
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
