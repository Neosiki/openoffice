//! An HWPX file as it reads now, without its record of changes (decision 0027).
//!
//! An HWPX has one body, with what was deleted still in it. Marks inside `hp:t` say where a
//! deletion begins and ends, and each paragraph closes its own; `paraend="1"` says that the
//! paragraph's end is deleted too, so the next paragraph goes on where this one stops. The
//! rules follow what Hangul 2024 shows when it opens the file and applies every change. It
//! leaves out the begin mark when a deletion starts at a footnote. A mark without its other
//! half in the same paragraph means nothing to Hangul, and nothing here.

use quick_xml::Reader;
use quick_xml::events::Event;
use std::collections::BTreeSet;
use std::io::{Cursor, Read, Write};

/// Elements inside elements, far beyond what a document has
const MAX_DEPTH: usize = 200;
const MAX_PART_BYTES: u64 = 1 << 29;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HwpxNow {
    /// The file keeps no record of changes
    Untracked,
    /// The file without the record and without what was deleted
    Current(Vec<u8>),
    /// The file has a record this cannot take out
    Unclear,
}

struct Unclear;
type Clear<T> = Result<T, Unclear>;

enum Piece<'a> {
    Open {
        name: &'a [u8],
        tag: &'a [u8],
        empty: bool,
    },
    Close(&'a [u8]),
    Other(&'a [u8]),
    End,
}

fn local_name(tag: &[u8]) -> &[u8] {
    let name = &tag[1..];
    let end = name
        .iter()
        .position(|byte| byte.is_ascii_whitespace() || matches!(byte, b'/' | b'>'))
        .unwrap_or(name.len());
    let name = &name[..end];
    match name.iter().rposition(|&byte| byte == b':') {
        Some(colon) => &name[colon + 1..],
        None => name,
    }
}

/// The name in `</a>`
fn closed_name(tag: &[u8]) -> &[u8] {
    local_name(&tag[1..])
}

/// Where ` name="value"` lies in a tag, and the value in it
fn attribute(tag: &[u8], name: &str) -> Option<(std::ops::Range<usize>, std::ops::Range<usize>)> {
    let mut at = 1 + tag[1..].iter().position(u8::is_ascii_whitespace)?;
    loop {
        let start = at;
        at += tag[at..]
            .iter()
            .position(|byte| !byte.is_ascii_whitespace())?;
        let equals = at + tag[at..].iter().position(|&byte| byte == b'=')?;
        let found = tag[at..equals].trim_ascii();
        let open = equals
            + 1
            + tag[equals + 1..]
                .iter()
                .position(|b| !b.is_ascii_whitespace())?;
        let quote = tag[open];
        let close = open + 1 + tag[open + 1..].iter().position(|&byte| byte == quote)?;
        if found == name.as_bytes() {
            return Some((start..close + 1, open + 1..close));
        }
        at = close + 1;
    }
}

fn value<'a>(tag: &'a [u8], name: &str) -> &'a [u8] {
    attribute(tag, name).map_or(b"", |(_, value)| &tag[value])
}

fn without_attribute(tag: &[u8], name: &str) -> Vec<u8> {
    match attribute(tag, name) {
        Some((whole, _)) => [&tag[..whole.start], &tag[whole.end..]].concat(),
        None => tag.to_vec(),
    }
}

/// `<a b="c">` as `<a b="c"/>`
fn closed_at_once(tag: &[u8]) -> Vec<u8> {
    let inner = tag.strip_suffix(b">").unwrap_or(tag);
    let inner = inner.strip_suffix(b"/").unwrap_or(inner);
    [inner, b"/>"].concat()
}

struct Paragraph<'a> {
    open: Vec<u8>,
    runs: Vec<u8>,
    /// The first run that lost all it had: what an emptied paragraph keeps its looks in
    emptied: Option<Vec<u8>>,
    /// Where the lines broke, true only as long as the text stays
    lines: Vec<u8>,
    close: &'a [u8],
    cut: bool,
    goes_on: bool,
}

impl Paragraph<'_> {
    fn take(&mut self, next: Paragraph<'_>) {
        self.runs.extend(next.runs);
        self.emptied = self.emptied.take().or(next.emptied);
        self.cut = true;
        self.goes_on = next.goes_on;
    }

    fn write(self, out: &mut Vec<u8>) {
        out.extend(self.open);
        match self.emptied {
            Some(run) if self.runs.is_empty() => out.extend(run),
            _ => out.extend(self.runs),
        }
        if !self.cut {
            out.extend(self.lines);
        }
        out.extend(self.close);
    }
}

/// The deletions open at a point of a paragraph
#[derive(Default)]
struct Deleting<'a> {
    open: Vec<&'a [u8]>,
    /// Highlighting that begins or ends in what is deleted, and goes on outside it
    pens: Vec<&'a [u8]>,
}

struct Walk<'a> {
    source: &'a [u8],
    reader: Reader<&'a [u8]>,
    depth: usize,
    /// Where the begin marks are that no end mark in their paragraph answers
    unanswered: BTreeSet<usize>,
    fields_begun: BTreeSet<&'a [u8]>,
    fields_ended: BTreeSet<&'a [u8]>,
}

impl<'a> Walk<'a> {
    fn new(source: &'a [u8], unanswered: BTreeSet<usize>) -> Self {
        let mut reader = Reader::from_reader(source);
        reader.config_mut().trim_text(false);
        Self {
            source,
            reader,
            depth: 0,
            unanswered,
            fields_begun: BTreeSet::new(),
            fields_ended: BTreeSet::new(),
        }
    }

    fn next(&mut self) -> Clear<Piece<'a>> {
        let start = self.reader.buffer_position() as usize;
        let event = self.reader.read_event().map_err(|_| Unclear)?;
        let kind = match event {
            Event::Start(_) => Some(false),
            Event::Empty(_) => Some(true),
            _ => None,
        };
        let is_close = matches!(event, Event::End(_));
        let is_end = matches!(event, Event::Eof);
        let end = self.reader.buffer_position() as usize;
        let span = self.source.get(start..end).ok_or(Unclear)?;
        Ok(match kind {
            Some(empty) => Piece::Open {
                name: local_name(span),
                tag: span,
                empty,
            },
            None if is_close => Piece::Close(span),
            None if is_end => Piece::End,
            None => Piece::Other(span),
        })
    }

    fn place(&self, tag: &[u8]) -> usize {
        tag.as_ptr() as usize - self.source.as_ptr() as usize
    }

    /// Passes over an element that was just opened
    fn skip(&mut self, name: &[u8], tag: &'a [u8], empty: bool) -> Clear<()> {
        let mut seen = (name, tag);
        let mut open = usize::from(!empty);
        loop {
            match seen.0 {
                // a deleted section or column setting would change the pages around it
                b"secPr" | b"colPr" => return Err(Unclear),
                b"fieldBegin" => _ = self.fields_begun.insert(value(seen.1, "id")),
                b"fieldEnd" => _ = self.fields_ended.insert(value(seen.1, "beginIDRef")),
                _ => {}
            }
            loop {
                if open == 0 {
                    return Ok(());
                }
                match self.next()? {
                    Piece::Open { name, tag, empty } => {
                        open += usize::from(!empty);
                        seen = (name, tag);
                        break;
                    }
                    Piece::Close(_) => open -= 1,
                    Piece::Other(_) => {}
                    Piece::End => return Err(Unclear),
                }
            }
        }
    }

    fn element(&mut self, tag: &[u8], empty: bool, out: &mut Vec<u8>) -> Clear<()> {
        out.extend(tag);
        if empty { Ok(()) } else { self.content(out) }
    }

    /// The rest of the open element (or of the file), its end included
    fn content(&mut self, out: &mut Vec<u8>) -> Clear<()> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err(Unclear);
        }
        let mut held: Option<Paragraph<'a>> = None;
        loop {
            let piece = self.next()?;
            if let Piece::Open {
                name: b"p",
                tag,
                empty,
            } = piece
            {
                let next = self.paragraph(tag, empty)?;
                match &mut held {
                    Some(before) if before.goes_on => before.take(next),
                    _ => {
                        if let Some(before) = held.replace(next) {
                            before.write(out);
                        }
                    }
                }
                continue;
            }
            if let Piece::Other(text) = piece
                && held.as_ref().is_some_and(|before| before.goes_on)
                && text.trim_ascii().is_empty()
            {
                continue;
            }
            if let Some(before) = held.take() {
                before.write(out);
            }
            match piece {
                Piece::Open { tag, empty, .. } => self.element(tag, empty, out)?,
                Piece::Other(text) => out.extend(text),
                Piece::Close(tag) => {
                    out.extend(tag);
                    break;
                }
                Piece::End if self.depth == 1 => break,
                Piece::End => return Err(Unclear),
            }
        }
        self.depth -= 1;
        Ok(())
    }

    fn paragraph(&mut self, tag: &'a [u8], empty: bool) -> Clear<Paragraph<'a>> {
        let mut paragraph = Paragraph {
            open: without_attribute(tag, "paraTcId"),
            runs: Vec::new(),
            emptied: None,
            lines: Vec::new(),
            close: b"",
            cut: false,
            goes_on: false,
        };
        if empty {
            return Ok(paragraph);
        }
        let mut deleting = Deleting::default();
        loop {
            match self.next()? {
                Piece::Open {
                    name: b"run",
                    tag,
                    empty,
                } => self.run(tag, empty, &mut paragraph, &mut deleting)?,
                Piece::Open {
                    name: b"linesegarray",
                    tag,
                    empty,
                } => self.element(tag, empty, &mut paragraph.lines)?,
                Piece::Open { tag, empty, .. } => self.element(tag, empty, &mut paragraph.runs)?,
                Piece::Other(text) => paragraph.runs.extend(text),
                Piece::Close(tag) => {
                    paragraph.close = tag;
                    break;
                }
                Piece::End => return Err(Unclear),
            }
        }
        Ok(paragraph)
    }

    fn run(
        &mut self,
        tag: &'a [u8],
        empty: bool,
        paragraph: &mut Paragraph<'a>,
        deleting: &mut Deleting<'a>,
    ) -> Clear<()> {
        let open = without_attribute(tag, "charTcId");
        if empty {
            paragraph.runs.extend(open);
            return Ok(());
        }
        let mut inside = Vec::new();
        let mut had_text = false;
        let close = loop {
            match self.next()? {
                Piece::Open {
                    name: b"t",
                    tag,
                    empty: false,
                } => {
                    had_text = true;
                    self.text(tag, &mut inside, paragraph, deleting)?;
                }
                Piece::Open { name, tag, empty } if !deleting.open.is_empty() => {
                    paragraph.cut = true;
                    self.skip(name, tag, empty)?;
                }
                Piece::Open { tag, empty, .. } => self.element(tag, empty, &mut inside)?,
                Piece::Other(text) => inside.extend(text),
                Piece::Close(tag) => break tag,
                Piece::End => return Err(Unclear),
            }
        };
        if inside.is_empty() && had_text {
            paragraph
                .emptied
                .get_or_insert_with(|| closed_at_once(&open));
        } else {
            paragraph.runs.extend(open);
            paragraph.runs.extend(inside);
            paragraph.runs.extend(close);
        }
        Ok(())
    }

    fn text(
        &mut self,
        tag: &'a [u8],
        out: &mut Vec<u8>,
        paragraph: &mut Paragraph<'a>,
        deleting: &mut Deleting<'a>,
    ) -> Clear<()> {
        let mut inside = Vec::new();
        let mut marked = false;
        let close = loop {
            let deletes = !deleting.open.is_empty();
            match self.next()? {
                Piece::Open {
                    name: name @ (b"insertBegin" | b"insertEnd" | b"deleteBegin" | b"deleteEnd"),
                    tag,
                    empty,
                } => {
                    marked = true;
                    self.skip(name, tag, empty)?;
                    let id = value(tag, "Id");
                    if name == b"deleteBegin" {
                        if !self.unanswered.contains(&self.place(tag)) {
                            deleting.open.push(id);
                        }
                    } else if name == b"deleteEnd"
                        && let Some(at) = deleting.open.iter().position(|&open| open == id)
                    {
                        deleting.open.remove(at);
                        if value(tag, "paraend") == b"1" {
                            paragraph.goes_on = true;
                        }
                        if deleting.open.is_empty() {
                            deleting.pens.drain(..).for_each(|pen| inside.extend(pen));
                        }
                    }
                }
                Piece::Open {
                    name: name @ (b"markpenBegin" | b"markpenEnd"),
                    tag,
                    empty: true,
                } if deletes => {
                    let closes_one = name == b"markpenEnd"
                        && deleting
                            .pens
                            .last()
                            .is_some_and(|pen| local_name(pen) == b"markpenBegin");
                    if closes_one {
                        deleting.pens.pop();
                    } else {
                        deleting.pens.push(tag);
                    }
                }
                Piece::Open { name, tag, empty } if deletes => {
                    marked = true;
                    paragraph.cut = true;
                    self.skip(name, tag, empty)?;
                }
                Piece::Open { tag, empty, .. } => self.element(tag, empty, &mut inside)?,
                Piece::Other(_) if deletes => {
                    marked = true;
                    paragraph.cut = true;
                }
                Piece::Other(text) => inside.extend(text),
                Piece::Close(tag) => break tag,
                Piece::End => return Err(Unclear),
            }
        };
        if !(marked && inside.is_empty()) {
            out.extend(tag);
            out.extend(inside);
            out.extend(close);
        }
        Ok(())
    }
}

fn unanswered_marks(source: &[u8]) -> Clear<BTreeSet<usize>> {
    let mut walk = Walk::new(source, BTreeSet::new());
    let mut unanswered = BTreeSet::new();
    // the paragraphs a place is in, each with the deletions open there
    let mut paragraphs: Vec<Vec<(&[u8], usize)>> = Vec::new();
    loop {
        match walk.next()? {
            Piece::Open {
                name: b"p",
                empty: false,
                ..
            } => paragraphs.push(Vec::new()),
            Piece::Close(tag) if closed_name(tag) == b"p" => {
                let open = paragraphs.pop().unwrap_or_default();
                unanswered.extend(open.into_iter().map(|(_, place)| place));
            }
            Piece::Open { name, tag, .. } => {
                let Some(open) = paragraphs.last_mut() else {
                    continue;
                };
                let id = value(tag, "Id");
                if name == b"deleteBegin" {
                    open.push((id, walk.place(tag)));
                } else if name == b"deleteEnd"
                    && let Some(at) = open.iter().position(|(open, _)| *open == id)
                {
                    open.remove(at);
                }
            }
            Piece::End => return Ok(unanswered),
            _ => {}
        }
    }
}

/// A part with paragraphs in it, as it reads now
fn current_part(source: &[u8]) -> Clear<Vec<u8>> {
    let mut walk = Walk::new(source, unanswered_marks(source)?);
    let mut out = Vec::with_capacity(source.len());
    walk.content(&mut out)?;
    // half a field left behind is a document Hangul may not open
    if walk.fields_begun != walk.fields_ended {
        return Err(Unclear);
    }
    Ok(out)
}

/// The header without its list of changes; `None` when it lists none
fn header_without_record(source: &[u8]) -> Clear<Option<Vec<u8>>> {
    let mut walk = Walk::new(source, BTreeSet::new());
    let mut out = Vec::with_capacity(source.len());
    let mut has_record = false;
    loop {
        match walk.next()? {
            Piece::Open {
                name: name @ (b"trackChanges" | b"trackChangeAuthors"),
                tag,
                empty,
            } => {
                has_record |= name == b"trackChanges" && !empty;
                walk.skip(name, tag, empty)?;
            }
            // spelled as Hangul spells it; the lowest bit says that changes are being recorded
            Piece::Open {
                name: b"trackchageConfig" | b"trackchangeConfig",
                tag,
                ..
            } => match attribute(tag, "flags").and_then(|(_, at)| {
                let flags: u32 = std::str::from_utf8(&tag[at.clone()]).ok()?.parse().ok()?;
                Some((at, flags & !1))
            }) {
                Some((at, flags)) => {
                    out.extend(&tag[..at.start]);
                    out.extend(flags.to_string().bytes());
                    out.extend(&tag[at.end..]);
                }
                None => out.extend(tag),
            },
            Piece::Open { tag, .. } => out.extend(tag),
            Piece::Close(span) | Piece::Other(span) => out.extend(span),
            Piece::End => return Ok(has_record.then_some(out)),
        }
    }
}

type Archive<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;

fn part(archive: &mut Archive<'_>, index: usize) -> Clear<Vec<u8>> {
    let mut entry = archive.by_index(index).map_err(|_| Unclear)?;
    let mut bytes = Vec::new();
    let read = (&mut entry)
        .take(MAX_PART_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Unclear)?;
    if read as u64 > MAX_PART_BYTES {
        return Err(Unclear);
    }
    Ok(bytes)
}

fn holds_paragraphs(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let Some(name) = name
        .strip_prefix("contents/")
        .and_then(|name| name.strip_suffix(".xml"))
    else {
        return false;
    };
    name.starts_with("section") || name.starts_with("masterpage")
}

fn rewritten(bytes: &[u8], parts: &[Option<Vec<u8>>]) -> zip::result::ZipResult<Vec<u8>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::with_capacity(bytes.len())));
    for (index, part) in parts.iter().enumerate() {
        let entry = archive.by_index_raw(index)?;
        let Some(part) = part else {
            writer.raw_copy_file(entry)?;
            continue;
        };
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .last_modified_time(entry.last_modified().unwrap_or_default());
        writer.start_file(entry.name(), options)?;
        writer.write_all(part)?;
    }
    Ok(writer.finish()?.into_inner())
}

/// Reads the header first, so a file without changes costs next to nothing.
pub fn hwpx_now(bytes: &[u8]) -> HwpxNow {
    let Ok(mut archive) = zip::ZipArchive::new(Cursor::new(bytes)) else {
        return HwpxNow::Untracked;
    };
    let names: Vec<String> = archive.file_names().map(str::to_owned).collect();
    let Some(header_at) = (0..archive.len()).find(|&index| {
        archive
            .name_for_index(index)
            .is_some_and(|name| name.eq_ignore_ascii_case("contents/header.xml"))
    }) else {
        return HwpxNow::Untracked;
    };
    // a header that cannot be read here (an encrypted file, for one) says nothing of changes
    let Ok(Some(header)) =
        part(&mut archive, header_at).and_then(|xml| header_without_record(&xml))
    else {
        return HwpxNow::Untracked;
    };
    let mut parts: Vec<Option<Vec<u8>>> = vec![None; archive.len()];
    parts[header_at] = Some(header);
    for (index, slot) in parts.iter_mut().enumerate() {
        if !archive.name_for_index(index).is_some_and(holds_paragraphs) {
            continue;
        }
        match part(&mut archive, index).and_then(|xml| current_part(&xml)) {
            Ok(xml) => *slot = Some(xml),
            Err(Unclear) => return HwpxNow::Unclear,
        }
    }
    let Ok(out) = rewritten(bytes, &parts) else {
        return HwpxNow::Unclear;
    };
    let same_parts = zip::ZipArchive::new(Cursor::new(&out[..]))
        .is_ok_and(|check| check.file_names().eq(names.iter().map(String::as_str)));
    if same_parts {
        HwpxNow::Current(out)
    } else {
        HwpxNow::Unclear
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = r#"<hh:head><hh:refList><hh:trackChanges itemCnt="1"><hh:trackChange type="Delete" id="1"/></hh:trackChanges><hh:trackChangeAuthors itemCnt="1"><hh:trackChangeAuthor name="A" mark="1" id="1"/></hh:trackChangeAuthors></hh:refList><hh:trackchageConfig flags="57"/></hh:head>"#;

    /// Paragraphs as Hangul 2024 writes them, in short: `[1 … 1]` is deletion 1, `¶]` one
    /// that takes the paragraph's end too.
    fn section(paragraphs: &[&str]) -> String {
        let mut xml = String::from("<?xml version=\"1.0\" ?><hs:sec>");
        for paragraph in paragraphs {
            xml += "<hp:p id=\"0\" paraPrIDRef=\"3\">";
            if paragraph.starts_with('<') {
                xml += paragraph;
            } else {
                xml += &run(0, paragraph);
            }
            xml += "<hp:linesegarray><hp:lineseg/></hp:linesegarray></hp:p>";
        }
        xml + "</hs:sec>"
    }

    fn run(shape: u8, text: &str) -> String {
        let mut inside = text.to_owned();
        for id in ["1", "2"] {
            let mark = |end| format!(r#"<hp:delete{end} Id="{id}" TcId="1""#);
            inside = inside
                .replace(&format!("[{id}"), &(mark("Begin") + "/>"))
                .replace(&format!("{id}¶]"), &(mark("End") + r#" paraend="1"/>"#))
                .replace(&format!("{id}]"), &(mark("End") + r#" paraend="0"/>"#));
        }
        format!(r#"<hp:run charPrIDRef="{shape}"><hp:t>{inside}</hp:t></hp:run>"#)
    }

    fn zipped(parts: &[(&str, &str)]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in parts {
            let method = if *name == "mimetype" {
                zip::CompressionMethod::Stored
            } else {
                zip::CompressionMethod::Deflated
            };
            let options = zip::write::SimpleFileOptions::default().compression_method(method);
            writer.start_file(*name, options).unwrap();
            writer.write_all(text.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    fn read(bytes: &[u8], name: &str) -> String {
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut text = String::new();
        let mut entry = archive.by_name(name).unwrap();
        entry.read_to_string(&mut text).unwrap();
        text
    }

    fn file(section: &str) -> Vec<u8> {
        zipped(&[
            ("mimetype", "application/hwp+zip"),
            ("Contents/header.xml", HEADER),
            ("Contents/section0.xml", section),
            ("Preview/PrvText.txt", "text"),
        ])
    }

    fn now(section: &str) -> String {
        match hwpx_now(&file(section)) {
            HwpxNow::Current(bytes) => read(&bytes, "Contents/section0.xml"),
            other => panic!("{other:?}"),
        }
    }

    /// The text of each paragraph
    fn lines(xml: &str) -> Vec<String> {
        xml.split("</hp:p>")
            .map(|paragraph| {
                let mut text = String::new();
                let mut in_tag = false;
                for letter in paragraph.chars() {
                    match letter {
                        '<' => in_tag = true,
                        '>' => in_tag = false,
                        _ if !in_tag => text.push(letter),
                        _ => {}
                    }
                }
                text
            })
            .filter(|text| !text.is_empty())
            .collect()
    }

    fn lines_now(paragraphs: &[&str]) -> Vec<String> {
        lines(&now(&section(paragraphs)))
    }

    #[test]
    fn leaves_out_what_was_deleted_and_keeps_what_was_inserted() {
        let inserted =
            r#"<hp:insertBegin Id="1" TcId="2"/>new<hp:insertEnd Id="1" TcId="2" paraend="0"/>"#;
        let xml = now(&section(&[
            &format!("before [1old1]{inserted} after"),
            "end",
        ]));
        assert_eq!(lines(&xml), ["before new after", "end"]);
        assert!(!xml.contains("TcId"));
    }

    #[test]
    fn goes_on_with_the_next_paragraph_when_the_end_of_one_was_deleted() {
        assert_eq!(
            lines_now(&["one [1two1¶]", "[2three2¶]", "[1four1] five", "six"]),
            ["one  five", "six"]
        );
        assert_eq!(
            lines_now(&["one[11¶]", "two", "three"]),
            ["onetwo", "three"]
        );
    }

    #[test]
    fn follows_a_deletion_through_runs_and_drops_the_emptied_ones() {
        let paragraph = run(0, "plain ") + &run(7, "[1bold") + &run(0, " more1] rest");
        let xml = now(&section(&[&paragraph]));
        assert_eq!(lines(&xml), ["plain  rest"]);
        assert!(!xml.contains(r#"charPrIDRef="7""#));
    }

    #[test]
    fn keeps_an_emptied_paragraph_with_its_looks() {
        let xml = now(&section(&["one", &run(7, "[1two1]"), "three"]));
        assert!(xml.contains(r#"<hp:p id="0" paraPrIDRef="3"><hp:run charPrIDRef="7"/></hp:p>"#));
    }

    #[test]
    fn keeps_the_lines_of_a_paragraph_only_while_its_text_stays() {
        let xml = now(&section(&["one", "two [1x1]", "three"]));
        assert_eq!(xml.matches("<hp:linesegarray>").count(), 2);
    }

    #[test]
    fn takes_objects_with_the_text_around_them_and_reads_inside_the_kept_ones() {
        let table = |text: &str| format!("<hp:tbl><hp:subList>{text}</hp:subList></hp:tbl>");
        let cell = |text: &str| format!("<hp:p>{}</hp:p>", run(0, text));
        let kept = format!(
            r#"<hp:run charPrIDRef="0">{}<hp:t/></hp:run>"#,
            table(&(cell("in [1x1¶]") + &cell("side")))
        );
        let gone = format!(
            r#"<hp:run charPrIDRef="0"><hp:t>a <hp:deleteBegin Id="1" TcId="1"/></hp:t>{}<hp:t><hp:deleteEnd Id="1" TcId="1" paraend="0"/>b</hp:t></hp:run>"#,
            table(&cell("gone"))
        );
        let xml = now(&section(&[&kept, &gone]));
        assert_eq!(lines(&xml), ["in side", "a b"]);
        assert_eq!(xml.matches("<hp:tbl>").count(), 1);
    }

    #[test]
    fn reads_a_mark_without_its_other_half_as_nothing() {
        assert_eq!(lines_now(&["one two1¶]", "three"]), ["one two", "three"]);
        assert_eq!(
            lines_now(&["one [1two", "three1] four"]),
            ["one two", "three four"]
        );
        assert_eq!(lines_now(&["one", "two [1three1¶]"]), ["one", "two "]);
    }

    #[test]
    fn follows_deletions_that_overlap() {
        assert_eq!(lines_now(&["a [1b [2c 1]d 2]e"]), ["a e"]);
    }

    #[test]
    fn keeps_highlighting_that_reaches_out_of_what_was_deleted() {
        let (begin, end) = (
            r##"<hp:markpenBegin color="#FFFF00"/>"##,
            "<hp:markpenEnd/>",
        );
        let crossing = now(&section(&[&format!("a [1b {begin}c 1]d{end} e")]));
        assert!(crossing.contains(&format!("a {begin}d{end} e")));
        let within = now(&section(&[&format!("a [1b {begin}c{end} 1]d")]));
        assert!(!within.contains("markpen"));
    }

    #[test]
    fn takes_the_record_out_of_the_header_and_leaves_the_other_parts() {
        let source = file(&section(&["a [1b1]"]));
        let HwpxNow::Current(bytes) = hwpx_now(&source) else {
            panic!()
        };
        let header = read(&bytes, "Contents/header.xml");
        assert_eq!(
            header,
            r#"<hh:head><hh:refList></hh:refList><hh:trackchageConfig flags="56"/></hh:head>"#
        );
        assert_eq!(read(&bytes, "Preview/PrvText.txt"), "text");
        assert_eq!(&bytes[30..38], b"mimetype");
        assert_eq!(hwpx_now(&bytes), HwpxNow::Untracked);
    }

    #[test]
    fn has_nothing_to_do_without_a_record() {
        let header = "<hh:head><hh:trackchageConfig flags=\"57\"/></hh:head>";
        let plain = zipped(&[
            ("Contents/header.xml", header),
            ("Contents/section0.xml", &section(&["a"])),
        ]);
        assert_eq!(hwpx_now(&plain), HwpxNow::Untracked);
        assert_eq!(hwpx_now(b"not a zip"), HwpxNow::Untracked);
    }

    #[test]
    fn gives_up_on_what_it_cannot_take_out_whole() {
        let inside = |control: &str| {
            section(&[&format!(
                r#"<hp:run><hp:t>a <hp:deleteBegin Id="1"/></hp:t>{control}<hp:t>b<hp:deleteEnd Id="1" paraend="0"/></hp:t></hp:run>"#
            )])
        };
        for control in [
            "<hp:secPr/>",
            r#"<hp:ctrl><hp:fieldBegin id="5" type="HYPERLINK"/></hp:ctrl>"#,
        ] {
            assert_eq!(hwpx_now(&file(&inside(control))), HwpxNow::Unclear);
        }
        let whole = r#"<hp:ctrl><hp:fieldBegin id="5"/></hp:ctrl><hp:t>x</hp:t><hp:ctrl><hp:fieldEnd beginIDRef="5"/></hp:ctrl>"#;
        assert_eq!(lines(&now(&inside(whole))), ["a "]);
        assert_eq!(hwpx_now(&file("<hs:sec><hp:p>")), HwpxNow::Unclear);
        let deep = "<a>".repeat(5000) + &"</a>".repeat(5000);
        assert_eq!(hwpx_now(&file(&deep)), HwpxNow::Unclear);
    }
}
