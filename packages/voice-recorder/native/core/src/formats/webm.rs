//! Opus in WebM, which is what browsers record.

use std::io::{self, BufReader, ErrorKind, Read, Seek, SeekFrom};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use matroska_demuxer::{DemuxError, Frame, MatroskaFile, TrackType};

use super::{MAX_SECONDS, Sound, Source};
use crate::codec::{Decoder, packet_samples};
use crate::opus_file::Head;
use crate::{Error, RATE, Result};

/// Frames carry their time in milliseconds, so a smaller step is rounding.
const HOLE: u64 = RATE as u64 / 20;

/// Reads and jumps between two frames, and frames without sound in a row, after
/// which a file is taken for one made to waste time.
const MAX_STEPS: u32 = 1_000_000;
const MAX_BARREN: u32 = 100_000;

/// Counts what the demuxer does, which may be a lot for very few bytes.
struct Counted {
    from: Box<dyn Source>,
    steps: Arc<AtomicU32>,
}

impl Counted {
    fn step(&self) -> io::Result<()> {
        if self.steps.fetch_add(1, Ordering::Relaxed) > MAX_STEPS {
            return Err(ErrorKind::InvalidData.into());
        }
        Ok(())
    }
}

impl Read for Counted {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.step()?;
        self.from.read(buf)
    }
}

impl Seek for Counted {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        self.step()?;
        self.from.seek(to)
    }
}

pub struct Webm {
    file: MatroskaFile<BufReader<Counted>>,
    steps: Arc<AtomicU32>,
    barren: u32,
    frame: Frame,
    track: u64,
    /// Nanoseconds in one step of the file's clock.
    tick: u64,
    head: Head,
    rate: u32,
    decoder: Decoder,
    /// The raw position, counted as in an Ogg Opus file.
    raw: u64,
    start: Option<u64>,
    length: Option<u64>,
}

fn error(e: DemuxError) -> Error {
    match e {
        DemuxError::IoError(e) => Error::reading(e),
        _ => Error::Damaged,
    }
}

impl Webm {
    pub fn has_video(&self) -> bool {
        let tracks = self.file.tracks();
        tracks.iter().any(|t| t.track_type() == TrackType::Video)
    }

    pub fn open(from: Box<dyn Source>, rate: u32) -> Result<Self> {
        let steps = Arc::new(AtomicU32::new(0));
        let from = Counted {
            from,
            steps: Arc::clone(&steps),
        };
        // Small, because every jump empties it and the demuxer jumps a lot.
        let file = MatroskaFile::open(BufReader::with_capacity(1 << 12, from)).map_err(error)?;
        let track = file
            .tracks()
            .iter()
            .find(|t| t.codec_id() == "A_OPUS")
            .ok_or(Error::Unsupported)?;
        let head = Head::parse(track.codec_private().ok_or(Error::Damaged)?)?;
        let number = track.track_number().get();
        let tick = file.info().timestamp_scale().get();
        let length = file
            .info()
            .duration()
            .filter(|d| d.is_finite() && *d > 0.0)
            .map(|d| (d * tick as f64 / 1e9 * f64::from(rate)) as u64);
        Ok(Self {
            file,
            steps,
            barren: 0,
            frame: Frame::default(),
            track: number,
            tick,
            head,
            rate,
            decoder: Decoder::new(rate, head.gain)?,
            raw: 0,
            start: None,
            length,
        })
    }
}

impl Sound for Webm {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.head.channels
    }

    fn length(&self) -> Option<u64> {
        self.length
    }

    fn seek(&mut self, _: u64) -> Result<u64> {
        Ok(0)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        if !self.file.next_frame(&mut self.frame).map_err(error)? {
            return Ok(false);
        }
        self.steps.store(0, Ordering::Relaxed);
        self.barren += 1;
        if self.barren > MAX_BARREN {
            return Err(Error::Damaged);
        }
        if self.frame.track != self.track {
            return Ok(true);
        }
        let ns = u128::from(self.frame.timestamp) * u128::from(self.tick);
        let at = u64::try_from(ns * u128::from(RATE) / 1_000_000_000).unwrap_or(u64::MAX);
        let at = at.saturating_sub(*self.start.get_or_insert(at));
        let k = u64::from(RATE / self.rate);
        if at > self.raw + HOLE {
            // Sound the recorder left out, or lost: what follows stays on time.
            if at > MAX_SECONDS * u64::from(RATE) {
                return Err(Error::Damaged);
            }
            let step = (at - self.raw) / k;
            out.resize(out.len() + step as usize, 0.0);
            self.raw += step * k;
        }
        let len = packet_samples(&self.frame.data);
        let skip = self
            .head
            .pre_skip
            .saturating_sub(self.raw)
            .min(len)
            .div_ceil(k) as usize;
        match self.decoder.decode(&self.frame.data) {
            Ok(x) => {
                self.barren = 0;
                out.extend_from_slice(x.get(skip..).unwrap_or(&[]));
            }
            Err(_) => out.resize(out.len() + (len / k) as usize - skip, 0.0),
        }
        self.raw += len;
        Ok(true)
    }
}
