//! Hand-tremor smoothing and on-screen prediction for a pen stroke being written.
//!
//! The modelling itself is `ink-stroke-modeler-rs` (flxzt, MIT OR Apache-2.0,
//! https://github.com/flxzt/ink-stroke-modeler-rs), a Rust rewrite of Google's
//! ink-stroke-modeler. This file only picks its parameters and keeps it fed with input it
//! accepts: pauses, repeated events and clocks that step back are common on real pens.

use crate::geom::{Point, distance_to_segment};
use ink_stroke_modeler_rs::{
    ModelerInput, ModelerInputEventType, ModelerParams, ModelerResult, StrokeModeler,
};

/// How much the smoother evens out the hand. Stronger smoothing also lags a little more,
/// which the predicted points hide while writing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Strength {
    Low,
    Medium,
    High,
}

impl Strength {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "low" => Some(Self::Low),
            "medium" => Some(Self::Medium),
            "high" => Some(Self::High),
            _ => None,
        }
    }
}

/// One smoothed sample. `t` is in milliseconds on the caller's clock.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SmoothedPoint {
    pub x: f64,
    pub y: f64,
    pub t: f64,
    pub pressure: f64,
}

/// Modeler parameters for a strength. Lengths are CSS pixels times `units_per_px`.
pub fn params_for(strength: Strength, units_per_px: f64) -> ModelerParams {
    let scale = if units_per_px.is_finite() && units_per_px > 0.0 {
        units_per_px
    } else {
        1.0
    };
    // (moving-average window s, full smoothing below px/s, no smoothing above px/s, spring mass)
    let (timeout, floor, ceiling, mass) = match strength {
        Strength::Low => (0.025, 20.0, 30.0, 0.6),
        Strength::Medium => (0.04, 50.0, 70.0, 1.0),
        Strength::High => (0.07, 110.0, 150.0, 1.8),
    };
    let base = ModelerParams::suggested();
    ModelerParams {
        wobble_smoother_timeout: timeout,
        wobble_smoother_speed_floor: floor * scale,
        wobble_smoother_speed_ceiling: ceiling * scale,
        position_modeler_spring_mass_constant: base.position_modeler_spring_mass_constant * mass,
        sampling_end_of_stroke_stopping_distance: 0.01 * scale,
        sampling_end_of_stroke_max_iterations: 40,
        ..base
    }
}

/// Smooths one stroke as it is written: `begin`, any number of `extend`, then `finish`.
pub struct Smoother {
    params: ModelerParams,
    modeler: Option<StrokeModeler>,
    /// Last input as the modeler saw it: position, modeler time (s), pressure.
    last: Option<((f64, f64), f64, f64)>,
    /// Caller time (ms) of the stroke's first point.
    origin_ms: f64,
    /// Caller time (ms) of the last input, to clamp clocks that step back.
    last_ms: f64,
    /// Last smoothed sample given out.
    last_out: Option<SmoothedPoint>,
    /// Seconds of pauses cut out of the modeler's clock, added back to output times.
    skipped: f64,
}

impl Smoother {
    pub fn new(strength: Strength, units_per_px: f64) -> Self {
        Self {
            params: params_for(strength, units_per_px),
            modeler: None,
            last: None,
            origin_ms: 0.0,
            last_ms: 0.0,
            last_out: None,
            skipped: 0.0,
        }
    }

    /// Starts a new stroke, dropping any unfinished one.
    pub fn begin(&mut self, x: f64, y: f64, t_ms: f64, pressure: f64) -> Vec<SmoothedPoint> {
        self.modeler = StrokeModeler::new(self.params).ok();
        self.last = None;
        self.last_out = None;
        self.skipped = 0.0;
        if !(x.is_finite() && y.is_finite()) {
            self.modeler = None;
            return Vec::new();
        }
        self.origin_ms = if t_ms.is_finite() { t_ms } else { 0.0 };
        self.last_ms = self.origin_ms;
        let pressure = clean_pressure(pressure);
        let input = ModelerInput {
            event_type: ModelerInputEventType::Down,
            pos: (x, y),
            time: 0.0,
            pressure,
        };
        let out = self.feed(input);
        if !out.is_empty() {
            self.last = Some(((x, y), 0.0, pressure));
            self.last_out = out.last().copied();
        }
        out
    }

    pub fn extend(&mut self, x: f64, y: f64, t_ms: f64, pressure: f64) -> Vec<SmoothedPoint> {
        self.step(ModelerInputEventType::Move, x, y, t_ms, pressure)
    }

    /// Ends the stroke at the pen-up point. The output always reaches that point.
    pub fn finish(&mut self, x: f64, y: f64, t_ms: f64, pressure: f64) -> Vec<SmoothedPoint> {
        let before = self.last_out;
        let mut out = self.step(ModelerInputEventType::Up, x, y, t_ms, pressure);
        // The modeler catches up with the pen in a set number of steps, too few for a fast
        // flick: draw the rest of the way. A line that already ran past the point stays.
        if let (Some(((x, y), _, _)), Some(end)) = (self.last, self.last_out) {
            let up = Point::new(x, y);
            let at = |q: &SmoothedPoint| Point::new(q.x, q.y);
            let line: Vec<Point> = before.iter().chain(&out).map(at).collect();
            let gap = line
                .windows(2)
                .map(|w| distance_to_segment(up, w[0], w[1]).0)
                .fold(up.distance(at(&end)), f64::min);
            if gap > self.params.sampling_end_of_stroke_stopping_distance {
                out.push(SmoothedPoint {
                    x,
                    y,
                    t: self.last_ms.max(end.t),
                    pressure: end.pressure,
                });
            }
        }
        self.modeler = None;
        self.last = None;
        out
    }

    /// Where the stroke is heading, for drawing ahead of the pen. Never part of the stroke.
    pub fn predict(&mut self) -> Vec<SmoothedPoint> {
        let (Some(modeler), Some(_)) = (self.modeler.as_mut(), self.last) else {
            return Vec::new();
        };
        let origin = self.origin_ms;
        let skipped = self.skipped;
        modeler
            .predict()
            .map(|results| {
                results
                    .iter()
                    .map(|r| to_point(r, origin, skipped))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn step(
        &mut self,
        kind: ModelerInputEventType,
        x: f64,
        y: f64,
        t_ms: f64,
        pressure: f64,
    ) -> Vec<SmoothedPoint> {
        let Some((last_pos, last_time, last_pressure)) = self.last else {
            return Vec::new();
        };
        let (x, y) = if x.is_finite() && y.is_finite() {
            (x, y)
        } else {
            last_pos
        };
        let pressure = if pressure.is_finite() {
            clean_pressure(pressure)
        } else {
            last_pressure
        };
        let t_ms = if t_ms.is_finite() {
            t_ms.max(self.last_ms)
        } else {
            self.last_ms
        };
        let mut dt = (t_ms - self.last_ms) / 1000.0;
        self.last_ms = t_ms;
        // The modeler refuses a gap it would need too many samples to fill (a pause).
        let max_dt = (self.params.sampling_max_outputs_per_call as f64 - 1.0)
            / self.params.sampling_min_output_rate;
        if dt > max_dt {
            self.skipped += dt - max_dt;
            dt = max_dt;
        }
        let time = last_time + dt;
        if kind == ModelerInputEventType::Move
            && (x, y) == last_pos
            && time == last_time
            && pressure == last_pressure
        {
            return Vec::new();
        }
        let out = self.feed(ModelerInput {
            event_type: kind,
            pos: (x, y),
            time,
            pressure,
        });
        self.last = Some(((x, y), time, pressure));
        self.last_out = out.last().copied().or(self.last_out);
        out
    }

    fn feed(&mut self, input: ModelerInput) -> Vec<SmoothedPoint> {
        let Some(modeler) = self.modeler.as_mut() else {
            return Vec::new();
        };
        let origin = self.origin_ms;
        let skipped = self.skipped;
        match modeler.update(input) {
            Ok(results) => results
                .iter()
                .map(|r| to_point(r, origin, skipped))
                .filter(|q| q.x.is_finite() && q.y.is_finite())
                .collect(),
            Err(_) => Vec::new(),
        }
    }
}

fn clean_pressure(pressure: f64) -> f64 {
    if pressure.is_finite() {
        pressure.clamp(0.0, 1.0)
    } else {
        0.5
    }
}

fn to_point(r: &ModelerResult, origin_ms: f64, skipped: f64) -> SmoothedPoint {
    SmoothedPoint {
        x: r.pos.0,
        y: r.pos.1,
        t: origin_ms + (r.time + skipped) * 1000.0,
        pressure: clean_pressure(r.pressure),
    }
}

/// Smooths a whole recorded stroke of `[x, y, t_ms, pressure]` samples at once.
pub fn smooth_stroke(
    samples: &[[f64; 4]],
    strength: Strength,
    units_per_px: f64,
) -> Vec<SmoothedPoint> {
    let mut smoother = Smoother::new(strength, units_per_px);
    let Some((first, rest)) = samples.split_first() else {
        return Vec::new();
    };
    let mut out = smoother.begin(first[0], first[1], first[2], first[3]);
    let (middle, last) = match rest.split_last() {
        Some((last, middle)) => (middle, *last),
        None => (rest, *first),
    };
    for s in middle {
        out.extend(smoother.extend(s[0], s[1], s[2], s[3]));
    }
    out.extend(smoother.finish(last[0], last[1], last[2], last[3]));
    out
}
