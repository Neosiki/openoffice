//! The cells of a large sheet are nearly all written in one of a few shapes:
//! `<c r="B7" s="2" t="s"><v>15</v></c>`, the same with a formula before the
//! value, and `<c r="B7" s="2"/>`. Taking those straight from the input costs a
//! fraction of the five events the XML reader makes of one.
//!
//! Whatever is written in another way (an attribute or a child not listed
//! here, a reference in a text, other spacing), and a cell the end of the
//! buffer cuts off, is left to the XML reader, which goes on from the same
//! place. The caller looks for a plain cell only right after a tag: after a
//! text the XML reader already stands inside the markup.
use quick_xml::Reader;
use std::io::BufRead;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct PlainCell<'a> {
    pub(crate) address: Option<&'a str>,
    pub(crate) style: Option<&'a str>,
    pub(crate) kind: Option<&'a str>,
    pub(crate) formula: Option<&'a str>,
    pub(crate) value: Option<&'a str>,
}

/// Takes the plain cells that come next, as many as the buffer holds.
pub(crate) fn take_plain_cells<R: BufRead, E: From<std::io::Error>>(
    reader: &mut Reader<R>,
    mut take: impl FnMut(PlainCell<'_>) -> Result<(), E>,
) -> Result<(), E> {
    let mut input = reader.stream();
    let bytes = input.fill_buf()?;
    let mut taken = 0;
    let mut result = Ok(());
    while let Some((cell, length)) = plain_cell(&bytes[taken..]) {
        taken += length;
        result = take(cell);
        if result.is_err() {
            break;
        }
    }
    input.consume(taken);
    result
}

/// The plain cell at the start of `bytes`, and its length.
fn plain_cell(bytes: &[u8]) -> Option<(PlainCell<'_>, usize)> {
    let mut cell = PlainCell::default();
    let mut rest = bytes.strip_prefix(b"<c")?;
    loop {
        match rest {
            [b' ', name @ (b'r' | b's' | b't'), b'=', b'"', tail @ ..] => {
                let (value, tail) = until(tail, b'"')?;
                let slot = match name {
                    b'r' => &mut cell.address,
                    b's' => &mut cell.style,
                    _ => &mut cell.kind,
                };
                if slot.replace(value).is_some() {
                    return None;
                }
                rest = &tail[1..];
            }
            [b'/', b'>', tail @ ..] => return Some((cell, bytes.len() - tail.len())),
            [b'>', tail @ ..] => {
                rest = tail;
                break;
            }
            _ => return None,
        }
    }
    if let Some(tail) = rest.strip_prefix(b"<f>") {
        let (formula, tail) = until(tail, b'<')?;
        cell.formula = Some(formula);
        rest = tail.strip_prefix(b"</f>")?;
    }
    if let Some(tail) = rest.strip_prefix(b"<v>") {
        let (value, tail) = until(tail, b'<')?;
        cell.value = Some(value);
        rest = tail.strip_prefix(b"</v>")?;
    }
    let rest = rest.strip_prefix(b"</c>")?;
    Some((cell, bytes.len() - rest.len()))
}

/// The text before `end` and what follows it, `end` included. None when the
/// text is not simply its bytes: XML turns a carriage return into a line feed,
/// and white space in an attribute into blanks.
fn until(bytes: &[u8], end: u8) -> Option<(&str, &[u8])> {
    let special = |byte: u8| byte == end || matches!(byte, b'&' | b'<' | b'\r');
    let length = bytes.iter().position(|byte| special(*byte))?;
    if bytes[length] != end {
        return None;
    }
    let (text, rest) = bytes.split_at(length);
    if end == b'"' && text.iter().any(|byte| matches!(byte, b'\n' | b'\t')) {
        return None;
    }
    Some((std::str::from_utf8(text).ok()?, rest))
}

#[cfg(test)]
mod tests {
    use super::*;
    use quick_xml::events::Event;

    fn plain(xml: &str) -> Option<(PlainCell<'_>, usize)> {
        plain_cell(xml.as_bytes())
    }

    #[test]
    fn reads_the_shapes_most_cells_have() {
        let next = "<c r=\"C7\">";
        for (xml, expected) in [
            (
                r#"<c r="B7" s="2" t="s"><v>15</v></c>"#,
                PlainCell {
                    address: Some("B7"),
                    style: Some("2"),
                    kind: Some("s"),
                    value: Some("15"),
                    ..PlainCell::default()
                },
            ),
            (
                r#"<c t="str" r="B7"><f>SUM(A1:A3)</f><v>서울 강남</v></c>"#,
                PlainCell {
                    address: Some("B7"),
                    kind: Some("str"),
                    formula: Some("SUM(A1:A3)"),
                    value: Some("서울 강남"),
                    ..PlainCell::default()
                },
            ),
            (
                r#"<c r="B7" s="2"/>"#,
                PlainCell {
                    address: Some("B7"),
                    style: Some("2"),
                    ..PlainCell::default()
                },
            ),
            (
                "<c><v></v></c>",
                PlainCell {
                    value: Some(""),
                    ..PlainCell::default()
                },
            ),
            ("<c></c>", PlainCell::default()),
        ] {
            let followed = format!("{xml}{next}");
            assert_eq!(plain(&followed), Some((expected, xml.len())), "{xml}");
        }
    }

    #[test]
    fn leaves_everything_else_to_the_xml_reader() {
        for xml in [
            r#"<cols><col min="1"/></cols>"#,
            r#"<x:c r="B7"><x:v>1</x:v></x:c>"#,
            r#"<c r='B7'><v>1</v></c>"#,
            r#"<c  r="B7"><v>1</v></c>"#,
            r#"<c r="B7" cm="1"><v>1</v></c>"#,
            r#"<c r="B7" r="B8"><v>1</v></c>"#,
            r#"<c r="B&#55;"><v>1</v></c>"#,
            r#"<c r="B7" t="str"><v>a &amp; b</v></c>"#,
            "<c r=\"B7\" t=\"str\"><v>a\r\nb</v></c>",
            "<c r=\"B7\n\"><v>1</v></c>",
            r#"<c r="B7"><f t="shared" si="0"/><v>1</v></c>"#,
            r#"<c r="B7"><v xml:space="preserve">1</v></c>"#,
            r#"<c r="B7"><v>1</v><f>A1</f></c>"#,
            r#"<c r="B7"><v><![CDATA[1]]></v></c>"#,
            r#"<c r="B7" t="inlineStr"><is><t>a</t></is></c>"#,
            r#"<c r="B7"><!-- note --><v>1</v></c>"#,
            r#"<c r="B7"><v>1</v></c >"#,
        ] {
            assert_eq!(plain(xml), None, "{xml}");
        }
        // A cell the buffer ends in, wherever that is.
        let whole = r#"<c r="B7" s="2" t="s"><f>A1</f><v>15</v></c>"#;
        for length in 0..whole.len() {
            assert_eq!(plain(&whole[..length]), None, "{}", &whole[..length]);
        }
    }

    /// The addresses and values of the cells, those taken as plain apart.
    fn addresses(xml: &str, buffer: usize) -> (Vec<String>, usize) {
        let input = std::io::BufReader::with_capacity(buffer, xml.as_bytes());
        let mut reader = Reader::from_reader(input);
        let mut buffer = Vec::new();
        let mut seen = Vec::new();
        let mut plain = 0;
        let mut after_tag = false;
        loop {
            if after_tag {
                take_plain_cells(&mut reader, |cell| {
                    plain += 1;
                    seen.push(cell.address.unwrap().to_owned());
                    Ok::<_, std::io::Error>(())
                })
                .unwrap();
            }
            match reader.read_event_into(&mut buffer).unwrap() {
                Event::Start(element) | Event::Empty(element) => {
                    after_tag = true;
                    if element.local_name().as_ref() == "c" {
                        let address = element.try_get_attribute("r").unwrap().unwrap();
                        seen.push(address.value.into_owned());
                    }
                }
                Event::End(_) => after_tag = true,
                Event::Eof => return (seen, plain),
                _ => after_tag = false,
            }
            buffer.clear();
        }
    }

    #[test]
    fn the_xml_reader_goes_on_after_the_plain_cells() {
        let mut xml = String::from("<sheetData>");
        let mut expected = Vec::new();
        for row in 1..=40 {
            xml.push_str(&format!("<row r=\"{row}\">\n "));
            for (column, cell) in [
                ("A", "<v>1</v>"),
                ("B", "<v>2</v>"),
                ("C", "<is><t>c</t></is>"),
                ("D", "<f>A1</f><v>4</v>"),
            ] {
                xml.push_str(&format!("<c r=\"{column}{row}\">{cell}</c>"));
                expected.push(format!("{column}{row}"));
            }
            xml.push_str("</row>");
        }
        xml.push_str("</sheetData>");
        // Whatever the buffer cuts, no cell is lost or read twice.
        for buffer in [16, 61, 100, 257, 8_192] {
            let (seen, plain) = addresses(&xml, buffer);
            assert_eq!(seen, expected, "{buffer}");
            // Only `B` and `D` follow a tag: `A` comes after a line break.
            assert!(buffer < 8_192 || plain == 80, "{plain}");
        }
    }
}
