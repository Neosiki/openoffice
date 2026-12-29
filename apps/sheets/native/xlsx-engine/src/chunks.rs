//! Session-local worksheet cache: one file per sheet, holding one chunk of
//! rows after another. Each column of a chunk is a separately decodable block,
//! so a column scan never parses unrelated cell records.
//!
//! The file lives only while the workbook is open and nothing outside this
//! module reads it, so its layout may change with the code. A chunk is
//! - the number of columns and the length of the rows block (u32 each),
//! - the column and the length of each column block (u32 each),
//! - the rows block, then the column blocks.
//!
//! A row number is written as the distance to the one before it, other whole
//! numbers in as few bytes as they need, and a fraction with all its bits.
use super::*;

/// Where one chunk lies in its sheet's cache file.
#[derive(Clone, Debug)]
pub(crate) struct ChunkPlace {
    /// One handle serves the writer and every reader. A virus scanner looks at
    /// a changed file again each time it is opened, and this one keeps growing
    /// while the visible rows are read from it.
    file: Arc<Mutex<File>>,
    offset: u64,
    length: usize,
}

impl ChunkPlace {
    fn read(&self, part: std::ops::Range<usize>) -> Result<Vec<u8>, SidecarError> {
        let mut bytes = vec![0; part.len()];
        let mut file = locked(&self.file)?;
        file.seek(std::io::SeekFrom::Start(self.offset + part.start as u64))?;
        file.read_exact(&mut bytes)?;
        Ok(bytes)
    }
}

fn locked(file: &Mutex<File>) -> Result<std::sync::MutexGuard<'_, File>, SidecarError> {
    file.lock()
        .map_err(|_| SidecarError::Io("Worksheet cache lock was poisoned.".into()))
}

/// Collects a chunk column by column and appends it to the sheet's file.
pub(crate) struct ChunkWriter {
    path: PathBuf,
    file: Option<Arc<Mutex<File>>>,
    end: u64,
    rows: Vec<RowProperty>,
    /// In column order. A block stays, empty, for the chunks after it.
    columns: Vec<ColumnBlock>,
    /// The block of the last cell: the next cell is mostly one to its right.
    last: usize,
}

struct ColumnBlock {
    column: usize,
    row: usize,
    bytes: Vec<u8>,
}

impl ChunkWriter {
    pub(crate) fn new(path: PathBuf) -> Self {
        Self {
            path,
            file: None,
            end: 0,
            rows: Vec::new(),
            columns: Vec::new(),
            last: 0,
        }
    }

    /// The rows collected since the last chunk was written.
    pub(crate) fn rows(&self) -> &[RowProperty] {
        &self.rows
    }

    pub(crate) fn push_row(&mut self, row: RowProperty) {
        self.rows.push(row);
    }

    pub(crate) fn push_cell(&mut self, cell: &StoredCell<'_>) -> Result<(), SidecarError> {
        let right = self.last + 1;
        self.last = if self
            .columns
            .get(right)
            .is_some_and(|block| block.column == cell.column)
        {
            right
        } else {
            let found = self
                .columns
                .binary_search_by_key(&cell.column, |block| block.column);
            found.unwrap_or_else(|at| {
                let block = ColumnBlock {
                    column: cell.column,
                    row: 0,
                    bytes: Vec::new(),
                };
                self.columns.insert(at, block);
                at
            })
        };
        let block = &mut self.columns[self.last];
        put_distance(&mut block.bytes, block.row, cell.row);
        block.row = cell.row;
        put_cell(&mut block.bytes, cell)
    }

    /// Appends the chunk and starts the next; None when it holds nothing.
    pub(crate) fn finish(&mut self) -> Result<Option<ChunkPlace>, SidecarError> {
        let filled = || self.columns.iter().filter(|block| !block.bytes.is_empty());
        if self.rows.is_empty() && filled().next().is_none() {
            return Ok(None);
        }
        let too_large = |_| SidecarError::Io("Worksheet cache chunk is too large.".into());
        let mut rows = Vec::new();
        put_rows(&mut rows, &self.rows);
        let mut bytes = Vec::new();
        bytes.extend((filled().count() as u32).to_le_bytes());
        bytes.extend(u32::try_from(rows.len()).map_err(too_large)?.to_le_bytes());
        for block in filled() {
            let length = u32::try_from(block.bytes.len()).map_err(too_large)?;
            bytes.extend((block.column as u32).to_le_bytes());
            bytes.extend(length.to_le_bytes());
        }
        bytes.extend(rows);
        for block in filled() {
            bytes.extend_from_slice(&block.bytes);
        }

        let file = match &self.file {
            Some(file) => Arc::clone(file),
            None => {
                let mut options = File::options();
                options.read(true).write(true).create(true).truncate(true);
                let file = Arc::new(Mutex::new(options.open(&self.path)?));
                self.file.insert(file).clone()
            }
        };
        {
            // The readers share the handle, and with it the position.
            let mut file = locked(&file)?;
            file.seek(std::io::SeekFrom::Start(self.end))?;
            file.write_all(&bytes)?;
        }
        let place = ChunkPlace {
            file,
            offset: self.end,
            length: bytes.len(),
        };
        self.end += bytes.len() as u64;
        self.rows.clear();
        for block in &mut self.columns {
            block.row = 0;
            block.bytes.clear();
        }
        Ok(Some(place))
    }
}

/// A `CellRecord` on its way into the cache or out of it. The texts stay where
/// they are: in what the worksheet reader holds, or in the bytes read back.
#[derive(Debug)]
pub(crate) struct StoredCell<'a> {
    pub(crate) row: usize,
    pub(crate) column: usize,
    pub(crate) value: Option<StoredValue<'a>>,
    pub(crate) formula: Option<&'a str>,
    pub(crate) style_index: Option<usize>,
    pub(crate) array_ref: Option<&'a str>,
    pub(crate) rich: Option<StoredRuns<'a>>,
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum StoredRuns<'a> {
    Runs(&'a [RichRun]),
    /// As the cache holds them: few cells have any.
    Json(&'a [u8]),
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum StoredValue<'a> {
    String(&'a str),
    Number(f64),
    Boolean(bool),
}

impl StoredCell<'_> {
    /// Whether it has more than a value, a formula and a style.
    pub(crate) fn is_special(&self) -> bool {
        self.array_ref.is_some() || self.rich.is_some()
    }

    pub(crate) fn record(&self) -> Result<CellRecord, SidecarError> {
        Ok(CellRecord {
            row: self.row,
            column: self.column,
            value: self.value.map(|value| match value {
                StoredValue::String(text) => CellValue::String(text.into()),
                StoredValue::Number(number) => CellValue::Number(number),
                StoredValue::Boolean(flag) => CellValue::Boolean(flag),
            }),
            formula: self.formula.map(str::to_owned),
            array_ref: self.array_ref.map(str::to_owned),
            style_index: self.style_index,
            rich: match self.rich {
                Some(StoredRuns::Runs(runs)) => Some(runs.to_vec()),
                Some(StoredRuns::Json(json)) => Some(serde_json::from_slice(json)?),
                None => None,
            },
        })
    }
}

#[cfg(test)]
impl CellRecord {
    pub(crate) fn stored(&self) -> StoredCell<'_> {
        StoredCell {
            row: self.row,
            column: self.column,
            value: self.value.as_ref().map(|value| match value {
                CellValue::String(text) => StoredValue::String(text),
                CellValue::Number(number) => StoredValue::Number(*number),
                CellValue::Boolean(flag) => StoredValue::Boolean(*flag),
            }),
            formula: self.formula.as_deref(),
            style_index: self.style_index,
            array_ref: self.array_ref.as_deref(),
            rich: self.rich.as_deref().map(StoredRuns::Runs),
        }
    }
}

/// The columns of a chunk that were asked for, ready to be decoded.
pub(crate) struct StoredColumns {
    bytes: Vec<u8>,
    columns: Vec<(usize, std::ops::Range<usize>)>,
}

impl StoredColumns {
    /// Hands over the cells, a column after the other, each from its top.
    pub(crate) fn each(
        &self,
        mut take: impl FnMut(StoredCell<'_>) -> Result<(), SidecarError>,
    ) -> Result<(), SidecarError> {
        for (column, block) in &self.columns {
            let mut stored = Stored(&self.bytes[block.clone()]);
            let mut row = 0;
            while !stored.0.is_empty() {
                row = stored.distance(row)?;
                take(stored.cell(row, *column)?)?;
            }
        }
        Ok(())
    }
}

pub(crate) fn read_chunk(
    place: &ChunkPlace,
    columns: std::ops::RangeInclusive<usize>,
    with_rows: bool,
) -> Result<ChunkData, SidecarError> {
    let (rows, columns) = read_columns(place, columns, with_rows)?;
    let mut cells = Vec::new();
    columns.each(|cell| {
        cells.push(cell.record()?);
        Ok(())
    })?;
    if columns.columns.len() > 1 {
        cells.sort_by_key(|cell| (cell.row, cell.column));
    }
    Ok(ChunkData { cells, rows })
}

/// The chunk's rows, and the cells of these columns.
pub(crate) fn read_columns(
    place: &ChunkPlace,
    columns: std::ops::RangeInclusive<usize>,
    with_rows: bool,
) -> Result<(Vec<RowProperty>, StoredColumns), SidecarError> {
    /// Enough for the directory of a sheet of 500 columns.
    const HEAD: usize = 4096;
    let whole = *columns.start() == 0 && *columns.end() == usize::MAX;
    let mut head = place.read(
        0..if whole {
            place.length
        } else {
            place.length.min(HEAD)
        },
    )?;
    let number = |bytes: &[u8], at: usize| {
        bytes
            .get(at..at + 4)
            .map(|bytes| u32::from_le_bytes(bytes.try_into().unwrap()) as usize)
            .ok_or_else(damaged)
    };
    let count = number(&head, 0)?;
    let rows_length = number(&head, 4)?;
    let rows_start = 8 + count * 8;
    if rows_start > head.len() {
        head = place.read(0..rows_start)?;
    }
    let mut start = rows_start + rows_length;
    let mut wanted = Vec::new();
    for index in 0..count {
        let end = start + number(&head, 12 + index * 8)?;
        let column = number(&head, 8 + index * 8)?;
        if columns.contains(&column) {
            wanted.push((column, start..end));
        }
        start = end;
    }
    let part = |part: std::ops::Range<usize>| match head.get(part.clone()) {
        Some(bytes) => Ok(bytes.to_vec()),
        None => place.read(part),
    };
    let rows = if with_rows {
        read_rows(&part(rows_start..rows_start + rows_length)?)?
    } else {
        Vec::new()
    };
    if whole {
        let columns = StoredColumns {
            bytes: head,
            columns: wanted,
        };
        return Ok((rows, columns));
    }
    // The blocks asked for lie side by side.
    let span = match (wanted.first(), wanted.last()) {
        (Some((_, first)), Some((_, last))) => first.start..last.end,
        _ => 0..0,
    };
    for (_, block) in &mut wanted {
        *block = block.start - span.start..block.end - span.start;
    }
    let columns = StoredColumns {
        bytes: part(span)?,
        columns: wanted,
    };
    Ok((rows, columns))
}

const NO_VALUE: u8 = 0;
const TEXT: u8 = 1;
const WHOLE_NUMBER: u8 = 2;
const NUMBER: u8 = 3;
const FALSE: u8 = 4;
const TRUE: u8 = 5;
const VALUE: u8 = 7;
const HAS_STYLE: u8 = 1 << 3;
const HAS_FORMULA: u8 = 1 << 4;
const HAS_ARRAY: u8 = 1 << 5;
const HAS_RICH: u8 = 1 << 6;

/// Whole numbers up to here are exact as an f64.
const EXACT: f64 = 9_007_199_254_740_992.0;

fn put_cell(bytes: &mut Vec<u8>, cell: &StoredCell<'_>) -> Result<(), SidecarError> {
    let value = match cell.value {
        None => NO_VALUE,
        Some(StoredValue::String(_)) => TEXT,
        // Rust reads "inf" and "NaN" as numbers; the answers are JSON, which
        // has none.
        Some(StoredValue::Number(number)) if !number.is_finite() => NO_VALUE,
        Some(StoredValue::Number(number))
            if number.fract() == 0.0
                && number.abs() < EXACT
                && !(number == 0.0 && number.is_sign_negative()) =>
        {
            WHOLE_NUMBER
        }
        Some(StoredValue::Number(_)) => NUMBER,
        Some(StoredValue::Boolean(false)) => FALSE,
        Some(StoredValue::Boolean(true)) => TRUE,
    };
    let flag = |set: bool, flag: u8| if set { flag } else { 0 };
    bytes.push(
        value
            | flag(cell.style_index.is_some(), HAS_STYLE)
            | flag(cell.formula.is_some(), HAS_FORMULA)
            | flag(cell.array_ref.is_some(), HAS_ARRAY)
            | flag(cell.rich.is_some(), HAS_RICH),
    );
    if let Some(style) = cell.style_index {
        put_length(bytes, style);
    }
    match cell.value {
        Some(StoredValue::String(text)) => put_bytes(bytes, text.as_bytes()),
        Some(StoredValue::Number(number)) if value == WHOLE_NUMBER => {
            put_signed(bytes, number as i64);
        }
        Some(StoredValue::Number(number)) if value == NUMBER => {
            bytes.extend(number.to_le_bytes());
        }
        _ => {}
    }
    for text in [cell.formula, cell.array_ref].into_iter().flatten() {
        put_bytes(bytes, text.as_bytes());
    }
    match cell.rich {
        Some(StoredRuns::Runs(runs)) => put_bytes(bytes, &serde_json::to_vec(runs)?),
        Some(StoredRuns::Json(json)) => put_bytes(bytes, json),
        None => {}
    }
    Ok(())
}

const HAS_HEIGHT: u8 = 1;
const CUSTOM_HEIGHT: u8 = 1 << 1;
const HIDDEN: u8 = 1 << 2;
const HAS_LEVEL: u8 = 1 << 3;
const COLLAPSED: u8 = 1 << 4;
const HAS_ROW_STYLE: u8 = 1 << 5;

fn put_rows(bytes: &mut Vec<u8>, rows: &[RowProperty]) {
    let mut before = 0;
    for row in rows {
        put_distance(bytes, before, row.row);
        before = row.row;
        let height = row.height.filter(|height| height.is_finite());
        let flag = |set: bool, flag: u8| if set { flag } else { 0 };
        bytes.push(
            flag(height.is_some(), HAS_HEIGHT)
                | flag(row.custom_height, CUSTOM_HEIGHT)
                | flag(row.hidden, HIDDEN)
                | flag(row.outline_level.is_some(), HAS_LEVEL)
                | flag(row.collapsed, COLLAPSED)
                | flag(row.style_index.is_some(), HAS_ROW_STYLE),
        );
        bytes.extend(height.into_iter().flat_map(f64::to_le_bytes));
        bytes.extend(row.outline_level);
        if let Some(style) = row.style_index {
            put_length(bytes, style);
        }
    }
}

fn read_rows(bytes: &[u8]) -> Result<Vec<RowProperty>, SidecarError> {
    let mut stored = Stored(bytes);
    let mut rows = Vec::new();
    let mut row = 0;
    while !stored.0.is_empty() {
        row = stored.distance(row)?;
        let flags = stored.byte()?;
        let has = |flag: u8| flags & flag != 0;
        rows.push(RowProperty {
            row,
            height: has(HAS_HEIGHT).then(|| stored.number()).transpose()?,
            custom_height: has(CUSTOM_HEIGHT),
            hidden: has(HIDDEN),
            outline_level: has(HAS_LEVEL).then(|| stored.byte()).transpose()?,
            collapsed: has(COLLAPSED),
            style_index: has(HAS_ROW_STYLE).then(|| stored.length()).transpose()?,
        });
    }
    Ok(rows)
}

/// Seven bits to a byte, the low ones first.
fn put_length(bytes: &mut Vec<u8>, length: usize) {
    put_bits(bytes, length as u64);
}

fn put_bits(bytes: &mut Vec<u8>, mut bits: u64) {
    while bits >= 0x80 {
        bytes.push(bits as u8 | 0x80);
        bits >>= 7;
    }
    bytes.push(bits as u8);
}

/// The sign goes to the lowest bit, so that a small negative stays short.
fn put_signed(bytes: &mut Vec<u8>, number: i64) {
    put_bits(bytes, ((number << 1) ^ (number >> 63)) as u64);
}

fn put_distance(bytes: &mut Vec<u8>, from: usize, to: usize) {
    put_signed(bytes, to as i64 - from as i64);
}

fn put_bytes(bytes: &mut Vec<u8>, content: &[u8]) {
    put_length(bytes, content.len());
    bytes.extend_from_slice(content);
}

fn damaged() -> SidecarError {
    SidecarError::Io("Worksheet cache is damaged.".into())
}

/// What is left to decode.
struct Stored<'a>(&'a [u8]);

impl<'a> Stored<'a> {
    fn take(&mut self, length: usize) -> Result<&'a [u8], SidecarError> {
        let (taken, rest) = self.0.split_at_checked(length).ok_or_else(damaged)?;
        self.0 = rest;
        Ok(taken)
    }

    fn byte(&mut self) -> Result<u8, SidecarError> {
        let (byte, rest) = self.0.split_first().ok_or_else(damaged)?;
        self.0 = rest;
        Ok(*byte)
    }

    fn bits(&mut self) -> Result<u64, SidecarError> {
        let mut bits = 0;
        for shift in (0..64).step_by(7) {
            let byte = self.byte()?;
            bits |= u64::from(byte & 0x7f) << shift;
            if byte < 0x80 {
                return Ok(bits);
            }
        }
        Err(damaged())
    }

    fn signed(&mut self) -> Result<i64, SidecarError> {
        let bits = self.bits()?;
        Ok((bits >> 1) as i64 ^ -((bits & 1) as i64))
    }

    fn length(&mut self) -> Result<usize, SidecarError> {
        usize::try_from(self.bits()?).map_err(|_| damaged())
    }

    fn distance(&mut self, from: usize) -> Result<usize, SidecarError> {
        let to = (from as i64).checked_add(self.signed()?);
        usize::try_from(to.ok_or_else(damaged)?).map_err(|_| damaged())
    }

    fn number(&mut self) -> Result<f64, SidecarError> {
        let bytes = self.take(8)?.try_into().map_err(|_| damaged())?;
        Ok(f64::from_le_bytes(bytes))
    }

    fn bytes(&mut self) -> Result<&'a [u8], SidecarError> {
        let length = self.length()?;
        self.take(length)
    }

    fn text(&mut self) -> Result<&'a str, SidecarError> {
        std::str::from_utf8(self.bytes()?).map_err(|_| damaged())
    }

    fn cell(&mut self, row: usize, column: usize) -> Result<StoredCell<'a>, SidecarError> {
        let flags = self.byte()?;
        let has = |flag: u8| flags & flag != 0;
        let style_index = has(HAS_STYLE).then(|| self.length()).transpose()?;
        let value = match flags & VALUE {
            NO_VALUE => None,
            TEXT => Some(StoredValue::String(self.text()?)),
            WHOLE_NUMBER => Some(StoredValue::Number(self.signed()? as f64)),
            NUMBER => Some(StoredValue::Number(self.number()?)),
            FALSE => Some(StoredValue::Boolean(false)),
            TRUE => Some(StoredValue::Boolean(true)),
            _ => return Err(damaged()),
        };
        Ok(StoredCell {
            row,
            column,
            value,
            formula: has(HAS_FORMULA).then(|| self.text()).transpose()?,
            style_index,
            array_ref: has(HAS_ARRAY).then(|| self.text()).transpose()?,
            rich: match has(HAS_RICH) {
                true => Some(StoredRuns::Json(self.bytes()?)),
                false => None,
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cell(row: usize, column: usize, value: Option<CellValue>) -> CellRecord {
        CellRecord {
            row,
            column,
            value,
            formula: None,
            array_ref: None,
            style_index: None,
            rich: None,
        }
    }

    fn number(number: f64) -> Option<CellValue> {
        Some(CellValue::Number(number))
    }

    fn text(text: &str) -> Option<CellValue> {
        Some(CellValue::String(text.into()))
    }

    /// Everything a cell or a row can carry, so that a field left out shows.
    fn contents(chunk: &ChunkData) -> String {
        format!("{:?}\n{:?}", chunk.cells, chunk.rows)
    }

    fn writer(directory: &tempfile::TempDir) -> ChunkWriter {
        ChunkWriter::new(directory.path().join("sheet.bin"))
    }

    #[test]
    fn a_chunk_reads_back_as_it_was_written() {
        let directory = tempfile::tempdir().unwrap();
        let mut writer = writer(&directory);
        let plain = |row, height| RowProperty {
            row,
            height,
            custom_height: false,
            hidden: false,
            outline_level: None,
            collapsed: false,
            style_index: None,
        };
        let rows = vec![
            plain(700_000, Some(15.75)),
            RowProperty {
                custom_height: true,
                hidden: true,
                outline_level: Some(7),
                collapsed: true,
                style_index: Some(300),
                ..plain(700_001, None)
            },
        ];
        let cells = vec![
            cell(700_000, 0, text("서울 ")),
            cell(700_000, 1, number(-1.0)),
            cell(700_000, 2, number(0.1 + 0.2)),
            cell(700_000, 16_383, number(-0.0)),
            cell(700_001, 0, text("")),
            cell(700_001, 1, number(9_007_199_254_740_991.0)),
            cell(700_001, 2, number(1e300)),
            CellRecord {
                formula: Some("=SUM(A1:A3)".into()),
                array_ref: Some("C5:C9".into()),
                style_index: Some(70_000),
                rich: Some(vec![RichRun {
                    text: "굵게".into(),
                    bold: true,
                    size: Some(10.5),
                    ..RichRun::default()
                }]),
                ..cell(700_002, 2, Some(CellValue::Boolean(true)))
            },
            cell(700_003, 0, Some(CellValue::Boolean(false))),
            CellRecord {
                style_index: Some(0),
                ..cell(700_003, 1, None)
            },
        ];
        for cell in &cells {
            writer.push_cell(&cell.stored()).unwrap();
        }
        for row in &rows {
            writer.push_row(*row);
        }
        let place = writer.finish().unwrap().unwrap();
        let read = read_chunk(&place, 0..=usize::MAX, true).unwrap();
        assert_eq!(contents(&read), contents(&ChunkData { cells, rows }));
    }

    #[test]
    fn a_number_json_cannot_hold_is_no_value() {
        let directory = tempfile::tempdir().unwrap();
        let mut writer = writer(&directory);
        for (row, value) in [f64::NAN, f64::INFINITY].into_iter().enumerate() {
            writer
                .push_cell(&cell(row, 0, number(value)).stored())
                .unwrap();
        }
        let place = writer.finish().unwrap().unwrap();
        let read = read_chunk(&place, 0..=usize::MAX, false).unwrap();
        assert!(read.cells.iter().all(|cell| cell.value.is_none()));
    }

    #[test]
    fn chunks_follow_each_other_and_an_empty_one_takes_no_place() {
        let directory = tempfile::tempdir().unwrap();
        let mut writer = writer(&directory);
        assert!(writer.finish().unwrap().is_none());
        assert!(!directory.path().join("sheet.bin").exists());
        writer.push_cell(&cell(1, 5, number(1.0)).stored()).unwrap();
        let first = writer.finish().unwrap().unwrap();
        writer
            .push_cell(&cell(300, 2, number(2.0)).stored())
            .unwrap();
        let second = writer.finish().unwrap().unwrap();
        // The first is read after the second was written over the same handle.
        for (place, address, value) in [(&first, (1, 5), 1.0), (&second, (300, 2), 2.0)] {
            let cells = read_chunk(place, 0..=usize::MAX, true).unwrap().cells;
            assert_eq!(cells.len(), 1);
            assert_eq!((cells[0].row, cells[0].column), address);
            assert!(matches!(cells[0].value, Some(CellValue::Number(number)) if number == value));
        }
        writer
            .push_cell(&cell(600, 0, number(3.0)).stored())
            .unwrap();
        let third = writer.finish().unwrap().unwrap();
        assert_eq!(third.offset, second.offset + second.length as u64);
    }

    #[test]
    fn a_column_range_reads_only_those_columns_of_a_wide_sheet() {
        let directory = tempfile::tempdir().unwrap();
        let mut writer = writer(&directory);
        // The directory of so many columns is longer than the first read.
        for row in 0..2 {
            for column in 0..3_000 {
                let value = number((row * 10_000 + column) as f64);
                writer
                    .push_cell(&cell(row, column, value).stored())
                    .unwrap();
            }
        }
        let place = writer.finish().unwrap().unwrap();
        let addresses = |columns| {
            let chunk = read_chunk(&place, columns, true).unwrap();
            let cells = chunk.cells.iter();
            cells
                .map(|cell| (cell.row, cell.column))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            addresses(2_998..=2_999),
            [(0, 2_998), (0, 2_999), (1, 2_998), (1, 2_999)]
        );
        assert_eq!(addresses(7..=7), [(0, 7), (1, 7)]);
        assert_eq!(addresses(5_000..=6_000), []);
        assert_eq!(addresses(0..=usize::MAX).len(), 6_000);
    }

    #[test]
    fn damaged_bytes_are_an_error() {
        let directory = tempfile::tempdir().unwrap();
        let mut writer = writer(&directory);
        writer.push_cell(&cell(0, 0, text("abc")).stored()).unwrap();
        let place = writer.finish().unwrap().unwrap();
        let mut file = locked(&place.file).unwrap();
        // The text claims to be longer than its column.
        let length_at = place.length - 4;
        file.seek(std::io::SeekFrom::Start(length_at as u64))
            .unwrap();
        file.write_all(&[100]).unwrap();
        drop(file);
        assert!(read_chunk(&place, 0..=usize::MAX, true).is_err());
    }
}
