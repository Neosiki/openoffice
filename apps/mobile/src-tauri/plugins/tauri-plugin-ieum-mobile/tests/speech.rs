use serde_json::json;
use tauri_plugin_ieum_mobile::speech::{
    HostSpeechBridge, NativeSpeechBridge, SpeechPiece, SpeechRefusal, SpeechVoices,
};

#[test]
fn reads_what_the_phone_answers() {
    let answer = json!({
        "engine": { "id": "com.example.tts", "name": "Example" },
        "voices": [{
            "id": "ko-kr-x-ism-local",
            "name": "ko-kr-x-ism-local",
            "lang": "ko-KR",
            "quality": 400,
            "preferred": true,
        }],
        "maxText": 3999,
    });
    let voices: SpeechVoices = serde_json::from_value(answer.clone()).unwrap();
    assert_eq!(voices.voices[0].lang, "ko-KR");
    assert_eq!(voices.max_text, 3999);
    // The page gets the same.
    assert_eq!(serde_json::to_value(voices).unwrap(), answer);
}

#[test]
fn takes_what_the_page_hands_over() {
    let pieces: Vec<SpeechPiece> = serde_json::from_value(json!([
        { "n": 1, "text": "하나", "voice": "ko-1", "rate": 1.5 },
        { "n": 2, "text": "둘", "voice": "ko-1", "rate": 1 },
    ]))
    .unwrap();
    assert_eq!((pieces[0].rate, pieces[1].rate), (1.5, 1.0));
}

#[test]
fn finds_the_reason_in_a_rejection() {
    let word = |message| serde_json::to_value(SpeechRefusal::from_message(message)).unwrap();
    assert_eq!(
        word("RECORDING: a voice note is being recorded"),
        "recording"
    );
    assert_eq!(word("BUSY: another app has the sound"), "busy");
    assert_eq!(word("BACKGROUND: the app is not in front"), "background");
    assert_eq!(word("NO_ENGINE: nothing here reads"), "no-engine");
    assert_eq!(word("NO_VOICE: not on the phone"), "no-voice");
    assert_eq!(word("LATE: a newer run came first"), "late");
    assert_eq!(word("FAILED: LATE: BUSY"), "failed");
    assert_eq!(word(""), "failed");
    assert_eq!(SpeechRefusal::NoVoice.to_string(), "no-voice");
}

#[test]
fn nothing_reads_without_a_phone() {
    assert_eq!(HostSpeechBridge.voices(), Ok(SpeechVoices::default()));
    assert_eq!(HostSpeechBridge.speak(1, &[]), Err(SpeechRefusal::NoEngine));
    assert_eq!(HostSpeechBridge.stop(1), Ok(()));
}
