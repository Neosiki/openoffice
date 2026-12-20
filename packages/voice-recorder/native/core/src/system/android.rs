//! AAC through `AMediaCodec`. The codec runs in a process of the system; this
//! side only passes buffers, and never waits for it without an end.

use std::ffi::{CStr, c_char, c_int, c_long, c_void};
use std::ptr::{self, NonNull};
use std::time::{Duration, Instant};

use crate::formats::aac::{Config, Failed, FrameDecoder, Piece};
use crate::formats::mix;

/// How long a codec may take for one frame. One that works needs a thousandth.
const PATIENCE: Duration = Duration::from_secs(5);
const WAIT_US: i64 = 10_000;

const MIME: &CStr = c"audio/mp4a-latm";
const RATE: &CStr = c"sample-rate";
const CHANNELS: &CStr = c"channel-count";
const ENCODING: &CStr = c"pcm-encoding";

const END_OF_STREAM: u32 = 4;
const FORMAT_CHANGED: isize = -2;
const BUFFERS_CHANGED: isize = -3;
const TRY_AGAIN: isize = -1;
const FLOAT: i32 = 4;
const S16: i32 = 2;

#[repr(C)]
struct Codec(c_void);
#[repr(C)]
struct Format(c_void);

#[repr(C)]
#[derive(Default)]
struct Info {
    offset: i32,
    size: i32,
    time_us: i64,
    flags: u32,
}

#[link(name = "mediandk")]
unsafe extern "C" {
    fn AMediaCodec_createDecoderByType(mime: *const c_char) -> *mut Codec;
    fn AMediaCodec_configure(
        codec: *mut Codec,
        format: *const Format,
        window: *mut c_void,
        crypto: *mut c_void,
        flags: u32,
    ) -> c_int;
    fn AMediaCodec_start(codec: *mut Codec) -> c_int;
    fn AMediaCodec_stop(codec: *mut Codec) -> c_int;
    fn AMediaCodec_delete(codec: *mut Codec) -> c_int;
    fn AMediaCodec_dequeueInputBuffer(codec: *mut Codec, wait_us: i64) -> isize;
    fn AMediaCodec_getInputBuffer(codec: *mut Codec, index: usize, size: *mut usize) -> *mut u8;
    fn AMediaCodec_queueInputBuffer(
        codec: *mut Codec,
        index: usize,
        offset: c_long,
        size: usize,
        time_us: u64,
        flags: u32,
    ) -> c_int;
    fn AMediaCodec_dequeueOutputBuffer(codec: *mut Codec, info: *mut Info, wait_us: i64) -> isize;
    fn AMediaCodec_getOutputBuffer(codec: *mut Codec, index: usize, size: *mut usize) -> *mut u8;
    fn AMediaCodec_getOutputFormat(codec: *mut Codec) -> *mut Format;
    fn AMediaCodec_releaseOutputBuffer(codec: *mut Codec, index: usize, render: bool) -> c_int;
    fn AMediaFormat_new() -> *mut Format;
    fn AMediaFormat_delete(format: *mut Format) -> c_int;
    fn AMediaFormat_setString(format: *mut Format, name: *const c_char, value: *const c_char);
    fn AMediaFormat_setInt32(format: *mut Format, name: *const c_char, value: i32);
    fn AMediaFormat_setBuffer(
        format: *mut Format,
        name: *const c_char,
        data: *const c_void,
        size: usize,
    );
    fn AMediaFormat_getInt32(format: *mut Format, name: *const c_char, value: *mut i32) -> bool;
}

/// What the samples look like that come out now.
#[derive(Clone, Copy)]
struct Form {
    rate: u32,
    channels: usize,
    float: bool,
}

struct Decoder {
    codec: NonNull<Codec>,
    form: Form,
    fed: u64,
    values: Vec<f32>,
}

// SAFETY: a codec may be used from any thread, by one at a time.
unsafe impl Send for Decoder {}

impl Drop for Decoder {
    fn drop(&mut self) {
        // SAFETY: the codec was made by `decoder` and is not used again.
        unsafe {
            AMediaCodec_stop(self.codec.as_ptr());
            AMediaCodec_delete(self.codec.as_ptr());
        }
    }
}

pub fn decoder(config: &Config) -> Option<Box<dyn FrameDecoder>> {
    let number = |n: u32| i32::try_from(n).ok();
    let (rate, channels) = (number(config.rate)?, number(config.channels)?);
    // SAFETY: the strings end in 0, the buffer is copied by the call it is given
    // to, and both objects are freed on every way out (`Decoder` frees the codec).
    unsafe {
        let mut made = Decoder {
            codec: NonNull::new(AMediaCodec_createDecoderByType(MIME.as_ptr()))?,
            form: Form {
                rate: config.rate,
                channels: config.channels.max(1) as usize,
                float: false,
            },
            fed: 0,
            values: Vec::new(),
        };
        let codec = made.codec.as_ptr();
        let format = NonNull::new(AMediaFormat_new())?.as_ptr();
        AMediaFormat_setString(format, c"mime".as_ptr(), MIME.as_ptr());
        AMediaFormat_setInt32(format, RATE.as_ptr(), rate);
        AMediaFormat_setInt32(format, CHANNELS.as_ptr(), channels);
        let settings = &config.settings;
        AMediaFormat_setBuffer(
            format,
            c"csd-0".as_ptr(),
            settings.as_ptr().cast(),
            settings.len(),
        );
        let configured = AMediaCodec_configure(codec, format, ptr::null_mut(), ptr::null_mut(), 0);
        AMediaFormat_delete(format);
        if configured != 0 || AMediaCodec_start(codec) != 0 {
            return None;
        }
        made.read_form();
        Some(Box::new(made))
    }
}

impl Decoder {
    fn read_form(&mut self) {
        // SAFETY: the codec lives; the format is freed here and the numbers are
        // only written when they are there.
        unsafe {
            let Some(format) = NonNull::new(AMediaCodec_getOutputFormat(self.codec.as_ptr()))
            else {
                return;
            };
            let number = |name: &CStr| {
                let mut n = 0;
                AMediaFormat_getInt32(format.as_ptr(), name.as_ptr(), &mut n).then_some(n)
            };
            let positive = |name| number(name).and_then(|n| u32::try_from(n).ok());
            if let Some(rate) = positive(RATE).filter(|n| *n > 0) {
                self.form.rate = rate;
            }
            if let Some(channels) = positive(CHANNELS).filter(|n| (1..=64).contains(n)) {
                self.form.channels = channels as usize;
            }
            self.form.float = number(ENCODING).unwrap_or(S16) == FLOAT;
            AMediaFormat_delete(format.as_ptr());
        }
    }

    /// Takes what is ready, waiting for the first at most `wait_us`. `true` at the
    /// end of the stream.
    fn take(&mut self, mut wait_us: i64, out: &mut Vec<Piece>) -> Result<bool, Failed> {
        let codec = self.codec.as_ptr();
        loop {
            let mut info = Info::default();
            // SAFETY: the codec lives and `info` may be written to.
            let index = unsafe { AMediaCodec_dequeueOutputBuffer(codec, &mut info, wait_us) };
            match index {
                TRY_AGAIN => return Ok(false),
                FORMAT_CHANGED => self.read_form(),
                BUFFERS_CHANGED => {}
                0.. => {
                    self.copy(index as usize, &info, out)?;
                    wait_us = 0;
                    if info.flags & END_OF_STREAM != 0 {
                        return Ok(true);
                    }
                }
                _ => return Err(Failed::Frame),
            }
        }
    }

    fn copy(&mut self, index: usize, info: &Info, out: &mut Vec<Piece>) -> Result<(), Failed> {
        let codec = self.codec.as_ptr();
        let mut room = 0;
        // SAFETY: `index` was just handed out by this codec and is not yet given back.
        let data = unsafe { AMediaCodec_getOutputBuffer(codec, index, &mut room) };
        let range = usize::try_from(info.offset)
            .ok()
            .zip(usize::try_from(info.size).ok())
            .filter(|(at, n)| at.checked_add(*n).is_some_and(|end| end <= room));
        let there = !data.is_null() && range.is_some();
        if let (true, Some((at, size))) = (there, range) {
            // SAFETY: the range lies inside the buffer, which stays until it is released below.
            let bytes = unsafe { std::slice::from_raw_parts(data.add(at), size) };
            self.values.clear();
            if self.form.float {
                let (x, _) = bytes.as_chunks::<4>();
                let x = x.iter().map(|b| f32::from_le_bytes(*b));
                self.values
                    .extend(x.map(|v| if v.is_finite() { v } else { 0.0 }));
            } else {
                let (x, _) = bytes.as_chunks::<2>();
                let x = x.iter().map(|b| f32::from(i16::from_le_bytes(*b)));
                self.values.extend(x.map(|v| v / 32_768.0));
            }
            let mut samples = Vec::new();
            mix(&self.values, self.form.channels, &mut samples);
            if !samples.is_empty() {
                let rate = self.form.rate;
                out.push(Piece { rate, samples });
            }
        }
        // SAFETY: as above; nothing looks at the buffer any more.
        let released = unsafe { AMediaCodec_releaseOutputBuffer(codec, index, false) };
        if there && released == 0 {
            Ok(())
        } else {
            Err(Failed::Frame)
        }
    }

    /// Passes a frame, or the end.
    fn pass(&mut self, frame: &[u8], flags: u32, out: &mut Vec<Piece>) -> Result<(), Failed> {
        let codec = self.codec.as_ptr();
        let until = Instant::now() + PATIENCE;
        let index = loop {
            // It takes no more in while nobody takes out.
            self.take(0, out)?;
            // SAFETY: the codec lives.
            let index = unsafe { AMediaCodec_dequeueInputBuffer(codec, WAIT_US) };
            match index {
                0.. => break index as usize,
                TRY_AGAIN if Instant::now() < until => {}
                TRY_AGAIN => return Err(Failed::Stuck),
                _ => return Err(Failed::Frame),
            }
        };
        let mut room = 0;
        // SAFETY: `index` was just handed out by this codec; the frame is only
        // copied when the buffer has room for it.
        let queued = unsafe {
            let buffer = AMediaCodec_getInputBuffer(codec, index, &mut room);
            let fits = !buffer.is_null() && frame.len() <= room;
            if fits {
                ptr::copy_nonoverlapping(frame.as_ptr(), buffer, frame.len());
            }
            let size = if fits { frame.len() } else { 0 };
            // Any time will do that grows: places are counted, not read from here.
            let time = self.fed * 20_000;
            let queued = AMediaCodec_queueInputBuffer(codec, index, 0, size, time, flags);
            fits && queued == 0
        };
        self.fed += 1;
        if queued { Ok(()) } else { Err(Failed::Frame) }
    }
}

impl FrameDecoder for Decoder {
    fn put(&mut self, frame: &[u8], out: &mut Vec<Piece>) -> Result<(), Failed> {
        self.pass(frame, 0, out)?;
        self.take(0, out).map(drop)
    }

    fn end(&mut self, out: &mut Vec<Piece>) -> Result<(), Failed> {
        self.pass(&[], END_OF_STREAM, out)?;
        let mut until = Instant::now() + PATIENCE;
        loop {
            let before = out.len();
            if self.take(WAIT_US, out)? {
                return Ok(());
            }
            if out.len() > before {
                until = Instant::now() + PATIENCE;
            } else if Instant::now() > until {
                return Err(Failed::Stuck);
            }
        }
    }
}
