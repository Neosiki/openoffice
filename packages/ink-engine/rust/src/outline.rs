//! The filled outline of a pen stroke and the width at each of its points.
//!
//! Adapted from the whiteboard engine's `packages/whiteboard-engine/rust/src/stroke.rs`
//! (this repository, Apache-2.0): the same pressure curve and the same offsetting along
//! averaged normals. The input here is already smoothed, so the extra streamline pass of
//! the original is left out, and the ends get round caps (pens) or stay flat (highlighter).

use crate::geom::Point;
use std::f64::consts::PI;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    /// Width follows the pen's pressure.
    Fountain,
    /// Even width, round ends.
    Ballpoint,
    /// Even width, flat ends.
    Highlighter,
}

impl Tool {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "fountain" => Some(Self::Fountain),
            "ballpoint" => Some(Self::Ballpoint),
            "highlighter" => Some(Self::Highlighter),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Outline {
    /// Closed polygon (the last point joins the first). Fill it with the nonzero rule.
    pub polygon: Vec<Point>,
    /// Width at each input point, in input order (one per input point).
    pub widths: Vec<f64>,
}

/// Segments in each half circle of a round end or a dot.
const CAP_SEGMENTS: usize = 8;

/// Width of a fountain pen at `pressure` (0..1) for a pen of `width`: `width` at full pressure.
pub fn fountain_width(width: f64, pressure: f64) -> f64 {
    let pressure = if pressure.is_finite() {
        pressure.clamp(0.05, 1.0)
    } else {
        0.5
    };
    (width * (0.4 + 0.6 * pressure)).max(width.min(0.5))
}

/// `points` are `[x, y, pressure]`. Pressure counts only for the fountain pen with
/// `use_pressure` (pens and fingers that report no pressure draw an even line).
pub fn stroke_outline(points: &[[f64; 3]], width: f64, tool: Tool, use_pressure: bool) -> Outline {
    if points.is_empty() || !width.is_finite() || width <= 0.0 {
        return Outline::default();
    }
    let widths: Vec<f64> = points
        .iter()
        .map(|p| match tool {
            Tool::Fountain if use_pressure => fountain_width(width, p[2]),
            _ => width,
        })
        .collect();

    // Merge repeated points, keeping the widest width among them.
    let mut centers: Vec<Point> = Vec::with_capacity(points.len());
    let mut radii: Vec<f64> = Vec::with_capacity(points.len());
    for (p, w) in points.iter().zip(&widths) {
        let c = Point::new(p[0], p[1]);
        if !c.is_finite() {
            continue;
        }
        let r = w * 0.5;
        if let Some(last) = centers.last()
            && last.distance(c) < 1e-2
        {
            let lr = radii.last_mut().expect("radii follow centers");
            *lr = lr.max(r);
            continue;
        }
        centers.push(c);
        radii.push(r);
    }

    let polygon = match centers.len() {
        0 => Vec::new(),
        1 => circle(centers[0], radii[0]),
        _ => ribbon(&centers, &radii, tool != Tool::Highlighter),
    };
    Outline { polygon, widths }
}

fn circle(c: Point, r: f64) -> Vec<Point> {
    let n = CAP_SEGMENTS * 2;
    (0..n)
        .map(|k| {
            let a = 2.0 * PI * k as f64 / n as f64;
            Point::new(c.x + r * a.cos(), c.y + r * a.sin())
        })
        .collect()
}

fn ribbon(centers: &[Point], radii: &[f64], round: bool) -> Vec<Point> {
    let n = centers.len();
    let mut left = Vec::with_capacity(n);
    let mut right = Vec::with_capacity(n);
    let mut normals = Vec::with_capacity(n);
    for i in 0..n {
        let (a, b) = if i == 0 {
            (centers[0], centers[1])
        } else if i == n - 1 {
            (centers[n - 2], centers[n - 1])
        } else {
            (centers[i - 1], centers[i + 1])
        };
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let len = dx.hypot(dy);
        let normal = if len > 1e-9 {
            (-dy / len, dx / len)
        } else {
            (0.0, 1.0)
        };
        let c = centers[i];
        let r = radii[i];
        left.push(Point::new(c.x + normal.0 * r, c.y + normal.1 * r));
        right.push(Point::new(c.x - normal.0 * r, c.y - normal.1 * r));
        normals.push(normal);
    }

    let mut poly = Vec::with_capacity(n * 2 + CAP_SEGMENTS * 2);
    poly.extend_from_slice(&left);
    if round {
        // From the left side around the tip to the right side.
        cap(&mut poly, centers[n - 1], radii[n - 1], normals[n - 1], 0.0);
    }
    poly.extend(right.into_iter().rev());
    if round {
        // From the right side around the tail back to the left side.
        cap(&mut poly, centers[0], radii[0], normals[0], PI);
    }
    poly
}

/// Half circle between the two sides, without its two end points (already in the polygon).
fn cap(poly: &mut Vec<Point>, c: Point, r: f64, normal: (f64, f64), offset: f64) {
    let start = normal.1.atan2(normal.0) - offset;
    for k in 1..CAP_SEGMENTS {
        let a = start - PI * k as f64 / CAP_SEGMENTS as f64;
        poly.push(Point::new(c.x + r * a.cos(), c.y + r * a.sin()));
    }
}
