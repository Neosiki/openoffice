import Foundation
import UserNotifications

/// Where notifications go. None makes a sound, because it would be recorded.
public protocol VoiceBoard: AnyObject {
    /// Shows it after so many seconds, in place of an earlier one with this key.
    func put(_ key: String, title: String, text: String, after: TimeInterval, session: String)
    func take(_ keys: [String])
}

/// The system's notifications. They show also after the app is gone, which `VoiceRecorder` relies on.
public final class SystemBoard: VoiceBoard {
    public static let prefix = "ieum-voice-"
    public static let session = "ieum-voice-session"

    public init() {}

    public func put(
        _ key: String, title: String, text: String, after: TimeInterval, session: String
    ) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = text
        content.userInfo = [Self.session: session]
        let trigger =
            after > 0 ? UNTimeIntervalNotificationTrigger(timeInterval: after, repeats: false) : nil
        // Without the person's permission this fails, and recording goes on without them.
        let id = Self.prefix + key
        let center = UNUserNotificationCenter.current()
        center.removeDeliveredNotifications(withIdentifiers: [id])
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    public func take(_ keys: [String]) {
        let ids = keys.map { Self.prefix + $0 }
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: ids)
        center.removeDeliveredNotifications(withIdentifiers: ids)
    }
}
