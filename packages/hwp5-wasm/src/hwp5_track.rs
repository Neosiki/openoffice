//! What was deleted inside table cells, notes, headers and boxes of an HWP 5 body.
//!
//! In the body it keeps for reading (`BodyText`), Hangul takes deleted text out of the
//! paragraphs of the document itself, but leaves it in the lists inside them, marked by a
//! range tag. Without the record of changes that text would be text again. This takes it
//! out as Hangul 2024 does when it applies every change (decision 0027).

use crate::{HwpRecord, parse_records_inner};
use std::ops::Range;

const PARA_HEADER: u16 = 66;
const PARA_TEXT: u16 = 67;
const PARA_CHAR_SHAPE: u16 = 68;
const PARA_LINE_SEG: u16 = 69;
const PARA_RANGE_TAG: u16 = 70;
const CTRL_HEADER: u16 = 71;
const LIST_HEADER: u16 = 72;

const PARA_END: u16 = 13;
const SECTION_OR_COLUMN: u16 = 2;
const FIELD_BEGIN: u16 = 3;
const FIELD_END: u16 = 4;
/// Set in a paragraph's length when it is the last of its list
const LAST_IN_LIST: u32 = 0x8000_0000;

/// Kinds of range tag that belong to the record of changes: inserted, deleted, characters
/// shaped anew, paragraph shaped anew
const CHANGE_TAGS: Range<u32> = 0x10..0x14;
const DELETED: u32 = 0x11;

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(data.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

/// How many of a character's code units follow: a control takes eight
fn units_of(code: u16) -> usize {
    match code {
        0 | 10 | 13 | 24..=31 => 1,
        1..=23 => 8,
        _ => 1,
    }
}

/// Whether a control has a record of its own after the text
fn has_record(code: u16) -> bool {
    matches!(code, 1..=3 | 11 | 12 | 14..=18 | 21..=23)
}

struct Tag {
    start: usize,
    end: usize,
    word: u32,
}

impl Tag {
    fn is_change(&self) -> bool {
        CHANGE_TAGS.contains(&(self.word >> 24))
    }
}

/// A paragraph whose text changes. Its end is not in `text`.
struct Paragraph {
    level: u16,
    header: Vec<u8>,
    /// Every code unit with the character shape it has
    text: Vec<(u16, u32)>,
    end_shape: u32,
    tags: Vec<Tag>,
    controls: Vec<u8>,
    goes_on: bool,
}

impl Paragraph {
    fn take(&mut self, next: Paragraph) {
        let offset = self.text.len();
        self.text.extend(next.text);
        self.end_shape = next.end_shape;
        self.tags.extend(next.tags.into_iter().map(|tag| Tag {
            start: tag.start + offset,
            end: tag.end + offset,
            ..tag
        }));
        self.controls.extend(next.controls);
        self.goes_on = next.goes_on;
        let last = next.header[3] & 0x80;
        self.header[3] = self.header[3] & 0x7f | last;
        for at in 4..8 {
            self.header[at] |= next.header[at];
        }
    }

    fn write(mut self, out: &mut Vec<u8>) {
        self.text.push((PARA_END, self.end_shape));
        let mut shapes: Vec<(u32, u32)> = Vec::new();
        let mut controls = 0u32;
        let mut at = 0;
        while at < self.text.len() {
            let (code, _) = self.text[at];
            if code < 32 {
                controls |= 1 << code;
            }
            at += units_of(code);
        }
        for (at, &(_, shape)) in self.text.iter().enumerate() {
            if shapes.last().is_none_or(|&(_, before)| before != shape) {
                shapes.push((at as u32, shape));
            }
        }
        let was_last = u32::from(self.header[3] & 0x80 != 0) * LAST_IN_LIST;
        let mask = u32_at(&self.header, 4).unwrap_or_default() & controls;
        let mut put = |at: usize, bytes: &[u8]| {
            self.header[at..at + bytes.len()].copy_from_slice(bytes);
        };
        put(0, &(self.text.len() as u32 | was_last).to_le_bytes());
        put(4, &mask.to_le_bytes());
        put(12, &(shapes.len() as u16).to_le_bytes());
        put(14, &(self.tags.len() as u16).to_le_bytes());
        put(16, &0u16.to_le_bytes());

        write_record(out, PARA_HEADER, self.level, &self.header);
        let below = self.level + 1;
        if self.text.len() > 1 {
            let text: Vec<u8> = self
                .text
                .iter()
                .flat_map(|(unit, _)| unit.to_le_bytes())
                .collect();
            write_record(out, PARA_TEXT, below, &text);
        }
        let shapes: Vec<u8> = shapes
            .iter()
            .flat_map(|(at, shape)| [at.to_le_bytes(), shape.to_le_bytes()].concat())
            .collect();
        write_record(out, PARA_CHAR_SHAPE, below, &shapes);
        if !self.tags.is_empty() {
            let tags: Vec<u8> = self
                .tags
                .iter()
                .flat_map(|tag| [tag.start as u32, tag.end as u32, tag.word])
                .flat_map(u32::to_le_bytes)
                .collect();
            write_record(out, PARA_RANGE_TAG, below, &tags);
        }
        out.extend(self.controls);
    }
}

fn write_record(out: &mut Vec<u8>, tag: u16, level: u16, body: &[u8]) {
    let word = u32::from(tag) | u32::from(level) << 10;
    if body.len() < 0xfff {
        out.extend((word | (body.len() as u32) << 20).to_le_bytes());
    } else {
        out.extend((word | 0xfff << 20).to_le_bytes());
        out.extend((body.len() as u32).to_le_bytes());
    }
    out.extend(body);
}

struct Section<'a> {
    data: &'a [u8],
    records: Vec<HwpRecord>,
    changed: bool,
    fields_begun: usize,
    fields_ended: usize,
}

impl Section<'_> {
    fn body(&self, index: usize) -> &[u8] {
        let record = &self.records[index];
        &self.data[record.body..record.end]
    }

    /// Where the record at `index` ends with all that is below it
    fn after(&self, index: usize, end: usize) -> usize {
        let level = self.records[index].level;
        (index + 1..end)
            .find(|&next| self.records[next].level <= level)
            .unwrap_or(end)
    }

    fn write(&mut self, range: Range<usize>, out: &mut Vec<u8>) -> Option<()> {
        let mut list: Option<(u16, usize)> = None;
        let mut index = range.start;
        while index < range.end {
            let (tag, level) = (self.records[index].tag, self.records[index].level);
            let after = self.after(index, range.end);
            if tag == PARA_HEADER && self.has_changes(index, after)? {
                self.changed = true;
                let mut paragraph = self.paragraph(index, after)?;
                index = after;
                while paragraph.goes_on && index < range.end {
                    let next = &self.records[index];
                    if next.tag != PARA_HEADER || next.level != level {
                        return None;
                    }
                    let after = self.after(index, range.end);
                    paragraph.take(self.paragraph(index, after)?);
                    index = after;
                    if let Some((_, at)) = list.filter(|(list_level, _)| *list_level == level) {
                        let count = u16_at(out, at)?.checked_sub(1)?;
                        out[at..at + 2].copy_from_slice(&count.to_le_bytes());
                    }
                }
                paragraph.write(out);
                continue;
            }
            let record = &self.records[index];
            out.extend(&self.data[record.start..record.end]);
            if tag == LIST_HEADER {
                list = Some((level, out.len() - (record.end - record.body)));
            }
            self.write(index + 1..after, out)?;
            index = after;
        }
        Some(())
    }

    fn tags(&self, index: usize) -> Vec<Tag> {
        self.body(index)
            .chunks_exact(12)
            .filter_map(|tag| {
                Some(Tag {
                    start: u32_at(tag, 0)? as usize,
                    end: u32_at(tag, 4)? as usize,
                    word: u32_at(tag, 8)?,
                })
            })
            .collect()
    }

    fn has_changes(&self, index: usize, after: usize) -> Option<bool> {
        let below = self.records[index].level + 1;
        Some((index + 1..after).any(|at| {
            let record = &self.records[at];
            record.tag == PARA_RANGE_TAG
                && record.level == below
                && self.tags(at).iter().any(Tag::is_change)
        }))
    }

    /// The paragraph at `index` without what was deleted
    fn paragraph(&mut self, index: usize, after: usize) -> Option<Paragraph> {
        let level = self.records[index].level;
        let header = self.body(index).to_vec();
        if header.len() < 18 {
            return None;
        }
        let mut units = vec![PARA_END];
        let mut shapes: Vec<(usize, u32)> = Vec::new();
        let mut tags = Vec::new();
        let mut controls = Vec::new();
        let mut at = index + 1;
        while at < after {
            let next = self.after(at, after);
            match self.records[at].tag {
                PARA_TEXT => {
                    units = self
                        .body(at)
                        .chunks_exact(2)
                        .map(|unit| u16::from_le_bytes([unit[0], unit[1]]))
                        .collect();
                }
                PARA_CHAR_SHAPE => {
                    shapes = self
                        .body(at)
                        .chunks_exact(8)
                        .filter_map(|run| Some((u32_at(run, 0)? as usize, u32_at(run, 4)?)))
                        .collect();
                }
                PARA_RANGE_TAG => tags = self.tags(at),
                PARA_LINE_SEG => {}
                CTRL_HEADER => controls.push(at..next),
                _ => return None,
            }
            at = next;
        }
        if units.last() != Some(&PARA_END) || shapes.first().is_none_or(|&(at, _)| at != 0) {
            return None;
        }
        let end = units.len() - 1;
        let gone: Vec<Range<usize>> = tags
            .iter()
            .filter(|tag| tag.word >> 24 == DELETED)
            .map(|tag| tag.start..tag.end)
            .collect();
        let is_gone = |at: usize| gone.iter().any(|range| range.contains(&at));

        let mut text = Vec::with_capacity(units.len());
        // how much of the text before each place stays, for the tags that stay
        let mut stays = Vec::with_capacity(units.len() + 1);
        let mut kept_controls = Vec::new();
        let mut nth_control = 0;
        let mut run = 0;
        let mut at = 0;
        while at < end {
            let code = units[at];
            let next = at + units_of(code);
            if next > end {
                return None;
            }
            while shapes.get(run + 1).is_some_and(|&(start, _)| start <= at) {
                run += 1;
            }
            let leaves = is_gone(at);
            // a deletion that takes half a control is not one Hangul writes
            if (at..next).any(|unit| is_gone(unit) != leaves) {
                return None;
            }
            if has_record(code) {
                let control = controls.get(nth_control)?.clone();
                nth_control += 1;
                if !leaves {
                    self.write(control, &mut kept_controls)?;
                }
            }
            if leaves {
                match code {
                    SECTION_OR_COLUMN => return None,
                    FIELD_BEGIN => self.fields_begun += 1,
                    FIELD_END => self.fields_ended += 1,
                    _ => {}
                }
            }
            for unit in at..next {
                stays.push(text.len());
                if !leaves {
                    text.push((units[unit], shapes[run].1));
                }
            }
            at = next;
        }
        if nth_control != controls.len() {
            return None;
        }
        stays.extend([text.len(), text.len()]);
        let place = |at: usize| stays[at.min(stays.len() - 1)];
        let tags = tags
            .into_iter()
            .filter(|tag| !tag.is_change())
            .map(|tag| Tag {
                start: place(tag.start),
                end: place(tag.end),
                ..tag
            })
            .filter(|tag| tag.start < tag.end)
            .collect();
        Some(Paragraph {
            level,
            header,
            text,
            end_shape: shapes.last()?.1,
            tags,
            controls: kept_controls,
            goes_on: is_gone(end),
        })
    }
}

/// A section's records without what was deleted: `Some(None)` when nothing of it changes,
/// `None` when a change in it cannot be taken out.
pub fn section_now(data: &[u8]) -> Option<Option<Vec<u8>>> {
    let Some(records) = parse_records_inner(data) else {
        return Some(None);
    };
    let all = 0..records.len();
    let mut section = Section {
        data,
        records,
        changed: false,
        fields_begun: 0,
        fields_ended: 0,
    };
    let mut out = Vec::with_capacity(data.len());
    section.write(all, &mut out)?;
    if section.fields_begun != section.fields_ended {
        return None;
    }
    Some(section.changed.then_some(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TABLE: u16 = 11;

    struct Para<'a> {
        units: Vec<u16>,
        shapes: &'a [(u32, u32)],
        tags: &'a [(u32, u32, u32)],
        last: bool,
        controls: Vec<u8>,
    }

    fn units(text: &str) -> Vec<u16> {
        text.encode_utf16()
            .flat_map(|unit| {
                // `|` stands for a table, `{` and `}` for the ends of a field
                match char::from_u32(u32::from(unit)) {
                    Some('|') => vec![TABLE; 8],
                    Some('{') => vec![FIELD_BEGIN; 8],
                    Some('}') => vec![FIELD_END; 8],
                    _ => vec![unit],
                }
            })
            .chain([PARA_END])
            .collect()
    }

    fn para<'a>(text: &str, tags: &'a [(u32, u32, u32)]) -> Para<'a> {
        Para {
            units: units(text),
            shapes: &[(0, 0)],
            tags,
            last: false,
            controls: Vec::new(),
        }
    }

    impl Para<'_> {
        fn last(self) -> Self {
            Self { last: true, ..self }
        }

        fn bytes(&self, level: u16) -> Vec<u8> {
            let mut header = vec![0u8; 24];
            let length = self.units.len() as u32 | u32::from(self.last) * LAST_IN_LIST;
            header[..4].copy_from_slice(&length.to_le_bytes());
            header[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
            header[16] = 1;
            let mut out = Vec::new();
            write_record(&mut out, PARA_HEADER, level, &header);
            let numbers = |list: Vec<u32>| -> Vec<u8> {
                list.into_iter().flat_map(u32::to_le_bytes).collect()
            };
            let text: Vec<u8> = self
                .units
                .iter()
                .flat_map(|unit| unit.to_le_bytes())
                .collect();
            let shapes = numbers(self.shapes.iter().flat_map(|run| [run.0, run.1]).collect());
            let tags = numbers(
                self.tags
                    .iter()
                    .flat_map(|tag| [tag.0, tag.1, tag.2])
                    .collect(),
            );
            write_record(&mut out, PARA_TEXT, level + 1, &text);
            write_record(&mut out, PARA_CHAR_SHAPE, level + 1, &shapes);
            write_record(&mut out, PARA_LINE_SEG, level + 1, &[0; 36]);
            if !tags.is_empty() {
                write_record(&mut out, PARA_RANGE_TAG, level + 1, &tags);
            }
            out.extend(&self.controls);
            out
        }
    }

    /// A table whose one cell holds these paragraphs
    fn table(level: u16, cell: &[Para]) -> Vec<u8> {
        let mut out = Vec::new();
        write_record(&mut out, CTRL_HEADER, level, b" lbt");
        write_record(
            &mut out,
            LIST_HEADER,
            level + 1,
            &[cell.len() as u8, 0, 0, 0],
        );
        for paragraph in cell {
            out.extend(paragraph.bytes(level + 1));
        }
        out
    }

    fn document(cell: &[Para]) -> Vec<u8> {
        let mut host = para("|", &[]).last();
        host.controls = table(1, cell);
        host.bytes(0)
    }

    struct Read {
        text: String,
        last: bool,
        controls: u32,
        shapes: Vec<(u32, u32)>,
        tags: Vec<(u32, u32, u32)>,
        has_lines: bool,
    }

    /// The paragraphs of the cell, and how many its list says there are
    fn cell_of(data: &[u8]) -> (Vec<Read>, u16) {
        let mut found: Vec<Read> = Vec::new();
        let mut count = 0;
        for record in parse_records_inner(data).unwrap() {
            let body = &data[record.body..record.end];
            let numbers: Vec<u32> = body
                .chunks_exact(4)
                .map(|four| u32::from_le_bytes(four.try_into().unwrap()))
                .collect();
            match (record.tag, record.level) {
                (LIST_HEADER, 2) => count = u16_at(body, 0).unwrap(),
                (PARA_HEADER, 2) => found.push(Read {
                    text: String::new(),
                    last: numbers[0] & LAST_IN_LIST != 0,
                    controls: numbers[1],
                    shapes: Vec::new(),
                    tags: Vec::new(),
                    has_lines: false,
                }),
                (PARA_TEXT, 3) => {
                    let units: Vec<u16> = body
                        .chunks_exact(2)
                        .map(|two| u16::from_le_bytes([two[0], two[1]]))
                        .collect();
                    let text = &units[..units.len() - 1];
                    found.last_mut().unwrap().text = String::from_utf16(text).unwrap();
                }
                (PARA_CHAR_SHAPE, 3) => {
                    found.last_mut().unwrap().shapes =
                        numbers.chunks(2).map(|run| (run[0], run[1])).collect();
                }
                (PARA_RANGE_TAG, 3) => {
                    found.last_mut().unwrap().tags = numbers
                        .chunks(3)
                        .map(|tag| (tag[0], tag[1], tag[2]))
                        .collect();
                }
                (PARA_LINE_SEG, 3) => found.last_mut().unwrap().has_lines = true,
                _ => {}
            }
        }
        (found, count)
    }

    fn now(cell: &[Para]) -> (Vec<Read>, u16) {
        cell_of(&section_now(&document(cell)).unwrap().unwrap())
    }

    const GONE: u32 = 0x1100_0001;
    const NEW: u32 = 0x1000_0002;

    #[test]
    fn leaves_a_section_without_changes_as_it_is() {
        let highlighted = [(0, 2, 0x0200_0000)];
        let cell = [para("one", &highlighted), para("two", &[]).last()];
        assert_eq!(section_now(&document(&cell)), Some(None));
        assert_eq!(section_now(b"no"), Some(None));
    }

    #[test]
    fn takes_deleted_text_out_and_keeps_the_shapes_and_tags_of_the_rest() {
        let tags = [(3, 8, GONE), (8, 11, NEW), (0, 10, 0x0200_0007)];
        let mut paragraph = para("ab cdefgnew", &tags).last();
        paragraph.shapes = &[(0, 0), (3, 7), (5, 0), (8, 4), (11, 0)];
        let (cell, _) = now(&[paragraph]);
        assert_eq!(cell[0].text, "ab new");
        assert!(cell[0].last && !cell[0].has_lines);
        assert_eq!(cell[0].shapes, [(0, 0), (3, 4), (6, 0)]);
        assert_eq!(cell[0].tags, [(0, 5, 0x0200_0007)]);
    }

    #[test]
    fn joins_the_paragraphs_whose_ends_were_deleted_and_counts_the_list_again() {
        let (cell, count) = now(&[
            para("one xx", &[(4, 7, GONE)]),
            para("yy", &[(0, 3, GONE)]),
            para("zz two", &[(0, 3, GONE)]),
            para("three", &[]).last(),
        ]);
        let texts: Vec<&str> = cell.iter().map(|read| read.text.as_str()).collect();
        assert_eq!((texts, count), (vec!["one two", "three"], 2));
        assert!(!cell[0].last && cell[1].last && cell[1].has_lines);

        let (cell, count) = now(&[para("a", &[(1, 2, GONE)]), para("b", &[]).last()]);
        assert_eq!(
            (cell[0].text.as_str(), cell[0].last, count),
            ("ab", true, 1)
        );
    }

    #[test]
    fn keeps_a_paragraph_that_lost_all_its_text() {
        let (cell, count) = now(&[para("gone", &[(0, 4, GONE)]), para("b", &[]).last()]);
        assert_eq!((cell[0].text.as_str(), count), ("", 2));
    }

    #[test]
    fn takes_a_table_out_with_its_place_in_the_text() {
        let inner = |text: &str| table(3, &[para(text, &[]).last()]);
        let mut paragraph = para("a|b|", &[(1, 9, GONE)]).last();
        paragraph.controls = [inner("first"), inner("second")].concat();
        let section = section_now(&document(&[paragraph])).unwrap().unwrap();
        let (cell, _) = cell_of(&section);
        assert_eq!(cell[0].controls, 1 << TABLE | 1 << PARA_END);
        let holds = |text: &str| {
            let bytes: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
            section.windows(bytes.len()).any(|window| window == bytes)
        };
        assert!(holds("second") && !holds("first"));
    }

    #[test]
    fn gives_up_on_half_a_field() {
        let field = |tags| {
            let mut paragraph = para("a{b}c", tags).last();
            write_record(&mut paragraph.controls, CTRL_HEADER, 3, b"klc%");
            section_now(&document(&[paragraph]))
        };
        assert_eq!(field(&[(1, 9, GONE)]), None);
        assert!(field(&[(1, 18, GONE)]).unwrap().is_some());
    }
}
