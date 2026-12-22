import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyIosConfig, hasIosVoice } from '../scripts/apply-native-config.mjs'
import { hasVoiceNotes, VOICE_NOTICES, voiceNotices } from '../config/tracks/voice'
import { compare, measure } from '../scripts/voice-test-sound.mjs'

const PLUGIN = join(__dirname, '../src-tauri/plugins/tauri-plugin-ieum-mobile')
const ANDROID = join(PLUGIN, 'android')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')

describe('voice notes in the Android project', () => {
  it('asks for the microphone only in builds with voice notes', () => {
    expect(read(ANDROID, 'src/main/AndroidManifest.xml')).not.toMatch(/RECORD_AUDIO|voice/i)
    const gradle = read(ANDROID, 'build.gradle.kts')
    expect(gradle).toContain('getByName("debug").manifest.srcFile("src/voice/AndroidManifest.xml")')
    expect(gradle).toMatch(
      /if \(voiceReleased\) \{\s*getByName\("release"\)\.manifest\.srcFile\("src\/voice\/AndroidManifest\.xml"\)/,
    )
    expect(gradle.match(/src\/voice/g)).toHaveLength(2)
    expect(JSON.parse(read(__dirname, '../voice-release.json'))).toEqual({
      released: expect.any(Boolean),
    })
  })

  it('records in a process of its own that outlives the app being swiped away', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    expect(manifest).toContain('android:process=":recorder"')
    expect(manifest).toContain('android:foregroundServiceType="microphone"')
    expect(manifest).toContain('android:stopWithTask="false"')
    expect(manifest).toContain('android:exported="false"')
    // Without this Google Play hides the app from devices that have no microphone.
    expect(manifest).toMatch(/android\.hardware\.microphone"\s+android:required="false"/)
  })

  it('writes notes down in another process, which Android calls data sync', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    const service = manifest.match(/<service[^>]*VoiceHearService[^>]*>/)![0]
    expect(service).toContain('android:process=":hearing"')
    expect(service).toContain('android:foregroundServiceType="dataSync"')
    expect(service).toContain('android:exported="false"')
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_DATA_SYNC')
  })

  it('puts a test sound in the microphone’s place in debug builds only', () => {
    const at = 'java/com/ieumoffice/mobile/plugin/voice/TestSound.kt'
    expect(read(ANDROID, 'src/release', at)).not.toMatch(/File\(|test-sound/)
    expect(read(ANDROID, 'src/debug', at)).toContain('voice/test-sound')
  })

  it('has every text in every language that has a file', () => {
    const names = (xml: string) =>
      [...xml.matchAll(/<string name="(\w+)">([^<]+)</g)].map((m) => [
        m[1],
        (m[2].match(/%\d\$s/g) ?? []).join(),
      ])
    const res = join(ANDROID, 'src/main/res')
    const english = names(read(res, 'values/ieum_voice.xml'))
    expect(english.length).toBeGreaterThan(30)
    for (const dir of readdirSync(res).filter((d) => d.startsWith('values-'))) {
      expect(names(read(res, dir, 'ieum_voice.xml')), dir).toEqual(english)
    }
  })

  it.each([
    ['voice', 'RecorderCore'],
    ['voice', 'SoundsCore'],
    ['hear', 'HearCore'],
  ])('names the native functions of %s as %s calls them', (crate, core) => {
    const kotlin = read(ANDROID, `src/main/java/com/ieumoffice/mobile/plugin/voice/${core}.kt`)
    const rust = read(PLUGIN, crate, 'src/android.rs')
    const called = [...kotlin.matchAll(/external fun (\w+)/g)].map((m) => m[1]).sort()
    const there = [
      ...rust.matchAll(/fn Java_com_ieumoffice_mobile_plugin_voice_([A-Za-z]+)_(\w+)/g),
    ]
    const cores = crate === 'voice' ? ['RecorderCore', 'SoundsCore'] : ['HearCore']
    expect([...new Set(there.map((m) => m[1]))].sort()).toEqual(cores)
    expect(
      there
        .filter((m) => m[1] === core)
        .map((m) => m[2])
        .sort(),
    ).toEqual(called)
  })

  const kotlin = (name: string) =>
    read(ANDROID, `src/main/java/com/ieumoffice/mobile/plugin/voice/${name}.kt`)

  it('takes a recording that ended without the app for ended only by its own word', () => {
    expect(kotlin('VoiceFolders')).toContain('JSONObject(told).optString("state") == "finished"')
    // Looked at when the app begins, and settled when going on is refused, whoever asked for it.
    expect(kotlin('IeumVoicePlugin')).toMatch(/link\.connect\(\)\s+link\.lookForEnd\(\)/)
    const link = kotlin('RecorderLink')
    expect(link).toMatch(/VoiceFolders\.isFinished\(context, session\)\) return@thread/)
    const begin = link.slice(link.indexOf('fun begin('), link.indexOf('fun send('))
    expect(begin).toContain('if (refusal == "closed") settled(session)')
    expect(begin.indexOf('settled(session)')).toBeLessThan(begin.indexOf('done(refusal)'))
  })

  it('posts what still holds when the app is left, but not what was posted or seen', () => {
    const service = kotlin('VoiceRecorderService')
    expect(service).toMatch(
      /private fun appLeft\(\) \{\s+inFront = false[\s\S]*?hands\.post \{ running\.tellStanding\(\) \}/,
    )
    // On every way out: the app goes to the back, is swiped away, or dies.
    expect(service).toContain('if (!inFront) return appLeft()')
    expect(service).toContain('override fun onTaskRemoved(rootIntent: Intent?) = appLeft()')
    expect(service).toContain('override fun onCallbackDied(callback: IVoiceWatcher) = appLeft()')
    expect(service).toContain(
      'standing().filter { it.getString("type") !in known }.forEach(::alert)',
    )
    expect(service).toContain('known.retainAll(types)')
  })

  it('names what the recording screen has shown alike on both phones, and keeps it from the core', () => {
    const swift = read(PLUGIN, 'ios/Voice/Sources/IeumVoice/VoiceRecorder.swift')
    expect(read(PLUGIN, 'src/recorder.rs')).toContain('"type": "notices-seen", "notices": notices')
    expect(kotlin('VoiceRecorderService')).toContain('const val NOTICES_SEEN = "notices-seen"')
    expect(kotlin('VoiceRecorderService')).toMatch(/NOTICES_SEEN -> \{[^}]*\}\s+return\s+\}/)
    expect(swift).toMatch(/case "notices-seen":[\s\S]*?known\.formUnion\([\s\S]*?return true/)
    expect(swift).toContain('notices.filter { !known.contains(')
  })

  it('opens sound files away from the app and the recorder', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    const service = manifest.match(/<service[^>]*VoiceSoundsService[^>]*>/)![0]
    expect(service).toContain('android:process=":hearing"')
    expect(service).toContain('android:exported="false"')
    const kotlin = join(ANDROID, 'src/main/java/com/ieumoffice/mobile/plugin/voice')
    const callers = readdirSync(kotlin).filter((f) => /SoundsCore\.\w+\(/.test(read(kotlin, f)))
    expect(callers).toEqual(['VoiceSoundsService.kt'])
  })
})

describe('voice notes in the iPhone project', () => {
  const VOICE = join(PLUGIN, 'ios/Voice')
  const names = (text: string, pattern: RegExp) =>
    [...new Set([...text.matchAll(pattern)].map((m) => m[1]))].sort()
  /** What the linker keeps of the two libraries. */
  const linked = [...read(PLUGIN, 'build.rs').matchAll(/functions: &\[([^\]]+)\]/g)].flatMap((m) =>
    names(m[1], /"(\w+)"/g),
  )
  let made: string | undefined

  afterEach(() => {
    delete process.env.IEUM_IOS_VOICE_TEST
    if (made) rmSync(made, { recursive: true, force: true })
    made = undefined
  })

  function infoPlist() {
    const app = join(made!, 'apple/ieumoffice-mobile_iOS')
    mkdirSync(app, { recursive: true })
    const path = join(app, 'Info.plist')
    return {
      write: () => writeFileSync(path, '<plist version="1.0">\n<dict>\n</dict>\n</plist>\n'),
      apply: () => {
        const { voice } = applyIosConfig(made)
        return { voice, text: readFileSync(path, 'utf8') }
      },
    }
  }

  it('asks for the microphone only in builds with voice notes', () => {
    const { released } = JSON.parse(read(__dirname, '../voice-release.json'))
    expect(hasIosVoice({})).toBe(released)
    expect(hasIosVoice({ IEUM_IOS_VOICE_TEST: '1' })).toBe(true)
    expect(() => hasIosVoice({ IEUM_IOS_VOICE_TEST: 'yes' })).toThrow()

    made = mkdtempSync(join(tmpdir(), 'ieum-ios-voice-'))
    const plist = infoPlist()
    plist.write()
    process.env.IEUM_IOS_VOICE_TEST = '1'
    plist.apply()
    const on = plist.apply()
    expect(on.voice).toBe(true)
    expect(on.text.match(/NSMicrophoneUsageDescription/g)).toHaveLength(1)
    expect(on.text).toMatch(
      /<key>UIBackgroundModes<\/key>\s*<array>\s*<string>audio<\/string>\s*<\/array>/,
    )
    // The files it opens: our own type, named once and used once.
    expect(on.text.match(/com\.ieumoffice\.voicenote/g)).toHaveLength(2)
    expect(on.text.match(/<key>CFBundleDocumentTypes<\/key>/g)).toHaveLength(1)
    const app = join(made, 'apple/ieumoffice-mobile_iOS')
    expect(read(app, 'ko.lproj/InfoPlist.strings')).toMatch(
      /CFBundleName[\s\S]*"NSMicrophoneUsageDescription" = "/,
    )
    // Apple takes no app that uses these without a reason.
    const reasons = read(app, 'PrivacyInfo.xcprivacy')
    for (const reason of ['C617.1', 'CA92.1', 'E174.1', '35F9.1']) {
      expect(reasons.match(new RegExp(reason.replace('.', '\\.'), 'g')), reason).toHaveLength(1)
    }
    if (released) return
    // Going back leaves nothing behind, or the store would ask what the app records.
    delete process.env.IEUM_IOS_VOICE_TEST
    plist.apply()
    expect(without()).toEqual(TODAY)
  })

  /** Every text file that the script has written into the Xcode project, by its path. */
  function without() {
    const files = readdirSync(made!, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => /\.(plist|strings|xcprivacy|entitlements)$/.test(path))
      .sort()
    return Object.fromEntries(
      files.map((path) => [path, createHash('sha256').update(read(made!, path)).digest('hex')]),
    )
  }

  /**
   * What the app in the App Store had before there were voice notes: the same script and files at
   * `61fb23859` of `main`, on the same empty project. Whoever changes one of them for another
   * reason takes the new hash after a look that no microphone is in it.
   */
  const TODAY = {
    'apple/ieumoffice-mobile_iOS/IeumOfficeMobile.entitlements':
      '66daadcb1b7f6084a84f60192e8b36d118f90076bf69e67a37565c21ad6f1ed2',
    'apple/ieumoffice-mobile_iOS/Info.plist':
      '45cd245407c870dd1aeed8a49caf456bee2d42eaadc1e28f673dead996825bb5',
    'apple/ieumoffice-mobile_iOS/PrivacyInfo.xcprivacy':
      'd93cec3da746f5254a19248577b73e4bb348ba8ee7bba29657215fa47dca3eb1',
    'apple/ieumoffice-mobile_iOS/ko.lproj/InfoPlist.strings':
      'b8d7c112123172d1d55041dfa756f11e4a1be6b6be405f0da41adf002d7ed35e',
  }

  it('changes nothing in a build without them', () => {
    if (hasIosVoice({})) return
    made = mkdtempSync(join(tmpdir(), 'ieum-ios-voice-'))
    infoPlist().write()
    applyIosConfig(made)
    expect(without()).toEqual(TODAY)
  })

  it('compiles them into no other build', () => {
    const own = ['IeumVoicePlugin.swift', 'IeumHearingPlugin.swift']
    for (const file of own) {
      expect(read(PLUGIN, 'ios/Sources', file)).toMatch(/^#if IEUM_VOICE\r?\n[\s\S]*#endif\r?\n$/)
    }
    const sources = readdirSync(join(PLUGIN, 'ios/Sources')).filter((f) => !own.includes(f))
    for (const file of sources) {
      expect(read(PLUGIN, 'ios/Sources', file), file).not.toMatch(/requestRecordPermission|AVAudio/)
    }
    const manifest = read(PLUGIN, 'ios/Package.swift')
    expect(manifest).toContain('Context.environment["IEUM_VOICE"] == "1"')
    expect(read(VOICE, 'Sources/IeumVoice/TestInput.swift')).toMatch(/^#if DEBUG\r?\n/)
  })

  it.each([
    ['voice', 'ieum_voice'],
    ['hear', 'ieum_hear'],
  ])('names the same functions of %s in Rust, in the header and for the linker', (crate, name) => {
    const rust = names(read(PLUGIN, crate, 'src/c_api.rs'), /extern "C" fn (\w+)/g).filter((n) =>
      n.startsWith(name),
    )
    expect(rust.length).toBeGreaterThan(5)
    const header = read(VOICE, `Sources/CIeumVoice/include/${name}.h`)
    expect(names(header, /(ieum_\w+)\(/g)).toEqual(rust)
    expect(linked.filter((n) => n.startsWith(name))).toEqual(rust)
  })

  it('names the functions that open sound files where they are called, in the app’s Rust', () => {
    const own = (list: string[]) => list.filter((n) => n.startsWith('ieum_sounds'))
    const rust = own(names(read(PLUGIN, 'voice/src/c_api.rs'), /extern "C" fn (\w+)/g))
    expect(rust).toHaveLength(5)
    expect(own(names(read(PLUGIN, 'src/sounds.rs'), /^ {8}fn (\w+)\(/gm))).toEqual(rust)
    expect(own(linked)).toEqual(rust)
  })
})

describe('the licenses of what writes notes down', () => {
  it('come along only where there are voice notes', () => {
    // Release builds as the switch says, debug builds always.
    const { released } = JSON.parse(read(__dirname, '../voice-release.json'))
    expect(hasVoiceNotes({})).toBe(released)
    expect(hasVoiceNotes({ TAURI_ENV_DEBUG: 'false' })).toBe(released)
    expect(hasVoiceNotes({ TAURI_ENV_DEBUG: 'true' })).toBe(true)
  })

  it('come with the app', () => {
    const texts = voiceNotices()
    const named = [
      'transcribe.cpp',
      'ggml',
      'miniz',
      'Silero',
      'Cohere Labs',
      'OpenMDW',
      'Nemotron',
    ]
    for (const name of named) expect(texts, name).toContain(name)
    expect(VOICE_NOTICES).toMatch(/\.txt$/)
    // The text of the version that is built.
    const version = read(PLUGIN, 'hear/Cargo.toml').match(
      /transcribe-cpp = \{ version = "=([\d.]+)"/,
    )![1]
    expect(texts).toContain(`transcribe.cpp-${version}`)
  })
})

describe('the ruler for missing sound', () => {
  /** The tone of TestSound.kt, captured from `ms` on. */
  const tone = (ms: number, lengthMs: number) =>
    Int16Array.from({ length: lengthMs * 16 }, (_, i) => {
      const t = (ms / 1000 + i / 16_000) % 10
      return Math.sin(2 * Math.PI * (400 * t + 80 * t * t)) * 12_000
    })
  const join16 = (...parts: Int16Array[]) => Int16Array.from(parts.flatMap((p) => [...p]))

  it('finds nothing in a whole recording', () => {
    const { jumps, unread } = measure(tone(3_456, 14_000))
    expect(jumps).toEqual([])
    // only where the tone begins anew
    expect(unread).toEqual([{ fromMs: 6_500, toMs: 6_600 }])
  })

  it('finds a hole of 40 ms and tells it from a gap that is written down', () => {
    const sound = join16(tone(1_000, 4_000), tone(5_040, 4_000), tone(12_240, 3_000))
    const measured = measure(sound)
    expect(measured.jumps.map((j) => j.missingMs)).toEqual([40, 3_200])
    const { places, wrong } = compare({ ...noted([8_000, 3_200]), durationMs: 11_000 }, measured)
    expect(places).toHaveLength(2)
    expect(wrong).toMatchObject([{ writtenMs: 0, foundMs: 40 }])
  })

  const noted = (...gaps: [atMs: number, lengthMs: number][]) => ({
    durationMs: 3_000,
    gaps: gaps.map(([atMs, lengthMs]) => ({ atMs, lengthMs, reason: 'call' })),
  })
  /** Three seconds with these holes, measured. Each takes a while: it is done once for every sound. */
  const measuredWith = (holes: [atMs: number, lengthMs: number][]) => {
    const parts: Int16Array[] = []
    let [at, lost] = [0, 0]
    for (const [atMs, lengthMs] of holes) {
      parts.push(tone(at + lost, atMs - at))
      ;[at, lost] = [atMs, lost + lengthMs]
    }
    parts.push(tone(at + lost, 3_000 - at))
    return measure(join16(...parts))
  }
  /** What is wrong with a note of three seconds with these holes, when its gaps say something else. */
  const wrongWith = (holes: [atMs: number, lengthMs: number][], note: ReturnType<typeof noted>) =>
    compare(note, measuredWith(holes)).wrong

  it('finds that more is missing than a gap says', () => {
    expect(wrongWith([[1_000, 16]], noted([1_000, 16]))).toEqual([])
    expect(wrongWith([[1_000, 500]], noted([1_000, 16]))).toMatchObject([
      { writtenMs: 16, foundMs: 500 },
    ])
    // and that less is: the note would be longer than the time it was recorded in
    expect(wrongWith([], noted([1_000, 40]))).toMatchObject([{ writtenMs: 40, foundMs: 0 }])
  })

  it('finds a hole right behind a gap that is written down', () => {
    for (let behind = 20; behind <= 200; behind += 30) {
      const holes: [number, number][] = [
        [1_000, 700],
        [1_000 + behind, 40],
      ]
      const measured = measuredWith(holes)
      expect(compare(noted(holes[0], holes[1]), measured).wrong, `${behind}`).toEqual([])
      expect(compare(noted(holes[0]), measured).wrong, `${behind}`).toHaveLength(1)
    }
  })

  // The other app took the microphone just as the recording ended (seen on a simulator).
  it('does not look for a gap at the very end, but for one before it', () => {
    const sound = measure(tone(0, 1_000))
    const atEnd = { durationMs: 1_000, gaps: [{ atMs: 1_000, lengthMs: 113, reason: 'call' }] }
    expect(compare(atEnd, sound).wrong).toEqual([])
    const before = { ...atEnd, gaps: [{ atMs: 800, lengthMs: 113, reason: 'call' }] }
    expect(compare(before, sound).wrong).toMatchObject([{ writtenMs: 113, foundMs: 0 }])
  })

  // The last window over two small holes was read 16 and 20 ms off, though the clock showed that just
  // the gaps written down were missing. Nothing after it can agree.
  it('takes a last window over written holes for one it could not read, and tells more', () => {
    const holes = { durationMs: 1_109, gaps: noted([1_006, 3], [1_063, 3]).gaps }
    const misread = (missingMs: number) => ({
      jumps: [],
      unread: [],
      doubtful: [{ atMs: 1_000, missingMs }],
    })
    expect(compare(holes, misread(21.7)).wrong).toEqual([])
    expect(compare(holes, misread(21.7)).doubted).toHaveLength(1)
    expect(compare(holes, misread(9_984)).wrong).toEqual([])
    // More than that is a hole, and so is a jump there with no gap written in it.
    expect(compare(holes, misread(506)).wrong).toMatchObject([{ writtenMs: 6, foundMs: 506 }])
    const sound = measure(join16(tone(0, 1_000), tone(1_500, 100)))
    expect(sound.jumps).toEqual([])
    expect(sound.doubtful).toHaveLength(1)
    expect(sound.doubtful?.[0]?.missingMs).toBeCloseTo(500, 0)
    const [hole, ...more] = compare({ durationMs: 1_100, gaps: [] }, sound).wrong
    expect(more).toEqual([])
    expect(hole!.foundMs).toBeCloseTo(500, 0)
    // One that the next window agrees with is a jump.
    const longer = measure(join16(tone(0, 1_000), tone(1_500, 200)))
    expect(longer.jumps).toEqual([{ atMs: 1_000, missingMs: 500 }])
  })

  it('says what it could not measure', () => {
    const sound = join16(tone(0, 4_000), new Int16Array(3 * 16_000))
    const { wrong, unread } = compare({ ...noted([4_000, 700]), durationMs: 7_000 }, measure(sound))
    expect(wrong).toEqual([])
    expect(unread).toEqual([{ fromMs: 4_000, toMs: 7_000 }])
  })

  // Found late, it would look like another hole that nobody wrote down.
  it('finds a small hole where it is, whatever the pitch there', () => {
    for (let ms = 0; ms < 10_000; ms += 731) {
      const sound = join16(tone(ms, 1_005), tone(ms + 1_021, 3_000))
      const [jump, ...more] = measure(sound).jumps
      expect(more).toEqual([])
      expect(Math.abs(jump.missingMs - 16)).toBeLessThan(2)
      expect([1_000, 1_100]).toContain(jump.atMs)
    }
  })
})
