//! Fewer points for the same line (Ramer–Douglas–Peucker).
//!
//! Ported from `rdp_indices` in PaperCraft's `crates/geom/src/lib.rs` (Alyx Labs and the
//! PaperCraft contributors, MIT OR Apache-2.0, https://github.com/Alyx-Labs/PaperCraft);
//! see NOTICE. Changes: the work stack has no size cap, and the farthest distance starts at
//! zero (a point is kept only when it lies farther than `epsilon`, so the result is the same).

use crate::geom::{Point, distance_to_segment};

/// Indices of the points to keep, in order: the ends always, and every point that lies
/// farther than `epsilon` from the line the kept points would draw.
pub fn simplify_indices(points: &[Point], epsilon: f64) -> Vec<usize> {
    let n = points.len();
    if n <= 2 || !epsilon.is_finite() || epsilon <= 0.0 {
        return (0..n).collect();
    }
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    let mut stack = vec![(0usize, n - 1)];
    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }
        let (a, b) = (points[start], points[end]);
        let mut far = 0.0_f64;
        let mut far_index = start;
        for (i, &p) in points.iter().enumerate().take(end).skip(start + 1) {
            let (d, _) = distance_to_segment(p, a, b);
            if d.is_finite() && d > far {
                far = d;
                far_index = i;
            }
        }
        if far > epsilon {
            keep[far_index] = true;
            stack.push((start, far_index));
            stack.push((far_index, end));
        }
    }
    keep.iter()
        .enumerate()
        .filter_map(|(i, &k)| k.then_some(i))
        .collect()
}
