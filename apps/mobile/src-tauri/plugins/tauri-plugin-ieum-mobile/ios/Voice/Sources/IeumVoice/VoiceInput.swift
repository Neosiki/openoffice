import Foundation

public struct VoiceMicrophone: Equatable {
    public let id: String
    public let name: String

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }

    var json: Json { ["id": id, "name": name] }
}

/// A piece of sound, channels interleaved.
public struct VoiceSound {
    public let samples: [Int16]
    public let rate: UInt32
    public let channels: UInt16
    /// When the last sample was captured, on `VoiceCore.bootMs`.
    public let bootMs: Int64

    var isSilent: Bool { samples.allSatisfy { $0 == 0 } }

    public init(samples: [Int16], rate: UInt32, channels: UInt16, bootMs: Int64) {
        self.samples = samples
        self.rate = rate
        self.channels = channels
        self.bootMs = bootMs
    }
}

/// Why a microphone did not open, in the core's words.
public enum VoiceInputError: String, Error {
    case failed
    case notAllowed = "not-allowed"
    /// The system does it only while the app is in front.
    case needsPerson = "needs-person"
}

/// Where the sound comes from. An iPhone hears one microphone at a time, so there is one input, and
/// opening another microphone moves it there. Tests put their own in its place.
public protocol VoiceInput: AnyObject {
    /// Called from a thread of the input's own.
    var heard: ((VoiceSound) -> Void)? { get set }
    /// The stream broke off by itself: the route or the format changed. Opening it again helps.
    var stopped: (() -> Void)? { get set }

    /// Best first.
    func microphones(_ texts: VoiceTexts) -> [VoiceMicrophone]
    /// Opens this microphone, or moves to it, and returns the one that is heard now.
    func open(_ id: String?, _ texts: VoiceTexts) throws -> VoiceMicrophone
    func close()
    /// Gives the sound system back to other apps.
    func release()
}
