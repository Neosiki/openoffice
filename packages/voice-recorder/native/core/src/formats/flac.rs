use std::io::{Read, Seek, SeekFrom};

use super::{Sound, Source};
use crate::{Error, Result};

pub struct Flac {
    reader: claxon::FlacReader<Box<dyn Source>>,
    rate: u32,
    channels: u32,
    scale: f32,
    length: Option<u64>,
    block: Vec<i32>,
}

fn error(e: claxon::Error) -> Error {
    match e {
        claxon::Error::IoError(e) => Error::reading(e),
        _ => Error::Damaged,
    }
}

impl Flac {
    pub fn open(mut from: Box<dyn Source>) -> Result<Self> {
        // The sound begins after an ID3 tag, when someone put one there.
        let mut head = [0u8; 10];
        from.read_exact(&mut head).map_err(Error::reading)?;
        let start = if head.starts_with(b"ID3") {
            10 + head[6..]
                .iter()
                .fold(0u64, |n, b| n << 7 | u64::from(b & 127))
        } else {
            0
        };
        from.seek(SeekFrom::Start(start)).map_err(Error::reading)?;
        let reader = claxon::FlacReader::new(from).map_err(error)?;
        let info = reader.streaminfo();
        if !(1..=32).contains(&info.bits_per_sample) || info.channels == 0 {
            return Err(Error::Damaged);
        }
        Ok(Self {
            rate: info.sample_rate,
            channels: info.channels,
            scale: 1.0 / (1u64 << (info.bits_per_sample - 1)) as f32 / info.channels as f32,
            length: info.samples,
            reader,
            block: Vec::new(),
        })
    }
}

impl Sound for Flac {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn channels(&self) -> u32 {
        self.channels
    }

    fn length(&self) -> Option<u64> {
        self.length
    }

    fn seek(&mut self, _: u64) -> Result<u64> {
        Ok(0)
    }

    fn read(&mut self, out: &mut Vec<f32>) -> Result<bool> {
        let buf = std::mem::take(&mut self.block);
        let Some(block) = self.reader.blocks().read_next_or_eof(buf).map_err(error)? else {
            return Ok(false);
        };
        out.extend((0..block.duration()).map(|i| {
            (0..block.channels())
                .map(|c| block.sample(c, i) as f32)
                .sum::<f32>()
                * self.scale
        }));
        self.block = block.into_buffer();
        Ok(true)
    }
}
