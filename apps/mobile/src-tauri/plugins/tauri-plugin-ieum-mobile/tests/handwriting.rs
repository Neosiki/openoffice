use serde_json::json;
use tauri_plugin_ieum_mobile::handwriting::{
    HandwritingRefusal, HandwritingState, HostHandwritingBridge, InkArea, InkLine, InkReading,
    InkStroke, NativeHandwritingBridge,
};

fn line(strokes: Vec<InkStroke>) -> InkLine {
    InkLine {
        tag: "ko".into(),
        strokes,
        area: None,
        before: String::new(),
    }
}

fn stroke(x: &[f32], y: &[f32], t: Option<&[i64]>) -> InkStroke {
    InkStroke {
        x: x.to_vec(),
        y: y.to_vec(),
        t: t.map(<[i64]>::to_vec),
    }
}

#[test]
fn takes_strokes_with_and_without_times() {
    let strokes: Vec<InkStroke> = serde_json::from_value(json!([
        { "x": [1, 2.5], "y": [3, 4], "t": [0, 8] },
        { "x": [1], "y": [2] },
    ]))
    .unwrap();
    assert_eq!(strokes[0], stroke(&[1.0, 2.5], &[3.0, 4.0], Some(&[0, 8])));
    assert_eq!(strokes[1].t, None);
    assert!(line(strokes).is_whole());
}

#[test]
fn a_broken_line_does_not_reach_the_phone() {
    let whole = |strokes| line(strokes).is_whole();
    assert!(!whole(vec![]));
    assert!(!whole(vec![stroke(&[], &[], None)]));
    assert!(!whole(vec![stroke(&[1.0], &[], None)]));
    assert!(!whole(vec![stroke(&[1.0], &[1.0], Some(&[]))]));
    assert!(!whole(vec![stroke(&[f32::INFINITY], &[1.0], None)]));
    assert!(!whole(vec![
        stroke(&[1.0], &[1.0], None),
        stroke(&[1.0, 2.0], &[1.0], None)
    ]));

    let with = |width, height| InkLine {
        area: Some(InkArea { width, height }),
        ..line(vec![stroke(&[1.0], &[1.0], None)])
    };
    assert!(with(300.0, 40.0).is_whole());
    assert!(!with(300.0, 0.0).is_whole());
    assert!(!with(f32::INFINITY, 40.0).is_whole());
}

#[test]
fn a_reading_has_a_score_only_when_the_engine_gives_one() {
    let answer = json!({ "candidates": [{ "text": "안녕", "score": 0.5 }, { "text": "안넝" }] });
    let reading: InkReading = serde_json::from_value(answer.clone()).unwrap();
    assert_eq!(serde_json::to_value(&reading).unwrap(), answer);
    let null = json!({ "candidates": [{ "text": "안녕", "score": null }] });
    let reading: InkReading = serde_json::from_value(null).unwrap();
    assert_eq!(reading.candidates[0].score, None);
}

#[test]
fn finds_the_reason_in_a_rejection() {
    let word = |message| serde_json::to_value(HandwritingRefusal::from_message(message)).unwrap();
    assert_eq!(word("OFFLINE: no network"), "offline");
    assert_eq!(word("NO_WIFI: only Wi-Fi was allowed"), "no-wifi");
    assert_eq!(word("NO_SPACE: too little room"), "space");
    assert_eq!(word("NO_MODEL: not on the phone"), "no-model");
    assert_eq!(word("NOT_AVAILABLE: unknown language"), "not-available");
    assert_eq!(word("FAILED: OFFLINE"), "failed");
}

#[test]
fn nothing_reads_without_a_phone() {
    assert_eq!(
        HostHandwritingBridge.state(),
        Ok(HandwritingState::default())
    );
    let refused = HostHandwritingBridge.recognize(&line(vec![stroke(&[1.0], &[1.0], None)]));
    assert_eq!(refused, Err(HandwritingRefusal::NotAvailable));
}
