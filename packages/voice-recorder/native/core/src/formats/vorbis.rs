use std::io::{Seek, SeekFrom};

use lewton::VorbisError;
use lewton::inside_ogg::OggStreamReader;
use lewton::samples::InterleavedSamples;

use super::{Sound, Source, mix};
use crate::ogg::Pages;
use crate::{Error, Result};

pub struct Vorbis {
    reader: OggStreamReader<Box<dyn Source>>,
    rate: u32,
    channels: u32,
    length: Option<u64>,
}

fn error(e: VorbisError) -> Error {
    match e {
        VorbisError::OggError(lewton::OggReadError::ReadError(e)) => Error::reading(e),
        _ => Error::Damaged,
    }
}

impl Vorbis {
    pub fn open(mut from: Box<dyn Source>) -> Result<Self> {
        let last = Pages::new(&mut from)?.last()?;
        from.seek(SeekFrom::Start(0)).map_err(Error::reading)?;
        let reader = OggStreamReader::new(from).map_err(error)?;
        Ok(Self {
            rate: reader.ident_hdr.audio_sample_rate,
            channels: u32::from(reader.ident_hdr.audio_channels),
            length: last
                .filter(|p| p.serial == reader.stream_serial())
                .and_then(|p| p.granule),
            reader,
        })
    }
}

impl Sound for Vorbis {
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
        let Some(x) = self
            .reader
            .read_dec_packet_generic::<InterleavedSamples<f32>>()
            .map_err(error)?
        else {
            return Ok(false);
        };
        mix(&x.samples, self.channels as usize, out);
        Ok(true)
    }
}
