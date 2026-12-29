import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { SPEECH_EVENT, speechBridge } from '@genoffice/mobile-bridge/speech'

// The four sides of reading aloud are compiled apart from each other: the page, Rust, Kotlin, Swift.
const TAURI = join(__dirname, '../src-tauri')
const PLUGIN = join(TAURI, 'plugins/tauri-plugin-ieum-mobile')
const KOTLIN = join(PLUGIN, 'android/src/main/java/com/ieumoffice/mobile/plugin')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')

const rust = read(PLUGIN, 'src/speech.rs')
const kotlinDoor = read(KOTLIN, 'IeumSpeechPlugin.kt')
const kotlin = read(KOTLIN, 'SpeechSpeaker.kt')
const swiftDoor = read(PLUGIN, 'ios/Sources/IeumSpeechPlugin.swift')
const swift = read(PLUGIN, 'ios/Speech/Sources/IeumSpeech/Speaker.swift')

const all = (text: string, found: RegExp) => [
  ...new Set([...text.matchAll(found)].map((match) => match[1])),
]

describe('reading aloud, from the page to the phone', () => {
  it('calls commands that the app has', async () => {
    const asked: string[] = []
    const invoke = async (command: string) => {
      asked.push(command)
      return null
    }
    const bridge = speechBridge({ transport: { invoke } } as unknown as MobileClient)
    await bridge.voices()
    await bridge.speak(1, [])
    await bridge.stop(1)
    const app = read(TAURI, 'src/lib.rs')
    for (const command of asked) expect(app).toContain(`commands::speech::${command},`)
    expect(app).toContain('.plugin(tauri_plugin_ieum_mobile::init_speech())')
  })

  it('has the plugin and its commands on both phones', () => {
    expect(rust).toContain('"IeumSpeechPlugin"')
    expect(kotlinDoor).toMatch(/@TauriPlugin\s+class IeumSpeechPlugin\(/)
    expect(rust).toContain('ios_plugin_binding!(init_plugin_ieum_speech)')
    expect(swiftDoor).toContain('@_cdecl("init_plugin_ieum_speech")')
    const called = all(rust, /self\.call\("(\w+)"/g)
    expect(called).toEqual(['voices', 'speak', 'stop'])
    for (const command of called) {
      expect(kotlinDoor).toMatch(new RegExp(`@Command\\s+fun ${command}\\(invoke: Invoke\\)`))
      expect(swiftDoor).toContain(`@objc public func ${command}(_ invoke: Invoke)`)
    }
  })

  it('tells the page with the event that it listens for', () => {
    for (const door of [kotlinDoor, swiftDoor]) {
      expect(door).toContain(`new CustomEvent('${SPEECH_EVENT}',{detail:`)
    }
  })

  it('refuses with reasons that the page knows', async () => {
    const codes = all(rust, /\("([A-Z_]+)", Self::\w+\)/g)
    for (const side of [kotlin, swift]) {
      const used = all(side, /"([A-Z_]+): /g)
      expect(used).toContain('RECORDING')
      expect(used.filter((code) => !codes.includes(code) && code !== 'FAILED')).toEqual([])
    }
    const words = codes.map((code) => code.toLowerCase().replaceAll('_', '-'))
    for (const word of [...words, 'failed']) {
      const invoke = () => Promise.reject(word)
      const bridge = speechBridge({ transport: { invoke } } as unknown as MobileClient)
      await expect(bridge.stop(1)).rejects.toMatchObject({ word })
    }
  })

  it('says why it stopped in words that the page knows', () => {
    const why = ['background', 'failed', 'interrupted', 'no-voice', 'recording', 'unplugged']
    expect(all(kotlin, /halt\((?:if \(missing\) )?"([\w-]+)"/g).sort()).toEqual(
      why
        .filter((word) => word !== 'failed')
        .concat('failed')
        .sort(),
    )
    // Apple's voices are always there once they are listed.
    expect(all(swift, /halt\("([\w-]+)"\)/g).sort()).toEqual(
      why.filter((word) => word !== 'no-voice'),
    )
  })
})

describe('the text stays on the phone', () => {
  it('leaves out Android voices that need the network or are not installed', () => {
    expect(kotlin).toContain('!voice.isNetworkConnectionRequired &&')
    expect(kotlin).toContain('contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true')
    // Only what passed there can be set, and nothing lets the engine choose for itself.
    expect(kotlin).toMatch(/val voice = known\[piece\.voice\] \?: return "NO_VOICE/)
    expect(kotlin).not.toMatch(/\bsetLanguage\(|\.language = /)
  })

  it('leaves out voices of other iPhone apps, which do not say', () => {
    expect(swift).toContain('guard voice.identifier.hasPrefix("com.apple.") else { return false }')
  })

  it('writes no text into the log of the phone', () => {
    const logged = kotlin.split('\n').filter((line) => line.includes('Log.'))
    expect(logged).not.toHaveLength(0)
    expect(logged.join('\n')).not.toMatch(/piece|text/)
    expect(swift + swiftDoor).not.toMatch(/\bprint\(|NSLog|os_log|Logger/)
  })
})

describe('what the phone needs for it', () => {
  it('may see the speech engines of Android 11 and later', () => {
    const manifest = read(PLUGIN, 'android/src/main/AndroidManifest.xml')
    expect(manifest).toMatch(
      /<queries>\s*<intent>\s*<action android:name="android\.intent\.action\.TTS_SERVICE" \/>/,
    )
  })

  it('makes way for a voice note', () => {
    expect(kotlin).toContain('VoiceRecorderService::class.java.name')
    // The recorder of the iPhone is not in every build, so its notice is known by name only.
    const service = read(PLUGIN, 'ios/Voice/Sources/IeumVoice/VoiceService.swift')
    const name = service.match(/static let recording = Notification\.Name\("([\w-]+)"\)/)![1]
    expect(swift).toContain(`Notification.Name("${name}")`)
  })

  it('is part of the iPhone plugin in every build', () => {
    const pack = read(PLUGIN, 'ios/Package.swift')
    expect(pack).toContain('.target(name: "IeumSpeech", path: "Speech/Sources/IeumSpeech")')
    expect(pack).toMatch(/"CIeumScanEngine",\s*"IeumSpeech",\s*\] \+ \(voice/)
  })
})
