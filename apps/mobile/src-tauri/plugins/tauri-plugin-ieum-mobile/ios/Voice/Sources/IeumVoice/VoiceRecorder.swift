import AVFoundation
import Foundation
import os

/// One recording. The core decides; this opens the microphone, listens to the system, and tells the
/// person what they cannot see. Everything runs on `hands` unless it says otherwise.
///
/// iOS stops an app in the background as soon as it neither plays nor records, and ends it without a
/// word when the person swipes it away. Nothing here runs then. So the notifications for those cases
/// are put up ahead of time: while recording, one that says it has stopped is always due in less than
/// a minute and is pushed ahead again and again. Once nobody pushes, it shows.
///
/// When the sound breaks off in the background, the app has about half a minute. It tries to go on,
/// tries once more before the time is over, and then calls the person: afterwards it could not.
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

    /// Nothing is heard although it should be. Read by the microphone's thread and the system's.
    private let seeking = Locked(false)
    /// The person has been told to open the app, since sound was last heard.
    private let called = Locked(false)
    private var letSleep: (() -> Void)?
    private var chances: [DispatchWorkItem] = []
    /// Other apps' sound was stopped for the microphone, to get it back in the background.
    private var alone = false
    /// The notices that hold now, as the core lists them.
    private var notices: [Json] = []

    /// The screen ended it, so no notification has to say so.
    var endedByScreen = false

    static let pushEvery: TimeInterval = 20
    static let stoppedAfter: TimeInterval = 50
    static let longBreak: TimeInterval = 10 * 60
    static let longPause: TimeInterval = 30 * 60
    /// After so long without sound in the background it tries once more, and after so long it calls
    /// the person. iOS gives about 30 seconds. Tests do not wait that long.
    static var lastChance: TimeInterval = 18
    static var callAfter: TimeInterval = 22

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
        let seeking = self.seeking
        input.heard = { [weak self] sound in
            let all = numbers.value
            // Zeros of a new microphone are no sound of the old one, but a break.
            let heard = all.count > 1 && sound.isSilent ? all.suffix(1) : all[...]
            for number in heard { core.sound(sound, number: number) }
            if !all.isEmpty, seeking.value { hands.async { [weak self] in self?.found() } }
        }
        input.stopped = { [weak self] in
            hands.async { [weak self] in
                guard let self, !self.input.isRunning else { return }
                self.reopen()
            }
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
        guard inFront else {
            if seeking.value { seek(anew: true) }
            // What stood on the screen goes on being true when nobody looks at it any more.
            return notices.forEach(alert)
        }
        if alone {
            alone = false
            input.share()
        }
        board.take(Self.alerts)
        called.value = false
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
            // Nobody waits for sound then.
            if now == "paused" || now == "finished" { found() }
            notices = status["notices"] as? [Json] ?? []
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
        if !trying { alone = !inFront }
        do {
            let microphone = try input.open(id, texts, alone: alone)
            device = id
            numbers.value.append(wanted)
            interrupted = false
            core.tell("opened", ["number": wanted, "device": microphone.json])
        } catch {
            if !trying { seek() }
            core.tell("open-failed", ["number": wanted, "why": refusal(error, of: id)])
            if trying { back() }
        }
    }

    /// Why a microphone did not open, in the core's words. In the background every refusal means that
    /// the person has to open the app, whatever number iOS gives it. In front the core tries again.
    private func refusal(_ error: Error, of id: String?) -> String {
        switch error as? VoiceInputError {
        case .notAllowed:
            return "not-allowed"
        case .missing where input.microphones(texts).contains { $0.id != id }:
            // The core goes on to another one at once.
            return "failed"
        case let why:
            // Only the number: it says nothing about the person.
            if case .system(let number) = why {
                os_log("the microphone did not open: %d", log: Self.log, type: .error, number)
            }
            return inFront ? "failed" : "needs-person"
        }
    }

    private static let log = OSLog(subsystem: "com.ieumoffice.mobile", category: "voice")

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
        seek()
        do {
            let microphone = try input.open(device, texts, alone: alone)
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
        seek()
        core.tell("lost", ["number": current])
    }

    private func over(_ line: Json) {
        timer?.cancel()
        timer = nil
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers = []
        numbers.value = []
        input.release()
        input.heard = nil
        input.stopped = nil
        board.take(Self.alerts + ["stopped"])
        if !endedByScreen {
            put("ended", line["reason"] as? String == "disk" ? "ended-disk" : "ended")
        }
        found()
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
            recorder.input.reset()
            recorder.lost()
        }
        // From iOS 27 on, also when no end of an interruption was told. By its name, because the
        // system this is built for does not know it yet.
        on(.init("AVAudioSessionResumptionRecommendationNotification")) { recorder, _ in
            if recorder.interrupted { recorder.goOn() }
        }
    }

    private func tellDevices() {
        core.tell("devices", ["devices": input.microphones(texts).map(\.json)])
    }

    private func interruption(_ info: Json) {
        let type = info[AVAudioSessionInterruptionTypeKey] as? UInt
        guard type == AVAudioSession.InterruptionType.began.rawValue else {
            return goOn()
        }
        switch info["AVAudioSessionInterruptionReasonKey"] as? UInt {
        case 1, 4:
            // The app had been stopped for a while, or the microphone's route is gone. Nobody else
            // has the microphone, and no word will come that it is free.
            lost()
        case let reason:
            interrupted = true
            input.close()
            seek(anew: true)
            // 2: an iPad's cover has switched its microphone off. Otherwise it is a call, or one of
            // the few other things that iOS does not tell from one.
            core.tell("interrupted", ["reason": reason == 2 ? "microphone" : "call"])
        }
    }

    /// Whoever had the microphone may have given it back.
    private func goOn() {
        interrupted = false
        seek(anew: true)
        core.tell("interruption-ended")
    }

    /// Nothing is heard from here on. Asks iOS not to stop the app meanwhile, and sees to it that the
    /// person is called before it does. `anew`: something has changed, and the time begins again.
    private func seek(anew: Bool = false) {
        guard anew || !seeking.value else { return }
        seeking.value = true
        let call = { [board, texts, session, seeking, called] in
            guard seeking.value, !called.value else { return }
            called.value = true
            board.put("stopped", Self.note(texts, "open-app"), after: 0, session: session)
        }
        // The new time first, so that there is no moment without any.
        let before = letSleep
        letSleep = surroundings.stayAwake(call)
        before?()
        forget()
        after(Self.lastChance) { recorder in
            // Not every interruption is told to have ended.
            recorder.interrupted = false
            recorder.core.tell("interruption-ended")
        }
        after(Self.callAfter) { recorder in
            call()
            recorder.rest()
        }
    }

    /// Does it then, unless sound has come or the app is in front, where nothing stops it.
    private func after(_ time: TimeInterval, _ act: @escaping (VoiceRecorder) -> Void) {
        let chance = DispatchWorkItem { [weak self] in
            guard let self, self.seeking.value, !self.inFront else { return }
            act(self)
        }
        chances.append(chance)
        hands.asyncAfter(deadline: .now() + time, execute: chance)
    }

    /// Sound has come, or nobody waits for it any more.
    private func found() {
        seeking.value = false
        called.value = false
        forget()
        rest()
    }

    private func forget() {
        chances.forEach { $0.cancel() }
        chances = []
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
        if type == "open-app" {
            called.value = true
            board.take(["stopped"])
        }
    }

    private func put(
        _ key: String, _ text: String, _ value: String = "", after: TimeInterval = 0
    ) {
        board.put(key, Self.note(texts, text, value), after: after, session: session)
    }

    private static func note(
        _ texts: VoiceTexts, _ text: String, _ value: String = ""
    ) -> VoiceNote {
        VoiceNote(
            title: texts(text), text: texts(text + "-text", value),
            loud: text == "open-app" || text == "not-recording")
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
