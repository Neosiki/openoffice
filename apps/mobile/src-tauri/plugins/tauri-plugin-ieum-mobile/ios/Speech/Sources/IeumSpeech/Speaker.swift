import AVFoundation
import UIKit

/// A part of the text (`src/speech.rs`).
public struct SpeechPiece: Decodable {
    let n: Int
    let text: String
    /// The identifier of a voice.
    let voice: String
    /// 1 is the normal speed.
    let rate: Float
}

/// Reads aloud with the voices of iOS, one run of pieces at a time (`src/speech.rs`). It is there from
/// the start of the app to its end: it has to know whether a voice note is being recorded, since the
/// app has only one audio session and the recorder comes first.
///
/// Everything that is private here runs on the main thread, unless it says otherwise.
public final class Speaker: NSObject, AVSpeechSynthesizerDelegate {
    /// Hears what is being read, as numbers and fixed words. Called on the main thread.
    public var tell: (([String: Any]) -> Void)?

    private var synthesizer: AVSpeechSynthesizer?
    /// The run that counts. Once it is over, nothing more of it is taken or told.
    private var current: Int64 = 0
    private var over = true
    /// The pieces that iOS has and has not finished.
    private var held: Set<Int> = []
    /// A call has the sound, and iOS will say when it is over.
    private var waits = false

    /// The audio session is taken and given back here, one after the other: iOS may take long over it.
    private let sound = DispatchQueue(label: "com.ieumoffice.mobile.speech", qos: .userInitiated)
    /// On `sound`: the session is ours.
    private var taken = false
    /// On `sound`: the session is the recorder's.
    private var recording = false

    public override init() {
        super.init()
        // `VoiceService.recording`, by its name, since not every build has voice notes.
        watch(Notification.Name("ieum-voice-recording"), queue: nil) { speaker, note in
            speaker.recorder(begins: note.object as? Bool == true)
        }
        watch(UIApplication.didEnterBackgroundNotification) { speaker, _ in
            speaker.halt("background")
            speaker.giveBack()
        }
        watch(AVAudioSession.interruptionNotification) { speaker, note in speaker.interrupted(note) }
        watch(AVAudioSession.routeChangeNotification) { speaker, note in
            let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            guard reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue else { return }
            speaker.halt("unplugged")
            speaker.giveBack()
        }
        watch(AVAudioSession.mediaServicesWereResetNotification) { speaker, _ in
            // What was made before no longer works.
            speaker.halt("failed")
            speaker.synthesizer = nil
            speaker.sound.async { speaker.taken = false }
        }
    }

    private func watch(
        _ name: Notification.Name, queue: OperationQueue? = .main,
        _ act: @escaping (Speaker, Notification) -> Void
    ) {
        _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: queue) {
            [weak self] note in
            if let self { act(self, note) }
        }
    }

    // MARK: - Asked by the web side, on any thread

    /// All of Apple's voices are on the phone and need no network. A voice of another app does not say
    /// whether it does, so those are left out.
    public static func voices() -> [String: Any] {
        var usual: [String: String] = [:]
        let voices = AVSpeechSynthesisVoice.speechVoices().filter(isUsable).map { voice -> [String: Any] in
            let language = voice.language
            if usual[language] == nil {
                usual[language] = AVSpeechSynthesisVoice(language: language)?.identifier ?? ""
            }
            return [
                "id": voice.identifier, "name": voice.name, "lang": language,
                "quality": voice.quality.rawValue, "preferred": usual[language] == voice.identifier,
            ]
        }
        // iOS names no longest text. This one is Android's.
        return ["engine": ["id": "apple", "name": "iOS"], "voices": voices, "maxText": 4000]
    }

    private static func isUsable(_ voice: AVSpeechSynthesisVoice) -> Bool {
        guard voice.identifier.hasPrefix("com.apple.") else { return false }
        if #available(iOS 17.0, *) {
            // Bells, bubbles and the like.
            return !voice.voiceTraits.contains(.isNoveltyVoice)
        }
        return true
    }

    /// `answer` gets nil, or why not.
    public func speak(run: Int64, pieces: [SpeechPiece], answer: @escaping (String?) -> Void) {
        DispatchQueue.main.async { [self] in
            if run < current { return answer("LATE: a newer run came first") }
            // The page has ended it, or was told why it ended. It must not hear another reason.
            if run == current && over { return answer(nil) }
            if run > current {
                // Another reader may still be at it, and has to know.
                halt("interrupted")
                current = run
                over = false
            }
            if UIApplication.shared.applicationState == .background {
                return answer("BACKGROUND: the app is not in front")
            }
            take { [self] why in
                if run != current || over { return answer(nil) }
                if let why { return answer(why) }
                for piece in pieces {
                    guard let voice = AVSpeechSynthesisVoice(identifier: piece.voice) else {
                        return answer("NO_VOICE: it is not on the phone")
                    }
                    give(piece, voice)
                }
                answer(nil)
            }
        }
    }

    public func stop(run: Int64, answer: @escaping () -> Void) {
        DispatchQueue.main.async { [self] in
            if run >= current {
                current = run
                silence()
                giveBack()
            }
            answer()
        }
    }

    // MARK: - Reading

    private func give(_ piece: SpeechPiece, _ voice: AVSpeechSynthesisVoice) {
        let utterance = Utterance(run: current, piece: piece)
        utterance.voice = voice
        utterance.rate = Self.rate(piece.rate)
        held.insert(piece.n)
        let synthesizer = self.synthesizer ?? AVSpeechSynthesizer()
        synthesizer.delegate = self
        self.synthesizer = synthesizer
        synthesizer.speak(utterance)
    }

    /// iOS counts from 0 to 1. Below the normal speed in the middle it goes in step with ours, and
    /// above it the fastest is about four times the normal one (measured by the Chromium project).
    private static func rate(_ rate: Float) -> Float {
        let normal = AVSpeechUtteranceDefaultSpeechRate
        if rate < 1 { return rate * normal }
        return min(normal + (rate - 1) / 3 * (AVSpeechUtteranceMaximumSpeechRate - normal), 1)
    }

    private func signal(_ type: String, _ more: [String: Any] = [:]) {
        var signal: [String: Any] = ["type": type, "run": current]
        signal.merge(more) { $1 }
        tell?(signal)
    }

    /// Ends the run and says why.
    private func halt(_ why: String) {
        if over { return }
        silence()
        signal("halt", ["why": why])
    }

    private func silence() {
        over = true
        waits = false
        if held.isEmpty { return }
        held = []
        _ = synthesizer?.stopSpeaking(at: .immediate)
    }

    /// iOS calls on a thread that it does not name, and also about pieces of a run that is over.
    private func heard(
        _ utterance: AVSpeechUtterance, _ act: @escaping (Speaker, _ n: Int) -> Void
    ) {
        guard let utterance = utterance as? Utterance else { return }
        DispatchQueue.main.async { [self] in
            if !over && utterance.run == current { act(self, utterance.n) }
        }
    }

    public func speechSynthesizer(_: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        heard(utterance) { speaker, n in speaker.signal("start", ["n": n]) }
    }

    public func speechSynthesizer(
        _: AVSpeechSynthesizer, willSpeakRangeOfSpeechString range: NSRange,
        utterance: AVSpeechUtterance
    ) {
        // Places far outside of the text have been seen, which must not overflow here.
        let length = utterance.speechString.utf16.count
        guard range.location >= 0, range.location <= length, range.length <= length else { return }
        let place = ["start": range.location, "end": range.location + range.length]
        heard(utterance) { speaker, n in
            speaker.signal("range", place.merging(["n": n]) { $1 })
        }
    }

    public func speechSynthesizer(_: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        heard(utterance) { speaker, n in
            speaker.held.remove(n)
            speaker.signal("done", ["n": n])
            if speaker.held.isEmpty { speaker.rest() }
        }
    }

    /// Not our own stop, after which the run is over.
    public func speechSynthesizer(_: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        heard(utterance) { speaker, _ in
            speaker.halt("interrupted")
            speaker.giveBack()
        }
    }

    /// iOS has nothing left to read. The sound is kept for a moment, as more may come.
    private func rest() {
        let run = current
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [self] in
            if run == current && held.isEmpty { giveBack() }
        }
    }

    // MARK: - The audio session

    /// `then` gets nil, or why the app does not get the sound.
    private func take(_ then: @escaping (String?) -> Void) {
        sound.async { [self] in
            let why = whyNot()
            DispatchQueue.main.async { then(why) }
        }
    }

    /// On `sound`.
    private func whyNot() -> String? {
        if recording { return "RECORDING: a voice note is being recorded" }
        if taken { return nil }
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .spokenAudio)
            try session.setActive(true)
            taken = true
            return nil
        } catch {
            return "BUSY: a call or another app has the sound"
        }
    }

    /// Other apps may go on with theirs.
    private func giveBack() {
        sound.async { [self] in
            if !taken { return }
            taken = false
            try? AVAudioSession.sharedInstance().setActive(
                false, options: .notifyOthersOnDeactivation)
        }
    }

    /// On the thread of the recorder, which opens the microphone as soon as this returns.
    private func recorder(begins: Bool) {
        // From here on the session is not ours to give back: that would end the recording.
        sound.sync {
            recording = begins
            taken = false
        }
        guard begins else { return }
        let silent = DispatchSemaphore(value: 0)
        DispatchQueue.main.async { [self] in
            halt("recording")
            silent.signal()
        }
        // The main thread may be waiting for the recorder, so not for long.
        _ = silent.wait(timeout: .now() + 0.3)
    }

    private func interrupted(_ note: Notification) {
        let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        if type == AVAudioSession.InterruptionType.began.rawValue {
            // iOS has taken the session already.
            sound.async { [self] in taken = false }
            if over { return }
            halt("interrupted")
            waits = true
        } else if waits {
            waits = false
            let options = AVAudioSession.InterruptionOptions(
                rawValue: note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
            if options.contains(.shouldResume) { signal("again") }
        }
    }
}

/// iOS hands the utterance back when it tells of one. This says which piece it was.
private final class Utterance: AVSpeechUtterance {
    let run: Int64
    let n: Int

    init(run: Int64, piece: SpeechPiece) {
        self.run = run
        n = piece.n
        super.init(string: piece.text)
    }

    required init?(coder: NSCoder) {
        return nil
    }
}
