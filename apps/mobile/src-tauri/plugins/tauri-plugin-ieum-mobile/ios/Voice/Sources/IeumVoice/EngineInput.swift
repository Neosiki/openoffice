import AVFoundation
import CIeumVoice
import Foundation

/// The phone's microphones.
public final class EngineInput: VoiceInput {
    public var heard: ((VoiceSound) -> Void)?
    public var stopped: (() -> Void)?

    private let session = AVAudioSession.sharedInstance()
    private var engine: AVAudioEngine?
    private var observer: NSObjectProtocol?
    private var configured = false

    public init() {}

    deinit {
        close()
    }

    /// Recording must not be ended by a video in another app, and must not silence it either: that
    /// is what mixing does. Without the speaker option other apps' sound would move to the earpiece.
    /// Bluetooth microphones are left out, they give telephone quality; listening goes on there.
    private func configure() throws {
        let options: AVAudioSession.CategoryOptions = [
            .mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP,
        ]
        // Not every time: it counts as a change of the route, and those are answered by coming here.
        // After a reset of the sound service the category is another one.
        if !configured || session.category != .playAndRecord {
            try session.setCategory(.playAndRecord, mode: .default, options: options)
            configured = true
        }
        if #available(iOS 14.5, *) {
            // A call that only rings does not stop the recording.
            try? session.setPrefersNoInterruptionsFromSystemAlerts(true)
        }
    }

    public func microphones(_ texts: VoiceTexts) -> [VoiceMicrophone] {
        try? configure()
        return present().map { Self.describe($0, texts) }
    }

    private static let kinds: [AVAudioSession.Port] = [.headsetMic, .usbAudio, .builtInMic]

    private func present() -> [AVAudioSessionPortDescription] {
        (session.availableInputs ?? [])
            .filter { Self.kinds.contains($0.portType) }
            .sorted {
                Self.kinds.firstIndex(of: $0.portType)! < Self.kinds.firstIndex(of: $1.portType)!
            }
    }

    private static func describe(
        _ port: AVAudioSessionPortDescription, _ texts: VoiceTexts
    ) -> VoiceMicrophone {
        switch port.portType {
        case .builtInMic:
            return VoiceMicrophone(id: "phone", name: texts("mic-phone", texts.device))
        case .headsetMic:
            return VoiceMicrophone(id: "headset", name: texts("mic-headset"))
        default:
            return VoiceMicrophone(id: "\(port.portType.rawValue):\(port.uid)", name: port.portName)
        }
    }

    public func open(_ id: String?, _ texts: VoiceTexts) throws -> VoiceMicrophone {
        close()
        guard session.recordPermission == .granted else { throw VoiceInputError.notAllowed }
        do {
            try configure()
            try session.setActive(true)
        } catch {
            throw Self.reason(error)
        }
        if let id {
            guard let port = present().first(where: { Self.describe($0, texts).id == id }),
                (try? session.setPreferredInput(port)) != nil
            else { throw VoiceInputError.failed }
        }
        let engine = AVAudioEngine()
        var failure: Error?
        let survived = ieum_survives {
            do { try self.run(engine) } catch { failure = error }
        }
        guard survived, failure == nil else {
            _ = ieum_survives { engine.inputNode.removeTap(onBus: 0) }
            throw failure.map(Self.reason) ?? VoiceInputError.failed
        }
        self.engine = engine
        observer = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
        ) { [weak self, weak engine] _ in
            // The engine stops itself for a change that matters.
            if engine?.isRunning != true { self?.stopped?() }
        }
        guard let port = session.currentRoute.inputs.first else { throw VoiceInputError.failed }
        return Self.describe(port, texts)
    }

    private func run(_ engine: AVAudioEngine) throws {
        let node = engine.inputNode
        let format = node.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw VoiceInputError.failed }
        let size = AVAudioFrameCount(format.sampleRate / 10)
        node.installTap(onBus: 0, bufferSize: size, format: format) { [weak self] buffer, when in
            guard let sound = Self.sound(buffer, when) else { return }
            self?.heard?(sound)
        }
        engine.prepare()
        try engine.start()
    }

    private static func sound(_ buffer: AVAudioPCMBuffer, _ when: AVAudioTime) -> VoiceSound? {
        let frames = Int(buffer.frameLength)
        let channels = Int(buffer.format.channelCount)
        guard frames > 0, let data = buffer.floatChannelData else { return nil }
        let stride = buffer.stride
        var samples = [Int16](repeating: 0, count: frames * channels)
        for channel in 0..<channels {
            let from = data[channel]
            for frame in 0..<frames {
                let value = from[frame * stride]
                let whole = value.isFinite ? max(-1, min(1, value)) * 32_767 : 0
                samples[frame * channels + channel] = Int16(whole)
            }
        }
        let rate = buffer.format.sampleRate
        let now = VoiceCore.bootMs
        var end = now
        if when.isHostTimeValid {
            let age =
                AVAudioTime.seconds(forHostTime: mach_absolute_time())
                - AVAudioTime.seconds(forHostTime: when.hostTime)
            let since = Int64((age - Double(frames) / rate) * 1000)
            // A stamp that makes no sense is worth less than the time it came.
            if (0..<10_000).contains(since) { end = now - since }
        }
        return VoiceSound(
            samples: samples, rate: UInt32(rate), channels: UInt16(channels), bootMs: end)
    }

    private static func reason(_ error: Error) -> VoiceInputError {
        if let known = error as? VoiceInputError { return known }
        switch AVAudioSession.ErrorCode(rawValue: (error as NSError).code) {
        case .cannotStartRecording, .cannotInterruptOthers: return .needsPerson
        default: return .failed
        }
    }

    public func close() {
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        guard let engine else { return }
        self.engine = nil
        // After the system's sound service has died even this may throw.
        _ = ieum_survives {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
        }
    }

    public func release() {
        close()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
}
