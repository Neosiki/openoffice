//! Streaming worksheet indexer: walks `sheetN.xml` once, emitting cell
//! chunks, row properties, merges, validations, conditional formats, page
//! setup and header/footer text into the session's `SheetIndex`.

use super::*;
use crate::chunks::{StoredCell, StoredRuns, StoredValue};
use crate::plain_cells::{PlainCell, take_plain_cells};
use std::borrow::Cow;

/// The worksheet extension carrying x14 data validations. Excel parks
/// cross-sheet rules in an extension of its own; the x14 conditional
/// formatting extension ({78C0D931-…}) is a different one, and Excel
/// ignores validation rules placed there.
pub(crate) const X14_DV_EXT_URI: &str = "{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}";

#[allow(clippy::too_many_arguments)]
pub(crate) fn index_worksheet(
    workbook_path: &Path,
    worksheet_path: &str,
    sheet_index: usize,
    cache_directory: &Path,
    shared_strings: &[SharedString],
    styled_xfs: &[bool],
    colors: &ColorContext,
    rich_image_cells: &HashSet<(usize, usize)>,
    state: &Arc<(Mutex<SheetIndex>, Condvar)>,
    cancelled: &AtomicBool,
) -> Result<(), SidecarError> {
    let file = File::open(workbook_path)?;
    let mut archive = ZipArchive::new(file)?;
    let link_targets = visuals::hyperlink_targets(&mut archive, worksheet_path)?;
    let entry = zip_entry(&mut archive, worksheet_path)?;
    let mut reader = xml_reader(entry)?;
    let mut buffer = Vec::new();
    let mut cell_builder: Option<CellBuilder> = None;
    // <row r=> and <c r=> are both optional: a missing row is one below its
    // predecessor, a missing cell one right of its predecessor (54288.xlsx
    // omits r on all but each row's first cell).
    let mut current_row = 0usize;
    let mut first_row = true;
    let mut next_column = 0usize;
    let mut in_formula = false;
    let mut in_value = false;
    let mut in_text = false;
    let mut text_preserve = false;
    let mut text_node = String::new();
    let mut in_phonetic = false;
    // Shared-formula groups: the master's text expands into every follower (#165).
    let mut shared_formulas = shared_formulas::SharedFormulas::default();
    let mut cell_shared_si: Option<u32> = None;
    let mut cell_shared_ref: Option<MergedRange> = None;
    let mut chunk_index = 0;
    let mut chunk =
        chunks::ChunkWriter::new(cache_directory.join(format!("sheet-{sheet_index}.bin")));
    let mut pending_formulas: Vec<CellRecord> = Vec::new();
    let mut latest_row = 0;
    // Right after a row began or a cell ended: plain cells may come next.
    let mut before_cells = false;
    let mut plain_builder = CellBuilder::default();
    let mut merges = Vec::new();
    let mut hyperlinks = Vec::new();
    let mut cf_ranges: Vec<MergedRange> = Vec::new();
    let mut cf_rule: Option<ConditionalRule> = None;
    let mut in_cf_formula = false;
    let mut conditional_rules: Vec<ConditionalRule> = Vec::new();
    let mut in_cf_ext_id = false;
    let mut cf_rule_ext_id: Option<String> = None;
    let mut x14_rule_slots: HashMap<String, usize> = HashMap::new();
    let mut x14_current_id: Option<String> = None;
    let mut x14_negative_colors: HashMap<String, String> = HashMap::new();
    let mut x14_axis_colors: HashMap<String, String> = HashMap::new();
    let mut x14_databars: HashMap<String, X14DataBar> = HashMap::new();
    let mut x14_cfvo_kinds: HashMap<String, Vec<String>> = HashMap::new();
    let mut auto_filter: Option<MergedRange> = None;
    let mut auto_filter_columns: Vec<FilterColumnCriteria> = Vec::new();
    // Only the first sheet-level <autoFilter> is the live filter; later ones
    // (customSheetViews copies) must not overwrite or extend it.
    let mut auto_filter_captured = false;
    let mut in_auto_filter = false;
    let mut filter_column: Option<FilterColumnCriteria> = None;
    let mut row_breaks: Vec<usize> = Vec::new();
    let mut col_breaks: Vec<usize> = Vec::new();
    let mut in_row_breaks = false;
    let mut in_col_breaks = false;
    let mut dv_rule: Option<DataValidationRule> = None;
    let mut in_dv_formula = false;
    // x14:dataValidation delivers its sqref as an <xm:sqref> child after the
    // formulas (the legacy form carries it as an attribute); these track
    // that pending child while one is open.
    let mut dv_x14 = false;
    let mut in_dv_sqref = false;
    let mut dv_sqref_text = String::new();
    // The extension the reader is inside. The x14 form of a validation rule
    // only counts inside Excel's x14 data-validation extension; the same
    // element in another extension (the conditional-formatting one) is a
    // rule Excel ignores.
    let mut in_x14_dv_ext = false;
    let mut data_validations: Vec<DataValidationRule> = Vec::new();
    let mut page_print = PagePrintInfo::default();
    // customSheetView carries its own print elements; only sheet-level ones
    // are what Excel prints.
    let mut in_custom_sheet_views = false;
    // Which <headerFooter> child the reader is inside (odd/even/first ×
    // header/footer), or None.
    let mut header_footer_section: Option<HeaderFooterSection> = None;
    let mut legacy_drawing_hf_id: Option<String> = None;

    loop {
        if cancelled.load(Ordering::Acquire) {
            return Ok(());
        }
        if std::mem::take(&mut before_cells) {
            take_plain_cells(&mut reader, |cell| {
                plain_builder.start(&cell, current_row, next_column);
                next_column = plain_builder.column + 1;
                latest_row = latest_row.max(plain_builder.row);
                turn_to_row(
                    plain_builder.row,
                    &mut chunk_index,
                    &mut chunk,
                    &mut pending_formulas,
                    state,
                )?;
                if let Some(cell) =
                    plain_builder.finish(shared_strings, styled_xfs, rich_image_cells)
                {
                    chunk.push_cell(&cell)?;
                    if cell.formula.is_some() {
                        pending_formulas.push(cell.record()?);
                    }
                }
                Ok::<_, SidecarError>(())
            })?;
        }
        match reader.read_event_into(&mut buffer)? {
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "row" =>
            {
                let attributes = attribute_values(&element, ROW_ATTRIBUTES)?;
                current_row = attributes[0]
                    .as_deref()
                    .and_then(|value| value.parse::<usize>().ok())
                    .filter(|value| *value > 0)
                    .map(|value| value - 1)
                    .unwrap_or(if first_row { 0 } else { current_row + 1 });
                first_row = false;
                next_column = 0;
                before_cells = true;
                if let Some(property) = row_property(&attributes, current_row) {
                    turn_to_row(
                        property.row,
                        &mut chunk_index,
                        &mut chunk,
                        &mut pending_formulas,
                        state,
                    )?;
                    chunk.push_row(property);
                }
            }
            Event::Start(element) if element.local_name().as_ref() == "c" => {
                let builder = CellBuilder::from_element(&element, current_row, next_column)?;
                next_column = builder.column + 1;
                cell_builder = Some(builder);
            }
            Event::Empty(element) if element.local_name().as_ref() == "c" => {
                // Self-closing cells carry no value but may carry a style
                // (borders, fills); keep them like any other cell.
                {
                    let mut builder =
                        CellBuilder::from_element(&element, current_row, next_column)?;
                    next_column = builder.column + 1;
                    before_cells = true;
                    latest_row = latest_row.max(builder.row);
                    turn_to_row(
                        builder.row,
                        &mut chunk_index,
                        &mut chunk,
                        &mut pending_formulas,
                        state,
                    )?;
                    if let Some(cell) = builder.finish(shared_strings, styled_xfs, rich_image_cells)
                    {
                        chunk.push_cell(&cell)?;
                    }
                }
            }
            Event::Start(element) if element.local_name().as_ref() == "f" => {
                in_formula = true;
                cell_shared_si = shared_formula_si(&reader, &element)?;
                cell_shared_ref = if cell_shared_si.is_some() {
                    attribute_value(&reader, &element, "ref")?
                        .and_then(|reference| parse_range_reference(&reference))
                } else {
                    None
                };
                if let Some(builder) = cell_builder.as_mut() {
                    builder.array_ref = array_formula_ref(&reader, &element)?;
                }
            }
            Event::Empty(element) if element.local_name().as_ref() == "f" => {
                // Self-closing shared-formula follower (<f t="shared" si="N"/>):
                // inherit the master's formula shifted by the cell offset (#165).
                if let (Some(si), Some(builder)) =
                    (shared_formula_si(&reader, &element)?, cell_builder.as_mut())
                {
                    if let Some(formula) = shared_formulas.expand(si, builder.row, builder.column) {
                        builder.formula = formula;
                        builder.shared_follower = true;
                    }
                }
            }
            Event::Start(element) if element.local_name().as_ref() == "v" => in_value = true,
            // Inline strings can carry <rPh> ruby annotations too.
            Event::Start(element) if element.local_name().as_ref() == "rPh" => {
                in_phonetic = true;
            }
            Event::End(element) if element.local_name().as_ref() == "rPh" => {
                in_phonetic = false;
            }
            Event::Start(element) if element.local_name().as_ref() == "t" => {
                in_text = !in_phonetic;
                text_preserve = preserves_space(&reader, &element)?;
                text_node.clear();
            }
            Event::Start(element)
                if element.local_name().as_ref() == "r" && cell_builder.is_some() =>
            {
                if let Some(builder) = &mut cell_builder {
                    builder.current_run = Some(RichRun::default());
                }
            }
            Event::End(element)
                if element.local_name().as_ref() == "r" && cell_builder.is_some() =>
            {
                if let Some(builder) = &mut cell_builder {
                    if let Some(run) = builder.current_run.take() {
                        builder.inline_runs.push(run);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if cell_builder
                    .as_ref()
                    .is_some_and(|builder| builder.current_run.is_some()) =>
            {
                if let Some(run) = cell_builder
                    .as_mut()
                    .and_then(|builder| builder.current_run.as_mut())
                {
                    apply_run_property(run, &reader, &element, colors)?;
                }
            }
            event @ (Event::Text(_) | Event::CData(_)) => {
                let decoded = match &event {
                    Event::Text(text) => decode_text(text)?,
                    Event::CData(text) => decode_cdata(text)?,
                    _ => unreachable!(),
                };
                if let Some(builder) = &mut cell_builder {
                    if in_formula {
                        builder.formula.push_str(&decoded);
                    } else if in_value {
                        builder.raw_value.push_str(&decoded);
                    } else if in_text {
                        text_node.push_str(&decoded);
                    }
                } else if let Some(section) = header_footer_section {
                    section
                        .slot(&mut page_print)
                        .get_or_insert_with(String::new)
                        .push_str(&decoded);
                } else if in_cf_formula {
                    if let Some(formula) =
                        cf_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                } else if in_cf_ext_id {
                    cf_rule_ext_id
                        .get_or_insert_with(String::new)
                        .push_str(&decoded);
                } else if in_dv_formula {
                    if let Some(formula) =
                        dv_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                } else if in_dv_sqref {
                    dv_sqref_text.push_str(&decoded);
                }
            }
            Event::GeneralRef(reference) => {
                let decoded = general_ref_text(&reference)?;
                if let Some(builder) = &mut cell_builder {
                    if in_formula {
                        builder.formula.push_str(&decoded);
                    } else if in_value {
                        builder.raw_value.push_str(&decoded);
                    } else if in_text {
                        text_node.push_str(&decoded);
                    }
                } else if let Some(section) = header_footer_section {
                    section
                        .slot(&mut page_print)
                        .get_or_insert_with(String::new)
                        .push_str(&decoded);
                } else if in_cf_formula {
                    if let Some(formula) =
                        cf_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                } else if in_dv_formula {
                    if let Some(formula) =
                        dv_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                } else if in_dv_sqref {
                    dv_sqref_text.push_str(&decoded);
                }
            }
            Event::End(element) if element.local_name().as_ref() == "f" => {
                in_formula = false;
                if let (Some(si), Some(builder)) = (cell_shared_si.take(), cell_builder.as_mut()) {
                    if builder.formula.is_empty() {
                        // open-empty follower (<f t="shared" si="N"></f>)
                        if let Some(formula) =
                            shared_formulas.expand(si, builder.row, builder.column)
                        {
                            builder.formula = formula;
                            builder.shared_follower = true;
                        }
                    } else {
                        shared_formulas.register(
                            si,
                            builder.row,
                            builder.column,
                            &builder.formula,
                            cell_shared_ref.take(),
                        );
                    }
                }
            }
            Event::End(element) if element.local_name().as_ref() == "v" => in_value = false,
            Event::End(element) if element.local_name().as_ref() == "t" => {
                if in_text {
                    let text = text_node_content(std::mem::take(&mut text_node), text_preserve);
                    if let Some(builder) = &mut cell_builder {
                        builder.inline_text.push_str(&text);
                        if let Some(run) = &mut builder.current_run {
                            run.text.push_str(&text);
                        }
                    }
                }
                in_text = false;
            }
            Event::End(element) if element.local_name().as_ref() == "c" => {
                before_cells = true;
                if let Some(mut builder) = cell_builder.take() {
                    latest_row = latest_row.max(builder.row);
                    turn_to_row(
                        builder.row,
                        &mut chunk_index,
                        &mut chunk,
                        &mut pending_formulas,
                        state,
                    )?;
                    let shared_follower = builder.shared_follower;
                    if let Some(cell) = builder.finish(shared_strings, styled_xfs, rich_image_cells)
                    {
                        chunk.push_cell(&cell)?;
                        if cell.formula.is_some() && !shared_follower {
                            pending_formulas.push(cell.record()?);
                        }
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "mergeCell" =>
            {
                if let Some(reference) = attribute_value(&reader, &element, "ref")? {
                    if let Some(merge) = parse_merge_reference(&reference) {
                        merges.push(merge);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "hyperlink" =>
            {
                if let Some(reference) = attribute_value(&reader, &element, "ref")? {
                    let anchor = reference.split(':').next().unwrap_or(&reference);
                    if let Ok((row, column)) = parse_address(&anchor.replace('$', "")) {
                        let target = match attribute_value(&reader, &element, "id")? {
                            Some(id) => link_targets.get(&id).cloned(),
                            None => attribute_value(&reader, &element, "location")?
                                .map(|location| format!("#{location}")),
                        };
                        if let Some(target) = target {
                            let end = parse_area_reference(&reference)
                                .map(|area| (area.end_row, area.end_column))
                                .filter(|&end| end != (row, column));
                            hyperlinks.push(HyperlinkRecord {
                                row,
                                column,
                                end_row: end.map(|(row, _)| row),
                                end_column: end.map(|(_, column)| column),
                                target,
                            });
                        }
                    }
                }
            }
            Event::Start(element)
                if element.local_name().as_ref() == "autoFilter"
                    && !in_custom_sheet_views
                    && !auto_filter_captured =>
            {
                auto_filter_captured = true;
                auto_filter = attribute_value(&reader, &element, "ref")?
                    .and_then(|reference| parse_area_reference(&reference));
                in_auto_filter = true;
            }
            Event::Empty(element)
                if element.local_name().as_ref() == "autoFilter"
                    && !in_custom_sheet_views
                    && !auto_filter_captured =>
            {
                auto_filter_captured = true;
                auto_filter = attribute_value(&reader, &element, "ref")?
                    .and_then(|reference| parse_area_reference(&reference));
            }
            Event::End(element)
                if element.local_name().as_ref() == "autoFilter" && in_auto_filter =>
            {
                in_auto_filter = false;
                filter_column = None;
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && element.local_name().as_ref() == "filterColumn" =>
            {
                filter_column = attribute_value(&reader, &element, "colId")?
                    .and_then(|value| value.parse::<usize>().ok())
                    .map(|col_id| FilterColumnCriteria {
                        col_id,
                        values: None,
                        blank: false,
                        customs: None,
                    });
            }
            Event::End(element)
                if in_auto_filter && element.local_name().as_ref() == "filterColumn" =>
            {
                if let Some(column) = filter_column.take() {
                    // Color/icon/dynamic/top10-only columns stay criteria-less.
                    if column.values.is_some() || column.blank || column.customs.is_some() {
                        auto_filter_columns.push(column);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && element.local_name().as_ref() == "filters" =>
            {
                if let Some(column) = filter_column.as_mut() {
                    column.blank = attribute_value(&reader, &element, "blank")?
                        .is_some_and(|value| value == "1" || value == "true");
                    column.values.get_or_insert_with(Vec::new);
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && element.local_name().as_ref() == "filter" =>
            {
                if let Some(values) = filter_column
                    .as_mut()
                    .and_then(|column| column.values.as_mut())
                {
                    if let Some(value) = attribute_value(&reader, &element, "val")? {
                        values.push(value);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && element.local_name().as_ref() == "customFilters" =>
            {
                if let Some(column) = filter_column.as_mut() {
                    column.customs = Some(CustomFilterCriteria {
                        and: attribute_value(&reader, &element, "and")?
                            .is_some_and(|value| value == "1" || value == "true"),
                        filters: Vec::new(),
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && element.local_name().as_ref() == "customFilter" =>
            {
                if let Some(customs) = filter_column
                    .as_mut()
                    .and_then(|column| column.customs.as_mut())
                {
                    if let Some(val) = attribute_value(&reader, &element, "val")? {
                        customs.filters.push(CustomFilterItem {
                            val,
                            operator: attribute_value(&reader, &element, "operator")?
                                .filter(|operator| operator != "equal"),
                        });
                    }
                }
            }
            Event::Start(element) if element.local_name().as_ref() == "customSheetViews" => {
                in_custom_sheet_views = true;
            }
            Event::End(element) if element.local_name().as_ref() == "customSheetViews" => {
                in_custom_sheet_views = false;
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "pageSetUpPr" && !in_custom_sheet_views =>
            {
                page_print.fit_to_page = attribute_value(&reader, &element, "fitToPage")?
                    .is_some_and(|value| value == "1" || value == "true");
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "printOptions" && !in_custom_sheet_views =>
            {
                page_print.print_gridlines = attribute_value(&reader, &element, "gridLines")?
                    .is_some_and(|value| value == "1" || value == "true");
                page_print.print_headings = attribute_value(&reader, &element, "headings")?
                    .is_some_and(|value| value == "1" || value == "true");
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "pageMargins" && !in_custom_sheet_views =>
            {
                if let (
                    Some(left),
                    Some(right),
                    Some(top),
                    Some(bottom),
                    Some(header),
                    Some(footer),
                ) = (
                    margin_attribute(&reader, &element, "left")?,
                    margin_attribute(&reader, &element, "right")?,
                    margin_attribute(&reader, &element, "top")?,
                    margin_attribute(&reader, &element, "bottom")?,
                    margin_attribute(&reader, &element, "header")?,
                    margin_attribute(&reader, &element, "footer")?,
                ) {
                    page_print.margins = Some(PageMarginsInfo {
                        left,
                        right,
                        top,
                        bottom,
                        header,
                        footer,
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "pageSetup" && !in_custom_sheet_views =>
            {
                page_print.orientation = attribute_value(&reader, &element, "orientation")?
                    .filter(|value| value == "portrait" || value == "landscape");
                page_print.paper_size = attribute_value(&reader, &element, "paperSize")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| (1..=256).contains(value));
                // Excel's valid scale range; anything else means "as saved by
                // a broken writer" and prints at 100.
                page_print.scale = attribute_value(&reader, &element, "scale")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| (10..=400).contains(value));
                page_print.fit_to_width = attribute_value(&reader, &element, "fitToWidth")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| *value <= 32_767);
                page_print.fit_to_height = attribute_value(&reader, &element, "fitToHeight")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| *value <= 32_767);
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "headerFooter" && !in_custom_sheet_views =>
            {
                let flag = |name: &str| -> Result<bool, SidecarError> {
                    Ok(attribute_value(&reader, &element, name)?
                        .is_some_and(|value| value == "1" || value == "true"))
                };
                page_print.different_odd_even = flag("differentOddEven")?;
                page_print.different_first = flag("differentFirst")?;
                page_print.header_footer_fixed_size =
                    attribute_value(&reader, &element, "scaleWithDoc")?
                        .is_some_and(|value| value == "0" || value == "false");
            }
            Event::Start(element)
                if HeaderFooterSection::from_tag(element.local_name().as_ref()).is_some()
                    && !in_custom_sheet_views =>
            {
                header_footer_section =
                    HeaderFooterSection::from_tag(element.local_name().as_ref());
            }
            Event::End(element)
                if HeaderFooterSection::from_tag(element.local_name().as_ref()).is_some() =>
            {
                header_footer_section = None;
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "legacyDrawingHF" =>
            {
                legacy_drawing_hf_id = attribute_value(&reader, &element, "id")?;
            }
            Event::Start(element) if element.local_name().as_ref() == "rowBreaks" => {
                in_row_breaks = true;
            }
            Event::End(element) if element.local_name().as_ref() == "rowBreaks" => {
                in_row_breaks = false;
            }
            Event::Start(element) if element.local_name().as_ref() == "colBreaks" => {
                in_col_breaks = true;
            }
            Event::End(element) if element.local_name().as_ref() == "colBreaks" => {
                in_col_breaks = false;
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "brk" && (in_row_breaks || in_col_breaks) =>
            {
                // Only manual breaks: Excel also caches automatic ones when
                // printer metrics are embedded, which we recompute instead.
                let manual = attribute_value(&reader, &element, "man")?
                    .is_some_and(|value| value == "1" || value == "true");
                if manual {
                    if let Some(id) = attribute_value(&reader, &element, "id")?
                        .and_then(|value| value.parse::<usize>().ok())
                    {
                        if in_row_breaks {
                            row_breaks.push(id);
                        } else {
                            col_breaks.push(id);
                        }
                    }
                }
            }
            Event::Start(element) if element.local_name().as_ref() == "ext" => {
                in_x14_dv_ext = attribute_value(&reader, &element, "uri")?
                    .is_some_and(|uri| uri.eq_ignore_ascii_case(X14_DV_EXT_URI));
            }
            Event::Empty(element) if element.local_name().as_ref() == "ext" => {
                in_x14_dv_ext = false;
            }
            Event::End(element) if element.local_name().as_ref() == "ext" => {
                in_x14_dv_ext = false;
            }
            Event::Start(element) if element.local_name().as_ref() == "dataValidation" => {
                // Legacy rules carry sqref as an attribute; the x14
                // extension form has none (it arrives as an <xm:sqref>
                // child), so the attribute's presence selects the shape.
                if attribute_value(&reader, &element, "sqref")?.is_some() {
                    dv_x14 = false;
                    dv_rule = parse_dv_rule(&reader, &element)?;
                } else if in_x14_dv_ext {
                    dv_x14 = true;
                    dv_rule = Some(x14_dv_rule(&reader, &element)?);
                }
                // An x14-shaped rule outside the data-validation extension is
                // not a rule: Excel ignores it there, so it is not read as
                // one either.
            }
            Event::Empty(element) if element.local_name().as_ref() == "dataValidation" => {
                // A self-closing x14 form has no room for its <xm:sqref>
                // child, so only the legacy shape is usable here.
                if let Some(rule) = parse_dv_rule(&reader, &element)? {
                    data_validations.push(rule);
                }
            }
            Event::Start(element)
                if element.local_name().as_ref().starts_with("formula") && dv_rule.is_some() =>
            {
                in_dv_formula = true;
                if let Some(rule) = &mut dv_rule {
                    rule.formulas.push(String::new());
                }
            }
            Event::End(element)
                if element.local_name().as_ref().starts_with("formula") && dv_rule.is_some() =>
            {
                in_dv_formula = false;
            }
            Event::Start(element)
                if element.local_name().as_ref() == "sqref" && dv_x14 && dv_rule.is_some() =>
            {
                in_dv_sqref = true;
                dv_sqref_text.clear();
            }
            Event::End(element)
                if element.local_name().as_ref() == "sqref" && dv_x14 && dv_rule.is_some() =>
            {
                in_dv_sqref = false;
                if let Some(rule) = &mut dv_rule {
                    rule.ranges = dv_sqref_text
                        .split_whitespace()
                        .filter_map(parse_area_reference)
                        .collect();
                }
            }
            Event::End(element) if element.local_name().as_ref() == "dataValidation" => {
                if let Some(rule) = dv_rule.take() {
                    // An x14 entry without a usable <xm:sqref> names no
                    // cells; drop it like an unparsable legacy one.
                    if !rule.ranges.is_empty() {
                        data_validations.push(rule);
                    }
                }
                dv_x14 = false;
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "conditionalFormatting" =>
            {
                cf_ranges = attribute_value(&reader, &element, "sqref")?
                    .map(|sqref| {
                        sqref
                            .split_whitespace()
                            .filter_map(parse_area_reference)
                            .collect()
                    })
                    .unwrap_or_default();
            }
            Event::Start(element)
                if element.local_name().as_ref() == "cfRule" && !cf_ranges.is_empty() =>
            {
                cf_rule = Some(parse_cf_rule(&reader, &element, &cf_ranges)?);
            }
            Event::Empty(element)
                if element.local_name().as_ref() == "cfRule" && !cf_ranges.is_empty() =>
            {
                conditional_rules.push(parse_cf_rule(&reader, &element, &cf_ranges)?);
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "iconSet" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    rule.icon_set_name = Some(
                        attribute_value(&reader, &element, "iconSet")?
                            .unwrap_or_else(|| "3TrafficLights1".into()),
                    );
                    rule.icon_reverse = attribute_value(&reader, &element, "reverse")?
                        .is_some_and(|value| value == "1" || value == "true");
                    rule.show_value = attribute_value(&reader, &element, "showValue")?
                        .map(|value| value != "0" && value != "false")
                        .unwrap_or(true);
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "dataBar" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    rule.show_value = attribute_value(&reader, &element, "showValue")?
                        .map(|value| value != "0" && value != "false")
                        .unwrap_or(true);
                    // ECMA-376 defaults: the shortest bar spans 10% of the
                    // cell, the longest 90% (Excel 2007 look). An x14 twin
                    // overrides both below.
                    rule.min_length =
                        Some(bar_length_attribute(&reader, &element, "minLength", 10)?);
                    rule.max_length =
                        Some(bar_length_attribute(&reader, &element, "maxLength", 90)?);
                }
            }
            // x14:dataBar carries the attributes the 2006 element lacks.
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "dataBar" && cf_rule.is_none() =>
            {
                if let Some(id) = &x14_current_id {
                    let gradient = attribute_value(&reader, &element, "gradient")?
                        .map(|value| value != "0" && value != "false");
                    let same_as_positive =
                        attribute_value(&reader, &element, "negativeBarColorSameAsPositive")?
                            .map(|value| value != "0" && value != "false")
                            .unwrap_or(true);
                    // Only the three spec values travel; anything else reads
                    // as the default (automatic).
                    let axis_position = attribute_value(&reader, &element, "axisPosition")?
                        .filter(|value| matches!(value.as_str(), "automatic" | "middle" | "none"));
                    x14_databars.insert(
                        id.clone(),
                        X14DataBar {
                            gradient,
                            same_as_positive,
                            axis_position,
                            // x14 defaults: 0/100 (the shortest bar is empty).
                            min_length: bar_length_attribute(&reader, &element, "minLength", 0)?,
                            max_length: bar_length_attribute(&reader, &element, "maxLength", 100)?,
                        },
                    );
                }
            }
            // <x14:id> inside a main cfRule's extLst links the rule to its
            // x14 twin in the worksheet extLst.
            Event::Start(element)
                if element.local_name().as_ref() == "id" && cf_rule.is_some() =>
            {
                in_cf_ext_id = true;
            }
            Event::End(element) if element.local_name().as_ref() == "id" => {
                in_cf_ext_id = false;
            }
            // x14:cfRule (its parent x14:conditionalFormatting has no sqref
            // attribute, so cf_ranges is empty and the main arms skip it).
            Event::Start(element)
                if element.local_name().as_ref() == "cfRule" && cf_ranges.is_empty() =>
            {
                x14_current_id = attribute_value(&reader, &element, "id")?;
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "negativeFillColor" =>
            {
                if let Some(id) = &x14_current_id {
                    if let Some(color) = visuals::resolve_color(
                        attribute_value(&reader, &element, "rgb")?.as_deref(),
                        attribute_value(&reader, &element, "indexed")?.as_deref(),
                        attribute_value(&reader, &element, "theme")?.as_deref(),
                        attribute_value(&reader, &element, "tint")?.as_deref(),
                        colors,
                    ) {
                        x14_negative_colors.insert(id.clone(), color);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "axisColor" =>
            {
                if let Some(id) = &x14_current_id {
                    if let Some(color) = visuals::resolve_color(
                        attribute_value(&reader, &element, "rgb")?.as_deref(),
                        attribute_value(&reader, &element, "indexed")?.as_deref(),
                        attribute_value(&reader, &element, "theme")?.as_deref(),
                        attribute_value(&reader, &element, "tint")?.as_deref(),
                        colors,
                    ) {
                        x14_axis_colors.insert(id.clone(), color);
                    }
                }
            }
            // x14:cfvo inside an x14 twin: autoMin/autoMax refine the 2006
            // twin's plain min/max (Excel anchors auto bounds at zero).
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "cfvo" && cf_rule.is_none() =>
            {
                if let Some(id) = &x14_current_id {
                    if let Some(kind) = attribute_value(&reader, &element, "type")? {
                        x14_cfvo_kinds.entry(id.clone()).or_default().push(kind);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "cfvo" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    rule.cfvos.push(Cfvo {
                        kind: attribute_value(&reader, &element, "type")?
                            .unwrap_or_else(|| "num".into()),
                        value: attribute_value(&reader, &element, "val")?,
                        gte: attribute_value(&reader, &element, "gte")?
                            .and_then(|value| (value == "0" || value == "false").then_some(false)),
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "color" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    if let Some(color) = visuals::resolve_color(
                        attribute_value(&reader, &element, "rgb")?.as_deref(),
                        attribute_value(&reader, &element, "indexed")?.as_deref(),
                        attribute_value(&reader, &element, "theme")?.as_deref(),
                        attribute_value(&reader, &element, "tint")?.as_deref(),
                        colors,
                    ) {
                        rule.colors.push(color);
                    }
                }
            }
            Event::Start(element)
                if element.local_name().as_ref() == "formula" && cf_rule.is_some() =>
            {
                in_cf_formula = true;
                if let Some(rule) = &mut cf_rule {
                    rule.formulas.push(String::new());
                }
            }
            Event::End(element) if element.local_name().as_ref() == "formula" => {
                in_cf_formula = false;
            }
            Event::End(element) if element.local_name().as_ref() == "cfRule" => {
                if let Some(rule) = cf_rule.take() {
                    conditional_rules.push(rule);
                    if let Some(id) = cf_rule_ext_id.take() {
                        x14_rule_slots.insert(id, conditional_rules.len() - 1);
                    }
                } else {
                    x14_current_id = None;
                }
            }
            Event::Eof => {
                flush_chunk(
                    chunk_index,
                    &mut chunk,
                    &mut pending_formulas,
                    state,
                    latest_row,
                )?;
                break;
            }
            _ => {}
        }
        buffer.clear();
    }
    // The reader holds the worksheet entry (and with it the archive) until
    // dropped; the picture lookup needs the archive again.
    drop(reader);
    if let Some(relationship_id) = legacy_drawing_hf_id {
        page_print.header_footer_pictures = visuals::read_header_footer_pictures(
            &mut archive,
            worksheet_path,
            &relationship_id,
            sheet_index,
        )?;
    }
    let (lock, condition) = &**state;
    let mut index = lock
        .lock()
        .map_err(|_| SidecarError::Io("Worksheet index lock was poisoned.".into()))?;
    index.merges = merges;
    index.hyperlinks = hyperlinks;
    index.shared_formula_groups =
        shared_formulas.groups(|formula| format!("={}", strip_future_function_markers(formula)));
    for (id, color) in x14_negative_colors {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            rule.negative_color = Some(color);
        }
    }
    for (id, color) in x14_axis_colors {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            rule.axis_color = Some(color);
        }
    }
    for (id, twin) in x14_databars {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            rule.gradient = twin.gradient;
            rule.negative_same_as_positive = Some(twin.same_as_positive);
            rule.axis_position = twin.axis_position;
            rule.min_length = Some(twin.min_length);
            rule.max_length = Some(twin.max_length);
        }
    }
    for (id, kinds) in x14_cfvo_kinds {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            for (cfvo, kind) in rule.cfvos.iter_mut().zip(kinds) {
                if kind == "autoMin" || kind == "autoMax" {
                    cfvo.kind = kind;
                }
            }
        }
    }
    index.conditional_rules = conditional_rules;
    index.auto_filter = auto_filter;
    clamp_filter_columns(&mut auto_filter_columns);
    index.auto_filter_columns = auto_filter_columns;
    // Wire caps (schema and preload reject larger sets; the save side caps
    // at the same sizes) — a pathological file loses tail entries, not the
    // whole sheet.
    row_breaks.truncate(1_023);
    col_breaks.truncate(1_023);
    index.row_breaks = row_breaks;
    index.col_breaks = col_breaks;
    for text in [
        &mut page_print.odd_header,
        &mut page_print.odd_footer,
        &mut page_print.even_header,
        &mut page_print.even_footer,
        &mut page_print.first_header,
        &mut page_print.first_footer,
    ] {
        if let Some(value) = text {
            truncate_utf16_units(value, 500);
        }
    }
    index.page_setup = (page_print != PagePrintInfo::default()).then_some(page_print);
    index.data_validations = data_validations;
    condition.notify_all();
    drop(index);
    Ok(())
}

pub(crate) fn parse_dv_rule<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<DataValidationRule>, SidecarError> {
    let Some(sqref) = attribute_value(reader, element, "sqref")? else {
        return Ok(None);
    };
    let ranges = sqref
        .split_whitespace()
        .filter_map(parse_area_reference)
        .collect::<Vec<_>>();
    if ranges.is_empty() {
        return Ok(None);
    }
    Ok(Some(dv_rule_attributes(reader, element, ranges)?))
}

/// An x14:dataValidation open tag: same attributes as the legacy form, with
/// the sqref left for the <xm:sqref> child that closes the element.
fn x14_dv_rule<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<DataValidationRule, SidecarError> {
    dv_rule_attributes(reader, element, Vec::new())
}

fn dv_rule_attributes<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    ranges: Vec<MergedRange>,
) -> Result<DataValidationRule, SidecarError> {
    let flag = |name: &str| -> Result<bool, SidecarError> {
        Ok(attribute_value(reader, element, name)?
            .is_some_and(|value| value == "1" || value == "true"))
    };
    Ok(DataValidationRule {
        ranges,
        rule_type: attribute_value(reader, element, "type")?.unwrap_or_else(|| "none".into()),
        operator: attribute_value(reader, element, "operator")?,
        formulas: Vec::new(),
        allow_blank: flag("allowBlank")?,
        suppress_dropdown: flag("showDropDown")?,
        show_input_message: flag("showInputMessage")?,
        show_error_message: flag("showErrorMessage")?,
        error_style: attribute_value(reader, element, "errorStyle")?,
        error_title: attribute_value(reader, element, "errorTitle")?,
        error: attribute_value(reader, element, "error")?,
        prompt_title: attribute_value(reader, element, "promptTitle")?,
        prompt: attribute_value(reader, element, "prompt")?,
    })
}

/// How an average rule compares a cell with the average of its range. None
/// for one that counts standard deviations, which the grid cannot show.
fn average_operator<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<String>, SidecarError> {
    if attribute_value(reader, element, "stdDev")?.is_some_and(|value| value != "0") {
        return Ok(None);
    }
    let above = attribute_value(reader, element, "aboveAverage")?
        .is_none_or(|value| value == "1" || value == "true");
    let equal = attribute_value(reader, element, "equalAverage")?
        .is_some_and(|value| value == "1" || value == "true");
    let operator = match (above, equal) {
        (true, false) => "greaterThan",
        (true, true) => "greaterThanOrEqual",
        (false, false) => "lessThan",
        (false, true) => "lessThanOrEqual",
    };
    Ok(Some(operator.to_owned()))
}

pub(crate) fn parse_cf_rule<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    ranges: &[MergedRange],
) -> Result<ConditionalRule, SidecarError> {
    let rule_type = attribute_value(reader, element, "type")?.unwrap_or_else(|| "unknown".into());
    let operator = if rule_type == "aboveAverage" {
        average_operator(reader, element)?
    } else {
        attribute_value(reader, element, "operator")?
    };
    Ok(ConditionalRule {
        ranges: ranges.to_vec(),
        rule_type,
        operator,
        formulas: Vec::new(),
        text: attribute_value(reader, element, "text")?,
        dxf_index: attribute_value(reader, element, "dxfId")?
            .and_then(|value| value.parse::<usize>().ok()),
        priority: attribute_value(reader, element, "priority")?
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(0),
        stop_if_true: attribute_value(reader, element, "stopIfTrue")?
            .is_some_and(|value| value == "1" || value == "true"),
        rank: attribute_value(reader, element, "rank")?
            .and_then(|value| value.parse::<u32>().ok()),
        percent: attribute_value(reader, element, "percent")?
            .is_some_and(|value| value == "1" || value == "true"),
        bottom: attribute_value(reader, element, "bottom")?
            .is_some_and(|value| value == "1" || value == "true"),
        cfvos: Vec::new(),
        colors: Vec::new(),
        icon_set_name: None,
        icon_reverse: false,
        show_value: true,
        negative_color: None,
        negative_same_as_positive: None,
        gradient: None,
        axis_position: None,
        axis_color: None,
        min_length: None,
        max_length: None,
    })
}

/// Attributes of an x14:dataBar twin, keyed by the x14:id that links it to
/// its 2006 base rule; merged once the sheet has been read.
pub(crate) struct X14DataBar {
    gradient: Option<bool>,
    same_as_positive: bool,
    axis_position: Option<String>,
    min_length: u32,
    max_length: u32,
}

/// dataBar/@minLength or @maxLength as a 0..=100 percentage; malformed or
/// absent values read as the element's schema default.
pub(crate) fn bar_length_attribute<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    name: &str,
    default: u32,
) -> Result<u32, SidecarError> {
    Ok(attribute_value(reader, element, name)?
        .and_then(|value| value.trim().parse::<u32>().ok())
        .map(|value| value.min(100))
        .unwrap_or(default))
}

/// The six text children of `<headerFooter>`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HeaderFooterSection {
    OddHeader,
    OddFooter,
    EvenHeader,
    EvenFooter,
    FirstHeader,
    FirstFooter,
}

impl HeaderFooterSection {
    fn from_tag(local_name: &str) -> Option<Self> {
        match local_name {
            "oddHeader" => Some(Self::OddHeader),
            "oddFooter" => Some(Self::OddFooter),
            "evenHeader" => Some(Self::EvenHeader),
            "evenFooter" => Some(Self::EvenFooter),
            "firstHeader" => Some(Self::FirstHeader),
            "firstFooter" => Some(Self::FirstFooter),
            _ => None,
        }
    }

    fn slot(self, page_print: &mut PagePrintInfo) -> &mut Option<String> {
        match self {
            Self::OddHeader => &mut page_print.odd_header,
            Self::OddFooter => &mut page_print.odd_footer,
            Self::EvenHeader => &mut page_print.even_header,
            Self::EvenFooter => &mut page_print.even_footer,
            Self::FirstHeader => &mut page_print.first_header,
            Self::FirstFooter => &mut page_print.first_footer,
        }
    }
}

/// Truncates in place to at most `max_units` UTF-16 code units — the wire
/// caps (zod / preload) measure JavaScript string length, where non-BMP
/// characters count as two.
pub(crate) fn truncate_utf16_units(value: &mut String, max_units: usize) {
    let mut units = 0usize;
    for (byte_index, character) in value.char_indices() {
        units += character.len_utf16();
        if units > max_units {
            value.truncate(byte_index);
            return;
        }
    }
}

pub(crate) fn margin_attribute<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    name: &str,
) -> Result<Option<f64>, SidecarError> {
    Ok(attribute_value(reader, element, name)?
        .and_then(|value| value.parse::<f64>().ok())
        .filter(|value| value.is_finite() && (0.0..=10.0).contains(value)))
}

/// What a `<row>` can carry, in the order `row_property` takes them apart.
const ROW_ATTRIBUTES: [&str; 8] = [
    "r",
    "ht",
    "customHeight",
    "hidden",
    "outlineLevel",
    "collapsed",
    "s",
    "customFormat",
];

fn row_property(attributes: &[Option<Cow<'_, str>>; 8], row: usize) -> Option<RowProperty> {
    let [
        _,
        height,
        custom_height,
        hidden,
        outline_level,
        collapsed,
        style,
        custom_format,
    ] = attributes.each_ref().map(Option::as_deref);
    let is_on = |value: Option<&str>| matches!(value, Some("1" | "true"));
    // ht is reported with or without customHeight="1", so the renderer can
    // use Excel's laid-out height as a floor (re-measuring with substitute
    // fonts clipped wrapped CJK rows on Windows). customHeight distinguishes
    // a user-fixed height (clip like Excel) from an auto-fit result the
    // renderer may still grow past.
    let height = height
        .and_then(|value| value.parse::<f64>().ok())
        .filter(|value| *value >= 0.0);
    let hidden = is_on(hidden);
    let outline_level = outline_level
        .and_then(|value| value.parse::<u8>().ok())
        .map(|value| value.min(7))
        .filter(|value| *value > 0);
    let collapsed = is_on(collapsed);
    // <row s=> only styles the row when customFormat is set (spec: without it
    // the attribute is leftover noise Excel ignores). xf 0 is the default.
    let style_index = style
        .and_then(|value| value.parse::<usize>().ok())
        .filter(|value| *value > 0 && is_on(custom_format));
    if height.is_none() && !hidden && outline_level.is_none() && !collapsed && style_index.is_none()
    {
        return None;
    }
    Some(RowProperty {
        row,
        height,
        custom_height: is_on(custom_height) && height.is_some(),
        hidden,
        outline_level,
        collapsed,
        style_index,
    })
}

/// Writes the chunk out when `row` lies in another one.
fn turn_to_row(
    row: usize,
    chunk_index: &mut usize,
    chunk: &mut chunks::ChunkWriter,
    pending_formulas: &mut Vec<CellRecord>,
    state: &Arc<(Mutex<SheetIndex>, Condvar)>,
) -> Result<(), SidecarError> {
    let row_chunk = row / CHUNK_ROW_COUNT;
    if row_chunk != *chunk_index {
        flush_chunk(
            *chunk_index,
            chunk,
            pending_formulas,
            state,
            row_chunk.saturating_mul(CHUNK_ROW_COUNT).saturating_sub(1),
        )?;
        *chunk_index = row_chunk;
    }
    Ok(())
}

pub(crate) fn flush_chunk(
    chunk_index: usize,
    chunk: &mut chunks::ChunkWriter,
    pending_formulas: &mut Vec<CellRecord>,
    state: &Arc<(Mutex<SheetIndex>, Condvar)>,
    indexed_through_row: usize,
) -> Result<(), SidecarError> {
    let outline_rows: Vec<RowOutlineEntry> = chunk
        .rows()
        .iter()
        .filter(|row| row.outline_level.is_some() || row.collapsed)
        .map(|row| RowOutlineEntry {
            row: row.row,
            level: row.outline_level.unwrap_or(0),
            collapsed: row.collapsed,
            hidden: row.hidden,
        })
        .collect();
    let written = chunk.finish()?;
    let (lock, condition) = &**state;
    let mut index = lock
        .lock()
        .map_err(|_| SidecarError::Io("Worksheet index lock was poisoned.".into()))?;
    if let Some(place) = written {
        index.chunks.insert(chunk_index, place);
    }
    index.outline_rows.extend(outline_rows);
    if !pending_formulas.is_empty() {
        let room = MAX_FORMULA_CELLS.saturating_sub(index.formula_cells.len());
        if pending_formulas.len() > room {
            index.formula_truncated = true;
        }
        index
            .formula_cells
            .extend(pending_formulas.drain(..).take(room));
    }
    index.indexed_through_row = Some(indexed_through_row);
    condition.notify_all();
    Ok(())
}

/// What `<c t=>` says the value is.
#[derive(Clone, Copy, Default)]
enum CellType {
    SharedString,
    InlineString,
    /// A formula's text (`str`) or an error (`e`).
    Text,
    Boolean,
    /// `n`, no type, or one nobody knows.
    #[default]
    Number,
}

impl CellType {
    fn of(name: Option<&str>) -> Self {
        match name {
            Some("s") => Self::SharedString,
            Some("inlineStr") => Self::InlineString,
            Some("str") | Some("e") => Self::Text,
            Some("b") => Self::Boolean,
            _ => Self::Number,
        }
    }
}

#[derive(Default)]
pub(crate) struct CellBuilder {
    row: usize,
    column: usize,
    style_index: Option<usize>,
    cell_type: CellType,
    raw_value: String,
    formula: String,
    /// `formula` as the formula bar shows it.
    shown_formula: String,
    array_ref: Option<String>,
    /// Formula inherited from a shared-formula master (`<f t="shared" si/>`).
    shared_follower: bool,
    inline_text: String,
    inline_runs: Vec<RichRun>,
    current_run: Option<RichRun>,
}

impl CellBuilder {
    fn from_element(
        element: &BytesStart<'_>,
        fallback_row: usize,
        fallback_column: usize,
    ) -> Result<Self, SidecarError> {
        let [address, style, cell_type] = attribute_values(element, ["r", "s", "t"])?;
        let mut builder = Self::default();
        builder.place(address.as_deref(), fallback_row, fallback_column);
        builder.style_index = style.and_then(|value| value.parse::<usize>().ok());
        builder.cell_type = CellType::of(cell_type.as_deref());
        Ok(builder)
    }

    /// `<c r=>` is optional: an unaddressed cell sits one right of its
    /// predecessor. A malformed one degrades the same way instead of failing
    /// the whole open.
    fn place(&mut self, address: Option<&str>, fallback_row: usize, fallback_column: usize) {
        (self.row, self.column) = address
            .and_then(|address| parse_address(address).ok())
            .unwrap_or((fallback_row, fallback_column));
    }

    /// Takes over a plain cell, in place of the one before it: a new builder
    /// for each would allocate its texts anew.
    fn start(&mut self, cell: &PlainCell<'_>, fallback_row: usize, fallback_column: usize) {
        self.place(cell.address, fallback_row, fallback_column);
        self.style_index = cell.style.and_then(|value| value.parse::<usize>().ok());
        self.cell_type = CellType::of(cell.kind);
        self.formula.clear();
        self.formula.push_str(cell.formula.unwrap_or_default());
        self.raw_value.clear();
        self.raw_value.push_str(cell.value.unwrap_or_default());
    }

    /// The cell as the cache keeps it; None for one that shows nothing.
    fn finish<'a>(
        &'a mut self,
        shared_strings: &'a [SharedString],
        styled_xfs: &[bool],
        rich_image_cells: &HashSet<(usize, usize)>,
    ) -> Option<StoredCell<'a>> {
        let picture =
            !rich_image_cells.is_empty() && rich_image_cells.contains(&(self.row, self.column));
        let formula = if picture || self.formula.is_empty() {
            None
        } else {
            self.shown_formula.clear();
            self.shown_formula.push('=');
            self.shown_formula
                .push_str(&strip_future_function_markers(&self.formula));
            Some(self.shown_formula.as_str())
        };
        let raw_value = &mut self.raw_value;
        let mut rich = None;
        let value = match self.cell_type {
            // Resolved pictures replace cached text/errors and the renderer's
            // unsupported DISPIMG formula; the source XML remains untouched.
            _ if picture => None,
            // Empty <v/> or a stale index degrades to a valueless styled cell;
            // erroring here used to blank the whole sheet.
            CellType::SharedString => match raw_value
                .parse::<usize>()
                .ok()
                .and_then(|index| shared_strings.get(index))
            {
                Some(shared) => {
                    rich = shared.runs.as_deref();
                    Some(StoredValue::String(&shared.text))
                }
                None => None,
            },
            CellType::InlineString => {
                for run in &mut self.inline_runs {
                    normalize_cell_text(&mut run.text);
                }
                let runs = qualify_runs(std::mem::take(&mut self.inline_runs));
                if let Some(runs) = runs {
                    self.inline_runs = runs;
                    rich = Some(self.inline_runs.as_slice());
                }
                normalize_cell_text(&mut self.inline_text);
                Some(StoredValue::String(&self.inline_text))
            }
            CellType::Text => {
                normalize_cell_text(raw_value);
                Some(StoredValue::String(raw_value))
            }
            CellType::Boolean => Some(StoredValue::Boolean(raw_value == "1")),
            CellType::Number if raw_value.trim().is_empty() => None,
            // Real-world exporters write stray non-numeric values without a
            // type attribute (or pad them with whitespace — Excel still
            // reads those as numbers); degrade to text instead of failing
            // the sheet.
            CellType::Number => match raw_value.trim().parse::<f64>() {
                Ok(number) => Some(StoredValue::Number(number)),
                Err(_) => {
                    normalize_cell_text(raw_value);
                    Some(StoredValue::String(raw_value))
                }
            },
        };
        // Unknown indices keep the cell so a bad styles part can't drop data.
        let styled = self
            .style_index
            .is_some_and(|index| styled_xfs.get(index).copied().unwrap_or(true));
        if value.is_none() && formula.is_none() && !styled {
            return None;
        }
        // A <c> without s= uses cellXfs[0] (the Normal xf), which may differ
        // from the renderer's built-in default font.
        let style_index = Some(self.style_index.unwrap_or(0));
        Some(StoredCell {
            row: self.row,
            column: self.column,
            value,
            array_ref: formula.and(self.array_ref.as_deref()),
            formula,
            style_index,
            rich: rich.map(StoredRuns::Runs),
        })
    }
}

/// Excel stores post-2007 functions as `_xlfn.NAME` (worksheet-scope ones as
/// `_xlfn._xlws.NAME`) and LET/LAMBDA parameters as `_xlpm.PARAM`; its UI never
/// shows the markers. Strip them outside string literals, quoted sheet names,
/// and structured references so the formula bar and engine see the plain names
/// — the save side restores the markers on edited cells.
pub(crate) fn strip_future_function_markers(formula: &str) -> Cow<'_, str> {
    let has_marker = formula.contains('_')
        && formula.as_bytes().windows(6).any(|window| {
            window.eq_ignore_ascii_case(b"_xlfn.")
                || window.eq_ignore_ascii_case(b"_xlws.")
                || window.eq_ignore_ascii_case(b"_xlpm.")
        });
    if !has_marker {
        return Cow::Borrowed(formula);
    }
    let bytes = formula.as_bytes();
    let mut out = String::with_capacity(formula.len());
    let mut copied_from = 0;
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'"' || bytes[index] == b'\'' {
            let quote = bytes[index];
            index += 1;
            while index < bytes.len() {
                if bytes[index] == quote {
                    if bytes.get(index + 1) == Some(&quote) {
                        index += 2;
                    } else {
                        index += 1;
                        break;
                    }
                } else {
                    index += 1;
                }
            }
            continue;
        }
        if bytes[index] == b'[' {
            let mut depth = 0usize;
            while index < bytes.len() {
                if bytes[index] == b'[' {
                    depth += 1;
                } else if bytes[index] == b']' {
                    depth -= 1;
                    if depth == 0 {
                        index += 1;
                        break;
                    }
                }
                index += 1;
            }
            continue;
        }
        let start = index;
        let end = formula_name_end(formula, start);
        if end > start {
            let token = &formula[start..end];
            if token
                .get(..6)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlpm."))
            {
                let rest = &token[6..];
                let valid_param = !rest.is_empty()
                    && rest.chars().all(|character| {
                        character.is_alphanumeric() || matches!(character, '_' | '.' | '\\' | '$')
                    });
                if valid_param {
                    out.push_str(&formula[copied_from..start]);
                    out.push_str(rest);
                    copied_from = end;
                    index = end;
                    continue;
                }
            }
            let marker_len = if token
                .get(..12)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlfn._xlws."))
            {
                12
            } else if token
                .get(..6)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlfn."))
            {
                6
            } else if token
                .get(..6)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlws."))
            {
                6
            } else {
                0
            };
            let valid_name = marker_len > 0
                && !token[marker_len..].is_empty()
                && token[marker_len..].chars().all(|character| {
                    character.is_alphanumeric() || matches!(character, '_' | '.' | '\\' | '$')
                });
            let after = formula[end..].trim_start();
            if valid_name && after.starts_with('(') {
                out.push_str(&formula[copied_from..start]);
                out.push_str(&token[marker_len..]);
                copied_from = end;
                index = end;
                continue;
            }
            index = end;
            continue;
        }
        let Some(character) = formula[index..].chars().next() else {
            break;
        };
        index += character.len_utf8();
    }
    out.push_str(&formula[copied_from..]);
    Cow::Owned(out)
}

fn formula_name_end(formula: &str, start: usize) -> usize {
    let mut end = start;
    for (offset, character) in formula[start..].char_indices() {
        if !character.is_alphanumeric() && !matches!(character, '_' | '.' | '\\' | '$') {
            break;
        }
        end = start + offset + character.len_utf8();
    }
    end
}

/// `ref` of a `<f t="array">` element; None for ordinary formulas.
pub(crate) fn array_formula_ref<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<String>, SidecarError> {
    if attribute_value(reader, element, "t")?.as_deref() != Some("array") {
        return Ok(None);
    }
    attribute_value(reader, element, "ref")
}

/// `si` of a `<f t="shared">` element; None for ordinary formulas.
pub(crate) fn shared_formula_si<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<u32>, SidecarError> {
    if attribute_value(reader, element, "t")?.as_deref() != Some("shared") {
        return Ok(None);
    }
    Ok(attribute_value(reader, element, "si")?.and_then(|value| value.parse::<u32>().ok()))
}

fn is_true(value: &Option<String>) -> bool {
    value.as_deref().is_some_and(|v| v == "1" || v == "true")
}

fn is_false(value: &Option<String>) -> bool {
    value.as_deref().is_some_and(|v| v == "0" || v == "false")
}

/// Parse the worksheet-level protection from the XML already collected at
/// open for sheet metadata. The scan has consumed sheetData before returning.
pub(crate) fn read_sheet_protection(xml: &str) -> Result<SheetProtectionMetadata, SidecarError> {
    let mut reader = Reader::from_str(xml);
    let mut sheet_protection = None;
    let mut protected_ranges: Vec<ProtectedRangeInfo> = Vec::new();
    loop {
        match reader.read_event()? {
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "sheetProtection" =>
            {
                sheet_protection = Some(parse_sheet_protection(&reader, &element)?);
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "protectedRange" =>
            {
                if let (Some(name), Some(sqref)) = (
                    attribute_value(&reader, &element, "name")?,
                    attribute_value(&reader, &element, "sqref")?,
                ) {
                    // securityDescriptor carries per-user permissions the
                    // rewrite cannot preserve — treat like a password.
                    let has_password = attribute_value(&reader, &element, "password")?.is_some()
                        || attribute_value(&reader, &element, "hashValue")?.is_some()
                        || attribute_value(&reader, &element, "securityDescriptor")?.is_some();
                    protected_ranges.push(ProtectedRangeInfo {
                        name,
                        sqref,
                        has_password,
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if element.local_name().as_ref() == "securityDescriptor" =>
            {
                // The child-element form of the ACL, nested in the
                // protectedRange just pushed.
                if let Some(range) = protected_ranges.last_mut() {
                    range.has_password = true;
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    protected_ranges.truncate(1_000);
    Ok(SheetProtectionMetadata {
        sheet_protection,
        protected_ranges,
    })
}

/// Lock-style attributes default to 1 (not allowed); objects/scenarios and
/// the two select flags default to 0 (allowed).
pub(crate) fn parse_sheet_protection<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<SheetProtectionInfo, SidecarError> {
    let attr = |name: &str| attribute_value(reader, element, name);
    let allowed_unless_locked =
        |name: &str| -> Result<bool, SidecarError> { Ok(!is_true(&attr(name)?)) };
    let locked_unless_cleared =
        |name: &str| -> Result<bool, SidecarError> { Ok(is_false(&attr(name)?)) };
    let allow = SheetProtectionAllow {
        select_locked_cells: allowed_unless_locked("selectLockedCells")?,
        select_unlocked_cells: allowed_unless_locked("selectUnlockedCells")?,
        objects: allowed_unless_locked("objects")?,
        scenarios: allowed_unless_locked("scenarios")?,
        format_cells: locked_unless_cleared("formatCells")?,
        format_columns: locked_unless_cleared("formatColumns")?,
        format_rows: locked_unless_cleared("formatRows")?,
        insert_columns: locked_unless_cleared("insertColumns")?,
        insert_rows: locked_unless_cleared("insertRows")?,
        insert_hyperlinks: locked_unless_cleared("insertHyperlinks")?,
        delete_columns: locked_unless_cleared("deleteColumns")?,
        delete_rows: locked_unless_cleared("deleteRows")?,
        sort: locked_unless_cleared("sort")?,
        auto_filter: locked_unless_cleared("autoFilter")?,
        pivot_tables: locked_unless_cleared("pivotTables")?,
    };
    let password = match (attr("hashValue")?, attr("password")?) {
        (Some(hash_value), _) => Some(SheetPasswordHash::Hashed {
            algorithm_name: attr("algorithmName")?.unwrap_or_else(|| "SHA-512".to_owned()),
            hash_value,
            salt_value: attr("saltValue")?.unwrap_or_default(),
            spin_count: attr("spinCount")?
                .and_then(|value| value.parse::<u32>().ok())
                .unwrap_or(0),
        }),
        (None, Some(legacy)) => Some(SheetPasswordHash::Legacy { legacy }),
        (None, None) => None,
    };
    Ok(SheetProtectionInfo {
        protected: is_true(&attr("sheet")?),
        has_password: password.is_some(),
        allow,
        password,
    })
}

/// Trims filter criteria to what the wire schema accepts. Shared by the
/// worksheet's own autoFilter and a table part's.
pub(crate) fn clamp_filter_columns(columns: &mut Vec<FilterColumnCriteria>) {
    // Same wire caps as the save side's schema (1,000 columns, 10,000 values
    // of ≤32,767 units, 1-2 custom criteria) — an out-of-spec file loses the
    // offending entries, not the whole sheet.
    columns.truncate(1_000);
    for column in columns.iter_mut() {
        if let Some(values) = column.values.as_mut() {
            values.truncate(10_000);
            for value in values {
                truncate_utf16_units(value, 32_767);
            }
        }
        if let Some(customs) = column.customs.as_mut() {
            customs.filters.truncate(2);
        }
        // The wire schema (main-process validation) accepts only the OOXML
        // comparison enum; a foreign writer's token would fail the whole
        // range read, so drop the unrepresentable comparison block instead.
        let has_unknown_operator = column.customs.as_ref().is_some_and(|customs| {
            customs.filters.iter().any(|item| {
                item.operator.as_deref().is_some_and(|operator| {
                    !matches!(
                        operator,
                        "equal"
                            | "notEqual"
                            | "greaterThan"
                            | "greaterThanOrEqual"
                            | "lessThan"
                            | "lessThanOrEqual"
                    )
                })
            })
        });
        if has_unknown_operator
            || column
                .customs
                .as_ref()
                .is_some_and(|customs| customs.filters.is_empty())
        {
            column.customs = None;
        }
    }
    columns.retain(|column| {
        column.col_id <= 16_383
            && (column.values.is_some() || column.blank || column.customs.is_some())
    });
}
