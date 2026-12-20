//! MP3 (and its older layers), with a list of where every frame lies. The list
//! gives the exact length, jumps that land on the sample, and a header that
//! makes a browser seek exactly too.

use std::cell::Cell;
use std::io::{self, Read, Seek, SeekFrom};
use std::ops::ControlFlow;

use nanomp3::{Decoder, MAX_SAMPLES_PER_FRAME, VbrTag};

use crate::formats::{MAX_SECONDS, Sound, Source, mix};
use crate::{Error, Result};

/// Samples the decoder itself comes out late.
const DECODER_DELAY: u64 = 529;
/// A frame may use bytes of the frames before it, up to this many.
const RESERVOIR: u64 = 511;
/// The most a frame spends on other things than sound data.
const OVERHEAD: u64 = 38;

/// Bytes without any frame after which the rest is not looked at.
const MAX_JUNK: u64 = 8 << 20;

/// Ends a file early that has only junk left.
struct UntilJunk<'a> {
    from: &'a mut dyn Source,
    junk: &'a Cell<u64>,
}

impl Read for UntilJunk<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.junk.get() > MAX_JUNK {
            return Ok(0);
        }
        let n = self.from.read(buf)?;
        self.junk.set(self.junk.get() + n as u64);
        Ok(n)
    }
}

impl Seek for UntilJunk<'_> {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        self.from.seek(to)
    }
}

#[derive(Clone, Copy)]
struct Frame {
    at: u64,
    size: u32,
}

pub struct Mp3 {
    from: Box<dyn Source>,
    bytes: u64,
    frames: Vec<Frame>,
    rate: u32,
    channels: u32,
    layer: u8,
    /// Samples in every frame.
    per_frame: u64,
    /// Samples before the sound begins, and samples of sound.
    skip: u64,
    samples: u64,
    decoder: Box<Decoder>,
    next: usize,
    buf: Vec<u8>,
    pcm: Vec<f32>,
}

impl Mp3 {
    pub(crate) fn is(from: &mut impl Source) -> Result<bool> {
        nanomp3::detect_reader(from).map_err(Error::reading)
    }

    pub fn open(mut from: Box<dyn Source>) -> Result<Self> {
        let bytes = from.seek(SeekFrom::End(0)).map_err(Error::reading)?;
        from.seek(SeekFrom::Start(0)).map_err(Error::reading)?;
        let mut first: Option<(u32, u8, u32, u64)> = None;
        let mut tag: Option<VbrTag> = None;
        let mut frames: Vec<Frame> = Vec::new();
        let mut too_long = false;
        let junk = Cell::new(0);
        let reader = UntilJunk {
            from: &mut from,
            junk: &junk,
        };
        nanomp3::for_each_frame_reader(reader, |f| {
            junk.set(0);
            let Some((rate, layer, _, per_frame)) = first else {
                let channels = f.channels as u32;
                first = Some((f.sample_rate, f.layer, channels, f.samples as u64));
                tag = VbrTag::parse(f.data);
                if tag.is_none() {
                    frames.push(Frame {
                        at: f.offset as u64,
                        size: f.data.len() as u32,
                    });
                }
                return ControlFlow::Continue(());
            };
            // Anything else is bytes that happen to look like a frame.
            if (f.sample_rate, f.layer, f.samples as u64) == (rate, layer, per_frame) {
                frames.push(Frame {
                    at: f.offset as u64,
                    size: f.data.len() as u32,
                });
            }
            too_long = frames.len() as u64 * per_frame > MAX_SECONDS * u64::from(rate);
            if too_long {
                ControlFlow::Break(())
            } else {
                ControlFlow::Continue(())
            }
        })
        .map_err(Error::reading)?;
        if too_long {
            return Err(Error::TooLong);
        }
        let Some((rate, layer, channels, per_frame)) = first else {
            return Err(Error::Damaged);
        };
        let all = frames.len() as u64 * per_frame;
        let (mut skip, mut tail) = (0, 0);
        if let Some((delay, padding)) = tag.and_then(|t| t.encoder_delay_padding) {
            skip = u64::from(delay) + DECODER_DELAY;
            // A file made by joining others ends somewhere else than its tag says.
            if tag.and_then(|t| t.frames).map(u64::from) == Some(frames.len() as u64) {
                tail = u64::from(padding).saturating_sub(DECODER_DELAY);
            }
        }
        Ok(Self {
            from,
            bytes,
            frames,
            rate,
            channels,
            layer,
            per_frame,
            skip,
            samples: all.saturating_sub(skip + tail),
            decoder: Box::default(),
            next: 0,
            buf: Vec::new(),
            pcm: vec![0.0; MAX_SAMPLES_PER_FRAME],
        })
    }

    /// An MP4 header to put in front of the untouched MP3 bytes. Browsers jump
    /// by guessing in an MP3 and by table in an MP4; served as
    /// `[header][the whole MP3]` with the type `audio/mp4` the same bytes play
    /// from the right word.
    pub fn mp4_head(&self) -> Result<Vec<u8>> {
        if self.layer != 3 || self.frames.is_empty() {
            return Err(Error::Unsupported);
        }
        let size = self.mp4_boxes(0)?.len() as u64;
        self.mp4_boxes(size)
    }

    fn mp4_boxes(&self, head: u64) -> Result<Vec<u8>> {
        let n = |v: u64| u32::try_from(v).map_err(|_| Error::Unsupported);
        let count = n(self.frames.len() as u64)?;
        let (per_frame, rate) = (n(self.per_frame)?, self.rate);
        let (samples, skip) = (n(self.samples)?, n(self.skip)?);
        let all = n(self.frames.len() as u64 * self.per_frame)?;
        // Frames that touch each other make one chunk.
        let mut chunks: Vec<(u32, u32)> = Vec::new();
        let mut end = None;
        for f in &self.frames {
            match chunks.last_mut().filter(|_| end == Some(f.at)) {
                Some(last) => last.1 += 1,
                None => chunks.push((n(head + f.at)?, 1)),
            }
            end = Some(f.at + u64::from(f.size));
        }
        let mut runs: Vec<u32> = Vec::new();
        let mut held = 0;
        for (i, chunk) in chunks.iter().enumerate() {
            if chunk.1 != held {
                held = chunk.1;
                runs.extend([i as u32 + 1, held, 1]);
            }
        }
        // 0x6b is MPEG-1 audio, 0x69 the half rates of MPEG-2.
        let kind = if rate >= 32_000 { 0x6b } else { 0x69 };
        let esds = [
            &ints(&[0])[..],
            &[3, 21, 0, 1, 0, 4, 13, kind, 0x15],
            &[0; 11],
            &[6, 1, 2],
        ]
        .concat();
        let entry = [
            &[0, 0, 0, 0, 0, 0, 0, 1][..],
            &[0; 8],
            &[0, self.channels as u8, 0, 16, 0, 0, 0, 0],
            &ints(&[rate << 16]),
            &mp4_box(b"esds", &esds),
        ]
        .concat();
        let sizes: Vec<u32> = self.frames.iter().map(|f| f.size).collect();
        let places: Vec<u32> = chunks.iter().map(|c| c.0).collect();
        let table = [
            mp4_box(b"stsd", &[ints(&[0, 1]), mp4_box(b"mp4a", &entry)].concat()),
            mp4_box(b"stts", &ints(&[0, 1, count, per_frame])),
            mp4_box(
                b"stsc",
                &[ints(&[0, runs.len() as u32 / 3]), ints(&runs)].concat(),
            ),
            mp4_box(b"stsz", &[ints(&[0, 0, count]), ints(&sizes)].concat()),
            mp4_box(
                b"stco",
                &[ints(&[0, places.len() as u32]), ints(&places)].concat(),
            ),
        ]
        .concat();
        let url = mp4_box(b"url ", &ints(&[1]));
        let dref = mp4_box(b"dref", &[ints(&[0, 1]), url].concat());
        let minf = [
            mp4_box(b"smhd", &ints(&[0, 0])),
            mp4_box(b"dinf", &dref),
            mp4_box(b"stbl", &table),
        ]
        .concat();
        let mdia = [
            mp4_box(b"mdhd", &ints(&[0, 0, 0, rate, all, 0x55c4_0000])),
            mp4_box(b"hdlr", &[&ints(&[0, 0])[..], b"soun", &[0; 13]].concat()),
            mp4_box(b"minf", &minf),
        ]
        .concat();
        let square = [0x1_0000, 0, 0, 0, 0x1_0000, 0, 0, 0, 0x4000_0000];
        let tkhd = [
            ints(&[3, 0, 0, 1, 0, samples, 0, 0, 0, 0x100_0000]),
            ints(&square),
            ints(&[0, 0]),
        ]
        .concat();
        // The edit list drops the silence the encoder put in front.
        let elst = mp4_box(b"elst", &ints(&[0, 1, samples, skip, 0x1_0000]));
        let trak = [
            mp4_box(b"tkhd", &tkhd),
            mp4_box(b"edts", &elst),
            mp4_box(b"mdia", &mdia),
        ]
        .concat();
        let mvhd = [
            ints(&[0, 0, 0, rate, samples, 0x1_0000, 0x100_0000, 0, 0]),
            ints(&square),
            ints(&[0, 0, 0, 0, 0, 0, 2]),
        ]
        .concat();
        let moov = [mp4_box(b"mvhd", &mvhd), mp4_box(b"trak", &trak)].concat();
        Ok([
            mp4_box(b"ftyp", b"isom\0\0\x02\0isommp41"),
            mp4_box(b"moov", &moov),
            ints(&[n(8 + self.bytes)?]),
            b"mdat".to_vec(),
        ]
        .concat())
    }
}

fn ints(values: &[u32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_be_bytes()).collect()
}

fn mp4_box(name: &[u8; 4], body: &[u8]) -> Vec<u8> {
    [&ints(&[body.len() as u32 + 8])[..], name, body].concat()
}

impl Sound for Mp3 {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.channels
    }

    fn length(&self) -> Option<u64> {
        Some(self.samples)
    }

    fn seek(&mut self, to: u64) -> Result<u64> {
        let frame = ((to.min(self.samples) + self.skip) / self.per_frame) as usize;
        // Two frames back, because neighbours overlap, and further until those
        // two have the bytes they borrow.
        let mut first = frame.min(self.frames.len()).saturating_sub(2);
        let mut bytes = 0;
        while first > 0 && bytes < RESERVOIR {
            first -= 1;
            bytes += u64::from(self.frames[first].size).saturating_sub(OVERHEAD);
        }
        self.next = first;
        *self.decoder = Decoder::default();
        Ok((first as u64 * self.per_frame).saturating_sub(self.skip))
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        let Some(frame) = self.frames.get(self.next).copied() else {
            return Ok(false);
        };
        let at = self.next as u64 * self.per_frame;
        self.next += 1;
        self.buf.resize(frame.size as usize, 0);
        self.from
            .seek(SeekFrom::Start(frame.at))
            .map_err(Error::reading)?;
        self.from
            .read_exact(&mut self.buf)
            .map_err(Error::reading)?;
        let start = out.len();
        let channels = match self.decoder.decode(&self.buf, &mut self.pcm) {
            (_, Ok(info)) if info.samples_produced as u64 == self.per_frame => {
                info.channels.num() as usize
            }
            // The first frames after a cut miss the bytes they borrow.
            _ => {
                self.pcm.fill(0.0);
                1
            }
        };
        let n = self.per_frame as usize * channels;
        mix(self.pcm.get(..n).unwrap_or(&[]), channels, out);
        // Only what lies inside the sound.
        let end = self.skip + self.samples;
        let before = self.skip.saturating_sub(at).min(self.per_frame) as usize;
        let after = (at + self.per_frame)
            .saturating_sub(end)
            .min(self.per_frame) as usize;
        out.truncate((out.len() - after).max(start));
        out.drain(start..(start + before).min(out.len()));
        Ok(true)
    }
}
