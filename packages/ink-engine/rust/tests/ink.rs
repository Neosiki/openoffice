//! Behaviour of every part of the ink engine, through its public Rust API.

use ink_engine::erase::{InkPath, Target, erase_parts, hit_targets};
use ink_engine::geom::Point;
use ink_engine::group::{GroupOptions, GroupStroke, plan_groups};
use ink_engine::lasso::lasso_select;
use ink_engine::outline::{Tool, stroke_outline};
use ink_engine::shape::{Shape, ShapeOptions, recognize_shape, straight_line};
use ink_engine::simplify::simplify_indices;
use ink_engine::smooth::{Smoother, Strength, smooth_stroke};

fn p(x: f64, y: f64) -> Point {
    Point::new(x, y)
}

/// A wobbly horizontal line sampled at 120 Hz: `[x, y, t_ms, pressure]`.
fn wobbly_line(n: usize) -> Vec<[f64; 4]> {
    (0..n)
        .map(|i| {
            let x = i as f64 * 3.0;
            let wobble = if i % 2 == 0 { 1.5 } else { -1.5 };
            [x, 100.0 + wobble, i as f64 * 8.0, 0.5]
        })
        .collect()
}

fn roughness(ys: &[f64]) -> f64 {
    ys.windows(3)
        .map(|w| (w[0] - 2.0 * w[1] + w[2]).abs())
        .sum::<f64>()
        / ys.len() as f64
}

// ---------- smoothing ----------

#[test]
fn smoothing_reduces_wobble_and_reaches_the_pen_up_point() {
    let raw = wobbly_line(60);
    let out = smooth_stroke(&raw, Strength::Medium, 1.0);
    assert!(out.len() >= raw.len() / 2);
    let raw_ys: Vec<f64> = raw.iter().map(|s| s[1]).collect();
    let out_ys: Vec<f64> = out.iter().map(|s| s.y).collect();
    assert!(roughness(&out_ys) < roughness(&raw_ys) * 0.5);
    let last = out.last().unwrap();
    let end = raw.last().unwrap();
    assert!((last.x - end[0]).abs() < 2.0 && (last.y - end[1]).abs() < 2.5);
    assert!(
        out.iter()
            .all(|s| s.x.is_finite() && s.y.is_finite() && s.pressure.is_finite())
    );
}

#[test]
fn stronger_smoothing_is_smoother() {
    let raw = wobbly_line(60);
    let ys = |s: Strength| -> f64 {
        let out = smooth_stroke(&raw, s, 1.0);
        roughness(&out.iter().map(|q| q.y).collect::<Vec<_>>())
    };
    assert!(ys(Strength::High) <= ys(Strength::Low));
}

#[test]
fn prediction_closes_the_gap_to_the_pen() {
    // 600 px/s at 120 Hz: the smoothed line trails the pen, the prediction catches up
    let mut s = Smoother::new(Strength::Medium, 1.0);
    s.begin(0.0, 0.0, 0.0, 0.5);
    let mut last = 0.0;
    for i in 1..60 {
        if let Some(q) = s.extend(i as f64 * 5.0, 0.0, i as f64 * 8.33, 0.5).last() {
            last = q.x;
        }
    }
    let predicted = s.predict().last().unwrap().x;
    assert!(295.0 - last < 20.0, "{last}");
    assert!(295.0 - predicted < 1.0, "{predicted}");
}

#[test]
fn smoother_survives_pauses_duplicates_and_time_going_back() {
    let mut s = Smoother::new(Strength::Medium, 1.0);
    let mut all = s.begin(0.0, 0.0, 0.0, 0.5);
    all.extend(s.extend(5.0, 0.0, 8.0, 0.5));
    all.extend(s.extend(5.0, 0.0, 8.0, 0.5)); // duplicate
    all.extend(s.extend(10.0, 0.0, 4.0, 0.5)); // time went back
    all.extend(s.extend(15.0, 0.0, 900.0, 0.5)); // long pause
    let predicted = s.predict();
    assert!(!predicted.is_empty());
    all.extend(s.finish(20.0, 0.0, 910.0, 0.5));
    assert!(all.len() >= 4);
    assert!(all.windows(2).all(|w| w[1].t >= w[0].t));
    assert!((all.last().unwrap().x - 20.0).abs() < 1.5);
    // a fresh stroke after finishing
    let again = s.begin(50.0, 50.0, 1000.0, 0.3);
    assert_eq!(again.len(), 1);
    assert!((again[0].x - 50.0).abs() < 1e-9);
}

#[test]
fn smoother_handles_a_single_tap() {
    let mut s = Smoother::new(Strength::Low, 1.0);
    let mut all = s.begin(3.0, 4.0, 0.0, 0.7);
    all.extend(s.finish(3.0, 4.0, 0.0, 0.7));
    assert!(!all.is_empty());
    assert!(
        all.iter()
            .all(|q| (q.x - 3.0).abs() < 1e-6 && (q.y - 4.0).abs() < 1e-6)
    );
    assert!(s.predict().is_empty());
}

// ---------- outlines ----------

#[test]
fn fountain_width_follows_pressure_and_ballpoint_does_not() {
    let pts = [[0.0, 0.0, 0.1], [20.0, 0.0, 0.5], [40.0, 0.0, 1.0]];
    let f = stroke_outline(&pts, 4.0, Tool::Fountain, true);
    assert_eq!(f.widths.len(), 3);
    assert!(f.widths[0] < f.widths[1] && f.widths[1] < f.widths[2]);
    assert!((f.widths[2] - 4.0).abs() < 1e-9);
    let b = stroke_outline(&pts, 4.0, Tool::Ballpoint, true);
    assert!(b.widths.iter().all(|w| (w - 4.0).abs() < 1e-9));
    let no_pressure = stroke_outline(&pts, 4.0, Tool::Fountain, false);
    assert!(no_pressure.widths.iter().all(|w| (w - 4.0).abs() < 1e-9));
    assert!(f.polygon.len() >= 6 && b.polygon.len() >= 6);
}

#[test]
fn round_caps_reach_past_the_ends_and_highlighter_ends_flat() {
    let pts = [[0.0, 0.0, 0.5], [40.0, 0.0, 0.5]];
    let b = stroke_outline(&pts, 4.0, Tool::Ballpoint, true);
    let min_x = b.polygon.iter().map(|q| q.x).fold(f64::INFINITY, f64::min);
    let max_x = b
        .polygon
        .iter()
        .map(|q| q.x)
        .fold(f64::NEG_INFINITY, f64::max);
    assert!((min_x + 2.0).abs() < 0.05 && (max_x - 42.0).abs() < 0.05);
    let h = stroke_outline(&pts, 10.0, Tool::Highlighter, true);
    let hmin = h.polygon.iter().map(|q| q.x).fold(f64::INFINITY, f64::min);
    let hmax = h
        .polygon
        .iter()
        .map(|q| q.x)
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(hmin.abs() < 1e-9 && (hmax - 40.0).abs() < 1e-9);
    let hy = h.polygon.iter().map(|q| q.y.abs()).fold(0.0, f64::max);
    assert!((hy - 5.0).abs() < 1e-9);
}

#[test]
fn a_dot_is_a_circle_and_duplicates_keep_their_widths() {
    let dot = stroke_outline(&[[10.0, 10.0, 0.5]], 6.0, Tool::Ballpoint, true);
    assert_eq!(dot.widths, vec![6.0]);
    assert!(dot.polygon.len() >= 12);
    assert!(
        dot.polygon
            .iter()
            .all(|q| (q.distance(p(10.0, 10.0)) - 3.0).abs() < 1e-9)
    );
    let same = stroke_outline(
        &[[1.0, 1.0, 0.5], [1.0, 1.0, 0.5]],
        2.0,
        Tool::Fountain,
        false,
    );
    assert_eq!(same.widths.len(), 2);
    assert!(
        same.polygon
            .iter()
            .all(|q| (q.distance(p(1.0, 1.0)) - 1.0).abs() < 1e-9)
    );
    assert!(
        stroke_outline(&[], 2.0, Tool::Fountain, true)
            .polygon
            .is_empty()
    );
}

// ---------- simplify ----------

#[test]
fn simplify_keeps_corners_and_ends() {
    let mut pts = Vec::new();
    for i in 0..=20 {
        pts.push(p(i as f64, 0.0));
    }
    for i in 1..=20 {
        pts.push(p(20.0, i as f64));
    }
    let kept = simplify_indices(&pts, 0.5);
    assert_eq!(kept, vec![0, 20, 40]);
    assert_eq!(simplify_indices(&pts[..2], 0.5), vec![0, 1]);
    assert_eq!(simplify_indices(&[], 0.5), Vec::<usize>::new());
}

// ---------- shapes ----------

fn ring(n: usize, f: impl Fn(f64) -> Point) -> Vec<Point> {
    (0..=n).map(|i| f(i as f64 / n as f64)).collect()
}

fn polyline(corners: &[Point], per_edge: usize) -> Vec<Point> {
    let mut out = Vec::new();
    for w in corners.windows(2) {
        for k in 0..per_edge {
            let t = k as f64 / per_edge as f64;
            out.push(w[0].lerp(w[1], t));
        }
    }
    out.push(*corners.last().unwrap());
    out
}

fn wobble(pts: Vec<Point>, amount: f64) -> Vec<Point> {
    pts.into_iter()
        .enumerate()
        .map(|(i, q)| {
            let d = ((i * 7919) % 13) as f64 / 13.0 - 0.5;
            p(q.x + d * amount, q.y - d * amount)
        })
        .collect()
}

#[test]
fn recognizes_a_line() {
    let pts = wobble(polyline(&[p(10.0, 10.0), p(210.0, 60.0)], 40), 2.0);
    match recognize_shape(&pts, &ShapeOptions::default()) {
        Some(Shape::Line { from, to }) => {
            assert!(Point::new(from[0], from[1]).distance(p(10.0, 10.0)) < 4.0);
            assert!(Point::new(to[0], to[1]).distance(p(210.0, 60.0)) < 4.0);
        }
        other => panic!("expected a line, got {other:?}"),
    }
}

#[test]
fn recognizes_a_rectangle() {
    let c = [
        p(20.0, 20.0),
        p(220.0, 20.0),
        p(220.0, 120.0),
        p(20.0, 120.0),
        p(20.0, 20.0),
    ];
    let pts = wobble(polyline(&c, 30), 2.0);
    match recognize_shape(&pts, &ShapeOptions::default()) {
        Some(Shape::Rectangle {
            center,
            width,
            height,
            angle_deg,
            corners,
        }) => {
            assert!((center[0] - 120.0).abs() < 6.0 && (center[1] - 70.0).abs() < 6.0);
            assert!((width - 200.0).abs() < 12.0 && (height - 100.0).abs() < 12.0);
            assert!(angle_deg.abs() < 1e-9);
            assert_eq!(corners.len(), 4);
        }
        other => panic!("expected a rectangle, got {other:?}"),
    }
}

#[test]
fn recognizes_a_circle_and_an_ellipse() {
    let circle = wobble(
        ring(80, |t| {
            let a = t * std::f64::consts::TAU;
            p(150.0 + 60.0 * a.cos(), 150.0 + 60.0 * a.sin())
        }),
        2.0,
    );
    match recognize_shape(&circle, &ShapeOptions::default()) {
        Some(Shape::Ellipse { center, rx, ry, .. }) => {
            assert!((center[0] - 150.0).abs() < 4.0 && (center[1] - 150.0).abs() < 4.0);
            assert!((rx - 60.0).abs() < 5.0 && (ry - 60.0).abs() < 5.0);
        }
        other => panic!("expected a circle, got {other:?}"),
    }
    let ellipse = ring(80, |t| {
        let a = t * std::f64::consts::TAU;
        p(150.0 + 100.0 * a.cos(), 150.0 + 45.0 * a.sin())
    });
    match recognize_shape(&ellipse, &ShapeOptions::default()) {
        Some(Shape::Ellipse {
            rx, ry, angle_deg, ..
        }) => {
            assert!(
                (rx - 100.0).abs() < 5.0 && (ry - 45.0).abs() < 5.0,
                "{rx} {ry}"
            );
            assert!(angle_deg.abs() < 1e-9);
        }
        other => panic!("expected an ellipse, got {other:?}"),
    }
}

#[test]
fn recognizes_a_triangle_and_an_arrow() {
    let c = [
        p(100.0, 20.0),
        p(190.0, 180.0),
        p(10.0, 180.0),
        p(100.0, 20.0),
    ];
    match recognize_shape(&wobble(polyline(&c, 40), 1.5), &ShapeOptions::default()) {
        Some(Shape::Triangle { corners }) => assert_eq!(corners.len(), 3),
        other => panic!("expected a triangle, got {other:?}"),
    }
    let arrow = polyline(&[p(10.0, 100.0), p(210.0, 100.0), p(180.0, 80.0)], 30);
    match recognize_shape(&arrow, &ShapeOptions::default()) {
        Some(Shape::Arrow { from, to }) => {
            assert!(Point::new(from[0], from[1]).distance(p(10.0, 100.0)) < 3.0);
            assert!(Point::new(to[0], to[1]).distance(p(210.0, 100.0)) < 3.0);
        }
        other => panic!("expected an arrow, got {other:?}"),
    }
}

#[test]
fn leaves_scribbles_and_tiny_strokes_alone() {
    let scribble: Vec<Point> = (0..120)
        .map(|i| {
            let t = i as f64 * 0.21;
            p(
                100.0 + 60.0 * (t * 1.7).sin() + 10.0 * t,
                100.0 + 50.0 * (t * 2.9).cos(),
            )
        })
        .collect();
    assert!(recognize_shape(&scribble, &ShapeOptions::default()).is_none());
    let tiny = polyline(&[p(0.0, 0.0), p(5.0, 1.0)], 10);
    assert!(recognize_shape(&tiny, &ShapeOptions::default()).is_none());
    let no_line = ShapeOptions {
        include_line: false,
        ..ShapeOptions::default()
    };
    let line = polyline(&[p(10.0, 10.0), p(210.0, 60.0)], 40);
    assert!(recognize_shape(&line, &no_line).is_none());
}

#[test]
fn unit_scale_lets_small_units_recognize_the_same_shape() {
    // the same rectangle in units ten times smaller is too small without the scale
    let c = [
        p(2.0, 2.0),
        p(22.0, 2.0),
        p(22.0, 12.0),
        p(2.0, 12.0),
        p(2.0, 2.0),
    ];
    let pts = polyline(&c, 30);
    assert!(recognize_shape(&pts, &ShapeOptions::default()).is_none());
    let scaled = ShapeOptions {
        unit_scale: 0.1,
        ..ShapeOptions::default()
    };
    match recognize_shape(&pts, &scaled) {
        Some(Shape::Rectangle { width, .. }) => assert!((width - 20.0).abs() < 1.5),
        other => panic!("expected a rectangle, got {other:?}"),
    }
}

#[test]
fn straight_line_runs_along_the_stroke() {
    let pts = wobble(polyline(&[p(0.0, 0.0), p(100.0, 0.0)], 50), 2.0);
    let (a, b) = straight_line(&pts).unwrap();
    assert!(a.distance(p(0.0, 0.0)) < 2.0 && b.distance(p(100.0, 0.0)) < 2.0);
    assert!(straight_line(&[p(1.0, 1.0)]).is_none());
}

// ---------- erasing ----------

fn path(points: &[Point], width: f64) -> InkPath {
    InkPath {
        points: points.iter().map(|q| [q.x, q.y]).collect(),
        width,
        widths: None,
    }
}

#[test]
fn stroke_eraser_hits_what_it_touches() {
    let targets = vec![
        Target::Path(path(&[p(0.0, 0.0), p(100.0, 0.0)], 2.0)),
        Target::Path(path(&[p(0.0, 50.0), p(100.0, 50.0)], 2.0)),
        Target::Rect {
            rect: [200.0, 0.0, 260.0, 20.0],
        },
        Target::Polygon {
            points: vec![[300.0, 0.0], [340.0, 0.0], [320.0, 30.0]],
        },
    ];
    // crosses the first line between samples, grazes nothing else
    let trail = vec![[50.0, -20.0, 3.0], [50.0, 20.0, 3.0]];
    assert_eq!(hit_targets(&targets, &trail), vec![0]);
    // inside the box and inside the triangle
    assert_eq!(hit_targets(&targets, &[[230.0, 10.0, 1.0]]), vec![2]);
    assert_eq!(hit_targets(&targets, &[[320.0, 10.0, 1.0]]), vec![3]);
    // touching the edge of the ink counts
    assert_eq!(hit_targets(&targets, &[[50.0, 53.5, 2.6]]), vec![1]);
    assert!(hit_targets(&targets, &[[50.0, 25.0, 3.0]]).is_empty());
}

#[test]
fn partial_eraser_cuts_a_stroke_in_two_and_keeps_widths() {
    let mut line = path(&[p(0.0, 0.0), p(50.0, 0.0), p(100.0, 0.0)], 2.0);
    line.widths = Some(vec![1.0, 2.0, 3.0]);
    let untouched = path(&[p(0.0, 80.0), p(100.0, 80.0)], 2.0);
    let out = erase_parts(&[line, untouched], &[[50.0, -10.0, 5.0], [50.0, 10.0, 5.0]]);
    assert!(out[1].is_none());
    let pieces = out[0].as_ref().unwrap();
    assert_eq!(pieces.len(), 2);
    let left = &pieces[0];
    let right = &pieces[1];
    assert!((left.points[0][0]).abs() < 1e-9);
    let left_end = left.points.last().unwrap()[0];
    let right_start = right.points[0][0];
    assert!(left_end > 40.0 && left_end < 46.0, "{left_end}");
    assert!(right_start > 54.0 && right_start < 60.0, "{right_start}");
    assert!((right.points.last().unwrap()[0] - 100.0).abs() < 1e-9);
    let lw = left.widths.as_ref().unwrap();
    assert_eq!(lw.len(), left.points.len());
    assert!((lw[0] - 1.0).abs() < 1e-9);
    // the cut ends keep the width interpolated at the cut
    assert!(lw.last().unwrap() > &1.7 && lw.last().unwrap() < &2.0);
    // the kept pieces stay sparse: original vertices plus the cut ends
    assert!(left.points.len() <= 3 && right.points.len() <= 3);
}

#[test]
fn partial_eraser_removes_a_stroke_it_covers_and_drops_crumbs() {
    let short = path(&[p(0.0, 0.0), p(4.0, 0.0)], 2.0);
    let out = erase_parts(&[short], &[[2.0, 0.0, 10.0]]);
    assert_eq!(out[0].as_ref().unwrap().len(), 0);
    // a cut leaving less than the ink's half width on one side drops that crumb
    let line = path(&[p(0.0, 0.0), p(100.0, 0.0)], 4.0);
    let out = erase_parts(&[line], &[[3.0, 0.0, 2.5]]);
    let pieces = out[0].as_ref().unwrap();
    assert_eq!(pieces.len(), 1);
    assert!(pieces[0].points[0][0] > 3.0);
}

// ---------- lasso ----------

#[test]
fn lasso_selects_what_is_mostly_inside() {
    let lasso: Vec<Point> = vec![p(0.0, 0.0), p(100.0, 0.0), p(100.0, 100.0), p(0.0, 100.0)];
    let targets = vec![
        Target::Path(path(&[p(10.0, 50.0), p(90.0, 50.0)], 2.0)), // inside
        Target::Path(path(&[p(50.0, 50.0), p(170.0, 50.0)], 2.0)), // 42% inside
        Target::Path(path(&[p(30.0, 50.0), p(130.0, 50.0)], 2.0)), // 70% inside
        Target::Rect {
            rect: [80.0, 80.0, 120.0, 120.0],
        }, // 25% inside
        Target::Rect {
            rect: [10.0, 10.0, 30.0, 30.0],
        }, // inside
        Target::Path(path(&[p(40.0, 40.0)], 2.0)),                // a dot inside
        Target::Polygon {
            points: vec![[200.0, 0.0], [220.0, 0.0], [210.0, 10.0]],
        },
    ];
    assert_eq!(lasso_select(&lasso, &targets, 0.6), vec![0, 2, 4, 5]);
    assert_eq!(lasso_select(&lasso, &targets, 0.4), vec![0, 1, 2, 4, 5]);
    assert!(lasso_select(&lasso[..2], &targets, 0.6).is_empty());
}

// ---------- grouping ----------

fn stroke(page: u32, tool: &str, start: f64, x: f64) -> GroupStroke {
    GroupStroke {
        page,
        tool: tool.into(),
        color: "#000000".into(),
        width: 2.0,
        start_ms: start,
        end_ms: start + 300.0,
        rect: [x, 100.0, x + 20.0, 120.0],
        page_size: [600.0, 800.0],
    }
}

#[test]
fn groups_strokes_written_together() {
    let strokes = vec![
        stroke(0, "fountain", 0.0, 100.0),
        stroke(0, "fountain", 500.0, 125.0),
        stroke(0, "fountain", 1000.0, 150.0),
        stroke(0, "fountain", 5000.0, 175.0),    // long pause
        stroke(0, "fountain", 5400.0, 500.0),    // far away
        stroke(1, "fountain", 5500.0, 520.0),    // another page
        stroke(0, "highlighter", 5600.0, 520.0), // another tool
        stroke(0, "highlighter", 5900.0, 540.0),
    ];
    let groups = plan_groups(&strokes, &GroupOptions::default());
    assert_eq!(
        groups,
        vec![vec![0, 1, 2], vec![3], vec![4], vec![5], vec![6, 7]]
    );
    let loose = GroupOptions {
        gap_ms: 10_000.0,
        distance_ratio: 1.0,
    };
    let groups = plan_groups(&strokes, &loose);
    assert_eq!(groups, vec![vec![0, 1, 2, 3, 4], vec![5], vec![6, 7]]);
}

#[test]
fn a_different_pen_in_between_breaks_the_group() {
    let mut red = stroke(0, "fountain", 400.0, 120.0);
    red.color = "#ff0000".into();
    let strokes = vec![
        stroke(0, "fountain", 0.0, 100.0),
        red,
        stroke(0, "fountain", 800.0, 140.0),
    ];
    assert_eq!(
        plan_groups(&strokes, &GroupOptions::default()),
        vec![vec![0], vec![1], vec![2]]
    );
    // order of the input does not matter, the start times do
    let strokes = vec![
        stroke(0, "fountain", 800.0, 140.0),
        stroke(0, "fountain", 0.0, 100.0),
    ];
    assert_eq!(
        plan_groups(&strokes, &GroupOptions::default()),
        vec![vec![1, 0]]
    );
}
