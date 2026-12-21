//! Deterministic on-device document scan processing engine.
//!
//! Phase 1 provides perspective rectification, fine and 90-degree rotation,
//! EXIF orientation normalization, four look presets (original, clear, gray,
//! black-and-white), quality-based resizing/JPEG encoding, thumbnail
//! generation, classical document corner detection, and canonical cache keys.
//!
//! Phase 2 source/page settings (`kind = book`, `layout = spread`, `split`,
//! `finger = true`, `part != whole`) are accepted and serialized cleanly, and
//! are processed as a single document page until Phase 2 without emitting false
//! failure diagnostics.

mod bitmap;
mod codec;
mod detect;
mod geometry;
mod key;
mod looks;

use crate::looks::ProcessedPixels;
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Current serialized schema version for [`SourceSettings`] and [`PageSettings`].
pub const SETTINGS_FORMAT_VERSION: u32 = 1;

/// Maximum fine rotation angle in degrees (inclusive).
pub const MAX_FINE_ROTATION_DEG: f64 = 45.0;

/// Maximum long side in pixels for [`Quality::Balanced`].
pub const BALANCED_MAX_LONG_SIDE: u32 = 2400;
/// JPEG quality for [`Quality::Balanced`].
pub const BALANCED_JPEG_QUALITY: u8 = 85;

/// Maximum long side in pixels for [`Quality::Compact`].
pub const COMPACT_MAX_LONG_SIDE: u32 = 1600;
/// JPEG quality for [`Quality::Compact`].
pub const COMPACT_JPEG_QUALITY: u8 = 75;

/// JPEG quality used when [`Quality::Original`] requires re-encoding (e.g. rotated/cropped).
pub const ORIGINAL_REENCODE_JPEG_QUALITY: u8 = 92;

/// Default JPEG quality for [`thumbnail`].
pub const THUMBNAIL_JPEG_QUALITY: u8 = 80;

fn default_format_version() -> u32 {
    SETTINGS_FORMAT_VERSION
}

/// Processing kind for a captured source image.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceKind {
    #[default]
    Document,
    /// Accepted in Phase 1; book-specific dewarp and finger removal run in Phase 2.
    Book,
}

/// Finalized page layout for a source image.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PageLayout {
    #[default]
    Single,
    /// Accepted in Phase 1; two-page splitting runs in Phase 2.
    Spread,
}

/// Reading order for two-page spreads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SpreadOrder {
    #[default]
    LeftFirst,
    RightFirst,
}

/// Normalized split line separating left and right pages in a spread (`0.0..=1.0`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitLine {
    pub top_x: f64,
    pub bottom_x: f64,
}

impl SplitLine {
    pub const fn vertical(x: f64) -> Self {
        Self {
            top_x: x,
            bottom_x: x,
        }
    }
}

/// Which region of a source image a page represents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PagePart {
    #[default]
    Whole,
    /// Accepted in Phase 1; spread slicing runs in Phase 2.
    Left,
    /// Accepted in Phase 1; spread slicing runs in Phase 2.
    Right,
}

/// Visual appearance preset applied to a scanned page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Look {
    #[default]
    Original,
    Clear,
    Gray,
    Bw,
}

/// Output resolution and JPEG compression preset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    #[default]
    Original,
    Balanced,
    Compact,
}

/// Clockwise 90-degree rotation steps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Rotation90 {
    #[default]
    Deg0 = 0,
    Deg90 = 90,
    Deg180 = 180,
    Deg270 = 270,
}

impl Rotation90 {
    pub const fn degrees(self) -> u16 {
        self as u16
    }

    pub const fn from_degrees(deg: u16) -> Option<Self> {
        match deg {
            0 => Some(Self::Deg0),
            90 => Some(Self::Deg90),
            180 => Some(Self::Deg180),
            270 => Some(Self::Deg270),
            _ => None,
        }
    }
}

impl Serialize for Rotation90 {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u16(self.degrees())
    }
}

impl<'de> Deserialize<'de> for Rotation90 {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let deg = u16::deserialize(deserializer)?;
        Self::from_degrees(deg).ok_or_else(|| {
            serde::de::Error::custom(format!(
                "invalid rotation90 value {deg}: expected 0, 90, 180, or 270"
            ))
        })
    }
}

/// Normalized 2D point in `[0.0, 1.0]` relative to the EXIF-upright source image.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Point {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
}

/// Four document corners ordered clockwise from top-left:
/// `[top_left, top_right, bottom_right, bottom_left]`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quad {
    pub top_left: Point,
    pub top_right: Point,
    pub bottom_right: Point,
    pub bottom_left: Point,
}

impl Quad {
    pub const fn full_frame() -> Self {
        Self {
            top_left: Point::new(0.0, 0.0),
            top_right: Point::new(1.0, 0.0),
            bottom_right: Point::new(1.0, 1.0),
            bottom_left: Point::new(0.0, 1.0),
        }
    }

    pub const fn corners(&self) -> [Point; 4] {
        [
            self.top_left,
            self.top_right,
            self.bottom_right,
            self.bottom_left,
        ]
    }
}

/// Per-source processing settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSettings {
    #[serde(default = "default_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub kind: SourceKind,
    #[serde(default)]
    pub layout: PageLayout,
    #[serde(default)]
    pub split: Option<SplitLine>,
    #[serde(default)]
    pub finger: bool,
    #[serde(default)]
    pub order: SpreadOrder,
}

impl Default for SourceSettings {
    fn default() -> Self {
        Self {
            format_version: SETTINGS_FORMAT_VERSION,
            kind: SourceKind::Document,
            layout: PageLayout::Single,
            split: None,
            finger: false,
            order: SpreadOrder::LeftFirst,
        }
    }
}

impl SourceSettings {
    fn is_default_processing(&self) -> bool {
        self.kind == SourceKind::Document
            && self.layout == PageLayout::Single
            && self.split.is_none()
            && !self.finger
    }
}

/// Per-page processing settings layered on top of an immutable source image.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSettings {
    #[serde(default = "default_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub part: PagePart,
    #[serde(default)]
    pub quad: Option<Quad>,
    #[serde(default)]
    pub fine_rotation: f64,
    #[serde(default)]
    pub rotation90: Rotation90,
    #[serde(default)]
    pub look: Look,
}

impl Default for PageSettings {
    fn default() -> Self {
        Self {
            format_version: SETTINGS_FORMAT_VERSION,
            part: PagePart::Whole,
            quad: None,
            fine_rotation: 0.0,
            rotation90: Rotation90::Deg0,
            look: Look::Original,
        }
    }
}

impl PageSettings {
    fn is_default_processing(&self) -> bool {
        self.part == PagePart::Whole
            && self.quad.is_none()
            && key::quantize_millidegrees(self.fine_rotation) == 0
            && self.rotation90 == Rotation90::Deg0
            && self.look == Look::Original
    }
}

/// Diagnostic flags returned alongside rendered image bytes.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderDiagnostics {
    pub dewarp_failed: bool,
    pub split_failed: bool,
    pub finger_over_text: bool,
    pub possible_duplicate: bool,
    pub passthrough: bool,
    pub width: u32,
    pub height: u32,
}

/// Output of [`render`] and [`thumbnail`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderOutput {
    pub bytes: Vec<u8>,
    pub diagnostics: RenderDiagnostics,
}

/// Result of [`detect_document`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentDetection {
    pub quad: Quad,
    pub confidence: f64,
    pub found: bool,
}

/// Errors returned by scan engine operations.
#[derive(Debug, Error)]
pub enum ScanError {
    #[error("unsupported image format: {0}")]
    UnsupportedFormat(String),
    #[error("damaged or unreadable image: {0}")]
    DamagedImage(String),
    #[error("image dimensions exceed processing limit: {width}x{height}")]
    TooLarge { width: u32, height: u32 },
    #[error("unsupported settings format version: {0}")]
    UnsupportedFormatVersion(u32),
    #[error("invalid setting: {0}")]
    InvalidSetting(String),
    #[error("failed to encode output JPEG: {0}")]
    EncodeFailed(String),
}

fn validate_settings(source: &SourceSettings, page: &PageSettings) -> Result<(), ScanError> {
    if source.format_version != SETTINGS_FORMAT_VERSION {
        return Err(ScanError::UnsupportedFormatVersion(source.format_version));
    }
    if page.format_version != SETTINGS_FORMAT_VERSION {
        return Err(ScanError::UnsupportedFormatVersion(page.format_version));
    }
    if !page.fine_rotation.is_finite()
        || page.fine_rotation < -MAX_FINE_ROTATION_DEG
        || page.fine_rotation > MAX_FINE_ROTATION_DEG
    {
        return Err(ScanError::InvalidSetting(format!(
            "fineRotation must be within [-{MAX_FINE_ROTATION_DEG}, {MAX_FINE_ROTATION_DEG}], got {}",
            page.fine_rotation
        )));
    }
    if let Some(split) = source.split
        && (!split.top_x.is_finite()
            || !split.bottom_x.is_finite()
            || split.top_x <= 0.0
            || split.top_x >= 1.0
            || split.bottom_x <= 0.0
            || split.bottom_x >= 1.0)
    {
        return Err(ScanError::InvalidSetting(
            "split line x coordinates must be strictly within (0.0, 1.0)".to_string(),
        ));
    }
    if let Some(quad) = &page.quad {
        geometry::validate_quad(quad)?;
    }
    Ok(())
}

fn process_pixels(
    source_bytes: &[u8],
    _source: &SourceSettings,
    page: &PageSettings,
) -> Result<ProcessedPixels, ScanError> {
    let mut rgb = codec::decode_upright_rgb(source_bytes)?;

    if let Some(quad) = &page.quad {
        rgb = geometry::warp_perspective(&rgb, quad)?;
    }

    let mdeg = key::quantize_millidegrees(page.fine_rotation);
    if mdeg != 0 {
        rgb = geometry::rotate_fine(&rgb, mdeg);
    }

    if page.rotation90 != Rotation90::Deg0 {
        rgb = rgb.rotate90(page.rotation90);
    }

    let processed = match page.look {
        Look::Original => ProcessedPixels::Rgb(rgb),
        Look::Clear => ProcessedPixels::Rgb(looks::apply_clear(&rgb)),
        Look::Gray => ProcessedPixels::Luma(looks::apply_gray(&rgb)),
        Look::Bw => ProcessedPixels::Luma(looks::apply_bw(&rgb)),
    };
    Ok(processed)
}

fn encode_processed(processed: &ProcessedPixels, jpeg_quality: u8) -> Result<Vec<u8>, ScanError> {
    match processed {
        ProcessedPixels::Rgb(rgb) => codec::encode_jpeg_rgb(rgb, jpeg_quality),
        ProcessedPixels::Luma(luma) => codec::encode_jpeg_luma(luma, jpeg_quality),
    }
}

/// Renders a page from `source_bytes` according to `source`, `page`, and `quality`.
///
/// When all settings are at their initial defaults and `quality == Quality::Original`,
/// returns `source_bytes` verbatim (with `diagnostics.passthrough == true`) after
/// validating the image header.
pub fn render(
    source_bytes: &[u8],
    source: &SourceSettings,
    page: &PageSettings,
    quality: Quality,
) -> Result<RenderOutput, ScanError> {
    validate_settings(source, page)?;

    if source.is_default_processing()
        && page.is_default_processing()
        && quality == Quality::Original
    {
        let header = codec::inspect_header(source_bytes)?;
        let (width, height) = header.upright_dimensions();
        return Ok(RenderOutput {
            bytes: source_bytes.to_vec(),
            diagnostics: RenderDiagnostics {
                passthrough: true,
                width,
                height,
                ..RenderDiagnostics::default()
            },
        });
    }

    let mut processed = process_pixels(source_bytes, source, page)?;
    let jpeg_quality = match quality {
        Quality::Original => ORIGINAL_REENCODE_JPEG_QUALITY,
        Quality::Balanced => {
            processed = processed.downscale_to_max_long_side(BALANCED_MAX_LONG_SIDE);
            BALANCED_JPEG_QUALITY
        }
        Quality::Compact => {
            processed = processed.downscale_to_max_long_side(COMPACT_MAX_LONG_SIDE);
            COMPACT_JPEG_QUALITY
        }
    };

    let (width, height) = processed.dimensions();
    let bytes = encode_processed(&processed, jpeg_quality)?;
    Ok(RenderOutput {
        bytes,
        diagnostics: RenderDiagnostics {
            passthrough: false,
            width,
            height,
            ..RenderDiagnostics::default()
        },
    })
}

/// Renders an upright JPEG thumbnail bounded by `max_long_side` without upscaling.
pub fn thumbnail(
    source_bytes: &[u8],
    source: &SourceSettings,
    page: &PageSettings,
    max_long_side: u32,
) -> Result<RenderOutput, ScanError> {
    validate_settings(source, page)?;
    if max_long_side == 0 {
        return Err(ScanError::InvalidSetting(
            "thumbnail max_long_side must be >= 1".to_string(),
        ));
    }

    let processed =
        process_pixels(source_bytes, source, page)?.downscale_to_max_long_side(max_long_side);
    let (width, height) = processed.dimensions();
    let bytes = encode_processed(&processed, THUMBNAIL_JPEG_QUALITY)?;
    Ok(RenderOutput {
        bytes,
        diagnostics: RenderDiagnostics {
            passthrough: false,
            width,
            height,
            ..RenderDiagnostics::default()
        },
    })
}

/// Detects the primary document quadrilateral in an image using classical vision.
pub fn detect_document(image_bytes: &[u8]) -> Result<DocumentDetection, ScanError> {
    let rgb = codec::decode_upright_rgb(image_bytes)?;
    Ok(detect::detect_document_from_rgb(&rgb))
}

/// Returns the canonical 64-character lowercase hex SHA-256 cache key for OCR
/// results tied to `(source_sha256, source, page)`.
pub fn cache_key(source_sha256: &str, source: &SourceSettings, page: &PageSettings) -> String {
    key::compute_cache_key(source_sha256, source, page)
}

/// Returns the canonical 64-character lowercase hex SHA-256 cache key for rendered
/// JPEG output tied to `(source_sha256, source, page, quality)`.
pub fn render_cache_key(
    source_sha256: &str,
    source: &SourceSettings,
    page: &PageSettings,
    quality: Quality,
) -> String {
    key::compute_render_cache_key(source_sha256, source, page, quality)
}
