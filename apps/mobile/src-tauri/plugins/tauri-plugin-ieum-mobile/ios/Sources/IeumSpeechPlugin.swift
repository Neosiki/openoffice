import IeumSpeech
import Tauri
import UIKit
import WebKit

private struct SpeakArgs: Decodable {
    let run: Int64
    let pieces: [SpeechPiece]
}

private struct StopSpeakingArgs: Decodable {
    let run: Int64
}

/// Reading aloud: the door between the web side (`src/speech.rs`) and `Speaker`.
public final class IeumSpeechPlugin: Plugin {
    private weak var webView: WKWebView?
    private let speaker = Speaker()

    @objc public override func load(webview: WKWebView) {
        super.load(webview: webview)
        webView = webview
        speaker.tell = { [weak self] signal in self?.send(signal) }
    }

    /// The signal holds numbers and fixed words, never text, so it can stand in a script as it is.
    private func send(_ signal: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: signal) else { return }
        let detail = String(decoding: data, as: UTF8.self)
        webView?.evaluateJavaScript(
            "window.dispatchEvent(new CustomEvent('ieum:speech',{detail:\(detail)}));",
            completionHandler: nil)
    }

    @objc public func voices(_ invoke: Invoke) {
        // iOS takes a while over the first question, and the commands of all plugins wait in one line.
        DispatchQueue.global(qos: .userInitiated).async {
            invoke.resolve(Speaker.voices() as JsonObject)
        }
    }

    @objc public func speak(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(SpeakArgs.self)
        speaker.speak(run: args.run, pieces: args.pieces) { why in
            if let why { invoke.reject(why) } else { invoke.resolve() }
        }
    }

    @objc public func stop(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(StopSpeakingArgs.self)
        speaker.stop(run: args.run) { invoke.resolve() }
    }
}

@_cdecl("init_plugin_ieum_speech")
func initPluginIeumSpeech() -> Plugin {
    return IeumSpeechPlugin()
}
