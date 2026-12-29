//! Which Drive files the phone can open, and how. The same rules as
//! `packages/google-drive/src/formats.ts`: files download as they are, Google's own documents have
//! nothing to download and are exported to the matching Office format.

use crate::storage::MobileDocFormat;
use serde::Serialize;

pub const FOLDER_MIME: &str = "application/vnd.google-apps.folder";
pub const SHORTCUT_MIME: &str = "application/vnd.google-apps.shortcut";
const GOOGLE_PREFIX: &str = "application/vnd.google-apps.";

const GOOGLE_EXPORTS: &[(&str, MobileDocFormat)] = &[
    ("application/vnd.google-apps.document", MobileDocFormat::Docx),
    ("application/vnd.google-apps.spreadsheet", MobileDocFormat::Xlsx),
    ("application/vnd.google-apps.presentation", MobileDocFormat::Pptx),
];

/// How the app gets a file's bytes, and the format they are in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenPlan {
    Download(MobileDocFormat),
    Export(MobileDocFormat),
    None,
}

pub fn is_google_native(mime: &str) -> bool {
    mime.starts_with(GOOGLE_PREFIX)
}

pub fn open_plan(name: &str, mime: &str) -> OpenPlan {
    if let Some((_, format)) = GOOGLE_EXPORTS.iter().find(|(m, _)| *m == mime) {
        return OpenPlan::Export(*format);
    }
    if is_google_native(mime) {
        return OpenPlan::None;
    }
    MobileDocFormat::from_known_name(name).map_or(OpenPlan::None, OpenPlan::Download)
}

/// What kind of row a file is, for its icon.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryKind {
    /// The format it opens in; `None` when the phone cannot open it.
    pub format: Option<MobileDocFormat>,
    /// Google's own document: opens as an Office copy and is saved to a new Office file.
    pub google: bool,
}

pub fn entry_kind(name: &str, mime: &str) -> EntryKind {
    match open_plan(name, mime) {
        OpenPlan::Download(format) => EntryKind { format: Some(format), google: false },
        OpenPlan::Export(format) => EntryKind { format: Some(format), google: true },
        OpenPlan::None => EntryKind { format: None, google: is_google_native(mime) },
    }
}

/// `name` ending in the extension its bytes really have.
pub fn name_with_ext(name: &str, format: MobileDocFormat) -> String {
    if MobileDocFormat::from_known_name(name) == Some(format) {
        name.to_string()
    } else {
        format!("{name}.{}", format.ext())
    }
}

/// `name` with ` suffix` before its extension.
pub fn copy_name(name: &str, suffix: &str) -> String {
    match name.rfind('.') {
        Some(dot) if dot > 0 => format!("{} {suffix}{}", &name[..dot], &name[dot..]),
        _ => format!("{name} {suffix}"),
    }
}

/// The type sent with an upload. Formats Drive has no name for go as plain bytes, as on the PC.
pub fn upload_mime(format: MobileDocFormat) -> &'static str {
    use MobileDocFormat::*;
    match format {
        Docx | Xlsx | Pptx | Pdf | Md | Txt | Csv | Html => format.mime(),
        _ => "application/octet-stream",
    }
}

/// Drive's id shape. Ids go into addresses, file names and rows.
pub fn is_drive_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The most picked files one round hands on (`MAX_PICKED_FILES` on the PC).
pub const MAX_PICKED_FILES: usize = 200;

/// The ids in Google's `picked_file_ids`: each checked, no duplicates.
pub fn picked_file_ids(raw: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for id in raw.unwrap_or_default().split(',').map(str::trim) {
        if out.len() >= MAX_PICKED_FILES {
            break;
        }
        if is_drive_id(id) && !out.iter().any(|known| known == id) {
            out.push(id.to_string());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_follow_the_type_then_the_name() {
        let doc = "application/vnd.google-apps.document";
        assert_eq!(open_plan("계획.pdf", doc), OpenPlan::Export(MobileDocFormat::Docx));
        assert_eq!(open_plan("설문", "application/vnd.google-apps.form"), OpenPlan::None);
        assert_eq!(open_plan("a.HWPX", "x/y"), OpenPlan::Download(MobileDocFormat::Hwpx));
        assert_eq!(open_plan("a.zip", "application/zip"), OpenPlan::None);
        assert_eq!(open_plan("folder.md", FOLDER_MIME), OpenPlan::None);
    }

    #[test]
    fn names_keep_or_get_their_extension() {
        assert_eq!(name_with_ext("회의록", MobileDocFormat::Docx), "회의록.docx");
        assert_eq!(name_with_ext("a.markdown", MobileDocFormat::Md), "a.markdown");
        assert_eq!(name_with_ext("v1.2", MobileDocFormat::Xlsx), "v1.2.xlsx");
        assert_eq!(copy_name("보고서.hwp", "사본"), "보고서 사본.hwp");
        assert_eq!(copy_name(".env", "copy"), ".env copy");
    }

    #[test]
    fn picked_ids_are_checked_and_unique() {
        assert_eq!(picked_file_ids(Some("a_1, b-2,a_1,../x,,")), ["a_1", "b-2"]);
        assert!(picked_file_ids(None).is_empty());
        let many: Vec<String> = (0..300).map(|n| format!("id{n}")).collect();
        assert_eq!(picked_file_ids(Some(&many.join(","))).len(), MAX_PICKED_FILES);
    }
}
