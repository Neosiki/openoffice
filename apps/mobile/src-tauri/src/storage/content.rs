//! What the page has of a document, told by its length and CRC32. A recovery copy is a document and
//! a log of what was done to it, so the document that is copied from the file must be the very one
//! the page has.

use crate::storage::print::pdf_bytes_have_encrypt_dict;
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

const CHUNK_BYTES: usize = 256 * 1024;
/// As long as `/Encrypt`, which may lie across two chunks.
const CARRY_BYTES: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct DocumentContent {
    pub bytes: u64,
    pub crc32: u32,
    /// The PDF is locked: nothing of it may be left outside its own file.
    pub locked: bool,
}

impl DocumentContent {
    pub fn of(bytes: &[u8]) -> Self {
        Self {
            bytes: bytes.len() as u64,
            crc32: crc32fast::hash(bytes),
            locked: pdf_bytes_have_encrypt_dict(bytes),
        }
    }

    pub fn of_file(path: &Path) -> io::Result<Self> {
        Self::of_reader(File::open(path)?)
    }

    /// Goes through the document piece by piece: it may be larger than what memory has room for.
    fn of_reader(mut from: impl Read) -> io::Result<Self> {
        let mut crc = crc32fast::Hasher::new();
        let mut bytes = 0;
        let mut locked = false;
        let mut chunk = vec![0; CHUNK_BYTES];
        let mut seen: Vec<u8> = Vec::with_capacity(CARRY_BYTES + CHUNK_BYTES + 1);
        loop {
            let read = match from.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => read,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(e),
            };
            crc.update(&chunk[..read]);
            bytes += read as u64;
            if !locked {
                seen.extend_from_slice(&chunk[..read]);
                // a name goes on in the next chunk, or ends there: it is looked at again then
                seen.push(b'x');
                locked = pdf_bytes_have_encrypt_dict(&seen);
                seen.pop();
                seen.drain(..seen.len().saturating_sub(CARRY_BYTES));
            }
        }
        Ok(Self {
            bytes,
            crc32: crc.finalize(),
            locked: locked || pdf_bytes_have_encrypt_dict(&seen),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gives `step` bytes at a time, and keeps the largest piece it was asked for.
    struct Slow<'a> {
        rest: &'a [u8],
        step: usize,
        largest: usize,
    }

    impl Read for Slow<'_> {
        fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
            self.largest = self.largest.max(into.len());
            let n = self.step.min(into.len()).min(self.rest.len());
            into[..n].copy_from_slice(&self.rest[..n]);
            self.rest = &self.rest[n..];
            Ok(n)
        }
    }

    #[test]
    fn a_file_tells_the_same_as_its_bytes_wherever_it_is_cut() {
        for text in [
            "",
            "%PDF-1.7 trailer << /Encrypt 5 0 R >>",
            "%PDF-1.7 trailer << /Encrypt",
            "%PDF-1.7 << /EncryptMetadata false >>",
            "%PDF-1.7 << /Encryp /ncrypt >>",
        ] {
            let whole = DocumentContent::of(text.as_bytes());
            assert_eq!(whole.locked, text.contains("/Encrypt 5") || text.ends_with("/Encrypt"));
            for step in 1..text.len().max(2) {
                let read = DocumentContent::of_reader(Slow {
                    rest: text.as_bytes(),
                    step,
                    largest: 0,
                });
                assert_eq!(read.unwrap(), whole, "{text:?} by {step}");
            }
        }
    }

    #[test]
    fn a_large_file_is_not_held_in_memory() {
        let bytes: Vec<u8> = (0..3_000_000u32).map(|i| (i * 7) as u8).collect();
        let mut slow = Slow { rest: &bytes, step: usize::MAX, largest: 0 };
        let read = DocumentContent::of_reader(&mut slow).unwrap();
        assert_eq!(read, DocumentContent::of(&bytes));
        assert!(slow.largest <= CHUNK_BYTES);
    }

    #[test]
    fn one_byte_makes_another_document() {
        let mut bytes = vec![7; 1000];
        let before = DocumentContent::of(&bytes);
        bytes[500] = 8;
        assert_ne!(DocumentContent::of(&bytes), before);
    }
}
