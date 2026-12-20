import CIeumVoice
import Foundation

/// Writing notes down in Rust. There is one of it in the app.
enum HearCore {
    static var can: Bool { ieum_hear_can() }

    static func open(_ voice: URL) { ieum_hear_open(voice.path) }

    /// Nil, or the word that says why the note is not in the line.
    static func add(_ job: String) -> String? { take(ieum_hear_add(job)) }

    static func stop(_ session: String, _ why: String) { ieum_hear_stop(session, why) }

    static func rest(_ how: String) { ieum_hear_rest(how) }

    static func next(waitMs: UInt64) -> Json? {
        take(ieum_hear_next(waitMs)).flatMap(VoiceJson.read)
    }

    static func now() -> Json { take(ieum_hear_now()).flatMap(VoiceJson.read) ?? [:] }

    static func accept(_ file: String) -> Bool { ieum_hear_accept(file) }

    static func removeModels() -> Bool { ieum_hear_remove_models() }

    private static func take(_ text: UnsafeMutablePointer<CChar>?) -> String? {
        guard let text else { return nil }
        defer { ieum_hear_free(text) }
        return String(cString: text)
    }
}
