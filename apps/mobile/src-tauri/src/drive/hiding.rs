//! Whether a document holds parts its author hides from AI (decision 0016). The PC replaces them
//! with their labels (`packages/file-parse`); the phone has no reader that can, so a file from Drive
//! that holds such a mark is not read for the AI at all. What cannot be looked into counts as marked.
//!
//! The marks are file contracts of the editors: `packages/file-parse/src/hiding-marks.ts` lists them,
//! and `tests/drive-hiding-contract.test.ts` holds these copies to them.

use crate::storage::MobileDocFormat;
use flate2::read::DeflateDecoder;
use std::fs::File;
use std::io::{Read, Seek};
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

/// The end of `REDACT_NS`, `REDACT_EL` and `PPTX_REDACT_EXT_URI`
const OOXML_MARKS: &[&str] = &[
    "/genoffice/redaction/2026",
    "<go:redact",
    "{9F1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D}",
];
const MARKDOWN_MARKS: &[&str] = &["redact-span", "data-redaction"];
const HTML_MARKS: &[&str] = &["data-gx-redact", "gx:redact"];
const WORKBOOK_MARK: &str = "ieumhide";
/// `HIDING_MEMO_PREFIXES`: a hiding memo of a Hangul document reads `[<prefix>] <label>`.
const MEMO_PREFIXES: &[&str] = &[
    "隐藏敏感信息",
    "Hide sensitive info",
    "機密情報を隠す",
    "민감정보 가리기",
    "Masquer les informations sensibles",
    "Sensible Daten ausblenden",
    "Ocultar información sensible",
    "ซ่อนข้อมูลอ่อนไหว",
    "Sembunyikan informasi sensitif",
    "Скрыть конфиденциальные данные",
    "إخفاء المعلومات الحساسة",
    "Ocultar informações sensíveis",
    "Nascondi informazioni sensibili",
    "Ukryj dane wrażliwe",
    "Skrýt citlivé údaje",
    "Gevoelige gegevens verbergen",
    "Sembunyikan maklumat sensitif",
    "הסתרת מידע רגיש",
    "संवेदनशील जानकारी छिपाएँ",
    "隱藏敏感資訊",
    "Ẩn thông tin nhạy cảm",
    "Hassas bilgileri gizle",
];
/// The most of one part that is looked through. A larger one counts as marked.
const MAX_PART: u64 = 256 * 1024 * 1024;

/// `None` when the file could not be looked into.
type Look = Option<bool>;

pub fn may_hide(path: &Path, format: MobileDocFormat) -> bool {
    use MobileDocFormat::*;
    let look: Look = match format {
        Docx | Pptx => zip_parts(path, |name| name.ends_with(".xml") || name.ends_with(".rels"), |text| holds(text, OOXML_MARKS)),
        Xlsx | Xlsm => zip_parts(path, |name| name == "xl/workbook.xml", |text| text.to_lowercase().contains(WORKBOOK_MARK)),
        Hwp | Hwpx => hangul(path),
        Md | Txt => whole(path).map(|text| holds(&text.to_lowercase(), MARKDOWN_MARKS)),
        Html => whole(path).map(|text| holds(&text.to_lowercase(), HTML_MARKS)),
        Csv | Xls | Epub | Pdf | Xmind | Voicenote => Some(false),
    };
    look.unwrap_or(true)
}

fn holds(text: &str, marks: &[&str]) -> bool {
    marks.iter().any(|mark| text.contains(mark))
}

fn read_all(from: impl Read) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    from.take(MAX_PART + 1).read_to_end(&mut out).ok()?;
    (out.len() as u64 <= MAX_PART).then_some(out)
}

/// Text in UTF-8 or UTF-16; the marks are plain letters in both.
fn text_of(bytes: Vec<u8>) -> String {
    let wide = |of: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| of([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    match bytes.get(..2) {
        Some([0xff, 0xfe]) => wide(u16::from_le_bytes),
        Some([0xfe, 0xff]) => wide(u16::from_be_bytes),
        _ => String::from_utf8_lossy(&bytes).into_owned(),
    }
}

fn whole(path: &Path) -> Option<String> {
    read_all(File::open(path).ok()?).map(text_of)
}

/// Whether `marked` says so of any wanted part. A file without one wanted part cannot be judged.
fn zip_parts(path: &Path, wanted: impl Fn(&str) -> bool, marked: impl Fn(&str) -> bool) -> Look {
    let mut zip = zip::ZipArchive::new(File::open(path).ok()?).ok()?;
    let mut seen = false;
    for at in 0..zip.len() {
        let part = zip.by_index(at).ok()?;
        if !part.is_file() || !wanted(&part.name().to_lowercase()) {
            continue;
        }
        seen = true;
        if marked(&text_of(read_all(part)?)) {
            return Some(true);
        }
    }
    seen.then_some(false)
}

/// The form memo prefixes are compared in: composed, lower case, no spaces, every i alike.
fn fold(text: &str) -> String {
    text.nfkc()
        .flat_map(char::to_lowercase)
        .filter(|c| !c.is_whitespace() && *c != '\u{307}')
        .map(|c| if c == 'ı' { 'i' } else { c })
        .collect()
}

fn holds_memo(text: &str) -> bool {
    let text = fold(text);
    MEMO_PREFIXES.iter().any(|prefix| text.contains(&format!("[{}]", fold(prefix))))
}

fn hangul(path: &Path) -> Look {
    let mut head = [0u8; 2];
    File::open(path).ok()?.read_exact(&mut head).ok()?;
    if &head == b"PK" {
        return zip_parts(path, |name| name.ends_with(".xml"), |xml| holds_memo(&without_tags(xml)));
    }
    hwp5(File::open(path).ok()?)
}

/// A memo may be cut into several runs: its text is looked for with the tags taken out.
fn without_tags(xml: &str) -> String {
    let mut out = String::with_capacity(xml.len() / 4);
    let mut inside = false;
    for c in xml.chars() {
        match c {
            '<' => inside = true,
            '>' => inside = false,
            c if !inside => out.push(c),
            _ => {}
        }
    }
    out
}

/// HWP 5 keeps text as UTF-16 in the records of its sections. The sections are looked through as
/// they are, from both even and odd places, so that no record's shape has to be known.
fn hwp5(file: impl Read + Seek) -> Look {
    let mut doc = cfb::CompoundFile::open(file).ok()?;
    let mut header = Vec::new();
    doc.open_stream("/FileHeader").ok()?.read_to_end(&mut header).ok()?;
    let packed = header.get(36)? & 1 == 1;
    let parts: Vec<_> = doc
        .walk()
        .filter(|e| e.is_stream() && e.path().starts_with("/BodyText"))
        .map(|e| e.path().to_path_buf())
        .collect();
    if parts.is_empty() {
        return None;
    }
    for part in parts {
        let stream = doc.open_stream(&part).ok()?;
        let bytes = if packed { read_all(DeflateDecoder::new(stream))? } else { read_all(stream)? };
        for from in [0, 1] {
            let units: Vec<u16> = bytes
                .get(from..)
                .unwrap_or_default()
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            if holds_memo(&String::from_utf16_lossy(&units)) {
                return Some(true);
            }
        }
    }
    Some(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zipped(parts: &[(&str, &str)]) -> tempfile::NamedTempFile {
        let file = tempfile::NamedTempFile::new().unwrap();
        let mut zip = zip::ZipWriter::new(file.reopen().unwrap());
        for (name, text) in parts {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        file
    }

    fn plain(bytes: &[u8]) -> tempfile::NamedTempFile {
        let mut file = tempfile::NamedTempFile::new().unwrap();
        file.write_all(bytes).unwrap();
        file
    }

    #[test]
    fn office_marks_are_found_and_plain_files_pass() {
        let doc = |body: &str| zipped(&[("[Content_Types].xml", "<Types/>"), ("word/document.xml", body)]);
        assert!(!may_hide(doc("<w:t>글</w:t>").path(), MobileDocFormat::Docx));
        assert!(may_hide(doc(r#"<go:redact w:label="이름"/>"#).path(), MobileDocFormat::Docx));
        let renamed = r#"<x:redact xmlns:x="https://a.b/genoffice/redaction/2026"/>"#;
        assert!(may_hide(doc(renamed).path(), MobileDocFormat::Docx));
        let book = |name: &str| zipped(&[("xl/workbook.xml", &format!(r#"<definedName name="{name}">"#))]);
        assert!(may_hide(book("IeumHide2_연락처").path(), MobileDocFormat::Xlsx));
        assert!(!may_hide(book("합계").path(), MobileDocFormat::Xlsx));
    }

    #[test]
    fn text_marks_are_found() {
        let span = br#"<span class="redact-span" data-redaction="" data-label="x">a</span>"#;
        assert!(may_hide(plain(span).path(), MobileDocFormat::Md));
        assert!(!may_hide(plain("그냥 글".as_bytes()).path(), MobileDocFormat::Md));
        assert!(may_hide(plain(b"<p DATA-GX-REDACT>a</p>").path(), MobileDocFormat::Html));
    }

    #[test]
    fn a_hangul_memo_is_found_across_runs_and_languages() {
        let doc = |body: &str| zipped(&[("Contents/section0.xml", body)]);
        let cut = "<hp:t>[민감</hp:t><hp:t>정보 가리기] 이름</hp:t>";
        assert!(may_hide(doc(cut).path(), MobileDocFormat::Hwpx));
        assert!(may_hide(doc("<hp:t>[HIDE  sensitive INFO] a</hp:t>").path(), MobileDocFormat::Hwpx));
        assert!(!may_hide(doc("<hp:t>민감정보 가리기 안내</hp:t>").path(), MobileDocFormat::Hwpx));
    }

    #[test]
    fn a_memo_in_an_hwp5_section_is_found_wherever_it_starts() {
        for (packed, odd) in [(true, false), (true, true), (false, true)] {
            let file = tempfile::NamedTempFile::new().unwrap();
            let mut doc = cfb::CompoundFile::create(file.reopen().unwrap()).unwrap();
            let mut header = vec![0u8; 256];
            header[36] = packed as u8;
            doc.create_stream("/FileHeader").unwrap().write_all(&header).unwrap();
            doc.create_storage("/BodyText").unwrap();
            let mut body = vec![7u8; if odd { 5 } else { 4 }];
            body.extend("[민감정보 가리기] 이름".encode_utf16().flat_map(u16::to_le_bytes));
            if packed {
                let mut z = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::fast());
                z.write_all(&body).unwrap();
                body = z.finish().unwrap();
            }
            doc.create_stream("/BodyText/Section0").unwrap().write_all(&body).unwrap();
            doc.flush().unwrap();
            assert!(may_hide(file.path(), MobileDocFormat::Hwp), "packed {packed} odd {odd}");
        }
    }

    #[test]
    fn what_cannot_be_looked_into_counts_as_marked() {
        for format in [MobileDocFormat::Docx, MobileDocFormat::Xlsx, MobileDocFormat::Hwp, MobileDocFormat::Hwpx] {
            assert!(may_hide(plain(b"not a document").path(), format), "{format:?}");
        }
        assert!(may_hide(zipped(&[("a.txt", "")]).path(), MobileDocFormat::Xlsx));
    }
}
