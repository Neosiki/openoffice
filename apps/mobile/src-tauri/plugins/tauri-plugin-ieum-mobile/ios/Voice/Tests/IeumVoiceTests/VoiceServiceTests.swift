import AVFoundation
import CIeumVoice
import XCTest

@testable import IeumVoice

/// Remembers what would show, and when.
private final class TestBoard: VoiceBoard {
    struct Note: Equatable {
        let title: String
        let after: TimeInterval
    }
    private let held = Locked<[String: Note]>([:])
    var notes: [String: Note] { held.value }

    func put(_ key: String, title: String, text: String, after: TimeInterval, session: String) {
        XCTAssertFalse(title.isEmpty || text.isEmpty || text.contains("{}"), key)
        held.value[key] = Note(title: title, after: after)
    }

    func take(_ keys: [String]) {
        keys.forEach { held.value[$0] = nil }
    }
}

/// The system is played by these tests: they post its notifications and refuse its microphone.
final class VoiceServiceTests: XCTestCase {
    private let input = TestInput()
    private let board = TestBoard()
    private var root: URL!
    private var memory: UserDefaults!
    private var awake = Locked(0)
    private var service: VoiceService!
    private var news: [String] = []

    override func setUp() {
        root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        memory = UserDefaults(suiteName: UUID().uuidString)
        service = makeService(root)
    }

    override func tearDown() {
        // `test.sh` measures what is missing from these.
        if let kept = ProcessInfo.processInfo.environment["IEUM_VOICE_OUT"] {
            let sessions = root.appendingPathComponent("sessions")
            for name in (try? FileManager.default.contentsOfDirectory(atPath: sessions.path)) ?? [] {
                let to = URL(fileURLWithPath: kept).appendingPathComponent(name)
                try? FileManager.default.copyItem(at: sessions.appendingPathComponent(name), to: to)
            }
        }
        try? FileManager.default.removeItem(at: root)
    }

    private func makeService(_ root: URL) -> VoiceService {
        let awake = awake
        return VoiceService(
            root: root, device: "iPhone", board: board, memory: memory,
            surroundings: VoiceSurroundings(stayAwake: {
                awake.value += 1
                return { awake.value -= 1 }
            }), makeInput: { [input] in input })
    }

    private func begin(_ session: String, resume: Bool = false) throws {
        try service.begin(session: session, microphone: nil, language: "ko", resume: resume)
    }

    private func status() -> [String: Any]? {
        let state = service.state()
        news += (state["news"] as! [[String: Any]]).map { $0["type"] as! String }
        return state["status"] as? [String: Any]
    }

    private func wait(
        _ what: String, _ seconds: TimeInterval = 8, line: UInt = #line, _ done: () -> Bool
    ) {
        let end = Date() + seconds
        while !done() {
            guard Date() < end else {
                return XCTFail("never \(what): \(status() ?? [:]) \(board.notes)", line: line)
            }
            Thread.sleep(forTimeInterval: 0.05)
        }
    }

    private func wait(state: String, line: UInt = #line) {
        wait(state, line: line) { status()?["state"] as? String == state }
    }

    private func record(_ seconds: TimeInterval) { Thread.sleep(forTimeInterval: seconds) }

    private func finish(_ session: String, line: UInt = #line) throws -> [String: Any] {
        try service.send(#"{"type":"finish","reason":"person"}"#)
        wait("finished", line: line) {
            _ = status()
            return news.contains("finished")
        }
        XCTAssertNil(board.notes["stopped"], line: line)
        let file = root.appendingPathComponent("sessions/\(session)/session.json")
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: file))
        return json as! [String: Any]
    }

    private func gaps(_ session: [String: Any]) -> [(reason: String, ms: Int)] {
        (session["gaps"] as! [[String: Any]]).map {
            ($0["reason"] as! String, $0["lengthMs"] as! Int)
        }
    }

    private func interruption(_ type: AVAudioSession.InterruptionType, reason: UInt? = nil) {
        var info: [String: Any] = [AVAudioSessionInterruptionTypeKey: type.rawValue]
        if let reason { info["AVAudioSessionInterruptionReasonKey"] = reason }
        NotificationCenter.default.post(
            name: AVAudioSession.interruptionNotification, object: nil, userInfo: info)
    }

    // MARK: -

    func testRecordsWholeAndEnds() throws {
        try begin("whole")
        wait(state: "recording")
        record(4)
        let now = try XCTUnwrap(status())
        XCTAssertGreaterThan(now["level"] as! Double, 0.2)
        XCTAssertEqual((now["microphone"] as! [String: Any])["id"] as! String, "phone")
        XCTAssertThrowsError(try begin("another")) {
            XCTAssertEqual($0 as? VoiceRefusal, VoiceRefusal("in-use"))
        }
        let session = try finish("whole")
        XCTAssertEqual(gaps(session).count, 0)
        XCTAssertGreaterThan(session["durationMs"] as! Int, 3_500)
        XCTAssertFalse(input.isOpen)
        XCTAssertNil(board.notes["ended"], "the screen ended it")
        XCTAssertTrue(service.state()["interrupted"] is NSNull)
        let values = try root.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
    }

    func testACallBecomesABreakAndRecordingGoesOn() throws {
        try begin("call")
        record(2)
        interruption(.began)
        wait(state: "waiting-microphone")
        XCTAssertFalse(input.isOpen)
        XCTAssertEqual(awake.value, 1, "iOS would stop the app before it can go on")
        wait("about the break") { board.notes["stopped"]?.after == VoiceRecorder.longBreak }
        record(2)
        interruption(.ended)
        wait(state: "recording")
        wait("no longer kept awake") { awake.value == 0 }
        record(2)
        let found = gaps(try finish("call"))
        XCTAssertEqual(found.map(\.reason), ["call"])
        XCTAssertEqual(Double(found.first?.ms ?? 0), 2_100, accuracy: 500)
    }

    func testASwitchedOffMicrophoneIsNoCall() throws {
        try begin("cover")
        record(1)
        interruption(.began, reason: 2)
        wait(state: "waiting-microphone")
        record(1)
        interruption(.ended)
        record(1)
        XCTAssertEqual(gaps(try finish("cover")).map(\.reason), ["microphone"])
    }

    func testARefusalInTheBackgroundWaitsForThePerson() throws {
        try begin("refused")
        record(1)
        service.front(false)
        interruption(.began)
        wait(state: "waiting-microphone")
        input.refusal = .needsPerson
        interruption(.ended)
        wait(state: "waiting-user")
        wait("told") { board.notes["open-app"]?.after == 0 }
        XCTAssertNil(board.notes["stopped"], "one is enough")
        input.refusal = nil
        service.front(true)
        wait(state: "recording")
        XCTAssertNil(board.notes["open-app"])
        record(1)
        XCTAssertEqual(gaps(try finish("refused")).map(\.reason), ["call"])
    }

    func testTheNotificationForASuddenEndIsAlwaysDue() throws {
        try begin("sudden")
        wait("armed") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        XCTAssertLessThan(VoiceRecorder.pushEvery * 2, VoiceRecorder.stoppedAfter)
        try service.send(#"{"type":"pause"}"#)
        wait(state: "paused")
        wait("about the pause") { board.notes["stopped"]?.after == VoiceRecorder.longPause }
        XCTAssertFalse(input.isOpen)
        try service.send(#"{"type":"resume"}"#)
        wait(state: "recording")
        wait("armed again") { board.notes["stopped"]?.after == VoiceRecorder.stoppedAfter }
        service.appEnds()
        XCTAssertEqual(board.notes["stopped"]?.after, 1)
        _ = try finish("sudden")
    }

    func testGoesOnWhereTheAppWasEnded() throws {
        try begin("ended")
        record(3)
        // As far as a copy of the folder can tell, the app is gone.
        let files = FileManager.default
        let copy = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try files.createDirectory(at: copy, withIntermediateDirectories: true)
        try files.copyItem(
            at: root.appendingPathComponent("sessions"), to: copy.appendingPathComponent("sessions"))
        try? files.removeItem(at: copy.appendingPathComponent("sessions/ended/recorder.lock"))
        _ = try finish("ended")
        try files.removeItem(at: root)
        news = []
        root = copy
        memory.set("ended", forKey: "ieum-voice-begun")
        service = makeService(copy)
        XCTAssertEqual(service.state()["interrupted"] as? String, "ended")
        service.front(true, resume: "another")
        XCTAssertEqual(service.state()["interrupted"] as? String, "ended")
        service.front(true, resume: "ended")
        wait(state: "recording")
        record(2)
        let session = try finish("ended")
        XCTAssertEqual((session["audio"] as! [Any]).count, 2)
        XCTAssertEqual(gaps(session).map(\.reason), ["system"])
    }

    func testEndsAnInterruptedOneAndKeepsItsSound() throws {
        try begin("given-up")
        record(2)
        _ = try finish("given-up")
        XCTAssertEqual(
            try service.recover("given-up")["finishReason"] as? String, "person")
        for bad in ["", "../up", "a/b", String(repeating: "a", count: 65)] {
            XCTAssertThrowsError(try service.recover(bad))
            XCTAssertThrowsError(try begin(bad))
        }
    }

    func testANewFormatDoesNotBreakTheStream() throws {
        try begin("format")
        record(2)
        input.stopped?()
        record(2)
        XCTAssertEqual(gaps(try finish("format")).count, 0)
        XCTAssertEqual(input.opened, ["phone", "phone"])
    }

    func testOpensAnewWhenTheSoundServiceWasReset() throws {
        try begin("reset")
        record(1)
        NotificationCenter.default.post(
            name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        wait("opened again") { input.opened.count == 2 }
        record(1)
        XCTAssertLessThan(gaps(try finish("reset")).map(\.ms).reduce(0, +), 600)
    }

    private func heard() -> String? {
        (status()?["microphone"] as? [String: Any])?["id"] as? String
    }

    /// Records with earphones, pulls them out, and puts them in again a second later.
    private func pullEarphones(_ session: String) throws {
        let phone = VoiceMicrophone(id: "phone", name: "iPhone")
        let headset = VoiceMicrophone(id: "headset", name: "Earphones")
        func now(_ present: [VoiceMicrophone]) {
            input.present = present
            NotificationCenter.default.post(
                name: AVAudioSession.routeChangeNotification, object: nil)
        }
        input.present = [headset, phone]
        try begin(session)
        record(1)
        now([phone])
        input.stopped?()
        wait("on the phone's own") { heard() == "phone" }
        record(1)
        now([headset, phone])
    }

    func testGoesBackToTheEarphonesWhenTheyStay() throws {
        try pullEarphones("earphones")
        wait("back on the earphones", 16) { heard() == "headset" }
        record(1)
        XCTAssertLessThan(gaps(try finish("earphones")).map(\.ms).reduce(0, +), 500)
        XCTAssertEqual(news.filter { $0 == "switched" }.count, 2)
    }

    func testDoesNotStayOnEarphonesThatGiveNothing() throws {
        try pullEarphones("dead")
        input.dead = "headset"
        wait("a try of the earphones", 16) { input.opened.last == "headset" }
        wait("back on the phone's own") { input.opened.last == "phone" }
        record(1)
        XCTAssertEqual(heard(), "phone")
        let lost = gaps(try finish("dead")).map(\.ms).reduce(0, +)
        XCTAssertGreaterThan(lost, 1_500, "the time without sound is written down")
        XCTAssertLessThan(lost, 4_000)
    }

    func testMeasuresOnlyWhileNothingIsRecorded() throws {
        service.meter(on: true, microphone: nil)
        record(0.5)
        XCTAssertGreaterThan(service.state()["level"] as! Double, 0.2)
        try begin("meter")
        XCTAssertTrue(service.state()["level"] is NSNull)
        record(1)
        service.meter(on: true, microphone: nil)
        XCTAssertTrue(service.state()["level"] is NSNull)
        _ = try finish("meter")
    }

    func testWithoutPermissionTheMicrophoneStaysClosed() {
        // Nobody has allowed this test anything.
        XCTAssertThrowsError(
            try EngineInput().open(nil, VoiceTexts(language: "ko", device: "iPhone"))
        ) { XCTAssertEqual($0 as? VoiceInputError, .notAllowed) }
    }

    func testOutlivesAnObjectiveCException() {
        XCTAssertTrue(ieum_survives {})
        XCTAssertFalse(
            ieum_survives { NSException(name: .genericException, reason: "test").raise() })
    }

    func testEveryLanguageHasEveryText() {
        for (language, table) in VoiceTexts.tables {
            XCTAssertEqual(Set(table.keys), Set(VoiceTexts.english.keys), language)
        }
        let texts = VoiceTexts(language: "ko-KR", device: "iPad")
        XCTAssertEqual(texts("mic-phone", texts.device), "iPad 마이크")
        XCTAssertTrue(texts.length(631_000).contains("10"))
        XCTAssertEqual(VoiceTexts(language: "fr", device: "iPhone")("ended"), "Recording finished")
    }
}
