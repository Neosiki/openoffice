//! A band of rows, column by column, for loading a whole sheet into the grid.
//! `read_range` spells out the row, the column and the field names of every
//! cell, and for a sheet of millions of cells that text costs far more than
//! the values. This is the same answer with the plain cells in columns: a
//! text is written once, a style once for each stretch of cells that share it,
//! a row's properties once for each stretch of equal rows. What holds for the
//! whole sheet (rules, filters, print settings) stays with `read_range`.
use super::*;
use crate::chunks::{ChunkPlace, StoredCell, StoredValue};
use crate::shared_formulas::translate_shared_formula;
use serde::Serializer;

/// Cells of the band's box, filled or not. Bounds one answer to a few MB.
const MAX_BLOCK_CELLS: usize = 400_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockRequest {
    pub session_id: String,
    sheet_id: String,
    start_row: usize,
    end_row: usize,
    /// Only the merges and the links, for any number of rows: they are
    /// complete once the sheet is indexed, after its first bands were read.
    #[serde(default)]
    marks_only: bool,
}

/// A whole number is written without the `.0` that serde gives a float.
#[derive(Clone, Copy, Debug, PartialEq)]
struct BlockNumber(f64);

impl Serialize for BlockNumber {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        const EXACT: f64 = 9_007_199_254_740_992.0;
        if self.0.fract() == 0.0 && self.0.abs() < EXACT {
            serializer.serialize_i64(self.0 as i64)
        } else {
            serializer.serialize_f64(self.0)
        }
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct BlockColumn {
    column: usize,
    /// First row and length of each unbroken stretch of cells.
    runs: Vec<usize>,
    /// One letter per cell: `n` a number, `s` a text, `b` a boolean, `e` no value.
    kinds: String,
    /// Per cell: the number, the text's index in `strings`, 1 or 0 for a boolean.
    values: Vec<BlockNumber>,
    /// Length of each stretch of cells with one style, and that style's index
    /// plus one (0 for a cell without a style).
    styles: Vec<usize>,
    /// First row, length and first text of each stretch of formulas that read
    /// alike: the text of a later row is the first one filled down to it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    formulas: Vec<(usize, usize, String)>,
}

impl BlockColumn {
    fn next_row(&self) -> Option<usize> {
        match self.runs[..] {
            [.., start, length] => Some(start + length),
            _ => None,
        }
    }

    fn push(&mut self, cell: &StoredCell<'_>, strings: &mut TextTable) {
        if self.next_row() == Some(cell.row) {
            *self.runs.last_mut().unwrap() += 1;
        } else {
            self.runs.extend([cell.row, 1]);
        }
        let (kind, value) = match cell.value {
            Some(StoredValue::Number(number)) => ('n', number),
            Some(StoredValue::String(text)) => ('s', strings.index(text) as f64),
            Some(StoredValue::Boolean(flag)) => ('b', f64::from(u8::from(flag))),
            None => ('e', 0.0),
        };
        self.kinds.push(kind);
        self.values.push(BlockNumber(value));
        let style = cell.style_index.map_or(0, |index| index + 1);
        match self.styles[..] {
            [.., _, last] if last == style => {
                let at = self.styles.len() - 2;
                self.styles[at] += 1;
            }
            _ => self.styles.extend([1, style]),
        }
        if let Some(formula) = cell.formula {
            if let Some((row, count, text)) = self.formulas.last_mut()
                && *row + *count == cell.row
                && translate_shared_formula(text, *count as i64, 0).as_deref() == Some(formula)
            {
                *count += 1;
            } else {
                self.formulas.push((cell.row, 1, formula.to_owned()));
            }
        }
    }
}

#[derive(Default)]
struct TextTable {
    texts: Vec<String>,
    indexes: HashMap<String, usize>,
}

impl TextTable {
    fn index(&mut self, text: &str) -> usize {
        if let Some(index) = self.indexes.get(text) {
            return *index;
        }
        let index = self.texts.len();
        self.texts.push(text.to_owned());
        self.indexes.insert(text.to_owned(), index);
        index
    }
}

/// `count` rows from `row` on, all with these properties.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RowRun {
    #[serde(flatten)]
    properties: RowProperty,
    count: usize,
}

fn row_runs(rows: Vec<RowProperty>) -> Vec<RowRun> {
    let mut runs: Vec<RowRun> = Vec::new();
    for properties in rows {
        if let Some(run) = runs.last_mut() {
            let next = RowProperty {
                row: run.properties.row + run.count,
                ..run.properties
            };
            if next == properties {
                run.count += 1;
                continue;
            }
        }
        runs.push(RowRun {
            properties,
            count: 1,
        });
    }
    runs
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockResult {
    strings: Vec<String>,
    columns: Vec<BlockColumn>,
    /// The cells a column cannot hold: rich text and array formulas.
    cells: Vec<CellRecord>,
    rows: Vec<RowRun>,
    merges: Vec<MergedRange>,
    hyperlinks: Vec<HyperlinkRecord>,
    indexed_through_row: Option<usize>,
    indexing_complete: bool,
}

/// A block read, ready to run beside the request loop: decoding and writing a
/// hundred thousand cells there would hold up the reads of the visible window.
pub struct BlockReader {
    chunks: Vec<ChunkPlace>,
    start_row: usize,
    end_row: usize,
    cancelled: Arc<AtomicBool>,
    /// The part of the answer the session already holds.
    result: BlockResult,
}

impl BlockReader {
    pub fn read(self) -> Result<BlockResult, SidecarError> {
        let Self {
            chunks,
            start_row,
            end_row,
            cancelled,
            mut result,
        } = self;
        let wanted = start_row..=end_row;
        let mut strings = TextTable::default();
        let mut columns = std::collections::BTreeMap::<usize, BlockColumn>::new();
        let mut rows = Vec::new();
        for place in chunks {
            if cancelled.load(Ordering::Acquire) {
                return Err(SidecarError::cancelled());
            }
            let (chunk_rows, chunk_columns) = chunks::read_columns(&place, 0..=usize::MAX, true)?;
            rows.extend(
                chunk_rows
                    .into_iter()
                    .filter(|row| wanted.contains(&row.row)),
            );
            chunk_columns.each(|cell| {
                if !wanted.contains(&cell.row) {
                    return Ok(());
                }
                if cell.is_special() {
                    result.cells.push(cell.record()?);
                    return Ok(());
                }
                columns
                    .entry(cell.column)
                    .or_insert_with(|| BlockColumn {
                        column: cell.column,
                        ..BlockColumn::default()
                    })
                    .push(&cell, &mut strings);
                Ok(())
            })?;
        }
        result.strings = strings.texts;
        result.columns = columns.into_values().collect();
        result.rows = row_runs(rows);
        Ok(result)
    }
}

impl WorkbookSessions {
    /// Checks the request and gathers what the read needs. The answer holds
    /// what is indexed by now; the caller asks again for rows still missing.
    pub fn block_reader(&mut self, request: &BlockRequest) -> Result<BlockReader, SidecarError> {
        let session = self.block_session(&request.session_id)?;
        let sheet_index = session
            .sheets
            .iter()
            .position(|sheet| sheet.id == request.sheet_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown worksheet.".into()))?;
        let sheet = &session.sheets[sheet_index];
        if request.start_row > request.end_row || request.end_row >= sheet.row_count {
            return Err(SidecarError::InvalidRequest(
                "Block is outside the worksheet.".into(),
            ));
        }
        let rows = request.end_row - request.start_row + 1;
        // A sheet wider than the limit is still read, one row at a time.
        if !request.marks_only
            && rows > 1
            && rows.saturating_mul(sheet.column_count) > MAX_BLOCK_CELLS
        {
            return Err(SidecarError::InvalidRequest(format!(
                "Block exceeds the {MAX_BLOCK_CELLS} cell response limit."
            )));
        }
        session.ensure_parser(sheet_index)?;
        let (lock, _) = &*session.runtimes[sheet_index].state;
        let index = lock
            .lock()
            .map_err(|_| SidecarError::Io("Worksheet index lock was poisoned.".into()))?;
        if let Some(error) = &index.error {
            return Err(SidecarError::Workbook(error.clone()));
        }
        let chunks = match index.indexed_through_row {
            Some(row) if !request.marks_only && row >= request.start_row => {
                let last = row.min(request.end_row) / CHUNK_ROW_COUNT;
                (request.start_row / CHUNK_ROW_COUNT..=last)
                    .filter_map(|chunk| index.chunks.get(&chunk).cloned())
                    .collect()
            }
            _ => Vec::new(),
        };
        let wanted = request.start_row..=request.end_row;
        Ok(BlockReader {
            chunks,
            start_row: request.start_row,
            end_row: request.end_row,
            cancelled: Arc::clone(&session.cancelled),
            result: BlockResult {
                merges: index
                    .merges
                    .iter()
                    .filter(|merge| {
                        merge.start_row <= request.end_row && merge.end_row >= request.start_row
                    })
                    .copied()
                    .collect(),
                hyperlinks: index
                    .hyperlinks
                    .iter()
                    .filter(|link| wanted.contains(&link.row))
                    .cloned()
                    .collect(),
                indexed_through_row: index.indexed_through_row,
                indexing_complete: index.complete,
                ..BlockResult::default()
            },
        })
    }

    /// Keeps the thread a block is read on, so that closing the session waits
    /// for it before the cached chunks are deleted.
    pub fn track_block_reader(&mut self, session_id: &str, handle: JoinHandle<()>) {
        if let Ok(session) = self.block_session(session_id) {
            session.block_readers.retain(|reader| !reader.is_finished());
            session.block_readers.push(handle);
        }
    }

    fn block_session(&mut self, session_id: &str) -> Result<&mut WorkbookSession, SidecarError> {
        self.sessions
            .get_mut(session_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))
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

    /// The answer for one cached chunk that holds these cells.
    fn block(cells: Vec<CellRecord>) -> serde_json::Value {
        let directory = tempfile::tempdir().unwrap();
        let mut writer = chunks::ChunkWriter::new(directory.path().join("sheet.bin"));
        for cell in &cells {
            writer.push_cell(&cell.stored()).unwrap();
        }
        let reader = BlockReader {
            chunks: writer.finish().unwrap().into_iter().collect(),
            start_row: 0,
            end_row: CHUNK_ROW_COUNT - 1,
            cancelled: Arc::new(AtomicBool::new(false)),
            result: BlockResult::default(),
        };
        serde_json::to_value(reader.read().unwrap()).unwrap()
    }

    #[test]
    fn writes_a_text_once_and_a_whole_number_without_a_fraction() {
        let text = |text: &str| Some(CellValue::String(text.into()));
        let result = block(vec![
            cell(4, 0, text("서울")),
            cell(4, 1, Some(CellValue::Number(3.0))),
            cell(5, 0, text("서울")),
            cell(5, 1, Some(CellValue::Number(0.1))),
            cell(6, 0, Some(CellValue::Boolean(true))),
        ]);
        assert_eq!(result["strings"], serde_json::json!(["서울"]));
        assert_eq!(result["columns"][0]["kinds"], "ssb");
        assert_eq!(result["columns"][0]["values"].to_string(), "[0,0,1]");
        assert_eq!(result["columns"][1]["values"].to_string(), "[3,0.1]");
        assert_eq!(result["cells"], serde_json::json!([]));
    }

    #[test]
    fn a_gap_starts_a_new_run_and_a_style_is_written_once_for_each_stretch() {
        let styled = |row, style| CellRecord {
            style_index: style,
            ..cell(row, 2, None)
        };
        let result = block(vec![
            styled(0, Some(0)),
            styled(1, Some(0)),
            styled(9, Some(7)),
            styled(10, None),
        ]);
        let column = &result["columns"][0];
        assert_eq!(column["column"], 2);
        assert_eq!(column["runs"], serde_json::json!([0, 2, 9, 2]));
        assert_eq!(column["styles"], serde_json::json!([2, 1, 1, 8, 1, 0]));
        assert_eq!(column["kinds"], "eeee");
    }

    #[test]
    fn rich_text_and_array_formulas_stay_whole_records() {
        let result = block(vec![
            CellRecord {
                array_ref: Some("A1:A3".into()),
                formula: Some("ROW(1:3)".into()),
                ..cell(0, 0, Some(CellValue::Number(1.0)))
            },
            CellRecord {
                rich: Some(vec![RichRun {
                    text: "굵게".into(),
                    bold: true,
                    ..RichRun::default()
                }]),
                ..cell(1, 0, Some(CellValue::String("굵게".into())))
            },
            CellRecord {
                formula: Some("B3*2".into()),
                ..cell(2, 0, Some(CellValue::Number(4.0)))
            },
        ]);
        assert_eq!(result["cells"].as_array().unwrap().len(), 2);
        assert_eq!(result["columns"][0]["runs"], serde_json::json!([2, 1]));
        assert_eq!(
            result["columns"][0]["formulas"],
            serde_json::json!([[2, 1, "B3*2"]])
        );
    }

    #[test]
    fn a_formula_filled_down_is_written_once() {
        let formula = |row, text: &str| CellRecord {
            formula: Some(text.into()),
            ..cell(row, 4, Some(CellValue::Number(1.0)))
        };
        let result = block(vec![
            formula(1, "C2*$D$1"),
            formula(2, "C3*$D$1"),
            formula(3, "C4*$D$1"),
            formula(4, "SUM(C2:C4)"),
            cell(5, 4, Some(CellValue::Number(2.0))),
            formula(6, "C7*$D$1"),
        ]);
        assert_eq!(
            result["columns"][0]["formulas"],
            serde_json::json!([[1, 3, "C2*$D$1"], [4, 1, "SUM(C2:C4)"], [6, 1, "C7*$D$1"]])
        );
    }

    #[test]
    fn equal_neighbouring_rows_are_one_run() {
        let row = |row, height, hidden| RowProperty {
            row,
            height,
            custom_height: false,
            hidden,
            outline_level: None,
            collapsed: false,
            style_index: None,
        };
        let runs = row_runs(vec![
            row(3, Some(18.0), false),
            row(4, Some(18.0), false),
            row(6, Some(18.0), false),
            row(7, Some(18.0), true),
        ]);
        assert_eq!(
            serde_json::to_value(runs).unwrap(),
            serde_json::json!([
                { "row": 3, "height": 18.0, "hidden": false, "count": 2 },
                { "row": 6, "height": 18.0, "hidden": false, "count": 1 },
                { "row": 7, "height": 18.0, "hidden": true, "count": 1 },
            ])
        );
    }
}
