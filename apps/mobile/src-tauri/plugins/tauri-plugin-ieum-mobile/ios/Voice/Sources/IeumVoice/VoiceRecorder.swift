import AVFoundation
import Foundation

/// One recording. The core decides; this opens the microphone, listens to the system, and tells the
/// person what they cannot see. Everything runs on `hands` unless it says otherwise.
///
/// iOS stops an app in the background as soon as it neither plays nor records, and ends it without a
/// word when the person swipes it away. Nothing here runs then. So the notifications for those cases
/// are put up ahead of time: while recording, one that says it has stopped is always due in less than
/// a minute and is pushed ahead again and again. Once nobody pushes, it shows.
final class VoiceRecorder {
    let session: String
    private let hands: DispatchQueue
    private let core: VoiceCore
    private let input: VoiceInput
    private let board: VoiceBoard
    private let texts: VoiceTexts
    private let surroundings: VoiceSurroundings
    private let told: (Json) -> Void

    /// The core's numbers for what is heard, read by the microphone's thread. There are two while the
    /// chosen microphone is given a try. The core expects the old one to run on beside it, which an
    /// iPhone cannot do. So what the new one hears counts for both, and nothing is lost meanwhile.
    private let numbers = Locked<[UInt64]>([])
    private var device: String?
    /// The microphone to go back to when the try fails.
    private var before: String??
    /// The system has the microphone and will say when it gives it back.
    private var interrupted = false
    private var inFront: Bool
    private var state = "recording"
    private var timer: DispatchSourceTimer?
    private var observers: [NSObjectProtocol] = []
    private var letSleep: (() -> Void)?

    /// The screen ended it, so no notification has to say so.
    var endedByScreen = false

    static let pushEvery: TimeInterval = 20
    static let stoppedAfter: TimeInterval = 50
    static let longBreak: TimeInterval = 10 * 60
    static let longPause: TimeInterval = 30 * 60

    /// `told` hears the core's lines, and `finished` as the last one.
    init(
        session: String, folder: URL, microphone: String?, resume: String?, inFront: Bool,
        input: VoiceInput, board: VoiceBoard, texts: VoiceTexts, surroundings: VoiceSurroundings,
        hands: DispatchQueue, told: @escaping (Json) -> Void
    ) throws {
        self.session = session
        self.hands = hands
        self.input = input
        self.board = board
        self.texts = texts
        self.surroundings = surroundings
        self.inFront = inFront
        self.told = told
        let devices = input.microphones(texts)
        core = try VoiceCore(
            folder: folder, microphone: microphone ?? devices.first?.id, resume: resume)
        core.tell("devices", ["devices": devices.map(\.json)])

        let core = self.core
        let numbers = self.numbers
        input.heard = { sound in
            let all = numbers.value
            // Zeros of a new microphone are no sound of the old one, but a break.
            let heard = all.count > 1 && sound.isSilent ? all.suffix(1) : all[...]
            for number in heard { core.sound(sound, number: number) }
        }
        input.stopped = { [weak self] in
            hands.async { [weak self] in self?.reopen() }
        }
        listen()
        push()
        let timer = DispatchSource.makeTimerSource(queue: hands)
        timer.schedule(deadline: .now() + Self.pushEvery, repeating: Self.pushEvery)
        timer.setEventHandler { [weak self] in self?.push() }
        timer.resume()
        self.timer = timer
        // Keeps the recorder alive until the core has nothing more to say.
        let thread = Thread { [self] in
            while let line = core.next(waitMs: 60_000) {
                guard let told = VoiceJson.read(line) else { continue }
                hands.async { self.obey(told) }
            }
        }
        thread.name = "voice-commands"
        thread.qualityOfService = .userInitiated
        thread.start()
    }

    func send(_ event: String) -> Bool {
        if let type = VoiceJson.read(event)?["type"] as? String,
            type == "finish" || type == "discard-and-finish"
        {
            endedByScreen = true
        }
        return core.pass(event)
    }

    func status() -> Json? { core.status() }

    func front(_ inFront: Bool) {
        self.inFront = inFront
        guard inFront else { return }
        board.take(Self.alerts)
        core.tell("app-came")
    }

    /// The system is about to end the app. The recording is left as it is, so that it can go on.
    func appEnds() {
        put("stopped", "open-app", after: 1)
    }

    // MARK: - The core's commands

    private func obey(_ line: Json) {
        switch line["type"] as? String {
        case "open":
            guard let wanted = (line["number"] as? NSNumber)?.uint64Value else { return }
            open(
                wanted, line["device"] as? String, trying: line["keepCurrent"] as? Bool ?? false)
        case "close":
            close((line["number"] as? NSNumber)?.uint64Value)
        case "status":
            guard let status = line["status"] as? Json else { return }
            let now = status["state"] as? String ?? state
            let changed = now != state
            state = now
            if changed { push() }
            let notices = status["notices"] as? [Json] ?? []
            let standing = Set(notices.compactMap { $0["type"] as? String })
            board.take(Self.standing.filter { !standing.contains($0) })
            told(line)
        case "notify":
            if let notice = line["notice"] as? Json, !inFront { alert(notice) }
            told(line)
        case "finished":
            over(line)
        default:
            break
        }
    }

    private func open(_ wanted: UInt64, _ id: String?, trying: Bool) {
        if trying, !numbers.value.isEmpty {
            before = .some(device)
        } else {
            before = nil
            numbers.value = []
            input.close()
        }
        do {
            let microphone = try input.open(id, texts)
            device = id
            numbers.value.append(wanted)
            interrupted = false
            core.tell("opened", ["number": wanted, "device": microphone.json])
            rest()
        } catch {
            let why = (error as? VoiceInputError) ?? .failed
            core.tell("open-failed", ["number": wanted, "why": why.rawValue])
            if trying { back() }
        }
    }

    private func close(_ which: UInt64?) {
        guard let which else {
            before = nil
            numbers.value = []
            return input.close()
        }
        let tried = numbers.value.count > 1 && which == numbers.value.last
        numbers.value.removeAll { $0 == which }
        if numbers.value.isEmpty {
            input.close()
        } else if tried {
            back()
        } else {
            // The new microphone has won.
            before = nil
        }
    }

    /// The microphone that was given a try did not work.
    private func back() {
        guard case .some(let old) = before else { return }
        before = nil
        device = old
        reopen()
    }

    /// Opens the same stream again after the system has stopped it: earphones were plugged in, or the
    /// format changed. The core hears only that the sound goes on, or that it is lost.
    private func reopen() {
        guard let current = numbers.value.last, !interrupted else { return }
        do {
            let microphone = try input.open(device, texts)
            core.tell("opened", ["number": current, "device": microphone.json])
        } catch {
            lost()
        }
    }

    private func lost() {
        guard let current = numbers.value.first else { return }
        before = nil
        numbers.value = []
        input.close()
        core.tell("lost", ["number": current])
    }

    private func over(_ line: Json) {
        timer?.cancel()
        timer = nil
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers = []
        input.heard = nil
        input.stopped = nil
        numbers.value = []
        input.release()
        board.take(Self.alerts + ["stopped"])
        if !endedByScreen {
            put("ended", line["reason"] as? String == "disk" ? "ended-disk" : "ended")
        }
        rest()
        told(line)
    }

    // MARK: - What the system says

    private func listen() {
        let center = NotificationCenter.default
        func on(_ name: Notification.Name, _ act: @escaping (VoiceRecorder, Json) -> Void) {
            observers.append(
                center.addObserver(forName: name, object: nil, queue: nil) { [weak self] note in
                    guard let self else { return }
                    let info = note.userInfo as? Json ?? [:]
                    hands.async { act(self, info) }
                })
        }
        on(AVAudioSession.interruptionNotification) { $0.interruption($1) }
        on(AVAudioSession.routeChangeNotification) { recorder, _ in recorder.tellDevices() }
        on(AVAudioSession.mediaServicesWereResetNotification) { recorder, _ in
            // Everything the sound system had given is dead.
            recorder.interrupted = false
            recorder.lost()
        }
    }

    private func tellDevices() {
        core.tell("devices", ["devices": input.microphones(texts).map(\.json)])
    }

    private func interruption(_ info: Json) {
        let type = info[AVAudioSessionInterruptionTypeKey] as? UInt
        guard type == AVAudioSession.InterruptionType.began.rawValue else {
            interrupted = false
            stayAwake()
            core.tell("interruption-ended")
            return
        }
        switch info["AVAudioSessionInterruptionReasonKey"] as? UInt {
        case 1, 4:
            // The app had been stopped for a while, or the microphone's route is gone. Nobody else
            // has the microphone, and no word will come that it is free.
            lost()
        case let reason:
            interrupted = true
            input.close()
            stayAwake()
            // 2: an iPad's cover has switched its microphone off. Otherwise it is a call, or one of
            // the few other things that iOS does not tell from one.
            core.tell("interrupted", ["reason": reason == 2 ? "microphone" : "call"])
        }
    }

    /// Half a minute in which iOS does not stop the app although nothing is recorded.
    private func stayAwake() {
        rest()
        letSleep = surroundings.stayAwake()
    }

    private func rest() {
        letSleep?()
        letSleep = nil
    }

    // MARK: - What the person is told

    private static let standing = [
        "ask-after-break", "not-recording", "no-microphone", "microphone-not-allowed", "open-app",
        "no-sound", "no-speech", "paused-long", "disk-low", "cannot-write",
    ]
    private static let alerts = standing + ["switched", "ended"]

    private func alert(_ notice: Json) {
        guard let type = notice["type"] as? String, Self.alerts.contains(type) else { return }
        let length = (notice["lengthMs"] as? NSNumber)?.int64Value ?? 0
        let name = (notice["device"] as? Json)?["name"] as? String
        put(type, type, name ?? texts.length(length))
        if type == "open-app" { board.take(["stopped"]) }
    }

    private func put(
        _ key: String, _ text: String, _ value: String = "", after: TimeInterval = 0
    ) {
        board.put(
            key, title: texts(text), text: texts(text + "-text", value), after: after,
            session: session)
    }

    /// Puts off the notification that shows when this stops running.
    private func push() {
        switch state {
        case "recording":
            put("stopped", "open-app", after: Self.stoppedAfter)
        case "paused":
            if timerStarted("paused") { put("stopped", "paused-long", after: Self.longPause) }
        case "waiting-microphone":
            if timerStarted("waiting-microphone") {
                let length = texts.length(Int64(Self.longBreak * 1000))
                put("stopped", "not-recording", length, after: Self.longBreak)
            }
        case "waiting-user":
            board.take(["stopped"])
        default:
            break
        }
        pushedFor = state
    }

    private var pushedFor = ""

    /// Only the first time in a state: these count from when it began.
    private func timerStarted(_ state: String) -> Bool { pushedFor != state }
}

/// A value two threads use.
final class Locked<Value> {
    private let lock = NSLock()
    private var held: Value

    init(_ value: Value) { held = value }

    var value: Value {
        get {
            lock.lock()
            defer { lock.unlock() }
            return held
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            held = newValue
        }
    }
}
